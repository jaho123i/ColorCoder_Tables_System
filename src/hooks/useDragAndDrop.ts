import { useCallback, useEffect, useRef, useState, type DragEvent, type TouchEvent as ReactTouchEvent } from 'react';
import { TaskFileSchema } from '../types/task-schema';
import {
	DropSlot,
	markTouchDropCompleted,
	resolveDropSlotFromPoint,
	sameDropSlot,
} from '../core/drop-target';
import {
	computeAutoScrollDelta,
	findVerticalScrollContainer,
	resolveBottomInset,
	resolveViewportHeight,
} from '../core/drag-autoscroll';
import {
	TOUCH_LONG_PRESS_MS,
	TOUCH_SCROLL_CANCEL_PX,
	cleanupTouchDragVisuals,
	moveTouchDragGhost,
	mountTouchDragGhost,
	resolveTouchEndSlot,
	resolveTouchMoveSlot,
} from '../core/touch-drag';

export interface DragState {
	taskFile: string | null;
	columnId: string | null;
	swimlaneId: string | null;
}

export interface DragAndDropHandlers {
	dragState: DragState;
	dragIndicator: DropSlot | null;
	updateDropTarget: (slot: DropSlot | null) => void;
	clearDropIndicator: () => void;
	onCardDragStart: (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: DragEvent) => void;
	onCardDragEnd: () => void;
	onColumnDrop: (fallbackColumnId: string, fallbackSwimlaneId?: string) => (e: DragEvent) => void;
	onMoveTask: (taskFile: string, toColumnId: string, beforeTaskFile?: string | null, swimlaneId?: string) => void | Promise<void>;
	onCardTouchStart: (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: ReactTouchEvent) => void;
}

interface TouchDragContext {
	taskFile: string;
	columnId: string;
	swimlaneId: string | null;
	startX: number;
	startY: number;
	lastX: number;
	lastY: number;
	offsetX: number;
	offsetY: number;
	active: boolean;
	ghost: HTMLElement | null;
	sourceCardEl: HTMLElement | null;
	boardRootEl: HTMLElement | null;
	longPressTimer: number | null;
	rafId: number | null;
	zoneEl: HTMLElement | null;
}

const EMPTY_DRAG_STATE: DragState = { taskFile: null, columnId: null, swimlaneId: null };

export const useDragAndDrop = (
	onMoveTask?: (taskFile: string, toColumnId: string, beforeTaskFile?: string | null, swimlaneId?: string) => void | Promise<void>
): DragAndDropHandlers => {
	const [dragState, setDragState] = useState<DragState>(EMPTY_DRAG_STATE);
	const [dragIndicator, setDragIndicator] = useState<DropSlot | null>(null);
	const dragTaskRef = useRef<{ taskFile: string; columnId: string; swimlaneId: string | null } | null>(null);
	const dropTargetRef = useRef<DropSlot | null>(null);
	const touchCtxRef = useRef<TouchDragContext | null>(null);
	const touchCleanupRef = useRef<(() => void) | null>(null);

	const updateDropTarget = useCallback((slot: DropSlot | null) => {
		if (sameDropSlot(dropTargetRef.current, slot)) return;
		dropTargetRef.current = slot;
		setDragIndicator(slot);
	}, []);

	const clearDropIndicator = useCallback(() => {
		setDragIndicator(null);
	}, []);

	const onCardDragStart = useCallback(
		(task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: DragEvent) => {
			e.dataTransfer.setData('text/plain', task._file);
			e.dataTransfer.effectAllowed = 'move';
			dragTaskRef.current = { taskFile: task._file, columnId, swimlaneId: swimlaneId ?? null };
			dropTargetRef.current = null;
			setDragState({ taskFile: task._file, columnId, swimlaneId: swimlaneId ?? null });
		},
		[]
	);

	const onCardDragEnd = useCallback(() => {
		setDragState(EMPTY_DRAG_STATE);
		setDragIndicator(null);
	}, []);

	const finishDrag = useCallback((resolved: DropSlot | null) => {
		const drag = dragTaskRef.current;
		dropTargetRef.current = null;
		dragTaskRef.current = null;
		setDragIndicator(null);
		setDragState(EMPTY_DRAG_STATE);
		if (drag && resolved) {
			void onMoveTask?.(drag.taskFile, resolved.columnId, resolved.beforeTaskFile, resolved.swimlaneId ?? undefined);
		}
	}, [onMoveTask]);

	const onColumnDrop = useCallback(
		(fallbackColumnId: string, fallbackSwimlaneId?: string) => (e: DragEvent) => {
			e.preventDefault();
			const fromPoint =
				e.clientX !== 0 || e.clientY !== 0
					? resolveDropSlotFromPoint(activeDocument, e.clientX, e.clientY)
					: null;
			const fallback: DropSlot = {
				columnId: fallbackColumnId,
				swimlaneId: fallbackSwimlaneId ?? null,
				targetIndex: 0,
				beforeTaskFile: null,
				zone: 'cards',
			};
			const resolved = fromPoint ?? dropTargetRef.current ?? fallback;
			finishDrag(resolved);
		},
		[finishDrag]
	);

	const onCardTouchStart = useCallback(
		(task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: ReactTouchEvent) => {
			const start = e.touches[0];
			if (!start || e.touches.length !== 1) return;
			const zoneEl = e.currentTarget.instanceOf(HTMLElement) ? e.currentTarget : null;
			const rootCandidate = zoneEl?.closest('.board-view');
			const boardRootEl = rootCandidate?.instanceOf(HTMLElement) ? rootCandidate : null;
			const ctx: TouchDragContext = {
				taskFile: task._file,
				columnId,
				swimlaneId: swimlaneId ?? null,
				startX: start.clientX,
				startY: start.clientY,
				lastX: start.clientX,
				lastY: start.clientY,
				offsetX: 0,
				offsetY: 0,
				active: false,
				ghost: null,
				sourceCardEl: null,
				boardRootEl,
				longPressTimer: null,
				rafId: null,
				zoneEl,
			};

			const stopAutoScroll = () => {
				if (ctx.rafId !== null) {
					window.cancelAnimationFrame(ctx.rafId);
					ctx.rafId = null;
				}
			};

			const cleanup = () => {
				if (ctx.longPressTimer !== null) window.clearTimeout(ctx.longPressTimer);
				ctx.longPressTimer = null;
				stopAutoScroll();
				activeWindow.removeEventListener('touchmove', onTouchMove);
				activeWindow.removeEventListener('touchend', onTouchEnd);
				activeWindow.removeEventListener('touchcancel', onTouchCancel);
				activeWindow.removeEventListener('contextmenu', suppressContextMenu);
				cleanupTouchDragVisuals(ctx.ghost, ctx.sourceCardEl, ctx.boardRootEl);
				ctx.ghost = null;
				ctx.sourceCardEl = null;
				touchCtxRef.current = null;
				touchCleanupRef.current = null;
			};

			const suppressContextMenu = (ev: MouseEvent) => {
				if (ctx.active) ev.preventDefault();
			};

			const startAutoScroll = () => {
				const tick = () => {
					if (!ctx.active || touchCtxRef.current !== ctx) {
						ctx.rafId = null;
						return;
					}
					const under = activeDocument.elementFromPoint(ctx.lastX, ctx.lastY) ?? ctx.zoneEl;
					const container = findVerticalScrollContainer(under, activeWindow);
					if (container) {
						const rect = container.getBoundingClientRect();
						const delta = computeAutoScrollDelta({
							pointerY: ctx.lastY,
							containerTop: rect.top,
							containerBottom: rect.bottom,
							viewportHeight: resolveViewportHeight(activeWindow),
							bottomInset: resolveBottomInset(activeDocument, activeWindow),
							canScrollUp: container.scrollTop > 0.5,
							canScrollDown: container.scrollTop + container.clientHeight < container.scrollHeight - 0.5,
						});
						if (delta !== 0) {
							container.scrollTop += delta;
						}
					}
					updateDropTarget(resolveTouchMoveSlot(activeDocument, { clientX: ctx.lastX, clientY: ctx.lastY }));
					ctx.rafId = window.requestAnimationFrame(tick);
				};
				ctx.rafId = window.requestAnimationFrame(tick);
			};

			const onTouchMove = (ev: TouchEvent) => {
				const touch = ev.touches[0];
				if (!touch) return;
				ctx.lastX = touch.clientX;
				ctx.lastY = touch.clientY;
				const dx = touch.clientX - ctx.startX;
				const dy = touch.clientY - ctx.startY;
				if (!ctx.active) {
					if (Math.abs(dx) > TOUCH_SCROLL_CANCEL_PX || Math.abs(dy) > TOUCH_SCROLL_CANCEL_PX) cleanup();
					return;
				}
				ev.preventDefault();
				const point = { clientX: touch.clientX, clientY: touch.clientY };
				updateDropTarget(resolveTouchMoveSlot(activeDocument, point));
				moveTouchDragGhost(ctx.ghost, point, ctx.offsetX, ctx.offsetY);
			};

			const onTouchEnd = (ev: TouchEvent) => {
				if (!ctx.active) {
					cleanup();
					return;
				}
				ev.preventDefault();
				const touch = ev.changedTouches[0];
				const fromPoint = resolveTouchEndSlot(
					activeDocument,
					touch ? { clientX: touch.clientX, clientY: touch.clientY } : undefined,
					dropTargetRef.current
				);
				markTouchDropCompleted(Date.now());
				cleanup();
				finishDrag(fromPoint);
			};

			const onTouchCancel = () => {
				const wasActive = ctx.active;
				cleanup();
				if (wasActive) finishDrag(null);
			};

			const activate = () => {
				if (touchCtxRef.current !== ctx) return;
				ctx.longPressTimer = null;
				const cardEl = ctx.zoneEl?.querySelector('.board-card');
				if (cardEl?.instanceOf(HTMLElement)) {
					const cloned = cardEl.cloneNode(true);
					if (cloned.instanceOf(HTMLElement)) {
						const mounted = mountTouchDragGhost(
							activeDocument,
							cardEl,
							cloned,
							{ clientX: ctx.lastX, clientY: ctx.lastY },
							ctx.boardRootEl
						);
						ctx.ghost = mounted.ghost;
						ctx.offsetX = mounted.offsetX;
						ctx.offsetY = mounted.offsetY;
						ctx.sourceCardEl = cardEl;
					}
				}
				ctx.active = true;
				dragTaskRef.current = { taskFile: ctx.taskFile, columnId: ctx.columnId, swimlaneId: ctx.swimlaneId };
				dropTargetRef.current = null;
				setDragState({ taskFile: ctx.taskFile, columnId: ctx.columnId, swimlaneId: ctx.swimlaneId });
				startAutoScroll();
			};

			touchCtxRef.current = ctx;
			ctx.longPressTimer = window.setTimeout(activate, TOUCH_LONG_PRESS_MS);
			activeWindow.addEventListener('touchmove', onTouchMove, { passive: false });
			activeWindow.addEventListener('touchend', onTouchEnd, { passive: false });
			activeWindow.addEventListener('touchcancel', onTouchCancel);
			activeWindow.addEventListener('contextmenu', suppressContextMenu);
			touchCleanupRef.current = cleanup;
		},
		[finishDrag, updateDropTarget]
	);

	useEffect(() => {
		return () => touchCleanupRef.current?.();
	}, []);

	return {
		dragState,
		dragIndicator,
		updateDropTarget,
		clearDropIndicator,
		onCardDragStart,
		onCardDragEnd,
		onColumnDrop,
		onMoveTask: onMoveTask ?? (() => {}),
		onCardTouchStart,
	};
};
