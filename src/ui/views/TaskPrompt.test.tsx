import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import type { Prompt } from '../../modules/tasks/types';
import TaskPrompt from './TaskPrompt';

/** [class, text] of every paragraph the prompt draws. */
function blocks(prompt: Prompt): Array<[string, string]> {
  const { container } = render(<TaskPrompt prompt={prompt} />);
  return [...container.querySelectorAll('p')].map((p) => [p.className || (p.parentElement?.className ?? ''), p.textContent]);
}

describe('TaskPrompt (spec §8.6, §9.4)', () => {
  it('a text task: the text in the main font, one block padded to whole cells; a mixed number kept together', () => {
    expect(blocks({ kind: 'text', text: 'От мотка длиной 10 м отрезают куски по 2 1/2 м. Сколько кусков получится?', lines: [] })).toEqual([
      ['task snap', `От мотка длиной 10${NBSP}м отрезают куски по 2${NBSP}1/2${NBSP}м. Сколько кусков получится?`],
    ]);
  });

  it('a text with lines: the text is the caption, each line an expression in the monospace font', () => {
    expect(blocks({ kind: 'text', text: 'Вычисли на бумаге:', lines: ['17,28 : 0,48'] })).toEqual([
      ['ask', 'Вычисли на бумаге:'],
      ['expr', '17,28 : 0,48'],
    ]);
    expect(blocks({ kind: 'text', text: '', lines: ['475 − 213'] })).toEqual([['expr', '475 − 213']]);
  });

  it('a series: the question and the terms in the monospace font, «?» for the next one', () => {
    expect(blocks({ kind: 'series', terms: ['2', '5', '−11'], mode: 'next' })).toEqual([
      ['ask', 'Какое число следующее?'],
      ['expr', '2, 5, −11, ?'],
    ]);
    expect(blocks({ kind: 'series', terms: ['А', 'В', 'Д'], mode: 'next' })).toEqual([
      ['ask', 'Какая буква следующая?'],
      ['expr', 'А, В, Д, ?'],
    ]);
    expect(blocks({ kind: 'series', terms: ['23', '5', '14', '23', '7', '14'], mode: 'replace' })).toEqual([
      ['ask', 'В ряду одно число записано с ошибкой. Какое число должно стоять на его месте?'],
      ['expr', '23, 5, 14, 23, 7, 14'],
    ]);
  });

  it('options: the lines of context over the question, printed as they are (Р8); the options are not here', () => {
    const prompt: Prompt = {
      kind: 'choice',
      stem: 'Первые два утверждения верны. Верно ли третье?',
      context: ['В одном посёлке есть рыбаки и грибники.', '1. Все рыбаки — грибники.', '2. Некоторые грибники — рыбаки.', '3. Все грибники — рыбаки.'],
      options: ['верно', 'неверно', 'неопределённо'],
      order: [0, 1, 2],
    };
    expect(blocks(prompt)).toEqual([
      ['task context snap', 'В одном посёлке есть рыбаки и грибники.'],
      ['task context snap', '1. Все рыбаки — грибники.'],
      ['task context snap', '2. Некоторые грибники — рыбаки.'],
      ['task context snap', '3. Все грибники — рыбаки.'],
      ['task snap', 'Первые два утверждения верны. Верно ли третье?'],
    ]);
    expect(screen.queryByText('неопределённо')).toBeNull();
  });

  it('a choice without context and two of five: only the question', () => {
    expect(blocks({ kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['а', 'б'], order: [0, 1] })).toEqual([['task snap', 'Какое слово лишнее?']]);
    expect(blocks({ kind: 'pick2', stem: 'Найди две фразы, которые говорят об одном и том же.', options: ['а', 'б', 'в', 'г', 'д'], order: [0, 1, 2, 3, 4] })).toEqual([
      ['task snap', 'Найди две фразы, которые говорят об одном и том же.'],
    ]);
  });

  it('pairs: the question, then the pairs in two columns, a row each', () => {
    const { container } = render(
      <TaskPrompt
        prompt={{
          kind: 'pairs',
          stem: 'В скольких парах числа совпадают полностью?',
          rows: [
            ['9332885', '9532885'],
            ['415595752', '415595752'],
          ],
        }}
      />,
    );
    expect(container.querySelector('.task')?.textContent).toBe('В скольких парах числа совпадают полностью?');
    const rows = [...container.querySelectorAll('.pairs > li')].map((li) => [...li.children].map((c) => c.textContent));
    expect(rows).toEqual([
      ['9332885', '9532885'],
      ['415595752', '415595752'],
    ]);
  });
});
