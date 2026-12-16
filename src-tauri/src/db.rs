//! Local SQLite store: schema migrations and the queries behind the Tauri commands.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

/// Each entry upgrades the schema by one version (tracked in `PRAGMA user_version`).
/// Never edit a released migration: append a new one instead.
pub(crate) const MIGRATIONS: &[&str] = &[r#"
CREATE TABLE titles (
    id            INTEGER PRIMARY KEY,
    tmdb_id       INTEGER NOT NULL,
    media_type    TEXT    NOT NULL CHECK (media_type IN ('movie', 'tv')),
    title         TEXT    NOT NULL,
    year          INTEGER,
    runtime       INTEGER,
    genres        TEXT    NOT NULL DEFAULT '[]',
    poster_path   TEXT,
    backdrop_path TEXT,
    overview      TEXT,
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (tmdb_id, media_type)
);
CREATE TABLE library_entries (
    title_id     INTEGER PRIMARY KEY REFERENCES titles(id) ON DELETE CASCADE,
    status       TEXT    NOT NULL DEFAULT 'planned'
                 CHECK (status IN ('planned', 'watching', 'completed', 'on_hold', 'dropped')),
    on_watchlist INTEGER NOT NULL DEFAULT 0,
    priority     INTEGER NOT NULL DEFAULT 0,
    rating       REAL    CHECK (rating IS NULL OR (rating >= 0.5 AND rating <= 5)),
    notes        TEXT,
    added_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE seasons (
    id            INTEGER PRIMARY KEY,
    title_id      INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    season_number INTEGER NOT NULL,
    name          TEXT,
    episode_count INTEGER,
    air_date      TEXT,
    poster_path   TEXT,
    rating        REAL,
    UNIQUE (title_id, season_number)
);
CREATE TABLE episodes (
    id             INTEGER PRIMARY KEY,
    season_id      INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    episode_number INTEGER NOT NULL,
    name           TEXT,
    air_date       TEXT,
    runtime        INTEGER,
    rating         REAL,
    UNIQUE (season_id, episode_number)
);
CREATE TABLE episode_watches (
    id         INTEGER PRIMARY KEY,
    episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
    watched_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE watch_log (
    id         INTEGER PRIMARY KEY,
    title_id   INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    watched_on TEXT    NOT NULL,
    rating     REAL,
    note       TEXT,
    is_rewatch INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lists (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE list_items (
    list_id  INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (list_id, title_id)
);
CREATE TABLE tags (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);
CREATE TABLE title_tags (
    title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    tag_id   INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (title_id, tag_id)
);
CREATE TABLE pick_history (
    id        INTEGER PRIMARY KEY,
    title_id  INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    picked_at TEXT    NOT NULL DEFAULT (datetime('now')),
    outcome   TEXT    NOT NULL CHECK (outcome IN ('accepted', 'skipped', 'watched'))
);
CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE INDEX idx_entries_watchlist ON library_entries(on_watchlist);
CREATE INDEX idx_pick_history_title ON pick_history(title_id, picked_at);
"#, r#"
ALTER TABLE titles ADD COLUMN show_status TEXT;
ALTER TABLE titles ADD COLUMN vote_average REAL;
CREATE INDEX idx_episode_watches_episode ON episode_watches(episode_id);
CREATE INDEX idx_watch_log_title ON watch_log(title_id, watched_on);
CREATE INDEX idx_seasons_title ON seasons(title_id, season_number);
"#, r#"
ALTER TABLE episode_watches ADD COLUMN backfill INTEGER NOT NULL DEFAULT 0;
-- Episodes ticked 20+ at the same second for one series were bulk-marked
-- (import or "up to here"): their date is unknown, so keep them out of the diary.
UPDATE episode_watches SET backfill = 1 WHERE id IN (
    SELECT w.id FROM episode_watches w
    JOIN episodes e ON e.id = w.episode_id
    JOIN seasons s ON s.id = e.season_id
    WHERE (s.title_id, w.watched_at) IN (
        SELECT s2.title_id, w2.watched_at FROM episode_watches w2
        JOIN episodes e2 ON e2.id = w2.episode_id
        JOIN seasons s2 ON s2.id = e2.season_id
        GROUP BY s2.title_id, w2.watched_at
        HAVING COUNT(*) >= 20));
-- A minute in which 5+ different series got episodes ticked was an import run.
UPDATE episode_watches SET backfill = 1 WHERE strftime('%Y-%m-%d %H:%M', watched_at) IN (
    SELECT strftime('%Y-%m-%d %H:%M', w.watched_at) FROM episode_watches w
    JOIN episodes e ON e.id = w.episode_id
    JOIN seasons s ON s.id = e.season_id
    GROUP BY 1
    HAVING COUNT(DISTINCT s.title_id) >= 5);
CREATE TABLE title_people (
    title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
    name     TEXT    NOT NULL,
    role     TEXT    NOT NULL CHECK (role IN ('cast', 'director', 'creator')),
    ord      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (title_id, role, name)
);
CREATE TABLE title_people_synced (
    title_id  INTEGER PRIMARY KEY REFERENCES titles(id) ON DELETE CASCADE,
    synced_at TEXT NOT NULL DEFAULT (datetime('now'))
);
"#, r#"
-- v4: Release radar. A small cache of TMDB answers (title franchise info,
-- collections, studio releases) so scans stay quick, and what the user has
-- already been told about or dismissed.
CREATE TABLE kv_cache (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE radar_marks (
    key   TEXT PRIMARY KEY,
    state TEXT NOT NULL CHECK (state IN ('seen', 'dismissed')),
    at    TEXT NOT NULL DEFAULT (datetime('now'))
);
"#];

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    let current: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current.max(0) as usize) {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (i + 1) as i64)?;
        tx.commit()?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleInput {
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub year: Option<i64>,
    pub runtime: Option<i64>,
    #[serde(default)]
    pub genres: Vec<String>,
    pub poster_path: Option<String>,
    pub backdrop_path: Option<String>,
    pub overview: Option<String>,
    pub vote_average: Option<f64>,
    pub show_status: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchItem {
    pub id: i64,
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub year: Option<i64>,
    pub runtime: Option<i64>,
    pub genres: Vec<String>,
    pub poster_path: Option<String>,
    pub backdrop_path: Option<String>,
    pub overview: Option<String>,
    pub priority: bool,
    pub added_at: String,
    pub last_skipped_at: Option<String>,
}

pub fn get_settings(conn: &Connection) -> rusqlite::Result<HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub(crate) fn upsert_title(conn: &Connection, t: &TitleInput) -> rusqlite::Result<i64> {
    let genres = serde_json::to_string(&t.genres).unwrap_or_else(|_| "[]".into());
    conn.query_row(
        "INSERT INTO titles (tmdb_id, media_type, title, year, runtime, genres,
                             poster_path, backdrop_path, overview, vote_average, show_status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(tmdb_id, media_type) DO UPDATE SET
             title = excluded.title,
             year = excluded.year,
             runtime = COALESCE(excluded.runtime, titles.runtime),
             genres = CASE WHEN excluded.genres = '[]' THEN titles.genres ELSE excluded.genres END,
             poster_path = COALESCE(excluded.poster_path, titles.poster_path),
             backdrop_path = COALESCE(excluded.backdrop_path, titles.backdrop_path),
             overview = COALESCE(excluded.overview, titles.overview),
             vote_average = COALESCE(excluded.vote_average, titles.vote_average),
             show_status = COALESCE(excluded.show_status, titles.show_status),
             updated_at = datetime('now')
         RETURNING id",
        params![
            t.tmdb_id,
            t.media_type,
            t.title,
            t.year,
            t.runtime,
            genres,
            t.poster_path,
            t.backdrop_path,
            t.overview,
            t.vote_average,
            t.show_status
        ],
        |r| r.get(0),
    )
}

pub fn watchlist_add(conn: &Connection, t: &TitleInput) -> rusqlite::Result<i64> {
    let tx = conn.unchecked_transaction()?;
    let id = upsert_title(&tx, t)?;
    tx.execute(
        "INSERT INTO library_entries (title_id, on_watchlist) VALUES (?1, 1)
         ON CONFLICT(title_id) DO UPDATE SET on_watchlist = 1, updated_at = datetime('now')",
        params![id],
    )?;
    tx.commit()?;
    Ok(id)
}

/// Takes a title off the watchlist. The library entry is kept if it carries
/// anything of its own (a status other than planned, a rating or notes).
pub fn watchlist_remove(conn: &Connection, title_id: i64) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE library_entries SET on_watchlist = 0, priority = 0, updated_at = datetime('now')
         WHERE title_id = ?1",
        params![title_id],
    )?;
    tx.execute(
        "DELETE FROM library_entries
         WHERE title_id = ?1 AND on_watchlist = 0 AND status = 'planned'
           AND rating IS NULL AND notes IS NULL
           AND NOT EXISTS (SELECT 1 FROM watch_log l WHERE l.title_id = ?1)
           AND NOT EXISTS (SELECT 1 FROM episode_watches w
                           JOIN episodes e ON e.id = w.episode_id
                           JOIN seasons s ON s.id = e.season_id
                           WHERE s.title_id = ?1)",
        params![title_id],
    )?;
    tx.commit()
}

pub fn watchlist_set_priority(conn: &Connection, title_id: i64, priority: bool) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE library_entries SET priority = ?2, updated_at = datetime('now') WHERE title_id = ?1",
        params![title_id, priority as i64],
    )?;
    Ok(())
}

pub fn watchlist_list(conn: &Connection) -> rusqlite::Result<Vec<WatchItem>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.tmdb_id, t.media_type, t.title, t.year, t.runtime, t.genres,
                t.poster_path, t.backdrop_path, t.overview, e.priority, e.added_at,
                (SELECT MAX(p.picked_at) FROM pick_history p
                  WHERE p.title_id = t.id AND p.outcome = 'skipped')
         FROM library_entries e JOIN titles t ON t.id = e.title_id
         WHERE e.on_watchlist = 1
         ORDER BY e.priority DESC, e.added_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        let genres: String = r.get(6)?;
        Ok(WatchItem {
            id: r.get(0)?,
            tmdb_id: r.get(1)?,
            media_type: r.get(2)?,
            title: r.get(3)?,
            year: r.get(4)?,
            runtime: r.get(5)?,
            genres: serde_json::from_str(&genres).unwrap_or_default(),
            poster_path: r.get(7)?,
            backdrop_path: r.get(8)?,
            overview: r.get(9)?,
            priority: r.get::<_, i64>(10)? != 0,
            added_at: r.get(11)?,
            last_skipped_at: r.get(12)?,
        })
    })?;
    rows.collect()
}

pub fn pick_record(conn: &Connection, title_id: i64, outcome: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO pick_history (title_id, outcome) VALUES (?1, ?2)",
        params![title_id, outcome],
    )?;
    Ok(())
}

pub fn title_exists(conn: &Connection, title_id: i64) -> rusqlite::Result<bool> {
    conn.query_row("SELECT 1 FROM titles WHERE id = ?1", params![title_id], |_| Ok(()))
        .optional()
        .map(|o| o.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn sample() -> TitleInput {
        TitleInput {
            tmdb_id: 27205,
            media_type: "movie".into(),
            title: "Inception".into(),
            year: Some(2010),
            runtime: Some(148),
            genres: vec!["Action".into(), "Science Fiction".into()],
            poster_path: Some("/p.jpg".into()),
            backdrop_path: None,
            overview: None,
            vote_average: None,
            show_status: None,
        }
    }

    #[test]
    fn watchlist_round_trip() {
        let conn = mem();
        let id = watchlist_add(&conn, &sample()).unwrap();
        assert_eq!(watchlist_add(&conn, &sample()).unwrap(), id, "re-adding must not duplicate");
        watchlist_set_priority(&conn, id, true).unwrap();
        pick_record(&conn, id, "skipped").unwrap();
        let list = watchlist_list(&conn).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].priority);
        assert_eq!(list[0].genres.len(), 2);
        assert!(list[0].last_skipped_at.is_some());
        watchlist_remove(&conn, id).unwrap();
        assert!(watchlist_list(&conn).unwrap().is_empty());
        assert!(title_exists(&conn, id).unwrap());
    }

    #[test]
    fn migrations_are_idempotent() {
        let conn = mem();
        migrate(&conn).unwrap();
        set_setting(&conn, "region", "CH").unwrap();
        set_setting(&conn, "region", "MA").unwrap();
        assert_eq!(get_settings(&conn).unwrap()["region"], "MA");
    }
}
