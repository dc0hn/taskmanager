import type { Block, Task } from './types';
import type { CategoryRules } from './scheduler';
import { buildSchedule } from './scheduler';
import { orderForScheduler } from './backlog';
import { DAY_END, isImmovable } from './reflow';

// ============================================================================
// Building and rebuilding a day
//
// These rules used to live inside two click handlers, where nothing could test them, and
// between them they could lose work in four different ways. They hold three promises:
//
//   PINNED AND COMPLETED BLOCKS NEVER MOVE. One is a commitment, the other is a record.
//
//   NOTHING DISAPPEARS. Every task and block that goes in comes out, on the day or back
//   in the queue. What does not fit stays queued, with a reason.
//
//   NOTHING IS FORGOTTEN ON THE WAY. A block turned back into a task keeps its deadline,
//   priority, note and reminder.
// ============================================================================

export interface DayBuild {
  blocks: Block[];
  /** What did not fit. This is the day's queue afterwards, so it is saved with the day. */
  tasks: Task[];
  /** Why each one did not fit, keyed by task id. */
  reasons: Record<string, string>;
}

interface BuildOptions {
  blocks: Block[];
  tasks: Task[];
  /** The day being planned. Deadlines are read against it. */
  date: string;
  /** Minute to start placing flexible work from. */
  from: number;
  workingEnd: number;
  rules: CategoryRules;
}

/** A scheduled block, back to being a thing with a length and no time. */
export function blockToTask(block: Block): Task {
  return {
    id: block.id,
    title: block.title,
    duration: block.end - block.start,
    category: block.category,
    priority: block.priority ?? 'normal',
    goalId: block.goalId,
    templateId: block.templateId,
    notes: block.notes,
    keepWhole: block.keepWhole,
    due: block.due,
    addedOn: block.addedOn,
    remind: block.remind,
    moves: block.moves,
  };
}

const clash = (aStart: number, aEnd: number, b: Block) => aStart < b.end && aEnd > b.start;

function place(kept: Block[], tasks: Task[], o: BuildOptions): DayBuild {
  const result = buildSchedule(
    orderForScheduler(tasks, o.date),
    o.from,
    o.workingEnd,
    kept,
    { ...o.rules, isPressing: (t) => t.due != null && t.due <= o.date }
  );

  // A long task is split before placing. If NO piece of it fitted, hand back the task as
  // it was typed rather than a queue full of "(1/3)", "(2/3)", "(3/3)".
  const reasons = { ...result.reasons };
  const left = new Map(result.overflow.map((t) => [t.id, t]));
  for (const t of tasks) {
    const isPiece = (id: string) =>
      id.startsWith(`${t.id}-c`) && /^\d+$/.test(id.slice(t.id.length + 2));
    const pieces = [...left.keys()].filter(isPiece);
    if (pieces.length === 0 || result.blocks.some((b) => isPiece(b.id))) continue;
    reasons[t.id] = reasons[pieces[0]];
    for (const id of pieces) {
      left.delete(id);
      delete reasons[id];
    }
    left.set(t.id, t);
  }

  return { blocks: result.blocks, tasks: [...left.values()], reasons };
}

/** Place the queue around what is already on the day. */
export function buildDay(o: BuildOptions): DayBuild {
  // Auto blocks are the scheduler's own; it writes fresh ones.
  const existing = o.blocks.filter((b) => !b.auto);
  const held = existing.filter(isImmovable);

  // Ordinary blocks give way to a fixed-time task, but only one that will really land.
  const landing = o.tasks.filter((t) => {
    if (t.fixedTime == null) return false;
    const end = t.fixedTime + t.duration;
    return end <= DAY_END && !held.some((b) => clash(t.fixedTime!, end, b));
  });
  const givesWay = (b: Block) =>
    !isImmovable(b) && landing.some((t) => clash(t.fixedTime!, t.fixedTime! + t.duration, b));

  return place(
    existing.filter((b) => !givesWay(b)),
    [...o.tasks, ...existing.filter(givesWay).map(blockToTask)],
    o
  );
}

/** Keep what is done or pinned, and lay everything else out again. */
export function rebuildDay(o: BuildOptions): DayBuild {
  const existing = o.blocks.filter((b) => !b.auto);
  return place(
    existing.filter(isImmovable),
    [...o.tasks, ...existing.filter((b) => !isImmovable(b)).map(blockToTask)],
    o
  );
}
