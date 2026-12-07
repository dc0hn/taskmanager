import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Sparkles, X } from 'lucide-react';
import type { CategoryDef } from '../types';
import type { UsualItem } from '../usual';
import { colorsFor } from '../utils/color';
import { formatDuration } from '../utils/time';

// ============================================================================
// UsualDayCard — what today would probably hold
//
// Shown only when returning after a real gap to a day with nothing on it. The gap is
// the whole reason it exists: every one of them ended at an empty grid and a blank
// intake, and the cost of restarting was paid before any reward existed to pay for it.
//
// A PROPOSAL, NOT A PLAN. Everything arrives ticked and everything can be unticked, so
// building it is one click and disagreeing with it is one click per item. The app is
// not allowed to be right about your day — only to save you typing.
//
// NO GUILT ANYWHERE. It does not say how long you were away, does not mention a
// streak, and does not describe the gap as anything. Coming back is the behaviour being
// encouraged; making it feel like an apology would be the app arguing against itself.
// ============================================================================

interface Props {
  items: UsualItem[];
  categories: CategoryDef[];
  onBuild: (chosen: UsualItem[]) => void;
  onDismiss: () => void;
}

function UsualDayCard({ items, categories, onBuild, onDismiss }: Props) {
  // Everything starts chosen. The list is short and the common case is "yes, that" —
  // starting empty would make the fast path the one that needs the most clicks.
  //
  // A fresh proposal is a fresh choice, and the caller enforces that with a `key` built
  // from the item ids rather than this resetting itself in an effect. Remounting is the
  // React idiom for "this is now a different thing", and it cannot cascade renders.
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(items.map((i) => i.key)));

  if (items.length === 0) return null;

  const picked = items.filter((i) => chosen.has(i.key));
  const minutes = picked.reduce((sum, i) => sum + i.minutes, 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
      className="px-3.5 py-3 mb-3 rounded"
      style={{ background: 'var(--chassis-2)', border: '1px solid var(--signal-line)' }}
    >
      <div className="flex items-baseline gap-2 flex-wrap mb-1">
        <span className="legend shrink-0">Your usual day</span>
        <span className="font-mono text-nano text-bone-3 tnum">
          {picked.length}/{items.length} · {formatDuration(minutes)}
        </span>
        <div className="flex-1" />
        <button
          onClick={onDismiss}
          aria-label="Dismiss"
          className="grid place-items-center w-6 h-6 rounded-md text-ink-3 hover:text-ink-0 transition-colors shrink-0"
        >
          <X size={12} strokeWidth={2} />
        </button>
      </div>
      <p className="text-[12px] text-ink-3 leading-snug max-w-[46ch] mb-2.5">
        Built from what you actually repeat. Adjust it and build, or start from scratch.
      </p>

      <ul className="flex flex-col gap-1 mb-3">
        {items.map((item) => {
          const on = chosen.has(item.key);
          const cat = categories.find((c) => c.id === item.category);
          const accent = cat?.accent ?? '#6b7488';
          const c = colorsFor(accent);
          return (
            <li key={item.key}>
              <button
                onClick={() =>
                  setChosen((prev) => {
                    const next = new Set(prev);
                    if (next.has(item.key)) next.delete(item.key);
                    else next.add(item.key);
                    return next;
                  })
                }
                aria-pressed={on}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-all"
                style={{
                  background: on ? c.fill : 'transparent',
                  border: `1px solid ${on ? c.line : 'var(--rule-2)'}`,
                }}
              >
                <span
                  className="grid place-items-center rounded-xs shrink-0"
                  style={{
                    width: 13,
                    height: 13,
                    background: on ? accent : 'transparent',
                    boxShadow: on ? 'none' : 'inset 0 0 0 1.5px rgba(245,242,236,0.28)',
                  }}
                >
                  {on && <Check size={9} strokeWidth={3.4} className="text-chassis-0" />}
                </span>
                <span
                  className="text-[12.5px] flex-1 min-w-0 truncate"
                  style={{ color: on ? 'var(--bone-0)' : 'var(--bone-3)' }}
                >
                  {item.title}
                </span>
                {/* Why it is here. A habit says how often; something behind says how
                    far — which is the part that changes day to day and the reason
                    this list is never quite the same twice. */}
                {item.note ? (
                  <span
                    className="font-mono text-nano tnum shrink-0"
                    style={{ color: 'var(--signal)' }}
                    title="Furthest behind this week"
                  >
                    ▲ {item.note.replace(' this week', '')}
                  </span>
                ) : (
                  <span className="font-mono text-nano text-bone-4 tnum shrink-0">
                    ×{item.seen}
                  </span>
                )}
                <span className="font-mono text-nano text-bone-3 tnum shrink-0 w-9 text-right">
                  {formatDuration(item.minutes)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center gap-2 flex-wrap">
        <motion.button
          whileHover={picked.length > 0 ? { scale: 1.02 } : undefined}
          whileTap={picked.length > 0 ? { scale: 0.97 } : undefined}
          onClick={() => picked.length > 0 && onBuild(picked)}
          disabled={picked.length === 0}
          className="btn-primary inline-flex items-center gap-1.5 text-[12.5px] font-semibold px-3 h-8 rounded-lg"
          style={{ opacity: picked.length > 0 ? 1 : 0.4 }}
        >
          <Sparkles size={13} strokeWidth={2.2} />
          Add {picked.length > 0 ? picked.length : ''} to intake
        </motion.button>
        <button
          onClick={onDismiss}
          className="text-[12px] font-medium text-ink-3 hover:text-ink-0 px-2.5 h-8 rounded-lg transition-colors"
        >
          Start from scratch
        </button>
      </div>
    </motion.div>
  );
}

export default memo(UsualDayCard);
