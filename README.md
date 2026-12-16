<p align="center"><img src="docs/wordmark.png" alt="Cineverse" width="560"></p>

# Cineverse

A Windows desktop app for tracking the movies and series you watch, with a watchlist and a **Pick for me** button, built with a Liquid Glass interface.

Stack: Tauri 2 (Rust) · React 19 + TypeScript · Vite · SQLite (bundled through `rusqlite`) · TMDB API.

---

## 1. One-time setup on Windows

| Tool | How to check | How to get it |
|---|---|---|
| Node.js 20 or newer | `node -v` | https://nodejs.org (LTS) |
| Rust 1.92 or newer | `rustc --version` | `rustup update` (or https://rustup.rs) |
| MSVC C++ build tools | Visual Studio Installer, "Desktop development with C++" | You already have Visual Studio |
| WebView2 | Preinstalled on Windows 11 | none needed |

## 2. Run it

Run these from this folder (`Desktop\ai\cineverse`):

```powershell
npm install
npm run tauri dev
```

The first `tauri dev` compiles about 450 Rust crates, which takes 3 to 6 minutes. After that it starts in seconds.

Once the window opens, go to **Settings**, paste your TMDB key and click **Save & test**. To get the key, open themoviedb.org → Settings → API and request a free Developer key. Cineverse accepts either the *API Key* or the *API Read Access Token*.

## 3. Get the installer

**From GitHub (no build on your PC):** every tag `v*` (e.g. `v0.4.0`) runs the *Windows installer* workflow on GitHub's Windows runners and publishes a Release with `Cineverse_<version>_x64-setup.exe`. Open the repo → **Releases** → download and run it. You can also start the workflow by hand (Actions → Windows installer → Run workflow); the installer is then attached to that run as an artifact.

**On your PC:**

```powershell
npm.cmd run tauri build
```

Local builds also produce signed update files, so they need the update key from step 4 in the environment: `$env:TAURI_SIGNING_PRIVATE_KEY = "$HOME\.tauri\cineverse.key"`. `tauri dev` doesn't need it.

The installer is written to `src-tauri\target\release\bundle\nsis\Cineverse_<version>_x64-setup.exe`.

The installer isn't code-signed, so SmartScreen may say "Windows protected your PC" the first time: **More info → Run anyway**. Installed and `tauri dev` builds share the same data folder, so your library is the same in both.

## 4. Updates

From 0.6.0 on, the installed app updates itself. A few seconds after it starts, and every 3 hours while it's open, it reads `latest.json` from the newest GitHub Release. When there's a newer version, Home shows a banner with **Install & restart** (other screens show a small card), Windows shows one notification per new version, and Settings → Updates has it too. The download is checked against the public key in `src-tauri/tauri.conf.json` before it runs, so only builds signed with the matching private key can install. It backs up to your cloud folder first if you set one.

To publish an update: bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` and merge. Then on GitHub open **Actions → Windows installer → Run workflow**, keep `main`, tick **Publish a release** and run it. The release `vX.Y.Z` is built as a hidden draft and published only when the signed installer and `latest.json` are attached, so installed copies never find a release without its update file. (Creating the release on the Releases page still works, but for the ~8 minutes of the build, *Check now* reports that the new version is still being prepared.)

The private key (`$HOME\.tauri\cineverse.key`, no password) lives only on your PC and in the repository secret `TAURI_SIGNING_PRIVATE_KEY`. Keep a backup of it, for example in a password manager: without it, installed copies can't verify new versions and you'd have to reinstall by hand once with a new key. If you ever give the key a password, also add it as the secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## 5. Preview the design in a browser (no Rust needed)

```powershell
npm run dev
```

Then open http://localhost:1420/?demo=1.

`?demo=1` loads invented sample titles with generated artwork, so you can review the design without a key. The sample data only works in the browser preview. The real app never shows it.

---

## Where your data lives

- **Library database:** `%APPDATA%\com.mrblizo.cineverse\cineverse.db` (SQLite).
- **TMDB key:** stored in that database's `settings` table, as plain text on your own machine. It is never written into the source code.

## Project layout

```
cineverse/
├─ assets/logo.svg          master logo (all icons are rendered from it)
├─ src/                      React UI
│  ├─ glass/                 Liquid Glass kit
│  │  ├─ displacement.ts     builds the refraction map
│  │  └─ LiquidGlass.tsx     refracting surface component
│  ├─ components/            TitleBar, TabBar, TitleSheet, PickForMe, SearchOverlay, StarRating…
│  ├─ screens/               Home, Library, Watchlist, Stats, Settings
│  ├─ lib/                   tmdb.ts, picker.ts, stats.ts, importer.ts, backend.ts, previewStore.ts, demo.ts, types.ts
│  ├─ state/AppContext.tsx   app state, theme, watchlist actions
│  └─ styles/                tokens.css, glass.css, app.css
└─ src-tauri/                Rust backend
   ├─ src/db.rs              schema migrations, watchlist, settings
   ├─ src/library.rs         episodes, diary, library, status rules (with unit tests)
   ├─ src/collections.rs     remove + undo, replace a title, lists, CSV export (with unit tests)
   ├─ src/radar.rs           Release radar cache and seen/dismissed marks (with unit tests)
   ├─ src/lib.rs             Tauri commands
   ├─ tauri.conf.json        window: no native frame, transparent, Mica
   └─ capabilities/          what the UI is allowed to do
```

## How the Liquid Glass works

- **Window:** has no native frame, is transparent, and uses the Windows 11 **Mica** backdrop. The app theme also switches Mica between light and dark.
- **Ambient layer:** a heavily blurred copy of the featured artwork sits behind everything, so colours shift with what you're looking at.
- **`LiquidGlass` (refracting glass):** used only for the tab bar, the Pick button, the hero card, the search panel, the Pick modal and the reel lens.
  - A displacement map is generated in a canvas, sized to each surface.
  - That map is applied as an SVG `feDisplacementMap` inside `backdrop-filter`, so the rim bends whatever is behind it.
  - This works in WebView2 because WebView2 is Chromium.
- **`.glass` (frosted glass):** the cheaper version, used everywhere else. Posters never use backdrop filters, so long grids stay smooth.
- **Settings toggles:**
  - **Liquid refraction:** turn it off on slow laptops.
  - **Reduce transparency:** switches to solid surfaces.

## Pick for me

There are two modes:

- **Fair (default):**
  - Titles weigh more the longer they sit on the watchlist: weight = 1 + √(months), capped at one year.
  - Starred titles count double.
  - Titles you re-rolled away in the last N days sit out. N is set in Settings and defaults to 14.
- **Pure:** every title has the same chance.

You can also filter by type, maximum runtime (episode length for series) and genre. Every pick is logged in `pick_history`.

## Status: all 6 phases done

- [x] **Phase 1:** Tauri app, Liquid Glass kit, TMDB trending and search, watchlist, Pick for me, settings
- [x] **Phase 2:** library and tracking
  - Title sheet: open any poster, search result or pick to see details, cast, your rating (half stars), status and notes
  - Movies: **Mark watched** logs a viewing to the diary with date, rating and note; later viewings count as rewatches
  - Series: every season and episode from TMDB, tick episodes, a whole season, or **Up to here**; Up Next; unaired episodes show their air date
  - Status follows your progress: starting a series moves it to Watching and off the watchlist; finishing every episode of an ended series marks it Completed
  - **Library** tab: everything you've watched, filter by status and type, sort by activity, rating or title, progress bars on series
  - **Diary** view: every movie viewing and every day's episodes, grouped by month
  - **Continue watching** row on Home with a one-click "watched next episode" button
- [x] **Phase 3:** discover and import
  - **Trailer** button (opens the best official YouTube trailer)
  - **Where to watch** in your region (Settings → Region): stream, free, with ads, rent, buy. Data by JustWatch via TMDB
  - **More like this** row on every title
  - **Import lists** (Settings → Import lists, or the banner on Home): IMDb list/ratings exports (.csv) and Cineverse import files (.json). Every title is matched on TMDB (IMDb id first, then name + year) and you review the uncertain matches before anything is saved. IMDb ratings become stars (10 → ★5)
- [x] **Phase 4:** Stats and Year in Review
  - **Stats** tab: time watched, films, episodes, series, average rating; hours per month (films vs episodes, with a table view); your ratings; top genres; release decades; most watched series; your highest rated
  - **Cast & crew you watch most**: actors and directors/creators across everything you've watched (titles you open load it automatically; a button loads the rest from TMDB)
  - **Year in Review**: pick a year for your streaks, busiest month and day, top genre, first watch of the year and titles new to you. In December, Home shows a banner for it
  - Episodes marked with *Up to here* or by the importer are stored as "seen earlier": they count in All time but don't flood your diary or a year's stats
  - Windows installer built on GitHub Actions
- [x] **Phase 5:** imports, backups, alerts
  - **Letterboxd import**: diary.csv (dated viewings become diary entries, with rating and rewatch), reviews, ratings, watched and watchlist exports
  - **Backup & cloud sync** (Settings): pick a folder inside OneDrive / Google Drive / Dropbox; Cineverse writes a full copy of the library there every day and keeps the newest 5/10/30. *Restore latest* on another PC brings the library over. Manual *Save a backup…* / *Restore…* too; a safety copy is made before every restore. This is backup-based sync: use one PC at a time and restore when you switch (no two-way merge)
  - **New episode alerts**: every 6 hours while open, Cineverse refreshes the latest seasons of the series you follow and shows a Windows notification for new episodes you haven't seen
  - **Coming up** row on Home: the next episode of each followed series with its air date
- [x] **Phase 6:** polish
  - **Automatic updates** with signed releases (see *Updates* above); Settings → Updates shows your version, the last check and *Check now*
  - **One window only**: opening Cineverse again focuses the open window instead of starting a second copy on the same database
  - Window size, position and maximized state are remembered
  - **Keyboard shortcuts**: Ctrl+K search, Ctrl+P Pick for me, Ctrl+1–5 tabs, Ctrl+, Settings, Esc closes (list in Settings)
  - A crash in one screen or sheet shows a message with *Try again* instead of a blank window
  - No browser right-click menu outside text fields
  - After an update, the first start says which version you're on now; Settings → About has *Open data folder*

### 0.8.0: Release radar
A row on Home that tells you what's new around what you watch, with **+** (add to watchlist) and **×** (not interested, with Undo) on every card:
- **New seasons** of series in your library: out in the last 3 months, or coming within a year (skipped when you're already past that season)
- **Sequels and collections**: new or announced parts of a movie's TMDB collection (e.g. a trilogy) for movies you've watched or saved, plus the next part you haven't seen yet
- **Universes**: new and upcoming movies and series from Marvel Studios, DC, and Lucasfilm once two or more titles in your library or watchlist come from them

It runs 45 s after start and then every 12 hours (Settings → Release radar → Check now any time). The first check reads each title once, which takes a minute or two for a big library; TMDB answers are cached (series 3 days, movies 14 days, collections 7 days), so later checks are quick. New finds get one Windows notification per check (turn it off in Settings); the very first check only fills the row. Studio ids are looked up on TMDB by name, so a studio TMDB names differently is simply not followed.

### 0.7.0
- **Remove from library**: in a title's details (Manage → Remove from library) or several at once (Library → Select). It deletes the status, rating, notes and watch history; your lists keep the title. **Undo** in the toast puts everything back exactly
- **Fix a wrong match**: Manage → *Wrong title? Replace…* swaps a title for the right TMDB entry (e.g. an import that picked the wrong show). Status, rating, notes, lists and movie viewings move over; watched episodes move by season and episode number, and anything without a match is reported
- **Custom lists**: tick lists under *Your lists* in any title, or make one there. Library → Lists shows them with poster covers; open one to rename, delete or remove titles. **Pick from this list** spins only what you haven't finished, and Pick for me has a *Pick from* menu
- **Export**: Library → Export saves a CSV (Excel, Google Sheets). The Title, Year, tmdbID, Rating and WatchedDate columns use Letterboxd's names, so the movies import there as they are
  - Code signing: not done on purpose. A Windows code-signing certificate costs money and Microsoft's Artifact Signing is only open to individuals in the US and Canada, so the SmartScreen prompt stays

Updating: the database upgrades itself on first start (schema version 3). After pulling a new version for `tauri dev`, run `npm.cmd install` once (new packages). Your library, watchlist and settings are kept.

### Your own lists

`public/import/my-lists.json` is a prepared import of your IMDb list and Excel workbook. It is **not** in Git (see `.gitignore`): it stays on this computer. When it's present and not yet imported, Home shows a "Your lists are ready to import" banner.

## Logo

`assets/logo.svg` is the master: an orbit that forms a **C**, a play button inside it and a small planet in the opening, in the app's indigo → violet → coral gradient, on a transparent background (no tile). The Windows icons in `src-tauri/icons/` and `public/favicon.png` are rendered from it; to regenerate them after editing the SVG, export a 1024×1024 PNG and run `npx tauri icon that-file.png`.

## TMDB attribution

This product uses the TMDB API but is not endorsed or certified by TMDB. The notice is on the About section in Settings.

The app is for personal use. The code is public on GitHub (MrBlizo/cineverse) so installed copies can download updates; your library database, TMDB key and personal lists stay on your computer and are never part of the repository.
