// Auto-backup: when pref.autoBackup is on, write a JSON backup of the whole Pref
// to a Tropa/ subfolder on every change. Ported from the legacy FoxyProxy
// auto-backup (Options.save -> ImportExport.export), adapted to MV3:
//   - Runs in the background service worker, which has no URL.createObjectURL, so
//     the download source is a data: URL rather than a Blob URL.
//   - conflictAction 'overwrite' keeps a single rolling file instead of piling up
//     copies, and the write is debounced + change-guarded so a burst of edits
//     produces at most one download.

import { type Pref } from '../lib/pref';

export class Backup {
  private static timer?: ReturnType<typeof setTimeout>;
  // JSON of the last state we backed up (or the boot state), so an unchanged
  // pref - or the no-op apply at startup - never triggers a download.
  private static last = '';

  // The exact bytes we'd write, so the change-guard compares like-for-like.
  private static serialize(pref: Pref): string {
    return JSON.stringify(pref, null, 2);
  }

  // Seed the baseline at boot so we don't auto-download on every browser start.
  static seed(pref: Pref): void {
    this.last = this.serialize(pref);
  }

  static schedule(pref: Pref): void {
    const json = this.serialize(pref);
    if (!pref.autoBackup) {
      // Keep the baseline current so re-enabling later doesn't dump a stale diff.
      this.last = json;
      return;
    }
    if (json === this.last) return;
    this.last = json;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.write(json), 2000);
  }

  private static write(json: string): void {
    // UTF-8 safe base64 (btoa is Latin-1 only).
    const b64 = btoa(unescape(encodeURIComponent(json)));
    browser.downloads
      .download({
        url: `data:application/json;base64,${b64}`,
        filename: 'Tropa/tropa-backup.json',
        conflictAction: 'overwrite',
        saveAs: false,
      })
      .catch((e: Error) => console.warn('[Tropa] auto-backup failed:', e.message));
  }
}
