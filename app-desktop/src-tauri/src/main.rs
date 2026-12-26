// PackEngine 桌面壳：同 Web 前端 + 本地 SQLite（私有价格/自有材料/工程库）+ 离线导出。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use rusqlite::{params, Connection};
use std::sync::Mutex;

struct Db(Mutex<Connection>);

fn open_db() -> Connection {
    let path = std::env::var("PACKENGINE_DB").unwrap_or_else(|_| "pack-engine.db".to_string());
    let conn = Connection::open(path).expect("open sqlite");
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT, json TEXT, updated_at TEXT);
         CREATE TABLE IF NOT EXISTS private_prices(id INTEGER PRIMARY KEY, item TEXT, price_cny REAL, supplier TEXT, valid_until TEXT);
         CREATE TABLE IF NOT EXISTS owned_materials(id INTEGER PRIMARY KEY, kind TEXT, spec TEXT, quantity REAL);",
    ).expect("init schema");
    conn
}

#[tauri::command]
fn design_native(input_json: String) -> String {
    match serde_json::from_str::<engine_schema::DesignInput>(&input_json) {
        Ok(input) => serde_json::to_string(&engine_core::design(&input)).unwrap_or_default(),
        Err(e) => format!("{{\"error\":\"{}\"}}", e),
    }
}

#[tauri::command]
fn save_project(db: tauri::State<Db>, name: String, json: String) -> Result<i64, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("INSERT INTO projects(name,json,updated_at) VALUES(?1,?2,datetime('now'))", params![name, json]).map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn list_projects(db: tauri::State<Db>) -> Result<Vec<(i64, String, String)>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id,name,updated_at FROM projects ORDER BY id DESC").map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_private_price(db: tauri::State<Db>, item: String, price_cny: f64, supplier: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("INSERT INTO private_prices(item,price_cny,supplier) VALUES(?1,?2,?3)", params![item, price_cny, supplier]).map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(Db(Mutex::new(open_db())))
        .invoke_handler(tauri::generate_handler![design_native, save_project, list_projects, set_private_price])
        .run(tauri::generate_context!())
        .expect("run PackEngine desktop");
}
