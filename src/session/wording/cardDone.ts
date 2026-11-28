import type { PartId } from '../../engine/dayPlan';
import { plural } from '../../engine/text';
import { EXERCISES } from '../../modules/registry';
import type { CardDoneModel } from '../cardDone';
import { cardTipText, dayMonth, resultTitle, verdictWord } from './result';

/** The end of a card of the day in words (spec §7.9): the strings of a CardDoneModel. */

/** who — «Счёт и логика · 27 ноября»; rows — название и оценка словами с заглавной буквы (§7.9). */
export interface CardDoneView {
  who: string;
  title: string;
  world: 'paper' | 'device';
  rows: ReadonlyArray<{ name: string; verdict: string }>;
  tip: string;
  otherCardLine: string | null;
}

/** The names of the two cards of the day (§6.1). */
export const CARD_TITLES: Readonly<Record<PartId, string>> = {
  logic: 'Счёт и логика',
  reaction: 'Реакция и внимание',
};

/** The tip of a card without a result «Слабее обычного» and without a tip about errors (§7.9). */
export const GOOD_TRAINING = 'Хорошая тренировка.';

const WARMUP_NAME = 'Разминка';

/** The main button of the end of the card: «На главную — Enter» (§7.9). */
export const HOME_BUTTON = 'На главную';

export function cardDoneView(m: CardDoneModel): CardDoneView {
  const date = dayMonth(new Date(m.at));
  return {
    who: m.part === null ? date : `${CARD_TITLES[m.part]} · ${date}`,
    title: `Готово · ${String(m.minutes)} ${plural(m.minutes, 'минута', 'минуты', 'минут')}`,
    world: m.part === 'logic' ? 'paper' : 'device',
    rows: m.rows.map((r) => ({ name: r.exercise === 'warmup' ? WARMUP_NAME : resultTitle({ exercise: r.exercise, identity: r.identity }), verdict: verdictWord(r.verdict) })),
    tip: m.tip === null ? GOOD_TRAINING : `${EXERCISES[m.tip.exercise].title}. ${cardTipText(m.tip.ref)}`,
    otherCardLine: m.otherCard === null ? null : `Ещё не сделано: „${CARD_TITLES[m.otherCard]}“ — можно в любое время.`,
  };
}
