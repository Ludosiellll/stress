/**
 * The nine bank patterns (spec §3.1): names from §2.13, D from the first to the third value of §3.1 (labels 1 and 3 of a
 * record). They have no build: bankTask makes their tasks from the records (§3.3).
 */
import { patternOwner } from '../../engine/types';
import type { PatternDef } from '../tasks/types';
import type { BankPatternId } from './source';

function bankPattern(id: BankPatternId, title: string, tipName: string, advice: string, dMin: number): PatternDef {
  return { id, exercise: patternOwner(id), title, tipName, advice, lesson: null, dMin, dMax: dMin + 300, source: 'bank', build: null };
}

export const DEFS = {
  v_antonym: bankPattern(
    'v_antonym',
    'противоположные слова',
    'на противоположные слова',
    'Сначала сам подбери противоположное слово, потом ищи его среди вариантов.',
    900,
  ),
  v_pair: bankPattern('v_pair', 'пары слов', 'на пары слов', 'Спроси себя, можно ли одно слово заменить другим; если нет — не наоборот ли они.', 900),
  v_odd: bankPattern('v_odd', 'лишнее слово', 'на лишнее слово', 'Найди, что общего у четырёх слов, — пятое под это не подходит.', 950),
  v_analogy: bankPattern('v_analogy', 'аналогии', 'на аналогии', 'Назови связь первой пары одной фразой и примени её ко второй.', 1000),
  pr_pair: bankPattern('pr_pair', 'пары пословиц', 'на пары пословиц', 'Перескажи каждую пословицу своими словами и сравни пересказы.', 1000),
  pr_two: bankPattern(
    'pr_two',
    'две фразы с одним смыслом',
    'на поиск двух пословиц с одним смыслом',
    'Сравнивай смысл, а не слова: одинаковые предметы ещё не значат одно и то же.',
    1100,
  ),
  l_curated: bankPattern('l_curated', 'выводы из утверждений', 'с выводом из утверждений', 'Опирайся только на сказанное, даже если в жизни бывает иначе.', 1000),
  l_wordorder: bankPattern(
    'l_wordorder',
    'слова вразброс',
    'на слова вразброс',
    'Найди глагол и того, кто действует, остальные слова пристраивай к ним.',
    950,
  ),
  /** Only in «Как на тесте»: no tip (§2.13). */
  k_fact: bankPattern('k_fact', 'общие вопросы', '', '', 850),
} satisfies Record<BankPatternId, PatternDef>;
