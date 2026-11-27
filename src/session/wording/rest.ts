import { plural } from '../../engine/text';
import type { RestPart } from '../resultModel';

/** The line of the rest screen between the parts of an exercise (spec §7.8): about the part just finished, no verdict. */

/** The first row of the table of §7.8 that holds; null — row 7, no line. */
export function restLine(p: RestPart): string | null {
  if (p.penaltyErrors >= 2) return `Ошибок: ${String(p.penaltyErrors)}. Точность важнее скорости.`;
  if (p.missed >= 3) return `Не успел ${String(p.missed)} ${plural(p.missed, 'раз', 'раза', 'раз')}. Смотри в центр экрана.`;
  if (p.tableUnfinished) return 'Время вышло раньше, чем закончилась таблица.';
  if (p.extraClicks !== null && p.extraClicks >= 3) return `Лишних нажатий: ${String(p.extraClicks)}. Сначала найди — потом нажимай.`;
  if (p.memoryPercent !== null && p.memoryPercent < 60) return 'Трудный ряд. Дели его на группы по три.';
  if (p.clean) return 'Без ошибок.';
  return null;
}
