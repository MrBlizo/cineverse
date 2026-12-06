import { isTauri } from "./backend";

/** Opens a web page in the default browser (Tauri) or a new tab (browser preview). */
export async function openExternal(url: string): Promise<void> {
  if (isTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}
