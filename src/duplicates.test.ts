import { describe, it, expect } from 'vitest';
import { findDuplicates } from './duplicates';
import type { RecurringTask, WeeklyGoal } from './types';

const goal = (over: Partial<WeeklyGoal> = {}): WeeklyGoal => ({
  id: 'g1', label: 'Gallon Of Water', category: 'health', targetKind: 'sessions',
  target: 7, sessionMinutes: 10, cadence: 'weekly', active: true, deferrals: 0,
  originWeek: '2026-08-03', ...over,
});

const routine = (over: Partial<RecurringTask> = {}): RecurringTask => ({
  id: 'r1', label: 'Gallon Of Water', category: 'health', duration: 15,
  priority: 'normal', rule: { kind: 'daily' }, createdOn: '2026-08-04',
  active: true, ...over,
});

describe('finding the same thing tracked twice', () => {
  it('spots a goal and a routine with the same name', () => {
    const [dup] = findDuplicates([goal()], [routine()]);
    expect(dup?.name).toBe('Gallon Of Water');
  });

  it('ignores case and surrounding space, as the suggestion chips already do', () => {
    const found = findDuplicates([goal({ label: '  gallon of water ' })], [routine()]);
    expect(found).toHaveLength(1);
  });

  it('reports nothing when the names differ', () => {
    expect(findDuplicates([goal({ label: 'Walk' })], [routine()])).toEqual([]);
  });

  it('ignores a paused routine — that is a decision, not a duplicate', () => {
    expect(findDuplicates([goal()], [routine({ active: false })])).toEqual([]);
  });

  it('ignores a stood-down goal for the same reason', () => {
    expect(findDuplicates([goal({ voided: true })], [routine()])).toEqual([]);
  });

  it('calls 7/week beside a daily routine the same demand said twice', () => {
    expect(findDuplicates([goal({ target: 7 })], [routine()])[0].sameCadence).toBe(true);
  });

  it('does NOT call 3/week beside a daily routine a duplication', () => {
    // A floor and a rhythm are two different questions about one habit, and wanting
    // both is reasonable. Flagging it would be the app arguing with a real choice.
    expect(findDuplicates([goal({ target: 3 })], [routine()])[0].sameCadence).toBe(false);
  });

  it('matches a weekdays routine against a 5/week goal', () => {
    const dup = findDuplicates(
      [goal({ target: 5 })], [routine({ rule: { kind: 'weekdays' } })]
    )[0];
    expect(dup.sameCadence).toBe(true);
  });

  it('matches a pick-days routine against its own count', () => {
    const dup = findDuplicates(
      [goal({ target: 3 })], [routine({ rule: { kind: 'days', days: [1, 3, 5] } })]
    )[0];
    expect(dup.sameCadence).toBe(true);
  });

  it('reports each name once, however many goals share it', () => {
    const found = findDuplicates([goal({ id: 'a' }), goal({ id: 'b' })], [routine()]);
    expect(found).toHaveLength(1);
  });

  it('finds several distinct overlaps', () => {
    const found = findDuplicates(
      [goal({ id: 'a' }), goal({ id: 'b', label: 'Duolingo' })],
      [routine(), routine({ id: 'r2', label: 'Duolingo' })]
    );
    expect(found.map((d) => d.name).sort()).toEqual(['Duolingo', 'Gallon Of Water']);
  });

  it('is quiet when there is nothing to say', () => {
    expect(findDuplicates([], [])).toEqual([]);
    expect(findDuplicates([goal()], [])).toEqual([]);
  });
});
