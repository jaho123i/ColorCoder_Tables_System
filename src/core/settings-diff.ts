import { ColorRule, ColumnSchema, GradientValueConfig } from '../types/index';

/**
 * Net diff between the state a settings surface had when it was opened and the
 * staged state when the user leaves it. The exit/apply summary is derived from
 * this diff, so an edit that is changed back to its original value cancels out
 * instead of being reported forever by an imperative dirty flag.
 *
 * Values are normalized before comparing: colors compare case/format
 * insensitively, optional fields compare against the defaults the editors
 * actually apply, objects compare key-order insensitively, and arrays compare
 * order-sensitively only where the order is meaningful (rule priority, custom
 * order, gradient points). Sets like hidden groups and card fields compare
 * order-insensitively.
 */

export type SortMode = 'asc' | 'desc' | 'custom' | 'stable';

export interface SortModeState {
	mode: SortMode;
	order: string[];
}

export interface SettingsSnapshot {
	board: {
		pageSize: number;
		colorGroupPanels: boolean;
		cardFontSize: number;
		compactMode: boolean;
		createdAtFieldName: string;
		updatedAtFieldName: string;
		boardFileName: string;
	};
	view: {
		groupSort: SortModeState;
		swimlaneSort: SortModeState | null;
		hiddenGroups: string[];
		showEmptyGroups: boolean;
		cardFields: string[];
	};
	schema: ColumnSchema[];
	rules: ColorRule[];
}

export interface SettingsDiff {
	pageSizeChanged: boolean;
	colorGroupPanelsChanged: boolean;
	cardFontSizeChanged: boolean;
	compactModeChanged: boolean;
	boardFileNameChanged: boolean;
	fieldNamesChanged: boolean;
	groupSortChanged: boolean;
	swimlaneSortChanged: boolean;
	hiddenGroupsChanged: boolean;
	emptyGroupsChanged: boolean;
	cardFieldsChanged: boolean;
	addedProperties: string[];
	removedProperties: string[];
	schemaDetailsChanged: boolean;
	ruleCountChanged: boolean;
	ruleDetailsChanged: boolean;
}

/** The gradient color defaults the shared editors fall back to. */
const GRADIENT_DEFAULTS = {
	start: '#4CAF50',
	end: '#F44336',
	text: '#FFFFFF',
} as const;

export function normalizeColor(value: string | null | undefined): string {
	if (!value) return '';
	let hex = value.trim().toLowerCase();
	if (/^#[0-9a-f]{3}$/.test(hex)) {
		hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
	}
	return hex;
}

function normalizeGradientValue(cfg: GradientValueConfig): Record<string, unknown> {
	return {
		value: cfg.value,
		auto: cfg.auto !== false,
		color: cfg.auto === false ? normalizeColor(cfg.color) : '',
		autoText: cfg.autoText !== false,
		textColor: cfg.autoText === false ? normalizeColor(cfg.textColor) : '',
	};
}

/** Canonical form of a color rule: legacy `kind` defaults to 'condition' and
 *  inert fields (colors of auto gradient points, gradient fields of condition
 *  rules) normalize to the same value regardless of how they are stored. */
export function normalizeRule(rule: ColorRule): Record<string, unknown> {
	const kind = rule.kind ?? 'condition';
	const gradient = kind === 'gradient';
	return {
		id: rule.id,
		name: rule.name,
		kind,
		columnId: rule.columnId,
		operator: rule.operator,
		value: rule.value,
		backgroundColor: normalizeColor(rule.backgroundColor),
		textColor: normalizeColor(rule.textColor),
		priority: rule.priority,
		gradientStart: gradient ? normalizeColor(rule.gradientStart ?? GRADIENT_DEFAULTS.start) : '',
		gradientEnd: gradient ? normalizeColor(rule.gradientEnd ?? GRADIENT_DEFAULTS.end) : '',
		gradientTextStart: gradient ? normalizeColor(rule.gradientTextStart ?? GRADIENT_DEFAULTS.text) : '',
		gradientTextEnd: gradient ? normalizeColor(rule.gradientTextEnd ?? GRADIENT_DEFAULTS.text) : '',
		gradientValues: gradient ? (rule.gradientValues ?? []).map(normalizeGradientValue) : [],
	};
}

/** Canonical form of a property definition, covering exactly the fields the
 *  shared property editor can change. Fields a type does not use normalize to
 *  null so stale leftovers never read as a change. */
export function normalizeSchemaProp(prop: ColumnSchema): Record<string, unknown> {
	const isSelect = prop.type === 'select' || prop.type === 'multiselect';
	return {
		id: prop.id,
		name: prop.name,
		type: prop.type,
		visible: prop.visible !== false,
		excluded: prop.excluded === true,
		autoUpdate: prop.type === 'lastEdit' ? (prop.autoUpdate ?? true) : null,
		withTime: prop.type === 'date' || prop.type === 'datetime' ? (prop.withTime ?? false) : null,
		refBoardPath: prop.type === 'reference' ? (prop.refBoardPath ?? '') : null,
		fieldName: prop.type === 'lastEdit' ? (prop.fieldName ?? prop.id) : null,
		options: isSelect
			? (prop.options ?? []).map(o => ({ value: o.value, color: normalizeColor(o.color) }))
			: null,
	};
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Structural equality that ignores object key order but keeps array order. */
export function normalizedEqual(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((item, i) => normalizedEqual(item, b[i]));
	}
	if (isPlainObject(a) && isPlainObject(b)) {
		const aKeys = Object.keys(a).sort();
		const bKeys = Object.keys(b).sort();
		if (aKeys.length !== bKeys.length || aKeys.some((k, i) => k !== bKeys[i])) return false;
		return aKeys.every(k => normalizedEqual(a[k], b[k]));
	}
	return false;
}

/** Set-style equality: same members, any order. */
export function setsEqual(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	const sortedA = [...a].sort();
	const sortedB = [...b].sort();
	return sortedA.every((v, i) => v === sortedB[i]);
}

/** A custom order only carries meaning in custom mode; other modes normalize
 *  to an empty order so switching custom → stable → custom with the original
 *  list never reads as a change. */
function sortKey(state: SortModeState | null): unknown {
	if (!state) return null;
	return { mode: state.mode, order: state.mode === 'custom' ? state.order : [] };
}

export function diffSettings(initial: SettingsSnapshot, current: SettingsSnapshot): SettingsDiff {
	const sortChanged = (a: SortModeState | null, b: SortModeState | null): boolean =>
		!normalizedEqual(sortKey(a), sortKey(b));

	const initIds = new Set(initial.schema.map(p => p.id));
	const curIds = new Set(current.schema.map(p => p.id));
	const removedProperties = initial.schema.filter(p => !curIds.has(p.id)).map(p => p.id);
	const addedProperties = current.schema.filter(p => !initIds.has(p.id)).map(p => p.id);
	const commonIds = initial.schema.filter(p => curIds.has(p.id)).map(p => p.id);
	const commonSet = new Set(commonIds);
	const schemaDetailsChanged = !normalizedEqual(
		initial.schema.filter(p => commonSet.has(p.id)).map(normalizeSchemaProp),
		current.schema.filter(p => commonSet.has(p.id)).map(normalizeSchemaProp)
	);

	const initRules = initial.rules.map(normalizeRule);
	const curRules = current.rules.map(normalizeRule);
	const ruleCountChanged = initRules.length !== curRules.length;
	const ruleDetailsChanged = !ruleCountChanged && !normalizedEqual(initRules, curRules);

	return {
		pageSizeChanged: initial.board.pageSize !== current.board.pageSize,
		colorGroupPanelsChanged: initial.board.colorGroupPanels !== current.board.colorGroupPanels,
		cardFontSizeChanged: initial.board.cardFontSize !== current.board.cardFontSize,
		compactModeChanged: initial.board.compactMode !== current.board.compactMode,
		boardFileNameChanged: initial.board.boardFileName !== current.board.boardFileName,
		fieldNamesChanged:
			initial.board.createdAtFieldName !== current.board.createdAtFieldName ||
			initial.board.updatedAtFieldName !== current.board.updatedAtFieldName,
		groupSortChanged: sortChanged(initial.view.groupSort, current.view.groupSort),
		swimlaneSortChanged: sortChanged(initial.view.swimlaneSort, current.view.swimlaneSort),
		hiddenGroupsChanged: !setsEqual(initial.view.hiddenGroups, current.view.hiddenGroups),
		emptyGroupsChanged: initial.view.showEmptyGroups !== current.view.showEmptyGroups,
		cardFieldsChanged: !setsEqual(initial.view.cardFields, current.view.cardFields),
		addedProperties,
		removedProperties,
		schemaDetailsChanged,
		ruleCountChanged,
		ruleDetailsChanged,
	};
}

/** True when at least one setting differs from the initial snapshot. */
export function settingsDiffHasChanges(diff: SettingsDiff): boolean {
	return (
		diff.pageSizeChanged ||
		diff.colorGroupPanelsChanged ||
		diff.cardFontSizeChanged ||
		diff.compactModeChanged ||
		diff.boardFileNameChanged ||
		diff.fieldNamesChanged ||
		diff.groupSortChanged ||
		diff.swimlaneSortChanged ||
		diff.hiddenGroupsChanged ||
		diff.emptyGroupsChanged ||
		diff.cardFieldsChanged ||
		diff.addedProperties.length > 0 ||
		diff.removedProperties.length > 0 ||
		diff.schemaDetailsChanged ||
		diff.ruleCountChanged ||
		diff.ruleDetailsChanged
	);
}
