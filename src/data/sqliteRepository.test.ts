import { describe, expect, it } from 'vitest';
import { TARGET_GAP } from '../engine/elo';
import { applyMigrations, openSqlJs, sqlJsExecutor } from '../testing/sqlJsExecutor';
import { repositoryContract, block, session, trial, item } from './repository.contract';
import { SqliteRepository } from './sqliteRepository';

async function fresh() {
  const db = await openSqlJs();
  applyMigrations(db);
  const exec = sqlJsExecutor(db);
  return { db, exec, repo: new SqliteRepository(exec) };
}

describe('SqliteRepository (sql.js)', () => {
  repositoryContract(async () => (await fresh()).repo);

  it('the migration creates the tables and indexes', async () => {
    const { exec } = await fresh();
    const rows = await exec.select<{ type: string; name: string }>(
      "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    );
    expect(rows).toEqual([
      { type: 'index', name: 'idx_blocks_session' },
      { type: 'index', name: 'idx_logic_items_block' },
      { type: 'index', name: 'idx_logic_items_family_at' },
      { type: 'index', name: 'idx_trials_block' },
      { type: 'table', name: 'app_log' },
      { type: 'table', name: 'blocks' },
      { type: 'table', name: 'diagnostics' },
      { type: 'table', name: 'exercise_state' },
      { type: 'table', name: 'logic_items' },
      { type: 'table', name: 'module_state' },
      { type: 'table', name: 'ratings' },
      { type: 'table', name: 'sessions' },
      { type: 'table', name: 'settings' },
      { type: 'table', name: 'trials' },
      { type: 'table', name: 'wellbeing' },
    ]);
  });

  it('stores flags as JSON text, booleans as 0/1 and settings as JSON values', async () => {
    const { exec, repo } = await fresh();
    await repo.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await repo.addBlock(
      block('b1', 's1', '2026-10-01T08:01:00.000Z', { flags: ['fatigued', 'calibration'] }),
      [trial('t1', 'b1', 0, { frameDropped: true })],
      [item('i1', 'b1', '2026-10-01T08:01:00.000Z', { correct: false })],
    );
    await repo.saveSettings({ layout: 'mouse', testDate: null });
    expect(await exec.select('SELECT flags_json FROM blocks')).toEqual([{ flags_json: '["fatigued","calibration"]' }]);
    expect(await exec.select('SELECT frame_dropped FROM trials')).toEqual([{ frame_dropped: 1 }]);
    expect(await exec.select('SELECT correct FROM logic_items')).toEqual([{ correct: 0 }]);
    expect(await exec.select('SELECT key, value FROM settings ORDER BY key')).toEqual([
      { key: 'layout', value: '"mouse"' },
      { key: 'testDate', value: 'null' },
    ]);
  });

  it('W1 database upgrades: an item stored before 0.2.0 reads with no per-item limit', async () => {
    const db = await openSqlJs();
    applyMigrations(db, 1);
    // Rows as 0.1.0 wrote them: logic_items has no time_limit_ms yet.
    db.run(`INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version)
      VALUES ('s1', '2026-10-01T08:00:00.000Z', NULL, 'training', 'w1', '0.1.0')`);
    db.run(`INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json)
      VALUES ('b1', 's1', 'numseries', 0, 0, '{"items":1,"perItemLimitMs":40000,"totalLimitMs":null}', 1, '[]', '2026-10-01T08:01:00.000Z', '{}')`);
    db.run(`INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, at)
      VALUES ('i1', 'b1', 'geom', 7, 900, 48, 48, 1, 5000.5, '2026-10-01T08:02:00.000Z')`);
    applyMigrations(db);
    const repo = new SqliteRepository(sqlJsExecutor(db));
    expect(await repo.listLogicItems()).toEqual([
      {
        id: 'i1',
        blockId: 'b1',
        family: 'geom',
        seed: 7,
        difficulty: 900,
        answer: 48,
        given: 48,
        correct: true,
        timeMs: 5000.5,
        timeLimitMs: null,
        at: '2026-10-01T08:02:00.000Z',
        answerText: null,
        givenText: null,
        dEff: null,
        reviewStage: null,
      },
    ]);
    expect(await repo.listSessions()).toHaveLength(1);
    expect(await repo.listBlocks()).toHaveLength(1);
    // A second run (the next start) applies nothing again.
    applyMigrations(db);
    expect((await repo.listLogicItems())[0]?.timeLimitMs).toBeNull();
  });

  it('stores the per-item time limit in time_limit_ms', async () => {
    const { exec, repo } = await fresh();
    await repo.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await repo.addBlock(block('b1', 's1', '2026-10-01T08:01:00.000Z'), [], [
      item('i1', 'b1', '2026-10-01T08:01:00.000Z', { timeLimitMs: 11_900 }),
      item('i2', 'b1', '2026-10-01T08:01:00.000Z', { timeLimitMs: null }),
    ]);
    expect(await exec.select('SELECT time_limit_ms FROM logic_items ORDER BY rowid')).toEqual([
      { time_limit_ms: 11_900 },
      { time_limit_ms: null },
    ]);
  });

  it('three migrations in a row: 0.1.0 → 0.2.0 → 0.4.0 keeps every row as it was and reads the new item fields as null', async () => {
    const db = await openSqlJs();
    const exec = sqlJsExecutor(db);
    applyMigrations(db, 1);
    db.run(`INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version)
      VALUES ('s1', '2026-10-01T08:00:00.000Z', '2026-10-01T08:30:00.000Z', 'training', 'w1', '0.1.0')`);
    db.run(`INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json)
      VALUES ('b1', 's1', 'numseries', 0, 0, '{"items":1}', 1, '[]', '2026-10-01T08:01:00.000Z', '{"correct":1,"total":1}')`);
    db.run(`INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, at)
      VALUES ('i1', 'b1', 'geom', 7, 900, 48, 48, 1, 5000.5, '2026-10-01T08:02:00.000Z')`);
    applyMigrations(db, 2);
    // Rows as 0.3.0 wrote them: every session kind, flags of 0.3.0, a band, per-item limits, caches and settings.
    db.run(`INSERT INTO sessions (id, started_at, ended_at, kind, phase, app_version) VALUES
      ('s2', '2026-11-01T08:00:00.000Z', NULL, 'diagnostic', 'base', '0.3.0'),
      ('s3', '2026-11-02T08:00:00.000Z', '2026-11-02T08:20:00.000Z', 'free', 'base', '0.3.0')`);
    db.run(`INSERT INTO blocks (id, session_id, module, l_before, l_after, params_json, score, flags_json, started_at, summary_json) VALUES
      ('b2', 's2', 'pzmr', 3, 3, '{"band":1,"windowMs":480}', 0.8, '["warmup"]', '2026-11-01T08:01:00.000Z', '{}'),
      ('b3', 's3', 'numseries', 0, 0, '{"items":2}', 0.5, '["test_format","discarded"]', '2026-11-02T08:01:00.000Z', '{"correct":1,"total":2}')`);
    db.run(`INSERT INTO trials (id, block_id, idx, stimulus_json, response_json, onset_ts, response_ts, rt_ms, outcome, frame_dropped)
      VALUES ('t1', 'b2', 0, '{}', '{}', 10.5, 300.25, 289.75, 'hit', 0)`);
    db.run(`INSERT INTO logic_items (id, block_id, family, seed, difficulty, answer, given, correct, time_ms, time_limit_ms, at) VALUES
      ('i2', 'b3', 'letters', 3, 1100, 5, NULL, 0, 40000, 20000, '2026-11-02T08:02:00.000Z'),
      ('i3', 'b3', 'digitsum', 9, 1000, 14, 14, 1, 9000, NULL, '2026-11-02T08:03:00.000Z')`);
    db.run(`INSERT INTO diagnostics (id, session_id, number, at, results_json) VALUES ('d1', 's2', 1, '2026-11-01T08:30:00.000Z', '{}')`);
    db.run(`INSERT INTO wellbeing (id, date, sleep_h, caffeine, mood) VALUES ('w1', '2026-11-01', 7.5, 1, 4)`);
    db.run(`INSERT INTO module_state (module, l_saved, session_end_levels_json, saved_history_json, plateau, last_trained_at, lifetime_blocks)
      VALUES ('pzmr', 3, '[3]', '[3]', 0, '2026-11-01T08:01:00.000Z', 1)`);
    db.run(`INSERT INTO ratings (family, rating, n, updated_at) VALUES ('letters', 990.5, 1, '2026-11-02T08:20:00.000Z')`);
    db.run(`INSERT INTO settings (key, value) VALUES ('layout', '"pult"'), ('testDate', '"2026-12-15"')`);
    db.run(`INSERT INTO app_log (id, at, level, message, detail) VALUES ('l1', '2026-11-02T08:21:00.000Z', 'info', 'saved', '')`);
    const tables = ['sessions', 'blocks', 'trials', 'logic_items', 'diagnostics', 'wellbeing', 'module_state', 'ratings', 'settings', 'app_log'];
    const before = new Map<string, Record<string, unknown>[]>();
    for (const t of tables) before.set(t, await exec.select<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY rowid`));

    applyMigrations(db);
    expect(db.exec('PRAGMA user_version')[0]?.values).toEqual([[3]]);
    for (const t of tables) {
      const rows = before.get(t) ?? [];
      expect(rows.length, t).toBeGreaterThan(0);
      const columns = Object.keys(rows[0] ?? {});
      expect(await exec.select(`SELECT ${columns.join(', ')} FROM ${t} ORDER BY rowid`), t).toEqual(rows);
    }
    expect(await exec.select('SELECT answer_text, given_text, d_eff, review_stage FROM logic_items ORDER BY rowid')).toEqual(
      Array.from({ length: 3 }, () => ({ answer_text: null, given_text: null, d_eff: null, review_stage: null })),
    );
    expect(await exec.select('SELECT * FROM exercise_state')).toEqual([]);

    const repo = new SqliteRepository(exec);
    const items = await repo.listLogicItems();
    expect(items.map((i) => [i.id, i.timeLimitMs, i.answerText, i.givenText, i.dEff, i.reviewStage])).toEqual([
      ['i1', null, null, null, null, null],
      ['i2', 20_000, null, null, null, null],
      ['i3', null, null, null, null, null],
    ]);
    expect((await repo.listSessions()).map((x) => x.kind)).toEqual(['training', 'diagnostic', 'free']);
    expect((await repo.listBlocks()).map((b) => b.flags)).toEqual([[], ['warmup'], ['test_format', 'discarded']]);
    expect(await repo.getSettings()).toMatchObject({ layout: 'pult', testDate: '2026-12-15', theme: 'light', lessonsSeen: [], flaggedItems: [] });

    // 0.4.0 writes a session of a new kind, a set block and an item with the four new fields.
    await repo.createSession(session('s4', '2026-12-01T08:00:00.000Z', { kind: 'logic', appVersion: '0.4.0' }));
    const fresh040 = item('i4', 'b4', '2026-12-01T08:02:00.000Z', { family: 'p_fracadd', answer: 0, given: null, answerText: '1 3/4', givenText: '7/4', dEff: 1210.25, reviewStage: 2 });
    await repo.addBlock(block('b4', 's4', '2026-12-01T08:01:00.000Z', { module: 'percent' }), [], [fresh040]);
    expect((await repo.listLogicItems()).at(-1)).toEqual(fresh040);
    // The next start applies nothing again.
    applyMigrations(db);
    expect(await repo.listLogicItems()).toHaveLength(4);
  });

  it('stores the four 0.4.0 item fields in answer_text, given_text, d_eff and review_stage', async () => {
    const { exec, repo } = await fresh();
    await repo.createSession(session('s1', '2026-12-01T08:00:00.000Z', { kind: 'logic' }));
    await repo.addBlock(block('b1', 's1', '2026-12-01T08:01:00.000Z', { module: 'words' }), [], [
      item('i1', 'b1', '2026-12-01T08:01:00.000Z', { family: 'v_pair', answer: 0, given: null, answerText: '#3', givenText: '#1', dEff: 1050.5, reviewStage: 3 }),
      item('i2', 'b1', '2026-12-01T08:02:00.000Z', { family: 'v_pair', answer: 0, given: null }),
    ]);
    expect(await exec.select('SELECT family, answer_text, given_text, d_eff, review_stage FROM logic_items ORDER BY rowid')).toEqual([
      { family: 'v_pair', answer_text: '#3', given_text: '#1', d_eff: 1050.5, review_stage: 3 },
      { family: 'v_pair', answer_text: null, given_text: null, d_eff: null, review_stage: null },
    ]);
  });

  it('stores the exercise states in exercise_state, one row per exercise; a row of no exercise is skipped (spec §10.2)', async () => {
    const { exec, repo } = await fresh();
    const states = await repo.getExerciseStates();
    await repo.saveExerciseStates({
      ...states,
      percent: { exercise: 'percent', rating: 1005.5, n: 1, pace: 2, paceWindow: [true, false], lastTrainedAt: '2026-12-01T08:01:00.000Z', sets: 1 },
    });
    const rows = await exec.select<Record<string, unknown>>(
      'SELECT exercise, rating, n, pace, pace_window_json, last_trained_at, sets, typeof(updated_at) AS updated FROM exercise_state ORDER BY rowid',
    );
    expect(rows.map((r) => r.exercise)).toEqual(['mental', 'written', 'percent', 'problems', 'numseries', 'words', 'proverbs', 'inference', 'details']);
    expect(rows[2]).toEqual({
      exercise: 'percent',
      rating: 1005.5,
      n: 1,
      pace: 2,
      pace_window_json: '[true,false]',
      last_trained_at: '2026-12-01T08:01:00.000Z',
      sets: 1,
      updated: 'text',
    });
    // «Устный счёт» at its start (0.5.1): 700 + TARGET_GAP and pace −4, a negative pace in the INTEGER column as it is.
    expect(rows[0]).toMatchObject({ rating: 700 + TARGET_GAP, n: 0, pace: -4, pace_window_json: '[]', last_trained_at: null, sets: 0 });
    await exec.execute(
      "INSERT INTO exercise_state (exercise, rating, n, pace, pace_window_json, last_trained_at, sets, updated_at) VALUES ('figures', 1, 1, 1, '[]', NULL, 1, 'x')",
    );
    expect((await repo.getExerciseStates()).percent.sets).toBe(1);
    expect(Object.keys(await repo.getExerciseStates())).not.toContain('figures');
  });

  it('enforces foreign keys from the migration', async () => {
    const { exec } = await fresh();
    await expect(
      exec.execute(
        "INSERT INTO diagnostics (id, session_id, number, at, results_json) VALUES ('d', 'ghost', 1, 'x', '{}')",
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('sqlJsExecutor transactions', () => {
  it('commits all statements together', async () => {
    const { exec } = await fresh();
    await exec.transaction(async (tx) => {
      await tx.execute("INSERT INTO settings (key, value) VALUES ('a', '1')");
      await tx.execute('INSERT INTO settings (key, value) VALUES (?, ?)', ['b', '2']);
    });
    expect(await exec.select('SELECT key FROM settings ORDER BY key')).toEqual([{ key: 'a' }, { key: 'b' }]);
  });

  it('rolls back every statement when one fails', async () => {
    const { exec } = await fresh();
    await expect(
      exec.transaction(async (tx) => {
        await tx.execute("INSERT INTO settings (key, value) VALUES ('a', '1')");
        await tx.execute("INSERT INTO settings (key, value) VALUES ('a', '2')");
      }),
    ).rejects.toThrow(/UNIQUE/);
    expect(await exec.select('SELECT key FROM settings')).toEqual([]);
    // The connection is usable afterwards (no transaction left open).
    await exec.execute("INSERT INTO settings (key, value) VALUES ('c', '3')");
    expect(await exec.select('SELECT key FROM settings')).toEqual([{ key: 'c' }]);
  });

  it('rejects a select inside a transaction and runs nothing', async () => {
    const { exec } = await fresh();
    await expect(
      exec.transaction(async (tx) => {
        await tx.execute("INSERT INTO settings (key, value) VALUES ('a', '1')");
        await tx.select('SELECT 1');
      }),
    ).rejects.toThrow(/select/);
    expect(await exec.select('SELECT key FROM settings')).toEqual([]);
  });

  it('rejects a nested transaction', async () => {
    const { exec } = await fresh();
    await expect(exec.transaction((tx) => tx.transaction(() => Promise.resolve()))).rejects.toThrow(/nested/);
  });

  it('rejects a failing statement or query outside a transaction', async () => {
    const { exec } = await fresh();
    await expect(exec.execute('INSERT INTO nope VALUES (1)')).rejects.toThrow();
    await expect(exec.select('SELECT * FROM nope')).rejects.toThrow();
  });
});
