import { describe, it, expect } from 'vitest';
import {
	adjustIndexForRemoval,
	applyTaskMoveToOrder,
	markTouchDropCompleted,
	resolveDropSlotFromPoint,
	resolveInsertionAnchor,
	sameDropGroup,
	sameDropSlot,
	shouldIgnoreClickAfterTouchDrop,
	slotFromCardRects,
} from './drop-target';

const laneA = { swimlaneId: 'priority:high', columnId: 'status:todo' };
const laneB = { swimlaneId: 'priority:low', columnId: 'status:todo' };
const sameColumnDifferentLane = { swimlaneId: 'priority:low', columnId: 'status:todo' };

/** Card rects for a vertical list of files, each 100px tall, 20px gaps. */
const rects = (files: string[]): { file: string; top: number; bottom: number }[] =>
	files.map((file, i) => ({ file, top: i * 120, bottom: i * 120 + 100 }));

describe('sameDropSlot', () => {
	it('treats equal targets as unchanged regardless of object identity', () => {
		const slot = { columnId: 'status:todo', swimlaneId: null, targetIndex: 1, beforeTaskFile: 'b.md', zone: 'cards' as const };
		expect(sameDropSlot(slot, { ...slot })).toBe(true);
		expect(sameDropSlot(null, null)).toBe(true);
		expect(sameDropSlot(slot, null)).toBe(false);
		expect(sameDropSlot(slot, { ...slot, targetIndex: 2 })).toBe(false);
		expect(sameDropSlot(slot, { ...slot, zone: 'header' })).toBe(false);
		expect(sameDropSlot(slot, { ...slot, beforeTaskFile: null })).toBe(false);
		expect(sameDropSlot(slot, { ...slot, swimlaneId: 'priority:high' })).toBe(false);
	});
});

describe('sameDropGroup', () => {
	it('matches only when both swimlane and column match', () => {
		expect(sameDropGroup(laneA, { ...laneA })).toBe(true);
		expect(sameDropGroup(laneA, laneB)).toBe(false);
		expect(sameDropGroup(null, laneA)).toBe(false);
		expect(sameDropGroup({ swimlaneId: null, columnId: 'status:todo' }, { swimlaneId: null, columnId: 'status:todo' })).toBe(true);
	});
});

describe('adjustIndexForRemoval (same-list removal offset)', () => {
	it('shifts only when the drop is below the old slot inside the same group', () => {
		expect(adjustIndexForRemoval(0, 3, true)).toBe(2);
		expect(adjustIndexForRemoval(1, 2, true)).toBe(1);
		expect(adjustIndexForRemoval(2, 1, true)).toBe(1);
		expect(adjustIndexForRemoval(2, 2, true)).toBe(2);
	});

	it('never shifts when the source is a different (swimlaneId, columnId) group', () => {
		expect(adjustIndexForRemoval(0, 3, false)).toBe(3);
		expect(adjustIndexForRemoval(1, 2, false)).toBe(2);
	});

	it('never shifts when the source slot is unknown', () => {
		expect(adjustIndexForRemoval(-1, 3, true)).toBe(3);
	});
});

describe('slotFromCardRects', () => {
	it('resolves the top half of a card to a slot before it', () => {
		expect(slotFromCardRects(10, rects(['a', 'b']))).toEqual({ targetIndex: 0, beforeTaskFile: 'a' });
		expect(slotFromCardRects(130, rects(['a', 'b']))).toEqual({ targetIndex: 1, beforeTaskFile: 'b' });
	});

	it('resolves the bottom half of a card to a slot after it', () => {
		expect(slotFromCardRects(90, rects(['a', 'b']))).toEqual({ targetIndex: 1, beforeTaskFile: 'b' });
	});

	it('resolves the gap below the last card to an append at the group end', () => {
		expect(slotFromCardRects(300, rects(['a', 'b']))).toEqual({ targetIndex: 2, beforeTaskFile: null });
	});

	it('resolves the gap between two cards to a slot before the next card', () => {
		expect(slotFromCardRects(110, rects(['a', 'b']))).toEqual({ targetIndex: 1, beforeTaskFile: 'b' });
	});

	it('appends when the column has no cards (empty group)', () => {
		expect(slotFromCardRects(50, [])).toEqual({ targetIndex: 0, beforeTaskFile: null });
	});
});

describe('resolveInsertionAnchor (cross-swimlane ordering)', () => {
	it('appends to the destination group when a cross-swimlane drop has no inter-card slot', () => {
		const anchor = resolveInsertionAnchor({
			taskFile: 'a3.md',
			fromGroup: laneA,
			toGroup: laneB,
			beforeTaskFile: null,
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(anchor).toBeNull();
	});

	it('never reuses the source swimlane slot for a cross-swimlane drop', () => {
		// The dragged task sat at index 2 of its source group; the destination
		// group must not mirror that slot on an append.
		const anchor = resolveInsertionAnchor({
			taskFile: 'a3.md',
			fromGroup: laneA,
			toGroup: sameColumnDifferentLane,
			beforeTaskFile: null,
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(anchor).toBeNull();
	});

	it('preserves an explicit gap between two cards of another swimlane', () => {
		const anchor = resolveInsertionAnchor({
			taskFile: 'a3.md',
			fromGroup: laneA,
			toGroup: laneB,
			beforeTaskFile: 'b2.md',
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(anchor).toBe('b2.md');
	});

	it('applies the same-list removal offset only within one group', () => {
		// Same group: dragging a3.md before a5.md (index 4) lands before a5.md
		// once a3.md is removed — the offset shifts the pre-removal slot by one.
		const sameGroup = resolveInsertionAnchor({
			taskFile: 'a3.md',
			fromGroup: laneA,
			toGroup: { ...laneA },
			beforeTaskFile: 'a5.md',
			destinationFiles: ['a1.md', 'a2.md', 'a3.md', 'a4.md', 'a5.md'],
		});
		expect(sameGroup).toBe('a5.md');

		// Same group, dropping below the dragged card's old slot: a2.md onto
		// a4.md's slot must anchor before a4.md after the removal.
		const below = resolveInsertionAnchor({
			taskFile: 'a2.md',
			fromGroup: laneA,
			toGroup: { ...laneA },
			beforeTaskFile: 'a4.md',
			destinationFiles: ['a1.md', 'a2.md', 'a3.md', 'a4.md', 'a5.md'],
		});
		expect(below).toBe('a4.md');
	});

	it('dropping a card onto its own slot keeps it in place', () => {
		const anchor = resolveInsertionAnchor({
			taskFile: 'a2.md',
			fromGroup: laneA,
			toGroup: { ...laneA },
			beforeTaskFile: 'a2.md',
			destinationFiles: ['a1.md', 'a2.md', 'a3.md'],
		});
		expect(anchor).toBe('a3.md');
	});

	it('falls back to an append when the anchor file is unknown to the destination group', () => {
		const anchor = resolveInsertionAnchor({
			taskFile: 'a3.md',
			fromGroup: laneA,
			toGroup: laneB,
			beforeTaskFile: 'ghost.md',
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(anchor).toBeNull();
	});

	it('treats a null source group as cross-group (no removal offset)', () => {
		const anchor = resolveInsertionAnchor({
			taskFile: 'b9.md',
			fromGroup: null,
			toGroup: laneB,
			beforeTaskFile: 'b2.md',
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(anchor).toBe('b2.md');
	});
});

describe('applyTaskMoveToOrder (persisted per-group order)', () => {
	it('lands a cross-swimlane append strictly after the destination group\u2019s last item', () => {
		// Shared column list holds the source lane's tasks first; the moved
		// task must still end up after the destination group's own last item.
		const order = applyTaskMoveToOrder({
			order: { 'status:todo': ['a1.md', 'a2.md', 'a3.md'] },
			taskFile: 'a3.md',
			toColumnId: 'status:todo',
			anchor: null,
			destinationFiles: ['b1.md', 'b2.md'],
		});
		const list = order['status:todo'];
		expect(list.indexOf('a3.md')).toBeGreaterThan(list.indexOf('b2.md'));
		expect(list[list.length - 1]).toBe('a3.md');
	});

	it('removes the task from every group list before inserting', () => {
		const order = applyTaskMoveToOrder({
			order: {
				'status:todo': ['a1.md', 'a2.md'],
				'status:done': ['a2.md', 'a3.md'],
			},
			taskFile: 'a2.md',
			toColumnId: 'status:done',
			anchor: 'a3.md',
			destinationFiles: ['a2.md', 'a3.md'],
		});
		expect(order['status:todo']).toEqual(['a1.md']);
		expect(order['status:done']).toEqual(['a2.md', 'a3.md']);
	});

	it('inserts before the anchor within the destination group', () => {
		const order = applyTaskMoveToOrder({
			order: {},
			taskFile: 'a3.md',
			toColumnId: 'status:todo',
			anchor: 'b2.md',
			destinationFiles: ['b1.md', 'b2.md'],
		});
		expect(order['status:todo']).toEqual(['b1.md', 'a3.md', 'b2.md']);
	});

	it('seeds the destination group\u2019s own files so an append is well-defined', () => {
		const order = applyTaskMoveToOrder({
			order: { 'status:todo': ['a1.md'] },
			taskFile: 'a1.md',
			toColumnId: 'status:todo',
			anchor: null,
			destinationFiles: ['a1.md', 'a2.md'],
		});
		expect(order['status:todo']).toEqual(['a2.md', 'a1.md']);
	});
});

describe('resolveDropSlotFromPoint (Show more button hit-testing)', () => {
	const makeCards = (files: string[]) => {
		const cardEls = files.map((file, i) => ({
			getAttribute: (name: string) =>
				name === 'data-task-file' ? file : null,
			getBoundingClientRect: () => ({
				top: i * 120,
				bottom: i * 120 + 100,
			}),
		}));
		return cardEls as unknown as Element[];
	};

	const makeHit = (options: {
		swimlaneAttrOnButton?: string;
		swimlaneAttrOnColumn?: string | null;
		files?: string[];
	}) => {
		const cardEls = makeCards(options.files ?? ['a.md', 'b.md']);
		const columnEl = {
			getAttribute: (name: string) =>
				name === 'data-column-id'
					? 'status:todo'
					: name === 'data-swimlane-id'
						? options.swimlaneAttrOnColumn ?? null
						: null,
			querySelectorAll: () => cardEls,
			closest: () => null,
		} as unknown as Element;
		const buttonEl = {
			getAttribute: (name: string) =>
				name === 'data-column-id'
					? 'status:todo'
					: name === 'data-swimlane-id'
						? options.swimlaneAttrOnButton ?? ''
						: null,
			closest: (selector: string) => {
				if (selector === '[data-column-id]') return buttonEl;
				if (selector === '.board-column') return columnEl;
				return null;
			},
		} as unknown as Element;
		const nestedIcon = {
			closest: (selector: string) => {
				if (selector === '[data-column-id]') return buttonEl;
				if (selector === '.board-column') return columnEl;
				return null;
			},
		} as unknown as Element;
		return { nestedIcon, columnEl, buttonEl };
	};

	it('resolves a nested child of "Show more" inside a swimlane to an append at the group end', () => {
		const { nestedIcon } = makeHit({
			swimlaneAttrOnButton: 'priority:high',
			swimlaneAttrOnColumn: 'priority:high',
		});
		const doc = { elementFromPoint: () => nestedIcon };
		expect(resolveDropSlotFromPoint(doc, 10, 260)).toEqual({
			columnId: 'status:todo',
			swimlaneId: 'priority:high',
			zone: 'cards',
			targetIndex: 2,
			beforeTaskFile: null,
		});
	});

	it('resolves "Show more" outside swimlanes with a null swimlane', () => {
		const { nestedIcon } = makeHit({
			swimlaneAttrOnButton: '',
			swimlaneAttrOnColumn: null,
		});
		const doc = { elementFromPoint: () => nestedIcon };
		expect(resolveDropSlotFromPoint(doc, 10, 260)).toEqual({
			columnId: 'status:todo',
			swimlaneId: null,
			zone: 'cards',
			targetIndex: 2,
			beforeTaskFile: null,
		});
	});

	it('falls back to the column attributes when the button carries no swimlane attribute', () => {
		const { nestedIcon } = makeHit({
			swimlaneAttrOnButton: '',
			swimlaneAttrOnColumn: 'priority:low',
		});
		const doc = { elementFromPoint: () => nestedIcon };
		const slot = resolveDropSlotFromPoint(doc, 10, 260);
		expect(slot?.swimlaneId).toBe('priority:low');
	});
});

describe('touch drop click suppression', () => {
	it('ignores a click shortly after a touch drop and allows later clicks', () => {
		markTouchDropCompleted(1000);
		expect(shouldIgnoreClickAfterTouchDrop(1050)).toBe(true);
		expect(shouldIgnoreClickAfterTouchDrop(1000)).toBe(true);
		expect(shouldIgnoreClickAfterTouchDrop(1700)).toBe(false);
		expect(shouldIgnoreClickAfterTouchDrop(999)).toBe(false);
	});
});
