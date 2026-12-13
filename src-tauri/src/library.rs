//! Library: what you have watched. Movie viewings go to `watch_log`; series
//! progress is tracked per episode in `episode_watches`. Status changes that
//! follow from progress (planned → watching → completed) happen here so every
//! caller gets the same rules.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const STATUSES: [&str; 5] = ["planned", "watching", "completed", "on_hold", "dropped"];

/// Episodes count as aired when TMDB gives an air date on or before today (UTC).
const AIRED: &str = "e.air_date IS NOT NULL AND e.air_date <> '' AND e.air_date <= date('now')";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeInput {
    pub episode_number: i64,
    pub name: Option<String>,
    pub air_date: Option<String>,
    pub runtime: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonInput {
    pub season_number: i64,
    pub name: Option<String>,
    pub episode_count: Option<i64>,
    pub air_date: Option<String>,
    pub poster_path: Option<String>,
    #[serde(default)]
    pub episodes: Vec<EpisodeInput>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryState {
    pub status: String,
    pub on_watchlist: bool,
    pub priority: bool,
    pub rating: Option<f64>,
    pub notes: Option<String>,
    pub added_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeRow {
    pub episode_number: i64,
    pub name: Option<String>,
    pub air_date: Option<String>,
    pub runtime: Option<i64>,
    pub aired: bool,
    pub watch_count: i64,
    pub last_watched_at: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonRow {
    pub season_number: i64,
    pub name: Option<String>,
    pub episode_count: Option<i64>,
    pub air_date: Option<String>,
    pub poster_path: Option<String>,
    pub episodes: Vec<EpisodeRow>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NextEpisode {
    pub season_number: i64,
    pub episode_number: i64,
    pub name: Option<String>,
    pub air_date: Option<String>,
    pub aired: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogRow {
    pub id: i64,
    pub watched_on: String,
    pub rating: Option<f64>,
    pub note: Option<String>,
    pub is_rewatch: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleState {
    pub title_id: i64,
    pub entry: Option<EntryState>,
    pub seasons: Vec<SeasonRow>,
    pub log: Vec<LogRow>,
    pub next_episode: Option<NextEpisode>,
    pub watched_episodes: i64,
    pub aired_episodes: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItem {
    pub id: i64,
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub year: Option<i64>,
    pub runtime: Option<i64>,
    pub genres: Vec<String>,
    pub poster_path: Option<String>,
    pub backdrop_path: Option<String>,
    pub status: String,
    pub rating: Option<f64>,
    pub watch_count: i64,
    pub watched_episodes: i64,
    pub aired_episodes: i64,
    pub watched_minutes: i64,
    pub next_episode: Option<NextEpisode>,
    pub last_activity: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryRow {
    pub kind: String,
    pub log_id: Option<i64>,
    pub title_id: i64,
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub poster_path: Option<String>,
    pub day: String,
    pub rating: Option<f64>,
    pub note: Option<String>,
    pub is_rewatch: bool,
    pub episode_count: i64,
    pub first_episode: Option<String>,
    pub last_episode: Option<String>,
}

fn ensure_entry(conn: &Connection, title_id: i64) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO library_entries (title_id) VALUES (?1) ON CONFLICT(title_id) DO NOTHING",
        params![title_id],
    )?;
    Ok(())
}

fn entry(conn: &Connection, title_id: i64) -> rusqlite::Result<Option<EntryState>> {
    conn.query_row(
        "SELECT status, on_watchlist, priority, rating, notes, added_at
         FROM library_entries WHERE title_id = ?1",
        params![title_id],
        |r| {
            Ok(EntryState {
                status: r.get(0)?,
                on_watchlist: r.get::<_, i64>(1)? != 0,
                priority: r.get::<_, i64>(2)? != 0,
                rating: r.get(3)?,
                notes: r.get(4)?,
                added_at: r.get(5)?,
            })
        },
    )
    .optional()
}

fn episode_counts(conn: &Connection, title_id: i64) -> rusqlite::Result<(i64, i64)> {
    conn.query_row(
        &format!(
            "SELECT
               COUNT(DISTINCT CASE WHEN w.episode_id IS NOT NULL THEN e.id END),
               COUNT(DISTINCT CASE WHEN {AIRED} THEN e.id END)
             FROM episodes e
             JOIN seasons s ON s.id = e.season_id
             LEFT JOIN episode_watches w ON w.episode_id = e.id
             WHERE s.title_id = ?1 AND s.season_number > 0"
        ),
        params![title_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

/// First unwatched episode (specials excluded), whether or not it has aired yet.
pub fn next_episode(conn: &Connection, title_id: i64) -> rusqlite::Result<Option<NextEpisode>> {
    conn.query_row(
        &format!(
            "SELECT s.season_number, e.episode_number, e.name, e.air_date, ({AIRED})
             FROM episodes e JOIN seasons s ON s.id = e.season_id
             WHERE s.title_id = ?1 AND s.season_number > 0
               AND NOT EXISTS (SELECT 1 FROM episode_watches w WHERE w.episode_id = e.id)
             ORDER BY s.season_number, e.episode_number
             LIMIT 1"
        ),
        params![title_id],
        |r| {
            Ok(NextEpisode {
                season_number: r.get(0)?,
                episode_number: r.get(1)?,
                name: r.get(2)?,
                air_date: r.get(3)?,
                aired: r.get::<_, i64>(4)? != 0,
            })
        },
    )
    .optional()
}

/// Moves the entry's status to match episode progress, and takes the series
/// off the watchlist once you have started it.
pub(crate) fn reconcile_series(conn: &Connection, title_id: i64) -> rusqlite::Result<()> {
    ensure_entry(conn, title_id)?;
    let (watched, aired) = episode_counts(conn, title_id)?;
    let status: String =
        conn.query_row("SELECT status FROM library_entries WHERE title_id = ?1", params![title_id], |r| r.get(0))?;
    let show_status: Option<String> =
        conn.query_row("SELECT show_status FROM titles WHERE id = ?1", params![title_id], |r| r.get(0))?;
    let finished_show = matches!(show_status.as_deref(), Some("Ended") | Some("Canceled"));
    let next = if watched == 0 {
        if status == "watching" || status == "completed" { "planned" } else { status.as_str() }
    } else if aired > 0 && watched >= aired && finished_show {
        "completed"
    } else if status == "planned" || status == "completed" {
        "watching"
    } else {
        status.as_str()
    }
    .to_string();
    conn.execute(
        "UPDATE library_entries
         SET status = ?2,
             on_watchlist = CASE WHEN ?3 > 0 THEN 0 ELSE on_watchlist END,
             updated_at = datetime('now')
         WHERE title_id = ?1",
        params![title_id, next, watched],
    )?;
    Ok(())
}

pub fn title_state(conn: &Connection, title_id: i64) -> rusqlite::Result<TitleState> {
    let mut seasons = Vec::new();
    {
        let mut st = conn.prepare(
            "SELECT id, season_number, name, episode_count, air_date, poster_path
             FROM seasons WHERE title_id = ?1 ORDER BY season_number = 0, season_number",
        )?;
        let rows = st.query_map(params![title_id], |r| {
            Ok((r.get::<_, i64>(0)?, SeasonRow {
                season_number: r.get(1)?,
                name: r.get(2)?,
                episode_count: r.get(3)?,
                air_date: r.get(4)?,
                poster_path: r.get(5)?,
                episodes: Vec::new(),
            }))
        })?;
        let mut ep = conn.prepare(&format!(
            "SELECT e.episode_number, e.name, e.air_date, e.runtime, ({AIRED}),
                    COUNT(w.id), MAX(w.watched_at)
             FROM episodes e LEFT JOIN episode_watches w ON w.episode_id = e.id
             WHERE e.season_id = ?1
             GROUP BY e.id ORDER BY e.episode_number"
        ))?;
        for row in rows {
            let (season_id, mut season) = row?;
            season.episodes = ep
                .query_map(params![season_id], |r| {
                    Ok(EpisodeRow {
                        episode_number: r.get(0)?,
                        name: r.get(1)?,
                        air_date: r.get(2)?,
                        runtime: r.get(3)?,
                        aired: r.get::<_, i64>(4)? != 0,
                        watch_count: r.get(5)?,
                        last_watched_at: r.get(6)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;
            seasons.push(season);
        }
    }
    let log = conn
        .prepare(
            "SELECT id, watched_on, rating, note, is_rewatch FROM watch_log
             WHERE title_id = ?1 ORDER BY watched_on DESC, id DESC",
        )?
        .query_map(params![title_id], |r| {
            Ok(LogRow {
                id: r.get(0)?,
                watched_on: r.get(1)?,
                rating: r.get(2)?,
                note: r.get(3)?,
                is_rewatch: r.get::<_, i64>(4)? != 0,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let (watched_episodes, aired_episodes) = episode_counts(conn, title_id)?;
    Ok(TitleState {
        title_id,
        entry: entry(conn, title_id)?,
        seasons,
        log,
        next_episode: next_episode(conn, title_id)?,
        watched_episodes,
        aired_episodes,
    })
}

/// Stores the season and episode lists fetched from TMDB. Watch history is
/// keyed to episode rows, so existing rows are updated, never replaced.
pub fn series_sync(conn: &Connection, title_id: i64, seasons: &[SeasonInput]) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    {
        let mut up_season = tx.prepare(
            "INSERT INTO seasons (title_id, season_number, name, episode_count, air_date, poster_path)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(title_id, season_number) DO UPDATE SET
                 name = excluded.name, episode_count = excluded.episode_count,
                 air_date = excluded.air_date, poster_path = excluded.poster_path
             RETURNING id",
        )?;
        let mut up_episode = tx.prepare(
            "INSERT INTO episodes (season_id, episode_number, name, air_date, runtime)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(season_id, episode_number) DO UPDATE SET
                 name = excluded.name, air_date = excluded.air_date,
                 runtime = COALESCE(excluded.runtime, episodes.runtime)",
        )?;
        for s in seasons {
            let season_id: i64 = up_season.query_row(
                params![title_id, s.season_number, s.name, s.episode_count, s.air_date, s.poster_path],
                |r| r.get(0),
            )?;
            for e in &s.episodes {
                up_episode.execute(params![season_id, e.episode_number, e.name, e.air_date, e.runtime])?;
            }
        }
    }
    tx.commit()
}

fn episode_id(conn: &Connection, title_id: i64, season: i64, episode: i64) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id
         WHERE s.title_id = ?1 AND s.season_number = ?2 AND e.episode_number = ?3",
        params![title_id, season, episode],
        |r| r.get(0),
    )
    .optional()
}

pub fn episode_set_watched(conn: &Connection, title_id: i64, season: i64, episode: i64, watched: bool) -> rusqlite::Result<bool> {
    let Some(id) = episode_id(conn, title_id, season, episode)? else {
        return Ok(false);
    };
    let tx = conn.unchecked_transaction()?;
    if watched {
        tx.execute(
            "INSERT INTO episode_watches (episode_id)
             SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM episode_watches WHERE episode_id = ?1)",
            params![id],
        )?;
    } else {
        tx.execute("DELETE FROM episode_watches WHERE episode_id = ?1", params![id])?;
    }
    reconcile_series(&tx, title_id)?;
    tx.commit()?;
    Ok(true)
}

/// Marks every aired episode of a season watched, or clears the whole season.
pub fn season_set_watched(conn: &Connection, title_id: i64, season: i64, watched: bool) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    if watched {
        tx.execute(
            &format!(
                "INSERT INTO episode_watches (episode_id)
                 SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id
                 WHERE s.title_id = ?1 AND s.season_number = ?2 AND {AIRED}
                   AND NOT EXISTS (SELECT 1 FROM episode_watches w WHERE w.episode_id = e.id)"
            ),
            params![title_id, season],
        )?;
    } else {
        tx.execute(
            "DELETE FROM episode_watches WHERE episode_id IN (
                 SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id
                 WHERE s.title_id = ?1 AND s.season_number = ?2)",
            params![title_id, season],
        )?;
    }
    reconcile_series(&tx, title_id)?;
    tx.commit()
}

/// "I've seen everything up to here": marks all aired episodes before and
/// including the given one (specials excluded). These viewings happened at
/// some earlier, unknown time, so they are stored as backfill (no diary date).
pub fn mark_up_to(conn: &Connection, title_id: i64, season: i64, episode: i64) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        &format!(
            "INSERT INTO episode_watches (episode_id, backfill)
             SELECT e.id, 1 FROM episodes e JOIN seasons s ON s.id = e.season_id
             WHERE s.title_id = ?1 AND s.season_number > 0 AND {AIRED}
               AND (s.season_number < ?2 OR (s.season_number = ?2 AND e.episode_number <= ?3))
               AND NOT EXISTS (SELECT 1 FROM episode_watches w WHERE w.episode_id = e.id)"
        ),
        params![title_id, season, episode],
    )?;
    reconcile_series(&tx, title_id)?;
    tx.commit()
}

/// Logs a movie viewing (diary entry). Marks the movie completed and takes it
/// off the watchlist. A rating given here also becomes the movie's rating.
pub fn movie_log_watch(
    conn: &Connection,
    title_id: i64,
    watched_on: &str,
    rating: Option<f64>,
    note: Option<&str>,
) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    ensure_entry(&tx, title_id)?;
    let seen_before: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM watch_log WHERE title_id = ?1)",
        params![title_id],
        |r| r.get(0),
    )?;
    tx.execute(
        "INSERT INTO watch_log (title_id, watched_on, rating, note, is_rewatch) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![title_id, watched_on, rating, note.filter(|n| !n.trim().is_empty()), seen_before as i64],
    )?;
    tx.execute(
        "UPDATE library_entries
         SET status = 'completed', on_watchlist = 0, priority = 0,
             rating = COALESCE(?2, rating), updated_at = datetime('now')
         WHERE title_id = ?1",
        params![title_id, rating],
    )?;
    tx.commit()
}

/// Deletes a diary entry and returns its title id. A movie with no viewings
/// left goes back to "planned".
pub fn log_delete(conn: &Connection, log_id: i64) -> rusqlite::Result<Option<i64>> {
    let tx = conn.unchecked_transaction()?;
    let title_id: Option<i64> = tx
        .query_row("SELECT title_id FROM watch_log WHERE id = ?1", params![log_id], |r| r.get(0))
        .optional()?;
    if let Some(t) = title_id {
        tx.execute("DELETE FROM watch_log WHERE id = ?1", params![log_id])?;
        tx.execute(
            "UPDATE watch_log SET is_rewatch = 0
             WHERE id = (SELECT id FROM watch_log WHERE title_id = ?1 ORDER BY watched_on, id LIMIT 1)",
            params![t],
        )?;
        tx.execute(
            "UPDATE library_entries SET status = 'planned', updated_at = datetime('now')
             WHERE title_id = ?1 AND status = 'completed'
               AND (SELECT media_type FROM titles WHERE id = ?1) = 'movie'
               AND NOT EXISTS (SELECT 1 FROM watch_log WHERE title_id = ?1)",
            params![t],
        )?;
    }
    tx.commit()?;
    Ok(title_id)
}

/// Saves status, rating and notes from the detail sheet.
pub fn entry_save(
    conn: &Connection,
    title_id: i64,
    status: &str,
    rating: Option<f64>,
    notes: Option<&str>,
) -> rusqlite::Result<()> {
    ensure_entry(conn, title_id)?;
    conn.execute(
        "UPDATE library_entries
         SET status = ?2, rating = ?3, notes = ?4,
             on_watchlist = CASE WHEN ?2 IN ('watching', 'completed', 'dropped') THEN 0 ELSE on_watchlist END,
             updated_at = datetime('now')
         WHERE title_id = ?1",
        params![title_id, status, rating, notes.filter(|n| !n.trim().is_empty())],
    )?;
    Ok(())
}

pub fn library_list(conn: &Connection) -> rusqlite::Result<Vec<LibraryItem>> {
    let mut st = conn.prepare(
        "SELECT t.id, t.tmdb_id, t.media_type, t.title, t.year, t.runtime, t.genres,
                t.poster_path, t.backdrop_path, le.status, le.rating,
                (SELECT COUNT(*) FROM watch_log l WHERE l.title_id = t.id),
                (SELECT COALESCE(SUM(COALESCE(e.runtime, t.runtime, 0)), 0)
                   FROM episode_watches w JOIN episodes e ON e.id = w.episode_id
                   JOIN seasons s ON s.id = e.season_id WHERE s.title_id = t.id),
                MAX(le.updated_at,
                    COALESCE((SELECT MAX(l.watched_on) FROM watch_log l WHERE l.title_id = t.id), ''),
                    COALESCE((SELECT MAX(w.watched_at) FROM episode_watches w
                               JOIN episodes e ON e.id = w.episode_id
                               JOIN seasons s ON s.id = e.season_id WHERE s.title_id = t.id), ''))
         FROM library_entries le JOIN titles t ON t.id = le.title_id
         WHERE le.status <> 'planned'
            OR EXISTS (SELECT 1 FROM watch_log l WHERE l.title_id = t.id)
         ORDER BY 14 DESC",
    )?;
    let rows = st.query_map([], |r| {
        let genres: String = r.get(6)?;
        let runtime: Option<i64> = r.get(5)?;
        let watch_count: i64 = r.get(11)?;
        let episode_minutes: i64 = r.get(12)?;
        let media_type: String = r.get(2)?;
        let status: String = r.get(9)?;
        // A movie marked completed without a dated viewing (e.g. imported) still counts once.
        let views = if media_type == "movie" && status == "completed" { watch_count.max(1) } else { watch_count };
        Ok(LibraryItem {
            id: r.get(0)?,
            tmdb_id: r.get(1)?,
            media_type,
            title: r.get(3)?,
            year: r.get(4)?,
            runtime,
            genres: serde_json::from_str(&genres).unwrap_or_default(),
            poster_path: r.get(7)?,
            backdrop_path: r.get(8)?,
            status,
            rating: r.get(10)?,
            watch_count,
            watched_episodes: 0,
            aired_episodes: 0,
            watched_minutes: episode_minutes + views * runtime.unwrap_or(0),
            next_episode: None,
            last_activity: r.get(13)?,
        })
    })?;
    let mut items: Vec<LibraryItem> = rows.collect::<rusqlite::Result<_>>()?;
    for item in items.iter_mut().filter(|i| i.media_type == "tv") {
        let (w, a) = episode_counts(conn, item.id)?;
        item.watched_episodes = w;
        item.aired_episodes = a;
        item.next_episode = next_episode(conn, item.id)?;
    }
    Ok(items)
}

pub fn diary(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<DiaryRow>> {
    let mut st = conn.prepare(
        "SELECT 'movie', l.id, t.id, t.tmdb_id, t.media_type, t.title, t.poster_path,
                l.watched_on AS day, l.rating, l.note, l.is_rewatch, 0, NULL, NULL, l.id AS ord
         FROM watch_log l JOIN titles t ON t.id = l.title_id
         UNION ALL
         SELECT 'episodes', NULL, t.id, t.tmdb_id, t.media_type, t.title, t.poster_path,
                date(w.watched_at) AS day, NULL, NULL, 0, COUNT(*),
                MIN(printf('S%02dE%02d', s.season_number, e.episode_number)),
                MAX(printf('S%02dE%02d', s.season_number, e.episode_number)),
                MAX(w.id) AS ord
         FROM episode_watches w JOIN episodes e ON e.id = w.episode_id
         JOIN seasons s ON s.id = e.season_id JOIN titles t ON t.id = s.title_id
         WHERE w.backfill = 0
         GROUP BY t.id, date(w.watched_at)
         ORDER BY day DESC, ord DESC
         LIMIT ?1",
    )?;
    let rows = st.query_map(params![limit], |r| {
        Ok(DiaryRow {
            kind: r.get(0)?,
            log_id: r.get(1)?,
            title_id: r.get(2)?,
            tmdb_id: r.get(3)?,
            media_type: r.get(4)?,
            title: r.get(5)?,
            poster_path: r.get(6)?,
            day: r.get(7)?,
            rating: r.get(8)?,
            note: r.get(9)?,
            is_rewatch: r.get::<_, i64>(10)? != 0,
            episode_count: r.get(11)?,
            first_episode: r.get(12)?,
            last_episode: r.get(13)?,
        })
    })?;
    rows.collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatTitle {
    pub id: i64,
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub year: Option<i64>,
    pub runtime: Option<i64>,
    pub genres: Vec<String>,
    pub poster_path: Option<String>,
    pub backdrop_path: Option<String>,
    pub status: String,
    pub rating: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieView {
    pub title_id: i64,
    pub day: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpisodeView {
    pub title_id: i64,
    /// None for backfilled viewings (date unknown).
    pub day: Option<String>,
    pub runtime: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub name: String,
    pub role: String,
    pub ord: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonCredit {
    pub title_id: i64,
    pub name: String,
    pub role: String,
}

/// Raw material for the Stats screen; the aggregation runs in the UI
/// (src/lib/stats.ts) so the browser preview shares the same code.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsData {
    pub titles: Vec<StatTitle>,
    pub movie_views: Vec<MovieView>,
    pub episode_views: Vec<EpisodeView>,
    pub people: Vec<PersonCredit>,
    pub people_synced: Vec<i64>,
}

pub fn stats_data(conn: &Connection) -> rusqlite::Result<StatsData> {
    let titles = conn
        .prepare(
            "SELECT t.id, t.tmdb_id, t.media_type, t.title, t.year, t.runtime, t.genres,
                    t.poster_path, t.backdrop_path, le.status, le.rating
             FROM library_entries le JOIN titles t ON t.id = le.title_id",
        )?
        .query_map([], |r| {
            let genres: String = r.get(6)?;
            Ok(StatTitle {
                id: r.get(0)?,
                tmdb_id: r.get(1)?,
                media_type: r.get(2)?,
                title: r.get(3)?,
                year: r.get(4)?,
                runtime: r.get(5)?,
                genres: serde_json::from_str(&genres).unwrap_or_default(),
                poster_path: r.get(7)?,
                backdrop_path: r.get(8)?,
                status: r.get(9)?,
                rating: r.get(10)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let movie_views = conn
        .prepare("SELECT title_id, watched_on FROM watch_log")?
        .query_map([], |r| Ok(MovieView { title_id: r.get(0)?, day: r.get(1)? }))?
        .collect::<rusqlite::Result<_>>()?;
    let episode_views = conn
        .prepare(
            "SELECT s.title_id, CASE WHEN w.backfill = 0 THEN date(w.watched_at) END,
                    COALESCE(e.runtime, t.runtime)
             FROM episode_watches w JOIN episodes e ON e.id = w.episode_id
             JOIN seasons s ON s.id = e.season_id JOIN titles t ON t.id = s.title_id
             WHERE s.season_number > 0",
        )?
        .query_map([], |r| Ok(EpisodeView { title_id: r.get(0)?, day: r.get(1)?, runtime: r.get(2)? }))?
        .collect::<rusqlite::Result<_>>()?;
    let people = conn
        .prepare("SELECT title_id, name, role FROM title_people")?
        .query_map([], |r| Ok(PersonCredit { title_id: r.get(0)?, name: r.get(1)?, role: r.get(2)? }))?
        .collect::<rusqlite::Result<_>>()?;
    let people_synced = conn
        .prepare("SELECT title_id FROM title_people_synced")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(StatsData { titles, movie_views, episode_views, people, people_synced })
}

/// Replaces the stored cast and crew of one title.
pub fn people_sync(conn: &Connection, title_id: i64, people: &[Person]) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM title_people WHERE title_id = ?1", params![title_id])?;
    {
        let mut ins = tx.prepare(
            "INSERT OR IGNORE INTO title_people (title_id, name, role, ord) VALUES (?1, ?2, ?3, ?4)",
        )?;
        for p in people.iter().filter(|p| matches!(p.role.as_str(), "cast" | "director" | "creator")) {
            ins.execute(params![title_id, p.name, p.role, p.ord])?;
        }
    }
    tx.execute(
        "INSERT INTO title_people_synced (title_id) VALUES (?1)
         ON CONFLICT(title_id) DO UPDATE SET synced_at = datetime('now')",
        params![title_id],
    )?;
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{self, TitleInput};

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        db::migrate(&conn).unwrap();
        conn
    }

    fn title(conn: &Connection, media_type: &str, show_status: Option<&str>) -> i64 {
        db::upsert_title(
            conn,
            &TitleInput {
                tmdb_id: 1,
                media_type: media_type.into(),
                title: "Test".into(),
                year: Some(2024),
                runtime: Some(50),
                genres: vec![],
                poster_path: None,
                backdrop_path: None,
                overview: None,
                vote_average: None,
                show_status: show_status.map(Into::into),
            },
        )
        .unwrap()
    }

    fn ep(n: i64, date: &str) -> EpisodeInput {
        EpisodeInput { episode_number: n, name: Some(format!("Ep {n}")), air_date: Some(date.into()), runtime: Some(45) }
    }

    fn seasons() -> Vec<SeasonInput> {
        vec![
            SeasonInput { season_number: 0, name: Some("Specials".into()), episode_count: Some(1), air_date: None, poster_path: None, episodes: vec![ep(1, "2020-01-01")] },
            SeasonInput { season_number: 1, name: None, episode_count: Some(3), air_date: None, poster_path: None, episodes: vec![ep(1, "2020-01-01"), ep(2, "2020-01-08"), ep(3, "2020-01-15")] },
            SeasonInput { season_number: 2, name: None, episode_count: Some(2), air_date: None, poster_path: None, episodes: vec![ep(1, "2021-01-01"), ep(2, "2999-01-01")] },
        ]
    }

    #[test]
    fn series_progress_and_status() {
        let conn = mem();
        let id = title(&conn, "tv", Some("Returning Series"));
        db::watchlist_add(&conn, &TitleInput { tmdb_id: 1, media_type: "tv".into(), title: "Test".into(), year: None, runtime: None, genres: vec![], poster_path: None, backdrop_path: None, overview: None, vote_average: None, show_status: None }).unwrap();
        series_sync(&conn, id, &seasons()).unwrap();
        series_sync(&conn, id, &seasons()).unwrap(); // idempotent

        let s = title_state(&conn, id).unwrap();
        assert_eq!((s.watched_episodes, s.aired_episodes), (0, 4), "specials and future episodes don't count");
        assert_eq!(s.next_episode.as_ref().map(|n| (n.season_number, n.episode_number)), Some((1, 1)));

        assert!(episode_set_watched(&conn, id, 1, 1, true).unwrap());
        let s = title_state(&conn, id).unwrap();
        let e = s.entry.unwrap();
        assert_eq!(e.status, "watching");
        assert!(!e.on_watchlist, "starting a series takes it off the watchlist");

        mark_up_to(&conn, id, 2, 1).unwrap();
        let s = title_state(&conn, id).unwrap();
        assert_eq!(s.watched_episodes, 4);
        let next = s.next_episode.unwrap();
        assert_eq!((next.season_number, next.episode_number, next.aired), (2, 2, false));
        assert_eq!(s.entry.unwrap().status, "watching", "returning series stays watching");

        season_set_watched(&conn, id, 1, false).unwrap();
        assert_eq!(title_state(&conn, id).unwrap().watched_episodes, 1);
        season_set_watched(&conn, id, 2, false).unwrap();
        assert_eq!(title_state(&conn, id).unwrap().entry.unwrap().status, "planned");
        assert!(!episode_set_watched(&conn, id, 9, 9, true).unwrap(), "unknown episode is reported");
    }

    #[test]
    fn ended_series_completes() {
        let conn = mem();
        let id = title(&conn, "tv", Some("Ended"));
        series_sync(&conn, id, &seasons()).unwrap();
        season_set_watched(&conn, id, 1, true).unwrap();
        season_set_watched(&conn, id, 2, true).unwrap();
        assert_eq!(title_state(&conn, id).unwrap().entry.unwrap().status, "completed");
        let lib = library_list(&conn).unwrap();
        assert_eq!(lib.len(), 1);
        assert_eq!(lib[0].watched_minutes, 4 * 45);
        let d = diary(&conn, 10).unwrap();
        assert_eq!(d.len(), 1);
        assert_eq!(d[0].episode_count, 4);
        assert_eq!(d[0].first_episode.as_deref(), Some("S01E01"));
        assert_eq!(d[0].last_episode.as_deref(), Some("S02E01"));
    }

    #[test]
    fn movie_diary_and_rewatch() {
        let conn = mem();
        let id = title(&conn, "movie", None);
        movie_log_watch(&conn, id, "2026-11-01", Some(4.5), Some("  ")).unwrap();
        movie_log_watch(&conn, id, "2026-12-01", None, Some("Better the second time")).unwrap();
        let s = title_state(&conn, id).unwrap();
        let e = s.entry.as_ref().unwrap();
        assert_eq!(e.status, "completed");
        assert_eq!(e.rating, Some(4.5), "a log without rating keeps the old rating");
        assert_eq!(s.log.len(), 2);
        assert!(s.log[0].is_rewatch && !s.log[1].is_rewatch);
        assert!(s.log[1].note.is_none(), "blank notes are not stored");
        let lib = library_list(&conn).unwrap();
        assert_eq!((lib[0].watch_count, lib[0].watched_minutes), (2, 100));

        let older = s.log[1].id;
        assert_eq!(log_delete(&conn, older).unwrap(), Some(id));
        let s = title_state(&conn, id).unwrap();
        assert!(!s.log[0].is_rewatch, "the remaining viewing becomes the first one");
        log_delete(&conn, s.log[0].id).unwrap();
        assert_eq!(title_state(&conn, id).unwrap().entry.unwrap().status, "planned");
        assert_eq!(log_delete(&conn, 999).unwrap(), None);
    }

    #[test]
    fn backfill_stays_out_of_diary_and_stats_data_is_complete() {
        let conn = mem();
        let id = title(&conn, "tv", Some("Returning Series"));
        series_sync(&conn, id, &seasons()).unwrap();
        mark_up_to(&conn, id, 1, 3).unwrap();
        episode_set_watched(&conn, id, 2, 1, true).unwrap();
        let d = diary(&conn, 10).unwrap();
        assert_eq!(d.len(), 1, "only the single dated episode is in the diary");
        assert_eq!(d[0].episode_count, 1);
        let s = stats_data(&conn).unwrap();
        assert_eq!(s.episode_views.len(), 4);
        assert_eq!(s.episode_views.iter().filter(|v| v.day.is_none()).count(), 3);
        people_sync(
            &conn,
            id,
            &[
                Person { name: "A".into(), role: "cast".into(), ord: 0 },
                Person { name: "A".into(), role: "cast".into(), ord: 1 },
                Person { name: "B".into(), role: "creator".into(), ord: 0 },
                Person { name: "C".into(), role: "grip".into(), ord: 0 },
            ],
        )
        .unwrap();
        let s = stats_data(&conn).unwrap();
        assert_eq!(s.people.len(), 2, "duplicates and unknown roles are dropped");
        assert_eq!(s.people_synced, vec![id]);
    }

    #[test]
    fn migration_marks_bulk_ticks_as_backfill() {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        // Build a v2 database with 25 episodes ticked in the same second and one ticked alone.
        for sql in &db::MIGRATIONS[..2] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 2).unwrap();
        conn.execute_batch(
            "INSERT INTO titles (id, tmdb_id, media_type, title) VALUES (1, 1, 'tv', 'T');
             INSERT INTO seasons (id, title_id, season_number) VALUES (1, 1, 1);",
        )
        .unwrap();
        for n in 1..=26 {
            conn.execute("INSERT INTO episodes (id, season_id, episode_number) VALUES (?1, 1, ?1)", params![n]).unwrap();
        }
        for n in 1..=25 {
            conn.execute("INSERT INTO episode_watches (episode_id, watched_at) VALUES (?1, '2026-12-06 20:00:00')", params![n]).unwrap();
        }
        conn.execute("INSERT INTO episode_watches (episode_id, watched_at) VALUES (26, '2026-12-06 21:00:00')", []).unwrap();
        // An import run: 5 short series, 2 episodes each, within one minute.
        for t in 2..=6 {
            conn.execute("INSERT INTO titles (id, tmdb_id, media_type, title) VALUES (?1, ?1, 'tv', 'S')", params![t]).unwrap();
            conn.execute("INSERT INTO seasons (id, title_id, season_number) VALUES (?1, ?1, 1)", params![t]).unwrap();
            for n in 1..=2 {
                let ep = t * 100 + n;
                conn.execute("INSERT INTO episodes (id, season_id, episode_number) VALUES (?1, ?2, ?3)", params![ep, t, n]).unwrap();
                conn.execute(
                    "INSERT INTO episode_watches (episode_id, watched_at) VALUES (?1, ?2)",
                    params![ep, format!("2026-12-06 22:15:{:02}", t * 5)],
                )
                .unwrap();
            }
        }
        db::migrate(&conn).unwrap();
        let backfilled: i64 = conn.query_row("SELECT COUNT(*) FROM episode_watches WHERE backfill = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(backfilled, 25 + 10, "bulk same-second ticks and the import minute are backfill; the lone tick isn't");
    }

    #[test]
    fn entry_save_rules() {
        let conn = mem();
        let id = title(&conn, "movie", None);
        db::watchlist_set_priority(&conn, id, true).unwrap();
        entry_save(&conn, id, "on_hold", Some(3.0), Some("later")).unwrap();
        db::watchlist_add(&conn, &TitleInput { tmdb_id: 1, media_type: "movie".into(), title: "Test".into(), year: None, runtime: None, genres: vec![], poster_path: None, backdrop_path: None, overview: None, vote_average: None, show_status: None }).unwrap();
        assert!(title_state(&conn, id).unwrap().entry.unwrap().on_watchlist);
        entry_save(&conn, id, "dropped", None, None).unwrap();
        let e = title_state(&conn, id).unwrap().entry.unwrap();
        assert!(!e.on_watchlist && e.rating.is_none() && e.notes.is_none());
        assert_eq!(library_list(&conn).unwrap().len(), 1, "dropped titles show in the library");
        entry_save(&conn, id, "completed", Some(5.0), None).unwrap();
        let lib = library_list(&conn).unwrap();
        assert_eq!((lib[0].watch_count, lib[0].watched_minutes), (0, 50), "imported completed movie counts once");
    }
}
