import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { createRng, deriveSeed } from '../../engine/rng';
import { taskSequence, type TableCell } from '../../modules/tables/gorbov';
import { reshuffle, type TableClick, type TableRun } from '../../modules/tables/score';
import type { StepOf } from '../../session/steps';
import { dataScreen } from '../screenIds';

export interface TableViewProps {
  step: StepOf<'table_block'>;
  /** The run is being saved: the cells are locked. */
  busy: boolean;
  /** After each correct click: correct clicks / cells, the share of the block done (F11). */
  onProgress: (p: number) => void;
  onSubmit: (run: TableRun) => void;
}

/** Paper-form colours: the one light area of the app (spec §4, Gorbov tables). */
const INK: Record<TableCell['color'], string> = { red: '#d64545', black: '#111' };
/** A press on the cell just found correctly within this time is the same click bouncing (a double click), not an error. */
const DOUBLE_CLICK_MS = 250;

interface Progress {
  /** Timestamp of the first frame with the grid on screen; clicks before it are ignored. */
  startTs: number | null;
  clicks: TableClick[];
  correct: number;
  reshuffles: number;
  finished: boolean;
  /** The last correct click, for the double-click guard. */
  lastCorrect: { cell: TableCell; ts: number } | null;
}

const same = (a: TableCell, b: TableCell): boolean => a.value === b.value && a.color === b.color;

/**
 * A Schulte or Gorbov table, mouse only. The run starts at the first frame after the grid is drawn; a click
 * on the expected cell advances, any other click is an error, except a repeat press on the cell just found
 * within DOUBLE_CLICK_MS (M3). No timer on screen: the run ends with the
 * last correct click or at the deadline. With `reshuffleEvery` the cells are shuffled after every N
 * correct clicks (seeded by the block seed, so a run can be replayed).
 */
export default function TableView({ step, busy, onProgress, onSubmit }: TableViewProps) {
  const { params, task } = step;
  const sequence = useMemo(() => taskSequence(task, params.size), [task, params.size]);
  const [cells, setCells] = useState(step.cells);
  const progress = useRef<Progress>({ startTs: null, clicks: [], correct: 0, reshuffles: 0, finished: false, lastCorrect: null });
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = (): void => {
    const p = progress.current;
    if (p.finished || p.startTs === null) return;
    p.finished = true;
    if (deadline.current !== null) clearTimeout(deadline.current);
    onSubmit({ task, startTs: p.startTs, timeLimitMs: params.timeLimitMs, total: sequence.length, clicks: [...p.clicks] });
  };
  const onDeadline = useEffectEvent(finish);

  useEffect(() => {
    const frame = requestAnimationFrame((ts) => {
      progress.current.startTs = ts;
      deadline.current = setTimeout(() => {
        onDeadline();
      }, params.timeLimitMs);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (deadline.current !== null) clearTimeout(deadline.current);
    };
  }, [params.timeLimitMs]);

  const onCell = (cell: TableCell, e: MouseEvent): void => {
    e.preventDefault();
    const p = progress.current;
    if (e.button !== 0 || p.startTs === null || p.finished) return;
    const last = p.lastCorrect;
    if (last !== null && same(last.cell, cell) && e.timeStamp - last.ts < DOUBLE_CLICK_MS) return;
    p.clicks.push({ cell, ts: e.timeStamp });
    const want = sequence[p.correct];
    if (want === undefined || !same(want, cell)) return;
    p.correct++;
    p.lastCorrect = { cell, ts: e.timeStamp };
    onProgress(p.correct / sequence.length);
    if (p.correct === sequence.length) {
      finish();
      return;
    }
    const every = params.reshuffleEvery;
    if (every !== null && p.correct % every === 0) {
      p.reshuffles++;
      const seed = deriveSeed(step.seed, 'reshuffle:' + String(p.reshuffles));
      setCells((current) => reshuffle(current, createRng(seed)));
    }
  };

  const style = { '--size': params.size } as CSSProperties;
  return (
    <div className="table-screen" {...dataScreen('table')}>
      <div role="group" aria-label="Таблица" className="table-grid" data-task={task} style={style}>
        {cells.map((cell) => (
          <button
            key={`${cell.color}${String(cell.value)}`}
            type="button"
            tabIndex={-1}
            disabled={busy}
            className="table-cell"
            data-color={cell.color}
            data-value={cell.value}
            style={{ color: INK[cell.color] }}
            onMouseDown={(e) => {
              onCell(cell, e);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
            }}
          >
            {cell.value}
          </button>
        ))}
      </div>
    </div>
  );
}
