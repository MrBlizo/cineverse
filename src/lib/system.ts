/**
 * Native dialogs and notifications (Tauri plugins), with quiet fallbacks for
 * the browser preview.
 */
import { isTauri } from "./backend";

export async function pickSavePath(defaultName: string): Promise<string | null> {
  if (!isTauri) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath: defaultName, filters: [{ name: "Cineverse backup", extensions: ["db"] }] });
}

export async function pickCsvSavePath(defaultName: string): Promise<string | null> {
  if (!isTauri) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath: defaultName, filters: [{ name: "CSV (Excel, Google Sheets, Letterboxd)", extensions: ["csv"] }] });
}

export async function pickBackupFile(): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name: "Cineverse backup", extensions: ["db"] }] });
  return typeof r === "string" ? r : null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true, multiple: false, title: "Choose a folder inside OneDrive, Google Drive or Dropbox" });
  return typeof r === "string" ? r : null;
}

/** Shows a Windows notification. Returns false when not possible (permission denied, browser preview). */
export async function notify(title: string, body: string): Promise<boolean> {
  if (!isTauri) return false;
  const n = await import("@tauri-apps/plugin-notification");
  let granted = await n.isPermissionGranted();
  if (!granted) granted = (await n.requestPermission()) === "granted";
  if (!granted) return false;
  n.sendNotification({ title, body });
  return true;
}
