//! Release radar storage: a key/value cache for TMDB answers and the
//! "seen" (already notified) / "dismissed" (hidden) marks for radar items.
//! What counts as news is worked out in the UI (src/lib/radar.ts).

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CacheEntry {
    pub key: String,
    pub value: String,
    /// "YYYY-MM-DD HH:MM:SS" (UTC), set when the entry is written.
    #[serde(default)]
    pub fetched_at: String,
}

/// Every cached entry whose key starts with `prefix`.
pub fn cache_get(conn: &Connection, prefix: &str) -> rusqlite::Result<Vec<CacheEntry>> {
    let like = format!("{}%", prefix.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    conn.prepare("SELECT key, value, fetched_at FROM kv_cache WHERE key LIKE ?1 ESCAPE '\\' ORDER BY key")?
        .query_map(params![like], |r| Ok(CacheEntry { key: r.get(0)?, value: r.get(1)?, fetched_at: r.get(2)? }))?
        .collect()
}

pub fn cache_put(conn: &Connection, entries: &[CacheEntry]) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    {
        let mut st = tx.prepare(
            "INSERT INTO kv_cache (key, value, fetched_at) VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at",
        )?;
        for e in entries {
            st.execute(params![e.key, e.value])?;
        }
    }
    tx.commit()
}

#[derive(Debug, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RadarMarks {
    pub seen: Vec<String>,
    pub dismissed: Vec<String>,
}

pub fn marks(conn: &Connection) -> rusqlite::Result<RadarMarks> {
    let mut m = RadarMarks::default();
    let mut st = conn.prepare("SELECT key, state FROM radar_marks ORDER BY key")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    for row in rows {
        let (k, s) = row?;
        if s == "dismissed" {
            m.dismissed.push(k)
        } else {
            m.seen.push(k)
        }
    }
    Ok(m)
}

/// Marks keys as seen (notified) or dismissed. "seen" never overrides "dismissed".
pub fn mark(conn: &Connection, keys: &[String], state: &str) -> Result<(), String> {
    if state != "seen" && state != "dismissed" {
        return Err(format!("Unknown radar state \u{201c}{state}\u{201d}: use seen or dismissed."));
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    {
        let sql = if state == "dismissed" {
            "INSERT INTO radar_marks (key, state) VALUES (?1, 'dismissed')
             ON CONFLICT(key) DO UPDATE SET state = 'dismissed', at = datetime('now')"
        } else {
            "INSERT OR IGNORE INTO radar_marks (key, state) VALUES (?1, 'seen')"
        };
        let mut st = tx.prepare(sql).map_err(|e| e.to_string())?;
        for k in keys {
            st.execute(params![k]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

/// Shows dismissed items again.
pub fn undismiss(conn: &Connection, keys: &[String]) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    for k in keys {
        tx.execute("UPDATE radar_marks SET state = 'seen' WHERE key = ?1 AND state = 'dismissed'", params![k])?;
    }
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        c
    }
    fn e(k: &str, v: &str) -> CacheEntry {
        CacheEntry { key: k.into(), value: v.into(), fetched_at: String::new() }
    }

    #[test]
    fn cache_prefix_and_overwrite() {
        let c = mem();
        cache_put(&c, &[e("meta:movie:1", "a"), e("meta:tv:2", "b"), e("collection:9", "c"), e("meta_x", "d")]).unwrap();
        cache_put(&c, &[e("meta:movie:1", "a2")]).unwrap();
        let got = cache_get(&c, "meta:").unwrap();
        assert_eq!(got.iter().map(|x| (x.key.as_str(), x.value.as_str())).collect::<Vec<_>>(), vec![("meta:movie:1", "a2"), ("meta:tv:2", "b")]);
        assert!(!got[0].fetched_at.is_empty());
        // "_" and "%" in a prefix are literal, not wildcards.
        assert_eq!(cache_get(&c, "meta_").unwrap().len(), 1);
    }

    #[test]
    fn marks_seen_dismissed_undismiss() {
        let c = mem();
        mark(&c, &["a".into(), "b".into()], "seen").unwrap();
        mark(&c, &["b".into(), "c".into()], "dismissed").unwrap();
        mark(&c, &["c".into()], "seen").unwrap(); // must not undo the dismissal
        assert_eq!(marks(&c).unwrap(), RadarMarks { seen: vec!["a".into()], dismissed: vec!["b".into(), "c".into()] });
        undismiss(&c, &["b".into()]).unwrap();
        assert_eq!(marks(&c).unwrap().dismissed, vec!["c".to_string()]);
        assert!(mark(&c, &["x".into()], "other").is_err());
    }
}
