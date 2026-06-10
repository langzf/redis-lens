# Project Code Structure

## Project Purpose

Redis Lens is a macOS Tauri desktop client for browsing and editing Redis data. It provides saved connections, logical DB navigation, SCAN-based key browsing, typed value inspection, safe key operations, and a command workbench.

## Module Map

| Module | Responsibility | Detailed Doc | Key Entry Points | Notes |
| --- | --- | --- | --- | --- |
| `.` | Project manifest, install scripts, packaging configuration, README, and top-level maintenance notes. | [MODULE.md](MODULE.md) | `package.json`, `README.md` | Builds a local macOS Tauri app. |
| `src-tauri` | Tauri shell, Rust Redis command backend, app configuration persistence, command safety checks, bundle configuration, and icon assets. | [src-tauri/MODULE.md](src-tauri/MODULE.md) | `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` | Stores connection profiles in the Tauri app config directory. |
| `src/renderer` | Desktop UI for connections, DBs, key scanning, value inspection/editing, TTL/delete/rename actions, create-key flow, and the bottom workbench drawer. | [src/renderer/MODULE.md](src/renderer/MODULE.md) | `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/styles.css` | Plain HTML/CSS/JS; no frontend build step. |
| `src-tauri/src` | Rust command implementation for Redis connections, keyspace scans, value inspection, mutations, and workbench command safety. | [src-tauri/src/MODULE.md](src-tauri/src/MODULE.md) | `src-tauri/src/main.rs` | Nested implementation module inside the Tauri shell. |

## How To Keep This Updated

- Use the `module-docs-sync` skill after code changes.
- Update the affected module's `MODULE.md` when important files, functions, routes, APIs, data models, jobs, or integrations change.
- Update this overview when modules are added, removed, renamed, or their ownership boundaries change.
