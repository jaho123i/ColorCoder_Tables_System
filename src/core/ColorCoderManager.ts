import { App, parseYaml, stringifyYaml, TFile, TFolder, Vault } from 'obsidian';
import { BoardConfig, DEFAULT_BOARD_CONFIG, ViewConfig, DEFAULT_VIEW, ColumnSchema } from '../types/index';
import { TaskFileManager, FieldNames } from './task-file-manager';
import { PluginSettings } from '../types/plugin-settings';
import { TaskFileFrontmatter, TaskFileSchema } from '../types/task-schema';
import { inferPropertyType } from './property-types';
import { valueToString } from './value-utils';
import { adoptStatsIntoSchema, PropertyStat } from './property-adoption';

const BOARD_FILE_SUFFIX = '-board.md';

/**
 * Canonical keys injected by readTask that are NOT real properties in the
 * vault (they are pure inventions on every task). They clutter property
 * pickers, so they are hidden from every property list. Board config keys
 * (schema, views, colorRules, …) are NOT listed here — board files are
 * excluded from every scan (see getTasksForBoard / getVaultPropertyStats), so
 * their frontmatter never reaches the property list. `updatedAt` is kept: it
 * is a real auto-maintained field.
 */
const HALLUCINATED_KEYS = new Set([
	'id', 'title', 'createdAt', 'updatedAt',
]);

function parseFrontmatterBlock(content: string): { data: Record<string, unknown>; body: string } | null {
	const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)/);
	if (!match) return null;
	const parsed: unknown = match[1].trim() === '' ? {} : (parseYaml(match[1]) as unknown);
	if (parsed === null || parsed === undefined) return { data: {}, body: match[2] };
	if (typeof parsed !== 'object' || Array.isArray(parsed)) return null;
	return { data: parsed as Record<string, unknown>, body: match[2] };
}

function isUnknownArray(value: unknown): value is unknown[] {
	return Array.isArray(value);
}

function stringifyFrontmatterObject(data: Record<string, unknown>): string {
	const yaml = stringifyYaml(data).replace(/\n+$/, '');
	return `---\n${yaml}\n---`;
}

export class ColorCoderManager {
	private readonly taskFileManager: TaskFileManager;
	readonly settings: PluginSettings;

	constructor(private app: App, private databaseFileName: string, settings?: PluginSettings) {
		this.settings = settings ?? emptySettings();
		this.taskFileManager = new TaskFileManager({ app, settings: this.settings });
	}

	/** Resolved database file base name. An empty global setting means "use the
	 *  default" — it must NOT fall back to the name the plugin loaded with,
	 *  otherwise clearing the field would keep using the last-used name. */
	private getDatabaseFileName(): string {
		return (this.settings?.databaseFileName || 'ColorCoder-board')
			.replace(/\.json$/i, '')
			.replace(/\.md$/i, '');
	}

	isBoardFile(file: TFile): boolean {
		const configured = this.getDatabaseFileName();
		const nameMatches = file.name === `${configured}.md` || file.name.endsWith(BOARD_FILE_SUFFIX);
		const cache = this.app.metadataCache?.getFileCache(file);
		if (cache) {
			const fm = cache.frontmatter;
			if (fm?.['ccBoard'] === true) return true;
			if (Array.isArray(fm?.schema) || Array.isArray(fm?.views)) return true;
			return false;
		}
		return nameMatches;
	}

	private getFolder(folderPath: string): TFolder | null {
		if (!folderPath || folderPath === '/') return this.app.vault.getRoot();
		const folder = this.app.vault.getAbstractFileByPath(folderPath);
		return folder instanceof TFolder ? folder : null;
	}

	getBoardFileInFolder(folderPath: string): TFile | null {
		const folder = this.getFolder(folderPath);
		if (!folder) return null;
		const board = folder.children.find((child): child is TFile => child instanceof TFile && child.extension === 'md' && this.isBoardFile(child));
		return board ?? null;
	}

	async createBoard(folderPath: string): Promise<TFile> {
		const existing = this.getBoardFileInFolder(folderPath);
		if (existing) return existing;

		// Read the live setting so renaming in Settings takes effect on new boards.
		// The board file is named exactly after the configured database file name
		// (no "-board" suffix appended) — the user's name is used verbatim. If a
		// non-board file already uses that name, pick a numbered variant.
		const base = this.getDatabaseFileName();
		const folder = folderPath.replace(/\/+$/, '');
		let boardName = `${base}.md`;
		let filePath = folder ? `${folder}/${boardName}` : boardName;
		let n = 2;
		while (this.app.vault.getAbstractFileByPath(filePath)) {
			boardName = `${base} ${n}.md`;
			filePath = folder ? `${folder}/${boardName}` : boardName;
			n++;
		}
		const folderStats = await this.getFolderPropertyStats(folderPath);
		const excluded = new Set(this.settings?.excludedProperties ?? []);
		const schema = adoptStatsIntoSchema(
			folderStats,
			this.settings?.defaultBoardConfig?.schema ?? [],
			excluded
		);
		// Snapshot the current global General settings into the board so it is
		// self-contained: later global changes never override this board.
		const globalRules = this.settings?.colorRules ?? [];
		const colorRules = globalRules.length > 0
			? globalRules.map(r => ({ ...r }))
			: [];
		const config: BoardConfig = {
			...DEFAULT_BOARD_CONFIG,
			schema,
			pageSize: this.settings?.pageSize,
			colorGroupPanels: this.settings?.colorGroupPanels,
			cardFontSize: this.settings?.cardFontSize,
			compactMode: this.settings?.compactMode,
			createdAtFieldName: this.settings?.createdAtFieldName,
			updatedAtFieldName: this.settings?.updatedAtFieldName,
			colorRules,
		};
		const content = serializeBoardConfig(config);
		return this.app.vault.create(filePath, content);
	}

	/** Rename the board's database file (Customize → General). The file name IS
	 *  the board's database file name, so no separate config value is stored.
	 *  Returns the renamed TFile so callers can keep working on the new path
	 *  (the old TFile reference may be stale after vault.rename). */
	async renameBoardFile(file: TFile, newName: string): Promise<TFile | null> {
		const name = newName.trim().replace(/\.md$/i, '').replace(/[\\/:*?"<>|]/g, '-');
		if (!name || name === file.basename) return null;
		try {
			const folder = file.parent?.path ?? '';
			const newPath = `${folder}/${name}.md`;
			await this.app.vault.rename(file, newPath);
			return this.app.vault.getFileByPath(newPath) ?? null;
		} catch (e) {
			console.error('ColorCoder: renameBoardFile failed', e);
			return null;
		}
	}

	getAllBoards(): TFile[] {
		const boards: TFile[] = [];
		const visit = (folder: TFolder) => {
			for (const child of folder.children) {
				if (child instanceof TFile && child.extension === 'md' && this.isBoardFile(child)) {
					boards.push(child);
				} else if (child instanceof TFolder) {
					visit(child);
				}
			}
		};
		visit(this.app.vault.getRoot());
		return boards;
	}

	async readConfig(file: TFile): Promise<BoardConfig> {
		return deserializeBoardConfig(this.app.vault, file);
	}

	/** Load tasks from the folder containing the given board file */
	async getTasksForBoard(file: TFile): Promise<ReturnType<TaskFileManager['getTasksInFolder']>> {
		const folderPath = file.parent?.path ?? '';
		const config = await this.readConfig(file);
		const schema = config.schema.length > 0
			? config.schema
			: (this.settings?.defaultBoardConfig?.schema ?? []);
		const typeMap: Record<string, string> = {};
		for (const prop of schema) typeMap[prop.id] = prop.type;
		const names = await this.getEffectiveFieldNames(file, config);
		const result = await this.taskFileManager.getTasksInFolder(folderPath, true, typeMap, names);
		// Board files are ColorCoder system files, not tasks — drop every one of
		// them (not just the current board) so their config frontmatter
		// (pageSize, cardFontSize, colorRules, …) never leaks into the board or
		// the property list, even when several boards share a folder.
		if (result.success && result.data) {
			result.data = result.data.filter(t => {
				if (t._file === file.path) return false;
				const f = this.app.vault.getFileByPath?.(t._file) ?? this.app.vault.getAbstractFileByPath?.(t._file);
				return f instanceof TFile && f.extension === 'md' ? !this.isBoardFile(f) : true;
			});
			// Auto-adopt any newly detected task properties into the board schema
			// so they get typed, appear in Quick Add, and persist.
			await this.autoAdoptProperties(file, result.data);
		}
		return result;
	}

	/**
	 * Auto-adopt newly detected task properties into the board's schema so they
	 * get typed, appear in Quick Add, and persist. Mirrors the General-level
	 * auto-adoption (Settings → Properties) but scoped to this board's tasks.
	 * Properties the user explicitly removed (excluded) are never re-added.
	 * Also adopts new values for existing select/multiselect properties.
	 */
	async autoAdoptProperties(file: TFile, tasks: TaskFileSchema[]): Promise<void> {
		const config = await this.readConfig(file);
		const existing = new Set(config.schema.map(p => p.id));
		const excluded = new Set(config.schema.filter(p => p.excluded).map(p => p.id));
		const detected = this.getAvailableProperties(tasks);
		const fresh = detected.filter(id => !existing.has(id) && !excluded.has(id));
		let changed = false;

		// Add new properties
		for (const id of fresh) {
			config.schema.push({ id, name: id, type: 'text', visible: true });
			changed = true;
		}

		// Adopt new values for existing select/multiselect properties
		for (const prop of config.schema) {
			if (prop.type === 'select' || prop.type === 'multiselect') {
				const options = prop.options ?? [];
				const have = new Set(options.map(o => o.value));
				// Collect all distinct values for this property across tasks
				const values = new Set<string>();
				for (const task of tasks) {
					const v = task[prop.id];
					if (v === undefined || v === null || v === '') continue;
					if (Array.isArray(v)) {
						for (const item of v) values.add(valueToString(item));
					} else {
						values.add(valueToString(v));
					}
				}
				for (const v of values) {
					if (v.trim() !== '' && !have.has(v)) {
						options.push({ value: v });
						have.add(v);
						changed = true;
					}
				}
				if (options.length > 0) {
					prop.options = options;
				}
			}
		}

		if (changed) {
			await this.app.vault.modify(file, serializeBoardConfig(config));
		}
	}

	/** Effective timestamp field names for a board. Boards are self-contained:
	 *  their own config wins; otherwise the canonical defaults are used. The
	 *  plugin settings only seed NEW boards (see createBoard). */
	async getEffectiveFieldNames(file?: TFile | null, config?: BoardConfig): Promise<FieldNames> {
		let board = config;
		if (!board && file) board = await this.readConfig(file);
		return {
			createdAt: board?.createdAtFieldName ?? 'Created At',
			updatedAt: board?.updatedAtFieldName ?? 'Updated At',
		};
	}

	/** Update an arbitrary frontmatter field (used when dragging onto a group-by column). */
	async updateTaskField(boardFile: TFile, taskPath: string, fieldId: string, value: unknown): Promise<boolean> {
		const names = await this.getEffectiveFieldNames(boardFile);
		const result = await this.taskFileManager.updateTask(taskPath, { [fieldId]: value }, names);
		if (result.success) {
			// Auto-adopt new values into select/multiselect property options.
			await this.autoAdoptSelectValue(boardFile, fieldId, value);
		}
		return result.success;
	}

	/** If the field is a select/multiselect and the value isn't in its options, add it. */
	private async autoAdoptSelectValue(boardFile: TFile, fieldId: string, value: unknown): Promise<void> {
		if (value === undefined || value === null || value === '') return;
		const config = await this.readConfig(boardFile);
		const prop = config.schema?.find(p => p.id === fieldId);
		if (!prop || (prop.type !== 'select' && prop.type !== 'multiselect')) return;
		const options = prop.options ?? [];
		const values = Array.isArray(value) ? value : [value];
		let changed = false;
		for (const v of values) {
			const strValue = valueToString(v);
			if (options.some(o => o.value === strValue)) continue;
			options.push({ value: strValue });
			changed = true;
		}
		if (changed) {
			await this.app.vault.modify(boardFile, serializeBoardConfig(config));
		}
	}

	/** Remove frontmatter properties used in fewer than `minUses` task files. */
	async cleanupRareProperties(minUses: number = 10): Promise<ReturnType<TaskFileManager['cleanupRareProperties']>> {
		return this.taskFileManager.cleanupRareProperties(minUses);
	}

	/** Create a task file in the given folder (used by the Quick Add modal) */
	async createTask(
		folderPath: string,
		initialData: Partial<TaskFileFrontmatter>,
		opts?: { fileName?: string },
		boardFile?: TFile | null
	): Promise<ReturnType<TaskFileManager['createTask']>> {
		const names = await this.getEffectiveFieldNames(boardFile ?? null);
		return this.taskFileManager.createTask(folderPath, initialData, opts, names);
	}

	/**
	 * Rename an auto-maintained timestamp field. For a specific board this
	 * rewrites the frontmatter key in every task file under the board folder
	 * and updates the board config. Without a board it only updates the plugin
	 * default (new tasks use it; existing files are not rewritten).
	 */
	async renameTimestampField(
		boardFile: TFile | null,
		kind: 'createdAt' | 'updatedAt',
		oldName: string,
		newName: string
	): Promise<boolean> {
		const key = newName.trim();
		if (!key || key === oldName) return false;

		if (!boardFile) {
			// Global default: update the setting + the default schema's Last edit.
			if (kind === 'updatedAt') this.settings.updatedAtFieldName = key;
			else this.settings.createdAtFieldName = key;
			const schema = this.settings?.defaultBoardConfig?.schema ?? [];
			if (kind === 'updatedAt') {
				const lastEdit = schema.find((p: ColumnSchema) => p.type === 'lastEdit');
				if (lastEdit) {
					lastEdit.id = key;
					lastEdit.fieldName = key;
				}
			}
			return true;
		}

		try {
			// Board-specific: rewrite the key in every task file in the folder.
			const folder = boardFile.parent?.path ?? '';
			const folderFile = this.app.vault.getAbstractFileByPath(folder);
			const files = this.collectMarkdownFiles(folderFile instanceof TFolder ? folderFile : null);
			for (const file of files) {
				if (file.path === boardFile.path) continue;
				const content = await this.app.vault.read(file);
				const block = parseFrontmatterBlock(content);
				if (!block || !(oldName in block.data)) continue;
				const updated: Record<string, unknown> = {};
				for (const [k, v] of Object.entries(block.data)) {
					updated[k === oldName ? key : k] = v;
				}
				const newContent = `${stringifyFrontmatterObject(updated)}\n${block.body}`;
				await this.app.vault.modify(file, newContent);
			}

			// Update the board config (and the schema's Last edit field).
			const config = await this.readConfig(boardFile);
			if (kind === 'updatedAt') {
				config.updatedAtFieldName = key;
				const lastEdit = config.schema.find((p: ColumnSchema) => p.type === 'lastEdit');
				if (lastEdit) {
					lastEdit.id = key;
					lastEdit.fieldName = key;
				}
			} else {
				config.createdAtFieldName = key;
			}
			await this.app.vault.modify(boardFile, serializeBoardConfig(config));
			return true;
		} catch (e) {
			console.error('ColorCoder: renameTimestampField failed', e);
			return false;
		}
	}

	/** Update arbitrary board-config fields and persist the whole board file. */
	async updateBoardConfig(file: TFile, updater: (config: BoardConfig) => BoardConfig): Promise<boolean> {
		try {
			const config = await this.readConfig(file);
			const content = serializeBoardConfig(updater(config));
			await this.app.vault.modify(file, content);
			return true;
		} catch (e) {
			console.error('ColorCoder: failed to update board config', e);
			return false;
		}
	}

	private collectMarkdownFiles(folder: TFolder | null): TFile[] {
		if (!folder) return [];
		const files: TFile[] = [];
		for (const child of folder.children) {
			if (child instanceof TFile && child.extension === 'md') files.push(child);
			else if (child instanceof TFolder) files.push(...this.collectMarkdownFiles(child));
		}
		return files;
	}

	/** Collect every property name present across the given tasks (for schema auto-inference). */
	getAvailableProperties(tasks: TaskFileSchema[]): string[] {
		const keys = new Set<string>();
		for (const task of tasks) {
			for (const key of Object.keys(task)) {
				if (key.startsWith('_')) continue;
				if (HALLUCINATED_KEYS.has(key)) continue;
				keys.add(key);
			}
		}
		// Drop keys that carry no value on any task. Anything with data anywhere
		// is kept.
		return [...keys].filter(key => tasks.some(t => !isEmptyValue(t[key]))).sort();
	}

	/**
	 * Scan markdown files in a specific folder (board range) and return property stats.
	 * Used to gather pre-existing properties when creating a new board.
	 */
	async getFolderPropertyStats(folderPath: string, fieldNames?: FieldNames): Promise<PropertyStat[]> {
		const folder = this.getFolder(folderPath);
		if (!folder) return [];
		const files = this.collectMarkdownFiles(folder).filter(
			(f: TFile) => !f.path.startsWith(`${this.app.vault.configDir}/`) && !this.isBoardFile(f)
		);
		return this.getPropertyStats(files, fieldNames);
	}

	/**
	 * Scan every markdown file in the vault (excluding .obsidian) and report
	 * each property's usage count, distinct non-empty values, and inferred
	 * type. Powers the Settings properties table so all *existing* properties
	 * can be typed, not just the ones already in the schema.
	 */
	async getVaultPropertyStats(fieldNames?: FieldNames): Promise<PropertyStat[]> {
		const files = (this.app.vault.getMarkdownFiles?.() ?? []).filter(
			(f: TFile) => !f.path.startsWith(`${this.app.vault.configDir}/`) && !this.isBoardFile(f)
		);
		return this.getPropertyStats(files, fieldNames);
	}

	private async getPropertyStats(files: TFile[], fieldNames?: FieldNames): Promise<PropertyStat[]> {
		const timestampFields = new Set([
			fieldNames?.createdAt ?? this.settings?.createdAtFieldName ?? 'Created At',
			fieldNames?.updatedAt ?? this.settings?.updatedAtFieldName ?? 'Updated At',
		].filter(Boolean));
		const stats = new Map<
			string,
			{ key: string; count: number; values: Set<string>; type: string }
		>();

		const addValues = (target: Set<string>, value: unknown) => {
			if (Array.isArray(value)) {
				for (const v of value) {
					if (v === null || v === undefined || v === '') continue;
					target.add(valueToString(v));
				}
				return;
			}
			if (value === null || value === undefined || value === '') return;
			target.add(valueToString(value));
		};

		const processFrontmatter = (fm: Record<string, unknown>) => {
			for (const [key, value] of Object.entries(fm)) {
				if (key.startsWith('_')) continue;
				if (HALLUCINATED_KEYS.has(key)) continue;
				if (timestampFields.has(key)) continue;
				const entry = stats.get(key) ?? { key, count: 0, values: new Set<string>(), type: 'text' };
				entry.count += 1;
				addValues(entry.values, value);
				const t = inferPropertyType(value);
				if (t === 'datetime' || (t === 'date' && entry.type !== 'datetime')) entry.type = t;
				else if ((t === 'checkbox' || t === 'number' || t === 'multiselect') && entry.type === 'text') entry.type = t;
				stats.set(key, entry);
			}
		};

		const cache = this.app.metadataCache;
		if (cache?.getFileCache) {
			for (const file of files) {
				try {
					const fm = cache.getFileCache(file)?.frontmatter;
					if (fm) processFrontmatter(fm);
				} catch {
					// skip unreadable files
				}
			}
		} else {
			await Promise.all(files.map(async (file: TFile) => {
				try {
					const content = await this.app.vault.read(file);
					const block = parseFrontmatterBlock(content);
					if (!block) return;
					processFrontmatter(block.data);
				} catch {
					// skip unreadable files
				}
			}));
		}

		return [...stats.values()]
			.map(s => ({ key: s.key, count: s.count, values: [...s.values], type: s.type }))
			.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
	}

	/** Update the schema (property definitions) of a board file and persist it. */
	async updateBoardSchema(file: TFile, schema: ColumnSchema[]): Promise<boolean> {
		try {
			const config = await this.readConfig(file);
			const content = serializeBoardConfig({ ...config, schema });
			await this.app.vault.modify(file, content);
			return true;
		} catch (e) {
			console.error('ColorCoder: failed to update board schema', e);
			return false;
		}
	}

	/** Delete a property from the board schema and strip its values from every
	 *  task file in the board folder. */
	async deleteProperty(boardFile: TFile, propertyId: string): Promise<boolean> {
		try {
			const config = await this.readConfig(boardFile);
			config.schema = config.schema.filter(p => p.id !== propertyId);
			await this.app.vault.modify(boardFile, serializeBoardConfig(config));
			const folder = boardFile.parent?.path ?? '';
			await this.taskFileManager.deletePropertyValues(folder, propertyId);
			return true;
		} catch (e) {
			console.error('ColorCoder: failed to delete property', e);
			return false;
		}
	}

	/** Strip a property's values from every task file in the vault (General settings). */
	async deletePropertyVaultWide(propertyId: string): Promise<boolean> {
		try {
			await this.taskFileManager.deletePropertyValues('', propertyId);
			return true;
		} catch (e) {
			console.error('ColorCoder: failed to delete property vault-wide', e);
			return false;
		}
	}

	/** One-time migration: boards created before per-board color rules existed
	 *  have no snapshot. Copy the current global rules into them so later global
	 *  changes (e.g. deleting a rule) never affect existing boards. */
	async migrateBoardColorRules(): Promise<number> {
		const boards = this.getAllBoards();
		let migrated = 0;
		for (const b of boards) {
			const config = await this.readConfig(b);
			if (config.colorRules) continue;
			config.colorRules = (this.settings?.colorRules ?? []).map(r => ({ ...r }));
			await this.app.vault.modify(b, serializeBoardConfig(config));
			migrated++;
		}
		return migrated;
	}

	/** Override every board with the current plugin defaults (schema, view,
	 *  per-board settings and color rules). Explicit user action — the defaults
	 *  never touch existing boards otherwise. */
	async applyDefaultsToAllBoards(): Promise<number> {
		const defaults = this.settings?.defaultBoardConfig;
		const boards = this.getAllBoards();
		for (const b of boards) {
			const config = await this.readConfig(b);
			const newConfig: BoardConfig = {
				...config,
				schema: (defaults?.schema ?? []).map(p => ({ ...p })),
				views: defaults?.views && defaults.views.length > 0 ? defaults.views.map(v => ({ ...v })) : config.views,
				pageSize: this.settings?.pageSize,
				colorGroupPanels: this.settings?.colorGroupPanels,
				cardFontSize: this.settings?.cardFontSize,
				compactMode: this.settings?.compactMode,
				createdAtFieldName: this.settings?.createdAtFieldName,
				updatedAtFieldName: this.settings?.updatedAtFieldName,
				colorRules: (this.settings?.colorRules ?? []).map(r => ({ ...r })),
			};
			await this.app.vault.modify(b, serializeBoardConfig(newConfig));
		}
		return boards.length;
	}

	/** Update a field on the first view of a board file and persist the change. */
	async updateViewConfig(file: TFile, updater: (view: ViewConfig) => ViewConfig): Promise<boolean> {
		try {
			const config = await this.readConfig(file);
			const views = config.views && config.views.length > 0 ? config.views : [DEFAULT_VIEW];
			const updated = updater(views[0]);
			views[0] = updated;
			const content = serializeBoardConfig({ ...config, views });
			await this.app.vault.modify(file, content);
			return true;
		} catch (e) {
			console.error('ColorCoder: failed to update view config', e);
			return false;
		}
	}
}

function emptySettings(): PluginSettings {
	return {
		databaseFileName: 'ColorCoder-board',
		defaultBoardConfig: DEFAULT_BOARD_CONFIG,
		colorRules: [],
	};
}

/** True when a property value is effectively empty (blank / null / empty array or object). */
function isEmptyValue(value: unknown): boolean {
	if (value === undefined || value === null || value === '') return true;
	if (Array.isArray(value)) return value.length === 0;
	if (typeof value === 'object') return Object.keys(value).length === 0;
	return false;
}

export function serializeBoardConfig(config: BoardConfig): string {
	const frontmatter: Record<string, unknown> = {
		ccBoard: true,
		schema: config.schema,
		views: config.views,
	};
	if (config.pageSize !== undefined) frontmatter.pageSize = config.pageSize;
	if (config.colorGroupPanels !== undefined) frontmatter.colorGroupPanels = config.colorGroupPanels;
	if (config.cardFontSize !== undefined) frontmatter.cardFontSize = config.cardFontSize;
	if (config.compactMode !== undefined) frontmatter.compactMode = config.compactMode;
	if (config.createdAtFieldName) frontmatter.createdAtFieldName = config.createdAtFieldName;
	if (config.updatedAtFieldName) frontmatter.updatedAtFieldName = config.updatedAtFieldName;
	if (config.colorRules) frontmatter.colorRules = config.colorRules;
	return stringifyFrontmatterObject(frontmatter);
}

export async function deserializeBoardConfig(vault: Vault, file: TFile): Promise<BoardConfig> {
	const content = await vault.cachedRead(file);
	try {
		const block = parseFrontmatterBlock(content);
		if (!block) return DEFAULT_BOARD_CONFIG;
		const fm = block.data;
		const schema = isUnknownArray(fm.schema) ? (fm.schema as BoardConfig['schema']) : [];
		const views = isUnknownArray(fm.views) ? (fm.views as BoardConfig['views']) : [];
		const pageSize = fm.pageSize;
		const colorGroupPanels = fm.colorGroupPanels;
		const cardFontSize = fm.cardFontSize;
		const compactMode = fm.compactMode;
		const createdAtFieldName = fm.createdAtFieldName;
		const updatedAtFieldName = fm.updatedAtFieldName;
		const colorRules = isUnknownArray(fm.colorRules) ? (fm.colorRules as BoardConfig['colorRules']) : undefined;
		return {
			schema,
			views,
			pageSize: typeof pageSize === 'number' ? pageSize : undefined,
			colorGroupPanels: typeof colorGroupPanels === 'boolean' ? colorGroupPanels : undefined,
			cardFontSize: typeof cardFontSize === 'number' ? cardFontSize : undefined,
			compactMode: typeof compactMode === 'boolean' ? compactMode : undefined,
			createdAtFieldName: typeof createdAtFieldName === 'string' ? createdAtFieldName : undefined,
			updatedAtFieldName: typeof updatedAtFieldName === 'string' ? updatedAtFieldName : undefined,
			colorRules,
		};
	} catch {
		return DEFAULT_BOARD_CONFIG;
	}
}
