import { describe, it, expect } from 'vitest';
import { computeGroupColor } from './color-coding';
import { buildColumns, buildSwimlanes } from '../hooks/useBoardData';
import { TaskFileSchema } from '../types/task-schema';
import { ViewConfig, ColorRule, FilterOperator } from '../types/index';

const createTask = (overrides: Partial<TaskFileSchema> = {}): TaskFileSchema => ({
	_file: 'test.md',
	_title: 'Test Task',
	id: 'task-1',
	title: 'Test Task',
	status: 'todo',
	priority: 'medium',
	timeRemaining: '',
	projectId: '',
	tags: [],
	dueDate: '',
	assignee: '',
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
	...overrides,
});

const gradientRule = (columnId: string, values: string[], start: string, end: string, priority = 10): ColorRule => ({
	id: 'g-' + columnId,
	name: 'Gradient',
	kind: 'gradient',
	columnId,
	operator: 'is',
	value: '',
	backgroundColor: '#000000',
	textColor: '#FFFFFF',
	priority,
	gradientStart: start,
	gradientEnd: end,
	gradientValues: values.map(v => ({ value: v, auto: true, autoText: true })),
});

const condRule = (columnId: string, operator: FilterOperator, value: string, bg: string, priority = 5): ColorRule => ({
	id: 'c-' + columnId,
	name: 'Condition',
	kind: 'condition',
	columnId,
	operator,
	value,
	backgroundColor: bg,
	textColor: '#000000',
	priority,
});

const baseView: ViewConfig = {
	id: 'default',
	type: 'board',
	filters: [],
	sorts: [],
	hiddenColumns: [],
	columnWidths: {},
	groupByColumnId: 'status',
};

describe('computeGroupColor', () => {
	it('interpolates auto middle stops of a gradient rule', () => {
		const rules = [gradientRule('status', ['todo', 'doing', 'done'], '#111111', '#222222')];
		expect(computeGroupColor('status', 'doing', rules)?.bgColor).toBe('#1A1A1A');
		expect(computeGroupColor('status', 'todo', rules)?.bgColor).toBe('#111111');
		expect(computeGroupColor('status', 'done', rules)?.bgColor).toBe('#222222');
	});

	it('honors manual overrides on gradient stops', () => {
		const rules: ColorRule[] = [{
			...gradientRule('status', ['todo', 'doing', 'done'], '#111111', '#222222'),
			gradientValues: [
				{ value: 'todo', auto: true, autoText: true },
				{ value: 'doing', auto: false, color: '#999999', autoText: false, textColor: '#000000' },
				{ value: 'done', auto: true, autoText: true },
			],
		}];
		expect(computeGroupColor('status', 'doing', rules)?.bgColor).toBe('#999999');
	});

	it('ignores rules that target other properties', () => {
		const rules = [condRule('priority', 'is', 'high', '#ABCDEF', 20)];
		expect(computeGroupColor('status', 'todo', rules)).toBeNull();
	});

	it('applies condition rules on the same property', () => {
		const rules = [condRule('status', 'is', 'doing', '#123456', 10)];
		expect(computeGroupColor('status', 'doing', rules)?.bgColor).toBe('#123456');
	});
});

describe('board group colors', () => {
	it('buildColumns resolves each group value through the rules', () => {
		const rules = [gradientRule('status', ['todo', 'doing', 'done'], '#111111', '#222222')];
		const tasks = [
			createTask({ _file: 'a.md', status: 'todo' }),
			createTask({ _file: 'b.md', status: 'doing' }),
			createTask({ _file: 'c.md', status: 'done' }),
		];
		const columns = buildColumns(tasks, baseView, tasks, rules, undefined, ['status']);
		expect(columns).toHaveLength(3);
		const byTitle = new Map(columns.map(c => [c.title, c.color]));
		expect(byTitle.get('todo')?.bgColor).toBe('#111111');
		expect(byTitle.get('doing')?.bgColor).toBe('#1A1A1A');
		expect(byTitle.get('done')?.bgColor).toBe('#222222');
	});

	it('buildSwimlanes resolves lane colors from rules on the swimlane field', () => {
		const rules = [condRule('priority', 'is', 'high', '#ABCDEF', 10)];
		const tasks = [
			createTask({ _file: 'a.md', status: 'todo', priority: 'high' }),
			createTask({ _file: 'b.md', status: 'todo', priority: 'low' }),
		];
		const view: ViewConfig = { ...baseView, swimlaneColumnId: 'priority' };
		const lanes = buildSwimlanes(tasks, view, rules, undefined, ['status', 'priority']);
		expect(lanes).toHaveLength(2);
		const byName = new Map(lanes.map(l => [l.name, l.color]));
		expect(byName.get('high')?.bgColor).toBe('#ABCDEF');
		expect(byName.get('low')).toBeNull();
	});
});
