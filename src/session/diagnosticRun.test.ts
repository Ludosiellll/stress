import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { planDiagnostic } from '../engine/diagnostic';
import {
  perfectMemoryAnswers,
  perfectPlayer,
  perfectSeriesAnswers,
  perfectTableRun,
  playTimeline,
} from '../testing/sessionPlayers';
import { isBlockStep, SessionController } from './controller';
import type { Step } from './steps';

/**
 * The control diagnostic as 0.3.0 plays it, pinned (Review Focus 3): the composition, parameters, seeds, order and
 * trials of every block and the stored results. Taken on the 0.3.0 code; the snapshot never changes after.
 */

const T0 = Date.parse('2026-10-14T09:00:00.000Z');

/** A clock that moves one second on every reading: every timestamp of the run is the same on every run. */
function steppingClock(): () => Date {
  let k = 0;
  return () => new Date(T0 + 1000 * k++);
}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

describe('the control diagnostic', () => {
  it('a diagnostic run is the one of 0.3.0', async () => {
    const repo = new MemoryRepository();
    const c = await SessionController.start({
      repo,
      plan: planDiagnostic(1, 1),
      layout: 'keyboard',
      scale: 1,
      now: steppingClock(),
      appVersion: '0.3.0',
      sleep: () => Promise.resolve(),
    });
    const blocks: Step[] = [];
    for (let i = 0; i < 1000 && c.step.kind !== 'done'; i++) {
      const s = c.step;
      if (isBlockStep(s)) blocks.push(s);
      switch (s.kind) {
        case 'instruction':
          c.ackInstruction();
          break;
        case 'lesson':
          c.ackLesson();
          break;
        case 'reaction_block':
          await c.submitReaction(playTimeline(s.specs, perfectPlayer));
          break;
        case 'table_block':
          await c.submitTable(perfectTableRun(s));
          break;
        case 'numseries_block':
          await c.submitNumSeries(perfectSeriesAnswers(s.items, 20_000));
          break;
        case 'memory_block':
          await c.submitMemory(perfectMemoryAnswers(s.trials));
          break;
        case 'summary':
          await c.continueAfterSummary();
          break;
        default:
          throw new Error(`unexpected step ${s.kind}`);
      }
    }
    expect(c.step.kind).toBe('done');

    const rows = await repo.listBlocks();
    expect(rows).toHaveLength(blocks.length);
    const run = blocks.map((step, i) => ({
      kind: step.kind,
      module: rows[i]?.module,
      paramsJson: rows[i]?.paramsJson,
      sha256: sha256(JSON.stringify(step)),
    }));
    const diagnostics = await repo.listDiagnostics();
    expect(diagnostics).toHaveLength(1);
    expect({ blocks: run, resultsJson: diagnostics[0]?.resultsJson }).toMatchSnapshot();
  });
});
