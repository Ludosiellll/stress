import { describe, expect, it } from 'vitest';
import { planMock, type DayPart } from '../../engine/dayPlan';
import { planDiagnostic } from '../../engine/diagnostic';
import { NBSP } from '../../engine/text';
import type { Segment, SessionPlan } from '../../engine/planner';
import type { ExerciseOutcome, Verdict } from '../resultModel';
import { findForbidden } from './glossary';
import {
  ALL_DONE_LINE,
  CARD_NAMES,
  CONTINUE_LABEL,
  POSTPONE_LABEL,
  START_LABEL,
  TAPER_LINE,
  cardRow,
  cardTexts,
  compactLine,
  dateLine,
  doneLine,
  lastDoneText,
  minutesText,
  mockDoneLine,
  streakLine,
  testText,
} from './home';
import { resultCard } from './result';

const NB = ' ';
const seg = (module: Segment['module'], purpose: Segment['purpose'], budgetMs: number, over: Partial<Segment> = {}): Segment => ({ module, budgetMs, purpose, ...over });
/** The card of a first day in «База»: the warm-up, «Реакция с выбором», «Поймай момент», «Память». */
const DAY: Segment[] = [seg('pzmr', 'warmup', 120_000), seg('szmr', 'reaction', 300_000), seg('rdo', 'reaction', 300_000), seg('memory', 'attention', 180_000)];

const outcome = (exercise: ExerciseOutcome['exercise'], verdict: Verdict | null, identity: ExerciseOutcome['identity'] = 'main'): ExerciseOutcome => ({
  exercise,
  identity,
  variant: '',
  world: 'device',
  key: null,
  unfinished: false,
  usual: null,
  verdict,
  tip: null,
  difficulty: null,
  flags: [],
  details: [],
  parts: 1,
  mistakes: [],
});

const plan = (segments: Segment[]): SessionPlan => ({ kind: 'training', seed: 1, segments });
const reaction = (over: Partial<DayPart>): DayPart => ({ part: 'reaction', mode: 'training', plan: plan(DAY), state: 'todo', minutes: 15, exercises: DAY.map((s) => s.module), ...over });

describe('the date and the test (spec §8.2)', () => {
  it('«{день недели}, {число} {месяца}»', () => {
    expect(dateLine('2026-11-27')).toBe('Пятница, 27 ноября');
    expect(dateLine('2026-11-28')).toBe('Суббота, 28 ноября');
    expect(dateLine('2026-11-29')).toBe('Воскресенье, 29 ноября');
    expect(dateLine('2026-01-05')).toBe('Понедельник, 5 января');
    expect(dateLine('2026-03-03')).toBe('Вторник, 3 марта');
    expect(dateLine('2026-05-13')).toBe('Среда, 13 мая');
    expect(dateLine('2026-12-31')).toBe('Четверг, 31 декабря');
  });

  it('a date ahead: «До теста {N} {дней}»; today: «Тест сегодня»; past: ask to update it; none: the link', () => {
    expect(testText('2026-12-20', '2026-11-27')).toEqual({ kind: 'days', text: `До теста 23${NB}дня` });
    expect(testText('2026-11-28', '2026-11-27')).toEqual({ kind: 'days', text: `До теста 1${NB}день` });
    expect(testText('2026-12-02', '2026-11-27')).toEqual({ kind: 'days', text: `До теста 5${NB}дней` });
    expect(testText('2026-12-18', '2026-11-27')).toEqual({ kind: 'days', text: `До теста 21${NB}день` });
    expect(testText('2026-11-27', '2026-11-27')).toEqual({ kind: 'today', text: 'Тест сегодня' });
    expect(testText('2026-11-26', '2026-11-27')).toEqual({ kind: 'past', text: 'Дата теста прошла — обнови её в настройках.' });
    expect(testText(null, '2026-11-27')).toEqual({ kind: 'unset', text: 'Указать дату теста' });
  });
});

describe('the card «Реакция и внимание» (spec §8.2)', () => {
  it('«около {N} {минут}»', () => {
    expect(minutesText(15)).toBe(`около 15${NB}минут`);
    expect(minutesText(21)).toBe(`около 21${NB}минуты`);
    expect(minutesText(2)).toBe(`около 2${NB}минут`);
    expect(minutesText(1)).toBe(`около 1${NB}минуты`);
    expect(minutesText(0)).toBe(`около 1${NB}минуты`);
  });

  it('the rows of an expanded card: «{название} — {cardLine}», the warm-up, the long series, the boosted exercise', () => {
    expect(DAY.map(cardRow)).toEqual([
      { name: 'Разминка', line: `простая реакция, 2${NB}минуты` },
      { name: 'Реакция с выбором', line: 'на каждый сигнал своя клавиша' },
      { name: 'Поймай момент', line: 'нажать точно в срок' },
      { name: 'Память', line: 'запомнить ряд и повторить' },
    ]);
    expect(cardRow(seg('pzmr', 'warmup', 60_000))).toEqual({ name: 'Разминка', line: `простая реакция, 1${NB}минута` });
    expect(cardRow(seg('szmr', 'test_format', 0, { trialCount: 70, practiceTrials: 5 }))).toEqual({ name: 'Длинная серия: реакция с выбором', line: `70${NB}сигналов подряд` });
    expect(cardRow(seg('rdo', 'finisher', 120_000, { overload: 'finisher' }))).toEqual({ name: 'Усиленное: поймай момент', line: 'труднее обычного' });
    // A plateau mix is the exercise itself, the table its three tasks.
    expect(cardRow(seg('gonogo', 'reaction', 300_000, { overload: 'mix' }))).toEqual({ name: 'Нажать или удержаться', line: 'нажимать не на каждый сигнал' });
    expect(cardRow(seg('gorbov', 'attention', 0, { runs: 3 }))).toEqual({ name: 'Красно-чёрная таблица', line: 'числа двух цветов по порядку' });
  });

  it('a set of «Счёт и логика» is its exercise: «{название} — {cardLine}», number series too (§8.3)', () => {
    expect(cardRow({ module: 'percent', purpose: 'logic', budgetMs: 0, items: 10 })).toEqual({ name: 'Проценты и дроби', line: 'скидки, доли, пропорции' });
    expect(cardRow({ module: 'numseries', purpose: 'logic', budgetMs: 0, items: 10 })).toEqual({ name: 'Числовые ряды', line: 'найти правило и продолжить ряд' });
  });

  it('the names of a collapsed card through « · », in the order of the plan', () => {
    expect(compactLine(DAY)).toBe('Разминка · Реакция с выбором · Поймай момент · Память');
    const late = [seg('pzmr', 'test_format', 0, { trialCount: 50 }), seg('stroop', 'reaction', 300_000), seg('schulte', 'attention', 180_000), seg('taskswitch', 'finisher', 120_000, { overload: 'finisher' })];
    expect(compactLine(late)).toBe('Длинная серия: простая реакция · Цвет и слово · Поиск чисел · Усиленное: смена правил');
  });

  it('the names on a long series and a boosted exercise are the titles of their result cards', () => {
    expect(cardRow(seg('szmr', 'test_format', 0, { trialCount: 70 })).name).toBe(resultCard(outcome('szmr', 'usual', 'long_run'), new Date()).title);
    expect(cardRow(seg('rdo', 'finisher', 120_000)).name).toBe(resultCard(outcome('rdo', 'usual', 'boosted'), new Date()).title);
  });

  it('a training card: its title, minutes, rows and names; no notes, no link', () => {
    expect(cardTexts(reaction({}), { firstCheck: false, rehearsal: false, outcomes: [] })).toEqual({
      title: 'Реакция и внимание',
      minutesText: `около 15${NB}минут`,
      rows: DAY.map(cardRow),
      compactLine: 'Разминка · Реакция с выбором · Поймай момент · Память',
      notes: [],
      doneLine: null,
      postponeLabel: null,
    });
  });

  it('«Проверка»: ten exercises, about 30 minutes, the line of every two weeks or of the first one, the link', () => {
    const check = reaction({ mode: 'check', plan: planDiagnostic(2, 2), minutes: 30, exercises: ['check'] });
    const regular = 'Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.';
    expect(cardTexts(check, { firstCheck: false, rehearsal: false, outcomes: [] })).toEqual({
      title: 'Проверка',
      minutesText: `10${NB}упражнений, около 30${NB}минут`,
      rows: [],
      compactLine: regular,
      notes: [regular],
      doneLine: null,
      postponeLabel: 'Не сегодня — обычная тренировка',
    });
    const first = cardTexts({ ...check, plan: planDiagnostic(1, 1) }, { firstCheck: true, rehearsal: false, outcomes: [] });
    expect(first.notes).toEqual(['Первый замер: с ним будем сравнивать следующие.']);
    expect(POSTPONE_LABEL).toBe('Не сегодня — обычная тренировка');
  });

  it('a rehearsal of the taper (the last check less than two weeks old) says why: before the test (ruling U-R40)', () => {
    const check = reaction({ mode: 'check', plan: planDiagnostic(3, 3), minutes: 30, exercises: ['check'] });
    const rehearsal = 'Перед тестом: те же упражнения, чтобы увидеть, что изменилось.';
    expect(cardTexts(check, { firstCheck: false, rehearsal: true, outcomes: [] })).toMatchObject({ notes: [rehearsal], compactLine: rehearsal, postponeLabel: POSTPONE_LABEL });
  });

  it('a done card: the line of §7.9 instead of the rest; a done check has no link', () => {
    const done = cardTexts(reaction({ state: 'done', plan: plan([]), minutes: 0, exercises: [] }), { firstCheck: false, rehearsal: false, outcomes: [outcome('szmr', 'better')] });
    expect(done).toMatchObject({ doneLine: 'Сделано · всё как обычно или лучше', postponeLabel: null, minutesText: '' });
    // Until task U7 a done check says «Сделано» (then: «Сделано · {верхняя строка результата проверки}»).
    const check = cardTexts(reaction({ mode: 'check', state: 'done', plan: { ...planDiagnostic(1, 1), segments: [] }, minutes: 0, exercises: [] }), { firstCheck: true, rehearsal: false, outcomes: [] });
    // A done card has nothing left: no minutes or exercises to name (ruling U-R40).
    expect(check).toMatchObject({ doneLine: 'Сделано', postponeLabel: null, minutesText: '' });
  });

  it('the card names and the button labels', () => {
    expect(CARD_NAMES).toEqual({ logic: 'Счёт и логика', reaction: 'Реакция и внимание' });
    expect([START_LABEL, CONTINUE_LABEL]).toEqual(['Начать', 'Продолжить']);
  });
});

describe('doneLine: the line of a done card (spec §7.9)', () => {
  it('everything usual or better', () => {
    expect(doneLine([outcome('szmr', 'better'), outcome('rdo', 'usual'), outcome('memory', 'usual')])).toBe('Сделано · всё как обычно или лучше');
  });

  it('something weaker: the names, through a comma, each once, as the result cards name them', () => {
    expect(doneLine([outcome('szmr', 'worse'), outcome('rdo', 'first'), outcome('memory', 'worse')])).toBe('Сделано · слабее обычного: Реакция с выбором, Память');
    expect(doneLine([outcome('szmr', 'worse', 'long_run'), outcome('szmr', 'worse'), outcome('szmr', 'worse')])).toBe(
      'Сделано · слабее обычного: Длинная серия: реакция с выбором, Реакция с выбором',
    );
  });

  it('only first results', () => {
    expect(doneLine([outcome('szmr', 'first'), outcome('rdo', 'first')])).toBe('Сделано · первые результаты записаны');
  });

  it('otherwise «Сделано»: first and usual results, results without a verdict, no results', () => {
    expect(doneLine([outcome('szmr', 'first'), outcome('rdo', 'better')])).toBe('Сделано');
    expect(doneLine([outcome('szmr', 'usual'), outcome('rdo', null)])).toBe('Сделано');
    expect(doneLine([])).toBe('Сделано');
  });
});

describe('the line of a done «Как на тесте» (spec §7.9)', () => {
  it('«Сделано · {балл} из 50 · уровень {слово}»: the level of the score, in small letters', () => {
    expect(mockDoneLine(27, 50)).toBe('Сделано · 27 из 50 · уровень выше среднего');
    expect(mockDoneLine(13, 50)).toBe('Сделано · 13 из 50 · уровень низкий');
    expect(mockDoneLine(14, 50)).toBe('Сделано · 14 из 50 · уровень ниже среднего');
    expect(mockDoneLine(19, 50)).toBe('Сделано · 19 из 50 · уровень средний');
    expect(mockDoneLine(30, 50)).toBe('Сделано · 30 из 50 · уровень высокий');
    // The e2e scale: the twelve tasks, the level on the scale of the fifty.
    expect(mockDoneLine(6, 12)).toBe('Сделано · 6 из 12 · уровень выше среднего');
  });

  it('a done card «Как на тесте» says it once its score is given (task I5b gives it from the home), «Сделано» without it', () => {
    const mock = reaction({ part: 'logic', mode: 'mock', state: 'done', plan: { kind: 'mock', seed: 1, segments: [] }, minutes: 0, exercises: [] });
    expect(cardTexts(mock, { firstCheck: false, rehearsal: false, outcomes: [], mock: { score: 27, total: 50 } })).toMatchObject({
      title: 'Как на тесте',
      doneLine: 'Сделано · 27 из 50 · уровень выше среднего',
      minutesText: '',
    });
    expect(cardTexts(mock, { firstCheck: false, rehearsal: false, outcomes: [] }).doneLine).toBe('Сделано');
    expect(cardTexts(mock, { firstCheck: false, rehearsal: false, outcomes: [], mock: null }).doneLine).toBe('Сделано');
  });

  it('a card «Как на тесте» to do (§8.2): «около 20 минут», its two lines, no rows, the link to put it off; done — no link', () => {
    const todo = reaction({ part: 'logic', mode: 'mock', state: 'todo', plan: planMock(0), minutes: 20, exercises: ['mock'] });
    expect(cardTexts(todo, { firstCheck: false, rehearsal: false, outcomes: [] })).toEqual({
      title: 'Как на тесте',
      minutesText: `около 20${NBSP}минут`,
      rows: [],
      compactLine: '50 заданий за 15 минут, как на настоящем тесте.',
      notes: ['50 заданий за 15 минут, как на настоящем тесте.', 'Потом — разбор ошибок.'],
      doneLine: null,
      postponeLabel: 'Не сегодня — обычная тренировка',
    });
    const done = reaction({ part: 'logic', mode: 'mock', state: 'done', plan: { kind: 'mock', seed: 1, segments: [] }, minutes: 0, exercises: [] });
    expect(cardTexts(done, { firstCheck: false, rehearsal: false, outcomes: [] }).postponeLabel).toBeNull();
  });

  it('passes the word lint of «Как на тесте»', () => {
    for (let score = 0; score <= 50; score += 7) expect(findForbidden(mockDoneLine(score, 50), { mock: true })).toEqual([]);
  });
});

describe('the lines under the cards (spec §8.2)', () => {
  it('the series of days from two on', () => {
    expect(streakLine(5)).toBe(`Тренируешься 5${NB}дней подряд`);
    expect(streakLine(2)).toBe(`Тренируешься 2${NB}дня подряд`);
    expect(streakLine(21)).toBe(`Тренируешься 21${NB}день подряд`);
    expect(streakLine(1)).toBeNull();
    expect(streakLine(0)).toBeNull();
  });

  it('the taper and both cards done', () => {
    expect(TAPER_LINE).toBe('Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.');
    expect(ALL_DONE_LINE).toBe('На сегодня всё. До завтра.');
  });

  it('when an exercise was done last (spec §8.10)', () => {
    expect(lastDoneText(null, '2026-11-27')).toBe('ещё не делал');
    expect(lastDoneText('2026-11-27T08:00:00', '2026-11-27')).toBe('сегодня');
    expect(lastDoneText('2026-11-26T23:00:00', '2026-11-27')).toBe('вчера');
    expect(lastDoneText('2026-11-24T12:00:00', '2026-11-27')).toBe(`3${NB}дня назад`);
    expect(lastDoneText('2026-11-22T12:00:00', '2026-11-27')).toBe(`5${NB}дней назад`);
    expect(lastDoneText('2026-10-27T12:00:00', '2026-11-27')).toBe(`31${NB}день назад`);
  });
});

describe('the glossary lint on the strings of Home (spec §12.4)', () => {
  it('every string is clean', () => {
    const check = reaction({ mode: 'check', plan: planDiagnostic(1, 1), minutes: 30, exercises: ['check'] });
    const late = [seg('pzmr', 'test_format', 0, { trialCount: 50 }), ...DAY.slice(1), seg('rdo', 'finisher', 120_000)];
    const texts = [
      dateLine('2026-11-27'),
      ...[null, '2026-11-20', '2026-11-27', '2026-12-20'].map((d) => testText(d, '2026-11-27').text),
      ...Object.values(CARD_NAMES),
      ...[cardTexts(reaction({ plan: plan(late) }), { firstCheck: false, rehearsal: false, outcomes: [] }), cardTexts(check, { firstCheck: true, rehearsal: false, outcomes: [] }), cardTexts(check, { firstCheck: false, rehearsal: false, outcomes: [] }), cardTexts(check, { firstCheck: false, rehearsal: true, outcomes: [] })].flatMap((c) => [
        c.title,
        c.minutesText,
        c.compactLine,
        ...c.notes,
        ...c.rows.flatMap((r) => [r.name, r.line]),
        c.postponeLabel ?? '',
      ]),
      doneLine([outcome('szmr', 'worse')]),
      doneLine([outcome('szmr', 'better')]),
      doneLine([outcome('szmr', 'first')]),
      streakLine(5) ?? '',
      TAPER_LINE,
      ALL_DONE_LINE,
      START_LABEL,
      CONTINUE_LABEL,
      lastDoneText(null, '2026-11-27'),
      lastDoneText('2026-11-20T12:00:00', '2026-11-27'),
    ];
    for (const t of texts) expect(findForbidden(t), t).toEqual([]);
  });
});
