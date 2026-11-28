import { NBSP, plural } from '../../engine/text';
import type { DiscardOutcome } from '../steps';

/**
 * The words of the service screens (spec §8.7; common plan, «Новые интерфейсы»). Only these so far (U-R38): the lines
 * of the pause of a set — the other texts of the pause, the notices and the errors keep their 0.3.0 form in this
 * release — and the result of the computer check in «Настройки» (§8.11, §7.13): the screen's rate, whether it runs
 * smoothly, how exact a reaction time is, and the power line of the check before a session (§8.9).
 */

/** Esc in a set of «Счёт и логика» with solved tasks: they are stored, the rest of the set comes with new tasks. */
export const SET_SAVED_LINE = 'Решённые задания сохранены. Дальше — новые.';
/** Esc in a set before any task was solved: the set starts again with new tasks. */
export const SET_RESTARTED_LINE = 'Набор начнётся заново, с новыми заданиями.';
/** Esc after the last task of a set was answered: they are stored and the result comes next — nothing new to promise. */
const SET_SAVED_LAST_LINE = 'Решённые задания сохранены.';

/** The line of the pause after an Esc in a set (§8.7): the line of its row, without «Дальше — новые.» when no task is left. */
export function setPauseLine(o: Extract<DiscardOutcome, { kind: 'set_saved' | 'set_restarted' }>): string {
  if (o.kind === 'set_restarted') return SET_RESTARTED_LINE;
  return o.left > 0 ? SET_SAVED_LINE : SET_SAVED_LAST_LINE;
}

/** What the check measured: frames per second, one frame in ms, the share of dropped frames, the power. */
export interface ComputerCheck {
  hz: number;
  intervalMs: number;
  droppedRatio: number;
  charging: boolean | null;
}

/** A line of the result; `warn`: something to fix before training. */
export interface CheckRow {
  text: string;
  warn: boolean;
}

/** Above this share of dropped frames (in percent, as shown) the screen stutters. */
const DROPPED_LIMIT_PERCENT = 5;
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** The share of dropped frames in percent, one decimal: the number that is shown and judged. */
const droppedPercent = (ratio: number): number => Math.round(ratio * 1000) / 10;

/**
 * «Экран: 60 кадров в секунду» · «Экран работает ровно» or «Экран подтормаживает: пропущено {x} % кадров» · «Точность
 * замера реакции — около {x} мс» (one frame), and on battery «Подключи зарядку: на батарее время реакции измеряется
 * неточно.». A number keeps its unit on its line.
 */
export function computerCheckView(c: ComputerCheck): CheckRow[] {
  const hz = Math.round(c.hz);
  const dropped = droppedPercent(c.droppedRatio);
  const rows: CheckRow[] = [
    { text: `Экран: ${String(hz)}${NBSP}${plural(hz, 'кадр', 'кадра', 'кадров')} в секунду`, warn: false },
    dropped > DROPPED_LIMIT_PERCENT
      ? { text: `Экран подтормаживает: пропущено ${String(dropped).replace('.', ',')}${NBSP}% кадров`, warn: true }
      : { text: 'Экран работает ровно', warn: false },
    { text: `Точность замера реакции — около ${String(Math.round(c.intervalMs))}${NBSP}мс`, warn: false },
  ];
  if (c.charging === false) rows.push({ text: 'Подключи зарядку: на батарее время реакции измеряется неточно.', warn: true });
  return rows;
}

/** «Проверено 10 октября в 09:05», in the local time of `iso`. */
export function checkedAtLine(iso: string): string {
  const d = new Date(iso);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `Проверено ${String(d.getDate())} ${MONTHS[d.getMonth()] ?? ''} в ${two(d.getHours())}:${two(d.getMinutes())}`;
}
