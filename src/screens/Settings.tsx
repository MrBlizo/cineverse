import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Segmented, Toggle } from "../components/Segmented";
import { refractionSupported } from "../glass/displacement";
import { openExternal } from "../lib/open";
import { testKey, TmdbError } from "../lib/tmdb";
import { fromCsv, fromJson } from "../lib/importer";
import { backend, isTauri } from "../lib/backend";
import { REGIONS } from "../lib/regions";
import { pickBackupFile, pickFolder, pickSavePath } from "../lib/system";
import type { BackupInfo } from "../lib/types";
import type { ImportAction } from "../lib/types";
import { SHORTCUTS } from "../lib/shortcuts";
import { currentVersion, describeProgress, RELEASES_URL, REPO_URL } from "../lib/updates";
import { useApp } from "../state/AppContext";

const languages = [
  ["en-US", "English"],
  ["fr-FR", "Français"],
  ["ar-MA", "العربية"],
  ["de-CH", "Deutsch"],
] as const;

export function Settings() {
  const {
    settings,
    updateSetting,
    openImport,
    pendingImport,
    toast,
    backupNow,
    checkEpisodes,
    episodeCheck,
    refreshAll,
    update,
    updateStatus,
    checkUpdates,
    installUpdateNow,
    radar,
    radarFollowed,
    radarStatus,
    radarDismissedCount,
    scanRadarNow,
    restoreRadar,
  } = useApp();
  const [version, setVersion] = useState(__APP_VERSION__);
  useEffect(() => {
    currentVersion().then(setVersion, () => undefined);
  }, []);
  const lastUpdateCheck = settings.updateLastCheck
    ? new Date(settings.updateLastCheck).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;
  const [restoreCandidate, setRestoreCandidate] = useState<BackupInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const today = new Date().toISOString().slice(0, 10);
  const saveBackup = () =>
    run(async () => {
      const path = await pickSavePath(`Cineverse-backup-${today}.db`);
      if (!path) return;
      await backend.backupSave(path);
      toast(`Backup saved to ${path}`);
    });
  const chooseRestore = () =>
    run(async () => {
      const path = await pickBackupFile();
      if (path) setRestoreCandidate(await backend.backupInspect(path));
    });
  const restoreLatestFromFolder = () =>
    run(async () => {
      const [latest] = await backend.backupList(settings.backupDir);
      if (!latest) throw new Error("There are no Cineverse backups in that folder yet. Wait for the cloud app to finish syncing, or choose the folder again.");
      setRestoreCandidate(latest);
    });
  const doRestore = () =>
    run(async () => {
      if (!restoreCandidate) return;
      const safety = await backend.backupRestore(restoreCandidate.path);
      setRestoreCandidate(null);
      await refreshAll();
      toast(`Library restored. Your previous library was saved to ${safety}`);
    });
  const chooseFolder = () =>
    run(async () => {
      const dir = await pickFolder();
      if (!dir) return;
      updateSetting("backupDir", dir);
      updateSetting("lastBackupAt", "");
    });
  const fileInput = useRef<HTMLInputElement>(null);
  const [csvAction, setCsvAction] = useState<ImportAction>("watched");

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      openImport(file.name.toLowerCase().endsWith(".csv") ? fromCsv(text, file.name, csvAction) : fromJson(text, file.name));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };
  const [draft, setDraft] = useState(settings.tmdbKey);
  const [reveal, setReveal] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error" | "busy"; text: string } | null>(null);

  const saveAndTest = async () => {
    const key = draft.trim();
    setStatus({ tone: "busy", text: "Checking the key with TMDB…" });
    try {
      await testKey(key);
      updateSetting("tmdbKey", key);
      setStatus({ tone: "ok", text: "Connected. Posters and search are ready." });
    } catch (e) {
      setStatus({ tone: "error", text: e instanceof TmdbError ? e.message : String(e) });
    }
  };

  return (
    <div className="screen-inner settings">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Everything is stored locally on this computer.</p>
        </div>
      </header>

      <section className="card glass">
        <h2>
          <Icon name="film" size={18} /> TMDB connection
        </h2>
        <p className="muted">
          Cineverse uses The Movie Database for titles, posters and episode data. The key is free for personal use. Paste either
          the <b>API Key</b> or the <b>API Read Access Token</b>.
        </p>
        <div className="key-row">
          <input
            className="glass input"
            type={reveal ? "text" : "password"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Paste your TMDB key"
            spellCheck={false}
            autoComplete="off"
          />
          <button className="btn glass" onClick={() => setReveal((r) => !r)} aria-label={reveal ? "Hide key" : "Show key"}>
            <Icon name="eye" size={16} />
          </button>
          <button className="btn accent" onClick={saveAndTest} disabled={!draft.trim() || status?.tone === "busy"}>
            Save & test
          </button>
        </div>
        {status && <p className={`status ${status.tone}`}>{status.text}</p>}
        <button className="link" onClick={() => openExternal("https://www.themoviedb.org/settings/api")}>
          Get a free key on themoviedb.org <Icon name="external" size={13} />
        </button>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="eye" size={18} /> Appearance
        </h2>
        <div className="setting">
          <div>
            <b>Theme</b>
            <span>Dark, light, or follow Windows.</span>
          </div>
          <Segmented
            label="Theme"
            value={settings.theme}
            onChange={(v) => updateSetting("theme", v)}
            options={[
              { value: "dark", label: "Dark" },
              { value: "light", label: "Light" },
              { value: "system", label: "System" },
            ]}
          />
        </div>
        <div className="setting">
          <div>
            <b>Liquid refraction</b>
            <span>
              {refractionSupported
                ? "Glass edges bend what's behind them. Turn off on slower laptops."
                : "Not available in this browser; Cineverse uses frosted glass instead."}
            </span>
          </div>
          <Toggle label="Liquid refraction" checked={settings.refraction} onChange={(v) => updateSetting("refraction", v)} />
        </div>
        <div className="setting">
          <div>
            <b>Reduce transparency</b>
            <span>Solid surfaces instead of glass, for readability.</span>
          </div>
          <Toggle
            label="Reduce transparency"
            checked={settings.reduceTransparency}
            onChange={(v) => updateSetting("reduceTransparency", v)}
          />
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="dice" size={18} /> Pick for me
        </h2>
        <div className="setting">
          <div>
            <b>Default mode</b>
            <span>Fair favours older and starred titles; Pure gives every title the same chance.</span>
          </div>
          <Segmented
            label="Default mode"
            value={settings.pickMode}
            onChange={(v) => updateSetting("pickMode", v)}
            options={[
              { value: "fair", label: "Fair" },
              { value: "pure", label: "Pure" },
            ]}
          />
        </div>
        <div className="setting">
          <div>
            <b>Skip cooldown</b>
            <span>In Fair mode, a title you re-rolled away sits out for this many days.</span>
          </div>
          <Segmented
            label="Skip cooldown"
            value={settings.cooldownDays}
            onChange={(v) => updateSetting("cooldownDays", v)}
            options={[
              { value: 0, label: "Off" },
              { value: 7, label: "7 d" },
              { value: 14, label: "14 d" },
              { value: 30, label: "30 d" },
            ]}
          />
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="home" size={18} /> Region & language
        </h2>
        <div className="setting">
          <div>
            <b>Region</b>
            <span>Used for “where to watch” on each title.</span>
          </div>
          <select className="glass select" value={settings.region} onChange={(e) => updateSetting("region", e.target.value)}>
            {REGIONS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="setting">
          <div>
            <b>Title language</b>
            <span>Language for titles and descriptions from TMDB.</span>
          </div>
          <select className="glass select" value={settings.language} onChange={(e) => updateSetting("language", e.target.value)}>
            {languages.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="library" size={18} /> Import lists
        </h2>
        <p className="muted">
          Import an <b>IMDb</b> list or ratings export (.csv: open the list on IMDb, then ⋯ → Export), a <b>Letterboxd</b> export
          (.csv: letterboxd.com → Settings → Import &amp; Export → Export your data, unzip, then pick diary.csv, ratings.csv,
          watched.csv or watchlist.csv; diary dates become diary entries) or a Cineverse import file (.json). You review every
          match before anything is saved.
        </p>
        <div className="setting">
          <div>
            <b>IMDb lists contain titles I've…</b>
            <span>Watched titles keep your IMDb rating (10 → ★5).</span>
          </div>
          <Segmented
            label="IMDb file contents"
            value={csvAction}
            onChange={setCsvAction}
            options={[
              { value: "watched", label: "Watched" },
              { value: "watchlist", label: "Want to watch" },
            ]}
          />
        </div>
        <div className="key-row">
          <input ref={fileInput} type="file" accept=".csv,.json" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
          <button className="btn accent" onClick={() => fileInput.current?.click()}>
            <Icon name="plus" size={16} /> Choose a file…
          </button>
          {pendingImport && (
            <button className="btn glass" onClick={() => openImport(pendingImport)}>
              Import “{pendingImport.name}”
            </button>
          )}
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="refresh" size={18} /> Backup & cloud sync
        </h2>
        <p className="muted">
          Choose a folder inside <b>OneDrive</b>, <b>Google Drive</b> or <b>Dropbox</b> (their desktop apps keep it in the cloud).
          Cineverse saves a full copy of your library there once a day and keeps the newest {settings.backupKeep}. On another
          computer, install Cineverse, choose the same folder and press <b>Restore latest</b>.
        </p>
        {!isTauri && <p className="status error">Backups work in the Cineverse app, not in the browser preview.</p>}
        <div className="setting">
          <div>
            <b>Cloud folder</b>
            <span className="path">{settings.backupDir || "Not set: automatic backups are off"}</span>
            {settings.lastBackupAt && <span>Last backup {new Date(settings.lastBackupAt).toLocaleString()}</span>}
          </div>
          <div className="row-actions">
            <button className="btn glass" onClick={chooseFolder} disabled={busy || !isTauri}>
              {settings.backupDir ? "Change…" : "Choose folder…"}
            </button>
            {settings.backupDir && (
              <button className="btn glass" onClick={() => run(() => backupNow(false))} disabled={busy}>
                Back up now
              </button>
            )}
          </div>
        </div>
        <div className="setting">
          <div>
            <b>Keep</b>
            <span>How many daily backups stay in the folder.</span>
          </div>
          <Segmented
            label="Backups to keep"
            value={settings.backupKeep}
            onChange={(v) => updateSetting("backupKeep", v)}
            options={[
              { value: 5, label: "5" },
              { value: 10, label: "10" },
              { value: 30, label: "30" },
            ]}
          />
        </div>
        <div className="setting">
          <div>
            <b>Manual backup & restore</b>
            <span>Save a copy anywhere, or replace this library with a backup. A safety copy is always made first.</span>
          </div>
          <div className="row-actions">
            <button className="btn glass" onClick={saveBackup} disabled={busy || !isTauri}>
              Save a backup…
            </button>
            <button className="btn glass" onClick={chooseRestore} disabled={busy || !isTauri}>
              Restore…
            </button>
            {settings.backupDir && (
              <button className="btn glass" onClick={restoreLatestFromFolder} disabled={busy}>
                Restore latest
              </button>
            )}
          </div>
        </div>
        {restoreCandidate && (
          <div className="confirm glass">
            <p>
              Replace your current library with <b>{restoreCandidate.fileName}</b>
              {restoreCandidate.titles ? ` (${restoreCandidate.titles} titles` : " ("}
              {restoreCandidate.modified ? `, saved ${new Date(restoreCandidate.modified * 1000).toLocaleString()})` : ")"}? Your
              current library is saved as a safety copy first.
            </p>
            <div className="row-actions">
              <button className="btn glass" onClick={() => setRestoreCandidate(null)} disabled={busy}>
                Cancel
              </button>
              <button className="btn accent" onClick={doRestore} disabled={busy}>
                Replace my library
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card glass">
        <h2>
          <Icon name="tv" size={18} /> New episode alerts
        </h2>
        <div className="setting">
          <div>
            <b>Notify me about new episodes</b>
            <span>
              Checks the series you're watching or have finished every 6 hours while Cineverse is open, and shows a Windows
              notification when an episode you haven't seen airs.
            </span>
          </div>
          <Toggle label="New episode alerts" checked={settings.alerts} onChange={(v) => updateSetting("alerts", v)} />
        </div>
        <div className="setting">
          <div>
            <b>Last check</b>
            <span>
              {episodeCheck.running
                ? `Checking… ${episodeCheck.done} / ${episodeCheck.total || "…"} series`
                : settings.alertsLastCheck
                  ? `On ${settings.alertsLastCheck}`
                  : "Not yet: the first check only records where you are, later checks report what's new"}
            </span>
          </div>
          <button className="btn glass" onClick={() => checkEpisodes(true)} disabled={episodeCheck.running || !settings.tmdbKey}>
            Check now
          </button>
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="radar" size={18} /> Release radar
        </h2>
        <div className="setting">
          <div>
            <b>Watch for new seasons, sequels and universes</b>
            <span>
              Looks at what you've watched and saved: new seasons of your series, new or upcoming parts of a movie's
              collection (and the next part you haven't seen), and new releases from Marvel, DC or Lucasfilm once two of
              your titles come from them. Shown on Home; checked when Cineverse starts and every 12 hours.
            </span>
          </div>
          <Toggle label="Release radar" checked={settings.radar} onChange={(v) => updateSetting("radar", v)} />
        </div>
        <div className="setting">
          <div>
            <b>Windows notification for new finds</b>
            <span>One notification per check that finds something new; parts you missed in a collection don't notify.</span>
          </div>
          <Toggle
            label="Release radar notifications"
            checked={settings.radarNotify}
            onChange={(v) => updateSetting("radarNotify", v)}
          />
        </div>
        <div className="setting">
          <div>
            <b>
              {radar.length} title{radar.length === 1 ? "" : "s"} on your radar
            </b>
            <span>
              {radarStatus.scanning
                ? `Checking… ${radarStatus.done} of ${radarStatus.total || "…"} titles`
                : settings.radarLastScan
                  ? `Last checked ${new Date(settings.radarLastScan).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
                  : "Not checked yet. The first check reads every title once, so it takes a minute or two"}
              {radarFollowed.length > 0 &&
                ` · Following ${radarFollowed.map((f) => `${f.universe.name} (${f.count})`).join(", ")}`}
            </span>
          </div>
          <div className="row-actions">
            {radarDismissedCount > 0 && (
              <button className="btn glass" onClick={restoreRadar}>
                Show {radarDismissedCount} hidden
              </button>
            )}
            <button className="btn glass" onClick={() => scanRadarNow(true)} disabled={radarStatus.scanning || !settings.radar}>
              Check now
            </button>
          </div>
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="download" size={18} /> Updates
        </h2>
        <div className="setting">
          <div>
            <b>Check for updates automatically</b>
            <span>
              Looks for a new version when Cineverse starts and every 3 hours while it's open, and shows it on Home.
              Updates are signed, so only builds published from the Cineverse repository can install.
            </span>
          </div>
          <Toggle
            label="Check for updates automatically"
            checked={settings.autoUpdate}
            onChange={(v) => updateSetting("autoUpdate", v)}
          />
        </div>
        <div className="setting">
          <div>
            <b>{update ? `Version ${update.version} is available` : `You have version ${version}`}</b>
            <span>
              {updateStatus.progress
                ? describeProgress(updateStatus.progress)
                : updateStatus.checking
                  ? "Checking…"
                  : update
                    ? "Installing keeps your library and settings. Cineverse restarts by itself."
                    : lastUpdateCheck
                      ? `Last checked ${lastUpdateCheck}`
                      : isTauri
                        ? "Not checked yet"
                        : "Updates are checked in the Cineverse app, not in the browser preview"}
            </span>
          </div>
          <div className="row-actions">
            <button className="btn glass" onClick={() => openExternal(RELEASES_URL)}>
              Release notes
            </button>
            {update ? (
              <button className="btn accent" onClick={installUpdateNow} disabled={!!updateStatus.progress}>
                Install &amp; restart
              </button>
            ) : (
              <button className="btn glass" onClick={() => checkUpdates(true)} disabled={updateStatus.checking || !isTauri}>
                Check now
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card glass">
        <h2>
          <Icon name="keyboard" size={18} /> Keyboard shortcuts
        </h2>
        <ul className="shortcuts">
          {SHORTCUTS.map((s) => (
            <li key={s.action}>
              <span>{s.action}</span>
              <span className="keys">
                {s.keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card glass about">
        <h2>About</h2>
        <p>
          Cineverse {version} ·{" "}
          <button className="link" onClick={() => openExternal(REPO_URL)}>
            GitHub
          </button>
          {isTauri && (
            <>
              {" · "}
              <button
                className="link"
                onClick={() => backend.openDataDir().catch((e) => toast(String(e), "error"))}
              >
                Open data folder
              </button>
            </>
          )}
        </p>
        <p className="muted">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p className="muted">Streaming availability is provided by JustWatch.</p>
      </section>
    </div>
  );
}
