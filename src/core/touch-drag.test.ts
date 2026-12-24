import { describe, it, expect } from 'vitest';
import {
	TOUCH_LONG_PRESS_MS,
	TOUCH_SCROLL_CANCEL_PX,
	cleanupTouchDragVisuals,
	mountTouchDragGhost,
	moveTouchDragGhost,
	resolveTouchEndSlot,
	resolveTouchMoveSlot,
} from './touch-drag';
import { DropSlot } from './drop-target';

class FakeElement {
	readonly classes = new Set<string>();
	cssProps: Record<string, string> = {};
	removed = false;

	constructor(
		readonly width: number,
		readonly height: number
	) {}

	addClass(...names: string[]): void {
		for (const name of names) this.classes.add(name);
	}

	removeClass(...names: string[]): void {
		for (const name of names) this.classes.delete(name);
	}

	setCssProps(props: Record<string, string>): void {
		this.cssProps = { ...this.cssProps, ...props };
	}

	remove(): void {
		this.removed = true;
	}

	getBoundingClientRect(): {
		width: number;
		height: number;
		top: number;
		left: number;
		right: number;
		bottom: number;
	} {
		return {
			width: this.width,
			height: this.height,
			top: 0,
			left: 0,
			right: this.width,
			bottom: this.height,
		};
	}
}

interface FakeBody {
	appended: FakeElement[];
	appendChild(el: unknown): void;
}

const makeDoc = (): { doc: Document; body: FakeBody } => {
	const body: FakeBody = {
		appended: [],
		appendChild(el: unknown) {
			this.appended.push(el as FakeElement);
		},
	};
	return { doc: { body } as unknown as Document, body };
};

const makeColumnHit = (columnId: string, files: string[]): Element => {
	const cards = files.map((file, index) => ({
		getAttribute: (name: string) => (name === 'data-task-file' ? file : null),
		getBoundingClientRect: () => ({
			top: index * 100,
			bottom: index * 100 + 80,
		}),
	}));
	const columnEl = {
		getAttribute: (name: string) => (name === 'data-column-id' ? columnId : null),
		querySelectorAll: () => cards,
		closest: () => null,
	};
	const hit = {
		closest: (selector: string) =>
			selector === '.board-column' || selector === '[data-column-id]' ? columnEl : null,
	};
	return hit as unknown as Element;
};

describe('touch drag ghost', () => {
	it('mounts the ghost directly on body with valid kebab-case props and px units', () => {
		const source = new FakeElement(160, 60);
		source.addClass('board-card');
		const ghost = new FakeElement(160, 60);
		ghost.addClass('board-card', 'is-dragging', 'is-selected', 'is-hidden');
		const boardRoot = new FakeElement(320, 480);
		const { doc, body } = makeDoc();

		const mounted = mountTouchDragGhost(
			doc,
			source as unknown as HTMLElement,
			ghost as unknown as HTMLElement,
			{ clientX: 200, clientY: 320 },
			boardRoot as unknown as HTMLElement
		);

		expect(body.appended).toEqual([ghost]);
		expect(ghost.classes.has('cc-drag-ghost')).toBe(true);
		expect(ghost.classes.has('is-dragging')).toBe(false);
		expect(ghost.classes.has('is-selected')).toBe(false);
		expect(ghost.classes.has('is-hidden')).toBe(false);
		expect(source.classes.has('is-dragging')).toBe(true);
		expect(boardRoot.classes.has('cc-touch-dragging')).toBe(true);
		expect(mounted.offsetX).toBe(80);
		expect(mounted.offsetY).toBe(76);
		expect(ghost.cssProps.left).toBe('120px');
		expect(ghost.cssProps.top).toBe('244px');
		expect(ghost.cssProps.width).toBe('160px');
		expect(ghost.cssProps.height).toBe('60px');
		for (const key of Object.keys(ghost.cssProps)) {
			expect(key).toMatch(/^[a-z][a-z0-9-]*$/);
		}
		for (const key of ['left', 'top', 'width', 'height', 'margin']) {
			expect(ghost.cssProps[key]).toMatch(/^-?\d+px$/);
		}
		expect(ghost.cssProps.opacity).toBe('0.95');
		expect(ghost.cssProps['z-index']).toBe('10000');
		expect(ghost.cssProps.transform).toBe('none');
		expect(ghost.cssProps['pointer-events']).toBe('none');
	});

	it('moves the ghost directly on the DOM node with px coordinates', () => {
		const ghost = new FakeElement(160, 60);
		moveTouchDragGhost(
			ghost as unknown as HTMLElement,
			{ clientX: 310, clientY: 430 },
			80,
			76
		);
		expect(ghost.cssProps).toEqual({ left: '230px', top: '354px' });
	});

	it('removes the ghost and clears dimming and board classes on end or cancel cleanup', () => {
		const source = new FakeElement(100, 40);
		source.addClass('is-dragging');
		const ghost = new FakeElement(100, 40);
		ghost.addClass('cc-drag-ghost');
		const boardRoot = new FakeElement(300, 400);
		boardRoot.addClass('cc-touch-dragging');

		cleanupTouchDragVisuals(
			ghost as unknown as HTMLElement,
			source as unknown as HTMLElement,
			boardRoot as unknown as HTMLElement
		);

		expect(ghost.removed).toBe(true);
		expect(source.classes.has('is-dragging')).toBe(false);
		expect(boardRoot.classes.has('cc-touch-dragging')).toBe(false);
	});

	it('uses a snappy long-press delay and a scroll-cancel threshold between 8 and 10 px', () => {
		expect(TOUCH_LONG_PRESS_MS).toBeGreaterThanOrEqual(150);
		expect(TOUCH_LONG_PRESS_MS).toBeLessThanOrEqual(180);
		expect(TOUCH_SCROLL_CANCEL_PX).toBeGreaterThanOrEqual(8);
		expect(TOUCH_SCROLL_CANCEL_PX).toBeLessThanOrEqual(10);
	});
});

describe('synchronous touch target resolution', () => {
	const todoHit = makeColumnHit('status:todo', ['a.md', 'b.md']);
	const doneHit = makeColumnHit('status:done', ['c.md']);
	const doc = {
		elementFromPoint: (x: number) => (x < 100 ? todoHit : doneHit),
	};
	const fallback: DropSlot = {
		columnId: 'status:todo',
		swimlaneId: null,
		targetIndex: 0,
		beforeTaskFile: null,
		zone: 'cards',
	};

	it('updates the move target synchronously from the touch point without rAF', () => {
		const first = resolveTouchMoveSlot(doc, { clientX: 20, clientY: 10 });
		const second = resolveTouchMoveSlot(doc, { clientX: 200, clientY: 100 });
		expect(first?.columnId).toBe('status:todo');
		expect(first?.targetIndex).toBe(0);
		expect(first?.beforeTaskFile).toBe('a.md');
		expect(second?.columnId).toBe('status:done');
		expect(second?.targetIndex).toBe(1);
		expect(second?.beforeTaskFile).toBeNull();
	});

	it('resolves a fast touchend from changedTouches and falls back only when the point resolves nothing', () => {
		const resolved = resolveTouchEndSlot(doc, { clientX: 200, clientY: 100 }, fallback);
		expect(resolved?.columnId).toBe('status:done');
		expect(resolveTouchEndSlot({ elementFromPoint: () => null }, { clientX: 5, clientY: 5 }, fallback)).toBe(
			fallback
		);
		expect(resolveTouchEndSlot(doc, undefined, fallback)).toBe(fallback);
	});
});
