"use client";

import type { CSSProperties, ReactNode } from "react";
import { useT } from "@/components/i18n-provider";
import {
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Pointer (with 5px activation so clicks still work) + keyboard sensors for accessible dragging. */
export function useDndSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

type HandleProps = { attributes: Record<string, unknown>; listeners: Record<string, unknown> | undefined };

export function DragHandle({ attributes, listeners, className }: HandleProps & { className?: string }) {
  const { t } = useT();
  return (
    <button
      type="button"
      className={cn("inline-flex items-center justify-center cursor-grab coarse:min-h-11 coarse:min-w-11 touch-none rounded-md p-1 text-text-muted hover:bg-text-primary/10 hover:text-text-primary active:cursor-grabbing", className)}
      aria-label={t("dnd.drag")}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  );
}

/** Sortable wrapper. Render-prop receives handle props so the whole card stays clickable. */
export function SortableItem({
  id,
  children,
  className,
  data,
  disabled,
}: {
  id: UniqueIdentifier;
  children: (handle: HandleProps & { isDragging: boolean }) => ReactNode;
  className?: string;
  data?: Record<string, unknown>;
  disabled?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, data, disabled });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 20 : undefined };
  return (
    <div ref={setNodeRef} style={style} className={cn(className, isDragging && "opacity-60")}>
      {children({ attributes: attributes as unknown as Record<string, unknown>, listeners, isDragging })}
    </div>
  );
}

/**
 * Free draggable (no sorting). With `handle`, only a grip icon starts the drag so the
 * children can contain their own buttons without nesting interactive elements.
 */
export function Draggable({
  id,
  data,
  children,
  className,
  handle,
}: {
  id: UniqueIdentifier;
  data?: Record<string, unknown>;
  children: ReactNode;
  className?: string;
  handle?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id, data });
  if (handle) {
    return (
      <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform) }} className={cn("flex items-center gap-1", className, isDragging && "opacity-40")}>
        <DragHandle attributes={attributes as unknown as Record<string, unknown>} listeners={listeners} className="p-0.5" />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    );
  }
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn("touch-none cursor-grab active:cursor-grabbing", className, isDragging && "opacity-40")}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  );
}

export function Droppable({
  id,
  data,
  children,
  className,
  activeClassName = "ring-2 ring-brand/60 bg-brand/5",
}: {
  id: UniqueIdentifier;
  data?: Record<string, unknown>;
  children: ReactNode;
  className?: string;
  activeClassName?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data });
  return (
    <div ref={setNodeRef} className={cn(className, isOver && activeClassName)}>
      {children}
    </div>
  );
}

/** Multi-container helpers shared by every board that moves items between lists. */
export type Columns = Record<string, string[]>;

export function findContainer(cols: Columns, id: UniqueIdentifier | undefined | null): string | undefined {
  if (id == null) return undefined;
  const key = String(id);
  if (key in cols) return key;
  return Object.keys(cols).find((k) => cols[k].includes(key));
}

export function moveBetween(cols: Columns, activeId: string, overId: string): Columns {
  const from = findContainer(cols, activeId);
  const to = findContainer(cols, overId);
  if (!from || !to || from === to) return cols;
  const toItems = cols[to];
  const overIndex = toItems.indexOf(overId);
  const index = overIndex >= 0 ? overIndex : toItems.length;
  return {
    ...cols,
    [from]: cols[from].filter((x) => x !== activeId),
    [to]: [...toItems.slice(0, index), activeId, ...toItems.slice(index)],
  };
}

/**
 * Touch-friendly move controls for sortable lists: two 44px buttons that do what dragging does.
 * Shown below the `sm` breakpoint only, where dragging with a thumb is fiddly; desktop keeps the grip + keyboard sensor.
 */
export function MoveButtons({
  label,
  onBack,
  onForward,
  canBack,
  canForward,
  axis = "vertical",
  className,
}: {
  /** what is being moved, used in the aria labels ("Survival", "/plugins") */
  label: string;
  onBack: () => void;
  onForward: () => void;
  canBack: boolean;
  canForward: boolean;
  axis?: "vertical" | "horizontal";
  className?: string;
}) {
  const { t } = useT();
  const vertical = axis === "vertical";
  const Back = vertical ? ChevronUp : ChevronLeft;
  const Forward = vertical ? ChevronDown : ChevronRight;
  const btn = "flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border-subtle text-text-secondary hover:bg-text-primary/10 disabled:opacity-30";
  return (
    <span className={cn("inline-flex gap-1 sm:hidden", vertical && "flex-col", className)} data-testid="move-buttons">
      <button type="button" className={btn} disabled={!canBack} onClick={onBack} aria-label={t(vertical ? "dnd.up" : "dnd.left", { label })}>
        <Back className={cn("h-4 w-4", !vertical && "rtl:rotate-180")} />
      </button>
      <button type="button" className={btn} disabled={!canForward} onClick={onForward} aria-label={t(vertical ? "dnd.down" : "dnd.right", { label })}>
        <Forward className={cn("h-4 w-4", !vertical && "rtl:rotate-180")} />
      </button>
    </span>
  );
}
