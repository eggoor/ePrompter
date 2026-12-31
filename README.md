# ePrompter

An offline-first desktop knowledge base built with Electron, React, TypeScript, SQLite and CodeMirror 6. Knowledge bases are independent SQLite files. The application uses one active database at a time.

## Install and run

Install a current Node.js release compatible with the versions in `package.json`, then run `npm ci`. Native SQLite builds may require platform build tools.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite and Electron for development |
| `npm start` | Build and launch the desktop application |
| `npm run typecheck` | Check main and renderer TypeScript |
| `npm test` | Run Vitest unit and integration tests |
| `npm run format:check` | Check source and test formatting |
| `npm run build` | Build the renderer, main process and preload |
| `npm run test:e2e` | Run desktop tests after building |
| `npm run dist:win` | Package for Windows |
| `npm run dist:mac` | Package for macOS |
| `npm run dist:linux` | Package for Linux |

Development builds the main process and preload at startup. Restart the command after changing those files. Packaging requires the target platform's build prerequisites. SQLite native modules may need rebuilding for Electron with `npm run rebuild:native`. Run tests against the Node-compatible build of the module.

## GitHub Actions

CI runs formatting, type checks, tests and builds on Windows, macOS and Linux. Desktop tests run on Windows. The CI retry workflow retries runs only when all failed jobs were cancelled before starting their steps, up to six attempts.

Push a tag matching the package version, such as `v0.1.0`, to run CI, build the three platform distributions and create a GitHub release with generated notes. Release packages use the runner's default architecture.

## Using knowledge bases

Create or open a database from the welcome screen or database dialog. A database contains fields and their chapters. Each chapter automatically has one Markdown elaboration, initially empty and ready for editing. Elaborations cannot be created or deleted separately and do not have tags. Fields and chapters support tags through the compact + control. Use the panel filters to narrow fields and chapters or highlight matches in an elaboration. The database dialog lists recent files and can remove a recent entry without deleting the file.

Use the editor mode controls to switch between rendered Markdown, live editing and raw source. Use the toolbar and context menus for entity operations, import, export, backups and settings.

Keyboard shortcuts are listed in `src/shared/shortcuts.ts`. Editor shortcuts for find, replace and undo/redo are available through the editor controls.

## Architecture and storage

The main process in `src/main` owns the database, file dialogs, archives, backups and settings. The preload in `src/preload` exposes the typed API defined in `src/shared/ipc.ts`. React and Zustand in `src/renderer` manage the interface and editing state.

The database schema in `src/main/db/schema.ts` contains metadata, migration history, application state, fields, chapters, elaborations (stored in the existing `details` table), and field and chapter tags. A unique index allows at most one elaboration per chapter. A SQLite FTS5 table indexes elaboration text. Repositories in `src/main/db/repositories.ts` provide the data operations.

Schema version 2 combines older multi-detail chapters into one elaboration with a heading for each former detail. Former detail tags move to the chapter. Original detail records and tags are retained in `legacy_detail_snapshots` for recovery.

Recent databases and preferences are stored in the application's user-data directory. The database display name is independent of its UUID.

## Archives

The version 1 `.kbase` format is a ZIP containing `manifest.json`, `fields.json`, `chapters.json`, `details.json` and one Markdown file per elaboration under `details/`. The existing format names remain for archive compatibility. Partial exports include the ancestors needed to restore selected items. Older archives with multiple details per chapter are combined on import.

Import preview compares UUIDs. Skip leaves matching records unchanged, merge updates records with newer timestamps, and replace updates matching records from the archive. Imports run in a database transaction. Password-protected archives are currently unsupported.

## Backups and recovery

Create a backup from the backup dialog and choose a backup directory in settings. Backups are SQLite database files. Restore from the backup dialog after saving any open edits. Keep a separate copy of important databases and backups before recovery.

## Validation status

Automated tests cover database operations, repositories, settings, backups, archive round trips, filtering, Markdown and store behavior. Run the build and tests on each target operating system before distributing a release. Packaging configuration exists for Windows, macOS and Linux. Builds on other platforms have not been verified from this workspace.
