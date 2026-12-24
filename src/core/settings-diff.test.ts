import { describe, it, expect } from 'vitest';
import { ColumnSchema, ColorRule, SelectOption } from '../types/index';
import { SettingsSnapshot, diffSettings, settingsDiffHasChanges, normalizeColor, normalizedEqual } from './settings-diff';

const snapshot = (overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot => ({
	board: {
		pageSize: 50,
		colorGroupPanels: false,
		cardFontSize: 14,
		compactMode: false,
		createdAtFieldName: 'Created At',
		updatedAtFieldName: 'Updated At',
		boardFileName: 'Board',
	},
	view: {
		groupSort: { mode: 'stable', order: [] },
		swimlaneSort: null,
		hiddenGroups: [],
		showEmptyGroups: true,
		cardFields: [],
	},
	schema: [],
	rules: [],
	...overrides,
});

const rule = (overrides: Partial<ColorRule> = {}): ColorRule => ({
	id: 'rule-1',
	name: 'High priority',
	kind: 'condition',
	columnId: 'priority',
	operator: 'is',
	value: 'high',
	backgroundColor: '#FF0000',
	textColor: '#FFFFFF',
	priority: 3,
	...overrides,
});

const prop = (overrides: Partial<ColumnSchema> = {}): ColumnSchema => ({
	id: 'priority',
	name: 'Priority',
	type: 'select',
	visible: true,
	...overrides,
});

describe('normalizeColor', () => {
	it('compares colors case- and format-insensitively', () => {
		expect(normalizeColor('#FF0000')).toBe(normalizeColor('#ff0000'));
		expect(normalizeColor('#F0A')).toBe('#ff00aa');
		expect(normalizeColor(undefined)).toBe('');
	});
});

describe('normalizedEqual', () => {
	it('ignores object key order', () => {
		expect(normalizedEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
		expect(normalizedEqual({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
	});

	it('keeps array order significant', () => {
		expect(normalizedEqual([1, 2], [2, 1])).toBe(false);
		expect(normalizedEqual([{ x: 1 }], [{ x: 1 }])).toBe(true);
	});
});

describe('settings exit summary net diff', () => {
	it('reports no changes when a color is changed back to the original', () => {
		const initial = snapshot({ rules: [rule()] });
		// change away, then back
		const changed = snapshot({ rules: [rule({ backgroundColor: '#0000FF' })] });
		const final = snapshot({ rules: [rule({ backgroundColor: '#FF0000' })] });
		expect(settingsDiffHasChanges(diffSettings(initial, changed))).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, final))).toBe(false);
	});

	it('reports no changes for case-only color differences', () => {
		const initial = snapshot({ rules: [rule()] });
		const current = snapshot({ rules: [rule({ backgroundColor: '#ff0000' })] });
		expect(settingsDiffHasChanges(diffSettings(initial, current))).toBe(false);
	});

	it('reports a persisted color change', () => {
		const initial = snapshot({ rules: [rule()] });
		const current = snapshot({ rules: [rule({ backgroundColor: '#00AA00' })] });
		const diff = diffSettings(initial, current);
		expect(diff.ruleDetailsChanged).toBe(true);
		expect(diff.ruleCountChanged).toBe(false);
		expect(settingsDiffHasChanges(diff)).toBe(true);
	});

	it('treats legacy kind: undefined as condition', () => {
		const initial = snapshot({ rules: [rule({ kind: undefined })] });
		const current = snapshot({ rules: [rule({ kind: 'condition' })] });
		expect(settingsDiffHasChanges(diffSettings(initial, current))).toBe(false);
	});

	it('ignores inert colors stored on auto gradient points', () => {
		const gradient = (color?: string): ColorRule => ({
			...rule({
				kind: 'gradient',
				gradientStart: '#4CAF50',
				gradientEnd: '#F44336',
			}),
			gradientValues: [{ value: 'high', auto: true, autoText: true, color }],
		});
		const initial = snapshot({ rules: [gradient()] });
		const current = snapshot({ rules: [gradient('#123456')] });
		expect(settingsDiffHasChanges(diffSettings(initial, current))).toBe(false);
	});

	it('reports gradient point color overrides and reverts them cleanly', () => {
		const gradient = (color: string | undefined, auto: boolean): ColorRule => ({
			...rule({ kind: 'gradient', gradientStart: '#4CAF50', gradientEnd: '#F44336' }),
			gradientValues: [{ value: 'high', auto, autoText: true, color }],
		});
		const initial = snapshot({ rules: [gradient(undefined, true)] });
		const overridden = snapshot({ rules: [gradient('#112233', false)] });
		expect(settingsDiffHasChanges(diffSettings(initial, overridden))).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, snapshot({ rules: [gradient(undefined, true)] })))).toBe(false);
	});

	it('reports rule add, remove and reorder; a revert cancels out', () => {
		const a = rule({ id: 'a', priority: 2 });
		const b = rule({ id: 'b', priority: 1 });
		const initial = snapshot({ rules: [a, b] });

		const added = snapshot({ rules: [a, b, rule({ id: 'c', priority: 0 })] });
		expect(diffSettings(initial, added).ruleCountChanged).toBe(true);

		const removed = snapshot({ rules: [a] });
		expect(diffSettings(initial, removed).ruleCountChanged).toBe(true);

		const reordered = snapshot({ rules: [b, a] });
		const reorderDiff = diffSettings(initial, reordered);
		expect(reorderDiff.ruleCountChanged).toBe(false);
		expect(reorderDiff.ruleDetailsChanged).toBe(true);

		expect(settingsDiffHasChanges(diffSettings(initial, snapshot({ rules: [a, b] })))).toBe(false);
	});

	it('ignores key order inside rule objects', () => {
		const shuffled = { ...rule(), backgroundColor: '#FF0000', textColor: '#FFFFFF', value: 'high', operator: 'is' as const, columnId: 'priority' };
		const initial = snapshot({ rules: [rule()] });
		const current = snapshot({ rules: [shuffled] });
		expect(settingsDiffHasChanges(diffSettings(initial, current))).toBe(false);
	});

	it('reports board value changes and reverts them cleanly', () => {
		const initial = snapshot();
		const changed = snapshot({ board: { ...snapshot().board, pageSize: 25, compactMode: true } });
		const diff = diffSettings(initial, changed);
		expect(diff.pageSizeChanged).toBe(true);
		expect(diff.compactModeChanged).toBe(true);
		expect(settingsDiffHasChanges(diff)).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, snapshot()))).toBe(false);
	});

	it('reports board file renames and no-ops when renamed back', () => {
		const initial = snapshot();
		const renamed = snapshot({ board: { ...snapshot().board, boardFileName: 'Renamed' } });
		expect(diffSettings(initial, renamed).boardFileNameChanged).toBe(true);
		expect(diffSettings(initial, snapshot()).boardFileNameChanged).toBe(false);
	});

	it('reports field renames and cancels a rename back to the original', () => {
		const initial = snapshot();
		const renamed = snapshot({ board: { ...snapshot().board, createdAtFieldName: 'Created' } });
		const diff = diffSettings(initial, renamed);
		expect(diff.fieldNamesChanged).toBe(true);
		const renamedBack = snapshot();
		expect(diffSettings(initial, renamedBack).fieldNamesChanged).toBe(false);
	});

	it('cancels a property rename A -> B -> A', () => {
		const initial = snapshot({ schema: [prop({ name: 'A' })] });
		const renamed = snapshot({ schema: [prop({ name: 'B' })] });
		const reverted = snapshot({ schema: [prop({ name: 'A' })] });
		expect(settingsDiffHasChanges(diffSettings(initial, renamed))).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, reverted))).toBe(false);
	});

	it('cancels a rule added and then deleted', () => {
		const initial = snapshot({ rules: [rule()] });
		const added = snapshot({ rules: [rule(), rule({ id: 'rule-2', name: 'New' })] });
		const deleted = snapshot({ rules: [rule()] });
		expect(settingsDiffHasChanges(diffSettings(initial, added))).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, deleted))).toBe(false);
	});

	it('compares hidden groups and card fields as sets', () => {
		const initial = snapshot({ view: { ...snapshot().view, hiddenGroups: ['status:todo', 'status:done'], cardFields: ['priority', 'tags'] } });
		const reordered = snapshot({
			view: { ...snapshot().view, hiddenGroups: ['status:done', 'status:todo'], cardFields: ['tags', 'priority'] },
		});
		expect(settingsDiffHasChanges(diffSettings(initial, reordered))).toBe(false);

		const changed = snapshot({ view: { ...snapshot().view, hiddenGroups: ['status:todo'], cardFields: ['priority', 'tags'] } });
		expect(diffSettings(initial, changed).hiddenGroupsChanged).toBe(true);
	});

	it('treats a custom order kept as-is as no change, but mode switches as a change', () => {
		const initial = snapshot({ view: { ...snapshot().view, groupSort: { mode: 'custom', order: ['b', 'a'] } } });
		const kept = snapshot({ view: { ...snapshot().view, groupSort: { mode: 'custom', order: ['b', 'a'] } } });
		expect(settingsDiffHasChanges(diffSettings(initial, kept))).toBe(false);

		const stable = snapshot({ view: { ...snapshot().view, groupSort: { mode: 'stable', order: [] } } });
		expect(diffSettings(initial, stable).groupSortChanged).toBe(true);

		const backToCustom = snapshot({ view: { ...snapshot().view, groupSort: { mode: 'custom', order: ['b', 'a'] } } });
		expect(settingsDiffHasChanges(diffSettings(initial, backToCustom))).toBe(false);
	});

	it('reports property type/option changes with normalization of unused fields', () => {
		const initial = snapshot({ schema: [prop()] });
		const withTimeStale = snapshot({ schema: [prop({ withTime: true, refBoardPath: 'Tasks/' })] });
		expect(settingsDiffHasChanges(diffSettings(initial, withTimeStale))).toBe(false);

		const optionsChanged = snapshot({ schema: [prop({ options: [{ value: 'high' }, { value: 'low' }] as SelectOption[] })] });
		expect(diffSettings(initial, optionsChanged).schemaDetailsChanged).toBe(true);

		const renamed = snapshot({ schema: [prop({ name: 'Prio', id: 'priority' })] });
		expect(diffSettings(initial, renamed).schemaDetailsChanged).toBe(true);
		expect(settingsDiffHasChanges(diffSettings(initial, snapshot({ schema: [prop()] })))).toBe(false);
	});

	it('reports added and removed properties by id', () => {
		const initial = snapshot({ schema: [prop()] });
		const removed = snapshot({ schema: [] });
		const diff = diffSettings(initial, removed);
		expect(diff.removedProperties).toEqual(['priority']);
		expect(diff.addedProperties).toEqual([]);

		const added = snapshot({ schema: [prop(), prop({ id: 'new-1', name: 'New' })] });
		expect(diffSettings(initial, added).addedProperties).toEqual(['new-1']);
	});

	it('round-trips adding and removing a property option without rule drift', () => {
		const gradient: ColorRule = {
			...rule({
				kind: 'gradient',
				columnId: 'priority',
				gradientStart: '#4CAF50',
				gradientEnd: '#F44336',
			}),
			gradientValues: [
				{ value: 'low', auto: true, autoText: true },
				{ value: 'high', auto: true, autoText: true },
			],
		};
		const initial = snapshot({
			schema: [prop({ options: [{ value: 'low' }, { value: 'high' }] })],
			rules: [gradient],
		});
		const added = snapshot({
			schema: [prop({ options: [{ value: 'low' }, { value: 'high' }, { value: 'mid' }] })],
			rules: [gradient],
		});
		const addedDiff = diffSettings(initial, added);
		expect(addedDiff.schemaDetailsChanged).toBe(true);
		expect(addedDiff.ruleDetailsChanged).toBe(false);
		expect(settingsDiffHasChanges(addedDiff)).toBe(true);
		const removed = snapshot({
			schema: [prop({ options: [{ value: 'low' }, { value: 'high' }] })],
			rules: [gradient],
		});
		expect(settingsDiffHasChanges(diffSettings(initial, removed))).toBe(false);
	});

	it('reports excluded (hidden) property toggles', () => {
		const initial = snapshot({ schema: [prop()] });
		const hidden = snapshot({ schema: [prop({ excluded: true })] });
		expect(diffSettings(initial, hidden).schemaDetailsChanged).toBe(true);
	});

	it('swimlane sort appears only when the snapshot has swimlanes', () => {
		const initial = snapshot({ view: { ...snapshot().view, swimlaneSort: { mode: 'asc', order: [] } } });
		const changed = snapshot({ view: { ...snapshot().view, swimlaneSort: { mode: 'desc', order: [] } } });
		expect(diffSettings(initial, changed).swimlaneSortChanged).toBe(true);
		expect(diffSettings(initial, snapshot()).swimlaneSortChanged).toBe(true);
	});
});
