# Redis Lens

A clean Tauri desktop client for macOS. It focuses on a fast workspace flow:

- Connections and logical DBs on the left
- Searchable keyspace and typed value inspector in the main workspace
- Safe key operations in the inspector
- Collapsible left rail and bottom command drawer for focused key/value work

## Run on macOS

```bash
git clone https://github.com/langzf/redis-lens.git
cd redis-lens
npm install
npm start
```

`npm start` launches the Tauri development app. Rust/Cargo are required for development.

## Build a macOS app

```bash
npm run package:mac
```

The app will be created in `src-tauri/target/release/bundle/macos/Redis Lens.app`.

For a DMG:

```bash
npm run dist:mac
```

## Features

- Save multiple Redis connections
- Custom macOS app icon and in-app brand mark
- Supports host, port, username, password, default DB, TLS, and read-only mode
- Shows DB list with key counts when Redis exposes keyspace metadata
- Scans keys with pattern and type filters
- Shows key metadata: type, TTL, memory usage, encoding
- Inspects String, Hash, List, Set, ZSet, Stream, and RedisJSON-like values
- Shows Stream consumer groups and consumers, with manual stale consumer cleanup
- Edits String values and Hash fields
- Creates String keys
- Renames keys, changes TTL, persists TTL, and deletes keys with confirmation
- Includes a bottom command workbench with quote-aware parsing and dangerous command confirmation
- Collapses the connection/DB sidebar while keeping the active workspace visible

## Safety Notes

Production connections should be marked read-only. Redis Lens blocks known write commands in read-only mode and asks for confirmation before dangerous commands such as `FLUSHDB` and `FLUSHALL`.

Connection profiles are stored in the Tauri app configuration directory. Passwords are masked in the UI, but they are not yet stored in macOS Keychain.
