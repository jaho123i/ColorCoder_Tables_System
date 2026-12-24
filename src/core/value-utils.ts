export function valueToString(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
	if (Array.isArray(value)) return value.map(valueToString).join(', ');
	try {
		return JSON.stringify(value) ?? '';
	} catch {
		return '';
	}
}
