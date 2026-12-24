import { describe, it, expect } from 'vitest';
import {
	computeAutoScrollDelta,
	computeVisibleBounds,
	findVerticalScrollContainer,
	parseCssPx,
	resolveViewportHeight,
} from './drag-autoscroll';

describe('computeVisibleBounds', () => {
	it('clamps the container bottom to the visible viewport', () => {
		expect(computeVisibleBounds(0, 1200, 600)).toEqual({ top: 0, bottom: 600 });
	});

	it('offsets the bottom by the mobile inset', () => {
		expect(computeVisibleBounds(0, 1200, 600, 80)).toEqual({ top: 0, bottom: 520 });
	});

	it('never produces an inverted range when the container is offscreen', () => {
		expect(computeVisibleBounds(700, 900, 600)).toEqual({ top: 700, bottom: 700 });
	});
});

describe('computeAutoScrollDelta', () => {
	const base = {
		containerTop: 0,
		containerBottom: 1200,
		viewportHeight: 600,
		canScrollUp: false,
		canScrollDown: true,
	};

	it('scrolls down when the container bottom extends below the visible viewport', () => {
		const delta = computeAutoScrollDelta({ ...base, pointerY: 550 });
		expect(delta).toBeGreaterThan(0);
	});

	it('still scrolls down when the pointer moves past the visible bottom edge', () => {
		const delta = computeAutoScrollDelta({ ...base, pointerY: 650 });
		expect(delta).toBe(15);
	});

	it('starts the downward hotzone above the mobile bottom inset', () => {
		const baseline = computeAutoScrollDelta({ ...base, pointerY: 500 });
		expect(baseline).toBe(0);
		const aboveNavbar = computeAutoScrollDelta({ ...base, pointerY: 500, bottomInset: 80 });
		expect(aboveNavbar).toBeGreaterThan(0);
		const pastEdge = computeAutoScrollDelta({ ...base, pointerY: 540, bottomInset: 80 });
		expect(pastEdge).toBe(15);
	});

	it('scrolls up near the top and clamps speed when past the top edge', () => {
		const nearTop = computeAutoScrollDelta({
			...base,
			pointerY: 40,
			canScrollUp: true,
			canScrollDown: false,
		});
		expect(nearTop).toBeLessThan(0);
		expect(nearTop).toBeGreaterThanOrEqual(-15);
		const pastTop = computeAutoScrollDelta({
			...base,
			pointerY: -30,
			canScrollUp: true,
			canScrollDown: false,
		});
		expect(pastTop).toBe(-15);
	});

	it('respects scroll directions and stays idle away from edges', () => {
		expect(computeAutoScrollDelta({ ...base, pointerY: 300 })).toBe(0);
		expect(
			computeAutoScrollDelta({ ...base, pointerY: 650, canScrollDown: false })
		).toBe(0);
		expect(
			computeAutoScrollDelta({ ...base, pointerY: 10, canScrollUp: false, canScrollDown: false })
		).toBe(0);
	});
});

describe('findVerticalScrollContainer', () => {
	interface FakeNode {
		scrollHeight: number;
		clientHeight: number;
		scrollTop: number;
		overflowY: string;
		parentElement: FakeNode | null;
	}

	const makeNode = (
		overflowY: string,
		scrollHeight: number,
		clientHeight: number,
		parentElement: FakeNode | null = null
	): FakeNode => ({ overflowY, scrollHeight, clientHeight, scrollTop: 0, parentElement });

	const win = {
		getComputedStyle: (el: unknown) => ({ overflowY: (el as FakeNode).overflowY }),
	} as unknown as Pick<Window, 'getComputedStyle'>;

	it('walks up to the nearest vertically scrollable ancestor', () => {
		const outer = makeNode('auto', 1000, 300);
		const middle = makeNode('visible', 1000, 300, outer);
		const inner = makeNode('scroll', 400, 200, middle);
		const start = makeNode('visible', 40, 40, inner);
		expect(findVerticalScrollContainer(start as unknown as Element, win)).toBe(
			inner as unknown as HTMLElement
		);
	});

	it('skips containers that do not overflow vertically', () => {
		const outer = makeNode('auto', 1000, 300);
		const inner = makeNode('scroll', 200, 200, outer);
		const start = makeNode('visible', 40, 40, inner);
		expect(findVerticalScrollContainer(start as unknown as Element, win)).toBe(
			outer as unknown as HTMLElement
		);
	});

	it('returns null when nothing scrolls vertically', () => {
		expect(findVerticalScrollContainer(null, win)).toBeNull();
		const root = makeNode('visible', 500, 500);
		expect(findVerticalScrollContainer(root as unknown as Element, win)).toBeNull();
	});
});

describe('parseCssPx', () => {
	it('parses positive pixel values and ignores invalid ones', () => {
		expect(parseCssPx('48px')).toBe(48);
		expect(parseCssPx('env(safe-area-inset-bottom)')).toBe(0);
		expect(parseCssPx('-4px')).toBe(0);
	});
});

describe('resolveViewportHeight', () => {
	it('uses the smaller of innerHeight and visualViewport height', () => {
		expect(resolveViewportHeight({ innerHeight: 800, visualViewport: { height: 640 } })).toBe(640);
		expect(resolveViewportHeight({ innerHeight: 600, visualViewport: { height: 700 } })).toBe(600);
		expect(resolveViewportHeight({ innerHeight: 500, visualViewport: null })).toBe(500);
	});
});
