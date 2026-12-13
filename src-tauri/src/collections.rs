//! 0.7.0: removing titles from the library (with undo), replacing a title that
//! was matched to the wrong TMDB entry, custom lists, and CSV export.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::{self, TitleInput};
use crate::library;

// ───────────────────────────── Remove + undo ─────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EntrySnapshot {
    pub status: String,
    pub on_watchlist: bool,
    pub priority: bool,
    pub rating: Option<f64>,
    pub notes: Option<String>,
    pub added_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LogSnapshot {
    pub id: i64,
    pub watched_on: String,
    pub rating: Option<f64>,
    pub note: Option<String>,
    pub is_rewatch: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WatchSnapshot {
    pub id: i64,
    pub episode_id: i64,
    pub watched_at: String,
    pub backfill: bool,
}

/// Everything "Remove from library" deleted for one title, so Undo can put it
/// back exactly (same ids and dates).
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RemovedTitle {
    pub title_id: i64,
    pub title: String,
    pub entry: Option<EntrySnapshot>,
    pub logs: Vec<LogSnapshot>,
    pub episode_watches: Vec<WatchSnapshot>,
}

fn snapshot(conn: &Connection, title_id: i64) -> rusqlite::Result<RemovedTitle> {
    let title: String = conn.query_row("SELECT title FROM titles WHERE id = ?1", params![title_id], |r| r.get(0))?;
    let entry = conn
        .query_row(
            "SELECT status, on_watchlist, priority, rating, notes, added_at, updated_at
             FROM library_entries WHERE title_id = ?1",
            params![title_id],
            |r| {
                Ok(EntrySnapshot {
                    status: r.get(0)?,
                    on_watchlist: r.get::<_, i64>(1)? != 0,
                    priority: r.get::<_, i64>(2)? != 0,
                    rating: r.get(3)?,
                    notes: r.get(4)?,
                    added_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            },
        )
        .optional()?;
    let logs = conn
        .prepare("SELECT id, watched_on, rating, note, is_rewatch FROM watch_log WHERE title_id = ?1 ORDER BY id")?
        .query_map(params![title_id], |r| {
            Ok(LogSnapshot {
                id: r.get(0)?,
                watched_on: r.get(1)?,
                rating: r.get(2)?,
                note: r.get(3)?,
                is_rewatch: r.get::<_, i64>(4)? != 0,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let episode_watches = conn
        .prepare(
            "SELECT w.id, w.episode_id, w.watched_at, w.backfill
             FROM episode_watches w JOIN episodes e ON e.id = w.episode_id
             JOIN seasons s ON s.id = e.season_id
             WHERE s.title_id = ?1 ORDER BY w.id",
        )?
        .query_map(params![title_id], |r| {
            Ok(WatchSnapshot {
                id: r.get(0)?,
                episode_id: r.get(1)?,
                watched_at: r.get(2)?,
                backfill: r.get::<_, i64>(3)? != 0,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(RemovedTitle { title_id, title, entry, logs, episode_watches })
}

/// Removes titles from the library: status, rating, notes, every movie
/// viewing and every watched episode. Custom lists, the TMDB details and the
/// cached seasons are kept. Returns what was removed, for Undo.
pub fn library_remove(conn: &Connection, title_ids: &[i64]) -> rusqlite::Result<Vec<RemovedTitle>> {
    let tx = conn.unchecked_transaction()?;
    let mut removed = Vec::with_capacity(title_ids.len());
    for &id in title_ids {
        if !db::title_exists(&tx, id)? {
            continue;
        }
        removed.push(snapshot(&tx, id)?);
        tx.execute(
            "DELETE FROM episode_watches WHERE episode_id IN
               (SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id WHERE s.title_id = ?1)",
            params![id],
        )?;
        tx.execute("DELETE FROM watch_log WHERE title_id = ?1", params![id])?;
        tx.execute("DELETE FROM library_entries WHERE title_id = ?1", params![id])?;
    }
    tx.commit()?;
    Ok(removed)
}

/// Puts back what library_remove() took out (Undo).
pub fn library_restore(conn: &Connection, removed: &[RemovedTitle]) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    for r in removed {
        if !db::title_exists(&tx, r.title_id)? {
            continue;
        }
        if let Some(e) = &r.entry {
            tx.execute(
                "INSERT OR REPLACE INTO library_entries
                   (title_id, status, on_watchlist, priority, rating, notes, added_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    r.title_id,
                    e.status,
                    e.on_watchlist as i64,
                    e.priority as i64,
                    e.rating,
                    e.notes,
                    e.added_at,
                    e.updated_at
                ],
            )?;
        }
        for l in &r.logs {
            tx.execute(
                "INSERT OR IGNORE INTO watch_log (id, title_id, watched_on, rating, note, is_rewatch)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![l.id, r.title_id, l.watched_on, l.rating, l.note, l.is_rewatch as i64],
            )?;
        }
        for w in &r.episode_watches {
            tx.execute(
                "INSERT OR IGNORE INTO episode_watches (id, episode_id, watched_at, backfill)
                 SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM episodes WHERE id = ?2)",
                params![w.id, w.episode_id, w.watched_at, w.backfill as i64],
            )?;
        }
    }
    tx.commit()
}

// ───────────────────────────── Replace a wrong match ─────────────────────────────

#[derive(Debug, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceResult {
    pub new_title_id: i64,
    pub moved_viewings: i64,
    pub moved_episodes: i64,
    /// Watched episodes with no episode of the same season and number in the new title.
    pub unmatched_episodes: i64,
    /// Movie viewings that can't move to a series (and the reverse).
    pub dropped_viewings: i64,
}

/// Moves everything the user recorded for `old_id` to another TMDB title and
/// deletes the old one. For series, call series_sync() for the new title
/// first: watched episodes move by season and episode number.
pub fn title_replace(conn: &Connection, old_id: i64, new: &TitleInput) -> rusqlite::Result<ReplaceResult> {
    let tx = conn.unchecked_transaction()?;
    let new_id = db::upsert_title(&tx, new)?;
    let mut res = ReplaceResult { new_title_id: new_id, ..Default::default() };
    if new_id == old_id {
        tx.commit()?;
        return Ok(res);
    }
    let old_type: String = tx.query_row("SELECT media_type FROM titles WHERE id = ?1", params![old_id], |r| r.get(0))?;
    let new_type = new.media_type.as_str();

    // Library entry: the new title keeps a watchlist flag of its own; the
    // rest (status, rating, notes) comes from the old entry when it has one.
    let old_entry = snapshot(&tx, old_id)?.entry;
    if let Some(e) = &old_entry {
        tx.execute(
            "INSERT INTO library_entries (title_id, status, on_watchlist, priority, rating, notes, added_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now'))
             ON CONFLICT(title_id) DO UPDATE SET
               status = excluded.status,
               on_watchlist = MAX(library_entries.on_watchlist, excluded.on_watchlist),
               priority = MAX(library_entries.priority, excluded.priority),
               rating = COALESCE(excluded.rating, library_entries.rating),
               notes = COALESCE(excluded.notes, library_entries.notes),
               added_at = MIN(library_entries.added_at, excluded.added_at),
               updated_at = datetime('now')",
            params![new_id, e.status, e.on_watchlist as i64, e.priority as i64, e.rating, e.notes, e.added_at],
        )?;
    }

    // Movie viewings.
    let logs: i64 = tx.query_row("SELECT COUNT(*) FROM watch_log WHERE title_id = ?1", params![old_id], |r| r.get(0))?;
    if new_type == "movie" {
        res.moved_viewings = tx.execute("UPDATE watch_log SET title_id = ?2 WHERE title_id = ?1", params![old_id, new_id])? as i64;
        tx.execute(
            "UPDATE watch_log SET is_rewatch = CASE WHEN id = (SELECT id FROM watch_log WHERE title_id = ?1
                                                            ORDER BY watched_on, id LIMIT 1) THEN 0 ELSE 1 END
             WHERE title_id = ?1",
            params![new_id],
        )?;
    } else {
        res.dropped_viewings = logs;
    }

    // Watched episodes, matched by season + episode number.
    let watched: i64 = tx.query_row(
        "SELECT COUNT(*) FROM episode_watches w JOIN episodes e ON e.id = w.episode_id
         JOIN seasons s ON s.id = e.season_id WHERE s.title_id = ?1",
        params![old_id],
        |r| r.get(0),
    )?;
    if new_type == "tv" && old_type == "tv" {
        res.moved_episodes = tx.execute(
            "UPDATE episode_watches SET episode_id = (
               SELECT ne.id FROM episodes oe JOIN seasons os ON os.id = oe.season_id
               JOIN seasons ns ON ns.title_id = ?2 AND ns.season_number = os.season_number
               JOIN episodes ne ON ne.season_id = ns.id AND ne.episode_number = oe.episode_number
               WHERE oe.id = episode_watches.episode_id)
             WHERE episode_id IN (SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id
                                  WHERE s.title_id = ?1)
               AND EXISTS (
               SELECT 1 FROM episodes oe JOIN seasons os ON os.id = oe.season_id
               JOIN seasons ns ON ns.title_id = ?2 AND ns.season_number = os.season_number
               JOIN episodes ne ON ne.season_id = ns.id AND ne.episode_number = oe.episode_number
               WHERE oe.id = episode_watches.episode_id)",
            params![old_id, new_id],
        )? as i64;
        res.unmatched_episodes = watched - res.moved_episodes;
    } else if new_type == "movie" && watched > 0 {
        // A series that was really a movie: count it as seen once.
        res.unmatched_episodes = watched;
        tx.execute(
            "UPDATE library_entries SET status = 'completed', on_watchlist = 0 WHERE title_id = ?1",
            params![new_id],
        )?;
    } else {
        res.unmatched_episodes = watched;
    }

    // Lists and pick history follow the title.
    tx.execute("UPDATE OR IGNORE list_items SET title_id = ?2 WHERE title_id = ?1", params![old_id, new_id])?;
    tx.execute("UPDATE pick_history SET title_id = ?2 WHERE title_id = ?1", params![old_id, new_id])?;
    // Deleting the old title cascades to its seasons, leftover watches and people.
    tx.execute("DELETE FROM titles WHERE id = ?1", params![old_id])?;
    if new_type == "tv" && old_entry.is_some() {
        library::reconcile_series(&tx, new_id)?;
    }
    tx.commit()?;
    Ok(res)
}

// ───────────────────────────── Custom lists ─────────────────────────────

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ListInfo {
    pub id: i64,
    pub name: String,
    pub count: i64,
    /// Up to four posters for the list's cover.
    pub posters: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListItem {
    pub title_id: i64,
    pub tmdb_id: i64,
    pub media_type: String,
    pub title: String,
    pub year: Option<i64>,
    pub runtime: Option<i64>,
    pub genres: Vec<String>,
    pub poster_path: Option<String>,
    pub backdrop_path: Option<String>,
    pub overview: Option<String>,
    pub vote_average: Option<f64>,
    /// "planned" when the title isn't in the library.
    pub status: String,
    pub rating: Option<f64>,
    pub position: i64,
}

fn clean_name(name: &str) -> Result<String, String> {
    let n = name.trim();
    if n.is_empty() {
        return Err("A list needs a name. Type one, then save.".into());
    }
    if n.chars().count() > 60 {
        return Err("List names can be up to 60 characters. Shorten it, then save.".into());
    }
    Ok(n.to_string())
}

fn name_taken(e: rusqlite::Error, name: &str) -> String {
    match e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == rusqlite::ErrorCode::ConstraintViolation => {
            format!("You already have a list called \u{201c}{name}\u{201d}. Pick another name.")
        }
        other => other.to_string(),
    }
}

pub fn lists_all(conn: &Connection) -> rusqlite::Result<Vec<ListInfo>> {
    let mut st = conn.prepare(
        "SELECT l.id, l.name, l.created_at, (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id)
         FROM lists l ORDER BY l.name COLLATE NOCASE",
    )?;
    let mut lists: Vec<ListInfo> = st
        .query_map([], |r| {
            Ok(ListInfo { id: r.get(0)?, name: r.get(1)?, created_at: r.get(2)?, count: r.get(3)?, posters: vec![] })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut posters = conn.prepare(
        "SELECT t.poster_path FROM list_items i JOIN titles t ON t.id = i.title_id
         WHERE i.list_id = ?1 AND t.poster_path IS NOT NULL ORDER BY i.position LIMIT 4",
    )?;
    for l in lists.iter_mut() {
        l.posters = posters.query_map(params![l.id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
    }
    Ok(lists)
}

pub fn list_create(conn: &Connection, name: &str) -> Result<i64, String> {
    let name = clean_name(name)?;
    conn.execute("INSERT INTO lists (name) VALUES (?1)", params![name]).map_err(|e| name_taken(e, &name))?;
    Ok(conn.last_insert_rowid())
}

pub fn list_rename(conn: &Connection, list_id: i64, name: &str) -> Result<(), String> {
    let name = clean_name(name)?;
    conn.execute("UPDATE lists SET name = ?2 WHERE id = ?1", params![list_id, name]).map_err(|e| name_taken(e, &name))?;
    Ok(())
}

/// Deletes the list only; the titles in it stay in the library and watchlist.
pub fn list_delete(conn: &Connection, list_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM lists WHERE id = ?1", params![list_id])?;
    Ok(())
}

/// Adds a title (saving its TMDB details) at the end of a list. Returns the title id.
pub fn list_add(conn: &Connection, list_id: i64, item: &TitleInput) -> rusqlite::Result<i64> {
    let tx = conn.unchecked_transaction()?;
    let title_id = db::upsert_title(&tx, item)?;
    tx.execute(
        "INSERT OR IGNORE INTO list_items (list_id, title_id, position)
         VALUES (?1, ?2, (SELECT COALESCE(MAX(position), 0) + 1 FROM list_items WHERE list_id = ?1))",
        params![list_id, title_id],
    )?;
    tx.commit()?;
    Ok(title_id)
}

pub fn list_remove_item(conn: &Connection, list_id: i64, title_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM list_items WHERE list_id = ?1 AND title_id = ?2", params![list_id, title_id])?;
    Ok(())
}

pub fn list_items(conn: &Connection, list_id: i64) -> rusqlite::Result<Vec<ListItem>> {
    let mut st = conn.prepare(
        "SELECT t.id, t.tmdb_id, t.media_type, t.title, t.year, t.runtime, t.genres, t.poster_path,
                t.backdrop_path, t.overview, t.vote_average, COALESCE(le.status, 'planned'), le.rating, i.position
         FROM list_items i JOIN titles t ON t.id = i.title_id
         LEFT JOIN library_entries le ON le.title_id = t.id
         WHERE i.list_id = ?1 ORDER BY i.position",
    )?;
    let rows = st.query_map(params![list_id], |r| {
        let genres: String = r.get(6)?;
        Ok(ListItem {
            title_id: r.get(0)?,
            tmdb_id: r.get(1)?,
            media_type: r.get(2)?,
            title: r.get(3)?,
            year: r.get(4)?,
            runtime: r.get(5)?,
            genres: serde_json::from_str(&genres).unwrap_or_default(),
            poster_path: r.get(7)?,
            backdrop_path: r.get(8)?,
            overview: r.get(9)?,
            vote_average: r.get(10)?,
            status: r.get(11)?,
            rating: r.get(12)?,
            position: r.get(13)?,
        })
    })?;
    rows.collect()
}

/// Ids of the lists a title is on (for the checkmarks in the title sheet).
pub fn title_lists(conn: &Connection, title_id: i64) -> rusqlite::Result<Vec<i64>> {
    conn.prepare("SELECT list_id FROM list_items WHERE title_id = ?1 ORDER BY list_id")?
        .query_map(params![title_id], |r| r.get(0))?
        .collect()
}

// ───────────────────────────── CSV export ─────────────────────────────

fn csv_field(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Writes every library title to a CSV file. The Title, Year, tmdbID, Rating
/// and WatchedDate columns use Letterboxd's import names, so the movies can
/// be imported there as they are. Returns the number of rows.
pub fn library_export_csv(conn: &Connection, path: &Path) -> Result<usize, String> {
    let items = library::library_list(conn).map_err(|e| e.to_string())?;
    let mut lists_of = conn
        .prepare(
            "SELECT group_concat(l.name, '; ') FROM list_items i JOIN lists l ON l.id = i.list_id
             WHERE i.title_id = ?1",
        )
        .map_err(|e| e.to_string())?;
    let mut last_viewing = conn
        .prepare("SELECT MAX(watched_on) FROM watch_log WHERE title_id = ?1")
        .map_err(|e| e.to_string())?;
    let mut notes = conn
        .prepare("SELECT notes FROM library_entries WHERE title_id = ?1")
        .map_err(|e| e.to_string())?;
    let mut out = String::from(
        "Type,Title,Year,tmdbID,Status,Rating,WatchedDate,Viewings,EpisodesWatched,EpisodesAired,HoursWatched,Lists,Notes\r\n",
    );
    for i in &items {
        let lists: Option<String> = lists_of.query_row(params![i.id], |r| r.get(0)).map_err(|e| e.to_string())?;
        let watched: Option<String> = last_viewing.query_row(params![i.id], |r| r.get(0)).map_err(|e| e.to_string())?;
        let note: Option<String> = notes.query_row(params![i.id], |r| r.get(0)).optional().map_err(|e| e.to_string())?.flatten();
        let row = [
            if i.media_type == "tv" { "Series".to_string() } else { "Movie".to_string() },
            i.title.clone(),
            i.year.map(|y| y.to_string()).unwrap_or_default(),
            i.tmdb_id.to_string(),
            i.status.clone(),
            i.rating.map(|r| r.to_string()).unwrap_or_default(),
            watched.unwrap_or_default(),
            i.watch_count.to_string(),
            if i.media_type == "tv" { i.watched_episodes.to_string() } else { String::new() },
            if i.media_type == "tv" { i.aired_episodes.to_string() } else { String::new() },
            format!("{:.1}", i.watched_minutes as f64 / 60.0),
            lists.unwrap_or_default(),
            note.unwrap_or_default(),
        ];
        out.push_str(&row.iter().map(|f| csv_field(f)).collect::<Vec<_>>().join(","));
        out.push_str("\r\n");
    }
    // UTF-8 BOM so Excel shows accents and non-Latin titles correctly.
    std::fs::write(path, format!("\u{feff}{out}")).map_err(|e| {
        format!(
            "Couldn't write {}: {e}. Pick a folder you can write to (for example Documents) and try again.",
            path.display()
        )
    })?;
    Ok(items.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{self, EpisodeInput, SeasonInput};

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        db::migrate(&conn).unwrap();
        conn
    }

    fn input(tmdb_id: i64, media_type: &str, name: &str) -> TitleInput {
        TitleInput {
            tmdb_id,
            media_type: media_type.into(),
            title: name.into(),
            year: Some(2020),
            runtime: Some(50),
            genres: vec![],
            poster_path: Some(format!("/p{tmdb_id}.jpg")),
            backdrop_path: None,
            overview: None,
            vote_average: None,
            show_status: Some("Ended".into()),
        }
    }

    fn seasons(eps: &[i64]) -> Vec<SeasonInput> {
        eps.iter()
            .enumerate()
            .map(|(i, &n)| SeasonInput {
                season_number: i as i64 + 1,
                name: None,
                episode_count: Some(n),
                air_date: None,
                poster_path: None,
                episodes: (1..=n)
                    .map(|e| EpisodeInput { episode_number: e, name: None, air_date: Some("2020-01-01".into()), runtime: Some(40) })
                    .collect(),
            })
            .collect()
    }

    #[test]
    fn remove_and_undo_restore_everything() {
        let c = mem();
        let movie = db::upsert_title(&c, &input(1, "movie", "Film")).unwrap();
        library::movie_log_watch(&c, movie, "2024-01-01", Some(4.0), Some("good")).unwrap();
        library::movie_log_watch(&c, movie, "2024-06-01", None, None).unwrap();
        let show = db::upsert_title(&c, &input(2, "tv", "Show")).unwrap();
        library::series_sync(&c, show, &seasons(&[3])).unwrap();
        library::mark_up_to(&c, show, 1, 2).unwrap();
        library::entry_save(&c, show, "watching", Some(3.5), Some("note")).unwrap();
        let list = list_create(&c, "Favourites").unwrap();
        list_add(&c, list, &input(1, "movie", "Film")).unwrap();

        let before_movie = snapshot(&c, movie).unwrap();
        let before_show = snapshot(&c, show).unwrap();
        let removed = library_remove(&c, &[movie, show]).unwrap();
        assert_eq!(removed.len(), 2);
        assert!(library::library_list(&c).unwrap().is_empty());
        assert_eq!(title_lists(&c, movie).unwrap(), vec![list], "lists keep the title");

        library_restore(&c, &removed).unwrap();
        assert_eq!(snapshot(&c, movie).unwrap(), before_movie);
        assert_eq!(snapshot(&c, show).unwrap(), before_show);
        assert_eq!(library::library_list(&c).unwrap().len(), 2);
    }

    #[test]
    fn replace_moves_episodes_by_number_and_keeps_ratings() {
        let c = mem();
        let wrong = db::upsert_title(&c, &input(10, "tv", "Manhunt: Deadly Games")).unwrap();
        library::series_sync(&c, wrong, &seasons(&[4])).unwrap();
        library::mark_up_to(&c, wrong, 1, 4).unwrap();
        library::entry_save(&c, wrong, "completed", Some(4.5), Some("great")).unwrap();
        let list = list_create(&c, "Crime").unwrap();
        list_add(&c, list, &input(10, "tv", "Manhunt: Deadly Games")).unwrap();

        // The right show has only 3 episodes in season 1.
        let right = input(11, "tv", "Manhunt");
        let right_id = db::upsert_title(&c, &right).unwrap();
        library::series_sync(&c, right_id, &seasons(&[3])).unwrap();
        let res = title_replace(&c, wrong, &right).unwrap();
        assert_eq!(res.new_title_id, right_id);
        assert_eq!((res.moved_episodes, res.unmatched_episodes), (3, 1));
        assert!(!db::title_exists(&c, wrong).unwrap());
        let items = library::library_list(&c).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Manhunt");
        assert_eq!(items[0].rating, Some(4.5));
        assert_eq!(items[0].status, "completed", "all 3 aired episodes seen, show ended");
        assert_eq!(title_lists(&c, right_id).unwrap(), vec![list]);
    }

    #[test]
    fn replace_movie_keeps_viewings_and_fixes_rewatch_flags() {
        let c = mem();
        let wrong = db::upsert_title(&c, &input(20, "movie", "Skyscaper")).unwrap();
        library::movie_log_watch(&c, wrong, "2023-05-01", Some(3.0), None).unwrap();
        // The right movie already had an older viewing.
        let right = input(21, "movie", "Skyscraper");
        let right_id = db::upsert_title(&c, &right).unwrap();
        library::movie_log_watch(&c, right_id, "2019-01-01", None, None).unwrap();
        let res = title_replace(&c, wrong, &right).unwrap();
        assert_eq!(res.moved_viewings, 1);
        let rewatches: Vec<(String, i64)> = c
            .prepare("SELECT watched_on, is_rewatch FROM watch_log WHERE title_id = ?1 ORDER BY watched_on")
            .unwrap()
            .query_map(params![right_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(rewatches, vec![("2019-01-01".into(), 0), ("2023-05-01".into(), 1)]);
    }

    #[test]
    fn lists_crud_and_csv_export() {
        let c = mem();
        let id = list_create(&c, "  Halloween ").unwrap();
        assert!(list_create(&c, "Halloween").unwrap_err().contains("already have"));
        assert!(list_create(&c, "   ").is_err());
        let t = list_add(&c, id, &input(30, "movie", "Scream, \"the\" film")).unwrap();
        list_add(&c, id, &input(31, "tv", "Show")).unwrap();
        list_add(&c, id, &input(30, "movie", "Scream, \"the\" film")).unwrap(); // duplicate ignored
        let all = lists_all(&c).unwrap();
        assert_eq!((all[0].name.as_str(), all[0].count, all[0].posters.len()), ("Halloween", 2, 2));
        let items = list_items(&c, id).unwrap();
        assert_eq!(items.iter().map(|i| i.position).collect::<Vec<_>>(), vec![1, 2]);
        assert_eq!(items[0].status, "planned");

        library::movie_log_watch(&c, t, "2024-10-31", Some(5.0), None).unwrap();
        let path = std::env::temp_dir().join(format!("cv-export-{}.csv", std::process::id()));
        assert_eq!(library_export_csv(&c, &path).unwrap(), 1);
        let csv = std::fs::read_to_string(&path).unwrap();
        std::fs::remove_file(&path).ok();
        assert!(csv.starts_with("\u{feff}Type,Title,Year,tmdbID"));
        assert!(csv.contains("Movie,\"Scream, \"\"the\"\" film\",2020,30,completed,5,2024-10-31,1,,,0.8,Halloween,"));

        list_rename(&c, id, "Spooky").unwrap();
        list_remove_item(&c, id, t).unwrap();
        assert_eq!(list_items(&c, id).unwrap().len(), 1);
        list_delete(&c, id).unwrap();
        assert!(lists_all(&c).unwrap().is_empty());
        assert!(db::title_exists(&c, t).unwrap(), "deleting a list keeps its titles");
    }
}
