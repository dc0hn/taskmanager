import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  ClipboardCopy,
  Download,
  HardDriveDownload,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { exportAll, importAll, storeUsage } from '../storage';
import type { RepairReport } from '../repair';
import {
  backendAvailable,
  loadSnapshotRecord,
  verifySnapshot,
  restoreFromSnapshot,
  takeSnapshot,
  type SnapshotRecord,
} from '../snapshot';

// ============================================================================
// BackupModal — the escape hatch.
//
// Every plan, streak and week of history lives in one WebKit-managed SQLite file
// with no cloud copy and no undo beyond the app. This produces a single
// self-contained JSON document of it, and takes one back.
//
// Deliberately clipboard-and-textarea rather than a file picker: a download in
// Tauri's WKWebView is unreliable and a native file dialog would mean a new Tauri
// plugin, a capability entry and a permission prompt. Copy-and-paste needs none
// of that and cannot fail silently — which matters most for the feature whose
// whole job is to work on the worst day you have.
// ============================================================================

interface Props {
  open: boolean;
  today: string;
  onClose: () => void;
  onNotify: (message: string) => void;
  /** Recompute every day and report drift. Changes nothing. */
  onInspect: () => RepairReport;
  /** Apply a report that has been shown. */
  onApply: (report: RepairReport) => void;
}

export default function BackupModal({
  open,
  today,
  onClose,
  onNotify,
  onInspect,
  onApply,
}: Props) {
  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [paste, setPaste] = useState('');
  const [replace, setReplace] = useState(false);
  const [copied, setCopied] = useState(false);

  const json = useMemo(
    () => (open ? JSON.stringify(exportAll(today), null, 2) : ''),
    [open, today]
  );

  const stats = useMemo(() => {
    if (!open) return { records: 0, bytes: 0 };
    const doc = exportAll(today);
    return {
      records: Object.keys(doc.records).length,
      bytes: JSON.stringify(doc).length,
    };
  }, [open, today]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard permission can be refused; say so instead of appearing to work.
      onNotify(
        'Copying to the clipboard was blocked. Select the text in the box and copy it manually.'
      );
    }
  }

  function runImport() {
    if (!paste.trim()) {
      onNotify('Paste an Almanac export into the box first.');
      return;
    }
    const result = importAll(paste, replace);
    onNotify(result.message);
    if (result.ok) onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
          <motion.div
            className="absolute inset-0"
            style={{
              background: 'rgba(8, 8, 7, 0.70)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
            }}
            onClick={onClose}
          />
          <motion.div
            initial={{ y: 12, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 8, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="relative raised rounded-xl6 w-full max-w-2xl p-5 shadow-lift"
          >
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="smallcaps text-[9.5px] text-bone-3 mb-1">Your data</p>
                <h3 className="text-[17px] font-semibold text-ink-0">
                  Backup &amp; restore
                </h3>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="grid place-items-center w-7 h-7 rounded-lg text-ink-3 hover:text-ink-0 hover:bg-paper-4 transition-colors"
              >
                <X size={15} strokeWidth={2} />
              </button>
            </div>
            <div className="rule-h mb-4" />

            <div className="segmented mb-3.5">
              <button
                data-active={tab === 'export'}
                onClick={() => setTab('export')}
                className="segmented-item"
              >
                Export
              </button>
              <button
                data-active={tab === 'import'}
                onClick={() => setTab('import')}
                className="segmented-item"
              >
                Import
              </button>
            </div>

            {tab === 'export' ? (
              <>
                <p className="text-[12px] text-ink-3 mb-2.5 leading-relaxed max-w-[70ch]">
                  Everything Almanac knows, as one JSON document — plans, weekly goals,
                  the carryover pile, routines, streaks and categories. Copy it somewhere
                  safe. There is no other copy.
                </p>
                <textarea
                  readOnly
                  value={json}
                  onClick={(e) => e.currentTarget.select()}
                  spellCheck={false}
                  className="input w-full h-56 font-mono text-[10.5px] leading-relaxed px-2.5 py-2 resize-none thin-scroll focus:outline-none"
                />
                <div className="flex items-center justify-between mt-3 gap-3 flex-wrap">
                  <span className="font-mono text-[10.5px] text-bone-3 tnum">
                    {stats.records} records · {(stats.bytes / 1024).toFixed(1)} KB
                  </span>
                  <button
                    onClick={copy}
                    className="btn-primary inline-flex items-center gap-1.5 text-[12.5px] font-semibold px-3.5 py-2 rounded-lg"
                  >
                    {copied ? (
                      <>
                        <Check size={13} strokeWidth={2.6} />
                        Copied
                      </>
                    ) : (
                      <>
                        <ClipboardCopy size={13} strokeWidth={2.2} />
                        Copy all
                      </>
                    )}
                  </button>
                </div>

                <SnapshotRow
                  today={today}
                  onNotify={onNotify}
                  onInspect={onInspect}
                  onApply={onApply}
                />
              </>
            ) : (
              <>
                <p className="text-[12px] text-ink-3 mb-2.5 leading-relaxed max-w-[70ch]">
                  Paste a previously exported document. Records go back through the same
                  validation as a normal read, so a truncated or hand-edited file restores
                  whatever was salvageable rather than breaking the app.
                </p>
                <textarea
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                  placeholder='{ "format": "almanac.export", ... }'
                  spellCheck={false}
                  className="input w-full h-48 font-mono text-[10.5px] leading-relaxed px-2.5 py-2 resize-none thin-scroll focus:outline-none"
                />
                <label className="flex items-start gap-2 mt-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replace}
                    onChange={(e) => setReplace(e.target.checked)}
                    className="mt-[3px]"
                  />
                  <span className="text-[12px] text-ink-2 leading-snug">
                    Replace everything currently here.
                    <span className="text-bone-3">
                      {' '}
                      Leave this off to merge — imported records overwrite matching days
                      and weeks, and anything not in the file is left alone.
                    </span>
                  </span>
                </label>
                {replace && (
                  <p className="text-[11.5px] text-bad mt-2 leading-snug">
                    This deletes every Almanac record on this machine first. Export a copy
                    before you do it.
                  </p>
                )}
                <div className="flex items-center justify-end mt-3.5 gap-2">
                  <button
                    onClick={onClose}
                    className="text-[12px] font-medium text-ink-3 hover:text-ink-0 px-3 py-2 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={runImport}
                    className="btn-primary inline-flex items-center gap-1.5 text-[12.5px] font-semibold px-3.5 py-2 rounded-lg"
                  >
                    <Upload size={13} strokeWidth={2.2} />
                    Import
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * The automatic copy, and where it lives.
 *
 * Shown next to the manual export rather than hidden in settings, because the question
 * this answers — "is anything actually backing this up?" — is the same question the
 * export tab exists for. A snapshot the user cannot confirm is running is not a comfort.
 *
 * The path is displayed in full and selectable. Knowing the file exists is not much use
 * without being able to go and find it.
 */
function SnapshotRow({
  today,
  onNotify,
  onInspect,
  onApply,
}: {
  today: string;
  onNotify: (message: string) => void;
  onInspect: () => RepairReport;
  onApply: (report: RepairReport) => void;
}) {
  const [record, setRecord] = useState<SnapshotRecord>(() => loadSnapshotRecord());
  const [busy, setBusy] = useState<'write' | 'restore' | 'verify' | null>(null);
  // Measured once when the panel opens. It walks every key, so it must never be on a
  // render path — this component only mounts when the modal is shown.
  const [usage] = useState(() => storeUsage());
  /**
   * A repair that has been inspected but not applied.
   *
   * Shown before anything moves, always. A repair that acts before you have seen what
   * it will do is indistinguishable from a bug — and this one moves your lifetime XP.
   */
  const [pending, setPending] = useState<RepairReport | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (!backendAvailable()) {
    return (
      <div className="mt-4 pt-3" style={{ borderTop: '1px solid var(--rule-1)' }}>
        <div className="font-mono text-[10.5px] text-bone-4">
          Automatic snapshots need the desktop app. This is the dev server, which has its
          own separate store.
        </div>
      </div>
    );
  }

  async function run() {
    setBusy('write');
    const outcome = await takeSnapshot(today);
    setRecord(loadSnapshotRecord());
    setBusy(null);
    onNotify(outcome.message);
  }

  async function doRepair() {
    const report = onInspect();
    if (report.drift.length === 0) {
      onNotify(
        `Checked ${report.checked} ${report.checked === 1 ? 'day' : 'days'} — everything matches. Nothing changed.`
      );
      return;
    }
    setPending(report);
  }

  async function doVerify() {
    setBusy('verify');
    const outcome = await verifySnapshot(false);
    setBusy(null);
    onNotify(outcome.message);
  }

  async function doRestore(previous: boolean) {
    setBusy('restore');
    setConfirming(false);
    const outcome = await restoreFromSnapshot(true, previous);
    setBusy(null);
    onNotify(outcome.message);
  }

  return (
    <div className="mt-4 pt-3" style={{ borderTop: '1px solid var(--rule-1)' }}>
      {/* The repair. Recomputes each day from its blocks with the same pure function
          the app scores with, so it cannot introduce a difference of its own. */}
      <div className="mb-3">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-mono text-[10.5px] text-bone-2 tracking-wide">
            CHECK THE RECORD
          </span>
          <button
            onClick={() => void doRepair()}
            className="btn-quiet font-mono text-[10.5px] px-2.5 h-7 rounded"
            title="Recompute every day from its blocks and report anything that disagrees."
          >
            Check
          </button>
        </div>
        {pending && (
          <div
            className="mt-2 px-3 py-2.5 rounded"
            style={{ background: 'var(--chassis-2)', border: '1px solid var(--signal-line)' }}
          >
            <div className="text-[12.5px]" style={{ color: 'var(--bone-0)' }}>
              {pending.drift.length}{' '}
              {pending.drift.length === 1 ? 'day disagrees' : 'days disagree'} with a
              fresh reckoning.
            </div>
            <ul className="mt-1.5 flex flex-col gap-0.5">
              {pending.drift.slice(0, 6).map((d) => (
                <li key={d.date} className="font-mono text-[10.5px] text-bone-3 tnum">
                  {d.date} · stored {d.storedXp} XP, actual {d.actualXp}
                </li>
              ))}
            </ul>
            <div
              className="font-mono text-[10.5px] mt-1.5"
              style={{ color: pending.xpDelta < 0 ? 'var(--bad)' : 'var(--good)' }}
            >
              Applying moves your total by {pending.xpDelta > 0 ? '+' : ''}
              {pending.xpDelta.toLocaleString()} XP.
            </div>
            <p className="font-mono text-[9.5px] text-bone-4 mt-1 leading-relaxed">
              One-off award XP is not recomputed — the ledger records which awards were
              granted, never what each paid, so it cannot be re-derived without
              repricing history.
            </p>
            <div className="flex items-center gap-2 mt-2">
              <button
                onClick={() => {
                  onApply(pending);
                  setPending(null);
                  onNotify('Record repaired.');
                }}
                className="btn-primary font-mono text-[10.5px] px-2.5 h-7 rounded"
              >
                Apply
              </button>
              <button
                onClick={() => setPending(null)}
                className="btn-quiet font-mono text-[10.5px] px-2.5 h-7 rounded"
              >
                Leave it
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="font-mono text-[10.5px] text-bone-2 tracking-wide">
            AUTOMATIC SNAPSHOT
          </div>
          {/* The store's own size, measured on open.
              Day plans are never pruned — they are the record of what you actually
              did — so this is the only thing that makes their growth visible before
              the quota is reached rather than after. */}
          <div className="font-mono text-[10.5px] text-bone-3 mt-0.5">
            Store {(usage.bytes / 1024).toFixed(1)} KB of ~5 MB · {usage.keys} records
            {usage.bytes > QUOTA_WARN_BYTES && (
              <span style={{ color: 'var(--warn)' }}> · export a backup</span>
            )}
          </div>
          <div
            className="h-[3px] rounded-full overflow-hidden mt-1"
            style={{ background: 'var(--chassis-4)', maxWidth: 220 }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.min(100, (usage.bytes / QUOTA_BYTES) * 100)}%`,
                background:
                  usage.bytes > QUOTA_WARN_BYTES ? 'var(--warn)' : 'var(--signal)',
              }}
            />
          </div>
          <div className="font-mono text-[10.5px] text-bone-3 mt-0.5">
            {record.lastOn
              ? `Last taken ${record.lastOn}. Written once a day while the app is open.`
              : 'Not taken yet. One will be written shortly after launch.'}
          </div>
          {record.path && (
            <div
              className="font-mono text-[9.5px] text-bone-4 mt-1 break-all select-text"
              title={record.path}
            >
              {record.path}
            </div>
          )}
          {record.error && (
            <div className="font-mono text-[9.5px] mt-1" style={{ color: 'var(--warn)' }}>
              Last attempt failed: {record.error}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={run}
            disabled={busy !== null}
            className="btn-quiet inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-lg disabled:opacity-50"
          >
            <HardDriveDownload size={13} strokeWidth={2.2} />
            {busy === 'write' ? 'Writing…' : 'Snapshot now'}
          </button>
          {record.lastOn && (
            <button
              onClick={() => setConfirming(true)}
              disabled={busy !== null}
              className="btn-quiet inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-lg disabled:opacity-50"
            >
              <RotateCcw size={13} strokeWidth={2.2} />
              {busy === 'restore' ? 'Restoring…' : 'Restore'}
            </button>
          )}
        </div>
      </div>

      {/*
        Restoring replaces what is currently stored, so it asks first and says what it
        will do in the words of the thing it destroys. The generation choice is offered
        here rather than buried: the reason to restore is often that the current snapshot
        caught state which had already gone wrong, and the copy behind it is the answer.
      */}
      {confirming && (
        <div
          className="mt-2.5 px-3 py-2.5"
          style={{ background: 'var(--chassis-1)', border: '1px solid var(--warn)' }}
        >
          <div className="text-[12px] text-ink-1 leading-relaxed max-w-[70ch]">
            Restoring replaces every record now in Almanac with the ones in the snapshot.
            Anything done since {record.lastOn || 'it was written'} will be gone. Your
            snapshot file is not modified either way.
          </div>
          <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
            <button
              onClick={() => void doVerify()}
              disabled={busy !== null}
              className="btn-quiet font-mono text-[10.5px] px-2.5 h-7 rounded"
              title="Read the snapshot back and confirm it could actually be restored from."
            >
              {busy === 'verify' ? 'Checking…' : 'Verify'}
            </button>
            <button
              onClick={() => void doRestore(false)}
              className="btn-primary text-[12px] px-3 py-1.5 rounded-lg"
            >
              Restore latest
            </button>
            <button
              onClick={() => void doRestore(true)}
              className="btn-quiet text-[12px] px-3 py-1.5 rounded-lg"
              title="The generation kept behind the current one"
            >
              Restore the one before
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="btn-quiet text-[12px] px-3 py-1.5 rounded-lg"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Small nav-rail affordance that opens the modal. */
/** WebKit's default localStorage quota, and where to start warning. */
const QUOTA_BYTES = 5 * 1024 * 1024;
const QUOTA_WARN_BYTES = QUOTA_BYTES * 0.7;

export function BackupButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-ink-2 hover:text-ink-0 hover:bg-paper-3 transition-colors w-full"
    >
      <Download size={14} strokeWidth={1.8} className="shrink-0" />
      <span className="text-[12px]">Backup &amp; restore</span>
    </button>
  );
}
