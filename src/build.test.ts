import { describe, it, expect } from 'vitest';
import { blockToTask, buildDay, rebuildDay } from './build';
import { rulesFor } from './scheduler';
import { DEFAULT_CATEGORIES } from './types';
import type { Block, Task } from './types';

const DATE = '2026-12-07';
const rules = rulesFor(DEFAULT_CATEGORIES);

const block = (id: string, start: number, end: number, over: Partial<Block> = {}): Block => ({
  id, title: id, start, end, category: 'admin', ...over,
});
const task = (id: string, duration: number, over: Partial<Task> = {}): Task => ({
  id, title: id, duration, category: 'admin', priority: 'normal', ...over,
});
const opts = (blocks: Block[], tasks: Task[], from = 540, workingEnd = 1140) => ({
  blocks, tasks, date: DATE, from, workingEnd, rules,
});
const find = (blocks: Block[], id: string) => blocks.find((b) => b.id === id);

describe('building after working hours', () => {
  const day = [block('done', 540, 600, { completed: true, completedAt: 600 }), block('open', 600, 660)];

  it('keeps the whole day and leaves the new task queued, with a reason', () => {
    const r = buildDay(opts(day, [task('late', 30)], 1140));
    expect(r.blocks).toEqual(day);
    expect(r.tasks.map((t) => t.id)).toEqual(['late']);
    expect(r.reasons.late).toMatch(/No working hours left/);
  });

  it('still honours a fixed time in the evening', () => {
    const r = buildDay(opts(day, [task('dinner', 60, { fixedTime: 1200 })], 1140));
    expect(find(r.blocks, 'dinner')).toMatchObject({ start: 1200, end: 1260 });
    expect(r.tasks).toEqual([]);
  });
});

describe('pinned and completed blocks never move', () => {
  const pinned = block('call', 840, 900, { pinned: true });
  const done = block('done', 540, 600, { completed: true, completedAt: 595 });

  it('a rebuild leaves both exactly as they were', () => {
    const r = rebuildDay(opts([done, pinned, block('loose', 600, 660)], [], 720));
    expect(find(r.blocks, 'call')).toEqual(pinned);
    expect(find(r.blocks, 'done')).toEqual(done);
    expect(find(r.blocks, 'loose')!.start).toBeGreaterThanOrEqual(720);
  });

  it('a clashing fixed-time task waits instead of displacing them', () => {
    const r = buildDay(opts([done, pinned], [task('clash', 60, { fixedTime: 840 })]));
    expect(find(r.blocks, 'call')).toEqual(pinned);
    expect(r.tasks.map((t) => t.id)).toEqual(['clash']);
    expect(r.reasons.clash).toContain('call');
  });

  it('an ordinary block still gives way to a fixed time', () => {
    const r = buildDay(opts([block('loose', 840, 900)], [task('meet', 60, { fixedTime: 840 })]));
    expect(find(r.blocks, 'meet')!.start).toBe(840);
    expect(find(r.blocks, 'loose')!.start).not.toBe(840);
  });
});

describe('what does not fit', () => {
  it('stays in the queue', () => {
    const r = buildDay(opts([], [task('fits', 60), task('huge', 900)]));
    expect(find(r.blocks, 'fits')).toBeDefined();
    expect(r.tasks).toEqual([task('huge', 900)]);
  });

  it('comes back whole when no piece of a split task was placed', () => {
    const long = task('edit', 180, { category: 'deep' });
    const r = buildDay(opts([block('all', 540, 1140, { pinned: true })], [long]));
    expect(r.tasks).toEqual([long]);
    expect(r.reasons.edit).toBeTruthy();
  });

  it('refuses a fixed time that runs past midnight', () => {
    const r = buildDay(opts([], [task('late', 120, { fixedTime: 1380 })]));
    expect(r.tasks.map((t) => t.id)).toEqual(['late']);
    expect(r.reasons.late).toMatch(/past midnight/);
  });
});

describe('what a task carries', () => {
  const full = {
    due: DATE, addedOn: '2026-12-01', priority: 'high' as const, notes: 'link',
    remind: true, moves: 2, goalId: 'g', templateId: 't',
  };

  it('survives task to block to task', () => {
    const r = buildDay(opts([], [task('a', 60, full)]));
    expect(find(r.blocks, 'a')).toMatchObject(full);
    expect(blockToTask(find(r.blocks, 'a')!)).toMatchObject(full);
  });

  it('survives a rebuild, and every piece of a split task has it', () => {
    const r = rebuildDay(opts([block('a', 540, 720, { ...full, category: 'deep' })], []));
    const pieces = r.blocks.filter((b) => b.id.startsWith('a-c'));
    expect(pieces).toHaveLength(2);
    for (const p of pieces) expect(p).toMatchObject(full);
  });
});

describe('a task due by this day', () => {
  it('gets its place before longer work with no deadline', () => {
    const r = buildDay(opts([], [task('someday', 120), task('due', 60, { due: DATE })], 540, 675));
    expect(find(r.blocks, 'due')).toBeDefined();
    expect(r.tasks.map((t) => t.id)).toEqual(['someday']);
  });

  it('does not jump the queue when it is due later', () => {
    const r = buildDay(opts([], [task('long', 120), task('later', 60, { due: '2026-12-20' })]));
    expect(find(r.blocks, 'long')!.start).toBeLessThan(find(r.blocks, 'later')!.start);
  });
});

describe('over thousands of random days', () => {
  it('loses nothing, moves nothing held, and never overlaps', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const cats = ['deep', 'admin', 'break', 'other'];

    for (let k = 0; k < 4000; k++) {
      let at = 480;
      const blocks = Array.from({ length: int(0, 6) }, (_, i) => {
        at += int(0, 6) * 5;
        const b = block(`b${i}`, at, at + int(3, 30) * 5, {
          category: cats[int(0, 3)],
          ...(rnd() < 0.2 ? { pinned: true } : rnd() < 0.2 ? { completed: true } : {}),
        });
        at = b.end;
        return b;
      }).filter((b) => b.end <= 1440);
      const tasks = Array.from({ length: int(1, 7) }, (_, i) =>
        task(`t${i}`, int(1, 50) * 5, {
          category: cats[int(0, 3)],
          priority: rnd() < 0.3 ? 'high' : 'normal',
          ...(rnd() < 0.25 ? { fixedTime: int(96, 285) * 5 } : {}),
          ...(rnd() < 0.2 ? { due: DATE } : {}),
        })
      );
      const o = opts(blocks, tasks, rnd() < 0.2 ? 1140 : int(108, 220) * 5);
      const minutes = (bs: Block[]) => bs.filter((b) => !b.auto).reduce((n, b) => n + b.end - b.start, 0);
      const queued = (ts: Task[]) => ts.reduce((n, t) => n + t.duration, 0);

      for (const r of [buildDay(o), rebuildDay(o)]) {
        expect(minutes(r.blocks) + queued(r.tasks)).toBe(minutes(blocks) + queued(tasks));
        for (const b of blocks.filter((x) => x.pinned || x.completed)) {
          expect(find(r.blocks, b.id)).toEqual(b);
        }
        for (const t of r.tasks) expect(r.reasons[t.id]).toBeTruthy();
        const sorted = [...r.blocks].sort((a, b) => a.start - b.start);
        sorted.forEach((b, i) => {
          expect(b.end).toBeLessThanOrEqual(1440);
          if (i > 0) expect(b.start).toBeGreaterThanOrEqual(sorted[i - 1].end);
        });
      }
    }
  });
});
