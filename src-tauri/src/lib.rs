mod backup;
mod collections;
mod db;
mod library;
mod radar;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

struct Db {
    conn: Mutex<rusqlite::Connection>,
    /// The app's data folder (safety copies before a restore go here).
    dir: PathBuf,
}

type CmdResult<T> = Result<T, String>;

impl Db {
    fn with<T>(&self, f: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T>) -> CmdResult<T> {
        let conn = self.conn.lock().map_err(|_| {
            "The database is locked after an earlier error. Restart Cineverse to reopen it.".to_string()
        })?;
        f(&conn).map_err(|e| format!("Database error: {e}. If this keeps happening, restart Cineverse."))
    }

    fn with_raw<T>(&self, f: impl FnOnce(&mut rusqlite::Connection) -> Result<T, String>) -> CmdResult<T> {
        let mut conn = self.conn.lock().map_err(|_| {
            "The database is locked after an earlier error. Restart Cineverse to reopen it.".to_string()
        })?;
        f(&mut conn)
    }
}

fn max_schema() -> i64 {
    db::MIGRATIONS.len() as i64
}

/// Opens the folder with cineverse.db (and the safety copies) in the file manager.
#[tauri::command]
fn open_data_dir(db: State<Db>) -> CmdResult<()> {
    tauri_plugin_opener::open_path(&db.dir, None::<&str>).map_err(|e| {
        format!(
            "Couldn't open the data folder {}: {e}. Open it yourself in File Explorer.",
            db.dir.display()
        )
    })
}

#[tauri::command]
fn backup_save(db: State<Db>, path: String) -> CmdResult<()> {
    db.with_raw(|c| backup::backup_to_file(c, &PathBuf::from(&path)))
}

#[tauri::command]
fn backup_to_folder(db: State<Db>, dir: String, keep: Option<usize>) -> CmdResult<String> {
    db.with_raw(|c| backup::backup_to_folder(c, &PathBuf::from(&dir), keep.unwrap_or(10)))
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn backup_list(dir: String) -> CmdResult<Vec<backup::BackupInfo>> {
    let mut list = backup::list_backups(&PathBuf::from(&dir))?;
    for b in list.iter_mut().take(5) {
        if let Ok((schema, titles)) = backup::inspect(&PathBuf::from(&b.path), max_schema()) {
            b.schema = schema;
            b.titles = titles;
        }
    }
    Ok(list)
}

#[tauri::command]
fn backup_inspect(path: String) -> CmdResult<backup::BackupInfo> {
    let p = PathBuf::from(&path);
    let (schema, titles) = backup::inspect(&p, max_schema())?;
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    Ok(backup::BackupInfo {
        file_name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        path,
        modified: meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0),
        bytes: meta.len(),
        titles,
        schema,
    })
}

#[tauri::command]
fn backup_restore(db: State<Db>, path: String) -> CmdResult<String> {
    let safety_dir = db.dir.join("safety-copies");
    db.with_raw(|c| backup::restore(c, &PathBuf::from(&path), &safety_dir, max_schema()))
        .map(|p| p.to_string_lossy().to_string())
}

fn check_rating(rating: Option<f64>) -> CmdResult<()> {
    match rating {
        Some(r) if !(0.5..=5.0).contains(&r) || (r * 2.0).fract() != 0.0 => Err(format!(
            "Rating {r} is not valid. Use half-star steps from 0.5 to 5."
        )),
        _ => Ok(()),
    }
}

/// Saves the title's metadata (fresh from TMDB) and returns your progress on it.
#[tauri::command]
fn title_open(db: State<Db>, item: db::TitleInput) -> CmdResult<library::TitleState> {
    db.with(|c| {
        let id = db::upsert_title(c, &item)?;
        library::title_state(c, id)
    })
}

#[tauri::command]
fn title_state(db: State<Db>, title_id: i64) -> CmdResult<library::TitleState> {
    db.with(|c| library::title_state(c, title_id))
}

#[tauri::command]
fn series_sync(db: State<Db>, title_id: i64, seasons: Vec<library::SeasonInput>) -> CmdResult<library::TitleState> {
    db.with(|c| {
        library::series_sync(c, title_id, &seasons)?;
        library::title_state(c, title_id)
    })
}

#[tauri::command]
fn episode_set_watched(
    db: State<Db>,
    title_id: i64,
    season: i64,
    episode: i64,
    watched: bool,
) -> CmdResult<library::TitleState> {
    let found = db.with(|c| library::episode_set_watched(c, title_id, season, episode, watched))?;
    if !found {
        return Err(format!(
            "Season {season} episode {episode} isn't in the local episode list yet. Reopen the series so Cineverse can refresh it from TMDB."
        ));
    }
    db.with(|c| library::title_state(c, title_id))
}

#[tauri::command]
fn season_set_watched(db: State<Db>, title_id: i64, season: i64, watched: bool) -> CmdResult<library::TitleState> {
    db.with(|c| {
        library::season_set_watched(c, title_id, season, watched)?;
        library::title_state(c, title_id)
    })
}

#[tauri::command]
fn episodes_mark_up_to(db: State<Db>, title_id: i64, season: i64, episode: i64) -> CmdResult<library::TitleState> {
    db.with(|c| {
        library::mark_up_to(c, title_id, season, episode)?;
        library::title_state(c, title_id)
    })
}

#[tauri::command]
fn movie_log_watch(
    db: State<Db>,
    title_id: i64,
    watched_on: String,
    rating: Option<f64>,
    note: Option<String>,
) -> CmdResult<library::TitleState> {
    check_rating(rating)?;
    let valid_date = watched_on.len() == 10
        && watched_on.chars().enumerate().all(|(i, ch)| if i == 4 || i == 7 { ch == '-' } else { ch.is_ascii_digit() });
    if !valid_date {
        return Err(format!("\"{watched_on}\" is not a date. Use the format YYYY-MM-DD."));
    }
    db.with(|c| {
        library::movie_log_watch(c, title_id, &watched_on, rating, note.as_deref())?;
        library::title_state(c, title_id)
    })
}

#[tauri::command]
fn log_delete(db: State<Db>, log_id: i64) -> CmdResult<Option<library::TitleState>> {
    db.with(|c| match library::log_delete(c, log_id)? {
        Some(title_id) => library::title_state(c, title_id).map(Some),
        None => Ok(None),
    })
}

#[tauri::command]
fn entry_save(
    db: State<Db>,
    title_id: i64,
    status: String,
    rating: Option<f64>,
    notes: Option<String>,
) -> CmdResult<library::TitleState> {
    if !library::STATUSES.contains(&status.as_str()) {
        return Err(format!("Unknown status \"{status}\". Use one of: {}.", library::STATUSES.join(", ")));
    }
    check_rating(rating)?;
    db.with(|c| {
        library::entry_save(c, title_id, &status, rating, notes.as_deref())?;
        library::title_state(c, title_id)
    })
}

// ── Release radar ──

#[tauri::command]
fn cache_get(db: State<Db>, prefix: String) -> CmdResult<Vec<radar::CacheEntry>> {
    db.with(|c| radar::cache_get(c, &prefix))
}

#[tauri::command]
fn cache_put(db: State<Db>, entries: Vec<radar::CacheEntry>) -> CmdResult<()> {
    db.with(|c| radar::cache_put(c, &entries))
}

#[tauri::command]
fn radar_marks(db: State<Db>) -> CmdResult<radar::RadarMarks> {
    db.with(radar::marks)
}

#[tauri::command]
fn radar_mark(db: State<Db>, keys: Vec<String>, state: String) -> CmdResult<()> {
    db.with_raw(|c| radar::mark(c, &keys, &state))
}

#[tauri::command]
fn radar_undismiss(db: State<Db>, keys: Vec<String>) -> CmdResult<()> {
    db.with(|c| radar::undismiss(c, &keys))
}

// ── 0.7.0: remove + undo, replace a wrong match, lists, CSV export ──

#[tauri::command]
fn library_remove(db: State<Db>, title_ids: Vec<i64>) -> CmdResult<Vec<collections::RemovedTitle>> {
    db.with(|c| collections::library_remove(c, &title_ids))
}

#[tauri::command]
fn library_restore(db: State<Db>, removed: Vec<collections::RemovedTitle>) -> CmdResult<()> {
    db.with(|c| collections::library_restore(c, &removed))
}

/// For a series, seasons of the new title are saved first so watched
/// episodes can move by season and episode number.
#[tauri::command]
fn title_replace(
    db: State<Db>,
    old_title_id: i64,
    item: db::TitleInput,
    seasons: Option<Vec<library::SeasonInput>>,
) -> CmdResult<collections::ReplaceResult> {
    db.with(|c| {
        if let Some(seasons) = &seasons {
            let new_id = db::upsert_title(c, &item)?;
            library::series_sync(c, new_id, seasons)?;
        }
        collections::title_replace(c, old_title_id, &item)
    })
}

#[tauri::command]
fn lists_all(db: State<Db>) -> CmdResult<Vec<collections::ListInfo>> {
    db.with(collections::lists_all)
}

#[tauri::command]
fn list_create(db: State<Db>, name: String) -> CmdResult<i64> {
    db.with_raw(|c| collections::list_create(c, &name))
}

#[tauri::command]
fn list_rename(db: State<Db>, list_id: i64, name: String) -> CmdResult<()> {
    db.with_raw(|c| collections::list_rename(c, list_id, &name))
}

#[tauri::command]
fn list_delete(db: State<Db>, list_id: i64) -> CmdResult<()> {
    db.with(|c| collections::list_delete(c, list_id))
}

#[tauri::command]
fn list_add(db: State<Db>, list_id: i64, item: db::TitleInput) -> CmdResult<i64> {
    db.with(|c| collections::list_add(c, list_id, &item))
}

#[tauri::command]
fn list_remove_item(db: State<Db>, list_id: i64, title_id: i64) -> CmdResult<()> {
    db.with(|c| collections::list_remove_item(c, list_id, title_id))
}

#[tauri::command]
fn list_items(db: State<Db>, list_id: i64) -> CmdResult<Vec<collections::ListItem>> {
    db.with(|c| collections::list_items(c, list_id))
}

#[tauri::command]
fn title_lists(db: State<Db>, title_id: i64) -> CmdResult<Vec<i64>> {
    db.with(|c| collections::title_lists(c, title_id))
}

#[tauri::command]
fn library_export_csv(db: State<Db>, path: String) -> CmdResult<usize> {
    db.with_raw(|c| collections::library_export_csv(c, &PathBuf::from(&path)))
}

#[tauri::command]
fn library_list(db: State<Db>) -> CmdResult<Vec<library::LibraryItem>> {
    db.with(library::library_list)
}

#[tauri::command]
fn diary_list(db: State<Db>, limit: Option<i64>) -> CmdResult<Vec<library::DiaryRow>> {
    db.with(|c| library::diary(c, limit.unwrap_or(500).clamp(1, 5000)))
}

#[tauri::command]
fn stats_data(db: State<Db>) -> CmdResult<library::StatsData> {
    db.with(library::stats_data)
}

#[tauri::command]
fn people_sync(db: State<Db>, title_id: i64, people: Vec<library::Person>) -> CmdResult<()> {
    db.with(|c| library::people_sync(c, title_id, &people))
}

const ALLOWED_OUTCOMES: [&str; 3] = ["accepted", "skipped", "watched"];

#[tauri::command]
fn get_settings(db: State<Db>) -> CmdResult<HashMap<String, String>> {
    db.with(db::get_settings)
}

#[tauri::command]
fn set_setting(db: State<Db>, key: String, value: String) -> CmdResult<()> {
    db.with(|c| db::set_setting(c, &key, &value))
}

#[tauri::command]
fn watchlist_list(db: State<Db>) -> CmdResult<Vec<db::WatchItem>> {
    db.with(db::watchlist_list)
}

#[tauri::command]
fn watchlist_add(db: State<Db>, item: db::TitleInput) -> CmdResult<i64> {
    if item.media_type != "movie" && item.media_type != "tv" {
        return Err(format!(
            "Cannot add \"{}\": media type \"{}\" is not supported. Only movies and series can be added.",
            item.title, item.media_type
        ));
    }
    db.with(|c| db::watchlist_add(c, &item))
}

#[tauri::command]
fn watchlist_remove(db: State<Db>, title_id: i64) -> CmdResult<()> {
    db.with(|c| db::watchlist_remove(c, title_id))
}

#[tauri::command]
fn watchlist_set_priority(db: State<Db>, title_id: i64, priority: bool) -> CmdResult<()> {
    db.with(|c| db::watchlist_set_priority(c, title_id, priority))
}

#[tauri::command]
fn pick_record(db: State<Db>, title_id: i64, outcome: String) -> CmdResult<()> {
    if !ALLOWED_OUTCOMES.contains(&outcome.as_str()) {
        return Err(format!(
            "Unknown pick outcome \"{outcome}\". Use one of: {}.",
            ALLOWED_OUTCOMES.join(", ")
        ));
    }
    db.with(|c| {
        if db::title_exists(c, title_id)? {
            db::pick_record(c, title_id, &outcome)
        } else {
            Ok(())
        }
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch (e.g. from the Start menu while
        // Cineverse is open) focuses the open window instead of starting a
        // second copy that would share the database.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // Remembers size, position and maximized state between sessions.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir).map_err(|e| {
                format!(
                    "Could not create the data folder {}: {e}. Check that your user account can write there.",
                    dir.display()
                )
            })?;
            let path = dir.join("cineverse.db");
            let conn = db::open(&path).map_err(|e| {
                format!(
                    "Could not open the library database at {}: {e}. Close other copies of Cineverse and try again.",
                    path.display()
                )
            })?;
            app.manage(Db { conn: Mutex::new(conn), dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cache_get,
            cache_put,
            radar_marks,
            radar_mark,
            radar_undismiss,
            library_remove,
            library_restore,
            title_replace,
            lists_all,
            list_create,
            list_rename,
            list_delete,
            list_add,
            list_remove_item,
            list_items,
            title_lists,
            library_export_csv,
            open_data_dir,
            get_settings,
            set_setting,
            watchlist_list,
            watchlist_add,
            watchlist_remove,
            watchlist_set_priority,
            pick_record,
            title_open,
            title_state,
            series_sync,
            episode_set_watched,
            season_set_watched,
            episodes_mark_up_to,
            movie_log_watch,
            log_delete,
            entry_save,
            library_list,
            diary_list,
            stats_data,
            people_sync,
            backup_save,
            backup_to_folder,
            backup_list,
            backup_inspect,
            backup_restore
        ])
        .run(tauri::generate_context!())
        .expect("Cineverse failed to start. Run `npm run tauri dev` from a terminal to see the full error.");
}
