import { OpenViewState, TFile, WorkspaceLeaf, View } from 'obsidian';
import * as React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TaskFileSchema } from '../types/task-schema';
import { BoardConfig, DEFAULT_BOARD_CONFIG, ColorRule, ViewConfig, DEFAULT_VIEW } from '../types/index';
import BoardView from './BoardView';
import { buildColumns, buildSwimlanes, resolveGroupField } from '../hooks/useBoardData';
import { DropGroup, applyTaskMoveToOrder, resolveInsertionAnchor } from '../core/drop-target';
import { ErrorBoundary } from './ErrorBoundary';
import { CustomizeBoardModal } from '../modals/CustomizeBoardModal';
import { QuickAddModal } from '../modals/QuickAddModal';
import { BodyPreviewModal } from '../modals/BodyPreviewModal';
import { FieldValueModal } from '../modals/FieldValueModal';
import { inferPropertyType } from '../core/property-types';
import { valueToString } from '../core/value-utils';
import type ColorCoderPlugin from '../main';

interface CapacitorListener {
	remove: () => void;
}

interface CapacitorApp {
	addListener: (event: string, callback: () => void) => CapacitorListener;
}

interface CapacitorWindow extends Window {
	Capacitor?: {
		Plugins?: {
			App?: CapacitorApp;
		};
	};
}

export const VIEW_TYPE_COLORCODER = 'colorcoder-view';

export class ColorCoderView extends View {
	icon: string = 'table';

	private root: Root | null = null;
	private boardFile: TFile | null = null;
	private tasks: TaskFileSchema[] = [];
	private currentView: ViewConfig = DEFAULT_VIEW;
	private currentConfig: BoardConfig = DEFAULT_BOARD_CONFIG;
	/** Task tabs opened from this board, in order — closed by the back action. */
	private taskLeaves: WorkspaceLeaf[] = [];
	/** Capacitor back-button listener (Android system back); removed on close. */
	private capacitorBackListener: CapacitorListener | null = null;

	constructor(leaf: WorkspaceLeaf, private plugin: ColorCoderPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_COLORCODER;
	}

	/** The board file this view renders (public so the plugin can scope refreshes). */
	getBoardFile(): TFile | null {
		return this.boardFile;
	}

	getDisplayText(): string {
		return this.boardFile?.basename ?? 'ColorCoder Board';
	}

	async onOpen() {
		const container = this.containerEl;
		container.empty();
		container.addClass('colorcoder-view-container');
		this.root = createRoot(container);
		await this.loadAndRender();

		// Back navigation: close the most recent task tab and return to the
		// board. Two back sources:
		//  - PC: the mouse side back button fires `popstate`.
		//  - Android: the system back button does NOT reliably fire popstate
		//    (Obsidian mobile is a Capacitor app), so we also listen to
		//    Capacitor's backButton event.
		this.registerDomEvent(activeWindow, 'popstate', () => {
			this.closeTaskTab();
		});
		const capacitorApp = (activeWindow as CapacitorWindow).Capacitor?.Plugins?.App;
		if (capacitorApp) {
			this.capacitorBackListener = capacitorApp.addListener('backButton', () => {
				this.closeTaskTab();
			});
		}
	}

	/** Close the most recent task tab opened from this board. Returns true if
	 *  one was closed (stale leaves — already detached by the user — are skipped). */
	private closeTaskTab(): boolean {
		while (this.taskLeaves.length > 0) {
			const leaf = this.taskLeaves.pop()!;
			try {
				if (leaf.view) {
					leaf.detach();
					return true;
				}
			} catch {
				// Leaf already detached (user closed the tab manually) — try the next.
			}
		}
		return false;
	}

	onClose(): Promise<void> {
		this.capacitorBackListener?.remove?.();
		this.capacitorBackListener = null;
		this.taskLeaves = [];
		this.root?.unmount();
		this.root = null;
		return Promise.resolve();
	}

	getState(): Record<string, unknown> {
		return {
			type: this.getViewType(),
			boardFilePath: this.boardFile?.path ?? null,
		};
	}

	async setState(state: unknown, _result?: unknown): Promise<void> {
		const boardFilePath =
			typeof state === 'object' && state !== null && 'boardFilePath' in state
				? (state as { boardFilePath?: unknown }).boardFilePath
				: undefined;
		if (typeof boardFilePath === 'string') {
			const file = this.app.vault.getFileByPath(boardFilePath);
			if (file) await this.setBoardFile(file);
		}
	}

	async setBoardFile(file: TFile | null): Promise<void> {
		this.boardFile = file;
		await this.loadAndRender();
	}

	/** Public reload used by the plugin to refresh all boards after settings change. */
	async refresh(): Promise<void> {
		await this.loadAndRender();
	}

	getBoardFilePath(): string | null {
		return this.boardFile?.path ?? null;
	}

	/** Load tasks and re-render the board */
	private async loadAndRender(): Promise<void> {
		const manager = this.plugin?.manager;

		if (!this.boardFile) {
			this.renderLoading();
			return;
		}

		const tasks: TaskFileSchema[] = [];
		let config: BoardConfig = DEFAULT_BOARD_CONFIG;

		try {
			if (manager) {
				const result = await manager.getTasksForBoard(this.boardFile);
				if (result.success && result.data) {
					tasks.push(...result.data);
				} else {
					console.error('ColorCoder: getTasksForBoard failed', result.error);
				}
				config = await manager.readConfig(this.boardFile);
			}
		} catch (e) {
			console.error('ColorCoder: loadAndRender error', e);
		}

		this.tasks = tasks;
		this.renderBoard(config);
	}

	private renderLoading(): void {
		if (!this.root) return;
		this.root.render(React.createElement('div', { className: 'board-empty' }, 'Loading…'));
	}

	private async handleGroupByChange(property: string): Promise<void> {
		if (!this.boardFile) return;
		const manager = this.plugin?.manager;
		await manager?.updateViewConfig(this.boardFile, (view: ViewConfig) => ({
			...view,
			groupByColumnId: property,
		}));
		await this.loadAndRender();
	}

	private async handleSwimlaneByChange(property: string): Promise<void> {
		if (!this.boardFile) return;
		const manager = this.plugin?.manager;
		await manager?.updateViewConfig(this.boardFile, (view: ViewConfig) => ({
			...view,
			swimlaneColumnId: property,
		}));
		await this.loadAndRender();
	}

	private async handleToggleColumnHidden(columnId: string): Promise<void> {
		if (!this.boardFile) return;
		const manager = this.plugin?.manager;
		const hidden = new Set(this.currentView.hiddenGroups ?? []);
		if (hidden.has(columnId)) hidden.delete(columnId);
		else hidden.add(columnId);
		const newView: ViewConfig = { ...this.currentView, hiddenGroups: [...hidden] };
		await manager?.updateViewConfig(this.boardFile, () => newView);
		// Hiding a group only changes the view — the tasks are untouched, so
		// re-render from the already-loaded tasks instead of re-reading every
		// task file (which is what made hiding feel slow).
		this.currentView = newView;
		this.currentConfig = { ...this.currentConfig, views: [newView] };
		this.renderBoard(this.currentConfig);
	}

	private openCustomize(): void {
		if (!this.boardFile) return;
		const manager = this.plugin?.manager;
		const view: ViewConfig = this.currentView;
		// Board schema wins; otherwise fall back to the default properties from Settings.
		const schema =
			this.currentConfig?.schema && this.currentConfig.schema.length > 0
				? this.currentConfig.schema
				: (this.plugin?.settings?.defaultBoardConfig?.schema ?? []);
		new CustomizeBoardModal(
			this.app,
			manager,
			this.boardFile,
			view,
			schema,
			this.tasks,
			manager?.getAvailableProperties(this.tasks) ?? [],
			this.currentConfig?.colorRules ?? [],
			this.currentConfig,
			() => this.plugin?.saveSettings(),
			() => void this.loadAndRender()
		).open();
	}

	private async openQuickAdd(config: BoardConfig): Promise<void> {
		if (!this.boardFile) return;
		const manager = this.plugin?.manager;
		if (!manager) return;
		// Board schema wins; otherwise fall back to the properties defined in Settings.
		const schema =
			config.schema && config.schema.length > 0
				? config.schema
				: (this.plugin?.settings?.defaultBoardConfig?.schema ?? []);
		const fieldNames = await manager.getEffectiveFieldNames(this.boardFile, config);
		new QuickAddModal(this.app, manager, this.boardFile, schema, fieldNames).open();
	}

	private async openTaskFile(task: TaskFileSchema): Promise<void> {
		if (!this.app) return;
		const file = this.app.vault?.getFileByPath(task._file);
		if (file) {
			// Always open in a new tab so the board leaf stays alive — the
			// system back action (Android) / mouse side back (PC) then returns
			// to the board (see the popstate handler in onOpen).
			const leaf = this.app.workspace.getLeaf('tab');
			// Seed the new leaf's navigation history with the board view so
			// Obsidian's OWN back handler navigates back to the board instead
			// of ALSO showing its "press back again to close the app" prompt
			// (which fires alongside our Capacitor listener).
			await leaf.setViewState(
				{ type: VIEW_TYPE_COLORCODER, state: { boardFilePath: this.boardFile?.path ?? null } },
				{ history: true }
			);
			const openState: OpenViewState & { history?: boolean } = { history: true };
			await leaf.openFile(file, openState);
			this.taskLeaves.push(leaf);
			history.pushState({ colorcoder: 'task' }, '');
		}
	}

	private openBodyPreview(task: TaskFileSchema): void {
		if (!this.app) return;
		new BodyPreviewModal(this.app, task).open();
	}

	/** Edit a card property's value inline (clicked a pill on the tile). */
	private openFieldValue(task: TaskFileSchema, field: string, config: BoardConfig): void {
		if (!this.app || !this.boardFile) return;
		// Board schema wins (type + options); otherwise infer the type from the
		// current value so the editor still picks the right control.
		const prop =
			config.schema?.find(c => c.id === field) ??
			{ id: field, name: field, type: inferPropertyType(task[field]), visible: true };
		new FieldValueModal(this.app, this.plugin?.manager, this.boardFile, task, prop).open();
	}

	private renderBoard(config: BoardConfig = DEFAULT_BOARD_CONFIG): void {
		if (!this.root) return;

		const manager = this.plugin?.manager;
		// Merge loaded view with DEFAULT_VIEW to ensure all defaults (e.g. boardHideEmpty)
		// are present even for boards created before the field was added.
		// Explicitly default boardHideEmpty to false (show empty groups) unless the
		// loaded view has it explicitly set to true.
		const loadedView = config.views?.[0];
		const view: ViewConfig = loadedView
			? { ...DEFAULT_VIEW, ...loadedView, boardHideEmpty: loadedView.boardHideEmpty === true }
			: DEFAULT_VIEW;
		this.currentView = view;
		this.currentConfig = config;
		const colorRules: ColorRule[] = config.colorRules ?? this.plugin?.settings?.colorRules ?? [];
		const properties = manager?.getAvailableProperties(this.tasks) ?? [];
		// Option order of the group-by property, for "Stable" column ordering.
		const groupByColumnId = resolveGroupField(view, properties);
		const groupSchema = config.schema?.find(c => c.id === groupByColumnId);
		const propertyOptions = groupSchema?.options?.map(o => o.value);
		// Per-board General settings (snapshotted at board creation). The plugin
		// settings only seed new boards — they never override an existing board.
		const pageSize = config.pageSize ?? 50;
		const colorGroupPanels = config.colorGroupPanels ?? false;
		const cardFontSize = config.cardFontSize ?? 14;
		const compactMode = config.compactMode ?? this.plugin?.settings?.compactMode ?? false;
		this.root.render(
			React.createElement(
				ErrorBoundary,
				null,
				React.createElement(BoardView, {
					tasks: this.tasks,
					view,
					colorRules,
					properties,
					pageSize,
					colorGroupPanels,
					cardFontSize,
					compactMode,
					propertyOptions,
					onGroupByChange: (property: string) => void this.handleGroupByChange(property),
					onSwimlaneByChange: (property: string) => void this.handleSwimlaneByChange(property),
					onToggleColumnHidden: (columnId: string) => void this.handleToggleColumnHidden(columnId),
					onCustomize: () => this.openCustomize(),
					onAddTask: () => void this.openQuickAdd(config),
					onCardClick: (task: TaskFileSchema) => void this.openTaskFile(task),
					onBodyPreview: (task: TaskFileSchema) => this.openBodyPreview(task),
					onFieldClick: (task: TaskFileSchema, field: string) => this.openFieldValue(task, field, config),
					onMoveTask: async (taskFile: string, toColumnId: string, beforeTaskFile?: string | null, swimlaneId?: string) => {
						// Column ids are `${groupByField}:${value}`; write the target
						// value to the same field that produced the column.
						let field = groupByColumnId;
						let value = toColumnId;
						if (toColumnId.startsWith('__ungrouped__:')) {
							// Dropping on "Ungrouped": clear the group field.
							field = toColumnId.slice('__ungrouped__:'.length);
							value = '';
						} else if (toColumnId.includes(':')) {
							field = toColumnId.slice(0, toColumnId.indexOf(':'));
							value = toColumnId.slice(toColumnId.indexOf(':') + 1);
						}
						// If dropped into a swimlane, also update the swimlane field.
						let swimlaneField: string | undefined;
						let swimlaneValue: string | undefined;
						if (swimlaneId) {
							if (swimlaneId.startsWith('__ungrouped__:')) {
								swimlaneField = swimlaneId.slice('__ungrouped__:'.length);
								swimlaneValue = '';
							} else if (swimlaneId.includes(':')) {
								swimlaneField = swimlaneId.slice(0, swimlaneId.indexOf(':'));
								swimlaneValue = swimlaneId.slice(swimlaneId.indexOf(':') + 1);
							}
						}
						if (manager && this.boardFile) {
							const boardFile = this.boardFile;
							const task = this.tasks.find(t => t._file === taskFile) ?? null;
							const groupKeyOf = (fieldName: string, raw: unknown): string => {
								const str = raw === undefined || raw === null || raw === '' ? '' : valueToString(raw).trim();
								return str === '' ? `__ungrouped__:${fieldName}` : `${fieldName}:${str}`;
							};
							const fromGroup: DropGroup | null = task
								? {
										swimlaneId: swimlaneField ? groupKeyOf(swimlaneField, task[swimlaneField]) : null,
										columnId: groupKeyOf(field, task[field]),
								  }
								: null;
							const toGroup: DropGroup = { swimlaneId: swimlaneId ?? null, columnId: toColumnId };
							const destinationFiles = (
								swimlaneId
									? buildSwimlanes(this.tasks, this.currentView, colorRules, propertyOptions, properties)
											.find(lane => lane.id === swimlaneId)
											?.columns.find(col => col.id === toColumnId)?.tasks
									: buildColumns(this.tasks, this.currentView, this.tasks, colorRules, propertyOptions, properties)
											.find(col => col.id === toColumnId)?.tasks
							)?.map(t => t._file) ?? [];
							const anchor = resolveInsertionAnchor({
								taskFile,
								fromGroup,
								toGroup,
								beforeTaskFile: beforeTaskFile ?? null,
								destinationFiles,
							});
							const order = applyTaskMoveToOrder({
								order: this.currentView.boardTaskOrder ?? {},
								taskFile,
								toColumnId,
								anchor,
								destinationFiles,
							});
							// Optimistic local update: modify the task in-memory so the
							// board re-renders instantly without a full reload.
							const taskIdx = this.tasks.findIndex(t => t._file === taskFile);
							if (taskIdx >= 0) {
								const updatedTask = { ...this.tasks[taskIdx] };
								updatedTask[field] = value;
								if (swimlaneField && swimlaneValue !== undefined) {
									updatedTask[swimlaneField] = swimlaneValue;
								}
								this.tasks[taskIdx] = updatedTask;
							}
							// Update local view config for immediate re-render.
							this.currentView = { ...this.currentView, boardTaskOrder: order };
							// Persist to disk — AWAIT the field updates so the optimistic
							// state doesn't get reverted by a re-render before the write completes.
							await manager.updateViewConfig(boardFile, (v: ViewConfig) => ({
								...v,
								boardTaskOrder: order,
							}));
							await manager.updateTaskField(boardFile, taskFile, field, value);
							if (swimlaneField && swimlaneValue !== undefined) {
								await manager.updateTaskField(boardFile, taskFile, swimlaneField, swimlaneValue);
							}
							// Reload board config to pick up any schema changes (e.g. new select options
							// adopted via autoAdoptSelectValue) and re-render.
							const updatedConfig = await manager.readConfig(boardFile);
							this.currentConfig = updatedConfig;
							this.renderBoard(updatedConfig);
						}
					},
				})
			)
		);
	}
}
