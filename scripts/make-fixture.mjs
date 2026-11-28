// Writes the pinned export files of an old release (spec §10.5) with that release's own code. Made once, never
// changed: the tests of every later release restore them (tests/fixtures, task I1b).
//
// Run it inside a working copy of the old release, with the release's own dependencies — never in the current tree
// (it refuses any version but 0.2.0 and 0.3.0). The copy lives outside the repository and is removed afterwards:
//
//   0.3.0 — commit 5483880 «chore: version 0.3.0»:
//     git worktree add ../stress-0.3.0 5483880
//     cp scripts/make-fixture.mjs ../stress-0.3.0/scripts/
//     (cd ../stress-0.3.0 && npm ci && node scripts/make-fixture.mjs --out ../stress/tests/fixtures)
//     git worktree remove --force ../stress-0.3.0
//   0.2.0 — commit bd05a4a «chore: version 0.2.0»: the same with bd05a4a and ../stress-0.2.0. A shallow clone does
//     not hold that commit: fetch the full history first, or take the tree with `git archive bd05a4a` of a full clone.
//
// Output: export-<version>.json — exportBundle of the release, as it returns it; for 0.3.0 also caches-0.3.0.json —
// module_state and ratings after the release's rebuildCaches over that history (later releases must rebuild equal
// caches from the file). The caches of 0.2.0 are no reference: 0.3.0 changed how old band levels count.
//
// The history goes through the release's SessionController into its MemoryRepository, the plans come from its own
// Home model (loadHomeModel, as the app plans a day) and planFree, the answers from its synthetic players
// (src/testing/sessionPlayers.ts), varied by fixed rules so the history also holds misses, errors and slow answers;
// e2e scale 0.02. The same user actions in both releases:
//   day 1 (2026-10-01) — a training with a wellbeing entry;
//   day 2 — control diagnostic 1;
//   day 3 — a free exercise of each of the 11 modules; the first part of szmr is stopped with Esc halfway
//           (0.3.0 counts it as discarded, 0.2.0 replays it);
//   day 15 and day 16 — two more trainings (in 0.3.0 the first of them opens with a test-format run).
// Settings: a test date and a stress volume. Everything is fixed, so a second run writes the same bytes:
//   seed 1 — the free exercises' seeds (1 + the module's index) and the stream of record ids (UUID v4 from seed 1 and
//            the version, so the two files never share an id, like real UUIDs);
//   the clock — starts at 2026-10-01T09:00:00Z and moves 2 s per part (so a segment of 5 minutes, 6 s at this scale,
//            plays three parts, as a real one plays several), 1 s before an Esc and 60 s between sessions; Date without
//            arguments reads it (exportedAt); time zone UTC.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

process.env.TZ = 'UTC';

const SEED = 1;
const START_MS = Date.UTC(2026, 9, 1, 9, 0, 0);
const DAY_MS = 86_400_000;
const PART_MS = 2_000;
const ESC_MS = 1_000;
const GAP_MS = 60_000;
const SCALE = 0.02;
const VERSIONS = ['0.2.0', '0.3.0'];

const outArg = process.argv.indexOf('--out');
if (outArg < 0 || process.argv[outArg + 1] === undefined) throw new Error('usage: node scripts/make-fixture.mjs --out <dir>');
const outDir = resolve(process.argv[outArg + 1]);
const root = process.cwd();
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (!VERSIONS.includes(version)) throw new Error(`run this in a working copy of ${VERSIONS.join(' or ')}, not ${version}`);

/** mulberry32 */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** UUID v4 strings from a seeded stream. */
function uuidStream(seed) {
  const next = prng(seed);
  return () => {
    const bytes = [];
    for (let i = 0; i < 4; i++) {
      const x = next();
      bytes.push(x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const h = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
}

const idSeed = createHash('sha256').update(`${String(SEED)}:${version}`).digest().readUInt32BE(0);
globalThis.__fixtureUuid = uuidStream(idSeed);

// The release imports `v4` from 'uuid'; here it comes from the seeded stream.
const ID_MODULE = '\0fixture-uuid';
const fixedIds = {
  name: 'fixture-uuid',
  enforce: 'pre',
  resolveId: (id) => (id === 'uuid' ? ID_MODULE : null),
  load: (id) => (id === ID_MODULE ? 'export const v4 = () => globalThis.__fixtureUuid();' : null),
};

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  ssr: { noExternal: ['uuid'] },
  plugins: [fixedIds],
});

const RealDate = Date;
try {
  const load = (path) => server.ssrLoadModule(path);
  const { MemoryRepository } = await load('/src/data/memoryRepository.ts');
  const { exportBundle, rebuildCaches } = await load('/src/data/export.ts');
  const { planFree } = await load('/src/engine/planner.ts');
  const { MODULE_IDS } = await load('/src/engine/types.ts');
  const { SessionController } = await load('/src/session/controller.ts');
  const { localDate } = await load('/src/session/rowsBuild.ts');
  const { loadHomeModel } = await load('/src/ui/homeModel.ts');
  const players = await load('/src/testing/sessionPlayers.ts');

  // The clock of the history; Date without arguments reads it too.
  let nowMs = START_MS;
  class ClockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() {
      return nowMs;
    }
  }
  globalThis.Date = ClockDate;
  const now = () => new RealDate(nowMs);

  let part = 0;
  /** The perfect player, with every 11th press missed and the reaction times spread over 240–359 ms. */
  const respond = (k) => (spec, idx) => {
    const r = players.perfectPlayer(spec, idx);
    if (r === null || spec.expected.kind === 'timed') return r;
    if ((idx + k) % 11 === 5) return null;
    return { key: r.key, rtMs: Math.min(spec.windowMs - 1, 240 + ((idx * 37 + k * 13) % 120)) };
  };
  /** Right answers, every 4th one wrong, 3–12 s each (some over their limit). */
  const seriesAnswers = (items, k) =>
    players.perfectSeriesAnswers(items).map((a, i) => ({
      ...a,
      given: (i + k) % 4 === 3 ? a.given + 1 : a.given,
      timeMs: 3000 + ((i * 1700 + k * 900) % 9000),
    }));
  /** Exact rows; a fixed block gets every 5th row with its first two positions swapped (the span protocol stays exact). */
  const memoryAnswers = (step, k) =>
    players.perfectMemoryAnswers(step.trials).map((a, i) =>
      step.protocol === 'fixed' && (i + k) % 5 === 4 && a.given.length > 1 ? { ...a, given: [a.given[1], a.given[0], ...a.given.slice(2)] } : a,
    );

  const repo = new MemoryRepository();
  await repo.saveSettings({ testDate: '2026-12-15', stressVolume: 35 });

  /** Plays one session to its end; `escFirstPart`: Esc halfway through its first reaction part. */
  const run = async (plan, o = {}) => {
    const ctl = await SessionController.start({ repo, plan, layout: 'keyboard', now, appVersion: version, scale: SCALE, sleep: () => Promise.resolve() });
    let esc = o.escFirstPart === true;
    for (let guard = 0; guard < 2000; guard++) {
      const step = ctl.step;
      switch (step.kind) {
        case 'instruction':
          ctl.ackInstruction();
          break;
        case 'lesson':
          ctl.ackLesson();
          break;
        case 'notice':
          ctl.ackNotice();
          break;
        case 'reaction_block':
          if (esc) {
            esc = false;
            nowMs += ESC_MS;
            await ctl.discardBlock('user', 0.5);
            break;
          }
          nowMs += PART_MS;
          await ctl.submitReaction(players.playTimeline(step.specs, respond(part++)));
          break;
        case 'table_block':
          nowMs += PART_MS;
          await ctl.submitTable(players.perfectTableRun(step, 260 + (part++ % 5) * 25));
          break;
        case 'numseries_block':
          nowMs += PART_MS;
          await ctl.submitNumSeries(seriesAnswers(step.items, part++));
          break;
        case 'memory_block':
          nowMs += PART_MS;
          await ctl.submitMemory(memoryAnswers(step, part++));
          break;
        case 'summary':
          await ctl.continueAfterSummary();
          break;
        case 'fatigue_prompt':
          await ctl.answerFatigue(true);
          break;
        case 'wellbeing':
          await ctl.submitWellbeing(o.wellbeing ?? null);
          break;
        case 'done':
          nowMs += GAP_MS;
          return;
        default:
          throw new Error(`unexpected step ${step.kind}${step.message === undefined ? '' : `: ${step.message}`}`);
      }
    }
    throw new Error('the session did not finish');
  };
  const home = () => loadHomeModel(repo, localDate(now()));
  const day = (n) => {
    nowMs = START_MS + (n - 1) * DAY_MS;
  };

  day(1);
  await run((await home()).plan, { wellbeing: { sleepH: 7.5, caffeine: true, mood: 4 } });
  day(2);
  await run((await home()).diagnosticPlan);
  day(3);
  for (const [i, module] of MODULE_IDS.entries()) await run(planFree(module, SEED + i), { escFirstPart: module === 'szmr' });
  day(15);
  await run((await home()).plan);
  day(16);
  await run((await home()).plan);

  nowMs += GAP_MS;
  const files = { [`export-${version}.json`]: await exportBundle(repo, version) };
  if (version === '0.3.0') {
    await rebuildCaches(repo);
    const caches = { appVersion: version, moduleStates: await repo.getModuleStates(), ratings: Object.fromEntries(await repo.getRatings()) };
    files['caches-0.3.0.json'] = JSON.stringify(caches, null, 2);
  }

  mkdirSync(outDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(outDir, name), text);
    console.log(`${name}: ${String(Buffer.byteLength(text))} bytes, sha256 ${createHash('sha256').update(text).digest('hex')}`);
  }
  const blocks = await repo.listBlocks();
  const flags = [...new Set(blocks.flatMap((b) => b.flags))].sort();
  const families = [...new Set((await repo.listLogicItems()).map((i) => i.family))].sort();
  console.log(
    `${String((await repo.listSessions()).length)} sessions, ${String(blocks.length)} blocks, ${String((await repo.listAllTrials()).length)} trials, ` +
      `${String((await repo.listLogicItems()).length)} items, ${String((await repo.listDiagnostics()).length)} diagnostics, ` +
      `${String((await repo.listWellbeing()).length)} wellbeing; flags: ${flags.join(', ')}; families: ${families.join(', ')}`,
  );
} finally {
  globalThis.Date = RealDate;
  await server.close();
}
