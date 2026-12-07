import type { Block, CategoryDef, DailyStat, UserProgress } from './types';
import type { DayModifiers } from './progress';
import { NO_MODIFIERS, isScored, reckonDay, withinRetention } from './progress';

// ============================================================================
// Repair — recomputing the day-derived record from the plans themselves
//
// Every figure in the app is currently TRUSTED. `reconcileDay` moves totals by a delta
// against a stored per-day stat, which is what makes scoring idempotent — and it also
// means that if a stat ever drifted from the plan it describes, nothing would notice.
// The drift would simply become the new truth.
//
// This recomputes each day from its blocks and reports where the stored figure
// disagrees. Same pure function the app scores with, so a repair cannot introduce a
// difference of its own.
//
// WHAT IT DELIBERATELY DOES NOT TOUCH.
//
//   ONE-OFF AWARD XP. The ledger records WHICH keys were granted, never what each
//   paid — so award XP is not re-derivable from what is stored. Recomputing a total
//   from the current catalogue would silently reprice history, and since award values
//   have already been trimmed once, that would claw back XP that was honestly earned.
//   The day-derived portion is repairable; the awarded portion is not, and saying so
//   is better than a repair that quietly takes something away.
//
//   ANYTHING OUTSIDE THE RETENTION WINDOW. A pruned day has no stored stat, so
//   "recomputing" it would add its whole XP again rather than a difference. This is
//   the same trap `withinRetention` exists to prevent.
// ============================================================================

export interface DayDrift {
  date: string;
  storedXp: number;
  actualXp: number;
  storedMinutes: number;
  actualMinutes: number;
}

export interface RepairReport {
  /** Days examined. */
  checked: number;
  /** Days whose stored stat disagrees with a fresh reckoning. */
  drift: DayDrift[];
  /** What the lifetime total would move by if applied. Signed. */
  xpDelta: number;
  /** Days skipped: outside the window, before the scored era, or unreadable. */
  skipped: number;
}

/**
 * Compare every stored day against a fresh reckoning of its blocks.
 *
 * Reports; changes nothing. The caller decides whether to apply, and gets to show the
 * difference first — a repair that acts before you have seen what it will do is
 * indistinguishable from a bug.
 */
export function inspect(opts: {
  today: string;
  startedOn: string;
  dates: string[];
  stats: Record<string, DailyStat>;
  blocksFor: (date: string) => Block[];
  categories: CategoryDef[];
  modifiersFor: (date: string) => DayModifiers;
  /**
   * False when a day's plan, or the week record its modifiers come from, cannot be read.
   * Such a day would reckon as empty or unmodified, and "repairing" it would deduct XP
   * for a file problem. It is skipped, not measured as nothing.
   */
  readable: (date: string) => boolean;
}): RepairReport {
  const { today, startedOn, dates, stats, blocksFor, categories, modifiersFor, readable } =
    opts;
  const drift: DayDrift[] = [];
  let checked = 0;
  let skipped = 0;
  let xpDelta = 0;

  for (const date of [...dates].sort()) {
    // Each guard matters for a different reason: a day before scoring began was never
    // counted, a day past retention has no stat to take a difference from, and an
    // unreadable day cannot be reckoned at all.
    if (!isScored(date, startedOn) || !withinRetention(date, today) || !readable(date)) {
      skipped++;
      continue;
    }
    checked++;

    const stored = stats[date];
    const fresh = reckonDay(date, blocksFor(date), categories, modifiersFor(date)).stat;

    const storedXp = stored?.xpEarned ?? 0;
    const storedMinutes = stored?.doneMinutes ?? 0;
    if (storedXp === fresh.xpEarned && storedMinutes === fresh.doneMinutes) continue;

    drift.push({
      date,
      storedXp,
      actualXp: fresh.xpEarned,
      storedMinutes,
      actualMinutes: fresh.doneMinutes,
    });
    xpDelta += fresh.xpEarned - storedXp;
  }

  return { checked, drift, xpDelta, skipped };
}

/**
 * Apply a report: correct the stats and move the lifetime total by the net difference.
 *
 * Takes the REPORT rather than recomputing, so what is applied is exactly what was
 * shown. Recomputing here would open a gap between the two, and that gap is where a
 * repair stops being trustworthy.
 *
 * `brass` moves with XP at the same rate the day earned it, and is floored at what has
 * been spent — the balance may go negative, but never below zero lifetime earnings.
 */
export function apply(
  progress: UserProgress,
  stats: Record<string, DailyStat>,
  report: RepairReport,
  blocksFor: (date: string) => Block[],
  categories: CategoryDef[],
  modifiersFor: (date: string) => DayModifiers
): { progress: UserProgress; stats: Record<string, DailyStat> } {
  if (report.drift.length === 0) return { progress, stats };

  const nextStats = { ...stats };
  let xp = 0;
  let brass = 0;

  for (const d of report.drift) {
    const fresh = reckonDay(d.date, blocksFor(d.date), categories, modifiersFor(d.date)).stat;
    const stored = stats[d.date];
    xp += fresh.xpEarned - (stored?.xpEarned ?? 0);
    brass += fresh.brassEarned - (stored?.brassEarned ?? 0);
    nextStats[d.date] = fresh;
  }

  return {
    progress: {
      ...progress,
      totalXp: Math.max(0, progress.totalXp + xp),
      brass: Math.max(-progress.brassSpent, progress.brass + brass) || 0,
    },
    stats: nextStats,
  };
}

/** A day with no modifiers, for callers that do not track them. */
export const NO_MODS = () => NO_MODIFIERS;
