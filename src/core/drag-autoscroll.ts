export interface AutoScrollInput {
	pointerY: number;
	containerTop: number;
	containerBottom: number;
	viewportHeight: number;
	bottomInset?: number;
	canScrollUp: boolean;
	canScrollDown: boolean;
	threshold?: number;
	maxSpeed?: number;
}

export interface VisibleBounds {
	top: number;
	bottom: number;
}

export function computeVisibleBounds(
	containerTop: number,
	containerBottom: number,
	viewportHeight: number,
	bottomInset = 0
): VisibleBounds {
	const top = Math.max(0, containerTop);
	const safeViewportBottom = Math.max(top, viewportHeight - Math.max(0, bottomInset));
	return { top, bottom: Math.max(top, Math.min(containerBottom, safeViewportBottom)) };
}

export function computeAutoScrollDelta(input: AutoScrollInput): number {
	const threshold = input.threshold ?? 80;
	const maxSpeed = input.maxSpeed ?? 15;
	if (threshold <= 0 || maxSpeed <= 0) return 0;
	const { top, bottom } = computeVisibleBounds(
		input.containerTop,
		input.containerBottom,
		input.viewportHeight,
		input.bottomInset ?? 0
	);
	const fromTop = input.pointerY - top;
	const fromBottom = bottom - input.pointerY;
	const topActive = input.canScrollUp && fromTop < threshold;
	const bottomActive = input.canScrollDown && fromBottom < threshold;
	if (!topActive && !bottomActive) return 0;
	const direction = topActive && (!bottomActive || fromTop <= fromBottom) ? -1 : 1;
	const distance = direction < 0 ? fromTop : fromBottom;
	const progress = Math.min(1, Math.max(0, 1 - Math.max(0, distance) / threshold));
	const eased = progress * progress * (3 - 2 * progress);
	return direction * maxSpeed * eased;
}

export function resolveViewportHeight(win: {
	innerHeight: number;
	visualViewport?: Pick<VisualViewport, 'height'> | null;
}): number {
	const inner = win.innerHeight > 0 ? win.innerHeight : 0;
	const visual = win.visualViewport?.height ?? 0;
	const heights = [inner, visual].filter(h => h > 0);
	return heights.length > 0 ? Math.min(...heights) : 0;
}

export function parseCssPx(value: string): number {
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function resolveBottomInset(doc: Document, win: Window): number {
	const style = win.getComputedStyle(doc.body);
	const navbar = parseCssPx(style.getPropertyValue('--mobile-navbar-height'));
	const safeArea = parseCssPx(style.getPropertyValue('--safe-area-inset-bottom'));
	return navbar + safeArea;
}

function isScrollCandidate(el: Element): el is HTMLElement {
	return 'scrollHeight' in el && 'clientHeight' in el && 'scrollTop' in el;
}

export function findVerticalScrollContainer(
	start: Element | null,
	win: Pick<Window, 'getComputedStyle'>
): HTMLElement | null {
	let node: Element | null = start;
	while (node) {
		if (isScrollCandidate(node)) {
			const overflowY = win.getComputedStyle(node).overflowY;
			const scrolls =
				overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
			if (scrolls && node.scrollHeight > node.clientHeight + 1) {
				return node;
			}
		}
		node = node.parentElement;
	}
	return null;
}
