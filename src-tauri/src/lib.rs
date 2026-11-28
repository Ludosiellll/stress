mod commands;

use std::time::{SystemTime, UNIX_EPOCH};

use tauri::plugin::{Builder as PluginBuilder, TauriPlugin};
use tauri::{Manager, Runtime};
use tauri_plugin_sql::{Migration, MigrationKind};

/// Connection string the frontend passes to `Database.load` and `db_batch`.
pub const DB_URL: &str = "sqlite:trainer.db";
/// tauri-plugin-sql 2.5.0 resolves `sqlite:<file>` against `app_config_dir()` (wrapper.rs:89-96).
const DB_FILE: &str = "trainer.db";
const BACKUP_DIR: &str = "backups";

/// Seconds since the Unix epoch; 0 if the clock is before it.
fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Versioned schema migrations; the plugin runs them when the frontend loads the database.
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "logic_item_time_limit",
            sql: include_str!("../migrations/0002_logic_item_time_limit.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "logic exercises",
            sql: include_str!("../migrations/0003_logic.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// Backs up the database file before anything can open it. Plugins are initialized in
/// registration order inside `Builder::build` (tauri 2.12 app.rs:2607), before the windows
/// are created and before the app `setup` hook runs (app.rs:2691-2698), so registering this
/// plugin first guarantees no webview has loaded the database yet. A failed backup does not
/// stop the app: the outcome is kept as `BackupStatus` state for the `backup_status` command (R21).
fn backup_plugin<R: Runtime>() -> TauriPlugin<R> {
    PluginBuilder::new("db-backup")
        .setup(|app, _api| {
            let version = app.package_info().version.to_string();
            let now = unix_now();
            let result = app
                .path()
                .app_config_dir()
                .map_err(|e| e.to_string())
                .and_then(|dir| {
                    backup::run_backup_if_needed(
                        &dir.join(DB_FILE),
                        &dir.join(BACKUP_DIR),
                        &version,
                        now,
                    )
                    .map_err(|e| e.to_string())
                });
            let status = commands::BackupStatus::from_result(result, now);
            if let Some(e) = &status.error {
                eprintln!("database backup failed: {e}");
            }
            app.manage(status);
            Ok(())
        })
        .build()
}

/// Label of the window from tauri.conf.json (the default label of the first window).
#[cfg(desktop)]
const MAIN_WINDOW: &str = "main";

/// A second launch brings the running window forward instead of opening another app on the same
/// database (M7). Registered first: in the second process the plugin exits during its setup, before
/// the backup plugin or plugin-sql run. Desktop only: the plugin does not support Android, where the
/// system itself keeps one instance of the app's activity.
#[cfg(desktop)]
fn focus_existing_window<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The app on the desktop (`main.rs`) and on Android (the entry point the generated Android project
/// loads from the `cdylib`). On Android the database, its backups and the backup's `last_version`
/// live in the app's private folder: `app_config_dir()` resolves there (tauri 2.12 PathPlugin.kt
/// `getConfigDir`: `activity.dataDir`), which needs no permission.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        focus_existing_window(app);
    }));
    // The phone saves the copy and the error report through the system «Сохранить» dialog and opens a copy through
    // the system file picker; `fs` writes and reads the content URIs they return (phone spec §7). Not on the desktop.
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    builder
        .plugin(backup_plugin())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::backup_now,
            commands::backup_status,
            commands::db_batch,
            commands::export_file
        ])
        .run(tauri::generate_context!())
        .expect("ошибка при запуске приложения");
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::migrate::{Migration as SqlxMigration, MigrationType, Migrator};
    use std::borrow::Cow;

    /// The plugin's conversion (tauri-plugin-sql 2.5.0 lib.rs:118-135): Up → ReversibleUp, no_tx false.
    fn sqlx_migrations() -> Vec<SqlxMigration> {
        migrations()
            .into_iter()
            .filter(|m| matches!(m.kind, MigrationKind::Up))
            .map(|m| {
                SqlxMigration::new(
                    m.version,
                    m.description.into(),
                    MigrationType::ReversibleUp,
                    m.sql.into(),
                    false,
                )
            })
            .collect()
    }

    /// Same settings as `Migrator::new` (what the plugin calls).
    fn migrator() -> Migrator {
        migrator_up_to(i64::MAX)
    }

    /// The migrator of an older release: only the migrations up to `version`.
    fn migrator_up_to(version: i64) -> Migrator {
        Migrator {
            migrations: Cow::Owned(
                sqlx_migrations()
                    .into_iter()
                    .filter(|m| m.version <= version)
                    .collect(),
            ),
            ..Migrator::DEFAULT
        }
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    /// Shipped migrations must never change: sqlx stores this SHA-384 per applied migration and
    /// refuses to open a database whose recorded checksum differs (VersionMismatch). Add a new
    /// migration file instead of editing an old one.
    #[test]
    fn shipped_migration_checksums_are_pinned() {
        let pinned: [(i64, &str); 3] = [
            (
                1,
                "accc2b179dca5ad7a8c2a5305afc88a738f6bdbcbe540fa0d3a991f45e3b790a9f717ee301c6afa43dc0cb4b3be2293b",
            ),
            (
                2,
                "ff571ea8b8116558b3ad4eaaf83ad1cf3ec21a521a506d089d1a1e1f770d9567d910aea8f33df1d2b9f34fb5ffa5ab89",
            ),
            (
                3,
                "89367e5c57ad1736c3e89829a204a8ea38de21c5d802fb1a8b614184ad1727b6c75278a45199dff4f1c1ee1b630b2202",
            ),
        ];
        let actual: Vec<(i64, String)> = sqlx_migrations()
            .iter()
            .map(|m| (m.version, hex(&m.checksum)))
            .collect();
        for (version, sum) in pinned {
            let found = actual.iter().find(|(v, _)| *v == version);
            assert_eq!(
                found.map(|(_, s)| s.as_str()),
                Some(sum),
                "migration {version} changed"
            );
        }
    }

    #[test]
    fn migrator_runs_once_and_is_a_no_op_on_the_next_start() {
        tauri::async_runtime::block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let options = sqlx::sqlite::SqliteConnectOptions::new()
                .filename(dir.path().join("trainer.db"))
                .create_if_missing(true);
            let pool = sqlx::SqlitePool::connect_with(options.clone())
                .await
                .unwrap();
            migrator().run(&pool).await.unwrap();
            sqlx::query("INSERT INTO settings (key, value) VALUES ('layout', '\"pult\"')")
                .execute(&pool)
                .await
                .unwrap();
            pool.close().await;

            // Next app start: a new pool, the same migrations.
            let pool = sqlx::SqlitePool::connect_with(options).await.unwrap();
            migrator().run(&pool).await.unwrap();
            let applied: Vec<(i64,)> = sqlx::query_as("SELECT version FROM _sqlx_migrations")
                .fetch_all(&pool)
                .await
                .unwrap();
            assert_eq!(applied, vec![(1,), (2,), (3,)]);
            let kept: (String,) = sqlx::query_as("SELECT value FROM settings WHERE key = 'layout'")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(kept.0, "\"pult\"");
        });
    }

    /// 0.1.0 → 0.2.0 for a user with history: migration 2 runs on the existing database, the old
    /// rows stay as they were and an old number-series item has no per-item limit (reads as 40 s).
    #[test]
    fn upgrades_a_0_1_0_database() {
        tauri::async_runtime::block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let options = sqlx::sqlite::SqliteConnectOptions::new()
                .filename(dir.path().join("trainer.db"))
                .create_if_missing(true);
            let pool = sqlx::SqlitePool::connect_with(options.clone())
                .await
                .unwrap();
            migrator_up_to(1).run(&pool).await.unwrap();
            sqlx::raw_sql(
                "INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version)
                   VALUES ('s1', '2026-10-01T08:00:00.000Z', NULL, 'training', 'w1', '0.1.0');
                 INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json)
                   VALUES ('b1', 's1', 'numseries', 0, 0, '{}', 1, '[]', '2026-10-01T08:01:00.000Z', '{}');
                 INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, at)
                   VALUES ('i1', 'b1', 'arith', 7, 850, 12, 12, 1, 5000, '2026-10-01T08:02:00.000Z');",
            )
            .execute(&pool)
            .await
            .unwrap();
            pool.close().await;

            // First start of 0.2.0 on the same file.
            let pool = sqlx::SqlitePool::connect_with(options).await.unwrap();
            migrator().run(&pool).await.unwrap();
            let applied: Vec<(i64,)> =
                sqlx::query_as("SELECT version FROM _sqlx_migrations ORDER BY version")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(applied, vec![(1,), (2,), (3,)]);
            let old: (String, f64, f64, Option<f64>) = sqlx::query_as(
                "SELECT family, difficulty, time_ms, time_limit_ms FROM logic_items WHERE id = 'i1'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(old, ("arith".to_string(), 850.0, 5000.0, None));
            let counts: (i64, i64) = sqlx::query_as(
                "SELECT (SELECT COUNT(*) FROM sessions), (SELECT COUNT(*) FROM blocks)",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(counts, (1, 1));
        });
    }

    /// answer_text, given_text, d_eff, review_stage of an item (migration 3).
    type NewItemColumns = (Option<String>, Option<String>, Option<f64>, Option<i64>);

    /// Every column of an exercise_state row (migration 3), in table order.
    type ExerciseStateColumns = (String, f64, i64, i64, String, Option<String>, i64, String);

    /// Every table of a 0.3.0 database (migrations 1–2).
    const TABLES_0_3_0: [&str; 10] = [
        "sessions",
        "blocks",
        "trials",
        "logic_items",
        "diagnostics",
        "wellbeing",
        "module_state",
        "ratings",
        "settings",
        "app_log",
    ];

    /// The rows of `table` in rowid order, each as its listed columns quoted by SQLite and joined
    /// with `|`: equal text means equal values and types (`quote` keeps 1 and 1.0 apart).
    async fn rows_as_text(pool: &sqlx::SqlitePool, table: &str, columns: &[String]) -> Vec<String> {
        let row = columns
            .iter()
            .map(|c| format!("quote({c})"))
            .collect::<Vec<_>>()
            .join(" || '|' || ");
        let rows: Vec<(String,)> =
            sqlx::query_as(&format!("SELECT {row} FROM {table} ORDER BY rowid"))
                .fetch_all(pool)
                .await
                .unwrap();
        rows.into_iter().map(|r| r.0).collect()
    }

    async fn columns_of(pool: &sqlx::SqlitePool, table: &str) -> Vec<String> {
        let columns: Vec<(String,)> =
            sqlx::query_as("SELECT name FROM pragma_table_info(?) ORDER BY cid")
                .bind(table)
                .fetch_all(pool)
                .await
                .unwrap();
        columns.into_iter().map(|c| c.0).collect()
    }

    /// 0.3.0 → 0.4.0 for a user with a long history: migration 3 runs on the existing database,
    /// every old row keeps every old value, old items read NULL in the four new columns, and the
    /// exercise-state cache starts empty (rebuildCaches fills it on the first start).
    #[test]
    fn upgrades_a_0_3_0_database() {
        tauri::async_runtime::block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let options = sqlx::sqlite::SqliteConnectOptions::new()
                .filename(dir.path().join("trainer.db"))
                .create_if_missing(true);
            let pool = sqlx::SqlitePool::connect_with(options.clone())
                .await
                .unwrap();
            migrator_up_to(2).run(&pool).await.unwrap();
            sqlx::raw_sql(
                r#"INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version) VALUES
                   ('s1', '2026-10-01T08:00:00.000Z', '2026-10-01T08:40:00.000Z', 'training', 'base', '0.1.0'),
                   ('s2', '2026-11-01T08:00:00.000Z', '2026-11-01T08:50:00.000Z', 'diagnostic', 'base', '0.3.0'),
                   ('s3', '2026-11-02T08:00:00.000Z', NULL, 'free', 'peak', '0.3.0');
                 INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json) VALUES
                   ('b1', 's1', 'pzmr', 3, 3.5, '{"windowMs":512}', 0.85, '["calibration"]', '2026-10-01T08:01:00.000Z', '{"medianRt":301.5}'),
                   ('b2', 's1', 'numseries', 0, 0, '{"items":10}', 0.7, '[]', '2026-10-01T08:10:00.000Z', '{"correct":7,"total":10}'),
                   ('b3', 's2', 'gorbov', 5, 5, '{}', 1, '["timing_unreliable"]', '2026-11-01T08:05:00.000Z', '{}'),
                   ('b4', 's3', 'pzmr', 4, 4, '{"band":1,"windowMs":480}', 0.9, '["warmup"]', '2026-11-02T08:01:00.000Z', '{}'),
                   ('b5', 's3', 'memory', 12, 12.5, '{"band":2}', 0.75, '["test_format","discarded"]', '2026-11-02T08:10:00.000Z', '{}'),
                   ('b6', 's3', 'numseries', 0, 0, '{"items":10}', 0.4, '["overload","fatigued"]', '2026-11-02T08:20:00.000Z', '{"correct":4,"total":10}');
                 INSERT INTO trials (id, block_id, idx, stimulus_json, response_json, onset_ts, response_ts, rt_ms, outcome, frame_dropped) VALUES
                   ('t1', 'b1', 0, '{"color":"red"}', '{"key":"Space"}', 1000.25, 1301.75, 301.5, 'hit', 0),
                   ('t2', 'b4', 0, '{}', '{}', NULL, NULL, NULL, 'miss', 1);
                 INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, time_limit_ms, at) VALUES
                   ('i1', 'b2', 'arith', 4000000000, 850, -12, -12, 1, 12345.5, NULL, '2026-10-01T08:11:00.000Z'),
                   ('i2', 'b6', 'letters', 7, 1100, 5, NULL, 0, 20000, 20000, '2026-11-02T08:21:00.000Z'),
                   ('i3', 'b6', 'digitsum', 9, 1000.5, 14, 13, 0, 9000, 11900, '2026-11-02T08:22:00.000Z');
                 INSERT INTO diagnostics (id, session_id, number, at, results_json)
                   VALUES ('d1', 's2', 1, '2026-11-01T08:50:00.000Z', '{"pzmr":{"medianRt":250}}');
                 INSERT INTO wellbeing (id, date, sleep_h, caffeine, mood) VALUES ('w1', '2026-11-01', 7.5, 1, 4);
                 INSERT INTO module_state (module, l_saved, session_end_levels_json, saved_history_json, plateau, last_trained_at, lifetime_blocks)
                   VALUES ('pzmr', 3.5, '[3.5]', '[3.5]', 0, '2026-10-01T08:01:00.000Z', 2);
                 INSERT INTO ratings (family, rating, n, updated_at) VALUES ('arith', 1012.5, 1, '2026-10-01T08:40:00.000Z');
                 INSERT INTO settings (key, value) VALUES ('layout', '"pult"'), ('testDate', '"2026-12-15"'), ('layoutRotation', 'false');
                 INSERT INTO app_log (id, at, level, message, detail) VALUES ('l1', '2026-11-02T08:30:00.000Z', 'info', 'saved', '');"#,
            )
            .execute(&pool)
            .await
            .unwrap();
            let mut before = Vec::new();
            for table in TABLES_0_3_0 {
                let columns = columns_of(&pool, table).await;
                let rows = rows_as_text(&pool, table, &columns).await;
                assert!(!rows.is_empty(), "{table} has no rows to compare");
                before.push((table, columns, rows));
            }
            pool.close().await;

            // First start of 0.4.0 on the same file.
            let pool = sqlx::SqlitePool::connect_with(options).await.unwrap();
            migrator().run(&pool).await.unwrap();
            let applied: Vec<(i64,)> =
                sqlx::query_as("SELECT version FROM _sqlx_migrations ORDER BY version")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(applied, vec![(1,), (2,), (3,)]);
            for (table, columns, rows) in &before {
                assert_eq!(
                    &rows_as_text(&pool, table, columns).await,
                    rows,
                    "rows of {table} changed"
                );
            }
            let added: Vec<NewItemColumns> =
                sqlx::query_as(
                    "SELECT answer_text, given_text, d_eff, review_stage FROM logic_items ORDER BY rowid",
                )
                .fetch_all(&pool)
                .await
                .unwrap();
            assert_eq!(added, vec![(None, None, None, None); 3]);
            let states: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM exercise_state")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(states, (0,));
            let index: Vec<(String, String)> = sqlx::query_as(
                "SELECT tbl_name, sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_logic_items_family_at'",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                index,
                vec![(
                    "logic_items".to_string(),
                    "CREATE INDEX idx_logic_items_family_at ON logic_items (family, at)"
                        .to_string()
                )]
            );

            // 0.4.0 writes a «Счёт и логика» session, a set block and an item with all four new columns.
            sqlx::raw_sql(
                "INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version)
                   VALUES ('s4', '2026-12-01T08:00:00.000Z', NULL, 'logic', 'base', '0.4.0');
                 INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json)
                   VALUES ('b7', 's4', 'percent', 0, 0, '{}', 0.5, '[]', '2026-12-01T08:01:00.000Z', '{}');
                 INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, time_limit_ms, at,
                                          answer_text, given_text, d_eff, review_stage)
                   VALUES ('i4', 'b7', 'p_fracadd', 11, 1150, 0, NULL, 1, 30000, 90000, '2026-12-01T08:02:00.000Z',
                           '1 3/4', '7/4', 1210.25, 2);",
            )
            .execute(&pool)
            .await
            .unwrap();
            let fresh: NewItemColumns = sqlx::query_as(
                "SELECT answer_text, given_text, d_eff, review_stage FROM logic_items WHERE id = 'i4'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                fresh,
                (
                    Some("1 3/4".to_string()),
                    Some("7/4".to_string()),
                    Some(1210.25),
                    Some(2)
                )
            );
            sqlx::query(
                "INSERT INTO exercise_state (exercise, rating, n, pace, pace_window_json, last_trained_at, sets, updated_at)
                   VALUES ('percent', 1005.5, 1, 0, '[true]', '2026-12-01T08:01:00.000Z', 1, '2026-12-01T08:30:00.000Z')",
            )
            .execute(&pool)
            .await
            .unwrap();
            // The cache row reads back with its values and its SQLite types (rating stays REAL, n INTEGER).
            let state: ExerciseStateColumns = sqlx::query_as(
                "SELECT exercise, rating, n, pace, pace_window_json, last_trained_at, sets, updated_at FROM exercise_state",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                state,
                (
                    "percent".to_string(),
                    1005.5,
                    1,
                    0,
                    "[true]".to_string(),
                    Some("2026-12-01T08:01:00.000Z".to_string()),
                    1,
                    "2026-12-01T08:30:00.000Z".to_string()
                )
            );
            let types: (String,) = sqlx::query_as(
                "SELECT typeof(exercise) || ' ' || typeof(rating) || ' ' || typeof(n) || ' ' || typeof(pace) || ' ' ||
                        typeof(pace_window_json) || ' ' || typeof(last_trained_at) || ' ' || typeof(sets) || ' ' || typeof(updated_at)
                 FROM exercise_state",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(types.0, "text real integer integer text text integer text");
            // rating is NOT NULL: a NaN that reached the bridge as null cannot be stored.
            let null_rating = sqlx::query(
                "INSERT INTO exercise_state (exercise, rating, n, pace, pace_window_json, last_trained_at, sets, updated_at)
                   VALUES ('mental', NULL, 0, 0, '[]', NULL, 0, '2026-12-01T08:30:00.000Z')",
            )
            .execute(&pool)
            .await
            .unwrap_err();
            assert!(
                null_rating
                    .to_string()
                    .contains("NOT NULL constraint failed: exercise_state.rating"),
                "{null_rating}"
            );
            let rows: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM exercise_state")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(rows, (1,));
        });
    }

    #[test]
    fn migration_applies_on_sqlx_sqlite() {
        tauri::async_runtime::block_on(async {
            let pool = sqlx::sqlite::SqlitePoolOptions::new()
                .max_connections(1)
                .connect("sqlite::memory:")
                .await
                .unwrap();
            for m in migrations() {
                sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
            }
            let tables: Vec<(String,)> =
                sqlx::query_as("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            let names: Vec<&str> = tables.iter().map(|t| t.0.as_str()).collect();
            assert_eq!(
                names,
                [
                    "app_log",
                    "blocks",
                    "diagnostics",
                    "exercise_state",
                    "logic_items",
                    "module_state",
                    "ratings",
                    "sessions",
                    "settings",
                    "trials",
                    "wellbeing"
                ]
            );
        });
    }
}
