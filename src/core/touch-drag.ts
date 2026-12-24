import { DropDocument, DropSlot, resolveDropSlotFromPoint } from './drop-target';

export interface TouchPoint {
	clientX: number;
	clientY: number;
}

export interface MountedTouchGhost {
	ghost: HTMLElement;
	offsetX: number;
	offsetY: number;
}

export const TOUCH_LONG_PRESS_MS = 170;
export const TOUCH_SCROLL_CANCEL_PX = 9;
const GHOST_VERTICAL_GAP = 16;
const GHOST_CLASSES_TO_STRIP = ['is-dragging', 'is-selected', 'is-hidden', 'cc-drag-ghost'];

export function ghostCssProps(input: {
	left: number;
	top: number;
	width: number;
	height: number;
}): Record<string, string> {
	return {
		left: `${Math.round(input.left)}px`,
		top: `${Math.round(input.top)}px`,
		width: `${Math.round(input.width)}px`,
		height: `${Math.round(input.height)}px`,
		transform: 'none',
		opacity: '0.95',
		'z-index': '10000',
		margin: '0px',
		'pointer-events': 'none',
	};
}

export function stripGhostClasses(ghost: HTMLElement): void {
	for (const className of GHOST_CLASSES_TO_STRIP) {
		ghost.removeClass(className);
	}
}

export function mountTouchDragGhost(
	doc: Document,
	sourceCard: HTMLElement,
	ghost: HTMLElement,
	point: TouchPoint,
	boardRoot: HTMLElement | null
): MountedTouchGhost {
	const rect = sourceCard.getBoundingClientRect();
	stripGhostClasses(ghost);
	ghost.addClass('cc-drag-ghost');
	const offsetX = rect.width / 2;
	const offsetY = rect.height + GHOST_VERTICAL_GAP;
	ghost.setCssProps(
		ghostCssProps({
			left: point.clientX - offsetX,
			top: point.clientY - offsetY,
			width: rect.width,
			height: rect.height,
		})
	);
	doc.body.appendChild(ghost);
	sourceCard.addClass('is-dragging');
	boardRoot?.addClass('cc-touch-dragging');
	return { ghost, offsetX, offsetY };
}

export function moveTouchDragGhost(
	ghost: HTMLElement | null,
	point: TouchPoint,
	offsetX: number,
	offsetY: number
): void {
	if (!ghost) return;
	ghost.setCssProps({
		left: `${Math.round(point.clientX - offsetX)}px`,
		top: `${Math.round(point.clientY - offsetY)}px`,
	});
}

export function resolveTouchMoveSlot(doc: DropDocument, point: TouchPoint): DropSlot | null {
	return resolveDropSlotFromPoint(doc, point.clientX, point.clientY);
}

export function resolveTouchEndSlot(
	doc: DropDocument,
	point: TouchPoint | undefined,
	fallback: DropSlot | null
): DropSlot | null {
	if (!point) return fallback;
	return resolveDropSlotFromPoint(doc, point.clientX, point.clientY) ?? fallback;
}

export function cleanupTouchDragVisuals(
	ghost: HTMLElement | null,
	sourceCard: HTMLElement | null,
	boardRoot: HTMLElement | null
): void {
	ghost?.remove();
	sourceCard?.removeClass('is-dragging');
	boardRoot?.removeClass('cc-touch-dragging');
}
