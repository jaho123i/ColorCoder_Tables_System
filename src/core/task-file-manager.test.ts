import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskFileManager, findFileNameCollisionInFolder, nextAvailableTaskFileName, sanitizeFileName } from '../core/task-file-manager';
import { PluginSettings } from '../types/plugin-settings';
import { App, TFile, TFolder, Vault, parseYaml } from 'obsidian';
import { TaskFileSchema } from '../types/task-schema';
import { buildDuplicateFileConfirmation } from '../modals/QuickAddModal';

class MockTFile extends TFile {
	constructor(path: string) {
		super();
		const name = path.split('/').pop() || '';
		this.path = path;
		this.name = name;
		this.extension = name.split('.').pop() || '';
	}
}

class MockTFolder extends TFolder {
	constructor(path: string) {
		super();
		this.path = path;
		this.name = path.split('/').pop() || '';
		this.children = [];
	}
}

const createMockApp = () => {
	const vault = {
		getAbstractFileByPath: vi.fn(),
		read: vi.fn(),
		create: vi.fn(),
		modify: vi.fn(),
		trash: vi.fn(),
	};
	return {
		vault,
		fileManager: {
			trashFile: vi.fn(),
		},
		workspace: {
			getActiveFile: vi.fn(),
		},
	};
};

const mockSettings: PluginSettings = {
	databaseFileName: 'ColorCoder-board',
	defaultBoardConfig: { schema: [], views: [] },
	colorRules: [],
};

describe('TaskFileManager', () => {
	let manager: TaskFileManager;
	let mockApp: ReturnType<typeof createMockApp>;

	beforeEach(() => {
		mockApp = createMockApp();
		manager = new TaskFileManager({ app: mockApp as unknown as App, settings: mockSettings });
	});

	describe('parseFrontmatter', () => {
		it('parses valid YAML frontmatter', async () => {
			const content = `---\nid: test-1\ntitle: Test Task\nstatus: todo\npriority: high\n---\nBody content`;
			const mockFile = new MockTFile('test.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const result = await manager.readTask('test.md');

			expect(result.success).toBe(true);
			expect(result.data?.id).toBe('test-1');
			expect(result.data?.title).toBe('Test Task');
			expect(result.data?.status).toBe('todo');
			expect(result.data?.priority).toBe('high');
		});

		it('returns error for missing frontmatter', async () => {
			const content = 'No frontmatter here';
			const mockFile = new MockTFile('test.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const result = await manager.readTask('test.md');

			expect(result.success).toBe(false);
			expect(result.error).toBeDefined();
		});

		it('preserves Notion-style frontmatter keys as-is', async () => {
			const content = `---\nStatus: To do\nPriority: !!!\nTime: < 60 min\n---\nBody`;
			const mockFile = new MockTFile('Analiza Corpo Rats cz.6.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const result = await manager.readTask('Analiza Corpo Rats cz.6.md');

			expect(result.success).toBe(true);
			// The plugin is schema-driven — user property names are never renamed.
			expect(result.data?.Status).toBe('To do');
			expect(result.data?.Priority).toBe('!!!');
			expect(result.data?.Time).toBe('< 60 min');
			expect(result.data?.title).toBe('Analiza Corpo Rats cz.6');
		});

		it('quotes numeric-looking strings so they round-trip as strings', async () => {
			// "07.2026" unquoted would be re-read by Obsidian as the number 7.2026,
			// dropping the card out of its "07.2026" column.
			const content = `---\nStatus: "07.2026"\nPriority: !!!\nTime: < 15 min\n---\nBody`;
			const mockFile = new MockTFile('Poprawic CV i wyslac p. Marzenie.md');
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);
			mockApp.vault.read.mockResolvedValue(content);

			const result = await manager.updateTask('Poprawic CV i wyslac p. Marzenie.md', { priority: 'high' });

			expect(result.success).toBe(true);
			const modifiedContent = mockApp.vault.modify.mock.calls[0][1] as string;
			expect(modifiedContent).toContain('Status: "07.2026"');
			// `!!!` is a YAML tag indicator — it must be quoted on write or it
			// would be read back as a tag, not the priority value.
			expect(modifiedContent).toContain('Priority: "!!!"');
		});

		it('keeps Notion labels and priority dots as plain property values', async () => {
			const content = `---\nStatus: In Progress\nPriority: .\n---\n`;
			const mockFile = new MockTFile('task.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const result = await manager.readTask('task.md');

			expect(result.data?.Status).toBe('In Progress');
			expect(result.data?.Priority).toBe('.');
		});

		it('keeps typed date properties as strings, never coerces them to numbers', async () => {
			// A date-typed property whose value is numeric-looking (a year, an
			// epoch timestamp) must stay a string, otherwise grouping/rendering
			// breaks — e.g. "2026" becomes the number 2026.
			const content = `---\nYear: 2026\nEpoch: 1700000000000\nPlain: 42\n---\nBody`;
			const mockFile = new MockTFile('task.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const typed = await manager.readTask('task.md', { Year: 'date', Epoch: 'date', Plain: 'number' });
			const untyped = await manager.readTask('task.md');

			expect(typed.data?.Year).toBe('2026');
			expect(typed.data?.Epoch).toBe('1700000000000');
			// number-typed values are still coerced
			expect(typed.data?.Plain).toBe(42);
			// without a type map nothing is coerced either — number coercion is
			// opt-in via an explicit `number` type, never automatic
			expect(untyped.data?.Year).toBe('2026');
			expect(untyped.data?.Plain).toBe('42');
		});

		it('reads Dataview-style inline fields from the note body', async () => {
			const content = `---\nid: 1\ntitle: Inline task\nstatus: todo\npriority: medium\n---\nNotes about the task\nAssignee:: Anna\n[Reviewer:: Bob]\n(Estimate:: 5)\nPriority:: inline-overrides-nothing`;
			const mockFile = new MockTFile('inline.md');
			mockApp.vault.read.mockResolvedValue(content);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);

			const result = await manager.readTask('inline.md');

			expect(result.success).toBe(true);
			// Inline fields become properties on the task.
			expect(result.data?.Assignee).toBe('Anna');
			expect(result.data?.Reviewer).toBe('Bob');
			expect(result.data?.Estimate).toBe(5); // numeric inline value stays typed
			// Frontmatter wins when the same key exists in both.
			expect(result.data?.priority).toBe('medium');
			// Metadata is captured so editors can write the field back in place.
			expect(result.data?._inlineFields?.Assignee).toMatchObject({ format: 'standalone', rawValue: 'Anna' });
			expect(result.data?._inlineFields?.Reviewer).toMatchObject({ format: 'bracketed' });
			expect(result.data?._inlineFields?.Estimate).toMatchObject({ format: 'parenthesized' });
		});
	});

	describe('v1.0.3 upgrade compatibility', () => {
		const legacyTaskNote = [
			'---',
			'title: "Plan: Q1 launch"',
			'Updated At: 2026-01-15 09:30',
			'Created At: 2026-01-14 08:00',
			'Status: In progress',
			'Priority: High',
			'Due date: 2026-02-01',
			'Tags: [home, work]',
			'Time: < 15 min',
			'Estimate: 5',
			'Notes: "Alpha: Beta"',
			'---',
			'Body notes for the launch',
			'Assignee:: Anna',
			'',
		].join('\n');

		it('reads a v1.0.3 task note and preserves properties, lists, timestamps, and inline fields', async () => {
			const mockFile = new MockTFile('Plan Q1 launch.md');
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);
			mockApp.vault.read.mockResolvedValue(legacyTaskNote);

			const result = await manager.readTask('Plan Q1 launch.md');

			expect(result.success).toBe(true);
			expect(result.data?.title).toBe('Plan: Q1 launch');
			expect(result.data?.Status).toBe('In progress');
			expect(result.data?.Priority).toBe('High');
			expect(result.data?.['Due date']).toBe('2026-02-01');
			expect(result.data?.Tags).toEqual(['home', 'work']);
			expect(result.data?.Time).toBe('< 15 min');
			expect(result.data?.Estimate).toBe('5');
			expect(result.data?.Notes).toBe('Alpha: Beta');
			expect(result.data?.['Created At']).toBe('2026-01-14 08:00');
			expect(result.data?.['Updated At']).toBe('2026-01-15 09:30');
			expect(result.data?.Assignee).toBe('Anna');
			expect(result.data?._body).toContain('Body notes for the launch');
		});

		it('updates a v1.0.3 task note without dropping legacy properties, lists, or inline body fields', async () => {
			const mockFile = new MockTFile('Plan Q1 launch.md');
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);
			mockApp.vault.read.mockResolvedValue(legacyTaskNote);
			mockApp.vault.modify.mockResolvedValue(undefined);

			const result = await manager.updateTask('Plan Q1 launch.md', { Status: 'Done' });

			expect(result.success).toBe(true);
			const modified = mockApp.vault.modify.mock.calls[0][1] as string;
			expect(modified).toContain('Assignee:: Anna');
			const match = modified.match(/^---\n([\s\S]*?)\n---/);
			expect(match).not.toBeNull();
			const parsed = parseYaml(match ? match[1] : '') as Record<string, unknown>;
			expect(parsed.Status).toBe('Done');
			expect(parsed.Priority).toBe('High');
			expect(parsed['Due date']).toBe('2026-02-01');
			expect(parsed.Tags).toEqual(['home', 'work']);
			expect(parsed.Notes).toBe('Alpha: Beta');
			expect(parsed['Created At']).toBe('2026-01-14 08:00');
		});
	});

	describe('createTask', () => {
		const mockCreateSetup = () => {
			const mockFolder = new MockTFolder('folder');
			const mockFile = new MockTFile('folder/Test Task.md');
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === 'folder' ? mockFolder : null
			);
			mockApp.vault.create.mockResolvedValue(mockFile);
			return { mockFolder, mockFile };
		};

		const mockRoundTripSetup = () => {
			const mockFolder = new MockTFolder('folder');
			const files = new Map<string, MockTFile>();
			const contents = new Map<string, string>();
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === 'folder' ? mockFolder : files.get(path) ?? null
			);
			mockApp.vault.create.mockImplementation(async (path: string, content: string) => {
				const file = new MockTFile(path);
				files.set(path, file);
				contents.set(path, content);
				return file;
			});
			mockApp.vault.read.mockImplementation(async (file: TFile) => contents.get(file.path) ?? '');
			mockApp.vault.modify.mockImplementation(async (file: TFile, content: string) => {
				contents.set(file.path, content);
			});
			return { files, contents };
		};

		it('creates task with only meaningful fields', async () => {
			mockCreateSetup();

			const result = await manager.createTask('folder', { title: 'Test Task' });

			expect(result.success).toBe(true);
			expect(mockApp.vault.create).toHaveBeenCalled();
			const callArgs = mockApp.vault.create.mock.calls[0];
			expect(callArgs[0]).toBe('folder/Test Task.md');
			// Title is derived from filename, not written to frontmatter.
			expect(callArgs[1]).not.toContain('title:');
			// Empty canonical defaults are omitted — no id/status/priority noise.
			expect(callArgs[1]).not.toContain('id:');
			expect(callArgs[1]).not.toContain('status:');
			expect(callArgs[1]).not.toContain('priority:');
			expect(callArgs[1]).not.toContain('dueDate:');
			// Updated At is written for change tracking.
			expect(callArgs[1]).toContain('Updated At:');
		});

		it('writes canonical fields the caller actually provided', async () => {
			mockCreateSetup();

			const result = await manager.createTask('folder', {
				title: 'Test Task',
				status: 'done',
				priority: 'high',
				dueDate: '2026-08-03',
				tags: [],
			});

			expect(result.success).toBe(true);
			const callArgs = mockApp.vault.create.mock.calls[0];
			expect(callArgs[1]).toContain('status: done');
			expect(callArgs[1]).toContain('priority: high');
			expect(callArgs[1]).toContain('dueDate: "2026-08-03"');
			// Empty tags array is omitted.
			expect(callArgs[1]).not.toContain('tags:');
		});

		it('returns conflict when a file with the title already exists', async () => {
			const mockFolder = new MockTFolder('folder');
			const mockExisting = new MockTFile('folder/Test Task.md');
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === 'folder' ? mockFolder : mockExisting
			);

			const result = await manager.createTask('folder', { title: 'Test Task' });

			expect(result.success).toBe(false);
			expect(result.conflict).toBe(true);
			expect(mockApp.vault.create).not.toHaveBeenCalled();
		});

		it('detects case-only duplicate names and skips them when proposing a suffix', async () => {
			const mockFolder = new MockTFolder('folder');
			const existing = new MockTFile('folder/Test Task.md');
			const existingSuffix = new MockTFile('folder/test task (1).md');
			mockFolder.children = [existing, existingSuffix];
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === 'folder' ? mockFolder : null
			);
			mockApp.vault.create.mockImplementation(async (path: string) => {
				const file = new MockTFile(path);
				mockFolder.children.push(file);
				return file;
			});

			const first = await manager.createTask('folder', { title: 'Test Task' });
			expect(first.success).toBe(false);
			expect(first.conflict).toBe(true);
			expect(mockApp.vault.create).not.toHaveBeenCalled();

			const proposed = nextAvailableTaskFileName('Test Task', mockFolder, 'folder', mockApp.vault as unknown as Vault);
			expect(proposed).toBe('Test Task (2).md');

			const retry = await manager.createTask('folder', { title: 'Test Task' }, { fileName: proposed });
			expect(retry.success).toBe(true);
			const createdPath = mockApp.vault.create.mock.calls[0][0] as string;
			const createdContent = mockApp.vault.create.mock.calls[0][1] as string;
			expect(createdPath).toBe('folder/Test Task (2).md');
			expect(createdContent).toContain('title: Test Task');
			expect(createdContent).not.toContain('Test Task (2)');
		});

		it('returns error for non-existent folder', async () => {
			mockApp.vault.getAbstractFileByPath.mockReturnValue(null);

			const result = await manager.createTask('nonexistent', { title: 'Test' });

			expect(result.success).toBe(false);
			expect(result.error?.message).toContain('Folder not found');
		});

		it('preserves non-ASCII titles in the filename and the stored title', async () => {
			const { files } = mockRoundTripSetup();
			const titles = [
				'Zażółć gęślą jaźń ĄĘĆŁŃÓŚŹŻ',
				'Café über naïve résumé',
				'Задача по ремонту',
				'Εργασία κρίσιμη',
				'项目任务管理',
			];
			for (const title of titles) {
				const result = await manager.createTask('folder', { title });
				expect(result.success).toBe(true);
				const path = `folder/${title}.md`;
				expect(files.has(path)).toBe(true);
				const read = await manager.readTask(path);
				expect(read.success).toBe(true);
				expect(read.data?.title).toBe(title);
				expect(read.data?._title).toBe(title);
			}
		});

		it('strips forbidden characters from the filename but keeps them in the stored title', async () => {
			const { files, contents } = mockRoundTripSetup();
			const title = 'Zażółć: ważne?';
			const result = await manager.createTask('folder', { title });
			expect(result.success).toBe(true);
			expect(files.has('folder/Zażółć ważne.md')).toBe(true);
			const read = await manager.readTask('folder/Zażółć ważne.md');
			expect(read.data?.title).toBe(title);
			expect(read.data?._title).toBe(title);
			expect(contents.get('folder/Zażółć ważne.md')).toContain('title: "Zażółć: ważne?"');
		});

		it('strips control characters from the filename but keeps the stored title intact', async () => {
			const { files } = mockRoundTripSetup();
			const title = 'Zażółć\tgęślą';
			const result = await manager.createTask('folder', { title });
			expect(result.success).toBe(true);
			expect(files.has('folder/Zażółćgęślą.md')).toBe(true);
			const read = await manager.readTask('folder/Zażółćgęślą.md');
			expect(read.data?._title).toBe(title);
		});

		it('keeps the collision suffix on the filename but preserves the stored title', async () => {
			const { files, contents } = mockRoundTripSetup();
			const first = await manager.createTask('folder', { title: 'Duplicate task' });
			expect(first.success).toBe(true);
			expect(contents.get('folder/Duplicate task.md')).not.toContain('title:');

			const second = await manager.createTask('folder', { title: 'Duplicate task' }, { fileName: 'Duplicate task (1).md' });
			expect(second.success).toBe(true);
			expect(files.has('folder/Duplicate task (1).md')).toBe(true);

			const created = contents.get('folder/Duplicate task (1).md') ?? '';
			expect(created).toContain('title: Duplicate task');
			expect(created).not.toContain('title: Duplicate task (1)');

			const readFirst = await manager.readTask('folder/Duplicate task.md');
			const readSecond = await manager.readTask('folder/Duplicate task (1).md');
			expect(readFirst.data?._title).toBe('Duplicate task');
			expect(readSecond.data?._title).toBe('Duplicate task');
		});

		it('combines the collision suffix with non-ASCII titles without altering the task name', async () => {
			const { files } = mockRoundTripSetup();
			const title = 'Zażółć gęślą jaźń';
			const first = await manager.createTask('folder', { title });
			expect(first.success).toBe(true);
			const second = await manager.createTask('folder', { title }, { fileName: `${title} (1).md` });
			expect(second.success).toBe(true);
			expect(files.has(`folder/${title} (1).md`)).toBe(true);

			const readFirst = await manager.readTask(`folder/${title}.md`);
			const readSecond = await manager.readTask(`folder/${title} (1).md`);
			expect(readFirst.data?._title).toBe(title);
			expect(readSecond.data?._title).toBe(title);
		});

		it('round-trips titles with YAML special characters through create, read, update, and read', async () => {
			const titles = [
				'"TE', 'TE"', '"quoted"', "'a'", "O'Brien", 'a\\b', 'a: b', 'end:', '#tag', 'foo #bar',
				'[x]', '{y}', '|', '>', '!', '&', '*', '%', '@', '`', '- item',
				'line1\nline2', 'Zażółć "c: d" \'e\'',
			];
			for (let i = 0; i < titles.length; i++) {
				const title = titles[i];
				const { contents } = mockRoundTripSetup();
				const fileName = `title-${i}.md`;
				const path = `folder/${fileName}`;
				const created = await manager.createTask('folder', { title }, { fileName });
				expect(created.success).toBe(true);
				const raw = contents.get(path) ?? '';
				expect(raw.startsWith('---\n')).toBe(true);
				const match = raw.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
				expect(match).not.toBeNull();
				const parsed = parseYaml(match ? match[1] : '') as Record<string, unknown>;
				expect(parsed.title).toBe(title);
				const firstRead = await manager.readTask(path);
				expect(firstRead.success).toBe(true);
				expect(firstRead.data?.title).toBe(title);
				expect(firstRead.data?._title).toBe(title);

				const updated = await manager.updateTask(path, { status: 'done' });
				expect(updated.success).toBe(true);
				const rawUpdated = contents.get(path) ?? '';
				expect(rawUpdated.startsWith('---\n')).toBe(true);
				const updatedMatch = rawUpdated.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
				expect(updatedMatch).not.toBeNull();
				const parsedUpdated = parseYaml(updatedMatch ? updatedMatch[1] : '') as Record<string, unknown>;
				expect(parsedUpdated.title).toBe(title);
				const secondRead = await manager.readTask(path);
				expect(secondRead.success).toBe(true);
				expect(secondRead.data?.title).toBe(title);
				expect(secondRead.data?.status).toBe('done');
			}
		});

		it('round-trips custom property names and values with YAML special characters', async () => {
			const specialValues = [
				'"TE', 'TE"', '"quoted"', "'a'", "O'Brien", 'a\\b', 'a: b', 'end:', '#tag', 'foo #bar',
				'[x]', '{y}', '|', '>', '!', '&', '*', '%', '@', '`', '- item',
				'line1\nline2', 'Zażółć "c: d" \'e\'', 'true', 'false', 'null', '123', '2026-12-24', ' leading', 'trailing ',
			];
			const keys = [
				'Plain Value', 'Colon: Key', 'Quote"Key', "Apostrophe'Key", '#HashKey',
				'Unicode Zażółć: "Klucz"', 'a\\b key', 'true', '123',
			];
			const initial: Record<string, unknown> = { title: 'Custom YAML' };
			keys.forEach((key, index) => {
				initial[key] = specialValues[index % specialValues.length];
			});
			initial['Select: "status"'] = '"a: b" \\ #tag';
			initial['List Key: "items"'] = specialValues.slice(0, 15);
			initial['Empty-safe list'] = ['true', 'false', 'null', '123', 'a: b', 'a\\b', '"quoted"'];
			const { contents } = mockRoundTripSetup();
			const created = await manager.createTask('folder', initial, { fileName: 'custom.md' });
			expect(created.success).toBe(true);
			const path = 'folder/custom.md';
			const raw = contents.get(path) ?? '';
			expect(raw.startsWith('---\n')).toBe(true);
			const match = raw.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
			expect(match).not.toBeNull();
			const parsed = parseYaml(match ? match[1] : '') as Record<string, unknown>;
			for (const [key, value] of Object.entries(initial)) {
				if (key === 'title') continue;
				expect(parsed[key]).toEqual(value);
			}
			expect(parsed.title).toBe('Custom YAML');
			const typeMap = { 'Plain Value': 'text', 'Select: "status"': 'select', 'List Key: "items"': 'multiselect' };
			const read = await manager.readTask(path, typeMap);
			expect(read.success).toBe(true);
			for (const [key, value] of Object.entries(initial)) {
				if (key === 'title') continue;
				expect(read.data?.[key]).toEqual(value);
			}
			expect(read.data?.title).toBe('Custom YAML');

			const updatedValue = '"updated: [x] \\ #tag"';
			const updated = await manager.updateTask(path, { 'Plain Value': updatedValue });
			expect(updated.success).toBe(true);
			const rawUpdated = contents.get(path) ?? '';
			expect(rawUpdated.startsWith('---\n')).toBe(true);
			const updatedMatch = rawUpdated.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
			expect(updatedMatch).not.toBeNull();
			const parsedUpdated = parseYaml(updatedMatch ? updatedMatch[1] : '') as Record<string, unknown>;
			expect(parsedUpdated['Plain Value']).toBe(updatedValue);
			expect(parsedUpdated.title).toBe('Custom YAML');
			expect(parsedUpdated['Select: "status"']).toBe('"a: b" \\ #tag');
			expect(parsedUpdated['List Key: "items"']).toEqual(specialValues.slice(0, 15));
			const readUpdated = await manager.readTask(path, typeMap);
			expect(readUpdated.success).toBe(true);
			expect(readUpdated.data?.['Plain Value']).toBe(updatedValue);
			expect(readUpdated.data?.title).toBe('Custom YAML');
			expect(readUpdated.data?.['List Key: "items"']).toEqual(specialValues.slice(0, 15));
		});
	});

	describe('updateTask', () => {
		it('updates task frontmatter immutably', async () => {
			const originalContent = `---\nid: test-1\ntitle: Test Task\nstatus: todo\npriority: medium\n---\nBody`;
			const mockFile = new MockTFile('test.md');
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);
			mockApp.vault.read.mockResolvedValue(originalContent);

			const result = await manager.updateTask('test.md', { status: 'done', priority: 'high' });

			expect(result.success).toBe(true);
			expect(mockApp.vault.modify).toHaveBeenCalled();
			const modifiedContent = mockApp.vault.modify.mock.calls[0][1] as string;
			expect(modifiedContent).toContain('status: done');
			expect(modifiedContent).toContain('priority: high');
			expect(modifiedContent).toContain('Updated At:');
		});
	});

	describe('deleteTask', () => {
		it('moves file to trash', async () => {
			const mockFile = new MockTFile('test.md');
			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFile);
			mockApp.fileManager.trashFile.mockResolvedValue(undefined);

			const result = await manager.deleteTask('test.md');

			expect(result.success).toBe(true);
			expect(mockApp.fileManager.trashFile).toHaveBeenCalledWith(mockFile);
		});
	});

	describe('deletePropertyValues', () => {
		it('strips the property from every task file in the folder', async () => {
			const mockFolder = new MockTFolder('folder');
			const task1 = new MockTFile('folder/task1.md');
			const task2 = new MockTFile('folder/task2.md');
			mockFolder.children = [task1, task2];

			mockApp.vault.getAbstractFileByPath.mockReturnValue(mockFolder);
			mockApp.vault.read
				.mockResolvedValueOnce('---\nid: 1\ntitle: A\nstatus: todo\n---\nBody')
				.mockResolvedValueOnce('---\nid: 2\ntitle: B\n---\nBody');

			const result = await manager.deletePropertyValues('folder', 'status');

			expect(result.success).toBe(true);
			expect(result.data).toBe(1);
			expect(mockApp.vault.modify).toHaveBeenCalledTimes(1);
			const modifiedContent = mockApp.vault.modify.mock.calls[0][1] as string;
			expect(modifiedContent).not.toContain('status:');
			expect(modifiedContent).toContain('title: A');
		});
	});

	describe('getTasksInFolder', () => {
		it('collects tasks from folder and subfolders', async () => {
			const mockFolder = new MockTFolder('folder');
			const task1 = new MockTFile('folder/task1.md');
			const subfolder = new MockTFolder('folder/subfolder');
			const task2 = new MockTFile('folder/subfolder/task2.md');
			const note = new MockTFile('folder/note.txt');
			
			subfolder.children = [task2];
			mockFolder.children = [task1, subfolder, note];
			
			mockApp.vault.getAbstractFileByPath
				.mockReturnValueOnce(mockFolder) // for getTasksInFolder('folder')
				.mockReturnValueOnce(task1) // for readTask('folder/task1.md')
				.mockReturnValueOnce(task2); // for readTask('folder/subfolder/task2.md')
			mockApp.vault.read
				.mockResolvedValueOnce(`---\nid: 1\ntitle: Task 1\nstatus: todo\npriority: medium\n---\n`)
				.mockResolvedValueOnce(`---\nid: 2\ntitle: Task 2\nstatus: done\npriority: high\n---\n`);

			const result = await manager.getTasksInFolder('folder', true);

			expect(result.success).toBe(true);
			expect(result.data?.length).toBe(2);
			expect(result.data?.[0].title).toBe('Task 1');
			expect(result.data?.[1].title).toBe('Task 2');
		});
	});

	describe('inferSchemaFromTasks', () => {
		it('infers field types from tasks', () => {
			const tasks = [
				{ id: '1', title: 'Task 1', status: 'todo', priority: 'high', count: 5, tags: ['a', 'b'] },
				{ id: '2', title: 'Task 2', status: 'done', priority: 'low', count: 10, tags: ['c'] },
			];

			const schema = manager.inferSchemaFromTasks(tasks as unknown as TaskFileSchema[]);

			expect(schema.id).toBe('number'); // numeric strings are inferred as numbers
			expect(schema.title).toBe('string');
			expect(schema.status).toBe('string');
			expect(schema.priority).toBe('string');
			expect(schema.count).toBe('number');
			expect(schema.tags).toBe('array');
		});

		it('marks mixed types as mixed', () => {
			const tasks = [
				{ id: '1', value: 'text' },
				{ id: '2', value: 123 },
			];

			const schema = manager.inferSchemaFromTasks(tasks as unknown as TaskFileSchema[]);

			expect(schema.value).toBe('mixed');
		});
	});
});

describe('duplicate file confirmation', () => {
	it('shows the real existing filename while proposing based on the entered title', () => {
		const mockApp = createMockApp();
		const folder = new MockTFolder('folder');
		const existing = new MockTFile('folder/existing.md');
		folder.children = [existing];
		mockApp.vault.getAbstractFileByPath.mockReturnValue(null);

		const candidate = sanitizeFileName('EXISTING');
		const existingFile = findFileNameCollisionInFolder(folder, `${candidate}.md`);
		expect(existingFile).toBe(existing);
		expect(existingFile?.name).toBe('existing.md');

		const proposed = nextAvailableTaskFileName(candidate, folder, 'folder', mockApp.vault as unknown as Vault);
		expect(proposed).toBe('EXISTING (1).md');

		const message = buildDuplicateFileConfirmation('EXISTING', existingFile ? existingFile.name : '', proposed);
		expect(message).toContain('A file named "existing.md" already exists in this folder.');
		expect(message).toContain('Create the file as "EXISTING (1).md" instead?');
		expect(message).toContain('The task name stays "EXISTING".');
		expect(message).not.toContain('A file named "EXISTING.md"');
	});
});

describe('sanitizeFileName', () => {
	it('keeps Unicode letters and diacritics across scripts', () => {
		expect(sanitizeFileName('Zażółć gęślą jaźń ĄĘĆŁŃÓŚŹŻ')).toBe('Zażółć gęślą jaźń ĄĘĆŁŃÓŚŹŻ');
		expect(sanitizeFileName('Café über naïve')).toBe('Café über naïve');
		expect(sanitizeFileName('Задача по ремонту')).toBe('Задача по ремонту');
		expect(sanitizeFileName('Εργασία κρίσιμη')).toBe('Εργασία κρίσιμη');
		expect(sanitizeFileName('项目任务管理')).toBe('项目任务管理');
	});

	it('strips only filesystem-forbidden and control characters', () => {
		expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).toBe('abcdefghijklmn');
		expect(sanitizeFileName('Zażółć\u0000gęślą\u007f')).toBe('Zażółćgęślą');
		expect(sanitizeFileName('.Leading dots')).toBe('Leading dots');
		expect(sanitizeFileName('Trailing dots...')).toBe('Trailing dots');
		expect(sanitizeFileName('???')).toBe('Untitled');
	});

	it('normalizes decomposed characters to NFC without dropping them', () => {
		const decomposed = 'Zaz\u0301ol\u0301c\u0301';
		expect(sanitizeFileName(decomposed)).toBe(decomposed.normalize('NFC'));
	});
});