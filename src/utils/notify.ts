import type { Reminder } from '../reminders';

// ============================================================================
// Handing the day's reminders to the scheduler
//
// A thin bridge, and deliberately silent about failure: reminders are a convenience,
// and an app that interrupted you to say it could not interrupt you later would be
// worse than one that simply does not fire.
//
// Outside Tauri — the browser dev server — `invoke` is unavailable and every call here
// is a no-op, which is correct rather than merely tolerable: a dev window should not
// be scheduling notifications on the machine.
// ============================================================================

async function call(command: string, args: Record<string, unknown>): Promise<void> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke(command, args);
  } catch (e) {
    console.error(`Almanac: ${command} failed`, e);
  }
}

/** Replace the scheduler's list. Ids already fired stay fired. */
export function sendReminders(reminders: Reminder[]): Promise<void> {
  return call('set_reminders', { reminders });
}

/** Forget what has fired, so a daily cue fires again tomorrow. */
export function clearFired(): Promise<void> {
  return call('reset_fired', {});
}
