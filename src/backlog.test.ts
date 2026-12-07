import { describe, it, expect } from 'vitest';
import {
  byUrgency, describeDue, describeWaiting, orderForScheduler, pressingCount,
  standingFor, STALE_DAYS, urgencyOf,
} from './backlog';
import type { Task } from './types';

const TODAY = '2026-08-04';
let seq = 0;
const task = (over: Partial<Task> = {}): Task => ({
  id: `t${seq++}`, title: 'Send Film Photos', duration: 60,
  category: 'deep', priority: 'normal', ...over,
});

describe('urgency', () => {
  it('reads a deadline against today', () => {
    expect(standingFor(task({ due: '2026-08-02' }), TODAY).urgency).toBe('overdue');
    expect(standingFor(task({ due: TODAY }), TODAY).urgency).toBe('today');
    expect(standingFor(task({ due: '2026-08-06' }), TODAY).urgency).toBe('soon');
    expect(standingFor(task({ due: '2026-09-01' }), TODAY).urgency).toBe('later');
  });

  it('is none when there is no deadline, not "later"', () => {
    // Undated is a different state from distant, and the queue orders on that.
    expect(standingFor(task(), TODAY).urgency).toBe('none');
    expect(urgencyOf(null)).toBe('none');
  });

  it('counts days late as a negative', () => {
    expect(standingFor(task({ due: '2026-08-01' }), TODAY).dueIn).toBe(-3);
  });
});

describe('how long it has waited', () => {
  it('measures from when it entered the queue', () => {
    expect(standingFor(task({ addedOn: '2026-07-14' }), TODAY).waiting).toBe(21);
  });

  it('is UNKNOWN rather than new for a task from before the field existed', () => {
    // Treating absence as "added today" would make old work suddenly look fresh.
    const s = standingFor(task(), TODAY);
    expect(s.waiting).toBeNull();
    expect(s.stale).toBe(false);
  });

  it('never reports a negative wait for a task added in the future', () => {
    expect(standingFor(task({ addedOn: '2026-09-01' }), TODAY).waiting).toBe(0);
  });

  it('goes stale AT the threshold, not before it', () => {
    const at = (d: string) => standingFor(task({ addedOn: d }), TODAY).stale;
    expect(at('2026-07-22')).toBe(false);  // 13 days — one short
    expect(at('2026-07-21')).toBe(true);   // 14 days — the threshold
    expect(at('2026-07-01')).toBe(true);   // well past
    expect(at('2026-08-01')).toBe(false);  // 3 days
  });
});

describe('the queue order', () => {
  it('puts the most pressing first and undated last', () => {
    const tasks = [
      task({ id: 'none' }),
      task({ id: 'later', due: '2026-09-01' }),
      task({ id: 'overdue', due: '2026-08-01' }),
      task({ id: 'today', due: TODAY }),
      task({ id: 'soon', due: '2026-08-05' }),
    ];
    expect(byUrgency(tasks, TODAY).map((s) => s.task.id))
      .toEqual(['overdue', 'today', 'soon', 'later', 'none']);
  });

  it('puts the nearer deadline first within a rank', () => {
    const tasks = [
      task({ id: 'b', due: '2026-09-10' }),
      task({ id: 'a', due: '2026-09-01' }),
    ];
    expect(byUrgency(tasks, TODAY).map((s) => s.task.id)).toEqual(['a', 'b']);
  });

  it('is STABLE among undated tasks, keeping the order they were typed', () => {
    // Shuffling the queue every render would be noise, and entry order is itself
    // information about what you were thinking.
    const tasks = [task({ id: 'x' }), task({ id: 'y' }), task({ id: 'z' })];
    expect(byUrgency(tasks, TODAY).map((s) => s.task.id)).toEqual(['x', 'y', 'z']);
  });

  it('orders the scheduler input without touching its rules', () => {
    const tasks = [task({ id: 'none' }), task({ id: 'due', due: TODAY })];
    expect(orderForScheduler(tasks, TODAY).map((t) => t.id)).toEqual(['due', 'none']);
  });
});

describe('what it says', () => {
  it('describes a deadline in plain words', () => {
    expect(describeDue(0)).toBe('due today');
    expect(describeDue(1)).toBe('due tomorrow');
    expect(describeDue(5)).toBe('due in 5 days');
    expect(describeDue(-1)).toBe('1 day late');
    expect(describeDue(-3)).toBe('3 days late');
    expect(describeDue(null)).toBe('');
  });

  it('mentions waiting only once it is worth mentioning', () => {
    expect(describeWaiting(3)).toBe('');
    expect(describeWaiting(null)).toBe('');
    expect(describeWaiting(STALE_DAYS)).toBe(`waiting ${STALE_DAYS} days`);
  });

  it('counts what is pressing, and nothing else', () => {
    const tasks = [
      task({ due: '2026-08-01' }), task({ due: TODAY }),
      task({ due: '2026-08-06' }), task(),
    ];
    expect(pressingCount(tasks, TODAY)).toBe(2);
  });
});
