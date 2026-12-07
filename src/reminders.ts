import type { Block, HabitStore, NotifySettings, WeekRecord } from './types';
import { addDays } from './utils/time';
import { checkmarksDueOn, isChecked } from './recurrence';
import { checkmarkGoals, checksForGoal, checksPerDay } from './goals';

// ============================================================================
// What to be reminded of, and when
//
// A pure function from a day plus settings to a list of moments. Everything about
// timing lives here so it can be tested without a clock, a webview, or a notification
// permission — the Rust side only fires what this produces.
//
// TWO RULES SHAPE ALL OF IT.
//
//   NOTHING FIRES THAT YOU DID NOT ASK FOR. Every reminder traces to a setting you
//   turned on or a block you ticked `remind` on. There is no "helpful" nudge and no
//   heuristic deciding you have been away too long.
//
//   NOTHING FIRES ABOUT THE PAST. A reminder is only useful before the thing it is
//   about. Everything here is filtered against `now`, so re-sending the schedule at
//   3pm does not queue up the morning's cue.
// ============================================================================

export interface Reminder {
  /** Stable across re-sends, so the same moment cannot fire twice. */
  id: string;
  /** Epoch seconds. */
  at: number;
  title: string;
  body: string;
}

/** Epoch seconds for a minutes-since-midnight time on a given date. */
function at(date: string, minutes: number): number {
  const [y, m, d] = date.split('-').map(Number);
  // Local time on purpose: a reminder at 8:30 means 8:30 where the person is, and
  // the minutes go INTO the constructor rather than being added to midnight, because on
  // a day the clocks change midnight plus 510 minutes is not 8:30.
  return Math.floor(new Date(y, m - 1, d, 0, minutes, 0).getTime() / 1000);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Every reminder for one day, given what is on it.
 *
 * `nowSeconds` filters the past, and is injected rather than read so this is testable
 * and so re-sending the schedule is idempotent.
 */
export function remindersFor(opts: {
  date: string;
  notify: NotifySettings;
  blocks: Block[];
  /** Checkmark routines due today, and whether each is already ticked. */
  checkmarks: { label: string; done: boolean }[];
  workingEnd: number;
  nowSeconds: number;
}): Reminder[] {
  const { date, notify, blocks, checkmarks, workingEnd, nowSeconds } = opts;
  const out: Reminder[] = [];

  // 1) One cue a day to plan. Suppressed once the day HAS a plan — a reminder to do
  //    something already done is the fastest way to teach someone to ignore them.
  const planned = blocks.some((b) => !b.auto);
  if (notify.plan && !planned) {
    out.push({
      id: `${date}:plan`,
      at: at(date, notify.planAt),
      title: 'Plan today?',
      body: 'Takes about a minute.',
    });
  }

  // 2) Checkmarks not yet ticked. One notification listing them rather than one each:
  //    five separate banners for five habits is the app shouting.
  if (notify.checks) {
    const open = checkmarks.filter((c) => !c.done);
    if (open.length > 0) {
      out.push({
        id: `${date}:checks`,
        at: at(date, notify.checkAt),
        title: open.length === 1 ? open[0].label : `${open.length} left today`,
        body:
          open.length === 1
            ? 'Not ticked yet.'
            : open.map((c) => c.label).join(' · '),
      });
    }
  }

  // 3) Blocks that asked for one. Opt-in per block, because a calendar that notified
  //    for every entry would be noise inside a day.
  if (notify.blocks) {
    for (const b of blocks) {
      if (b.auto || !b.remind || b.completed) continue;
      out.push({
        id: `${date}:block:${b.id}`,
        at: at(date, b.start) - notify.blockLead * 60,
        title: b.title,
        body: `Starts in ${notify.blockLead} ${plural(notify.blockLead, 'minute', 'minutes')}.`,
      });
    }
  }

  // 4) The close-out, at the end of the working day. Catches work that was done and
  //    never recorded, which is a different failure from work not done.
  if (notify.closeOut) {
    const open = blocks.filter((b) => !b.auto && !b.completed).length;
    if (open > 0) {
      out.push({
        id: `${date}:closeout`,
        at: at(date, workingEnd),
        title: `${open} ${plural(open, 'block', 'blocks')} unticked`,
        body: 'Close out the day?',
      });
    }
  }

  return out
    .filter((r) => r.at > nowSeconds)
    .sort((a, b) => a.at - b.at);
}

/** Days queued ahead, today included. */
export const REMINDER_DAYS = 7;

/** The Rust side refuses a longer list outright, so the soonest ones are kept. */
const MAX_REMINDERS = 200;

/**
 * Checkmarks due on one day, and whether each is ticked ON THAT DAY.
 *
 * Not the Anytime strip's list: before 4am the strip credits yesterday, and yesterday's
 * ticks must not silence today's reminder.
 */
export function checkmarksForDay(
  date: string,
  habits: HabitStore,
  week: WeekRecord
): { label: string; done: boolean }[] {
  return [
    ...checkmarksDueOn(habits.templates, date).map((t) => ({
      label: t.label,
      done: isChecked(habits.completions, t.id, date),
    })),
    ...checkmarkGoals(week).map((g) => ({
      label: g.label,
      done: checksForGoal(week.credits, g.id, date) >= checksPerDay(g),
    })),
  ];
}

/** Every reminder from now through the next week, soonest first. */
export function upcomingReminders(opts: {
  today: string;
  notify: NotifySettings;
  blocksFor: (date: string) => Block[];
  checkmarksFor: (date: string) => { label: string; done: boolean }[];
  workingEnd: number;
  nowSeconds: number;
}): Reminder[] {
  const { today, notify, blocksFor, checkmarksFor, workingEnd, nowSeconds } = opts;
  return Array.from({ length: REMINDER_DAYS }, (_, i) => addDays(today, i))
    .flatMap((date) =>
      remindersFor({
        date,
        notify,
        blocks: blocksFor(date),
        checkmarks: checkmarksFor(date),
        workingEnd,
        nowSeconds,
      })
    )
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_REMINDERS);
}
