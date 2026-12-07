import { describe, it, expect } from 'vitest';
import { checkmarksForDay, REMINDER_DAYS, remindersFor, upcomingReminders } from './reminders';
import { DEFAULT_NOTIFY } from './types';
import type { Block, HabitStore, NotifySettings } from './types';

const DATE = '2026-08-04';
const atLocal = (h: number, m = 0) =>
  Math.floor(new Date(2026, 7, 4, h, m, 0).getTime() / 1000);

const block = (over: Partial<Block> = {}): Block => ({
  id: 'b1', title: 'Client call', start: 14 * 60, end: 15 * 60,
  category: 'admin', ...over,
});

const build = (notify: Partial<NotifySettings>, over: Partial<Parameters<typeof remindersFor>[0]> = {}) =>
  remindersFor({
    date: DATE,
    notify: { ...DEFAULT_NOTIFY, ...notify },
    blocks: [],
    checkmarks: [],
    workingEnd: 19 * 60,
    nowSeconds: atLocal(6),
    ...over,
  });

describe('nothing fires that was not asked for', () => {
  it('produces nothing at all with the defaults', () => {
    // Every setting ships OFF. A malformed record or a fresh profile must never
    // interrupt someone who never opted in.
    expect(build({})).toEqual([]);
  });

  it('produces nothing when a block wants a reminder but the setting is off', () => {
    expect(build({ blocks: false }, { blocks: [block({ remind: true })] })).toEqual([]);
  });
});

describe('the planning cue', () => {
  it('fires at the chosen time on an unplanned day', () => {
    const [r] = build({ plan: true, planAt: 8 * 60 + 30 });
    expect(r.at).toBe(atLocal(8, 30));
    expect(r.title).toBe('Plan today?');
  });

  it('is suppressed once the day HAS a plan', () => {
    // A reminder to do something already done is the fastest way to teach someone
    // to ignore them.
    expect(build({ plan: true }, { blocks: [block()] })).toEqual([]);
  });

  it('ignores auto blocks when deciding whether the day is planned', () => {
    const autos = [block({ auto: true })];
    expect(build({ plan: true }, { blocks: autos })).toHaveLength(1);
  });
});

describe('checkmark reminders', () => {
  const checks = [
    { label: 'Gallon Of Water', done: false },
    { label: 'Duolingo', done: false },
  ];

  it('sends ONE notification listing them, not one each', () => {
    const out = build({ checks: true }, { checkmarks: checks });
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe('2 left today');
    expect(out[0].body).toBe('Gallon Of Water · Duolingo');
  });

  it('names the single one when only one is left', () => {
    const out = build({ checks: true }, { checkmarks: [checks[0]] });
    expect(out[0].title).toBe('Gallon Of Water');
  });

  it('says nothing when they are all ticked', () => {
    const done = checks.map((c) => ({ ...c, done: true }));
    expect(build({ checks: true }, { checkmarks: done })).toEqual([]);
  });
});

describe('block reminders', () => {
  it('fires the chosen lead time before the block', () => {
    const [r] = build({ blocks: true, blockLead: 10 }, { blocks: [block({ remind: true })] });
    expect(r.at).toBe(atLocal(13, 50));
    expect(r.body).toBe('Starts in 10 minutes.');
  });

  it('says minute rather than minutes for a lead of one', () => {
    const [r] = build({ blocks: true, blockLead: 1 }, { blocks: [block({ remind: true })] });
    expect(r.body).toBe('Starts in 1 minute.');
  });

  it('only fires for blocks that asked', () => {
    const mixed = [block({ id: 'a', remind: true }), block({ id: 'b' })];
    expect(build({ blocks: true }, { blocks: mixed })).toHaveLength(1);
  });

  it('does not remind about something already done', () => {
    const done = [block({ remind: true, completed: true })];
    expect(build({ blocks: true }, { blocks: done })).toEqual([]);
  });
});

describe('the close-out', () => {
  it('fires at the end of the working day with a count', () => {
    const [r] = build({ closeOut: true }, { blocks: [block(), block({ id: 'b2' })] });
    expect(r.at).toBe(atLocal(19));
    expect(r.title).toBe('2 blocks unticked');
  });

  it('says nothing when the day is already clear', () => {
    const done = [block({ completed: true })];
    expect(build({ closeOut: true }, { blocks: done })).toEqual([]);
  });
});

describe('nothing fires about the past', () => {
  it('drops anything already due, so re-sending at 3pm queues no morning cue', () => {
    const out = build(
      { plan: true, planAt: 8 * 60, closeOut: true },
      { nowSeconds: atLocal(15), blocks: [block()] }
    );
    expect(out.map((r) => r.id)).toEqual([`${DATE}:closeout`]);
  });

  it('returns them in time order', () => {
    const out = build(
      { plan: true, planAt: 8 * 60, checks: true, checkAt: 20 * 60, closeOut: true },
      { blocks: [block({ remind: true })], checkmarks: [{ label: 'X', done: false }] }
    );
    const times = out.map((r) => r.at);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('gives every reminder a stable id, so a re-send cannot double-fire', () => {
    const opts = { blocks: [block({ remind: true })], checkmarks: [{ label: 'X', done: false }] };
    const a = build({ plan: true, checks: true, blocks: true, closeOut: true }, opts);
    const b = build({ plan: true, checks: true, blocks: true, closeOut: true }, opts);
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
  });
});

describe('the days ahead', () => {
  const ahead = (over: Partial<Parameters<typeof upcomingReminders>[0]> = {}) =>
    upcomingReminders({
      today: DATE,
      notify: { ...DEFAULT_NOTIFY, plan: true, planAt: 8 * 60 + 30 },
      blocksFor: () => [],
      checkmarksFor: () => [],
      workingEnd: 19 * 60,
      nowSeconds: atLocal(22),
      ...over,
    });

  it('has tomorrow morning queued the night before', () => {
    // The window may be hidden all night, so nothing can be left for midnight to do.
    const [first] = ahead();
    expect(first.id).toBe('2026-08-05:plan');
    expect(first.at).toBe(atLocal(24 + 8, 30));
  });

  it('covers the week without repeating an id', () => {
    const ids = ahead({ nowSeconds: atLocal(6) }).map((r) => r.id);
    expect(ids).toHaveLength(REMINDER_DAYS);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reads each day from its own plan', () => {
    const ids = ahead({ blocksFor: (d) => (d === '2026-08-05' ? [block()] : []) }).map((r) => r.id);
    expect(ids).not.toContain('2026-08-05:plan');
    expect(ids).toContain('2026-08-06:plan');
  });

  it('stays inside the limit the scheduler accepts, keeping the soonest', () => {
    const many = Array.from({ length: 60 }, (_, i) => block({ id: `b${i}`, remind: true }));
    const out = ahead({
      notify: { ...DEFAULT_NOTIFY, blocks: true },
      blocksFor: () => many,
      nowSeconds: atLocal(6),
    });
    expect(out).toHaveLength(200);
    expect(out[0].id.startsWith(DATE)).toBe(true);
  });

  it('keeps clock time on a day the clocks change', () => {
    for (const [y, m, d] of [[2026, 3, 8], [2026, 11, 1]]) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const [r] = build({ plan: true, planAt: 510 }, { date, nowSeconds: 0 });
      const when = new Date(r.at * 1000);
      expect([when.getHours(), when.getMinutes()]).toEqual([8, 30]);
    }
  });

  it('judges a checkmark by its own day, not yesterday', () => {
    const habits: HabitStore = {
      templates: [{
        id: 'w', label: 'Water', category: 'other', duration: 5, priority: 'normal' as const,
        rule: { kind: 'daily' as const }, active: true, createdOn: '2026-01-01', checkmark: true,
      }],
      completions: [{ templateId: 'w', date: '2026-08-03', minutes: 0, checked: true }],
    };
    const week = { week: '2026-08-03', goals: [], credits: [] };
    expect(checkmarksForDay('2026-08-03', habits, week)).toEqual([{ label: 'Water', done: true }]);
    expect(checkmarksForDay(DATE, habits, week)).toEqual([{ label: 'Water', done: false }]);
  });
});
