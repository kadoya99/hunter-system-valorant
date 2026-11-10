//! SQLite do lado nativo.
//!
//! Uma conexão só, protegida por Mutex. O frontend serializa as transações
//! (TxQueue), então `BEGIN` e `COMMIT` enviados em comandos separados caem
//! na mesma conexão e formam uma transação de verdade.
//!
//! Estes comandos aceitam SQL vindo da interface. Isso é aceitável porque a
//! janela só carrega o código empacotado do próprio app (ver CSP em
//! tauri.conf.json). Nenhum conteúdo remoto pode chamar estes comandos.

use rusqlite::{params_from_iter, types::Value, types::ValueRef, Connection};
use serde::Serialize;
use serde_json::{Map, Value as Json};
use std::path::Path;
use std::sync::Mutex;

pub struct Db(Mutex<Connection>);

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::from_connection(Connection::open(path)?, true)
    }

    #[cfg(test)]
    pub fn in_memory() -> rusqlite::Result<Self> {
        Self::from_connection(Connection::open_in_memory()?, false)
    }

    fn from_connection(conn: Connection, wal: bool) -> rusqlite::Result<Self> {
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
        if wal {
            conn.pragma_update(None, "journal_mode", "WAL")?;
        }
        Ok(Self(Mutex::new(conn)))
    }

    fn with<T>(&self, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
        let conn = self.0.lock().map_err(|_| "conexão do banco travada após erro anterior".to_string())?;
        f(&conn)
    }

    pub fn exec(&self, sql: &str) -> Result<(), String> {
        self.with(|c| c.execute_batch(sql).map_err(|e| e.to_string()))
    }

    pub fn run(&self, sql: &str, params: &[Json]) -> Result<usize, String> {
        let p = to_params(params)?;
        self.with(|c| c.execute(sql, params_from_iter(p)).map_err(|e| e.to_string()))
    }

    pub fn all(&self, sql: &str, params: &[Json]) -> Result<Vec<Map<String, Json>>, String> {
        let p = to_params(params)?;
        self.with(|c| {
            let mut stmt = c.prepare(sql).map_err(|e| e.to_string())?;
            let cols: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
            let mut rows = stmt.query(params_from_iter(p)).map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().map_err(|e| e.to_string())? {
                let mut obj = Map::with_capacity(cols.len());
                for (i, name) in cols.iter().enumerate() {
                    let v = row.get_ref(i).map_err(|e| e.to_string())?;
                    obj.insert(name.clone(), to_json(v));
                }
                out.push(obj);
            }
            Ok(out)
        })
    }
}

fn to_params(params: &[Json]) -> Result<Vec<Value>, String> {
    params
        .iter()
        .map(|v| match v {
            Json::Null => Ok(Value::Null),
            Json::Bool(b) => Ok(Value::Integer(*b as i64)),
            Json::Number(n) => n
                .as_i64()
                .map(Value::Integer)
                .or_else(|| n.as_f64().map(Value::Real))
                .ok_or_else(|| format!("número inválido: {n}")),
            Json::String(s) => Ok(Value::Text(s.clone())),
            other => Err(format!("tipo de parâmetro não suportado: {other}")),
        })
        .collect()
}

fn to_json(v: ValueRef<'_>) -> Json {
    match v {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::from(i),
        ValueRef::Real(f) => Json::from(f),
        ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(_) => Json::Null, // o schema não usa BLOB
    }
}

#[derive(Serialize)]
pub struct RunResult {
    changes: usize,
}

#[tauri::command]
pub fn db_exec(db: tauri::State<'_, Db>, sql: String) -> Result<(), String> {
    db.exec(&sql)
}

#[tauri::command]
pub fn db_run(db: tauri::State<'_, Db>, sql: String, params: Vec<Json>) -> Result<RunResult, String> {
    db.run(&sql, &params).map(|changes| RunResult { changes })
}

#[tauri::command]
pub fn db_all(db: tauri::State<'_, Db>, sql: String, params: Vec<Json>) -> Result<Vec<Map<String, Json>>, String> {
    db.all(&sql, &params)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn setup() -> Db {
        let db = Db::in_memory().unwrap();
        db.exec("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER NOT NULL, x REAL, s TEXT)").unwrap();
        db
    }

    #[test]
    fn rollback_em_comandos_separados_desfaz_tudo() {
        let db = setup();
        db.exec("BEGIN IMMEDIATE").unwrap();
        db.run("INSERT INTO t (id, n) VALUES (?, ?)", &[json!("a"), json!(1)]).unwrap();
        db.exec("ROLLBACK").unwrap();
        assert!(db.all("SELECT * FROM t", &[]).unwrap().is_empty());
    }

    #[test]
    fn commit_em_comandos_separados_grava() {
        let db = setup();
        db.exec("BEGIN IMMEDIATE").unwrap();
        db.run("INSERT INTO t (id, n) VALUES (?, ?)", &[json!("a"), json!(1)]).unwrap();
        db.exec("COMMIT").unwrap();
        assert_eq!(db.all("SELECT * FROM t", &[]).unwrap().len(), 1);
    }

    #[test]
    fn tipos_vao_e_voltam() {
        let db = setup();
        db.run(
            "INSERT INTO t (id, n, x, s) VALUES (?, ?, ?, ?)",
            &[json!("a"), json!(true), json!(1.5), Json::Null],
        )
        .unwrap();
        let row = &db.all("SELECT * FROM t WHERE id = ?", &[json!("a")]).unwrap()[0];
        assert_eq!(row["n"], json!(1));
        assert_eq!(row["x"], json!(1.5));
        assert_eq!(row["s"], Json::Null);
    }

    #[test]
    fn erro_de_unique_chega_com_a_mensagem_do_sqlite() {
        let db = setup();
        db.run("INSERT INTO t (id, n) VALUES (?, ?)", &[json!("a"), json!(1)]).unwrap();
        let err = db.run("INSERT INTO t (id, n) VALUES (?, ?)", &[json!("a"), json!(2)]).unwrap_err();
        // O core procura exatamente este texto para virar DomainError("duplicate_event").
        assert!(err.contains("UNIQUE constraint failed: t.id"), "{err}");
    }

    #[test]
    fn objeto_como_parametro_e_recusado() {
        let db = setup();
        assert!(db.run("INSERT INTO t (id, n) VALUES (?, ?)", &[json!({"a": 1}), json!(1)]).is_err());
    }
}
