import type { RecurringCompletion, WeekRecord } from './types';
import type { DayModifiers } from './progress';
import type { ShopState } from './shop';
import { boostFor } from './shop';
import { characterOf } from './characters';
import { checksOn } from './recurrence';
import { goalChecksOn } from './goals';

/**
 * Everything outside a day's blocks that changes its score, for ANY day.
 *
 * One function because two callers need the same answer: the live reconcile, which only
 * looks at days in memory, and repair, which looks at every stored day. Repair used to
 * borrow the live map and fall back to "no modifiers" for days it did not hold, so every
 * older boosted, characterful or ticked day looked like drift, and applying the repair
 * took honestly earned XP away.
 */
export function modifiersForDay(
  date: string,
  shop: ShopState,
  week: WeekRecord | undefined,
  completions: RecurringCompletion[]
): DayModifiers {
  return {
    boost: boostFor(shop, date),
    character: characterOf(week),
    // Both kinds of tick, from the two logs that hold them. Read here rather than held
    // separately so a check reconciles exactly like every other completion: the day is
    // re-reckoned and the DIFFERENCE applied.
    checks: checksOn(completions, date) + goalChecksOn(week?.credits ?? [], date),
  };
}
