import { keyLabel } from '../../engine/layouts';
import { plural } from '../../engine/text';
import type { InputKey, LayoutId } from '../../engine/types';

/** The lines of the instruction screen (spec §8.4, §6.4): parts, badges, the alias, the replacements when shown. */

/** Module texts as they are (§1.3) → as the screen shows them (§8.4). */
const SHOWN_REPLACEMENTS: ReadonlyArray<readonly [from: string, to: string]> = [
  ['В части блока будут звуковые помехи, надень наушники.', 'Иногда будут звуковые помехи — надень наушники.'],
  ['В блоке будут звуковые помехи, надень наушники.', 'Будут звуковые помехи — надень наушники.'],
];

/** The rule as the screen shows it: the module text with the sound line replaced. */
export function shownRule(text: string): string {
  return SHOWN_REPLACEMENTS.reduce((t, [from, to]) => t.replaceAll(from, to), text);
}

/**
 * «{n} {частей}, около {M} {минут}» with a time budget (M rounded, at least 1); without one «{n} {части}», no line for
 * one part; null: no number of parts (§6.4).
 */
export function partsLine(parts: number | null, minutes: number | null): string | null {
  if (parts === null) return null;
  const count = `${String(parts)} ${plural(parts, 'часть', 'части', 'частей')}`;
  if (minutes === null) return parts > 1 ? count : null;
  const m = Math.max(1, Math.round(minutes));
  return `${count}, около ${String(m)} ${plural(m, 'минуты', 'минут', 'минут')}`;
}

/** The number of tasks of a set (spec §8.4: in partsLine, not in a badge): «12 заданий», «1 задание», «3 задания». */
export function tasksLine(n: number): string {
  return `${String(n)} ${plural(n, 'задание', 'задания', 'заданий')}`;
}

/** The main button of the rule screen: «Начать — Enter» (§8.4). */
export const START_BUTTON = 'Начать';

/** The small line next to it: «Esc — пауза» (§8.4), the key drawn as a key. */
export const PAUSE_HINT = { key: 'Esc', meaning: 'пауза' } as const;

/** «Часть 3 из 5». */
export function partLabel(k: number, n: number): string {
  return `Часть ${String(k)} из ${String(n)}`;
}

/** «На отборе это называют: …» (§8.3; the full stop as in the mockup, frame 11). */
export function aliasLine(alias: string): string {
  return `На отборе это называют: ${alias}.`;
}

/** The mouse buttons in words on a keycap (U-R8); the engine's keyLabel and the module texts keep «ЛКМ», «ПКМ». */
const MOUSE_KEYCAPS: Readonly<Record<string, string>> = { MouseLeft: 'левая кнопка', MouseRight: 'правая кнопка' };

/** A keycap's label: keyLabel, the mouse buttons in words. */
export function keycapLabel(key: InputKey): string {
  return MOUSE_KEYCAPS[key] ?? keyLabel(key);
}

/** Badge 1: a long series of n signals. */
export function longSeriesBadge(n: number): string {
  return `Длинная серия: ${String(n)} ${plural(n, 'сигнал', 'сигнала', 'сигналов')} подряд, как на отборе. Первые 5 — пробные.`;
}

/** Badge 2: a boosted part or exercise. */
export const BOOSTED_BADGE = 'Усиленное';
/** Badge 3: the part plays sound its rule does not mention. */
export const SOUND_BADGE = 'Со звуком — надень наушники';

const DAY_KEYS: Readonly<Record<LayoutId, string>> = { keyboard: 'клавиатура', mouse: 'мышь', pult: 'стрелки и цифры' };

/** Badge 4: the keys of the day differ from the settings. */
export function dayKeysBadge(layout: LayoutId): string {
  return `Сегодня кнопки: ${DAY_KEYS[layout]}`;
}

/** Badge 5. */
export const WARMUP_BADGE = 'Разминка';

/** A key's colours: «красный», «красный и жёлтый»; on circles «красный круг», «красный и жёлтый круги». */
export function colourMeaning(names: readonly string[], circles: boolean): string {
  const list = names.join(' и ');
  if (!circles) return list;
  return `${list} ${names.length > 1 ? 'круги' : 'круг'}`;
}

/** A key's features under several rules: «красная · круг · большая». */
export function featureMeaning(features: readonly string[]): string {
  return features.join(' · ');
}
