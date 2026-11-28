import { timeLeftLine } from '../../session/wording/task';

export interface TimeBarProps {
  /** Time left on the task, ms. */
  leftMs: number;
  /** The task's whole time, ms. */
  limitMs: number;
}

/**
 * The time of a task (spec §9.5, mockup `.timebar`): a quiet 6 px bar — the grid colour as the track, the soft text
 * colour as what is left — and «Осталось: N с» next to it. It never flashes and never changes colour; the bar is hidden
 * from reading, the seconds are the text (§9.7 p. 8).
 */
export default function TimeBar({ leftMs, limitMs }: TimeBarProps) {
  const share = limitMs > 0 ? Math.min(1, Math.max(0, leftMs / limitMs)) : 0;
  return (
    <div className="time">
      <div className="time-bar" aria-hidden="true">
        <i style={{ width: `${String(Math.round(share * 1000) / 10)}%` }} />
      </div>
      <p className="time-left">{timeLeftLine(leftMs)}</p>
    </div>
  );
}
