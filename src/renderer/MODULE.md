# Module: src/renderer

## Purpose

This module owns the user-facing Redis Lens interface. Maintainers should work here when changing layout, connection and DB navigation, key scanning controls, value inspector rendering/editing, create-key modals, toast feedback, or bottom workbench drawer interactions.

## Important Files

- `src/renderer/index.html`: Defines the static Tauri renderer shell, including the collapsible connection sidebar, keyspace/inspector workspace, bottom workbench drawer, key and stream-consumer dialogs, toast and key-tooltip regions, and brand icon.
- `src/renderer/app.js`: Holds renderer state, binds UI events, calls `window.redisLens` or Tauri invoke wrappers, renders connections/DBs/keys/values, and implements UI flows for scan, inspect, edit, TTL, rename, delete, create string key, stream consumer cleanup, run command, long key hover tooltips, sidebar collapse, and workbench drawer collapse.
- `src/renderer/styles.css`: Provides the aligned desktop workspace, stable collapsible rail state, light developer-tool visual system, responsive constraints, controls, tables, inspector, stream consumer panels, bottom workbench drawer, dialogs, key tooltips, and feedback states.
- `src/renderer/assets/redis-lens-icon.svg`: SVG brand mark used inside the app shell.

## Main APIs And Functions

- State/rendering: `state`, `init`, `bindEvents`, `render`, `renderShell`, `renderConnections`, `renderDatabases`, `renderKeys`, `renderInspector`.
- Redis workflows: `connect`, `selectDatabase`, `refreshDatabases`, `scanKeys`, `inspectKey`, `runCommand`.
- Editing flows: `createStringKey`, `saveStringValue`, `saveHashField`, `handleInspectorAction`, `openDeleteKeyDialog`, `deletePendingKey`, `openStreamConsumerDialog`, `cleanPendingStreamConsumer`.
- Display helpers: `renderValue`, `renderStringValue`, `renderHashValue`, `renderStreamValue`, `showKeyTooltip`, `hideKeyTooltip`, `formatTtl`, `formatDurationMs`, `formatBytes`, `tryPrettyJson`, `escapeHtml`.

## Data Flow And Integrations

- All Redis access goes through the Tauri invoke bridge; the renderer never imports Node, Rust, or Redis directly.
- UI state tracks the active connection, active DB, scanned keys, scan cursor, selected key, selected value, loading state, string formatting mode, persisted sidebar collapse preference, and persisted workbench drawer preference.
- Key browsing uses reset/load-more SCAN flows. Exact key patterns are resolved directly by the backend, and wildcard scans may return a “load more” empty-window state when Redis has more cursor space to scan. Key rows include a dedicated details button, support row-click inspection, and show a bounded hover tooltip with the full key when users need to distinguish long truncated names. Value rendering switches by Redis type and keeps large collections truncated for responsive browsing; Stream values label and display the latest truncated window first.
- Stream values render consumer-group and consumer health panels, with in-app confirmation before deleting a consumer from a group.
- Key deletion uses an in-app confirmation dialog; read-only connections disable mutating controls, including stream consumer cleanup.

## Tests

- No automated renderer tests are present. Syntax is checked through `npm run check`.

## Maintenance Notes

- Keep UI labels, disabled states, and read-only behavior aligned with command safety rules in `src-tauri/src/main.rs`.
