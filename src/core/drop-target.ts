export interface DropGroup {
	swimlaneId: string | null;
	columnId: string;
}

export interface DropSlot {
	columnId: string;
	swimlaneId: string | null;
	targetIndex: number;
	beforeTaskFile: string | null;
	zone: 'header' | 'cards';
}

export interface CardRect {
	file: string;
	top: number;
	bottom: number;
}

export interface DropDocument {
	elementFromPoint(x: number, y: number): Element | null;
}

export function sameDropSlot(a: DropSlot | null, b: DropSlot | null): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	return (
		a.columnId === b.columnId &&
		a.swimlaneId === b.swimlaneId &&
		a.targetIndex === b.targetIndex &&
		a.beforeTaskFile === b.beforeTaskFile &&
		a.zone === b.zone
	);
}

export function sameDropGroup(a: DropGroup | null, b: DropGroup): boolean {
	if (!a) return false;
	return a.swimlaneId === b.swimlaneId && a.columnId === b.columnId;
}

export function adjustIndexForRemoval(fromIndex: number, targetIndex: number, sameGroup: boolean): number {
	if (!sameGroup || fromIndex < 0) return targetIndex;
	return fromIndex < targetIndex ? targetIndex - 1 : targetIndex;
}

export function slotFromCardRects(
	y: number,
	cards: CardRect[]
): { targetIndex: number; beforeTaskFile: string | null } {
	for (let i = 0; i < cards.length; i++) {
		const card = cards[i];
		if (y < card.top) return { targetIndex: i, beforeTaskFile: card.file };
		if (y <= card.bottom) {
			if (y < (card.top + card.bottom) / 2) return { targetIndex: i, beforeTaskFile: card.file };
			const next = cards[i + 1];
			return next
				? { targetIndex: i + 1, beforeTaskFile: next.file }
				: { targetIndex: i + 1, beforeTaskFile: null };
		}
	}
	return { targetIndex: cards.length, beforeTaskFile: null };
}

export function resolveDropSlotFromPoint(doc: DropDocument, x: number, y: number): DropSlot | null {
	const el = doc.elementFromPoint(x, y);
	if (!el) return null;
	const columnEl = el.closest('.board-column') ?? el.closest('[data-column-id]');
	if (!columnEl) return null;
	const owner = el.closest('[data-column-id]') ?? columnEl;
	const columnId = owner.getAttribute('data-column-id') ?? columnEl.getAttribute('data-column-id');
	if (!columnId) return null;
	const swimlaneId =
		owner.getAttribute('data-swimlane-id') || columnEl.getAttribute('data-swimlane-id') || null;
	const zone: 'header' | 'cards' = el.closest('.board-column-header-dropzone') ? 'header' : 'cards';
	const cards: CardRect[] = Array.from(columnEl.querySelectorAll('.board-card-dropzone[data-task-file]'))
		.map(cardEl => {
			const rect = cardEl.getBoundingClientRect();
			return { file: cardEl.getAttribute('data-task-file') ?? '', top: rect.top, bottom: rect.bottom };
		})
		.filter(card => card.file !== '');
	if (zone === 'header') {
		return { columnId, swimlaneId, zone, targetIndex: cards.length, beforeTaskFile: null };
	}
	const slot = slotFromCardRects(y, cards);
	return { columnId, swimlaneId, zone, ...slot };
}

export interface TaskMoveInput {
	taskFile: string;
	fromGroup: DropGroup | null;
	toGroup: DropGroup;
	beforeTaskFile: string | null;
	destinationFiles: string[];
}

export function resolveInsertionAnchor(input: TaskMoveInput): string | null {
	const sameGroup = sameDropGroup(input.fromGroup, input.toGroup);
	const files = input.destinationFiles.filter(f => f !== input.taskFile);
	if (!input.beforeTaskFile) return null;
	const preIndex = input.destinationFiles.indexOf(input.beforeTaskFile);
	if (preIndex < 0) return null;
	const fromIndex = sameGroup ? input.destinationFiles.indexOf(input.taskFile) : -1;
	const adjusted = adjustIndexForRemoval(fromIndex, preIndex, sameGroup);
	const clamped = Math.max(0, Math.min(adjusted, files.length - 1));
	return files[clamped] ?? null;
}

export function applyTaskMoveToOrder(input: {
	order: Record<string, string[]>;
	taskFile: string;
	toColumnId: string;
	anchor: string | null;
	destinationFiles: string[];
}): Record<string, string[]> {
	const order: Record<string, string[]> = { ...input.order };
	for (const key of Object.keys(order)) {
		const list = order[key];
		order[key] = Array.isArray(list) ? list.filter(f => f !== input.taskFile) : [];
	}
	const existing = order[input.toColumnId];
	const current = Array.isArray(existing) ? existing : [];
	const full = [
		...current,
		...input.destinationFiles.filter(f => !current.includes(f) && f !== input.taskFile),
	];
	const idx = input.anchor ? full.indexOf(input.anchor) : -1;
	order[input.toColumnId] =
		idx >= 0
			? [...full.slice(0, idx), input.taskFile, ...full.slice(idx)]
			: [...full, input.taskFile];
	return order;
}

const TOUCH_DROP_CLICK_GUARD_MS = 600;
let lastTouchDropAt: number | null = null;

export function markTouchDropCompleted(timestamp: number): void {
	lastTouchDropAt = timestamp;
}

export function shouldIgnoreClickAfterTouchDrop(timestamp: number): boolean {
	if (lastTouchDropAt === null) return false;
	const elapsed = timestamp - lastTouchDropAt;
	return elapsed >= 0 && elapsed <= TOUCH_DROP_CLICK_GUARD_MS;
}
