import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { findForbidden } from '../session/wording/glossary';
import ScreenGallery, { GALLERY, TaskProbe, probeTask } from './ScreenGallery';

afterEach(() => {
  cleanup();
});

/** The text of the screen a lint reads: everything but the module's own rule and the alias (`data-lint="off"`). */
function linted(): string {
  const root = document.querySelector('.session');
  if (root === null) return '';
  const copy = root.cloneNode(true) as Element;
  for (const off of copy.querySelectorAll('[data-lint="off"]')) off.remove();
  return copy.textContent;
}

describe('ScreenGallery (`?e2e=1&probe=gallery:{name}`)', () => {
  it.each(Object.keys(GALLERY))('%s: one session screen, in the world of its entry, in plain words', (name) => {
    render(<ScreenGallery name={name} />);
    const roots = document.querySelectorAll('.session.app-chrome > [data-screen]');
    expect(roots).toHaveLength(1);
    expect(document.documentElement.dataset.world).toBe(GALLERY[name]?.world);
    // The texts of «Как на тесте» may count points and name a level (§12.4, ruling U-R22).
    expect(findForbidden(linted(), { mock: name.startsWith('mock-') })).toEqual([]);
  });

  it('the entries the screenshots of task U5a need', () => {
    expect(Object.keys(GALLERY)).toEqual(
      expect.arrayContaining([
        'result-device-better',
        'result-device-worse-flag',
        'result-device-details',
        'result-long-run',
        'instruction-device-badges',
        'instruction-part-label',
        'card-done-device',
      ]),
    );
  });

  it('their states: the verdicts, two badges, the part label, a long rule with six keys, every verdict at the end of the card', () => {
    const verdictOf = (name: string): string | null | undefined => {
      render(<ScreenGallery name={name} />);
      const v = document.querySelector('[data-screen="result"]')?.getAttribute('data-verdict');
      cleanup();
      return v;
    };
    expect(['result-device-better', 'result-device-worse-flag', 'result-device-details', 'result-long-run'].map(verdictOf)).toEqual(['better', 'worse', 'usual', 'usual']);

    // The tips, difficulties and flags are those the real rules give for the stored parts (§7.4, §7.5, §7.7).
    const card = (name: string): { tip: string; next: string | null; flag: string | null; rows: string[] } => {
      render(<ScreenGallery name={name} />);
      const text = (sel: string): string | null => document.querySelector(sel)?.textContent ?? null;
      const out = { tip: text('.panel .tip') ?? '', next: text('.panel .next'), flag: text('.panel .flag'), rows: [...document.querySelectorAll('.kv')].map((r) => r.textContent) };
      cleanup();
      return out;
    };
    const better = card('result-device-better');
    expect(better.tip).toBe('2 раза нажал не ту клавишу. Лучше чуть медленнее, но точно.');
    expect(better.rows).toContain('Не та клавиша: 2');
    expect(better.next).toBe('Дальше будет чуть сложнее.');
    const details = card('result-device-details');
    expect(details.tip).toMatch(/^Несовпадение цвета и слова замедляет тебя на 130\sмс\./);
    expect(details.rows).toContain('Не та клавиша: 1');
    expect(details.rows).toContain('Несовпадение замедляет: на 130\u00a0мс');
    expect(details.next).toBe('Сложность останется такой же.');
    expect(details.flag).toBe('Одна часть была прервана и считается неудачной.');
    // No card shows «Первые тренировки» (calibration) together with an «обычно».
    for (const name of ['result-device-better', 'result-device-worse-flag', 'result-device-details', 'result-long-run']) {
      const c = card(name);
      expect([c.flag, ...c.rows].some((t) => t?.startsWith('Первые тренировки') === true), name).toBe(false);
    }

    render(<ScreenGallery name="result-device-worse-flag" />);
    expect(document.querySelector('.panel .flag')?.textContent).toBe('В одной из частей компьютер притормозил — она в результат не вошла.');
    cleanup();

    render(<ScreenGallery name="instruction-device-badges" />);
    expect(within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Усиленное', 'Со звуком — надень наушники']);
    cleanup();

    render(<ScreenGallery name="instruction-part-label" />);
    expect(document.querySelector('.instruction-part')?.textContent).toBe('Часть 3 из 7');
    cleanup();

    // The longest real rule: the mouse plan of «Реакция с выбором» with six colours, with the mouse badge.
    render(<ScreenGallery name="instruction-long-rule" />);
    expect(document.querySelector('.dev-rule')?.classList.contains('is-long')).toBe(true);
    expect(document.querySelector('.dev-rule')?.textContent.length).toBeGreaterThanOrEqual(362);
    expect(within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem')).toHaveLength(6);
    expect(within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Сегодня кнопки: мышь']);
    cleanup();

    // Between parts: «Часть 3 из 7», two badges, six or three keys.
    for (const [name, keys] of [['instruction-long-rule-part', 6], ['instruction-three-keys-part', 3]] as const) {
      render(<ScreenGallery name={name} />);
      expect(document.querySelector('.instruction-part')?.textContent).toBe('Часть 3 из 7');
      expect(within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem')).toHaveLength(2);
      expect(within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem')).toHaveLength(keys);
      cleanup();
    }

    render(<ScreenGallery name="card-done-device" />);
    expect([...document.querySelectorAll('.day-verdict')].map((v) => v.textContent)).toEqual(['Как обычно', 'Лучше обычного', 'Слабее обычного', 'Первый результат']);
  });

  it('the paper screens of task I2b2: the results of sets by the real rules, their rule screens, the end of the card', () => {
    const page = (name: string): { verdict: string | null; text: (sel: string) => string | null; rows: string[]; mistakes: boolean } => {
      render(<ScreenGallery name={name} />);
      const root = document.querySelector('.page[data-screen="result"]');
      const text = (sel: string): string | null => root?.querySelector(sel)?.textContent ?? null;
      const out = {
        verdict: root?.getAttribute('data-verdict') ?? null,
        rows: [...(root?.querySelectorAll('.kv') ?? [])].map((r) => r.textContent),
        mistakes: screen.queryByRole('button', { name: 'Ошибки (2)' }) !== null,
        text,
      };
      return out;
    };
    const better = page('result-paper-better');
    expect(better.verdict).toBe('better');
    expect([better.text('.verdict'), better.text('.keyline'), better.text('.next')]).toEqual(['Лучше обычного', 'Верно 8 из 10 · обычно 6', 'Дальше будет чуть сложнее.']);
    expect(better.text('.tip')).toMatch(/^Чаще всего ошибался в заданиях /);
    expect(better.mistakes).toBe(true);
    cleanup();
    const first = page('result-paper-first');
    expect([first.verdict, first.text('.verdict'), first.text('.keyline')]).toEqual(['first', 'Первый результат', 'Верно 18 из 20']);
    expect(first.mistakes).toBe(false);
    cleanup();
    const details = page('result-paper-details');
    expect(details.verdict).toBe('usual');
    expect(details.rows).toEqual(expect.arrayContaining(['Верно: 6 из 8', 'Не успел: 1', 'Пропустил: 1']));
    cleanup();

    for (const [name, keys] of [['instruction-paper', 5], ['instruction-paper-longest', 3], ['instruction-paper-written', 4]] as const) {
      render(<ScreenGallery name={name} />);
      expect(document.querySelector('[data-screen="instruction"]')?.classList.contains('is-paper')).toBe(true);
      expect(document.querySelector('.dev-rule')?.textContent.split('\n').length).toBe(3);
      expect(within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem')).toHaveLength(keys);
      cleanup();
    }

    render(<ScreenGallery name="card-done-paper" />);
    expect(document.querySelector('.page[data-screen="done"]')).not.toBeNull();
    expect([...document.querySelectorAll('.day-verdict')].map((v) => v.textContent)).toEqual(['Первый результат', 'Лучше обычного', 'Слабее обычного', 'Как обычно']);
  });

  it('the longest tasks of task I2b1: the last task of a set, in the notebook', () => {
    render(<ScreenGallery name="taskset-longest-syllogism" />);
    expect(document.querySelector('[data-screen="taskset"] h2')?.textContent).toBe('Логические выводы · задание 12 из 12');
    expect(document.querySelectorAll('.sheet .context p')).toHaveLength(4);
    cleanup();
    render(<ScreenGallery name="taskset-longest-pairs" />);
    expect(document.querySelector('[data-screen="taskset"] h2')?.textContent).toBe('Внимание к деталям · задание 8 из 8');
    expect(document.querySelectorAll('.pairs li')).toHaveLength(8);
  });

  it('the mistakes of task I4a: two of «Проценты и дроби» light and dark, the bank tasks with the first flagged, the written work', () => {
    render(<ScreenGallery name="mistakes" />);
    expect(document.querySelector('[data-screen="mistakes"] h1')?.textContent).toBe('Ошибки (2)');
    expect([...document.querySelectorAll('.err-n')].map((h) => h.textContent)).toEqual(['Задание 4', 'Задание 9']);
    expect(document.documentElement.dataset.theme).toBe('light');
    cleanup();
    render(<ScreenGallery name="mistakes-dark" />);
    expect(document.documentElement.dataset.theme).toBe('dark');
    cleanup();
    render(<ScreenGallery name="mistakes-flagged" />);
    const [flagged, ...rest] = document.querySelectorAll('.err');
    expect(flagged?.querySelector('.flag')?.textContent).toBe('Отмечено. Это задание больше не появится.');
    expect(rest.map((e) => e.querySelector('button.flag')?.textContent)).toEqual(['Задание с ошибкой?', 'Задание с ошибкой?']);
    expect(rest[1]?.querySelector('.given')?.textContent).toBe('—');
    cleanup();
    render(<ScreenGallery name="mistakes-column" />);
    expect(screen.getAllByRole('img', { name: /^Запись в столбик/ })).toHaveLength(2);
  });

  it('«Как на тесте» of task I5b: the result after an earlier test and the first one by the real rules, the test of fifty tasks', () => {
    render(<ScreenGallery name="mock-result" />);
    const page = document.querySelector('[data-screen="mock-result"]') as HTMLElement;
    expect(page.querySelector('.keyline')?.textContent).toBe('27 из 50 · в прошлый раз 24');
    expect(page.querySelector('.verdict')?.textContent).toBe('Выше среднего');
    expect([...page.querySelectorAll('.pair dt')].map((d) => [d.textContent, d.nextElementSibling?.textContent])).toEqual([
      ['Получается', 'слова и числовые ряды'],
      ['Стоит подтянуть', 'задачи на счёт и логические выводы'],
      ['Без ответа', 'в основном задачи на счёт'],
    ]);
    expect(page.querySelectorAll('.dash li')).toHaveLength(2);
    expect(page.querySelector('.btn-row .dim')?.textContent).toBe('13 неверных, 10 без ответа');
    expect(screen.getByRole('button', { name: 'Разобрать ошибки (Enter)' })).toBeTruthy();
    cleanup();
    render(<ScreenGallery name="mock-result-first" />);
    expect(document.querySelector('.keyline')?.textContent).toBe('19 из 50');
    expect(document.querySelector('.goal-short')?.textContent).toBe('До цели не хватает 6.');
    cleanup();
    render(<ScreenGallery name="mock-test" />);
    expect(document.querySelectorAll('.strip-cell')).toHaveLength(50);
    expect(document.querySelector('.mock-time')?.textContent).toBe('Осталось 15:00');
  });

  it('an unknown name says so', () => {
    render(<ScreenGallery name="nothing-like-it" />);
    expect(screen.getByRole('alert').textContent).toBe('Нет такого экрана в галерее: nothing-like-it');
  });
});

describe('TaskProbe (`?e2e=1&probe=task:{pattern}:{seed}:{targetD}`)', () => {
  it('a generator, a series family and a bank: one task on the set screen, its answer exposed, in the notebook', () => {
    for (const [id, kind] of [
      [{ pattern: 't_towards', seed: 12, targetD: 1200 }, 'number'],
      [{ pattern: 'letters', seed: 3, targetD: 1000 }, 'letter'],
      [{ pattern: 'v_odd', seed: 65, targetD: 0 }, 'choice'],
      [{ pattern: 'pr_two', seed: 69, targetD: 0 }, 'pick2'],
    ] as const) {
      render(<TaskProbe id={id} />);
      const root = document.querySelector('.session.app-chrome > [data-screen="taskset"]');
      expect(root?.getAttribute('data-answer-kind'), id.pattern).toBe(kind);
      expect(root?.getAttribute('data-e2e-answer'), id.pattern).not.toBe('');
      expect(document.documentElement.dataset.world).toBe('paper');
      expect(findForbidden(linted())).toEqual([]);
      cleanup();
    }
    expect(probeTask({ pattern: 't_towards', seed: 12, targetD: 1200 })).toEqual(probeTask({ pattern: 't_towards', seed: 12, targetD: 1200 }));
  });

  it('a task the sets do not have («Как на тесте» only, a missing record) says so', () => {
    render(<TaskProbe id={{ pattern: 'k_fact', seed: 34, targetD: 0 }} />);
    expect(screen.getByRole('alert').textContent).toBe('В наборах нет такого задания.');
    cleanup();
    render(<TaskProbe id={{ pattern: 'v_analogy', seed: 1, targetD: 0 }} />);
    expect(screen.getByRole('alert').textContent).toBe('В наборах нет такого задания.');
  });
});
