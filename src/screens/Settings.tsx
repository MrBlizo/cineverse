import { useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Segmented, Toggle } from "../components/Segmented";
import { refractionSupported } from "../glass/displacement";
import { openExternal } from "../lib/open";
import { testKey, TmdbError } from "../lib/tmdb";
import { fromImdbCsv, fromJson } from "../lib/importer";
import { REGIONS } from "../lib/regions";
import type { ImportAction } from "../lib/types";
import { useApp } from "../state/AppContext";

const languages = [
  ["en-US", "English"],
  ["fr-FR", "Français"],
  ["ar-MA", "العربية"],
  ["de-CH", "Deutsch"],
] as const;

export function Settings() {
  const { settings, updateSetting, openImport, pendingImport, toast } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [csvAction, setCsvAction] = useState<ImportAction>("watched");

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      openImport(file.name.toLowerCase().endsWith(".csv") ? fromImdbCsv(text, file.name, csvAction) : fromJson(text, file.name));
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
          Import an IMDb list or ratings export (<b>.csv</b>: on IMDb open the list, then ⋯ → Export) or a Cineverse import file
          (<b>.json</b>). You review every match before anything is saved.
        </p>
        <div className="setting">
          <div>
            <b>IMDb files contain titles I've…</b>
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

      <section className="card glass about">
        <h2>About</h2>
        <p>Cineverse 0.3.0 · Phase 3</p>
        <p className="muted">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p className="muted">Streaming availability is provided by JustWatch.</p>
      </section>
    </div>
  );
}
