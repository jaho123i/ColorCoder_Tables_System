import * as React from 'react';
import { TaskFileSchema } from '../types/task-schema';
import { ColorOutput } from '../core/color-coding';
import { BoardColumn } from './BoardColumn';
import { BoardSwimlane } from './BoardSwimlane';
import { BoardColumnData, BoardSwimlaneData } from '../hooks/useBoardData';
import { DragAndDropHandlers } from '../hooks/useDragAndDrop';

export interface BoardViewBodyProps {
	columns: BoardColumnData[];
	swimlanes: BoardSwimlaneData[];
	colorFor: (task: TaskFileSchema) => ColorOutput;
	dnd: DragAndDropHandlers;
	onCardClick?: (task: TaskFileSchema) => void;
	onBodyPreview?: (task: TaskFileSchema) => void;
	onFieldClick?: (task: TaskFileSchema, field: string) => void;
	onToggleColumnHidden?: (columnId: string) => void;
	cardFields?: string[];
	pageSize?: number;
	colorGroupPanels?: boolean;
}

export default ({ columns, swimlanes, colorFor, dnd, onCardClick, onBodyPreview, onFieldClick, onToggleColumnHidden, cardFields, pageSize = 0, colorGroupPanels = false }: BoardViewBodyProps) => {
	const hasSwimlanes = swimlanes.length > 0;
	// Ref to the main scrollable container for auto-scroll during drag.
	const mainScrollRef = React.useRef<HTMLDivElement>(null);
	const scrollFrameRef = React.useRef<number | null>(null);
	// Store mouse position for the animation loop (avoids stale event objects).
	const mousePosRef = React.useRef<{ y: number } | null>(null);
	// Track if we're currently dragging to enable global mouse tracking.
	const isDraggingRef = React.useRef(false);

	// Auto-scroll animation loop: runs at ~60fps while dragging near edges.
	// Uses easing for smoother scrolling with ease-in at start and ease-out at end.
	const scrollLoop = React.useCallback(() => {
		const container = mainScrollRef.current;
		const pos = mousePosRef.current;
		if (!container || !pos) {
			scrollFrameRef.current = null;
			return;
		}
		const rect = container.getBoundingClientRect();
		const scrollThreshold = 80; // Larger threshold for earlier scroll start
		const maxScrollSpeed = 15; // Max pixels per frame
		const distanceFromTop = pos.y - rect.top;
		const distanceFromBottom = rect.bottom - pos.y;

		let scrollAmount = 0;
		if (distanceFromTop < scrollThreshold && container.scrollTop > 0) {
			// Ease in/out: slow at edge, fast in middle, slow at end
			const progress = 1 - distanceFromTop / scrollThreshold;
			// Smoothstep for ease-in-out: 3p^2 - 2p^3
			const eased = progress * progress * (3 - 2 * progress);
			scrollAmount = -maxScrollSpeed * eased;
		} else if (distanceFromBottom < scrollThreshold && container.scrollTop + container.clientHeight < container.scrollHeight) {
			const progress = 1 - distanceFromBottom / scrollThreshold;
			const eased = progress * progress * (3 - 2 * progress);
			scrollAmount = maxScrollSpeed * eased;
		}

		if (scrollAmount !== 0) {
			container.scrollTop += scrollAmount;
			scrollFrameRef.current = requestAnimationFrame(scrollLoop);
		} else {
			scrollFrameRef.current = null;
		}
	}, []);

	// Global drag over handler: tracks cursor position even outside the container
	// so auto-scroll continues when dragging near edges and moving out of bounds.
	// Uses document.dragover which fires during drag operations (unlike mousemove).
	const handleGlobalDragOver = React.useCallback((e: DragEvent) => {
		if (isDraggingRef.current) {
			mousePosRef.current = { y: e.clientY };
			if (!scrollFrameRef.current) {
				scrollFrameRef.current = requestAnimationFrame(scrollLoop);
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
		document.addEventListener('dragover', handleGlobalDragOver);
		document.addEventListener('dragend', handleGlobalDragEnd);
	}, [handleGlobalDragOver, handleGlobalDragEnd]);

	const handleDragOver = React.useCallback((e: React.DragEvent) => {
		// Don't preventDefault on the main container - allows native scroll during drag
		e.dataTransfer.dropEffect = 'move';
		mousePosRef.current = { y: e.clientY };
		if (!scrollFrameRef.current) {
			scrollFrameRef.current = requestAnimationFrame(scrollLoop);
		}
	}, [scrollLoop]);

	const handleDragLeave = React.useCallback((e: React.DragEvent) => {
		if (!e.currentTarget.contains(e.relatedTarget as Node)) {
			mousePosRef.current = null;
			if (scrollFrameRef.current) {
				cancelAnimationFrame(scrollFrameRef.current);
				scrollFrameRef.current = null;
			}
		}
	}, []);

	const handleDropCapture = React.useCallback(() => {
		mousePosRef.current = null;
		if (scrollFrameRef.current) {
			cancelAnimationFrame(scrollFrameRef.current);
			scrollFrameRef.current = null;
		}
	}, []);

	React.useEffect(() => {
		return () => {
			if (scrollFrameRef.current) cancelAnimationFrame(scrollFrameRef.current);
			document.removeEventListener('dragover', handleGlobalDragOver);
			document.removeEventListener('dragend', handleGlobalDragEnd);
		};
	}, [handleGlobalDragOver, handleGlobalDragEnd]);

	if (!hasSwimlanes && columns.length === 0) {
		return <div className="board-empty">No tasks to display</div>;
	}

	if (hasSwimlanes) {
		return (
			<div
				className="board-swimlanes"
				ref={mainScrollRef}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDropCapture={handleDropCapture}
				onDragStart={handleDragStart}
			>
				{swimlanes.map(lane => (
					<BoardSwimlane
						key={lane.id}
						id={lane.id}
						name={lane.name}
						columns={lane.columns}
						colorFor={colorFor}
						dnd={dnd}
						onCardClick={onCardClick}
						onBodyPreview={onBodyPreview}
						onFieldClick={onFieldClick}
						onToggleColumnHidden={onToggleColumnHidden}
						cardFields={cardFields}
						hidden={lane.hidden}
						onToggleHidden={onToggleColumnHidden}
						pageSize={pageSize}
						colorGroupPanels={colorGroupPanels}
						color={lane.color}
					/>
				))}
			</div>
		);
	}

	return (
		<div
			className="board-columns"
			ref={mainScrollRef}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDropCapture={handleDropCapture}
			onDragStart={handleDragStart}
		>
			{columns.map(column => (
				<BoardColumn
					key={column.id}
					id={column.id}
					title={column.title}
					tasks={column.tasks}
					colorFor={colorFor}
					onCardDragStart={dnd.onCardDragStart}
					onCardDragEnd={dnd.onCardDragEnd}
					onColumnDrop={dnd.onColumnDrop}
					onColumnDragOver={dnd.onColumnDragOver}
					onCardClick={onCardClick}
					onBodyPreview={onBodyPreview}
					onFieldClick={onFieldClick}
					hidden={column.hidden}
					onToggleHidden={onToggleColumnHidden}
					cardFields={cardFields}
					pageSize={pageSize}
					colorGroupPanels={colorGroupPanels}
					color={column.color}
					swimlaneId={undefined}
				/>
			))}
		</div>
	);
};
