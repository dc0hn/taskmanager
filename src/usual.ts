import type { Block, GoalProgress, Task } from './types';
import { daysBetween } from './utils/time';
import { uid } from './utils/id';

// ============================================================================
// Coming back
//
// Usage here arrives in bursts: four clusters of two to four planned days, separated
// by gaps of three to five weeks. Every gap ends the same way — an empty grid and a
// blank intake box — and the cost of restarting is paid before any reward exists to
// pay for it.
//
// So this answers one question: what would today probably hold, if you were planning
// it? Not a template to be filled, and not last Tuesday copied wholesale. A proposal.
//
// TWO SOURCES, DELIBERATELY DIFFERENT.
//
//   HABITS come from what actually repeats across stored plans. Measured, not
//   declared: across a real profile, 38 of 64 blocks appeared exactly once, so most
//   work genuinely cannot be predicted and this does not pretend otherwise.
//
//   WHAT IS BEHIND comes from the week's goals, worst first. This is what stops the
//   list being identical every day, and the variation does work rather than shuffling
//   for novelty — it points at what has been avoided.
//
// Nothing here schedules anything. It returns candidates; the person picks.
// ============================================================================

/** Times a title must appear before it counts as something you do repeatedly. */
export const HABIT_MIN_OCCURRENCES = 3;

/** How many of each kind to propose, so the list stays a decision rather than a form. */
export const MAX_HABITS = 6;
export const MAX_BEHIND = 2;

export interface UsualItem {
  /** Stable within one proposal, for checklist state. */
  key: string;
  title: string;
  category: string;
  minutes: number;
  /** Why it is being suggested — the UI groups on this. */
  reason: 'habit' | 'behind';
  /** Times it has appeared, for a habit. */
  seen?: number;
  /** "0/7 this week", for something behind. */
  note?: string;
  /** Set when the item came from a goal, so completing it credits back. */
  goalId?: string;
}

/**
 * Group titles case- and space-insensitively, but SHOW the most common spelling.
 *
 * A real profile contains both "Push Ups" and "Push ups" as separate blocks. Counting
 * them apart makes a seven-time habit look like a five and a two, and neither clears
 * the threshold on its own.
 */
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : s[mid];
}

/**
 * What repeats across the stored plans, most frequent first.
 *
 * Auto blocks are excluded — a break the scheduler inserted is not a habit you have,
 * and proposing it back would be the app quoting itself as evidence.
 */
export function habitsFrom(
  plans: { date: string; blocks: Block[] }[],
  minOccurrences = HABIT_MIN_OCCURRENCES
): UsualItem[] {
  const groups = new Map<
    string,
    { spellings: Map<string, number>; minutes: number[]; category: Map<string, number>; days: Set<string> }
  >();

  for (const plan of plans) {
    for (const b of plan.blocks) {
      if (b.auto) continue;
      const title = b.title.trim();
      if (!title) continue;
      const key = norm(title);
      const g = groups.get(key) ?? {
        spellings: new Map<string, number>(),
        minutes: [] as number[],
        category: new Map<string, number>(),
        days: new Set<string>(),
      };
      g.spellings.set(title, (g.spellings.get(title) ?? 0) + 1);
      g.category.set(b.category, (g.category.get(b.category) ?? 0) + 1);
      const len = b.end - b.start;
      if (Number.isFinite(len) && len > 0) g.minutes.push(len);
      // Counted by DAY, not by block. A task split into three chunks is one habit
      // observed once, exactly as a goal session is.
      g.days.add(plan.date);
      groups.set(key, g);
    }
  }

  const commonest = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];

  return [...groups.entries()]
    .filter(([, g]) => g.days.size >= minOccurrences && g.minutes.length > 0)
    .map(([key, g]) => ({
      key: `habit:${key}`,
      title: commonest(g.spellings),
      category: commonest(g.category),
      minutes: median(g.minutes),
      reason: 'habit' as const,
      seen: g.days.size,
    }))
    // Most frequent first, then SHORTEST first. The second key is the one that
    // matters on a return: the top of the list should be the easiest thing to say yes
    // to, and a five-minute habit is a better opening than a ninety-minute one. Title
    // last, only so the order is deterministic.
    .sort(
      (a, b) =>
        (b.seen ?? 0) - (a.seen ?? 0) ||
        a.minutes - b.minutes ||
        a.title.localeCompare(b.title)
    );
}

/**
 * The week's goals that are furthest from their target, worst first.
 *
 * Ceilings are excluded — being behind a limit is being inside it. Anything already
 * proposed as a habit is excluded too: the same thing offered twice under two headings
 * is the duplication the app elsewhere warns about.
 */
export function behindFrom(
  progress: GoalProgress[],
  alreadyProposed: UsualItem[],
  max = MAX_BEHIND
): UsualItem[] {
  const taken = new Set(alreadyProposed.map((i) => norm(i.title)));

  return progress
    .filter((p) => p.goal.direction !== 'atMost')
    .filter((p) => p.outcome === 'missed' || p.outcome === 'partial')
    .filter((p) => !taken.has(norm(p.goal.label)))
    .sort((a, b) => a.done / Math.max(1, a.target) - b.done / Math.max(1, b.target))
    .slice(0, max)
    .map((p) => ({
      key: `behind:${p.goal.id}`,
      title: p.goal.label,
      category: p.goal.category,
      minutes: Math.max(5, p.goal.sessionMinutes),
      reason: 'behind' as const,
      note: `${p.done}/${p.target} this week`,
      goalId: p.goal.id,
    }));
}

/**
 * The whole proposal: what you usually do, plus what you are furthest behind on.
 *
 * Order matters. Habits come first because they are the cheap, certain part of a day
 * and starting with them is what makes a return feel possible; the lagging goal sits
 * at the end, visible but not the first thing asked of someone who has been away.
 */
export function usualDay(
  plans: { date: string; blocks: Block[] }[],
  progress: GoalProgress[],
  opts: { maxHabits?: number; maxBehind?: number; minOccurrences?: number } = {}
): UsualItem[] {
  const habits = habitsFrom(plans, opts.minOccurrences ?? HABIT_MIN_OCCURRENCES).slice(
    0,
    opts.maxHabits ?? MAX_HABITS
  );
  return [...habits, ...behindFrom(progress, habits, opts.maxBehind ?? MAX_BEHIND)];
}

/** One proposed item as an intake task. Fresh id — this is a new intention. */
export function toTask(item: UsualItem): Task {
  return {
    id: uid(),
    title: item.title,
    duration: item.minutes,
    category: item.category,
    priority: 'normal',
    goalId: item.goalId,
  };
}

// ---------------------------------------------------------------------------
// When to offer it
// ---------------------------------------------------------------------------

/** Days away before returning counts as a return rather than an ordinary morning. */
export const GAP_DAYS = 4;

/**
 * Days since the last day that actually held work.
 *
 * A stored plan with no blocks is not a planned day — a real profile has five of
 * twelve like that, from days the app was opened and nothing was set. Counting them
 * would report a gap as recent activity and the offer would never appear.
 *
 * Returns null when there is no history at all, which is a first run rather than a
 * return and wants a different welcome.
 */
export function daysSincePlanned(
  plans: { date: string; blocks: Block[] }[],
  today: string
): number | null {
  const dates = plans
    .filter((p) => p.blocks.some((b) => !b.auto))
    .map((p) => p.date)
    .filter((d) => daysBetween(d, today) >= 0)
    .sort();
  const last = dates[dates.length - 1];
  return last ? daysBetween(last, today) : null;
}

/**
 * Whether to offer the return card.
 *
 * Both conditions, deliberately. A long gap with a day already planned means you have
 * come back and got on with it, and a card congratulating you for arriving would be
 * in the way.
 */
export function shouldOfferUsual(
  plans: { date: string; blocks: Block[] }[],
  today: string,
  todayBlocks: Block[],
  gapDays = GAP_DAYS
): boolean {
  if (todayBlocks.some((b) => !b.auto)) return false;
  const since = daysSincePlanned(plans, today);
  return since != null && since >= gapDays;
}
