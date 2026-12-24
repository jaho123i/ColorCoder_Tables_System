import { App, Modal, TFile } from 'obsidian';
import { ColorRule, ColumnSchema, ColorRuleKind } from '../types/index';
import { generateDefaultColorRules } from '../core/color-coding';
import { ColorCoderManager } from '../core/ColorCoderManager';
import { adoptStatsIntoSchema } from '../core/property-adoption';

export interface OnboardingResult {
	colorRules: ColorRule[];
	dismissed: boolean;
	completed: boolean;
}

/**
 * First-run onboarding modal for setting up default color rules.
 * Appears after first board creation if user hasn't completed onboarding.
 */
export class OnboardingModal extends Modal {
	private result: OnboardingResult = { colorRules: [], dismissed: false, completed: false };
	private stagedRules: ColorRule[] = [];
	private properties: ColumnSchema[] = [];
	private rulesRoot: HTMLElement | null = null;
	private onComplete: (result: OnboardingResult) => void;
	private manager: ColorCoderManager;
	private boardFile: TFile;

	constructor(
		app: App,
		manager: ColorCoderManager,
		boardFile: TFile,
		existingRules: ColorRule[],
		onComplete: (result: OnboardingResult) => void
	) {
		super(app);
		this.manager = manager;
		this.boardFile = boardFile;
		this.stagedRules = existingRules.map(r => ({ ...r }));
		this.onComplete = onComplete;
	}

	onOpen(): void {
		this.modalEl.addClass('cc-modal');
		this.modalEl.addClass('cc-onboarding-modal');
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl('h2', { text: 'Welcome to ColorCoder tables!' });
		contentEl.createEl('p', {
			text: 'Set up your default color rules for new boards. These rules will color cards based on property values.',
			cls: 'setting-item-description'
		});

		// Show loading state
		const loadingEl = contentEl.createDiv({ cls: 'cc-onboarding-loading' });
		loadingEl.createEl('p', { text: 'Loading properties from your vault...', cls: 'setting-item-description' });

		// Fetch properties with options from the board folder
		const folderPath = this.boardFile.parent?.path ?? '';
		this.manager.getFolderPropertyStats(folderPath).then(stats => {
			// Convert stats to ColumnSchema with options
			this.properties = adoptStatsIntoSchema(stats, [], []);

			// Generate suggested rules from properties
			const suggested = generateDefaultColorRules(this.properties);
			if (this.stagedRules.length === 0 && suggested.length > 0) {
				this.stagedRules = suggested;
			}

			loadingEl.remove();
			this.renderEditor(contentEl);
		}).catch(err => {
			console.error('ColorCoder: failed to load properties for onboarding', err);
			loadingEl.remove();
			contentEl.createEl('p', { 
				text: 'Failed to load properties. You can still add rules manually.', 
				cls: 'setting-item-description' 
			});
			this.properties = [];
			this.renderEditor(contentEl);
		});
	}

	private renderEditor(contentEl: HTMLElement): void {
		// Rules editor
		const scrollArea = contentEl.createDiv({ cls: 'cc-modal-scroll' });
		const rulesContainer = scrollArea.createDiv({ cls: 'cc-onboarding-rules' });
		this.rulesRoot = rulesContainer;
		this.renderRules(rulesContainer);

		// Add rule buttons
		const addButtons = scrollArea.createDiv({ cls: 'cc-rule-add' });
		const mkAdd = (kind: ColorRuleKind, label: string) => {
			const btn = addButtons.createEl('button', { text: label, cls: 'mod-cta' });
			btn.addEventListener('click', () => {
				this.stagedRules.push(this.makeRule(kind));
				this.renderRules(rulesContainer);
			});
		};
		mkAdd('condition', '+ Add condition rule');
		mkAdd('gradient', '+ Add gradient rule');

		// Dismiss checkbox
		const dismissWrap = scrollArea.createDiv({ cls: 'cc-onboarding-dismiss' });
		const checkbox = dismissWrap.createEl('input', { type: 'checkbox' });
		checkbox.id = 'cc-onboarding-dismiss';
		const label = dismissWrap.createEl('label', { attr: { for: 'cc-onboarding-dismiss' } });
		label.appendText(" Don't show this again");
		checkbox.addEventListener('change', () => {
			this.result.dismissed = checkbox.checked;
		});

		// Footer buttons
		const footer = contentEl.createDiv({ cls: 'modal-button-container' });
		footer.createEl('button', { text: 'Skip', cls: 'mod-warning' }).addEventListener('click', () => {
			this.result.dismissed = true;
			this.close();
		});
		const saveBtn = footer.createEl('button', { text: 'Save & continue', cls: 'mod-cta' });
		saveBtn.addEventListener('click', () => {
			this.result.colorRules = this.stagedRules.map(r => ({ ...r }));
			this.result.completed = true;
			this.close();
		});
	}

	private makeRule(kind: ColorRuleKind): ColorRule {
		const firstProp = this.properties[0];
		const rule: ColorRule = {
			id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
			name: kind === 'gradient' ? 'New gradient' : 'New rule',
			kind,
			columnId: firstProp?.id ?? '',
			operator: 'is',
			value: '',
			backgroundColor: '#9E9E9E',
			textColor: '#FFFFFF',
			priority: 0,
		};
		if (kind === 'gradient') {
			rule.gradientStart = '#4CAF50';
			rule.gradientEnd = '#F44336';
			rule.gradientTextStart = '#FFFFFF';
			rule.gradientTextEnd = '#FFFFFF';
			const prop = this.properties.find(p => p.id === rule.columnId);
			const values = prop?.options?.map(o => o.value) ?? [];
			rule.gradientValues = values.map(v => ({ value: v, auto: true, autoText: true }));
		}
		return rule;
	}

	private renderRules(container: HTMLElement): void {
		container.empty();
		
		if (this.stagedRules.length === 0) {
			container.createEl('p', {
				text: 'No color rules yet. Add one above to get started.',
				cls: 'setting-item-description'
			});
			return;
		}

		const table = container.createDiv({ cls: 'cc-props-table' });
		table.createDiv({ cls: 'cc-props-header' })
			.createSpan({ text: 'Rule · Type · Match / Gradient · Priority' });

		for (let i = 0; i < this.stagedRules.length; i++) {
			const rule = this.stagedRules[i];
			this.renderRuleRow(table, rule, i);
		}
	}

	private renderRuleRow(container: HTMLElement, rule: ColorRule, index: number): void {
		const row = container.createDiv({ cls: 'cc-rule-card' });

		// Header: name + kind toggle
		const header = row.createDiv({ cls: 'cc-rule-header' });
		const nameInput = header.createEl('input', {
			type: 'text',
			placeholder: 'Rule name',
			cls: 'cc-props-name cc-rule-name',
			value: rule.name,
		});
		nameInput.addEventListener('change', () => {
			rule.name = nameInput.value;
		});

		// Kind toggle
		const kindToggle = header.createDiv({ cls: 'cc-kind-toggle' });
		const kinds: [ColorRuleKind, string][] = [['condition', 'Condition'], ['gradient', 'Gradient']];
		for (const [kind, label] of kinds) {
			const btn = kindToggle.createEl('button', { text: label, cls: `cc-kind-btn cc-kind-${kind}` });
			if ((rule.kind ?? 'condition') === kind) btn.addClass('is-active');
			btn.addEventListener('click', () => {
				if ((rule.kind ?? 'condition') === kind) return;
				rule.kind = kind;
				if (kind === 'gradient' && (!rule.gradientValues || rule.gradientValues.length === 0)) {
					const prop = this.properties.find(p => p.id === rule.columnId);
					const values = prop?.options?.map(o => o.value) ?? [];
					rule.gradientValues = values.map(v => ({ value: v, auto: true, autoText: true }));
					rule.gradientStart = '#4CAF50';
					rule.gradientEnd = '#F44336';
					rule.gradientTextStart = '#FFFFFF';
					rule.gradientTextEnd = '#FFFFFF';
				}
				kindToggle.querySelectorAll('.cc-kind-btn').forEach(b => b.removeClass('is-active'));
				btn.addClass('is-active');
				this.renderRules(this.rulesRoot!);
			});
		}

		// Body: kind-specific editor
		const body = row.createDiv({ cls: 'cc-rule-body' });
		this.renderRuleBody(body, rule);

		// Footer: priority + remove
		const footer = row.createDiv({ cls: 'cc-rule-footer' });
		footer.createSpan({ text: 'Priority', cls: 'cc-rule-footer-label' });
		
		const up = footer.createEl('button', { text: '↑', title: 'Move up', cls: 'cc-rule-order' });
		up.disabled = index === 0;
		up.addEventListener('click', () => {
			if (index > 0) {
				[this.stagedRules[index - 1], this.stagedRules[index]] = [this.stagedRules[index], this.stagedRules[index - 1]];
				this.renderRules(this.rulesRoot!);
			}
		});
		
		const down = footer.createEl('button', { text: '↓', title: 'Move down', cls: 'cc-rule-order' });
		down.disabled = index === this.stagedRules.length - 1;
		down.addEventListener('click', () => {
			if (index < this.stagedRules.length - 1) {
				[this.stagedRules[index], this.stagedRules[index + 1]] = [this.stagedRules[index + 1], this.stagedRules[index]];
				this.renderRules(this.rulesRoot!);
			}
		});

		const remove = footer.createEl('button', { text: '✕', title: 'Remove rule', cls: 'cc-rule-remove' });
		remove.addEventListener('click', () => {
			this.stagedRules.splice(index, 1);
			this.renderRules(this.rulesRoot!);
		});
	}

	private renderRuleBody(container: HTMLElement, rule: ColorRule): void {
		if ((rule.kind ?? 'condition') === 'gradient') {
			this.renderGradientBody(container, rule);
		} else {
			this.renderConditionBody(container, rule);
		}
	}

	private renderConditionBody(container: HTMLElement, rule: ColorRule): void {
		const line = container.createDiv({ cls: 'cc-props-line' });
		line.createSpan({ text: 'Condition', cls: 'cc-props-label' });

		// Property selector
		if (this.properties.length > 0) {
			const select = line.createEl('select', { cls: 'dropdown' });
			for (const p of this.properties) {
				select.createEl('option', { value: p.id, text: p.name ?? p.id });
			}
			if (!this.properties.some(p => p.id === rule.columnId)) {
				select.createEl('option', { value: rule.columnId, text: rule.columnId });
			}
			select.value = rule.columnId;
			select.addEventListener('change', () => {
				rule.columnId = select.value;
			});
		} else {
			const input = line.createEl('input', {
				type: 'text',
				placeholder: 'property (e.g. priority)',
				cls: 'cc-rule-column',
				value: rule.columnId,
			});
			input.addEventListener('change', () => { rule.columnId = input.value; });
		}

		// Operator
		const opSelect = line.createEl('select', { cls: 'dropdown' });
		const operators = { is: 'is', is_not: 'is not', contains: 'contains', not_contains: 'not contains', starts_with: 'starts with', ends_with: 'ends with', gt: '>', lt: '<', is_empty: 'is empty', is_not_empty: 'is not empty' };
		for (const [val, label] of Object.entries(operators)) {
			opSelect.createEl('option', { value: val, text: label });
		}
		opSelect.value = rule.operator;
		opSelect.addEventListener('change', () => { rule.operator = opSelect.value as ColorRule['operator']; });

		// Value
		const valueInput = line.createEl('input', {
			type: 'text',
			placeholder: 'value (e.g. high)',
			cls: 'cc-rule-value',
			value: rule.value,
		});
		valueInput.addEventListener('change', () => { rule.value = valueInput.value; });

		// Colors
		const colorLine = container.createDiv({ cls: 'cc-props-line' });
		colorLine.createSpan({ text: 'Color', cls: 'cc-props-label' });
		const swatch = colorLine.createDiv({ cls: 'cc-rule-swatch', text: 'Aa' });
		const updateSwatch = () => swatch.setCssProps({
			'--cc-rule-bg': rule.backgroundColor,
			'--cc-rule-text': rule.textColor,
		});
		updateSwatch();

		const bgColor = colorLine.createEl('input', { type: 'color', value: rule.backgroundColor, cls: 'cc-color-input' });
		bgColor.addEventListener('change', () => { rule.backgroundColor = bgColor.value; updateSwatch(); });
		const textColor = colorLine.createEl('input', { type: 'color', value: rule.textColor, cls: 'cc-color-input' });
		textColor.addEventListener('change', () => { rule.textColor = textColor.value; updateSwatch(); });
	}

	private renderGradientBody(container: HTMLElement, rule: ColorRule): void {
		if (!rule.gradientValues) rule.gradientValues = [];

		container.createDiv({
			cls: 'setting-item-description cc-gradient-desc',
			text: 'The first and last values set the gradient\'s start and end colors. Middle values can stay locked to the gradient (auto) or override it with their own color.',
		});

		// Property selector
		const propLine = container.createDiv({ cls: 'cc-props-line' });
		propLine.createSpan({ text: 'Property', cls: 'cc-props-label' });
		if (this.properties.length > 0) {
			const select = propLine.createEl('select', { cls: 'dropdown' });
			for (const p of this.properties) {
				select.createEl('option', { value: p.id, text: p.name ?? p.id });
			}
			if (!this.properties.some(p => p.id === rule.columnId)) {
				select.createEl('option', { value: rule.columnId, text: rule.columnId });
			}
			select.value = rule.columnId;
			select.addEventListener('change', () => {
				rule.columnId = select.value;
				const prop = this.properties.find(p => p.id === rule.columnId);
				const vals = prop?.options?.map(o => o.value) ?? [];
				rule.gradientValues = vals.map(v => ({ value: v, auto: true, autoText: true }));
				this.renderRules(this.rulesRoot!);
			});
		} else {
			const input = propLine.createEl('input', {
				type: 'text',
				placeholder: 'property (e.g. priority)',
				cls: 'cc-rule-column',
				value: rule.columnId,
			});
			input.addEventListener('change', () => { rule.columnId = input.value; });
		}

		// Gradient points
		const pointsContainer = container.createDiv({ cls: 'cc-gradient-points' });
		this.renderGradientPoints(pointsContainer, rule);
	}

	private renderGradientPoints(container: HTMLElement, rule: ColorRule): void {
		container.empty();
		const values = rule.gradientValues ?? [];

		if (values.length === 0) {
			container.createDiv({ cls: 'cc-props-detail', text: 'No gradient points. Select a property with options above.' });
			return;
		}

		const table = container.createDiv({ cls: 'cc-gradient-table' });
		const head = table.createDiv({ cls: 'cc-gradient-row cc-gradient-head' });
		head.createSpan({ text: 'Value', cls: 'cc-gradient-col-label' });
		head.createSpan({ text: 'Background', cls: 'cc-gradient-col-label' });
		head.createSpan({ text: 'Text', cls: 'cc-gradient-col-label' });
		head.createSpan({ text: '', cls: 'cc-gradient-col-label' });

		const prop = this.properties.find(p => p.id === rule.columnId);
		const orderMap = new Map((prop?.options ?? []).map((o, idx) => [o.value, idx]));
		const sortedValues = [...values].sort((a, b) => {
			const ia = orderMap.has(a.value) ? orderMap.get(a.value)! : Number.MAX_SAFE_INTEGER;
			const ib = orderMap.has(b.value) ? orderMap.get(b.value)! : Number.MAX_SAFE_INTEGER;
			return ia - ib;
		});

		sortedValues.forEach((cfg, i) => {
			const isFirst = i === 0;
			const isLast = i === sortedValues.length - 1;
			const row = table.createDiv({ cls: 'cc-gradient-row' });

			// Value
			const valCell = row.createDiv({ cls: 'cc-gradient-cell' });
			const valInput = valCell.createEl('input', { type: 'text', placeholder: 'value', cls: 'cc-rule-value', value: cfg.value });
			valInput.addEventListener('change', () => { cfg.value = valInput.value.trim() || cfg.value; });

			if (isFirst || isLast) {
				// Endpoints: gradient start/end colors
				const bound = isFirst
					? { get: () => rule.gradientStart ?? '#4CAF50', set: (c: string) => (rule.gradientStart = c) }
					: { get: () => rule.gradientEnd ?? '#F44336', set: (c: string) => (rule.gradientEnd = c) };
				const bgCell = row.createDiv({ cls: 'cc-gradient-cell' });
				const bgInput = bgCell.createEl('input', { type: 'color', value: bound.get(), cls: 'cc-color-input' });
				bgInput.addEventListener('change', () => { bound.set(bgInput.value); });
				const textCell = row.createDiv({ cls: 'cc-gradient-cell' });
				const textInput = textCell.createEl('input', { type: 'color', value: isFirst ? (rule.gradientTextStart ?? '#FFFFFF') : (rule.gradientTextEnd ?? '#FFFFFF'), cls: 'cc-color-input' });
				textInput.addEventListener('change', () => {
					if (isFirst) rule.gradientTextStart = textInput.value;
					else rule.gradientTextEnd = textInput.value;
				});
				row.createSpan({ text: isFirst ? 'start' : 'end', cls: 'cc-gradient-badge' });
			} else {
				// Middle points: auto or override
				const bgCell = row.createDiv({ cls: 'cc-gradient-cell' });
				const bgInput = bgCell.createEl('input', { type: 'color', value: cfg.color ?? '#9E9E9E', cls: 'cc-color-input' });
				bgInput.addEventListener('change', () => { cfg.color = bgInput.value; cfg.auto = false; });
				const textCell = row.createDiv({ cls: 'cc-gradient-cell' });
				const textInput = textCell.createEl('input', { type: 'color', value: cfg.textColor ?? '#FFFFFF', cls: 'cc-color-input' });
				textInput.addEventListener('change', () => { cfg.textColor = textInput.value; cfg.autoText = false; });
				const rm = row.createEl('button', { text: '✕', title: 'Remove point', cls: 'cc-gradient-remove' });
				rm.addEventListener('click', () => {
					const idx = rule.gradientValues!.findIndex(v => v === cfg);
					if (idx >= 0) rule.gradientValues!.splice(idx, 1);
					this.renderRules(this.rulesRoot!);
				});
			}
		});
	}

	onClose(): void {
		this.onComplete(this.result);
		this.contentEl.empty();
	}
}