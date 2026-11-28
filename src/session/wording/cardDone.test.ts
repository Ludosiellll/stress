import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import type { CardDoneModel } from '../cardDone';
import { cardDoneView } from './cardDone';
import { findForbidden } from './glossary';

/** Expected strings: «~» stands for the no-break space between a number and its unit. */
const nb = (s: string): string => s.replaceAll('~', NBSP);

/** Local noon of 27 November: the date of the card in any time zone. */
const AT = new Date(2026, 10, 27, 12, 0).toISOString();

function model(over: Partial<CardDoneModel> = {}): CardDoneModel {
  return { part: 'reaction', at: AT, minutes: 15, rows: [], tip: null, otherCard: null, ...over };
}

describe('cardDoneView: the end of the card in words (spec §7.9)', () => {
  it('the line above: «{название карточки} · {дата}»; the heading «Готово · {N} {минут}»', () => {
    expect(cardDoneView(model()).who).toBe('Реакция и внимание · 27 ноября');
    expect(cardDoneView(model({ part: 'logic' })).who).toBe('Счёт и логика · 27 ноября');
    expect(cardDoneView(model({ at: new Date(2026, 0, 3, 9).toISOString() })).who).toBe('Реакция и внимание · 3 января');
    expect(cardDoneView(model()).title).toBe('Готово · 15 минут');
    expect(cardDoneView(model({ minutes: 1 })).title).toBe('Готово · 1 минута');
    expect(cardDoneView(model({ minutes: 21 })).title).toBe('Готово · 21 минута');
    expect(cardDoneView(model({ minutes: 3 })).title).toBe('Готово · 3 минуты');
    expect(cardDoneView(model({ minutes: 12 })).title).toBe('Готово · 12 минут');
  });

  it('the world of the card: «тетрадь» for «Счёт и логика», «прибор» for «Реакция и внимание»', () => {
    expect(cardDoneView(model()).world).toBe('device');
    expect(cardDoneView(model({ part: 'logic' })).world).toBe('paper');
  });

  it('a row per result: the name and the verdict with a capital letter; «Без оценки» without one; «Разминка» first', () => {
    const rows: CardDoneModel['rows'] = [
      { exercise: 'warmup', identity: 'warmup', verdict: 'first' },
      { exercise: 'szmr', identity: 'main', verdict: 'better' },
      { exercise: 'gonogo', identity: 'main', verdict: 'usual' },
      { exercise: 'pzmr', identity: 'long_run', verdict: 'worse' },
      { exercise: 'stroop', identity: 'boosted', verdict: null },
      { exercise: 'memory', identity: 'main', verdict: 'first' },
    ];
    expect(cardDoneView(model({ rows })).rows).toEqual([
      { name: 'Разминка', verdict: 'Первый результат' },
      { name: 'Реакция с выбором', verdict: 'Лучше обычного' },
      { name: 'Нажать или удержаться', verdict: 'Как обычно' },
      { name: 'Длинная серия: простая реакция', verdict: 'Слабее обычного' },
      { name: 'Усиленное: цвет и слово', verdict: 'Без оценки' },
      { name: 'Память', verdict: 'Первый результат' },
    ]);
  });

  it('the tip: «{название}. {совет}» from the exercise, else «Хорошая тренировка.»', () => {
    expect(cardDoneView(model({ tip: { exercise: 'gonogo', ref: { id: 'r_nogo', n: 3 } } })).tip).toBe(
      'Нажать или удержаться. 3 раза нажал, когда было нельзя. Сначала узнай сигнал — потом нажимай.',
    );
    expect(cardDoneView(model({ tip: { exercise: 'schulte', ref: { id: 't_slower' } } })).tip).toBe(
      'Поиск чисел. Сегодня медленнее обычного. Смотри в центр таблицы и ищи боковым зрением.',
    );
    expect(cardDoneView(model({ tip: { exercise: 'stroop', ref: { id: 'r_stroop_cost', ms: 130 } } })).tip).toBe(
      nb('Цвет и слово. Несовпадение цвета и слова замедляет тебя на 130~мс. Смотри на цвет, не читай слово.'),
    );
    expect(cardDoneView(model()).tip).toBe('Хорошая тренировка.');
  });

  it('«Ещё не сделано: „{название карточки}“ — можно в любое время.» only while the other card is not done', () => {
    expect(cardDoneView(model()).otherCardLine).toBeNull();
    expect(cardDoneView(model({ otherCard: 'logic' })).otherCardLine).toBe('Ещё не сделано: „Счёт и логика“ — можно в любое время.');
    expect(cardDoneView(model({ part: 'logic', otherCard: 'reaction' })).otherCardLine).toBe('Ещё не сделано: „Реакция и внимание“ — можно в любое время.');
  });

  it('a session of no card (part null) names only its date', () => {
    expect(cardDoneView(model({ part: null })).who).toBe('27 ноября');
  });

  it('every string passes the glossary lint (§12.4)', () => {
    const view = cardDoneView(
      model({
        rows: [
          { exercise: 'warmup', identity: 'warmup', verdict: 'usual' },
          { exercise: 'rdo', identity: 'long_run', verdict: null },
        ],
        tip: { exercise: 'memory', ref: { id: 'm_hard' } },
        otherCard: 'logic',
      }),
    );
    const texts = [view.who, view.title, view.tip, view.otherCardLine ?? '', ...view.rows.flatMap((r) => [r.name, r.verdict])];
    for (const t of texts) expect(findForbidden(t), t).toEqual([]);
  });
});
