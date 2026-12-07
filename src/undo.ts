import type { CategoryDef, DayPlan, HabitStore, WeekRecord } from './types';

/** One gesture's worth of "before". See the undo section of App.tsx. */
export interface UndoTx {
  label: string;
  days: Record<string, DayPlan | null>;
  weeks?: Record<string, WeekRecord>;
  habits?: HabitStore;
  categories?: CategoryDef[];
}

/** Whether a transaction holds anything. Counting days alone lost every other kind. */
export function hasUndo(tx: UndoTx): boolean {
  return (
    Object.keys(tx.days).length > 0 ||
    Object.keys(tx.weeks ?? {}).length > 0 ||
    tx.habits != null ||
    tx.categories != null
  );
}

/**
 * Put a week's goals back, and only those.
 *
 * The ticks, the sealed character and the draws are not part of any goal edit. Restoring
 * them too would take back a tick made after the edit being undone.
 */
export function restoreWeek(current: WeekRecord, before: WeekRecord): WeekRecord {
  return { ...current, goals: before.goals, dismissed: before.dismissed };
}

/** Put the routines back, keeping every completion logged since. */
export function restoreHabits(current: HabitStore, before: HabitStore): HabitStore {
  return { ...current, templates: before.templates };
}
