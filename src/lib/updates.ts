import { isTauri } from "./backend";

/** Where installers and release notes are published. */
export const REPO_URL = "https://github.com/MrBlizo/cineverse";
export const RELEASES_URL = `${REPO_URL}/releases`;

export interface UpdateInfo {
  version: string;
  notes: string;
  date: string | null;
}

export type UpdateProgress = { phase: "download"; done: number; total: number | null } | { phase: "install" };

/** The running version: from the installed app, or package.json in the browser preview. */
export async function currentVersion(): Promise<string> {
  if (!isTauri) return __APP_VERSION__;
  const { getVersion } = await import("@tauri-apps/api/app");
  return getVersion();
}

// The update object from the last check; installing reuses it so the
// downloaded file is the one that was announced.
let pending: import("@tauri-apps/plugin-updater").Update | null = null;

/**
 * Asks the release feed (latest.json on GitHub Releases) for a newer version.
 * Returns null when Cineverse is up to date or runs in the browser preview.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!isTauri) return null;
  const { check } = await import("@tauri-apps/plugin-updater");
  let update;
  try {
    update = await check({ timeout: 20_000 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/valid release JSON|404/i.test(msg)) {
      throw new Error(
        "The newest version is still being prepared on GitHub (this takes about 10 minutes after a release). Try again in a few minutes.",
      );
    }
    throw new Error(`Couldn't check for updates: ${msg}. Check your internet connection, or download the latest installer from GitHub Releases.`);
  }
  pending = update;
  if (!update) return null;
  return { version: update.version, notes: update.body ?? "", date: update.date ?? null };
}

/**
 * Downloads the update found by checkForUpdate(), verifies its signature and
 * runs the installer. On Windows the installer closes Cineverse and opens the
 * new version itself; relaunch() covers the case where it does not.
 */
export async function installUpdate(onProgress: (p: UpdateProgress) => void): Promise<void> {
  if (!pending) {
    throw new Error("There is no downloaded update information. Click “Check for updates” first.");
  }
  let done = 0;
  let total: number | null = null;
  await pending.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? null;
      onProgress({ phase: "download", done, total });
    } else if (event.event === "Progress") {
      done += event.data.chunkLength;
      onProgress({ phase: "download", done, total });
    } else {
      onProgress({ phase: "install" });
    }
  });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

/** "1.2 MB of 9.8 MB" style progress text. */
export function describeProgress(p: UpdateProgress): string {
  if (p.phase === "install") return "Installing… Cineverse will restart";
  const mb = (n: number) => `${(n / 1_048_576).toFixed(1)} MB`;
  return p.total ? `Downloading ${mb(p.done)} of ${mb(p.total)}` : `Downloading ${mb(p.done)}`;
}
