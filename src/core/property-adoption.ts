import { ColumnSchema, DEFAULT_PROPERTY } from '../types/index';

export interface PropertyStat {
	key: string;
	count: number;
	values: string[];
	type: string;
}

const SELECT_MAX_OPTIONS = 10;
const SELECT_MAX_VALUE_LENGTH = 30;

function inferAdoptedType(stat: PropertyStat): ColumnSchema['type'] {
	if (stat.type === 'checkbox') return 'checkbox';
	if (stat.type === 'number') return 'number';
	if (stat.type === 'date' || stat.type === 'datetime') return 'date';
	if (stat.type === 'multiselect') return 'multiselect';
	if (stat.type === 'select') return 'select';
	const values = stat.values.filter(v => v.trim() !== '');
	const looksLikeSelect =
		values.length > 1 &&
		values.length <= SELECT_MAX_OPTIONS &&
		values.every(v => v.length <= SELECT_MAX_VALUE_LENGTH);
	return looksLikeSelect ? 'select' : 'text';
}

export function adoptStatsIntoSchema(
	stats: PropertyStat[],
	schema: ColumnSchema[],
	excluded: Iterable<string> = []
): ColumnSchema[] {
	const excludedSet = new Set(excluded);
	const existing = new Set(schema.map(p => p.id));
	const result = [...schema];

	for (const stat of stats) {
		if (existing.has(stat.key) || excludedSet.has(stat.key)) continue;
		const type = inferAdoptedType(stat);
		const prop: ColumnSchema = {
			...DEFAULT_PROPERTY,
			id: stat.key,
			name: stat.key,
			type,
			withTime: stat.type === 'datetime' ? true : undefined,
		};
		if ((type === 'select' || type === 'multiselect') && stat.values.length > 0) {
			prop.options = stat.values.filter(v => v.trim() !== '').map(v => ({ value: v }));
		}
		result.push(prop);
		existing.add(stat.key);
	}

	return result;
}
