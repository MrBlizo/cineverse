//! Backups: a backup is a complete, self-contained copy of the SQLite library
//! (written with `VACUUM INTO`, so it is consistent even while the app runs).
//! A "cloud folder" is any folder kept in sync by OneDrive / Google Drive /
//! Dropbox: Cineverse writes dated backups there and keeps the newest few.

use rusqlite::{params, Connection, OpenFlags};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const PREFIX: &str = "Cineverse-backup-";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    pub file_name: String,
    /// Seconds since the Unix epoch (file modification time).
    pub modified: u64,
    pub bytes: u64,
    pub titles: i64,
    pub schema: i64,
}

fn timestamp(conn: &Connection) -> rusqlite::Result<String> {
    conn.query_row("SELECT strftime('%Y-%m-%d_%H%M%S', 'now', 'localtime')", [], |r| r.get(0))
}

/// Writes a full copy of the library to `dest` (replacing it if present).
pub fn backup_to_file(conn: &Connection, dest: &Path) -> Result<(), String> {
    let tmp = dest.with_extension("db.part");
    let _ = fs::remove_file(&tmp);
    conn.execute("VACUUM INTO ?1", params![tmp.to_string_lossy()])
        .map_err(|e| format!("Could not write the backup to {}: {e}. Check that the folder exists and is writable.", tmp.display()))?;
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Could not save the backup as {}: {e}. If the file is open elsewhere, close it and try again.", dest.display())
    })
}

/// Writes a dated backup into `dir` and keeps only the newest `keep` backups there.
pub fn backup_to_folder(conn: &Connection, dir: &Path, keep: usize) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(|e| format!("Could not open the backup folder {}: {e}. Choose another folder in Settings.", dir.display()))?;
    let name = format!("{PREFIX}{}.db", timestamp(conn).map_err(|e| e.to_string())?);
    let dest = dir.join(name);
    backup_to_file(conn, &dest)?;
    let mut all = list_backups(dir)?;
    for old in all.drain(keep.max(1).min(all.len())..) {
        let _ = fs::remove_file(old.path);
    }
    Ok(dest)
}

/// Opens `path` read-only and checks that it is a Cineverse library this version can read.
pub fn inspect(path: &Path, max_schema: i64) -> Result<(i64, i64), String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|e| format!("Could not open {}: {e}. Pick a Cineverse backup (.db) file.", path.display()))?;
    let schema: i64 = conn
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(|_| format!("{} is not an SQLite database. Pick a Cineverse backup (.db) file.", path.display()))?;
    let has_library: bool = conn
        .query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'library_entries')", [], |r| r.get(0))
        .map_err(|_| format!("{} is not an SQLite database. Pick a Cineverse backup (.db) file.", path.display()))?;
    if !has_library || schema < 1 {
        return Err(format!("{} is not a Cineverse library. Pick a file named {PREFIX}….db.", path.display()));
    }
    if schema > max_schema {
        return Err(format!(
            "This backup was made by a newer version of Cineverse (library version {schema}). Update Cineverse, then restore it."
        ));
    }
    let titles = conn.query_row("SELECT COUNT(*) FROM library_entries", [], |r| r.get(0)).unwrap_or(0);
    Ok((schema, titles))
}

/// Newest first. Only files Cineverse wrote (by name) are listed.
pub fn list_backups(dir: &Path) -> Result<Vec<BackupInfo>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(format!("Could not read the backup folder {}: {e}.", dir.display())),
    };
    let mut out: Vec<BackupInfo> = entries
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with(PREFIX) && name.ends_with(".db")) {
                return None;
            }
            let meta = e.metadata().ok()?;
            let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
            Some(BackupInfo { path: e.path().to_string_lossy().to_string(), file_name: name, modified, bytes: meta.len(), titles: 0, schema: 0 })
        })
        .collect();
    // Names carry a sortable local timestamp; fall back to mtime for equal names.
    out.sort_by(|a, b| b.file_name.cmp(&a.file_name).then(b.modified.cmp(&a.modified)));
    Ok(out)
}

/// Replaces the open library with the backup at `src`. A safety copy of the
/// current library is written to `safety_dir` first.
pub fn restore(conn: &mut Connection, src: &Path, safety_dir: &Path, max_schema: i64) -> Result<PathBuf, String> {
    inspect(src, max_schema)?;
    fs::create_dir_all(safety_dir).map_err(|e| e.to_string())?;
    let safety = safety_dir.join(format!("before-restore-{}.db", timestamp(conn).map_err(|e| e.to_string())?));
    backup_to_file(conn, &safety)?;
    conn.restore(rusqlite::MAIN_DB, src, None::<fn(rusqlite::backup::Progress)>)
        .map_err(|e| format!("Restoring failed: {e}. Your library was not changed; the safety copy is at {}.", safety.display()))?;
    crate::db::migrate(conn).map_err(|e| format!("The backup was restored but could not be upgraded: {e}."))?;
    Ok(safety)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn lib(path: &Path) -> Connection {
        let c = db::open(path).unwrap();
        c.execute("INSERT INTO titles (id, tmdb_id, media_type, title) VALUES (1, 1, 'movie', 'A')", []).unwrap();
        c.execute("INSERT INTO library_entries (title_id, status) VALUES (1, 'completed')", []).unwrap();
        c
    }

    #[test]
    fn backup_rotate_inspect_restore() {
        let dir = std::env::temp_dir().join(format!("cv-backup-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let mut conn = lib(&dir.join("live.db"));
        let cloud = dir.join("cloud");
        for i in 0..4 {
            // distinct names: fake older files so rotation has something to prune
            fs::create_dir_all(&cloud).unwrap();
            fs::write(cloud.join(format!("{PREFIX}2020-01-0{}_000000.db", i + 1)), b"x").unwrap();
        }
        fs::write(cloud.join("unrelated.db"), b"keep me").unwrap();
        let made = backup_to_folder(&conn, &cloud, 3).unwrap();
        let list = list_backups(&cloud).unwrap();
        assert_eq!(list.len(), 3, "rotation keeps 3");
        assert_eq!(list[0].path, made.to_string_lossy(), "newest first");
        assert!(cloud.join("unrelated.db").exists(), "other files are never touched");

        let max = db::MIGRATIONS.len() as i64;
        assert_eq!(inspect(&made, max).unwrap(), (max, 1));
        assert!(inspect(&cloud.join("unrelated.db"), max).is_err());

        // change the live library, then restore the backup
        conn.execute("DELETE FROM library_entries", []).unwrap();
        let safety = restore(&mut conn, &made, &dir.join("safety"), max).unwrap();
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM library_entries", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "restored");
        assert_eq!(inspect(&safety, max).unwrap().1, 0, "safety copy holds the pre-restore state");
        let _ = fs::remove_dir_all(&dir);
    }
}
