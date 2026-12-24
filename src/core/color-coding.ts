import { TaskFileSchema } from '../types/task-schema';
import { ColorRule, FilterOperator, GradientValueConfig, ColumnSchema } from '../types/index';
import { valueToString } from './value-utils';
import { normalizeOptionValue } from './property-types';

export interface ColorOutput {
  bgColor: string;
  textColor: string;
  borderColor?: string;
}

function getFieldValue(task: TaskFileSchema, fieldId: string): unknown {
  // Exact key first, then case-insensitive fallback so a rule on `Priority`
  // still matches the normalized `priority` field (and vice versa).
  if (fieldId in task) return task[fieldId];
  const lower = fieldId.toLowerCase();
  for (const key of Object.keys(task)) {
    if (key.toLowerCase() === lower) return task[key];
  }
  return undefined;
}

function evaluateCondition(value: unknown, operator: FilterOperator, conditionValue: string): boolean {
  if (value === null || value === undefined) {
    return operator === 'is_empty' || operator === 'is_not';
  }

  const strValue = valueToString(value).toLowerCase();
  const condition = conditionValue.toLowerCase();

  switch (operator) {
    case 'is':
      return strValue === condition;
    case 'is_not':
      return strValue !== condition;
    case 'contains':
      return strValue.includes(condition);
    case 'not_contains':
      return !strValue.includes(condition);
    case 'starts_with':
      return strValue.startsWith(condition);
    case 'ends_with':
      return strValue.endsWith(condition);
    case 'gt':
      return !isNaN(Number(value)) && !isNaN(Number(conditionValue)) && Number(value) > Number(conditionValue);
    case 'lt':
      return !isNaN(Number(value)) && !isNaN(Number(conditionValue)) && Number(value) < Number(conditionValue);
    case 'gte':
      return !isNaN(Number(value)) && !isNaN(Number(conditionValue)) && Number(value) >= Number(conditionValue);
    case 'lte':
      return !isNaN(Number(value)) && !isNaN(Number(conditionValue)) && Number(value) <= Number(conditionValue);
    case 'is_checked':
      return value === true || value === 'true';
    case 'is_unchecked':
      return value === false || value === 'false';
    case 'is_empty':
      return value === '' || value === null || value === undefined;
    case 'is_not_empty':
      return value !== '' && value !== null && value !== undefined;
    default:
      return false;
  }
}

/**
 * Generate dynamic default color rules based on properties found in files.
 * Returns 1 condition rule and 1 gradient rule based on:
 * - Property with only 2 values → condition rule
 * - Property with "prio" in name → gradient rule
 * - If multiple properties exist, condition and gradient use DIFFERENT properties
 */
export function generateDefaultColorRules(properties: ColumnSchema[]): ColorRule[] {
  const rules: ColorRule[] = [];
  
  // Get all select/multiselect properties with options
  const selectProps = properties.filter(p => 
    (p.type === 'select' || p.type === 'multiselect') && 
    p.options && 
    p.options.length > 0
  );
  
  if (selectProps.length === 0) return rules;
  
  // Find property with only 2 values (for condition rule)
  const twoValueProp = selectProps.find(p => p.options!.length === 2);
  
  // Find property with "prio" in name (for gradient rule)
  const prioProp = selectProps.find(p => 
    p.id.toLowerCase().includes('prio') || 
    p.name.toLowerCase().includes('prio')
  );
  
  // Pick condition property (prefer 2-value, then any)
  const conditionProp = twoValueProp || selectProps[0];
  
  // Pick gradient property (prefer prio, then any DIFFERENT from condition)
  const gradientProp = prioProp || selectProps.find(p => p.id !== conditionProp.id) || selectProps[0];
  
  // Create condition rule (priority 10 - higher than defaults)
  if (conditionProp) {
    const values = conditionProp.options!.map(o => o.value);
    rules.push({
      id: `condition-${conditionProp.id}`,
      name: `${conditionProp.name}: ${values[0]}`,
      kind: 'condition',
      columnId: conditionProp.id,
      operator: 'is',
      value: values[0],
      backgroundColor: '#FF5252',
      textColor: '#FFFFFF',
      priority: 10,
    });
  }
  
  // Create gradient rule (priority 9 - lower than condition)
  const gradientValues = gradientProp.options!.map(o => o.value);
  if (gradientValues.length > 1) {
    rules.push({
      id: `gradient-${gradientProp.id}`,
      name: `${gradientProp.name} gradient`,
      kind: 'gradient',
      columnId: gradientProp.id,
      operator: 'is',
      value: '',
      backgroundColor: '#9E9E9E',
      textColor: '#FFFFFF',
      priority: 9,
      gradientValues: gradientValues.map(v => ({ value: v, auto: true, autoText: true })),
      gradientStart: '#4CAF50',
      gradientEnd: '#F44336',
      gradientTextStart: '#FFFFFF',
      gradientTextEnd: '#FFFFFF',
    });
  }
  
  return rules;
}

export function computeColor(task: TaskFileSchema, colorRules: ColorRule[]): ColorOutput {
  // If no custom rules provided, return default gray (no hardcoded rules)
  const rulesToUse = colorRules.length > 0 ? colorRules : [];
  return applyColorRules(task, rulesToUse);
}

export function applyColorRules(task: TaskFileSchema, colorRules: ColorRule[]): ColorOutput {
  // Sort rules by priority (higher priority first)
  const sortedRules = [...colorRules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  
  // Default color (gray)
  let result: ColorOutput = {
    bgColor: '#9E9E9E',
    textColor: '#FFFFFF',
    borderColor: '#9E9E9E',
  };
  
  for (const rule of sortedRules) {
    if (rule.kind === 'gradient') {
      const gradient = applyGradientRule(task, rule);
      if (gradient) { result = gradient; break; }
      continue;
    }

    const fieldValue = getFieldValue(task, rule.columnId);
    const conditionValue = rule.value;
    
    if (evaluateCondition(fieldValue, rule.operator, conditionValue)) {
      result = {
        bgColor: rule.backgroundColor,
        textColor: rule.textColor,
        borderColor: rule.backgroundColor,
      };
      break; // First match wins
    }
  }
  
  return result;
}

/** Interpolate a hex color between two hex colors at t in [0,1]. */
function lerpHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 0xff) + (((pb >> 16) & 0xff) - ((pa >> 16) & 0xff)) * t);
  const g = Math.round(((pa >> 8) & 0xff) + (((pb >> 8) & 0xff) - ((pa >> 8) & 0xff)) * t);
  const bl = Math.round((pa & 0xff) + ((pb & 0xff) - (pa & 0xff)) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1).toUpperCase()}`;
}

/**
 * Color of one gradient point, interpolated through the nearest defined
 * anchors (endpoints always count; overridden middle points are anchors too).
 * This is the SAME interpolation the gradient editor's auto circles use, so a
 * card on the board always shows the exact color the editor previews.
 */
export function gradientColorAt(
  rule: ColorRule,
  values: GradientValueConfig[],
  index: number,
  key: 'color' | 'textColor',
  autoKey: 'auto' | 'autoText'
): string {
  const cfg = values[index];
  const overridden = autoKey === 'auto' ? (cfg.auto === false && cfg.color) : (cfg.autoText === false && cfg.textColor);
  if (overridden) return (key === 'color' ? cfg.color : cfg.textColor) as string;

  const start = key === 'color' ? (rule.gradientStart ?? '#4CAF50') : (rule.gradientTextStart ?? '#FFFFFF');
  const end = key === 'color' ? (rule.gradientEnd ?? '#F44336') : (rule.gradientTextEnd ?? '#FFFFFF');

  // Endpoints use the gradient's start/end colors exactly.
  if (index === 0) return start;
  if (index === values.length - 1) return end;

  let left = -1, right = values.length;
  for (let j = 0; j < values.length; j++) {
    const c = values[j];
    const def = autoKey === 'auto' ? (c.auto === false && c.color) : (c.autoText === false && c.textColor);
    if (j === 0 || j === values.length - 1 || def) {
      if (j < index) left = j;
      else if (j > index && right === values.length) right = j;
    }
  }
  const leftColor = left === -1 ? start : (autoKey === 'auto' ? (values[left].color ?? start) : (values[left].textColor ?? start));
  const rightColor = right === values.length ? end : (autoKey === 'auto' ? (values[right].color ?? end) : (values[right].textColor ?? end));
  const span = right - left;
  const t = span <= 0 ? 0 : (index - left) / span;
  return lerpHex(leftColor, rightColor, t);
}

/**
 * Gradient rule: colors a task by where its value sits in the rule's ordered
 * value list (first value = start color, last value = end color, middle values
 * interpolated). Returns null when the rule doesn't match the task so callers
 * fall through to the next rule.
 */
function applyGradientRule(task: TaskFileSchema, rule: ColorRule): ColorOutput | null {
  const values = rule.gradientValues ?? [];
  if (values.length === 0) return null;
  const fieldValue = getFieldValue(task, rule.columnId);
  if (fieldValue === null || fieldValue === undefined) return null;
  const str = valueToString(fieldValue);
  if (str.trim() === '') return null;
  const idx = values.findIndex(v => sameGradientValue(v.value, str));
  if (idx === -1) return null;

  const bgColor = gradientColorAt(rule, values, idx, 'color', 'auto');
  const textColor = gradientColorAt(rule, values, idx, 'textColor', 'autoText');
  return { bgColor, textColor, borderColor: bgColor };
}

/** Case-insensitive value comparison, matching the rule matching logic. */
function sameGradientValue(a: string, b: string): boolean {
	return normalizeOptionValue(String(a)) === normalizeOptionValue(String(b));
}

export function renamePropertyInColorRules(rules: ColorRule[], oldId: string, newId: string): ColorRule[] {
	if (!oldId || oldId === newId) return rules;
	return rules.map(rule => (rule.columnId === oldId ? { ...rule, columnId: newId } : rule));
}

export function getUnassignedGradientValues(rule: ColorRule, properties?: ColumnSchema[], existingValues: string[] = []): string[] {
	const prop = properties?.find(p => p.id === rule.columnId);
	const used = rule.gradientValues ?? [];
	const candidates: string[] = [];
	const seen = new Set<string>();
	const addCandidate = (raw: string) => {
		const value = raw.trim();
		if (!value) return;
		const key = normalizeOptionValue(value);
		if (seen.has(key)) return;
		seen.add(key);
		candidates.push(value);
	};
	for (const option of prop?.options ?? []) addCandidate(option.value);
	for (const value of existingValues) addCandidate(value);
	return candidates.filter(v => !used.some(g => sameGradientValue(g.value, v)));
}

/** Effective bg/text colors of every stop of a gradient rule. */
function gradientStopColors(rule: ColorRule, values: GradientValueConfig[]): { bg: string[]; text: string[] } {
	const bg: string[] = [];
	const text: string[] = [];
	for (let i = 0; i < values.length; i++) {
		bg.push(gradientColorAt(rule, values, i, 'color', 'auto'));
		text.push(gradientColorAt(rule, values, i, 'textColor', 'autoText'));
	}
	return { bg, text };
}

/**
 * Remove a property value from every Gradient rule targeting that property.
 * Rules that do not contain the value are untouched. A rule with 3 or more
 * values shrinks by one and keeps the exact pre-removal effective bg/text
 * colors of the remaining values (stops whose color would drift are locked
 * to their pre-removal color). A rule with exactly 2 values becomes an
 * equivalent Condition rule on the single remaining value.
 */
export function removePropertyValue(rules: ColorRule[], propertyId: string, value: string): ColorRule[] {
	const result: ColorRule[] = [];
	for (const rule of rules) {
		if (rule.kind !== 'gradient' || rule.columnId.toLowerCase() !== propertyId.toLowerCase()) {
			result.push(rule);
			continue;
		}
		const values = rule.gradientValues ?? [];
		const idx = values.findIndex(v => sameGradientValue(v.value, value));
		if (idx === -1) {
			result.push(rule);
			continue;
		}
		if (values.length <= 1) continue;
		const { bg, text } = gradientStopColors(rule, values);
		if (values.length === 2) {
			const keep = idx === 0 ? 1 : 0;
			result.push({
				id: rule.id,
				name: rule.name,
				kind: 'condition',
				columnId: rule.columnId,
				operator: 'is',
				value: values[keep].value,
				backgroundColor: bg[keep],
				textColor: text[keep],
				priority: rule.priority,
			});
			continue;
		}
		const newValues = values.filter((_, i) => i !== idx);
		const newRule: ColorRule = { ...rule, gradientValues: newValues };
		const newEntries: GradientValueConfig[] = newValues.map((cfg, j) => {
			const k = j < idx ? j : j + 1;
			const postBg = gradientColorAt(newRule, newValues, j, 'color', 'auto');
			const postText = gradientColorAt(newRule, newValues, j, 'textColor', 'autoText');
			if (postBg === bg[k] && postText === text[k]) return cfg;
			return { ...cfg, auto: false, color: bg[k], autoText: false, textColor: text[k] };
		});
		result.push({ ...newRule, gradientValues: newEntries });
	}
	return result;
}

/**
 * Color for a group panel (a whole column/swimlane) from the color rules that
 * match its value. Returns null when no rule matches, so the panel stays
 * untinted. Uses the same matching/interpolation as card coloring.
 */
export function computeGroupColor(fieldId: string, value: string, colorRules: ColorRule[]): ColorOutput | null {
  const rulesToUse = colorRules.length > 0 ? colorRules : [];
  const sortedRules = [...rulesToUse].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  for (const rule of sortedRules) {
    if (rule.kind === 'gradient') {
      if (rule.columnId.toLowerCase() !== fieldId.toLowerCase()) continue;
      const values = rule.gradientValues ?? [];
      if (values.length === 0) continue;
      const idx = values.findIndex(v => sameGradientValue(v.value, value));
      if (idx === -1) continue;
      const bgColor = gradientColorAt(rule, values, idx, 'color', 'auto');
      const textColor = gradientColorAt(rule, values, idx, 'textColor', 'autoText');
      return { bgColor, textColor, borderColor: bgColor };
    }
    if (rule.columnId.toLowerCase() !== fieldId.toLowerCase()) continue;
    if (evaluateCondition(value, rule.operator, rule.value)) {
      return { bgColor: rule.backgroundColor, textColor: rule.textColor, borderColor: rule.backgroundColor };
    }
  }
  return null;
}

/** Convert a #RRGGBB hex color to an rgba() string with the given alpha. */
export function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  if (isNaN(n)) return hex;
  const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class ColorCodingEngineImpl {
  computeColor(task: TaskFileSchema, colorRules: ColorRule[]): ColorOutput {
    return computeColor(task, colorRules);
  }

  applyColorRules(task: TaskFileSchema, colorRules: ColorRule[]): ColorOutput {
    return applyColorRules(task, colorRules);
  }
}

export const colorCodingEngine = new ColorCodingEngineImpl();