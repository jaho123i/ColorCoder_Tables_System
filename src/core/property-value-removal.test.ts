import { describe, it, expect } from 'vitest';
import { applyColorRules, removePropertyValue, gradientColorAt, getUnassignedGradientValues, renamePropertyInColorRules } from '../core/color-coding';
import { diffSettings, settingsDiffHasChanges, SettingsSnapshot } from '../core/settings-diff';
import { ColorRule, ColumnSchema } from '../types/index';
import { TaskFileSchema } from '../types/task-schema';

const gradientRule = (values: string[], start: string, end: string): ColorRule => ({
	id: 'gradient-stage',
	name: 'Stage gradient',
	kind: 'gradient',
	columnId: 'stage',
	operator: 'is',
	value: '',
	backgroundColor: '#9E9E9E',
	textColor: '#FFFFFF',
	priority: 10,
	gradientStart: start,
	gradientEnd: end,
	gradientTextStart: '#FFFFFF',
	gradientTextEnd: '#FFFFFF',
	gradientValues: values.map(v => ({ value: v, auto: true, autoText: true })),
});

/** Effective bg color of each value under the given rule. */
function effectiveBgs(rule: ColorRule): Record<string, string> {
	const values = rule.gradientValues ?? [];
	const out: Record<string, string> = {};
	values.forEach((v, i) => {
		out[v.value] = gradientColorAt(rule, values, i, 'color', 'auto');
	});
	return out;
}

describe('removePropertyValue', () => {
	it('leaves rules that do not contain the removed value untouched', () => {
		const rules: ColorRule[] = [gradientRule(['a', 'b', 'c'], '#000000', '#FFFFFF')];
		const next = removePropertyValue(rules, 'stage', 'zzz');
		expect(next).toEqual(rules);
	});

	it('shrinks a 3+ value gradient and preserves the effective colors of remaining values', () => {
		const rules = [gradientRule(['low', 'mid', 'high'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', 'mid');
		expect(next).toHaveLength(1);
		const rule = next[0];
		expect(rule.kind).toBe('gradient');
		if (rule.kind !== 'gradient') return;
		expect(rule.gradientValues?.map(v => v.value)).toEqual(['low', 'high']);
		const before = effectiveBgs(rules[0]);
		const after = effectiveBgs(rule);
		expect(after['low']).toBe(before['low']);
		expect(after['high']).toBe(before['high']);
	});

	it('removing the start locks the new first stop to its pre-removal color', () => {
		const rules = [gradientRule(['low', 'mid', 'high'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', 'low');
		const rule = next[0];
		expect(rule.kind).toBe('gradient');
		if (rule.kind !== 'gradient') return;
		expect(rule.gradientValues?.map(v => v.value)).toEqual(['mid', 'high']);
		const values = rule.gradientValues ?? [];
		expect(values[0].auto).toBe(false);
		expect(values[0].color).toBe('#1A1A1A');
	});

	it('removing the end locks the new last stop to its pre-removal color', () => {
		const rules = [gradientRule(['low', 'mid', 'high'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', 'high');
		const rule = next[0];
		expect(rule.kind).toBe('gradient');
		if (rule.kind !== 'gradient') return;
		expect(rule.gradientValues?.map(v => v.value)).toEqual(['low', 'mid']);
		const values = rule.gradientValues ?? [];
		expect(values[1].auto).toBe(false);
		expect(values[1].color).toBe('#1A1A1A');
	});

	it('converts a 2-value gradient into a condition rule on the remaining value', () => {
		const rules = [gradientRule(['low', 'high'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', 'low');
		expect(next).toHaveLength(1);
		const rule = next[0];
		expect(rule.kind).toBe('condition');
		expect(rule.id).toBe('gradient-stage');
		expect(rule.name).toBe('Stage gradient');
		expect(rule.columnId).toBe('stage');
		expect(rule.operator).toBe('is');
		expect(rule.value).toBe('high');
		expect(rule.backgroundColor).toBe('#222222');
		expect(rule.textColor).toBe('#FFFFFF');
		expect(rule.priority).toBe(10);
	});

	it('drops a gradient rule that has only the removed value', () => {
		const rules = [gradientRule(['low'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', 'low');
		expect(next).toEqual([]);
	});
});

describe('getUnassignedGradientValues', () => {
	const selectProps = (values: string[]): ColumnSchema[] => [{
		id: 'stage',
		name: 'Stage',
		type: 'select',
		visible: true,
		options: values.map(value => ({ value })),
	}];

	it('lists a value added when all prior values were on the gradient', () => {
		const prop = selectProps(['low', 'high'])[0];
		const rule = gradientRule(['low', 'high'], '#111111', '#222222');
		expect(getUnassignedGradientValues(rule, [prop])).toEqual([]);
		prop.options!.push({ value: 'mid' });
		expect(getUnassignedGradientValues(rule, [prop])).toEqual(['mid']);
		expect(rule.gradientValues?.map(v => v.value)).toEqual(['low', 'high']);
	});

	it('appends a newly added value to values already outside the gradient', () => {
		const prop = selectProps(['low', 'mid', 'high'])[0];
		const rule = gradientRule(['low', 'high'], '#111111', '#222222');
		expect(getUnassignedGradientValues(rule, [prop])).toEqual(['mid']);
		prop.options!.push({ value: 'urgent' });
		expect(getUnassignedGradientValues(rule, [prop])).toEqual(['mid', 'urgent']);
	});

	it('lists distinct text values from tasks with trimmed case-insensitive matching', () => {
		const prop: ColumnSchema = { id: 'stage', name: 'Stage', type: 'text', visible: true };
		const rule = gradientRule([' Low ', 'MID'], '#111111', '#222222');
		expect(getUnassignedGradientValues(rule, [prop], ['low', '  mid  ', ' High ', 'high', '', '   '])).toEqual(['High']);
	});
});

describe('gradient colors for text properties', () => {
	const textGradientRule = (overrides: Partial<ColorRule> = {}): ColorRule => ({
		id: 'gradient-text',
		name: 'Stage gradient',
		kind: 'gradient',
		columnId: 'Stage',
		operator: 'is',
		value: '',
		backgroundColor: '#9E9E9E',
		textColor: '#FFFFFF',
		priority: 10,
		gradientStart: '#000000',
		gradientEnd: '#FFFFFF',
		gradientTextStart: '#111111',
		gradientTextEnd: '#EEEEEE',
		gradientValues: [
			{ value: ' Low ', auto: true, autoText: true },
			{ value: 'Mid', auto: true, autoText: true },
			{ value: 'HIGH', auto: true, autoText: true },
		],
		...overrides,
	});

	it('matches text values with trim and case-insensitive comparison', () => {
		const rule = textGradientRule();
		const low = applyColorRules({ stage: ' low ' } as unknown as TaskFileSchema, [rule]);
		expect(low.bgColor).toBe('#000000');
		expect(low.textColor).toBe('#111111');
		const high = applyColorRules({ Stage: 'high' } as unknown as TaskFileSchema, [rule]);
		expect(high.bgColor).toBe('#FFFFFF');
		expect(high.textColor).toBe('#EEEEEE');
	});

	it('interpolates auto middle stops and honors manual overrides', () => {
		const rule = textGradientRule();
		const autoMid = applyColorRules({ Stage: '  mId  ' } as unknown as TaskFileSchema, [rule]);
		expect(autoMid.bgColor).toBe('#808080');
		expect(autoMid.textColor).toBe('#808080');

		const overrideRule = textGradientRule({
			gradientValues: [
				{ value: 'Low', auto: true, autoText: true },
				{ value: 'Mid', auto: false, color: '#112233', autoText: false, textColor: '#ABCDEF' },
				{ value: 'High', auto: true, autoText: true },
			],
		});
		const overridden = applyColorRules({ Stage: 'MID' } as unknown as TaskFileSchema, [overrideRule]);
		expect(overridden.bgColor).toBe('#112233');
		expect(overridden.textColor).toBe('#ABCDEF');
	});
});

describe('removePropertyValue normalization', () => {
	it('matches the removed value with trim and case-insensitive comparison', () => {
		const rules = [gradientRule([' Low ', 'Mid', 'High'], '#111111', '#222222')];
		const next = removePropertyValue(rules, 'stage', '  mId ');
		expect(next).toHaveLength(1);
		expect(next[0].gradientValues?.map(v => v.value)).toEqual([' Low ', 'High']);
	});
});

describe('property rename rule updates', () => {
	const conditionRule = (columnId: string): ColorRule => ({
		id: 'condition-rule',
		name: 'Stage condition',
		kind: 'condition',
		columnId,
		operator: 'is',
		value: 'High',
		backgroundColor: '#123456',
		textColor: '#FFFFFF',
		priority: 10,
	});

	const snapshotFor = (rules: ColorRule[]): SettingsSnapshot => structuredClone({
		board: {
			pageSize: 50,
			colorGroupPanels: false,
			cardFontSize: 14,
			compactMode: false,
			createdAtFieldName: 'Created At',
			updatedAtFieldName: 'Updated At',
			boardFileName: 'ColorCoder-board',
		},
		view: {
			groupSort: { mode: 'stable', order: [] },
			swimlaneSort: null,
			hiddenGroups: [],
			showEmptyGroups: false,
			cardFields: [],
		},
		schema: [],
		rules,
	}) as unknown as SettingsSnapshot;

	it('rewrites matching condition and gradient column ids', () => {
		const rules: ColorRule[] = [
			conditionRule('prop-123'),
			{ ...gradientRule(['a', 'b'], '#000000', '#FFFFFF'), columnId: 'prop-123' },
		];
		const renamed = renamePropertyInColorRules(rules, 'prop-123', 'Status');
		expect(renamed.map(r => r.columnId)).toEqual(['Status', 'Status']);
		expect(renamed[0].backgroundColor).toBe('#123456');
		expect(renamed[1].kind).toBe('gradient');
	});

	it('cancels an A -> B -> A rename in the settings diff', () => {
		const initialRules = [conditionRule('prop-123')];
		const initial = snapshotFor(initialRules);
		const renamedRules = renamePropertyInColorRules(initialRules, 'prop-123', 'Status');
		const renamed = snapshotFor(renamedRules);
		expect(settingsDiffHasChanges(diffSettings(initial, renamed))).toBe(true);
		const restoredRules = renamePropertyInColorRules(renamedRules, 'Status', 'prop-123');
		const restored = snapshotFor(restoredRules);
		expect(settingsDiffHasChanges(diffSettings(initial, restored))).toBe(false);
	});
});
