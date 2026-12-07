import { describe, it, expect } from 'vitest';
import {
  ADJACENCY_TOLERANCE,
  isImmovable,
  reflowInsert,
  reflowPlace,
  reflowRemove,
  DAY_END,
} from './reflow';
import type { Block } from './types';

// The working day's end, passed as `workingEnd`. Distinct from reflow's DAY_END,
// which is the midnight ceiling — spill past this is allowed and narrated, spill past
// midnight is refused.
const WORKING_END = 19 * 60; // 1140

const b = (
  id: string,
  start: number,
  end: number,
  over: Partial<Block> = {}
): Block => ({ id, title: id, start, end, category: 'other', ...over });

/** Compact readable snapshot: "id:start-end" in schedule order. */
const shape = (blocks: Block[]) =>
  [...blocks].sort((x, y) => x.start - y.start).map((x) => `${x.id}:${x.start}-${x.end}`);

const at = (blocks: Block[], id: string) => blocks.find((x) => x.id === id)!;

// ---------------------------------------------------------------------------

describe('isImmovable', () => {
  it('protects completed and pinned work, nothing else', () => {
    expect(isImmovable(b('a', 0, 60))).toBe(false);
    expect(isImmovable(b('a', 0, 60, { completed: true }))).toBe(true);
    expect(isImmovable(b('a', 0, 60, { pinned: true }))).toBe(true);
    // Auto blocks deliberately DO reflow — you cannot grab a break, but
    // inserting work above one should carry it along.
    expect(isImmovable(b('a', 0, 60, { auto: true }))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('reflowPlace — making room', () => {
  it('pushes a colliding block down by the minimum that clears it', () => {
    const day = [b('move', 480, 540), b('x', 600, 660)];
    // Drop `move` onto `x`.
    const r = reflowPlace(day, 'move', 600, 660, WORKING_END);
    expect(r.ok).toBe(true);
    expect(shape(r.blocks)).toEqual(['move:600-660', 'x:660-720']);
    expect(r.movedIds).toEqual(['x']);
  });

  it('moves nothing when the destination already has room', () => {
    // A 45-minute block into a 60-minute gap: existing breathing room survives.
    const day = [b('move', 480, 525), b('x', 600, 660), b('y', 720, 780)];
    const r = reflowPlace(day, 'move', 660, 705, WORKING_END);
    expect(r.ok).toBe(true);
    expect(r.movedIds).toEqual([]);
    expect(shape(r.blocks)).toEqual(['x:600-660', 'move:660-705', 'y:720-780']);
  });

  it('cascades down a back-to-back chain', () => {
    const day = [b('move', 900, 960), b('x', 600, 660), b('y', 660, 720)];
    const r = reflowPlace(day, 'move', 600, 660, WORKING_END);
    expect(r.ok).toBe(true);
    expect(shape(r.blocks)).toEqual(['move:600-660', 'x:660-720', 'y:720-780']);
    expect(r.movedIds.sort()).toEqual(['x', 'y']);
  });

  it('stops cascading as soon as there is room', () => {
    // x gets pushed 30 min into the gap before y; y never needs to move.
    const day = [b('move', 900, 960), b('x', 600, 660), b('y', 780, 840)];
    const r = reflowPlace(day, 'move', 630, 690, WORKING_END);
    expect(r.ok).toBe(true);
    expect(at(r.blocks, 'x')).toMatchObject({ start: 690, end: 750 });
    expect(at(r.blocks, 'y')).toMatchObject({ start: 780, end: 840 });
    expect(r.movedIds).toEqual(['x']);
  });

  it('pushes a partial overlap only as far as the overlap', () => {
    const day = [b('move', 900, 960), b('x', 600, 660)];
    // Overlaps x's first 30 minutes.
    const r = reflowPlace(day, 'move', 570, 630, WORKING_END);
    expect(at(r.blocks, 'x')).toMatchObject({ start: 630, end: 690 });
  });
});

describe('reflowPlace — closing the vacated slot', () => {
  it('slides an adjacent run up to fill the hole', () => {
    const day = [b('move', 480, 540), b('x', 540, 600), b('y', 600, 660)];
    // Move the first block far away; the run behind it compacts by 60.
    const r = reflowPlace(day, 'move', 900, 960, WORKING_END);
    expect(r.ok).toBe(true);
    expect(shape(r.blocks)).toEqual(['x:480-540', 'y:540-600', 'move:900-960']);
  });

  // The rule that matters most. A naive "pull everything after it upward" would
  // drag an afternoon meeting into the morning.
  it('does NOT pull up a block separated by real empty time', () => {
    const day = [b('move', 480, 540), b('meeting', 840, 900)];
    const r = reflowPlace(day, 'move', 1000, 1060, WORKING_END);
    expect(r.ok).toBe(true);
    expect(at(r.blocks, 'meeting')).toMatchObject({ start: 840, end: 900 });
  });

  it('closes only up to the end of the run', () => {
    const day = [
      b('move', 480, 540),
      b('x', 540, 600), // adjacent — slides up
      b('far', 800, 860), // real gap — stays
    ];
    const r = reflowPlace(day, 'move', 1000, 1040, WORKING_END);
    expect(shape(r.blocks)).toEqual(['x:480-540', 'far:800-860', 'move:1000-1040']);
  });

  it('treats a gap within the snap tolerance as part of the run', () => {
    const day = [b('move', 480, 540), b('x', 540 + ADJACENCY_TOLERANCE, 600)];
    const r = reflowPlace(day, 'move', 1000, 1060, WORKING_END);
    expect(at(r.blocks, 'x').start).toBeLessThan(545);
  });

  it('does not slide a completed block up into the hole', () => {
    const day = [b('move', 480, 540), b('done', 540, 600, { completed: true })];
    const r = reflowPlace(day, 'move', 900, 960, WORKING_END);
    expect(at(r.blocks, 'done')).toMatchObject({ start: 540, end: 600 });
  });

  it('leaves the day alone when the block did not actually move', () => {
    const day = [b('a', 480, 540), b('x', 540, 600)];
    const r = reflowPlace(day, 'a', 480, 540, WORKING_END);
    expect(shape(r.blocks)).toEqual(['a:480-540', 'x:540-600']);
    expect(r.movedIds).toEqual([]);
  });

  it('compacts behind a shrink', () => {
    const day = [b('a', 480, 600), b('x', 600, 660)];
    // Resize `a` from 120 to 60 minutes; the run closes up behind it.
    const r = reflowPlace(day, 'a', 480, 540, WORKING_END);
    expect(shape(r.blocks)).toEqual(['a:480-540', 'x:540-600']);
  });

  it('pushes down when a block is extended', () => {
    const day = [b('a', 480, 540), b('x', 540, 600)];
    const r = reflowPlace(day, 'a', 480, 600, WORKING_END);
    expect(shape(r.blocks)).toEqual(['a:480-600', 'x:600-660']);
  });
});

describe('reflowPlace — immovable work', () => {
  it('refuses when a completed block holds the destination', () => {
    const day = [b('move', 900, 960), b('done', 600, 660, { completed: true })];
    const r = reflowPlace(day, 'move', 600, 660, WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('done');
    expect(r.message).toContain('“done”');
    expect(shape(r.blocks)).toEqual(shape(day)); // unchanged
  });

  it('refuses when a pinned block holds the destination, and names it', () => {
    const day = [b('move', 900, 960), b('Client call', 600, 660, { pinned: true })];
    const r = reflowPlace(day, 'move', 620, 680, WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.message).toBe('Can’t make room there — “Client call” is pinned.');
  });

  it('steps over an immovable further down the chain instead of refusing', () => {
    const day = [
      b('move', 900, 960),
      b('x', 600, 660),
      b('pinned', 660, 720, { pinned: true }),
    ];
    // Inserting at 600 pushes x down, but x cannot displace the pinned block —
    // so x lands after it and the move still succeeds.
    const r = reflowPlace(day, 'move', 600, 660, WORKING_END);
    expect(r.ok).toBe(true);
    expect(at(r.blocks, 'pinned')).toMatchObject({ start: 660, end: 720 });
    expect(at(r.blocks, 'x').start).toBeGreaterThanOrEqual(720);
  });

  it('lets you deliberately drag a pinned block yourself', () => {
    // Pinning resists being *pushed*; it does not lock the block against an
    // explicit drag.
    const day = [b('p', 480, 540, { pinned: true })];
    const r = reflowPlace(day, 'p', 900, 960, WORKING_END);
    expect(r.ok).toBe(true);
    expect(at(r.blocks, 'p')).toMatchObject({ start: 900, end: 960 });
  });
});

describe('reflowPlace — spilling past the working day', () => {
  it('allows the spill and reports how far', () => {
    const day = [b('move', 480, 540), b('x', WORKING_END - 60, WORKING_END)];
    const r = reflowPlace(day, 'move', WORKING_END - 60, WORKING_END, WORKING_END);
    expect(r.ok).toBe(true);
    expect(r.spillMinutes).toBe(60);
    expect(at(r.blocks, 'x').end).toBe(WORKING_END + 60);
  });

  it('reports no spill when everything still fits', () => {
    const day = [b('move', 480, 540), b('x', 600, 660)];
    const r = reflowPlace(day, 'move', 600, 660, WORKING_END);
    expect(r.spillMinutes).toBe(0);
  });
});

describe('reflowPlace — validation', () => {
  it('refuses a zero-length or inverted placement', () => {
    const day = [b('a', 480, 540)];
    expect(reflowPlace(day, 'a', 500, 500, WORKING_END).ok).toBe(false);
    expect(reflowPlace(day, 'a', 540, 480, WORKING_END).ok).toBe(false);
  });

  it('is a no-op for an unknown id', () => {
    const day = [b('a', 480, 540)];
    const r = reflowPlace(day, 'nope', 600, 660, WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.blocks).toBe(day);
  });
});

// ---------------------------------------------------------------------------

describe('reflowInsert — a block arriving from another day', () => {
  it('makes room without compacting anything', () => {
    const day = [b('x', 600, 660)];
    const r = reflowInsert(day, b('in', 600, 690), WORKING_END);
    expect(r.ok).toBe(true);
    expect(shape(r.blocks)).toEqual(['in:600-690', 'x:690-750']);
  });

  it('lands cleanly in a free slot', () => {
    const day = [b('x', 600, 660)];
    const r = reflowInsert(day, b('in', 700, 760), WORKING_END);
    expect(r.movedIds).toEqual([]);
    expect(shape(r.blocks)).toEqual(['x:600-660', 'in:700-760']);
  });

  it('refuses when an immovable holds the landing slot', () => {
    const day = [b('done', 600, 660, { completed: true })];
    const r = reflowInsert(day, b('in', 610, 670), WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.blocks).toBe(day);
  });
});

describe('reflowRemove — the day a block left', () => {
  it('closes the hole for the run behind it', () => {
    const day = [b('gone', 480, 540), b('x', 540, 600), b('y', 600, 660)];
    const r = reflowRemove(day, 'gone', WORKING_END);
    expect(shape(r.blocks)).toEqual(['x:480-540', 'y:540-600']);
  });

  it('leaves distant blocks where they were', () => {
    const day = [b('gone', 480, 540), b('meeting', 840, 900)];
    const r = reflowRemove(day, 'gone', WORKING_END);
    expect(shape(r.blocks)).toEqual(['meeting:840-900']);
  });

  it('is a no-op for an unknown id', () => {
    const day = [b('a', 480, 540)];
    expect(reflowRemove(day, 'nope', WORKING_END).blocks).toBe(day);
  });
});

// ---------------------------------------------------------------------------

describe('reflow — invariants', () => {
  const overlapping = (blocks: Block[]) => {
    const s = [...blocks].sort((x, y) => x.start - y.start);
    for (let i = 1; i < s.length; i++) {
      if (s[i].start < s[i - 1].end) return `${s[i - 1].id} / ${s[i].id}`;
    }
    return null;
  };

  it('never produces overlapping blocks across a spread of placements', () => {
    const day = [
      b('a', 480, 540),
      b('bb', 540, 600),
      b('c', 600, 690),
      b('d', 780, 840),
      b('done', 900, 960, { completed: true }),
      b('pin', 1000, 1040, { pinned: true }),
    ];
    for (let start = 460; start <= 1080; start += 5) {
      const r = reflowPlace(day, 'c', start, start + 90, WORKING_END);
      if (!r.ok) continue;
      expect(overlapping(r.blocks)).toBeNull();
      expect(r.blocks).toHaveLength(day.length);
    }
  });

  it('preserves every block and its duration', () => {
    const day = [b('a', 480, 540), b('bb', 540, 660), b('c', 700, 760)];
    const r = reflowPlace(day, 'a', 700, 760, WORKING_END);
    expect(r.blocks.map((x) => x.id).sort()).toEqual(['a', 'bb', 'c']);
    for (const original of day) {
      const now = at(r.blocks, original.id);
      expect(now.end - now.start).toBe(original.end - original.start);
    }
  });

  it('is idempotent — placing a block where it already is changes nothing', () => {
    const day = [b('a', 480, 540), b('bb', 540, 600)];
    const once = reflowPlace(day, 'a', 600, 660, WORKING_END);
    const twice = reflowPlace(once.blocks, 'a', 600, 660, WORKING_END);
    expect(shape(twice.blocks)).toEqual(shape(once.blocks));
  });
});

describe('the midnight ceiling', () => {
  it('refuses a block placed past midnight outright', () => {
    const day = [b('a', 480, 540)];
    const r = reflowPlace(day, 'a', 1400, 1500, WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/past midnight/i);
    expect(shape(r.blocks)).toEqual(shape(day));
  });

  it('allows a block ending exactly at midnight', () => {
    // 1440 IS midnight, and the day is over. Off-by-one here would cost a real slot.
    const day = [b('a', 480, 540)];
    const r = reflowPlace(day, 'a', DAY_END - 60, DAY_END, WORKING_END);
    expect(r.ok).toBe(true);
    expect(at(r.blocks, 'a').end).toBe(DAY_END);
  });

  it('refuses when the cascade would push the tail past midnight', () => {
    // The reported repro, in miniature: a full evening, then something inserted above it.
    // Before the ceiling the tail was pushed past 1440 and the grid drew a second
    // afternoon underneath the first.
    const day = [
      b('one', 1260, 1320), // 21:00
      b('two', 1320, 1380), // 22:00
      b('three', 1380, 1440), // 23:00 — ends exactly at midnight
    ];
    const incoming = b('new', 1260, 1350); // 90 minutes at 21:00
    const r = reflowInsert(day, incoming, WORKING_END);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/past midnight/i);
    // And it names the block that ran out of room. That is "two", not the last one:
    // "one" is displaced to 21:30 and still fits, and "two" is the first that cannot.
    expect(r.message).toMatch(/two/);
    expect(shape(r.blocks)).toEqual(shape(day));
  });

  it('still allows a cascade that fits before midnight', () => {
    const day = [b('one', 1260, 1320), b('two', 1320, 1380)];
    const r = reflowInsert(day, b('new', 1260, 1320), WORKING_END);
    expect(r.ok).toBe(true);
    // Everything moved down by an hour and the last block ends at midnight exactly.
    expect(at(r.blocks, 'two').end).toBe(DAY_END);
  });

  it('never produces a block ending past midnight from any accepted move', () => {
    // The invariant, stated once: whatever comes back ok is inside the day.
    const day = [
      b('a', 1200, 1260),
      b('bb', 1260, 1320),
      b('c', 1320, 1380),
      b('d', 1380, 1440),
    ];
    for (let start = 1100; start <= 1440; start += 20) {
      const r = reflowPlace(day, 'a', start, start + 60, WORKING_END);
      if (!r.ok) continue;
      for (const block of r.blocks) {
        expect(block.end).toBeLessThanOrEqual(DAY_END);
        expect(block.start).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('spill past working hours is still allowed — only midnight is a wall', () => {
    // The distinction that matters: the app deliberately narrates working-hour spill.
    const day = [b('a', WORKING_END - 60, WORKING_END)];
    const r = reflowPlace(day, 'a', WORKING_END, WORKING_END + 60, WORKING_END);
    expect(r.ok).toBe(true);
    expect(r.spillMinutes).toBe(60);
  });
});

describe('closing up around what was pushed into the hole', () => {
  const b = (id: string, start: number, end: number, over: Partial<Block> = {}): Block => ({
    id, title: id, start, end, category: 'deep', ...over,
  });

  it('swaps two entries when one is dragged up a place, leaving the next alone', () => {
    const out = reflowPlace([b('x', 480, 540), b('a', 540, 600), b('n', 600, 660)], 'a', 480, 540, 1140);
    expect(out.blocks.map((q) => [q.id, q.start])).toEqual([['a', 480], ['x', 540], ['n', 600]]);
  });

  it('never overlaps, whatever is dragged where', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    for (let k = 0; k < 20000; k++) {
      let at = 480;
      const day = Array.from({ length: int(2, 7) }, (_, i) => {
        at += rnd() < 0.6 ? 0 : int(1, 12) * 5;
        const x = b(`b${i}`, at, at + int(1, 18) * 5, rnd() < 0.2 ? { pinned: true } : {});
        at = x.end;
        return x;
      });
      const t = day[int(0, day.length - 1)];
      const start = int(90, 230) * 5;
      const swap = rnd() < 0.5;
      const length = swap ? t.end - t.start : int(1, 18) * 5;
      const out = reflowPlace(day, t.id, start, start + length, 1140, swap);
      if (!out.ok) continue;
      out.blocks.forEach((q, i) => {
        if (i > 0) expect(q.start).toBeGreaterThanOrEqual(out.blocks[i - 1].end);
      });
    }
  });
});

describe('dragging down onto the next entry', () => {
  const b = (id: string, start: number, end: number, over: Partial<Block> = {}): Block => ({
    id, title: id, start, end, category: 'deep', ...over,
  });
  const drag = (day: Block[], id: string, start: number) => {
    const t = day.find((x) => x.id === id)!;
    return reflowPlace(day, id, start, start + t.end - t.start, 1140, true);
  };
  const at = (blocks: Block[]) => blocks.map((x) => [x.id, x.start, x.end]);

  it('swaps the two and leaves the rest alone', () => {
    const out = drag([b('a', 540, 600), b('n', 600, 660), b('c', 660, 720)], 'a', 600);
    expect(at(out.blocks)).toEqual([['n', 540, 600], ['a', 600, 660], ['c', 660, 720]]);
    expect(out.movedIds).toEqual(['n']);
  });

  it('leaves no gap when the two are different lengths', () => {
    const shorter = drag([b('a', 540, 600), b('n', 600, 630), b('c', 630, 690)], 'a', 600);
    expect(at(shorter.blocks)).toEqual([['n', 540, 570], ['a', 570, 630], ['c', 630, 690]]);
    const longer = drag([b('a', 540, 600), b('n', 600, 690), b('c', 690, 750)], 'a', 610);
    expect(at(longer.blocks)).toEqual([['n', 540, 630], ['a', 630, 690], ['c', 690, 750]]);
  });

  it('passes several at once', () => {
    const out = drag([b('a', 540, 600), b('n', 600, 660), b('c', 660, 720)], 'a', 660);
    expect(out.blocks.map((x) => x.id)).toEqual(['n', 'c', 'a']);
    expect(out.blocks[2].end).toBe(720);
  });

  it('a small nudge later is still a nudge, not a swap', () => {
    const out = drag([b('a', 540, 600), b('n', 600, 660)], 'a', 555);
    expect(at(out.blocks)).toEqual([['a', 555, 615], ['n', 615, 675]]);
  });

  it('lands exactly where dropped in open time', () => {
    const out = drag([b('a', 540, 600), b('n', 600, 660)], 'a', 900);
    expect(out.blocks.find((x) => x.id === 'a')!.start).toBe(900);
  });

  it('never swaps with a pinned entry, and never shifts a pinned one you drag', () => {
    expect(drag([b('a', 540, 600), b('p', 600, 660, { pinned: true })], 'a', 600).ok).toBe(false);
    const own = drag([b('a', 540, 600, { pinned: true }), b('n', 600, 690)], 'a', 610);
    expect(own.blocks.find((x) => x.id === 'a')!.start).toBe(610);
  });

  it('a typed time is honoured exactly', () => {
    const out = reflowPlace([b('a', 540, 600), b('n', 600, 690)], 'a', 610, 670, 1140);
    expect(out.blocks.find((x) => x.id === 'a')!.start).toBe(610);
  });
});
