import * as React from 'react';
import { setIcon } from 'obsidian';
import { TaskFileSchema } from '../types/task-schema';
import { ColorOutput, hexToRgba } from '../core/color-coding';
import { DropSlot, resolveDropSlotFromPoint, shouldIgnoreClickAfterTouchDrop } from '../core/drop-target';
import { BoardCard } from './BoardCard';

export interface BoardColumnProps {
	id: string;
	title: string;
	tasks: TaskFileSchema[];
	colorFor: (task: TaskFileSchema) => ColorOutput;
	onCardDragStart: (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: React.DragEvent) => void;
	onCardDragEnd: () => void;
	onColumnDrop: (columnId: string, swimlaneId?: string) => (e: React.DragEvent) => void;
	onCardClick?: (task: TaskFileSchema) => void;
	onBodyPreview?: (task: TaskFileSchema) => void;
	onFieldClick?: (task: TaskFileSchema, field: string) => void;
	hidden?: boolean;
	onToggleHidden?: (columnId: string) => void;
	cardFields?: string[];
	/** Max cards shown before a "Show more" control appears (0 = no limit). */
	pageSize?: number;
	/** Tint the panel with its matching color rule (less intense). */
	colorGroupPanels?: boolean;
	/** The group's color from the color rules (or null). */
	color?: ColorOutput | null;
	/** Optional swimlane ID for cross-swimlane drops. */
	swimlaneId?: string;
	/** Called when a drop occurs in this column, to clear parent swimlane highlight. */
	onSwimlaneDrop?: () => void;
	dragIndicator?: DropSlot | null;
	updateDropTarget?: (slot: DropSlot | null) => void;
	clearDropIndicator?: () => void;
	onCardTouchStart?: (task: TaskFileSchema, columnId: string, swimlaneId?: string) => (e: React.TouchEvent) => void;
}

/** Button that renders an Obsidian icon via setIcon. */
const IconButton = ({
	icon,
	title,
	className,
	onClick,
}: {
	icon: string;
	title: string;
	className?: string;
	onClick: () => void;
}) => {
	const ref = React.useRef<HTMLButtonElement>(null);
	React.useEffect(() => {
		if (ref.current) setIcon(ref.current, icon);
	}, [icon]);
	return <button ref={ref} className={className} title={title} onClick={onClick} />;
};

export const BoardColumn = ({
	id,
	title,
	tasks,
	colorFor,
	onCardDragStart,
	onCardDragEnd,
	onColumnDrop,
	onCardClick,
	onBodyPreview,
	onFieldClick,
	hidden = false,
	onToggleHidden,
	cardFields = [],
	pageSize = 0,
	colorGroupPanels = false,
	color = null,
	swimlaneId,
	onSwimlaneDrop,
	dragIndicator = null,
	updateDropTarget,
	clearDropIndicator,
	onCardTouchStart,
}: BoardColumnProps) => {
	// Pagination: show the first `pageSize` cards, with a control to reveal all.
	const [showAll, setShowAll] = React.useState(false);

	const limit = pageSize > 0 ? pageSize : Infinity;
	const visibleTasks = showAll || !isFinite(limit) ? tasks : tasks.slice(0, limit);
	const hiddenCount = tasks.length - visibleTasks.length;
	// Pagination applies when the column has more cards than the page size.
	// The toggle stays visible while expanded so the group can be collapsed
	// again ("Show less") — it must not vanish once showAll is true.
	const paginated = pageSize > 0 && tasks.length > pageSize;

	const indicatorMatches =
		dragIndicator !== null &&
		dragIndicator.columnId === id &&
		dragIndicator.swimlaneId === (swimlaneId ?? null);
	const isDragOver = indicatorMatches;
	const isHeaderDragOver = indicatorMatches && dragIndicator.zone === 'header';
	const hoverIndex = indicatorMatches && dragIndicator.zone === 'cards' ? dragIndicator.targetIndex : null;

	// Group-panel tint: a faint background wash + the title in the rule color.
	const panelStyle = colorGroupPanels && color
		? { background: hexToRgba(color.bgColor, 0.12) }
		: undefined;
	const titleStyle = colorGroupPanels && color
		? { color: color.bgColor }
		: undefined;

	const handleColumnDragOver = (e: React.DragEvent) => {
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
		const slot = resolveDropSlotFromPoint(activeDocument, e.clientX, e.clientY) ?? {
			columnId: id,
			swimlaneId: swimlaneId ?? null,
			targetIndex: visibleTasks.length,
			beforeTaskFile: null,
			zone: 'cards' as const,
		};
		updateDropTarget?.(slot);
	};

	const handleColumnDragLeave = (e: React.DragEvent) => {
		// Only clear when leaving the column entirely (not a child card).
		if (!e.currentTarget.contains(e.relatedTarget as Node)) {
			clearDropIndicator?.();
		}
	};

	const handleColumnDropCapture = () => {
		clearDropIndicator?.();
		onSwimlaneDrop?.();
	};

	return (
		<div
			className={`board-column${hidden ? ' is-hidden' : ''}${isDragOver ? ' is-drag-over' : ''}${isDragOver && !isHeaderDragOver ? ' is-drag-over-half' : ''}`}
			data-column-id={id}
			data-swimlane-id={swimlaneId}
			style={panelStyle}
			onDragOver={handleColumnDragOver}
			onDragLeave={handleColumnDragLeave}
			onDropCapture={handleColumnDropCapture}
			onDrop={e => onColumnDrop(id, swimlaneId)(e)}
		>
			{/* Header dropzone: dropping on the header lands at the bottom of the group. */}
			<div className="board-column-header-dropzone">
				<header className="board-column-header" style={titleStyle}>
					<span className="board-column-title">{title}</span>
					<span className="board-column-header-actions">
						{!hidden && <span className="board-column-count">{tasks.length}</span>}
						<IconButton
							icon={hidden ? 'eye-off' : 'eye'}
							title={hidden ? 'Show group' : 'Hide group'}
							className="board-column-eye"
							onClick={() => onToggleHidden?.(id)}
						/>
					</span>
				</header>
				{/* Drop indicator at bottom of header for "append to group" - show when header is dragged over */}
				{isHeaderDragOver && <div className="board-drop-indicator board-drop-indicator-end" />}
			</div>
{!hidden && (
				<div
					className="board-column-body"
				>
					{visibleTasks.length === 0 ? (
						// Empty column: single dropzone covering the whole body.
						<div className="board-card-dropzone board-dropzone-empty">
							{hoverIndex === 0 && <div className="board-drop-indicator" />}
						</div>
					) : (
						<>
{visibleTasks.map((task, index) => (
								<div
									key={task._file}
									className="board-card-dropzone"
									data-task-file={task._file}
									onTouchStart={onCardTouchStart?.(task, id, swimlaneId)}
								>
									{hoverIndex === index && <div className="board-drop-indicator" />}
									<BoardCard
										task={task}
										color={colorFor(task)}
										onDragStart={onCardDragStart(task, id, swimlaneId)}
										onDragEnd={onCardDragEnd}
										onClick={onCardClick}
										onBodyPreview={onBodyPreview}
										onFieldClick={onFieldClick}
										fields={cardFields}
										/>
								</div>
							))}
{/* End dropzone: shows indicator after the last card. */}
							<div className="board-card-dropzone board-dropzone-end">
								{hoverIndex === visibleTasks.length && <div className="board-drop-indicator board-drop-indicator-end" />}
							</div>
						</>
					)}
					{paginated && (
						<button
							className="board-column-show-more"
							data-column-id={id}
							data-swimlane-id={swimlaneId ?? ''}
							onClick={() => {
								if (shouldIgnoreClickAfterTouchDrop(Date.now())) return;
								setShowAll(v => !v);
							}}
						>
							{showAll ? 'Show less' : `Show more (${hiddenCount})`}
						</button>
					)}
				</div>
			)}
		</div>
	);
};
