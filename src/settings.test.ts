import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, PluginSettings } from './types/plugin-settings';

describe('Plugin settings contract', () => {
	it('has all fields main.ts depends on', () => {
		const settings = DEFAULT_SETTINGS;
		expect(typeof settings.databaseFileName).toBe('string');
		expect(Array.isArray(settings.colorRules)).toBe(true);
		expect(settings.defaultBoardConfig).toHaveProperty('schema');
		expect(settings.defaultBoardConfig).toHaveProperty('views');
	});

	it('produces a complete settings object when merged over defaults', () => {
		const merged = Object.assign({}, DEFAULT_SETTINGS, { databaseFileName: 'Custom-board' });
		expect(merged.databaseFileName).toBe('Custom-board');
		expect(merged.databaseFileName).not.toBe(undefined);
	});

	it('preserves a v1.0.3 data.json shape and fills only the new defaults on load', () => {
		const legacyData: Omit<PluginSettings, 'hasCompletedOnboarding'> = {
			databaseFileName: 'Legacy-board',
			defaultBoardConfig: {
				schema: [
					{
						id: 'Status',
						name: 'Status',
						type: 'select',
						visible: true,
						options: [{ value: 'To do' }, { value: 'Done' }],
					},
				],
				views: [
					{
						id: 'default',
						type: 'board',
						filters: [],
						sorts: [],
						hiddenColumns: [],
						columnWidths: {},
						groupByColumnId: 'Status',
					},
				],
			},
			colorRules: [
				{
					id: 'r1',
					name: 'High priority',
					kind: 'condition',
					columnId: 'Priority',
					operator: 'is',
					value: 'High',
					backgroundColor: '#fee',
					textColor: '#900',
					priority: 0,
				},
			],
			excludedProperties: ['Rare'],
			updatedAtFieldName: 'Updated At',
			createdAtFieldName: 'Created At',
			autoUpdateUpdatedAt: true,
			autoUpdateCreatedAt: true,
			pageSize: 30,
			colorGroupPanels: true,
			cardFontSize: 16,
			compactMode: true,
		};

		const merged: PluginSettings = Object.assign({}, DEFAULT_SETTINGS, legacyData);

		expect(merged.databaseFileName).toBe('Legacy-board');
		expect(merged.defaultBoardConfig).toEqual(legacyData.defaultBoardConfig);
		expect(merged.defaultBoardConfig.schema[0].id).toBe('Status');
		expect(merged.defaultBoardConfig.views[0].groupByColumnId).toBe('Status');
		expect(merged.colorRules).toEqual(legacyData.colorRules);
		expect(merged.excludedProperties).toEqual(['Rare']);
		expect(merged.updatedAtFieldName).toBe('Updated At');
		expect(merged.createdAtFieldName).toBe('Created At');
		expect(merged.pageSize).toBe(30);
		expect(merged.colorGroupPanels).toBe(true);
		expect(merged.cardFontSize).toBe(16);
		expect(merged.compactMode).toBe(true);
		expect(merged.hasCompletedOnboarding).toBe(false);
	});
});
