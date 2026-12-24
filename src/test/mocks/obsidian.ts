export interface App {
	vault: Vault;
	workspace: Workspace;
}

export interface Vault {
	getAbstractFileByPath(path: string): TFile | TFolder | null;
	read(file: TFile): Promise<string>;
	create(path: string, content: string): Promise<TFile>;
	modify(file: TFile, content: string): Promise<void>;
	trash(file: TFile, force: boolean): Promise<void>;
}

export interface Workspace {
	getActiveFile(): TFile | null;
	getActiveViewOfType<T>(type: new (...args: unknown[]) => T): { leaf: WorkspaceLeaf; view: T } | null;
	getLeaf(split?: boolean | 'tab' | 'vertical' | 'horizontal'): WorkspaceLeaf;
	iterateAllLeaves(callback: (leaf: WorkspaceLeaf) => void): void;
	on(event: string, callback: (...args: unknown[]) => unknown): EventRef;
}

export interface WorkspaceLeaf {
	view: View;
	setViewState(state: ViewState): Promise<void>;
	detach(): void;
}

export interface View {
	getViewType(): string;
	getState(): unknown;
}

export interface ViewState {
	type: string;
	state: Record<string, unknown>;
	active: boolean;
}

export interface EventRef {
	(): void;
}

export class TFile {
	path = '';
	name = '';
	extension = '';
	parent: TFolder | null = null;
}

export class TFolder {
	path = '';
	name = '';
	parent: TFolder | null = null;
	children: (TFile | TFolder)[] = [];
}

export class Notice {
	constructor(_message: string) {}
}

export function setIcon(_element: HTMLElement, _icon: string): void {
	// no-op in tests; icons are decorative
}

function hasYamlControlChar(value: string): boolean {
	for (const ch of value) {
		const code = ch.codePointAt(0) ?? 0;
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

function yamlStringNeedsQuotes(value: string): boolean {
	if (value === '') return true;
	if (value.trim() !== value) return true;
	if (hasYamlControlChar(value)) return true;
	if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(value)) return true;
	if (/^(true|false|null|~|yes|no|on|off)$/i.test(value)) return true;
	if (/^[-+]?(?:0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|[0-9][0-9_]*(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+]?[0-9]+)?)$/i.test(value)) return true;
	if (/^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(value)) return true;
	if (/[:#,[\]{},&*!|>'"%@`\\]/.test(value)) return true;
	return false;
}

function quoteYamlString(value: string): string {
	let out = '"';
	for (const ch of value) {
		const code = ch.codePointAt(0) ?? 0;
		if (ch === '\\') out += '\\\\';
		else if (ch === '"') out += '\\"';
		else if (ch === '\n') out += '\\n';
		else if (ch === '\r') out += '\\r';
		else if (ch === '\t') out += '\\t';
		else if (ch === '\b') out += '\\b';
		else if (ch === '\f') out += '\\f';
		else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`;
		else out += ch;
	}
	return `${out}"`;
}

function formatYamlKey(key: string): string {
	return yamlStringNeedsQuotes(key) ? quoteYamlString(key) : key;
}

function formatYamlScalar(value: unknown): string {
	if (value === null || value === undefined) return 'null';
	if (typeof value === 'string') return yamlStringNeedsQuotes(value) ? quoteYamlString(value) : value;
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
	if (typeof value === 'bigint') return value.toString();
	if (value instanceof Date) return quoteYamlString(value.toISOString());
	if (typeof value === 'object') {
		return JSON.stringify(value, (_key, val: unknown) => (typeof val === 'bigint' ? val.toString() : val)) ?? 'null';
	}
	if (typeof value === 'symbol') return quoteYamlString(value.description ?? '');
	return 'null';
}

export function stringifyYaml(obj: unknown): string {
	if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
		return `${formatYamlScalar(obj)}\n`;
	}
	const lines: string[] = [];
	for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
		if (value === undefined) continue;
		lines.push(`${formatYamlKey(key)}: ${formatYamlScalar(value)}`);
	}
	return lines.length > 0 ? `${lines.join('\n')}\n` : '{}\n';
}

function parseDoubleQuoted(input: string, start: number): { value: string; next: number } {
	let out = '';
	let i = start + 1;
	while (i < input.length) {
		const ch = input[i];
		if (ch === '"') return { value: out, next: i + 1 };
		if (ch !== '\\') {
			out += ch;
			i++;
			continue;
		}
		const esc = input[i + 1];
		if (esc === undefined) throw new Error('Unterminated YAML escape');
		if (esc === '"') { out += '"'; i += 2; }
		else if (esc === '\\') { out += '\\'; i += 2; }
		else if (esc === '/') { out += '/'; i += 2; }
		else if (esc === 'b') { out += '\b'; i += 2; }
		else if (esc === 'f') { out += '\f'; i += 2; }
		else if (esc === 'n') { out += '\n'; i += 2; }
		else if (esc === 'r') { out += '\r'; i += 2; }
		else if (esc === 't') { out += '\t'; i += 2; }
		else if (esc === '0') { out += '\0'; i += 2; }
		else if (esc === 'x') {
			const hex = input.slice(i + 2, i + 4);
			if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('Invalid YAML hex escape');
			out += String.fromCharCode(parseInt(hex, 16));
			i += 4;
		} else if (esc === 'u') {
			const hex = input.slice(i + 2, i + 6);
			if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('Invalid YAML unicode escape');
			out += String.fromCharCode(parseInt(hex, 16));
			i += 6;
		} else if (esc === 'U') {
			const hex = input.slice(i + 2, i + 10);
			if (!/^[0-9a-fA-F]{8}$/.test(hex)) throw new Error('Invalid YAML unicode escape');
			out += String.fromCodePoint(parseInt(hex, 16));
			i += 10;
		} else {
			out += esc;
			i += 2;
		}
	}
	throw new Error('Unterminated YAML string');
}

function parseSingleQuoted(input: string, start: number): { value: string; next: number } {
	let out = '';
	let i = start + 1;
	while (i < input.length) {
		const ch = input[i];
		if (ch !== "'") {
			out += ch;
			i++;
			continue;
		}
		if (input[i + 1] === "'") {
			out += "'";
			i += 2;
			continue;
		}
		return { value: out, next: i + 1 };
	}
	throw new Error('Unterminated YAML string');
}

function parsePlainScalar(raw: string): unknown {
	const trimmed = raw.trim();
	if (trimmed === '' || trimmed === '~' || /^null$/i.test(trimmed)) return null;
	if (/^true$/i.test(trimmed)) return true;
	if (/^false$/i.test(trimmed)) return false;
	if (/^[-+]?(?:0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|[0-9][0-9_]*(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+]?[0-9]+)?)$/.test(trimmed)) {
		const num = Number(trimmed.replace(/_/g, ''));
		if (!isNaN(num)) return num;
	}
	return trimmed;
}

function skipYamlSpace(input: string, start: number): number {
	let i = start;
	while (i < input.length && /\s/.test(input[i])) i++;
	return i;
}

function parseFlowKey(input: string, start: number): { key: string; next: number } {
	const i = skipYamlSpace(input, start);
	if (input[i] === '"') {
		const parsed = parseDoubleQuoted(input, i);
		return { key: parsed.value, next: parsed.next };
	}
	if (input[i] === "'") {
		const parsed = parseSingleQuoted(input, i);
		return { key: parsed.value, next: parsed.next };
	}
	let j = i;
	while (j < input.length && input[j] !== ':' && input[j] !== ',' && input[j] !== '}') j++;
	const key = input.slice(i, j).trim();
	if (!key) throw new Error('Invalid YAML flow key');
	return { key, next: j };
}

function parseFlowValue(input: string, start: number): { value: unknown; next: number } {
	const i = skipYamlSpace(input, start);
	if (input[i] === '"') return parseDoubleQuoted(input, i);
	if (input[i] === "'") return parseSingleQuoted(input, i);
	if (input[i] === '[') {
		const arr: unknown[] = [];
		let j = i + 1;
		while (true) {
			j = skipYamlSpace(input, j);
			if (input[j] === ']') return { value: arr, next: j + 1 };
			const parsed = parseFlowValue(input, j);
			arr.push(parsed.value);
			j = skipYamlSpace(input, parsed.next);
			if (input[j] === ',') { j++; continue; }
			if (input[j] === ']') return { value: arr, next: j + 1 };
			throw new Error('Invalid YAML flow sequence');
		}
	}
	if (input[i] === '{') {
		const obj: Record<string, unknown> = {};
		let j = i + 1;
		while (true) {
			j = skipYamlSpace(input, j);
			if (input[j] === '}') return { value: obj, next: j + 1 };
			const parsedKey = parseFlowKey(input, j);
			j = skipYamlSpace(input, parsedKey.next);
			if (input[j] !== ':') throw new Error('Invalid YAML flow mapping');
			const parsedValue = parseFlowValue(input, j + 1);
			obj[parsedKey.key] = parsedValue.value;
			j = skipYamlSpace(input, parsedValue.next);
			if (input[j] === ',') { j++; continue; }
			if (input[j] === '}') return { value: obj, next: j + 1 };
			throw new Error('Invalid YAML flow mapping');
		}
	}
	let j = i;
	while (j < input.length && input[j] !== ',' && input[j] !== ']' && input[j] !== '}') j++;
	return { value: parsePlainScalar(input.slice(i, j)), next: j };
}

function parseYamlValueText(raw: string): unknown {
	const value = raw.trim();
	if (value === '') return '';
	if (value.startsWith('"')) {
		const parsed = parseDoubleQuoted(value, 0);
		if (parsed.next !== value.length) throw new Error('Invalid YAML string');
		return parsed.value;
	}
	if (value.startsWith("'")) {
		const parsed = parseSingleQuoted(value, 0);
		if (parsed.next !== value.length) throw new Error('Invalid YAML string');
		return parsed.value;
	}
	if (value.startsWith('[') || value.startsWith('{')) {
		const parsed = parseFlowValue(value, 0);
		if (skipYamlSpace(value, parsed.next) !== value.length) throw new Error('Invalid YAML flow value');
		return parsed.value;
	}
	return parsePlainScalar(value);
}

function parseYamlKeyText(raw: string): string {
	if (raw.startsWith('"')) {
		const parsed = parseDoubleQuoted(raw, 0);
		if (parsed.next !== raw.length) throw new Error('Invalid YAML key');
		return parsed.value;
	}
	if (raw.startsWith("'")) {
		const parsed = parseSingleQuoted(raw, 0);
		if (parsed.next !== raw.length) throw new Error('Invalid YAML key');
		return parsed.value;
	}
	return raw;
}

function findYamlKeyColon(line: string): number {
	let quote: '"' | "'" | null = null;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quote === '"') {
			if (ch === '\\') { i++; continue; }
			if (ch === '"') quote = null;
			continue;
		}
		if (quote === "'") {
			if (ch === "'") {
				if (line[i + 1] === "'") { i++; continue; }
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === ':' && (i + 1 === line.length || /\s/.test(line[i + 1]))) return i;
	}
	return -1;
}

export function parseYaml(yaml: string): unknown {
	const result: Record<string, unknown> = {};
	const trimmedYaml = yaml.trim();
	if (trimmedYaml === '' || trimmedYaml === '{}') return result;
	if (trimmedYaml.startsWith('{') || trimmedYaml.startsWith('[')) {
		const parsed = parseFlowValue(trimmedYaml, 0);
		if (skipYamlSpace(trimmedYaml, parsed.next) !== trimmedYaml.length) throw new Error('Invalid YAML flow value');
		return parsed.value;
	}
	for (const line of yaml.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (trimmed === '' || trimmed.startsWith('#')) continue;
		const colon = findYamlKeyColon(line);
		if (colon < 0) throw new Error(`Invalid YAML line: ${line}`);
		const rawKey = line.slice(0, colon).trim();
		const rawValue = line.slice(colon + 1).trim();
		const key = parseYamlKeyText(rawKey);
		result[key] = parseYamlValueText(rawValue);
	}
	return result;
}

export class Plugin {
	app: App;
	manifest: unknown;
	async loadData(): Promise<unknown> { return {}; }
	async saveData(_data: unknown): Promise<void> {}
	registerView(_type: string, _factory: (leaf: WorkspaceLeaf) => View): void {}
	addRibbonIcon(_icon: string, _title: string, _callback: () => void): void {}
	addCommand(_command: Command): void {}
	registerEvent(_eventRef: EventRef): void {}
	addSettingTab(_settingTab: unknown): void {}
	onunload(): void {}
}

export const Platform = {
	isDesktop: true,
	isMobile: false,
	isDesktopApp: true,
};

export interface Command {
	id: string;
	name: string;
	callback: () => void | Promise<void>;
}

export class SettingTab {
	app: App;
	plugin: Plugin;
	constructor(app: App, plugin: Plugin) {
		this.app = app;
		this.plugin = plugin;
	}
	display(): void {}
	hide(): void {}
}

export class Modal {
	app: App;
	constructor(_app: App) {
		this.app = _app;
	}
	open(): void {}
	close(): void {}
}