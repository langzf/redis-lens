use redis::{Commands, Value as RedisValue};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value as JsonValue};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
struct AppState {
    clients: HashMap<String, ClientEntry>,
}

#[derive(Clone)]
struct ClientEntry {
    connection: ConnectionProfile,
    selected_db: u32,
}

type SharedState = Mutex<AppState>;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionInput {
    id: Option<String>,
    name: Option<String>,
    host: Option<String>,
    port: Option<u16>,
    username: Option<String>,
    password: Option<String>,
    database: Option<u32>,
    tls: Option<bool>,
    read_only: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionProfile {
    id: String,
    name: String,
    host: String,
    port: u16,
    username: String,
    password: String,
    database: u32,
    tls: bool,
    read_only: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DatabaseInfo {
    db: u32,
    keys: u64,
    selected: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct KeyMeta {
    key: String,
    #[serde(rename = "type")]
    key_type: String,
    ttl: i64,
    memory: Option<u64>,
    encoding: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanResult {
    cursor: String,
    keys: Vec<KeyMeta>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ValueResponse {
    meta: KeyMeta,
    data: JsonValue,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandResponse {
    result: String,
    duration_ms: u128,
    needs_confirmation: bool,
    command: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TestResponse {
    ok: bool,
    message: Option<String>,
    error: Option<ErrorResponse>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorResponse {
    message: String,
}

fn blocking_commands() -> HashSet<&'static str> {
    [
        "BLPOP",
        "BRPOP",
        "BRPOPLPUSH",
        "BZPOPMAX",
        "BZPOPMIN",
        "XREAD",
        "XREADGROUP",
        "SUBSCRIBE",
        "PSUBSCRIBE",
        "SSUBSCRIBE",
        "MONITOR",
    ]
    .into_iter()
    .collect()
}

fn dangerous_commands() -> HashSet<&'static str> {
    ["FLUSHALL", "FLUSHDB", "SHUTDOWN", "SAVE", "BGSAVE", "CONFIG", "MODULE"]
        .into_iter()
        .collect()
}

fn stateful_commands() -> HashSet<&'static str> {
    ["AUTH", "DISCARD", "EXEC", "HELLO", "MULTI", "RESET", "SELECT", "UNWATCH", "WATCH"]
        .into_iter()
        .collect()
}

fn write_commands() -> HashSet<&'static str> {
    [
        "APPEND",
        "BITOP",
        "BITFIELD",
        "BLMOVE",
        "BRPOPLPUSH",
        "COPY",
        "DECR",
        "DECRBY",
        "DEL",
        "EVAL",
        "EVALSHA",
        "EXPIRE",
        "EXPIREAT",
        "EXPIRETIME",
        "FLUSHALL",
        "FLUSHDB",
        "GEOADD",
        "GETDEL",
        "GETEX",
        "HDEL",
        "HINCRBY",
        "HINCRBYFLOAT",
        "HMSET",
        "HSET",
        "HSETNX",
        "INCR",
        "INCRBY",
        "INCRBYFLOAT",
        "JSON.ARRAPPEND",
        "JSON.ARRINSERT",
        "JSON.CLEAR",
        "JSON.DEL",
        "JSON.FORGET",
        "JSON.MERGE",
        "JSON.MSET",
        "JSON.NUMINCRBY",
        "JSON.NUMMULTBY",
        "JSON.SET",
        "LINSERT",
        "LMOVE",
        "LPOP",
        "LPUSH",
        "LPUSHX",
        "LREM",
        "LSET",
        "LTRIM",
        "MIGRATE",
        "MOVE",
        "MSET",
        "MSETNX",
        "PERSIST",
        "PEXPIRE",
        "PEXPIREAT",
        "PFADD",
        "PFMERGE",
        "PUBLISH",
        "RENAME",
        "RENAMENX",
        "RESTORE",
        "RPOP",
        "RPOPLPUSH",
        "RPUSH",
        "RPUSHX",
        "SADD",
        "SDIFFSTORE",
        "SET",
        "SETBIT",
        "SETEX",
        "SETNX",
        "SETRANGE",
        "SINTERSTORE",
        "SMOVE",
        "SORT",
        "SPOP",
        "SREM",
        "SUNIONSTORE",
        "UNLINK",
        "XACK",
        "XADD",
        "XAUTOCLAIM",
        "XCLAIM",
        "XDEL",
        "XGROUP",
        "XSETID",
        "XTRIM",
        "ZADD",
        "ZDIFFSTORE",
        "ZINCRBY",
        "ZINTERSTORE",
        "ZMPOP",
        "ZPOPMAX",
        "ZPOPMIN",
        "ZRANGESTORE",
        "ZREM",
        "ZREMRANGEBYLEX",
        "ZREMRANGEBYRANK",
        "ZREMRANGEBYSCORE",
        "ZUNIONSTORE",
    ]
    .into_iter()
    .collect()
}

fn connection_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|error| error.to_string())
}

fn connection_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(connection_dir(app)?.join("connections.json"))
}

fn read_connections(app: &AppHandle) -> Result<Vec<ConnectionProfile>, String> {
    let path = connection_file(app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }

    let raw = fs::read_to_string(path).map_err(|error| error.to_string())?;
    serde_json::from_str(&raw).map_err(|error| error.to_string())
}

fn write_connections(app: &AppHandle, connections: &[ConnectionProfile]) -> Result<(), String> {
    let dir = connection_dir(app)?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let path = dir.join("connections.json");
    let raw = serde_json::to_string_pretty(connections).map_err(|error| error.to_string())?;
    fs::write(path, raw).map_err(|error| error.to_string())
}

fn normalize_connection(input: ConnectionInput) -> ConnectionProfile {
    let host = input
        .host
        .unwrap_or_else(|| "127.0.0.1".to_string())
        .trim()
        .to_string();
    let host = if host.is_empty() {
        "127.0.0.1".to_string()
    } else {
        host
    };
    let name = input.name.unwrap_or_else(|| host.clone()).trim().to_string();

    ConnectionProfile {
        id: input.id.unwrap_or_else(|| format!("conn_{}", uuid::Uuid::new_v4())),
        name: if name.is_empty() { host.clone() } else { name },
        host,
        port: input.port.unwrap_or(6379),
        username: input.username.unwrap_or_default().trim().to_string(),
        password: input.password.unwrap_or_default(),
        database: input.database.unwrap_or(0),
        tls: input.tls.unwrap_or(false),
        read_only: input.read_only.unwrap_or(false),
    }
}

fn safe_connection(connection: &ConnectionProfile) -> ConnectionProfile {
    let mut safe = connection.clone();
    if !safe.password.is_empty() {
        safe.password = "********".to_string();
    }
    safe
}

fn assert_can_write(connection: &ConnectionProfile) -> Result<(), String> {
    if connection.read_only {
        Err("This connection is read-only.".to_string())
    } else {
        Ok(())
    }
}

fn redis_url(connection: &ConnectionProfile, db: u32) -> String {
    let scheme = if connection.tls { "rediss" } else { "redis" };
    let auth = match (connection.username.is_empty(), connection.password.is_empty()) {
        (true, true) => String::new(),
        (true, false) => format!(":{}@", urlencoding::encode(&connection.password)),
        (false, true) => format!("{}@", urlencoding::encode(&connection.username)),
        (false, false) => format!(
            "{}:{}@",
            urlencoding::encode(&connection.username),
            urlencoding::encode(&connection.password)
        ),
    };

    format!(
        "{}://{}{}:{}/{}",
        scheme, auth, connection.host, connection.port, db
    )
}

fn open_redis_connection(connection: &ConnectionProfile, db: u32) -> Result<redis::Connection, String> {
    let client = redis::Client::open(redis_url(connection, db)).map_err(|error| error.to_string())?;
    client.get_connection().map_err(|error| error.to_string())
}

fn connected_entry(state: &State<SharedState>, connection_id: &str) -> Result<ClientEntry, String> {
    state
        .lock()
        .map_err(|_| "Application state is locked.".to_string())?
        .clients
        .get(connection_id)
        .cloned()
        .ok_or_else(|| "Connection is not open.".to_string())
}

fn parse_keyspace_info(info: &str) -> HashMap<u32, u64> {
    let mut counts = HashMap::new();
    for line in info.lines() {
        let Some(rest) = line.strip_prefix("db") else {
            continue;
        };
        let Some((db_text, stats)) = rest.split_once(':') else {
            continue;
        };
        let Ok(db) = db_text.parse::<u32>() else {
            continue;
        };
        for part in stats.split(',') {
            if let Some(keys_text) = part.strip_prefix("keys=") {
                if let Ok(keys) = keys_text.parse::<u64>() {
                    counts.insert(db, keys);
                }
            }
        }
    }
    counts
}

fn database_count(con: &mut redis::Connection) -> u32 {
    let result = redis::cmd("CONFIG")
        .arg("GET")
        .arg("databases")
        .query::<Vec<String>>(con);
    result
        .ok()
        .and_then(|values| values.get(1).and_then(|value| value.parse::<u32>().ok()))
        .filter(|count| *count > 0)
        .unwrap_or(16)
        .min(256)
}

fn databases_for_entry(entry: &ClientEntry) -> Result<Vec<DatabaseInfo>, String> {
    let mut con = open_redis_connection(&entry.connection, entry.selected_db)?;
    let keyspace = redis::cmd("INFO")
        .arg("keyspace")
        .query::<String>(&mut con)
        .unwrap_or_default();
    let key_counts = parse_keyspace_info(&keyspace);
    let count = database_count(&mut con);
    let mut dbs: Vec<DatabaseInfo> = (0..count)
        .map(|db| DatabaseInfo {
            db,
            keys: *key_counts.get(&db).unwrap_or(&0),
            selected: db == entry.selected_db,
        })
        .collect();

    for (db, keys) in key_counts {
        if !dbs.iter().any(|item| item.db == db) {
            dbs.push(DatabaseInfo {
                db,
                keys,
                selected: db == entry.selected_db,
            });
        }
    }

    dbs.sort_by_key(|item| item.db);
    Ok(dbs)
}

fn get_key_meta(con: &mut redis::Connection, key: &str) -> KeyMeta {
    let key_type = redis::cmd("TYPE")
        .arg(key)
        .query::<String>(con)
        .unwrap_or_else(|_| "unknown".to_string());
    let ttl = redis::cmd("TTL").arg(key).query::<i64>(con).unwrap_or(-2);
    let memory = redis::cmd("MEMORY")
        .arg("USAGE")
        .arg(key)
        .query::<u64>(con)
        .ok();
    let encoding = redis::cmd("OBJECT")
        .arg("ENCODING")
        .arg(key)
        .query::<String>(con)
        .ok();

    KeyMeta {
        key: key.to_string(),
        key_type,
        ttl,
        memory,
        encoding,
    }
}

fn is_exact_key_pattern(pattern: &str) -> bool {
    !pattern.chars().any(|char| matches!(char, '*' | '?' | '[' | ']'))
}

fn meta_matches_type(meta: &KeyMeta, key_type: &str) -> bool {
    key_type == "all" || meta.key_type == key_type
}

fn inspect_value(con: &mut redis::Connection, key: &str, key_type: &str) -> Result<JsonValue, String> {
    match key_type {
        "string" => {
            let value = con.get::<_, Option<String>>(key).map_err(|error| error.to_string())?;
            Ok(json!({ "kind": "string", "value": value }))
        }
        "hash" => {
            let (cursor, fields): (u64, Vec<(String, String)>) = redis::cmd("HSCAN")
                .arg(key)
                .arg(0)
                .arg("COUNT")
                .arg(1000)
                .query(con)
                .map_err(|error| error.to_string())?;
            let fields: Vec<JsonValue> = fields
                .into_iter()
                .map(|(field, value)| json!({ "field": field, "value": value }))
                .collect();
            Ok(json!({ "kind": "hash", "fields": fields, "truncated": cursor != 0 }))
        }
        "list" => {
            let length = redis::cmd("LLEN")
                .arg(key)
                .query::<u64>(con)
                .map_err(|error| error.to_string())?;
            let values = redis::cmd("LRANGE")
                .arg(key)
                .arg(0)
                .arg(499)
                .query::<Vec<String>>(con)
                .map_err(|error| error.to_string())?;
            Ok(json!({
                "kind": "list",
                "length": length,
                "values": values,
                "truncated": length as usize > values.len()
            }))
        }
        "set" => {
            let size = redis::cmd("SCARD")
                .arg(key)
                .query::<u64>(con)
                .map_err(|error| error.to_string())?;
            let (cursor, values): (u64, Vec<String>) = redis::cmd("SSCAN")
                .arg(key)
                .arg(0)
                .arg("COUNT")
                .arg(1000)
                .query(con)
                .map_err(|error| error.to_string())?;
            Ok(json!({
                "kind": "set",
                "size": size,
                "values": values,
                "truncated": cursor != 0
            }))
        }
        "zset" => {
            let size = redis::cmd("ZCARD")
                .arg(key)
                .query::<u64>(con)
                .map_err(|error| error.to_string())?;
            let rows = redis::cmd("ZRANGE")
                .arg(key)
                .arg(0)
                .arg(499)
                .arg("WITHSCORES")
                .query::<Vec<(String, f64)>>(con)
                .map_err(|error| error.to_string())?;
            let values: Vec<JsonValue> = rows
                .into_iter()
                .map(|(value, score)| json!({ "value": value, "score": score }))
                .collect();
            Ok(json!({
                "kind": "zset",
                "size": size,
                "values": values,
                "truncated": size as usize > values.len()
            }))
        }
        "stream" => {
            let length = redis::cmd("XLEN")
                .arg(key)
                .query::<u64>(con)
                .map_err(|error| error.to_string())?;
            let entries = redis::cmd("XREVRANGE")
                .arg(key)
                .arg("+")
                .arg("-")
                .arg("COUNT")
                .arg(200)
                .query::<RedisValue>(con)
                .map_err(|error| error.to_string())?;
            let groups = stream_groups(con, key);
            Ok(json!({
                "kind": "stream",
                "length": length,
                "entries": redis_value_to_json(entries),
                "groups": groups,
                "order": "latest",
                "truncated": length > 200
            }))
        }
        _ => {
            let json_value = redis::cmd("JSON.GET")
                .arg(key)
                .arg("$")
                .query::<String>(con);
            if let Ok(value) = json_value {
                Ok(json!({ "kind": "json", "value": value }))
            } else {
                Ok(json!({ "kind": key_type, "value": null }))
            }
        }
    }
}

fn parse_command(raw: &str) -> Result<Vec<String>, String> {
    let input = raw.trim();
    let mut args = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;

    for char in input.chars() {
        if escaped {
            current.push(char);
            escaped = false;
            continue;
        }

        if char == '\\' {
            escaped = true;
            continue;
        }

        if let Some(active_quote) = quote {
            if char == active_quote {
                quote = None;
            } else {
                current.push(char);
            }
            continue;
        }

        if char == '"' || char == '\'' {
            quote = Some(char);
            continue;
        }

        if char.is_whitespace() {
            if !current.is_empty() {
                args.push(current.clone());
                current.clear();
            }
            continue;
        }

        current.push(char);
    }

    if quote.is_some() {
        return Err("Command contains an unclosed quote.".to_string());
    }
    if escaped {
        current.push('\\');
    }
    if !current.is_empty() {
        args.push(current);
    }
    if args.is_empty() {
        return Err("Enter a Redis command.".to_string());
    }

    Ok(args)
}

fn normalized_command_name(args: &[String]) -> String {
    if args.is_empty() {
        return String::new();
    }
    let first = args[0].to_uppercase();
    if matches!(first.as_str(), "JSON" | "FT" | "TS") && args.len() > 1 {
        return format!("{}.{}", first, args[1].to_uppercase());
    }
    first
}

fn redis_value_to_json(value: RedisValue) -> JsonValue {
    match value {
        RedisValue::Nil => JsonValue::Null,
        RedisValue::Int(value) => json!(value),
        RedisValue::BulkString(value) => json!(String::from_utf8_lossy(&value).to_string()),
        RedisValue::Array(values) => JsonValue::Array(values.into_iter().map(redis_value_to_json).collect()),
        RedisValue::SimpleString(value) => json!(value),
        RedisValue::Okay => json!("OK"),
        RedisValue::Map(values) => JsonValue::Array(
            values
                .into_iter()
                .map(|(key, value)| json!([redis_value_to_json(key), redis_value_to_json(value)]))
                .collect(),
        ),
        RedisValue::Set(values) => JsonValue::Array(values.into_iter().map(redis_value_to_json).collect()),
        RedisValue::Double(value) => json!(value),
        RedisValue::Boolean(value) => json!(value),
        RedisValue::VerbatimString { text, .. } => json!(text),
        other => json!(format!("{:?}", other)),
    }
}

fn json_value_as_key(value: &JsonValue) -> Option<String> {
    match value {
        JsonValue::String(value) => Some(value.clone()),
        JsonValue::Number(value) => Some(value.to_string()),
        _ => None,
    }
}

fn redis_info_rows_to_objects(value: RedisValue) -> Vec<Map<String, JsonValue>> {
    let JsonValue::Array(rows) = redis_value_to_json(value) else {
        return Vec::new();
    };

    rows.into_iter()
        .filter_map(|row| {
            let JsonValue::Array(items) = row else {
                return None;
            };

            let mut object = Map::new();
            let mut items = items.into_iter();
            while let Some(key) = items.next() {
                let Some(value) = items.next() else {
                    break;
                };
                if let Some(key) = json_value_as_key(&key) {
                    object.insert(key, value);
                }
            }
            Some(object)
        })
        .collect()
}

fn stream_groups(con: &mut redis::Connection, key: &str) -> Vec<JsonValue> {
    let Some(groups_value) = redis::cmd("XINFO")
        .arg("GROUPS")
        .arg(key)
        .query::<RedisValue>(con)
        .ok()
    else {
        return Vec::new();
    };

    redis_info_rows_to_objects(groups_value)
        .into_iter()
        .map(|mut group| {
            let consumer_count = group.get("consumers").cloned().unwrap_or_else(|| json!(0));
            let consumers = group
                .get("name")
                .and_then(JsonValue::as_str)
                .and_then(|group_name| {
                    redis::cmd("XINFO")
                        .arg("CONSUMERS")
                        .arg(key)
                        .arg(group_name)
                        .query::<RedisValue>(con)
                        .ok()
                })
                .map(redis_info_rows_to_objects)
                .unwrap_or_default()
                .into_iter()
                .map(JsonValue::Object)
                .collect();

            group.insert("consumerCount".to_string(), consumer_count);
            group.insert("consumers".to_string(), JsonValue::Array(consumers));
            JsonValue::Object(group)
        })
        .collect()
}

fn format_redis_value(value: RedisValue) -> String {
    match redis_value_to_json(value) {
        JsonValue::Null => "(nil)".to_string(),
        JsonValue::String(value) => value,
        value => serde_json::to_string_pretty(&value).unwrap_or_else(|_| String::new()),
    }
}

#[tauri::command]
fn list_connections(app: AppHandle) -> Result<Vec<ConnectionProfile>, String> {
    Ok(read_connections(&app)?
        .iter()
        .map(safe_connection)
        .collect())
}

#[tauri::command]
fn save_connection(
    app: AppHandle,
    state: State<SharedState>,
    connection: ConnectionInput,
) -> Result<Vec<ConnectionProfile>, String> {
    let mut connections = read_connections(&app)?;
    let mut next = normalize_connection(connection);

    if let Some(existing) = connections.iter().find(|item| item.id == next.id) {
        if next.password == "********" {
            next.password = existing.password.clone();
        }
    }

    if let Some(index) = connections.iter().position(|item| item.id == next.id) {
        connections[index] = next.clone();
    } else {
        connections.push(next.clone());
    }

    write_connections(&app, &connections)?;

    if let Ok(mut app_state) = state.lock() {
        if let Some(entry) = app_state.clients.get_mut(&next.id) {
            entry.connection = next;
        }
    }

    Ok(connections.iter().map(safe_connection).collect())
}

#[tauri::command]
fn delete_connection(
    app: AppHandle,
    state: State<SharedState>,
    id: String,
) -> Result<Vec<ConnectionProfile>, String> {
    let mut connections = read_connections(&app)?;
    connections.retain(|connection| connection.id != id);
    write_connections(&app, &connections)?;
    state
        .lock()
        .map_err(|_| "Application state is locked.".to_string())?
        .clients
        .remove(&id);

    Ok(connections.iter().map(safe_connection).collect())
}

#[tauri::command]
fn test_connection(connection: ConnectionInput) -> TestResponse {
    let connection = normalize_connection(connection);
    match open_redis_connection(&connection, connection.database)
        .and_then(|mut con| redis::cmd("PING").query::<String>(&mut con).map_err(|error| error.to_string()))
    {
        Ok(message) => TestResponse {
            ok: true,
            message: Some(message),
            error: None,
        },
        Err(message) => TestResponse {
            ok: false,
            message: None,
            error: Some(ErrorResponse { message }),
        },
    }
}

#[tauri::command]
fn connect(
    app: AppHandle,
    state: State<SharedState>,
    connection_id: String,
) -> Result<JsonValue, String> {
    let connection = read_connections(&app)?
        .into_iter()
        .find(|connection| connection.id == connection_id)
        .ok_or_else(|| "Connection not found.".to_string())?;

    let mut con = open_redis_connection(&connection, connection.database)?;
    redis::cmd("PING")
        .query::<String>(&mut con)
        .map_err(|error| error.to_string())?;

    let entry = ClientEntry {
        selected_db: connection.database,
        connection: connection.clone(),
    };
    state
        .lock()
        .map_err(|_| "Application state is locked.".to_string())?
        .clients
        .insert(connection.id.clone(), entry.clone());

    Ok(json!({
        "connection": safe_connection(&connection),
        "dbs": databases_for_entry(&entry)?
    }))
}

#[tauri::command]
fn disconnect(state: State<SharedState>, connection_id: String) -> Result<JsonValue, String> {
    state
        .lock()
        .map_err(|_| "Application state is locked.".to_string())?
        .clients
        .remove(&connection_id);
    Ok(json!({ "ok": true }))
}

#[tauri::command]
fn databases(state: State<SharedState>, connection_id: String) -> Result<Vec<DatabaseInfo>, String> {
    let entry = connected_entry(&state, &connection_id)?;
    databases_for_entry(&entry)
}

#[tauri::command]
fn select_db(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
) -> Result<Vec<DatabaseInfo>, String> {
    let entry = {
        let mut app_state = state
            .lock()
            .map_err(|_| "Application state is locked.".to_string())?;
        let entry = app_state
            .clients
            .get_mut(&connection_id)
            .ok_or_else(|| "Connection is not open.".to_string())?;
        open_redis_connection(&entry.connection, db)?;
        entry.selected_db = db;
        entry.clone()
    };

    databases_for_entry(&entry)
}

#[tauri::command]
fn scan(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    cursor: String,
    pattern: String,
    key_type: String,
    count: u32,
) -> Result<ScanResult, String> {
    let entry = connected_entry(&state, &connection_id)?;
    let mut con = open_redis_connection(&entry.connection, db)?;
    let pattern = if pattern.trim().is_empty() {
        "*".to_string()
    } else {
        pattern.trim().to_string()
    };
    let count = count.clamp(25, 500);

    if is_exact_key_pattern(&pattern) {
        let exists = redis::cmd("EXISTS")
            .arg(&pattern)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
        if exists < 1 {
            return Ok(ScanResult {
                cursor: "0".to_string(),
                keys: Vec::new(),
            });
        }

        let meta = get_key_meta(&mut con, &pattern);
        let keys = if meta.key_type != "none" && meta_matches_type(&meta, &key_type) {
            vec![meta]
        } else {
            Vec::new()
        };

        return Ok(ScanResult {
            cursor: "0".to_string(),
            keys,
        });
    }

    let mut current_cursor = cursor
        .parse::<u64>()
        .map_err(|_| "Invalid scan cursor.".to_string())?;
    let mut next_cursor = current_cursor;
    let mut keys = Vec::new();
    let mut seen = HashSet::new();
    let max_scan_rounds = if current_cursor == 0 { 64 } else { 24 };

    for _ in 0..max_scan_rounds {
        let mut command = redis::cmd("SCAN");
        command
            .arg(current_cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(count);

        if key_type != "all" {
            command.arg("TYPE").arg(&key_type);
        }

        let (cursor_after_scan, batch): (u64, Vec<String>) = command
            .query(&mut con)
            .map_err(|error| error.to_string())?;
        next_cursor = cursor_after_scan;

        for key in batch {
            if seen.insert(key.clone()) {
                keys.push(get_key_meta(&mut con, &key));
            }
            if keys.len() >= count as usize {
                break;
            }
        }

        if next_cursor == 0 || keys.len() >= count as usize {
            break;
        }

        current_cursor = next_cursor;
    }

    Ok(ScanResult {
        cursor: next_cursor.to_string(),
        keys,
    })
}

#[tauri::command]
fn get_value(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
) -> Result<ValueResponse, String> {
    let entry = connected_entry(&state, &connection_id)?;
    let mut con = open_redis_connection(&entry.connection, db)?;
    let meta = get_key_meta(&mut con, &key);
    if meta.key_type == "none" {
        return Err("Key no longer exists.".to_string());
    }
    let data = inspect_value(&mut con, &key, &meta.key_type)?;

    Ok(ValueResponse { meta, data })
}

#[tauri::command]
fn create_string(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    value: String,
    ttl: u64,
) -> Result<JsonValue, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    let key = key.trim().to_string();
    if key.is_empty() {
        return Err("Key is required.".to_string());
    }

    let mut con = open_redis_connection(&entry.connection, db)?;
    redis::cmd("SET")
        .arg(&key)
        .arg(value)
        .query::<String>(&mut con)
        .map_err(|error| error.to_string())?;
    if ttl > 0 {
        redis::cmd("EXPIRE")
            .arg(&key)
            .arg(ttl)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
    }

    Ok(json!({ "ok": true }))
}

#[tauri::command]
fn save_string(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    value: String,
    keep_ttl: bool,
) -> Result<ValueResponse, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    let mut con = open_redis_connection(&entry.connection, db)?;
    let ttl = redis::cmd("TTL")
        .arg(&key)
        .query::<i64>(&mut con)
        .unwrap_or(-1);
    redis::cmd("SET")
        .arg(&key)
        .arg(value)
        .query::<String>(&mut con)
        .map_err(|error| error.to_string())?;
    if keep_ttl && ttl > 0 {
        redis::cmd("EXPIRE")
            .arg(&key)
            .arg(ttl)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
    }

    let meta = get_key_meta(&mut con, &key);
    let data = inspect_value(&mut con, &key, &meta.key_type)?;
    Ok(ValueResponse { meta, data })
}

#[tauri::command]
fn save_hash_field(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    field: String,
    value: String,
) -> Result<ValueResponse, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    if field.is_empty() {
        return Err("Hash field is required.".to_string());
    }

    let mut con = open_redis_connection(&entry.connection, db)?;
    redis::cmd("HSET")
        .arg(&key)
        .arg(field)
        .arg(value)
        .query::<i64>(&mut con)
        .map_err(|error| error.to_string())?;
    let meta = get_key_meta(&mut con, &key);
    let data = inspect_value(&mut con, &key, &meta.key_type)?;
    Ok(ValueResponse { meta, data })
}

#[tauri::command]
fn delete_key(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
) -> Result<JsonValue, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    let mut con = open_redis_connection(&entry.connection, db)?;
    let deleted = redis::cmd("DEL")
        .arg(&key)
        .query::<i64>(&mut con)
        .map_err(|error| error.to_string())?;
    if deleted < 1 {
        return Err("Key was not deleted because it no longer exists.".to_string());
    }
    Ok(json!({ "ok": true, "deleted": deleted }))
}

#[tauri::command]
fn rename_key(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    new_key: String,
) -> Result<ValueResponse, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    let new_key = new_key.trim().to_string();
    if new_key.is_empty() {
        return Err("New key is required.".to_string());
    }

    let mut con = open_redis_connection(&entry.connection, db)?;
    redis::cmd("RENAME")
        .arg(key)
        .arg(&new_key)
        .query::<String>(&mut con)
        .map_err(|error| error.to_string())?;
    let meta = get_key_meta(&mut con, &new_key);
    let data = inspect_value(&mut con, &new_key, &meta.key_type)?;
    Ok(ValueResponse { meta, data })
}

#[tauri::command]
fn set_ttl(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    ttl: i64,
) -> Result<JsonValue, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;
    let mut con = open_redis_connection(&entry.connection, db)?;

    if ttl < 0 {
        redis::cmd("PERSIST")
            .arg(&key)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
    } else if ttl == 0 {
        redis::cmd("DEL")
            .arg(&key)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
        return Ok(json!({ "deleted": true }));
    } else {
        redis::cmd("EXPIRE")
            .arg(&key)
            .arg(ttl)
            .query::<i64>(&mut con)
            .map_err(|error| error.to_string())?;
    }

    let meta = get_key_meta(&mut con, &key);
    let data = inspect_value(&mut con, &key, &meta.key_type)?;
    Ok(json!({ "meta": meta, "data": data }))
}

#[tauri::command]
fn delete_stream_consumer(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    key: String,
    group: String,
    consumer: String,
) -> Result<JsonValue, String> {
    let entry = connected_entry(&state, &connection_id)?;
    assert_can_write(&entry.connection)?;

    let group = group.trim();
    let consumer = consumer.trim();
    if group.is_empty() || consumer.is_empty() {
        return Err("Consumer group and consumer are required.".to_string());
    }

    let mut con = open_redis_connection(&entry.connection, db)?;
    let removed_pending = redis::cmd("XGROUP")
        .arg("DELCONSUMER")
        .arg(&key)
        .arg(group)
        .arg(consumer)
        .query::<i64>(&mut con)
        .map_err(|error| error.to_string())?;

    Ok(json!({
        "ok": true,
        "removedPending": removed_pending
    }))
}

#[tauri::command]
fn run_command(
    state: State<SharedState>,
    connection_id: String,
    db: u32,
    raw: String,
    allow_dangerous: Option<bool>,
) -> Result<CommandResponse, String> {
    let entry = connected_entry(&state, &connection_id)?;
    let args = parse_command(&raw)?;
    let command_name = normalized_command_name(&args);

    if stateful_commands().contains(command_name.as_str()) {
        return Err("Connection state commands are not supported. Use the UI controls for DB selection and authentication.".to_string());
    }
    if blocking_commands().contains(command_name.as_str()) {
        return Err("Blocking, subscription, and monitor commands are not supported in the workbench.".to_string());
    }
    if entry.connection.read_only && write_commands().contains(command_name.as_str()) {
        return Err("This connection is read-only.".to_string());
    }
    if dangerous_commands().contains(command_name.as_str()) && !allow_dangerous.unwrap_or(false) {
        return Ok(CommandResponse {
            result: String::new(),
            duration_ms: 0,
            needs_confirmation: true,
            command: Some(command_name),
        });
    }

    let mut con = open_redis_connection(&entry.connection, db)?;
    let mut command = redis::cmd(&args[0]);
    for arg in args.iter().skip(1) {
        command.arg(arg);
    }

    let started = Instant::now();
    let result = command
        .query::<RedisValue>(&mut con)
        .map_err(|error| error.to_string())?;

    Ok(CommandResponse {
        result: format_redis_value(result),
        duration_ms: started.elapsed().as_millis(),
        needs_confirmation: false,
        command: None,
    })
}

fn main() {
    tauri::Builder::default()
        .manage(Mutex::new(AppState::default()))
        .invoke_handler(tauri::generate_handler![
            list_connections,
            save_connection,
            delete_connection,
            test_connection,
            connect,
            disconnect,
            databases,
            select_db,
            scan,
            get_value,
            create_string,
            save_string,
            save_hash_field,
            delete_key,
            rename_key,
            set_ttl,
            delete_stream_consumer,
            run_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running Redis Lens");
}
