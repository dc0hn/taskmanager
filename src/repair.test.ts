import { describe, it, expect } from 'vitest';
import { apply, inspect } from './repair';
import { NO_MODIFIERS, emptyProgress, reckonDay } from './progress';
import { DEFAULT_CATEGORIES } from './types';
import type { Block, DailyStat, WeekRecord } from './types';
import { modifiersForDay } from './modifiers';
import { CHARACTERS } from './characters';
import { emptyShop } from './shop';
import { toWeekKey } from './week';

const CATS = DEFAULT_CATEGORIES;
const mods = () => NO_MODIFIERS;
const TODAY = '2026-08-04';

let seq = 0;
const block = (over: Partial<Block> = {}): Block => ({
  id: `b${seq++}`, title: 'Work', start: 540, end: 600, category: 'deep',
  completed: true, completedAt: 600, ...over,
});

const statFor = (date: string, blocks: Block[]): DailyStat =>
  reckonDay(date, blocks, CATS, NO_MODIFIERS).stat;

const base = (dates: string[], blocksFor: (d: string) => Block[]) => ({
  today: TODAY,
  startedOn: '2026-01-01',
  dates,
  stats: Object.fromEntries(dates.map((d) => [d, statFor(d, blocksFor(d))])),
  blocksFor,
  categories: CATS,
  modifiersFor: mods,
  readable: () => true,
});

describe('inspecting a healthy record', () => {
  it('finds no drift and would move nothing', () => {
    const blocks = [block()];
    const r = inspect(base(['2026-08-01', '2026-08-02'], () => blocks));
    expect(r.drift).toEqual([]);
    expect(r.xpDelta).toBe(0);
    expect(r.checked).toBe(2);
  });
});

describe('inspecting a drifted record', () => {
  const blocks = [block()];

  it('names the day and both figures', () => {
    const opts = base(['2026-08-01'], () => blocks);
    opts.stats['2026-08-01'] = { ...opts.stats['2026-08-01'], xpEarned: 5 };
    const r = inspect(opts);
    expect(r.drift).toHaveLength(1);
    expect(r.drift[0]).toMatchObject({ date: '2026-08-01', storedXp: 5 });
    expect(r.drift[0].actualXp).toBeGreaterThan(5);
  });

  it('reports the net move before anything is applied', () => {
    const opts = base(['2026-08-01'], () => blocks);
    const real = opts.stats['2026-08-01'].xpEarned;
    opts.stats['2026-08-01'] = { ...opts.stats['2026-08-01'], xpEarned: 0 };
    expect(inspect(opts).xpDelta).toBe(real);
  });

  it('treats a missing stat as zero rather than skipping the day', () => {
    const opts = base(['2026-08-01'], () => blocks);
    delete opts.stats['2026-08-01'];
    expect(inspect(opts).drift).toHaveLength(1);
  });
});

describe('what repair refuses to touch', () => {
  it('skips days before scoring began', () => {
    const opts = { ...base(['2025-01-01'], () => [block()]), startedOn: '2026-01-01' };
    const r = inspect(opts);
    expect(r.checked).toBe(0);
    expect(r.skipped).toBe(1);
  });

  it('skips days past the retention window', () => {
    // A pruned day has no stored stat, so recomputing it would add its WHOLE XP again
    // rather than a difference — the trap `withinRetention` exists to prevent.
    const opts = { ...base(['2020-01-01'], () => [block()]), startedOn: '2019-01-01' };
    const r = inspect(opts);
    expect(r.checked).toBe(0);
    expect(r.skipped).toBe(1);
  });
});

describe('applying a report', () => {
  const blocks = [block()];

  it('corrects the stat and moves the total by exactly the difference', () => {
    const opts = base(['2026-08-01'], () => blocks);
    const real = opts.stats['2026-08-01'].xpEarned;
    opts.stats['2026-08-01'] = { ...opts.stats['2026-08-01'], xpEarned: 0 };

    const report = inspect(opts);
    const progress = { ...emptyProgress(), startedOn: '2026-01-01', totalXp: 100 };
    const out = apply(progress, opts.stats, report, () => blocks, CATS, mods);

    expect(out.progress.totalXp).toBe(100 + real);
    expect(out.stats['2026-08-01'].xpEarned).toBe(real);
  });

  it('changes nothing at all when there is no drift', () => {
    const opts = base(['2026-08-01'], () => blocks);
    const report = inspect(opts);
    const progress = { ...emptyProgress(), totalXp: 100 };
    const out = apply(progress, opts.stats, report, () => blocks, CATS, mods);
    expect(out.progress).toBe(progress);
    expect(out.stats).toBe(opts.stats);
  });

  it('never drives the lifetime total below zero', () => {
    const opts = base(['2026-08-01'], () => []);
    opts.stats['2026-08-01'] = { ...statFor('2026-08-01', blocks), xpEarned: 9999 };
    const report = inspect(opts);
    const progress = { ...emptyProgress(), totalXp: 10 };
    const out = apply(progress, opts.stats, report, () => [], CATS, mods);
    expect(out.progress.totalXp).toBe(0);
  });

  it('is idempotent — a second pass finds nothing left to fix', () => {
    const opts = base(['2026-08-01'], () => blocks);
    opts.stats['2026-08-01'] = { ...opts.stats['2026-08-01'], xpEarned: 0 };
    const first = apply(
      { ...emptyProgress(), startedOn: '2026-01-01' },
      opts.stats, inspect(opts), () => blocks, CATS, mods
    );
    const second = inspect({ ...opts, stats: first.stats });
    expect(second.drift).toEqual([]);
  });
});

describe('honestly earned XP is never called drift', () => {
  const DATE = '2026-03-10'; // months back, so never among the days on screen
  const WEEK = toWeekKey(DATE);
  const blocks = [block(), block({ start: 600, end: 690 })];
  const shop = { ...emptyShop(), boostedDates: [DATE] };
  const completions = [{ templateId: 'water', date: DATE, minutes: 0, checked: true }];

  for (const character of CHARACTERS) {
    it(`an old boosted, ticked day in a "${character.id}" week is left alone`, () => {
      const week: WeekRecord = { week: WEEK, goals: [], credits: [], character: character.id };
      const modifiersFor = (d: string) => modifiersForDay(d, shop, week, completions);
      const earned = reckonDay(DATE, blocks, CATS, modifiersFor(DATE)).stat;
      // The day must really be worth more than a bare one, or this proves nothing.
      expect(earned.xpEarned).toBeGreaterThan(statFor(DATE, blocks).xpEarned);

      const r = inspect({
        ...base([DATE], () => blocks),
        stats: { [DATE]: earned },
        modifiersFor,
      });
      expect(r.checked).toBe(1);
      expect(r.drift).toEqual([]);
    });
  }

  it('skips a day that cannot be read rather than deducting it', () => {
    const opts = base(['2026-08-01'], () => [block()]);
    const r = inspect({ ...opts, blocksFor: () => [], readable: () => false });
    expect(r).toMatchObject({ checked: 0, skipped: 1, drift: [], xpDelta: 0 });
  });
});
