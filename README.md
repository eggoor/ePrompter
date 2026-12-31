# ePrompter

An offline-first desktop knowledge base built with Electron, React, TypeScript, SQLite and CodeMirror 6. Knowledge bases are independent SQLite files. The application uses one active database at a time.

## Install and run

Install the Node.js version listed in `.nvmrc`, then run `npm ci`. The SQLite module includes prebuilt x64 and arm64 binaries for Windows, macOS and Linux, so SQLite itself is not compiled there. Its install step still runs `node-gyp`, which needs Python and the platform's C++ build tools.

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

Development builds the main process and preload at startup. Restart the command after changing those files. Packaging requires the target platform's build prerequisites. The same SQLite binary works in Node.js and Electron, so `npm run rebuild:native` is not normally needed.

## GitHub Actions

CI runs formatting, type checks, tests and builds on Windows, macOS and Linux. Desktop tests run on Windows. The CI retry workflow retries runs only when all failed jobs were cancelled before starting their steps, up to six attempts.

Push a tag matching the package version, such as `v0.1.0`, to run CI, build the three platform distributions and create a GitHub release with generated notes. Release packages use the runner's default architecture.

## Using knowledge bases

Create or open a database from the welcome screen or database dialog. A database contains fields and their chapters. Each chapter automatically has one Markdown elaboration, initially empty and ready for editing. Elaborations cannot be created or deleted separately and do not have tags. Fields and chapters support tags through the compact + control. Use the panel filters to narrow fields and chapters or highlight matches in an elaboration. The database dialog lists recent files and can remove a recent entry without deleting the file. New databases are saved with the `.kbase.db` extension. Files ending in `.kbase` are archives, which are imported rather than opened.

Use the editor mode controls to switch between rendered Markdown, live editing and raw source. Add a field or chapter with the + button in its panel, and right-click an entry to rename, tag, move or delete it. The toolbar covers global search, import, export, backups, databases, settings and help.

Edits are saved automatically after a short delay. Autosave can be turned off in settings. At startup the application reopens the last database and selection, unless you had returned to the home screen.

Press F1 to see the keyboard shortcuts, which are defined in `src/shared/shortcuts.ts`. Find and replace are also available through the editor controls. Replace changes one match at a time.

The editor has a few more shortcuts: Ctrl+Z and Ctrl+Y undo and redo, and Ctrl+B, Ctrl+I, Ctrl+K and Ctrl+\` format the selection as bold, italic, a link or inline code. On macOS, use Cmd instead of Ctrl, and Cmd+Shift+Z to redo.

## Architecture and storage

The main process in `src/main` owns the database, file dialogs, archives, backups and settings. The preload in `src/preload` exposes the typed API defined in `src/shared/ipc.ts`. React and Zustand in `src/renderer` manage the interface and editing state.

The database schema in `src/main/db/schema.ts` contains metadata, migration history, application state, fields, chapters, elaborations (stored in the existing `details` table), and field and chapter tags. A unique index allows at most one elaboration per chapter. A SQLite FTS5 table indexes elaboration text. Repositories in `src/main/db/repositories.ts` provide the data operations.

Schema version 2 combines older multi-detail chapters into one elaboration with a heading for each former detail. Former detail tags move to the chapter. Original detail records and tags are retained in `legacy_detail_snapshots` for recovery.

Recent databases, preferences and session state are stored in the application's user-data directory. New databases and backups also go there unless you choose another location. The database display name is independent of its UUID.

## Archives

The version 1 `.kbase` format is a ZIP containing `manifest.json`, `fields.json`, `chapters.json`, `details.json` and one Markdown file per elaboration under `details/`. The existing format names remain for archive compatibility. Partial exports include the ancestors needed to restore selected items. Older archives with multiple details per chapter are combined on import.

Import preview compares UUIDs. Skip leaves matching records unchanged, merge updates records with newer timestamps, and replace updates matching records from the archive. Imports run in a database transaction. Password-protected archives are currently unsupported.

## Backups and recovery

Create a backup from the backup dialog and choose a backup directory in settings. Settings can also turn on automatic backups, which run whenever a database is created or opened. Backups are SQLite database files.

By default, only the 10 newest backups of each database are kept, including manual ones. Creating another deletes the oldest. Change the limit in settings, or copy backups you want to keep to another directory.

Restoring a backup replaces the contents of the open database. The dialog lists every backup in the directory, including those of other databases, so check the file name first. If there are unsaved edits, the application asks what to do with them. The replaced file is kept beside the database with `.before-restore.bak` added to its name, until the next restore overwrites it. Keep a separate copy of important databases and backups before recovery.

## Validation status

Automated tests cover database operations, repositories, settings, backups, archive round trips, filtering, Markdown and store behavior. Desktop tests cover editing, keyboard shortcuts and session restore. CI runs the desktop tests on Windows only and does not test packaged applications, so check the packages on each target operating system before distributing a release.
