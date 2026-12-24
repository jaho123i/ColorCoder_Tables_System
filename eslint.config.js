import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';

export default tseslint.config(
	js.configs.recommended,
	...tseslint.configs.recommendedTypeChecked,
	...obsidianmd.configs.recommended,
	{
		ignores: [
			'main.js',
			'node_modules/',
			'source_codes/',
			'Sample Obsidian Vault/',
			'tests/',
			'.opencode/',
			'My ColorCoder Vault/**',
			'**/*.js',
			'esbuild.config.mjs',
			'eslint.config.mts',
			'version-bump.mjs',
			'versions.json',
			'package*.json',
			'tsconfig.json',
			'vitest.config.ts'
		],
	},
	{
		files: ['src/**/*.{ts,tsx}'],
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node
			},
			parserOptions: {
				project: './tsconfig.json',
			},
		},
		plugins: {
			obsidianmd,
		},
		rules: {
			'@typescript-eslint/no-explicit-any': 'error',
			'@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
			'obsidianmd/no-unsupported-api': 'error',
			'obsidianmd/prefer-create-el': 'error',
			'@typescript-eslint/no-unsafe-assignment': 'error',
			'@typescript-eslint/no-unsafe-member-access': 'error',
			'@typescript-eslint/no-unsafe-call': 'error',
			'@typescript-eslint/no-unsafe-argument': 'error',
			'@typescript-eslint/no-unsafe-return': 'error',
			'@typescript-eslint/no-misused-promises': 'error',
			'obsidianmd/ui/sentence-case': ['error', { brands: ['ColorCoder', 'Notion'] }]
		},
	}
);
