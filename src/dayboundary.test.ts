import { describe, it, expect } from 'vitest';
import { checkDateFor, nextDayBoundary } from './recurrence';
import { minutesTo24h, parse24h, parseEnd24h, toDateKey } from './utils/time';

describe('the next day boundary', () => {
  it('is 4am after midnight, then midnight again', () => {
    const atMidnight = new Date(2026, 11, 8, 0, 0, 2);
    const four = nextDayBoundary(atMidnight);
    expect([four.getDate(), four.getHours()]).toEqual([8, 4]);
    const next = nextDayBoundary(four);
    expect([next.getDate(), next.getHours()]).toEqual([9, 0]);
  });

  it('has checkmarks counting for the new day once it passes', () => {
    const before = new Date(2026, 11, 8, 1, 0);
    expect(checkDateFor(before)).toBe('2026-12-07');
    const after = nextDayBoundary(before);
    expect(checkDateFor(after)).toBe(toDateKey(after));
  });
});

describe('a block ending at midnight', () => {
  it('survives the time field, which has no 24:00', () => {
    expect(parseEnd24h(minutesTo24h(1440 % 1440))).toBe(1440);
    expect(parseEnd24h('18:30')).toBe(1110);
    expect(parse24h('00:00')).toBe(0);
  });
});
