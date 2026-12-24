import * as React from 'react';
import { TaskFileSchema } from '../types/task-schema';
import { ColorOutput, hexToRgba } from '../core/color-coding';
import { BoardColumn } from './BoardColumn';
import { DragAndDropHandlers } from '../hooks/useDragAndDrop';
import { BoardColumnData } from '../hooks/useBoardData';

export interface BoardSwimlaneProps {
	id: string;
	name: string;
	columns: BoardColumnData[];
	colorFor: (task: TaskFileSchema) => ColorOutput;
	dnd: DragAndDropHandlers;
	onCardClick?: (task: TaskFileSchema) => void;
	onBodyPreview?: (task: TaskFileSchema) => void;
	onFieldClick?: (task: TaskFileSchema, field: string) => void;
	onToggleColumnHidden?: (columnId: string) => void;
	cardFields?: string[];
	hidden?: boolean;
	onToggleHidden?: (laneId: string) => void;
	pageSize?: number;
	/** Tint the lane header + its columns with the matching color rule. */
	colorGroupPanels?: boolean;
	/** The lane's color from the color rules (or null). */
	color?: ColorOutput | null;
}

export const BoardSwimlane = ({
	id,
	name,
	columns,
	colorFor,
	dnd,
	onCardClick,
	onBodyPreview,
	onFieldClick,
	onToggleColumnHidden,
	cardFields,
	hidden = false,
	onToggleHidden,
	pageSize = 0,
	colorGroupPanels = false,
	color = null,
}: BoardSwimlaneProps) => {
	const headerStyle = colorGroupPanels && color ? { color: color.bgColor } : undefined;
	const panelStyle = colorGroupPanels && color
		? { background: hexToRgba(color.bgColor, 0.12) }
		: undefined;
	// Track drag-over state for the swimlane (highlight when any column is dragged over).
	// Use a boolean with a small timeout to handle column-to-column transitions
	// within the same swimlane without flickering.
	const [isDragOver, setIsDragOver] = React.useState(false);
	const dragLeaveTimer = React.useRef<number | null>(null);
	// Ref to the scrollable swimlane columns container for horizontal auto-scroll during drag.
	const swimlaneColumnsRef = React.useRef<HTMLDivElement>(null);
	// Auto-scroll animation frame ID.
	const scrollFrameRef = React.useRef<number | null>(null);
	// Store mouse position for the animation loop (avoids stale event objects).
	const mousePosRef = React.useRef<{ x: number } | null>(null);
	// Track if we're currently dragging to enable global mouse tracking.
	const isDraggingRef = React.useRef(false);

	// Horizontal auto-scroll animation loop: runs at ~60fps while dragging near edges.
	// Uses smoothstep easing for smooth start and end.
	const scrollLoop = React.useCallback(() => {
		const container = swimlaneColumnsRef.current;
		const pos = mousePosRef.current;
		if (!container || !pos) {
			scrollFrameRef.current = null;
			return;
		}
		const rect = container.getBoundingClientRect();
		const scrollThreshold = 80; // Larger threshold for earlier scroll start
		const maxScrollSpeed = 15; // Max pixels per frame
		const distanceFromLeft = pos.x - rect.left;
		const distanceFromRight = rect.right - pos.x;

		let scrollAmount = 0;
		if (distanceFromLeft < scrollThreshold && container.scrollLeft > 0) {
			// Ease in/out: slow at edge, fast in middle, slow at end
			const progress = 1 - distanceFromLeft / scrollThreshold;
			// Smoothstep for ease-in-out: 3p^2 - 2p^3
			const eased = progress * progress * (3 - 2 * progress);
			scrollAmount = -maxScrollSpeed * eased;
		} else if (distanceFromRight < scrollThreshold && container.scrollLeft + container.clientWidth < container.scrollWidth) {
			const progress = 1 - distanceFromRight / scrollThreshold;
			const eased = progress * progress * (3 - 2 * progress);
			scrollAmount = maxScrollSpeed * eased;
		}

		if (scrollAmount !== 0) {
			container.scrollLeft += scrollAmount;
			scrollFrameRef.current = window.requestAnimationFrame(scrollLoop);
		} else {
			scrollFrameRef.current = null;
		}
	}, []);

	// Global drag over handler: tracks cursor position even outside the container
	// so auto-scroll continues when dragging near edges and moving out of bounds.
	// Uses document.dragover which fires during drag operations (unlike mousemove).
	const handleGlobalDragOver = React.useCallback((e: DragEvent) => {
		if (isDraggingRef.current) {
			mousePosRef.current = { x: e.clientX };
			if (!scrollFrameRef.current) {
				scrollFrameRef.current = window.requestAnimationFrame(scrollLoop);
			}
		}
	}, [scrollLoop]);

	// Global drag end handler: cleans up tracking when drag ends anywhere.
	const handleGlobalDragEnd = React.useCallback(() => {
		isDraggingRef.current = false;
		mousePosRef.current = null;
		if (scrollFrameRef.current) {
			cancelAnimationFrame(scrollFrameRef.current);
			scrollFrameRef.current = null;
		}
	}, []);

	// Set up global listeners when drag starts.
	const handleDragStart = React.useCallback(() => {
		isDraggingRef.current = true;
		activeDocument.addEventListener('dragover', handleGlobalDragOver);
		activeDocument.addEventListener('dragend', handleGlobalDragEnd);
	}, [handleGlobalDragOver, handleGlobalDragEnd]);

	// Wrap onCardDragStart to include the swimlane ID.
	const onCardDragStart = (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: React.DragEvent) => {
		dnd.onCardDragStart(task, columnId, swimlaneId ?? id)(e);
	};
	// Wrap onCardTouchStart to include the swimlane ID.
	const onCardTouchStart = (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: React.TouchEvent) => {
		dnd.onCardTouchStart(task, columnId, swimlaneId ?? id)(e);
	};

	const handleDragLeave = (e: React.DragEvent) => {
		// Only clear when leaving the swimlane entirely (not a child column).
		if (!e.currentTarget.contains(e.relatedTarget as Node)) {
			// Debounce to allow column-to-column transitions within the swimlane.
			dragLeaveTimer.current = window.setTimeout(() => {
				setIsDragOver(false);
				dragLeaveTimer.current = null;
			}, 50);
		}
		// Cancel auto-scroll
		mousePosRef.current = null;
		if (scrollFrameRef.current) {
			cancelAnimationFrame(scrollFrameRef.current);
			scrollFrameRef.current = null;
		}
	};

	// Capture-phase drag over: fires before child columns' handlers, so we can
	// track swimlane hover even when columns stop propagation.
	const handleDragOverCapture = (e: React.DragEvent) => {
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
		if (dragLeaveTimer.current) {
			window.clearTimeout(dragLeaveTimer.current);
			dragLeaveTimer.current = null;
		}
		setIsDragOver(true);
		// Trigger horizontal auto-scroll
		mousePosRef.current = { x: e.clientX };
		if (!scrollFrameRef.current) {
			scrollFrameRef.current = window.requestAnimationFrame(scrollLoop);
		}
	};

	// Called by child columns when a drop occurs in this swimlane.
	const handleColumnDrop = React.useCallback(() => {
		setIsDragOver(false);
		if (dragLeaveTimer.current) {
			window.clearTimeout(dragLeaveTimer.current);
			dragLeaveTimer.current = null;
		}
		// Cancel auto-scroll
		mousePosRef.current = null;
		if (scrollFrameRef.current) {
			window.cancelAnimationFrame(scrollFrameRef.current);
			scrollFrameRef.current = null;
		}
	}, []);

	// Also clear highlight on any drag end (drop or cancel) as a safety net.
	React.useEffect(() => {
		const onDragEnd = () => {
			setIsDragOver(false);
			if (dragLeaveTimer.current) {
				window.clearTimeout(dragLeaveTimer.current);
				dragLeaveTimer.current = null;
			}
			mousePosRef.current = null;
			if (scrollFrameRef.current) {
				window.cancelAnimationFrame(scrollFrameRef.current);
				scrollFrameRef.current = null;
			}
		};
		activeWindow.addEventListener('dragend', onDragEnd);
		return () => activeWindow.removeEventListener('dragend', onDragEnd);
	}, []);

	// Cleanup global listeners on unmount.
	React.useEffect(() => {
		return () => {
			if (dragLeaveTimer.current) window.clearTimeout(dragLeaveTimer.current);
			if (scrollFrameRef.current) window.cancelAnimationFrame(scrollFrameRef.current);
			activeDocument.removeEventListener('dragover', handleGlobalDragOver);
			activeDocument.removeEventListener('dragend', handleGlobalDragEnd);
		};
	}, [handleGlobalDragOver, handleGlobalDragEnd]);

	return (
		<div
			className={`board-swimlane${hidden ? ' is-hidden' : ''}${isDragOver ? ' is-drag-over' : ''}`}
			style={panelStyle}
		>
			<header
				className="board-swimlane-header"
				style={headerStyle}
				onClick={() => onToggleHidden?.(id)}
			>
				<span className="board-swimlane-name">{name}</span>
			</header>
			{!hidden && (
				<div
					className="board-swimlane-columns"
					ref={swimlaneColumnsRef}
					onDragOverCapture={handleDragOverCapture}
					onDragLeave={handleDragLeave}
					onDragStart={handleDragStart}
				>
					{columns.map(column => (
						<BoardColumn
							key={column.id}
							id={column.id}
							title={column.title}
							tasks={column.tasks}
							colorFor={colorFor}
							onCardDragStart={onCardDragStart}
							onCardDragEnd={dnd.onCardDragEnd}
							onColumnDrop={dnd.onColumnDrop}
							onCardClick={onCardClick}
							onBodyPreview={onBodyPreview}
							onFieldClick={onFieldClick}
							hidden={column.hidden}
							onToggleHidden={onToggleColumnHidden}
							cardFields={cardFields}
							pageSize={pageSize}
							colorGroupPanels={colorGroupPanels}
							color={column.color}
							swimlaneId={id}
							onSwimlaneDrop={handleColumnDrop}
							dragIndicator={dnd.dragIndicator}
							updateDropTarget={dnd.updateDropTarget}
							clearDropIndicator={dnd.clearDropIndicator}
							onCardTouchStart={onCardTouchStart}
						/>
					))}
				</div>
			)}
		</div>
	);
};
