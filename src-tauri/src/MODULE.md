# Module: src-tauri/src

## Purpose

This module owns the Rust implementation behind the Tauri command bridge. Maintainers should work here when changing Redis connection logic, command payloads and response shapes, key scanning, value inspection, write operations, read-only behavior, or Workbench safety rules.

## Important Files

- `src-tauri/src/main.rs`: Defines serializable request/response models, persisted connection helpers, Redis connection opening, DB/key metadata helpers, typed Redis value inspection, command parsing, workbench command formatting, and all `#[tauri::command]` handlers.

## Main APIs And Functions

- Tauri commands: `list_connections`, `save_connection`, `delete_connection`, `test_connection`, `connect`, `disconnect`, `databases`, `select_db`, `scan`, `get_value`, `create_string`, `save_string`, `save_hash_field`, `delete_key`, `rename_key`, `set_ttl`, `delete_stream_consumer`, `run_command`.
- Safety helpers: `blocking_commands`, `dangerous_commands`, `stateful_commands`, `write_commands`, `assert_can_write`.
- Redis helpers: `open_redis_connection`, `databases_for_entry`, `get_key_meta`, `inspect_value`, `stream_groups`, `redis_value_to_json`, `format_redis_value`.

## Data Flow And Integrations

- The renderer invokes commands through `window.__TAURI__.core.invoke`; Tauri deserializes arguments into Rust command parameters and serializes responses back to JSON.
- Connection profiles are read from and written to `connections.json` in the Tauri app config directory.
- Commands open short-lived Redis connections with the selected DB encoded in the Redis URL, then return plain JSON-friendly structs or `serde_json::Value`.
- Key scanning resolves exact key patterns with `EXISTS`/metadata lookup and automatically advances multiple `SCAN` cursor windows for wildcard patterns to reduce empty first-page matches.
- Stream inspection uses `XREVRANGE + - COUNT 200` so large streams surface the latest entries first, plus `XINFO GROUPS` and `XINFO CONSUMERS` to expose consumer-group health.
- Stream consumer cleanup uses `XGROUP DELCONSUMER` and returns the removed pending count.

## Tests

- Covered by `cargo check --manifest-path src-tauri/Cargo.toml` through `npm run check`. No Rust unit tests are present.

## Maintenance Notes

- Keep this file updated when command names, parameters, response shapes, Redis type handling, or command safety lists change.
