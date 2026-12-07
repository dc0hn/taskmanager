import type { Task } from './types';
import { daysBetween } from './utils/time';

// ============================================================================
// Deadlines and waiting
//
// Two facts a loose task never carried: when it must be done by, and how long it has
// been sitting. Goals already get pressure from `deferrals` and the carryover pile;
// tasks in the intake had neither, so a thing typed three weeks ago and a thing typed
// this morning looked identical and sorted the same.
//
// NOTHING HERE IS A PENALTY. Overdue is stated, not scored. Nothing in the progression
// layer reads any of this, and nothing should — a deadline you missed is information
// about a week, and turning it into lost XP would make the app an unpleasant place to
// record bad news, which is precisely when recording it matters most.
// ============================================================================

/** Days a task may sit unscheduled before it is worth asking about. */
export const STALE_DAYS = 14;

/** Days out at which a deadline starts being called near. */
export const SOON_DAYS = 2;

export type Urgency = 'overdue' | 'today' | 'soon' | 'later' | 'none';

export interface TaskStanding {
  task: Task;
  /** Days until due. Negative is overdue. Null when there is no deadline. */
  dueIn: number | null;
  urgency: Urgency;
  /** Days since it entered the queue. Null when unknown (added before this existed). */
  waiting: number | null;
  stale: boolean;
}

export function urgencyOf(dueIn: number | null): Urgency {
  if (dueIn == null) return 'none';
  if (dueIn < 0) return 'overdue';
  if (dueIn === 0) return 'today';
  if (dueIn <= SOON_DAYS) return 'soon';
  return 'later';
}

export function standingFor(task: Task, today: string): TaskStanding {
  const dueIn = task.due ? daysBetween(today, task.due) : null;
  const waiting = task.addedOn ? Math.max(0, daysBetween(task.addedOn, today)) : null;
  return {
    task,
    dueIn,
    urgency: urgencyOf(dueIn),
    waiting,
    stale: waiting != null && waiting >= STALE_DAYS,
  };
}

/** How urgency orders: soonest deadline first, then everything undated. */
const RANK: Record<Urgency, number> = {
  overdue: 0,
  today: 1,
  soon: 2,
  later: 3,
  none: 4,
};

/**
 * The queue, most pressing first.
 *
 * STABLE within a rank, so a list of undated tasks keeps the order they were typed in.
 * Sorting by anything else there would shuffle the queue every render for no reason,
 * and the order you entered things in is itself information.
 */
export function byUrgency(tasks: Task[], today: string): TaskStanding[] {
  return tasks
    .map((t, i) => ({ standing: standingFor(t, today), i }))
    .sort((a, b) => {
      const ra = RANK[a.standing.urgency];
      const rb = RANK[b.standing.urgency];
      if (ra !== rb) return ra - rb;
      // Within a dated rank, the nearer deadline first.
      if (a.standing.dueIn != null && b.standing.dueIn != null) {
        if (a.standing.dueIn !== b.standing.dueIn) {
          return a.standing.dueIn - b.standing.dueIn;
        }
      }
      return a.i - b.i;
    })
    .map((x) => x.standing);
}

/**
 * The tasks the scheduler should see first.
 *
 * Ordering the INPUT, not the algorithm. The scheduler's own rules — the frog first,
 * focus work into the morning, chunking — are untouched; this only decides which of
 * two otherwise equal candidates it considers earlier. That keeps a deadline
 * influential without making placement unpredictable.
 */
export function orderForScheduler(tasks: Task[], today: string): Task[] {
  return byUrgency(tasks, today).map((s) => s.task);
}

/** "due Friday", "3 days late", "due today". Empty when there is no deadline. */
export function describeDue(dueIn: number | null): string {
  if (dueIn == null) return '';
  if (dueIn === 0) return 'due today';
  if (dueIn === 1) return 'due tomorrow';
  if (dueIn > 1) return `due in ${dueIn} days`;
  if (dueIn === -1) return '1 day late';
  return `${Math.abs(dueIn)} days late`;
}

/** "waiting 21 days". Empty when the age is unknown or short. */
export function describeWaiting(waiting: number | null, threshold = STALE_DAYS): string {
  if (waiting == null || waiting < threshold) return '';
  return `waiting ${waiting} days`;
}

/** Anything overdue or due today, for the count on the intake header. */
export function pressingCount(tasks: Task[], today: string): number {
  return tasks.filter((t) => {
    const u = standingFor(t, today).urgency;
    return u === 'overdue' || u === 'today';
  }).length;
}
