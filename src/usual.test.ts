import { describe, it, expect } from 'vitest';
import {
  behindFrom, daysSincePlanned, habitsFrom, shouldOfferUsual, toTask, usualDay,
} from './usual';
import type { Block, GoalProgress, WeeklyGoal } from './types';

let seq = 0;
const block = (title: string, over: Partial<Block> = {}): Block => ({
  id: `b${seq++}`, title, start: 540, end: 570, category: 'health', ...over,
});
const day = (date: string, ...blocks: Block[]) => ({ date, blocks });

const goal = (over: Partial<WeeklyGoal> = {}): WeeklyGoal => ({
  id: 'g1', label: 'Read Barrons', category: 'learning', targetKind: 'sessions',
  target: 7, sessionMinutes: 15, cadence: 'weekly', active: true, deferrals: 0,
  originWeek: '2026-08-03', ...over,
});
const prog = (over: Partial<GoalProgress> = {}): GoalProgress => ({
  goal: goal(), sessions: 0, minutes: 0, done: 0, target: 7, outcome: 'missed', ...over,
});

describe('what repeats', () => {
  const plans = [
    day('2026-08-01', block('Walk'), block('Push Ups', { end: 545 })),
    day('2026-08-02', block('Walk'), block('Push ups', { end: 545 })),
    day('2026-08-03', block('Walk'), block('Push Ups', { end: 545 }), block('Liners')),
  ];

  it('finds what appears often enough', () => {
    expect(habitsFrom(plans).map((h) => h.title).sort()).toEqual(['Push Ups', 'Walk']);
  });

  it('leads with the quickest, which is the easiest thing to say yes to', () => {
    // Both appear on three days; Push Ups is five minutes and Walk is thirty.
    expect(habitsFrom(plans)[0].title).toBe('Push Ups');
  });

  it('GROUPS spellings that differ only in case', () => {
    // A real profile holds both "Push Ups" and "Push ups". Counted apart, a
    // three-time habit looks like a two and a one and neither clears the bar.
    const pushups = habitsFrom(plans).find((h) => /push/i.test(h.title));
    expect(pushups?.seen).toBe(3);
  });

  it('shows the commonest spelling, not the first seen', () => {
    expect(habitsFrom(plans).find((h) => /push/i.test(h.title))?.title).toBe('Push Ups');
  });

  it('ignores something that has only happened once', () => {
    expect(habitsFrom(plans).some((h) => h.title === 'Liners')).toBe(false);
  });

  it('counts by DAY, so a chunked task is one habit not three', () => {
    const chunked = [
      day('2026-08-01', block('Deep work (1/3)'), block('Deep work'), block('Deep work')),
    ];
    expect(habitsFrom(chunked, 2)).toEqual([]);
  });

  it('takes the median duration rather than the first or the mean', () => {
    const varied = [
      day('2026-08-01', block('Walk', { end: 550 })),   // 10
      day('2026-08-02', block('Walk', { end: 570 })),   // 30
      day('2026-08-03', block('Walk', { end: 720 })),   // 180 — an outlier
    ];
    expect(habitsFrom(varied)[0].minutes).toBe(30);
  });

  it('excludes auto blocks — a break the scheduler inserted is not a habit', () => {
    const autos = [1, 2, 3].map((i) =>
      day(`2026-08-0${i}`, block('Break', { auto: true }))
    );
    expect(habitsFrom(autos)).toEqual([]);
  });

  it('ranks by how often, most frequent first', () => {
    const ranked = habitsFrom([
      ...plans,
      day('2026-08-04', block('Walk')),
    ]);
    expect(ranked[0].title).toBe('Walk');
  });

  it('says nothing about an empty history', () => {
    expect(habitsFrom([])).toEqual([]);
  });
});

describe('what is furthest behind', () => {
  it('takes the worst ratio first', () => {
    const out = behindFrom([
      prog({ goal: goal({ id: 'a', label: 'A' }), done: 6, target: 7, outcome: 'partial' }),
      prog({ goal: goal({ id: 'b', label: 'B' }), done: 0, target: 7 }),
    ], []);
    expect(out.map((i) => i.title)).toEqual(['B', 'A']);
  });

  it('ignores a goal already met', () => {
    expect(behindFrom([prog({ outcome: 'met', done: 7 })], [])).toEqual([]);
  });

  it('ignores a ceiling — being behind a limit is being inside it', () => {
    const ceiling = prog({ goal: goal({ direction: 'atMost' }), outcome: 'partial' });
    expect(behindFrom([ceiling], [])).toEqual([]);
  });

  it('does NOT repeat something already proposed as a habit', () => {
    // The same thing under two headings is the duplication the app warns about.
    const habits = habitsFrom([1,2,3].map(i => day(`2026-08-0${i}`, block('Walk'))));
    const out = behindFrom([prog({ goal: goal({ label: 'walk' }) })], habits);
    expect(out).toEqual([]);
  });

  it('carries the goal id so ticking it credits back', () => {
    expect(behindFrom([prog()], [])[0].goalId).toBe('g1');
  });

  it('explains itself', () => {
    expect(behindFrom([prog({ done: 2, target: 7 })], [])[0].note).toBe('2/7 this week');
  });
});

describe('the whole proposal', () => {
  const plans = [1,2,3].map(i => day(`2026-08-0${i}`, block('Walk'), block('Duolingo')));

  it('puts habits first and what is behind at the end', () => {
    const out = usualDay(plans, [prog()]);
    expect(out.map((i) => i.reason)).toEqual(['habit', 'habit', 'behind']);
  });

  it('is not identical two days running when the lagging goal changes', () => {
    const monday = usualDay(plans, [prog({ goal: goal({ id: 'a', label: 'A' }) })]);
    const tuesday = usualDay(plans, [prog({ goal: goal({ id: 'b', label: 'B' }) })]);
    expect(monday.map(i => i.title)).not.toEqual(tuesday.map(i => i.title));
  });

  it('still proposes the habits when nothing is behind', () => {
    expect(usualDay(plans, []).every((i) => i.reason === 'habit')).toBe(true);
  });

  it('proposes nothing at all from nothing at all', () => {
    expect(usualDay([], [])).toEqual([]);
  });

  it('gives each item a stable key for the checklist', () => {
    const out = usualDay(plans, [prog()]);
    expect(new Set(out.map((i) => i.key)).size).toBe(out.length);
  });

  it('converts to a task with a fresh id', () => {
    const walk = usualDay(plans, [prog()]).find((i) => i.title === 'Walk')!;
    const t = toTask(walk);
    expect(t).toMatchObject({ title: 'Walk', duration: 30, priority: 'normal' });
    expect(t.id).toBeTruthy();
  });
});

describe('when to offer it', () => {
  const withWork = [day('2026-08-04', block('Walk'))];

  it('offers after a real gap on an empty day', () => {
    expect(shouldOfferUsual(withWork, '2026-08-28', [])).toBe(true);
  });

  it('stays quiet during a run of planned days', () => {
    expect(shouldOfferUsual(withWork, '2026-08-05', [])).toBe(false);
  });

  it('stays quiet once today has work, however long the gap', () => {
    // Coming back and getting on with it needs no congratulation.
    expect(shouldOfferUsual(withWork, '2026-08-28', [block('Walk')])).toBe(false);
  });

  it('ignores auto blocks when deciding whether today is empty', () => {
    expect(shouldOfferUsual(withWork, '2026-08-28', [block('Break', { auto: true })])).toBe(true);
  });

  it('does NOT count a stored plan that held no work', () => {
    // A real profile has five such days of twelve — opened, nothing set. Counting
    // them reports a gap as recent activity and the offer never appears.
    const empties = [day('2026-08-04', block('Walk')), day('2026-08-27')];
    expect(daysSincePlanned(empties, '2026-08-28')).toBe(24);
  });

  it('says nothing on a first run, which is not a return', () => {
    expect(daysSincePlanned([], '2026-08-28')).toBeNull();
    expect(shouldOfferUsual([], '2026-08-28', [])).toBe(false);
  });

  it('ignores days in the future', () => {
    const future = [day('2026-08-04', block('Walk')), day('2026-12-01', block('Walk'))];
    expect(daysSincePlanned(future, '2026-08-28')).toBe(24);
  });
});
