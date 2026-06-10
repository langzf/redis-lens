# Module: Project Root

## Purpose

The project root owns Redis Lens package metadata, dependency declarations, Tauri CLI scripts, repository-level documentation, and generated release output. Maintainers should work here when changing install/start/build commands, app packaging, dependency versions, or top-level usage documentation.

## Important Files

- `package.json`: Defines npm scripts and the Tauri CLI development dependency.
- `package-lock.json`: Pins the installed dependency graph for reproducible local installs.
- `README.md`: Explains how to install, run, package, and use the Redis Lens app.
- `LICENSE`: MIT license text used by the npm package and GitHub repository.
- `PROJECT_CODE_STRUCTURE.md`: Maps the project modules and links to each module document.
- `.gitignore`: Excludes dependency folders, Tauri build output, legacy release output, logs, and macOS metadata.

## Main APIs And Functions

- `npm start` / `npm run dev`: Launches the Tauri desktop app from source.
- `npm run check`: Runs the renderer JavaScript syntax check and `cargo check`.
- `npm run package:mac`: Builds an unpacked macOS app bundle through Tauri.
- `npm run dist:mac`: Builds a DMG through Tauri.

## Data Flow And Integrations

- The packaged app uses `src-tauri/src/main.rs` as the Rust entrypoint and serves the static frontend from `src/renderer`.
- Tauri release artifacts are written under `src-tauri/target/`; they are generated files and are ignored by Git.
- Tauri builds are locally ad-hoc signed unless a distribution identity and notarization settings are added.

## Tests

- `npm run check` passed during setup. No unit, integration, or renderer automation tests are currently present.

## Maintenance Notes

- Keep dependency versions in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` aligned after installs.
- Add a distribution signing identity and notarization settings before distributing the app outside local use.
