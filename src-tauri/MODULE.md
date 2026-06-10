# Module: src-tauri

## Purpose

This module owns the Tauri desktop shell and Rust Redis backend. Maintainers should work here when changing app packaging, persisted connection profiles, Redis command behavior, command safety checks, macOS bundle settings, or backend data returned to the renderer.

## Important Files

- `src-tauri/Cargo.toml`: Declares Rust dependencies for Tauri, Redis, serialization, URL encoding, UUID generation, and app-directory handling.
- `src-tauri/tauri.conf.json`: Configures the static frontend, window, global Tauri API, app identifier, bundle targets, app icon paths, and macOS metadata.
- `src-tauri/src/main.rs`: Registers Tauri commands, stores active connection state, persists connection profiles, opens Redis connections, scans keys, inspects values, mutates keys, and runs guarded workbench commands.
- `src-tauri/capabilities/default.json`: Grants the main window default core Tauri permissions.
- `src-tauri/icons/icon.png`: Source PNG app icon generated from the Redis Lens mark.
- `src-tauri/icons/icon.icns`: macOS bundle icon referenced by `CFBundleIconFile`.
- `src-tauri/icons/32x32.png`, `src-tauri/icons/128x128.png`, `src-tauri/icons/128x128@2x.png`, `src-tauri/icons/icon.ico`: Additional Tauri icon assets referenced by bundle configuration.

## Main APIs And Functions

- Connection commands: `list_connections`, `save_connection`, `delete_connection`, `test_connection`, `connect`, `disconnect`.
- Keyspace commands: `databases`, `select_db`, `scan`, `get_value`.
- Mutation commands: `create_string`, `save_string`, `save_hash_field`, `delete_key`, `rename_key`, `set_ttl`.
- Workbench command: `run_command`, with quote-aware parsing, connection-state command rejection, blocking-command rejection, read-only write blocking, and dangerous command confirmation.
- Helpers: `normalize_connection`, `safe_connection`, `open_redis_connection`, `databases_for_entry`, `get_key_meta`, `inspect_value`, `parse_command`, `format_redis_value`.

## Data Flow And Integrations

- The renderer calls Rust with `window.__TAURI__.core.invoke`; command payloads and responses are serialized with Serde.
- Connection profiles are saved to the Tauri app configuration directory as `connections.json`; passwords are masked before profiles are returned to the renderer.
- Redis operations use the synchronous `redis` crate and open short-lived connections per command. The in-memory app state tracks active profiles and the selected DB.
- `SCAN` is used for key browsing. Type-specific commands inspect strings, hashes, lists, sets, sorted sets, streams, and RedisJSON-like values.

## Tests

- `npm run check` runs `cargo check --manifest-path src-tauri/Cargo.toml`. No Rust unit tests are present yet.

## Maintenance Notes

- Update this file when Tauri command names, response shapes, stored connection fields, Redis safety rules, or bundle settings change.
