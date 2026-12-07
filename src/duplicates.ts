import type { RecurringTask, WeeklyGoal } from './types';

// ============================================================================
// The same thing, tracked twice
//
// A weekly goal and a routine are different questions — "how much this week" and
// "which days" — and having both for one behaviour is a legitimate choice. The
// suggestion chips already pair them by name for exactly that reason.
//
// But it is just as often an accident: you set a goal, later discover routines, and
// make the same thing again. Then it has two streaks, two records, and wants two taps
// a day. Nothing in the app said so.
//
// This detects the overlap and says nothing more. It does not merge, delete or rank —
// which of the two you want depends on what you are actually trying to know, and that
// is not inferable from a name.
// ============================================================================

/** Names compared the way the suggestion chips already compare them. */
const norm = (s: string) => s.trim().toLowerCase();

export interface Duplicate {
  name: string;
  goal: WeeklyGoal;
  routine: RecurringTask;
  /**
   * True when the two ask for the same amount, so keeping both is pure duplication
   * rather than two different questions about one habit.
   *
   * A goal of 7/week beside a daily routine is the same demand said twice. A goal of
   * 3/week beside a daily routine is not — that is a floor and a rhythm, which is a
   * reasonable thing to want.
   */
  sameCadence: boolean;
}

/**
 * Goals and routines that name the same behaviour.
 *
 * Only ACTIVE routines and non-void goals: something deliberately paused or stood down
 * is not a duplicate, it is a decision, and reporting it would be the app arguing with
 * a choice already made.
 */
export function findDuplicates(
  goals: WeeklyGoal[],
  routines: RecurringTask[]
): Duplicate[] {
  const byName = new Map<string, RecurringTask>();
  for (const r of routines) {
    if (r.active === false) continue;
    byName.set(norm(r.label), r);
  }

  const out: Duplicate[] = [];
  const seen = new Set<string>();
  for (const g of goals) {
    if (g.voided) continue;
    const key = norm(g.label);
    const routine = byName.get(key);
    if (!routine || seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: g.label.trim(),
      goal: g,
      routine,
      sameCadence: impliedPerWeek(routine) === Math.max(1, g.target),
    });
  }
  return out;
}

/**
 * How many times a week a routine's rule comes round.
 *
 * Used only to decide whether the pair says the same thing twice, so an approximation
 * is fine — and it is deliberately not exported, because nothing else should be
 * tempted to treat a rhythm as a quantity.
 */
function impliedPerWeek(routine: RecurringTask): number {
  switch (routine.rule.kind) {
    case 'daily':
      return 7;
    case 'weekdays':
      return 5;
    case 'days':
      return new Set(routine.rule.days).size;
    default:
      return 0;
  }
}
