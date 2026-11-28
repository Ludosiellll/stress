import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import type { PatternId } from '../../engine/types';
import { patternNames } from '../../modules/tasks/names';
import type { DetailId, DetailRef, ExerciseOutcome, FlagId, Mistake, ResultFlag, TipId, TipRef } from '../resultModel';
import { resultCard, shownBandLabel, timeText, verdictWord, warmupLine } from './result';

/** Expected strings: «~» stands for the no-break space between a number and its unit. */
const nb = (s: string): string => s.replaceAll('~', NBSP);

function outcome(over: Partial<ExerciseOutcome> = {}): ExerciseOutcome {
  return {
    exercise: 'szmr',
    identity: 'main',
    variant: 'band1',
    world: 'device',
    key: { value: 286, unit: 'ms', of: null },
    unfinished: false,
    usual: 301,
    verdict: 'better',
    tip: null,
    difficulty: null,
    flags: [],
    details: [],
    mistakes: [],
    parts: 5,
    ...over,
  };
}

const d = (id: DetailId, nums: readonly number[], text: string | null = null, at: string | null = null): DetailRef => ({ id, nums, text, at });
/** The day the cards are shown: «Лучший результат» is dated against it. */
const TODAY = new Date('2026-11-20T12:00:00.000Z');
const view = (o: ExerciseOutcome): ReturnType<typeof resultCard> => resultCard(o, TODAY);
const pair = (label: string, value: string): { label: string; value: string } => ({ label, value: nb(value) });

describe('timeText (spec §7.2, «Запись времени»)', () => {
  it('below a minute with a tenth, from a minute «{м} мин {сс} с» in whole seconds', () => {
    expect(timeText(38.4)).toBe(nb('38,4~с'));
    expect(timeText(92)).toBe(nb('1~мин 32~с'));
    expect(timeText(41)).toBe(nb('41,0~с'));
    expect(timeText(59.9)).toBe(nb('59,9~с'));
    expect(timeText(60)).toBe(nb('1~мин 00~с'));
    expect(timeText(125)).toBe(nb('2~мин 05~с'));
  });

  it('rounds as the verdict compares (shownValue): a tenth below a minute, whole seconds from it', () => {
    expect(timeText(38.44)).toBe(nb('38,4~с'));
    expect(timeText(59.96)).toBe(nb('1~мин 00~с'));
    expect(timeText(92.6)).toBe(nb('1~мин 33~с'));
    expect(timeText(119.6)).toBe(nb('2~мин 00~с'));
  });
});

describe('verdictWord (spec §7.2)', () => {
  it('the four verdicts and no verdict', () => {
    expect(verdictWord('better')).toBe('Лучше обычного');
    expect(verdictWord('usual')).toBe('Как обычно');
    expect(verdictWord('worse')).toBe('Слабее обычного');
    expect(verdictWord('first')).toBe('Первый результат');
    expect(verdictWord(null)).toBe('Без оценки');
  });
});

describe('the title (spec §7.2, the table of identities)', () => {
  it('the plain name; a long run and a boosted exercise name it in lower case', () => {
    expect(view(outcome()).title).toBe('Реакция с выбором');
    expect(view(outcome({ exercise: 'pzmr', identity: 'long_run' })).title).toBe('Длинная серия: простая реакция');
    expect(view(outcome({ exercise: 'gonogo', identity: 'boosted' })).title).toBe('Усиленное: нажать или удержаться');
    expect(view(outcome({ exercise: 'gorbov', identity: 'boosted' })).title).toBe('Усиленное: красно-чёрная таблица');
    expect(view(outcome({ exercise: 'numseries', identity: 'set', world: 'paper' })).title).toBe('Числовые ряды');
    expect(view(outcome({ exercise: 'pzmr', identity: 'warmup' })).title).toBe('Разминка');
  });

  it('the world comes from the outcome; a result without mistakes has none', () => {
    expect(view(outcome()).world).toBe('device');
    expect(view(outcome({ exercise: 'numseries', identity: 'set', world: 'paper' })).world).toBe('paper');
    expect(view(outcome({ exercise: 'mental', identity: 'set', world: 'paper' })).title).toBe('Устный счёт');
    expect(view(outcome()).mistakes).toEqual([]);
  });
});

describe('the key line (spec §7.2, column «Строка на карточке»)', () => {
  const line = (over: Partial<ExerciseOutcome>): string | null => view(outcome(over)).keyLine;

  it('the six reaction exercises, a long run, a boosted one: «286 мс · обычно 301 мс»', () => {
    expect(line({})).toBe(nb('286~мс · обычно 301~мс'));
    expect(line({ exercise: 'pzmr', identity: 'long_run', key: { value: 352, unit: 'ms', of: null }, usual: 361, verdict: 'usual' })).toBe(nb('352~мс · обычно 361~мс'));
    expect(line({ exercise: 'stroop', identity: 'boosted', key: { value: 612, unit: 'ms', of: null }, usual: 640, verdict: 'better' })).toBe(nb('612~мс · обычно 640~мс'));
  });

  it('«Поймай момент»: «В среднем мимо на 34 мс · обычно 38 мс»', () => {
    expect(line({ exercise: 'rdo', key: { value: 34, unit: 'miss_ms', of: null }, usual: 38, verdict: 'usual' })).toBe(nb('В среднем мимо на 34~мс · обычно 38~мс'));
  });

  it('«Красно-чёрная таблица»: «Чередование цветов: 1 мин 32 с · обычно 1 мин 38 с»', () => {
    expect(line({ exercise: 'gorbov', key: { value: 92, unit: 's', of: null }, usual: 98, verdict: 'better' })).toBe(nb('Чередование цветов: 1~мин 32~с · обычно 1~мин 38~с'));
  });

  it('«Поиск чисел»: «Таблица за 38,4 с · обычно 41,0 с»', () => {
    expect(line({ exercise: 'schulte', key: { value: 38.4, unit: 's', of: null }, usual: 41, verdict: 'better' })).toBe(nb('Таблица за 38,4~с · обычно 41,0~с'));
  });

  it('«Память»: «Запомнил 85 % · обычно 80 %»', () => {
    expect(line({ exercise: 'memory', key: { value: 85, unit: 'percent', of: null }, usual: 80, verdict: 'usual' })).toBe(nb('Запомнил 85~% · обычно 80~%'));
  });

  it('a set: «Верно 8 из 10 · обычно 7»', () => {
    expect(line({ exercise: 'numseries', identity: 'set', world: 'paper', key: { value: 8, unit: 'count', of: 10 }, usual: 7, verdict: 'usual' })).toBe('Верно 8 из 10 · обычно 7');
  });

  it('without «обычно» (verdict first) the line has no second half', () => {
    expect(line({ usual: null, verdict: 'first' })).toBe(nb('286~мс'));
    expect(line({ exercise: 'rdo', key: { value: 34, unit: 'miss_ms', of: null }, usual: null, verdict: 'first' })).toBe(nb('В среднем мимо на 34~мс'));
    expect(line({ exercise: 'numseries', identity: 'set', world: 'paper', key: { value: 8, unit: 'count', of: 10 }, usual: null, verdict: 'first' })).toBe('Верно 8 из 10');
  });

  it('an unfinished table: «Не закончил за отведённое время · обычно {…}»; without «обычно» the first half', () => {
    const unfinished = { exercise: 'schulte', key: null, unfinished: true } as const;
    expect(line({ ...unfinished, usual: 41, verdict: 'worse' })).toBe(nb('Не закончил за отведённое время · обычно 41,0~с'));
    expect(line({ ...unfinished, exercise: 'gorbov', usual: 98, verdict: 'worse' })).toBe(nb('Не закончил за отведённое время · обычно 1~мин 38~с'));
    expect(line({ ...unfinished, usual: null, verdict: 'first' })).toBe('Не закончил за отведённое время');
  });

  it('no counted block: no number, no verdict («Без оценки»), no rows; the flag and the difficulty stay', () => {
    const card = view(
      outcome({ key: null, usual: null, verdict: null, tip: null, difficulty: { change: 'easier', reason: null }, flags: [{ id: 'unreliable_all' }], details: [] }),
    );
    expect(card).toEqual({
      title: 'Реакция с выбором',
      world: 'device',
      verdict: null,
      verdictText: 'Без оценки',
      keyLine: null,
      tip: null,
      difficulty: 'Дальше будет чуть легче.',
      flag: 'Компьютер притормозил — результат мог получиться неточным и не засчитан.',
      details: [],
      mistakes: [],
    });
  });

  it('a number without a verdict (the history could not be read): the number alone and «Без оценки»', () => {
    const card = view(outcome({ usual: null, verdict: null }));
    expect(card.keyLine).toBe(nb('286~мс'));
    expect(card.verdictText).toBe('Без оценки');
  });

  it('the verdict text is verdictWord of the verdict', () => {
    expect(view(outcome({ verdict: 'worse', usual: 260 })).verdictText).toBe('Слабее обычного');
    expect(view(outcome({ verdict: 'first', usual: null })).verdictText).toBe('Первый результат');
  });
});

describe('the warm-up line (spec §7.2: the warm-up has no card)', () => {
  it('«286 мс · обычно 301 мс»; with one or two earlier warm-ups «„обычно“ появится после трёх разминок»; the first alone', () => {
    expect(warmupLine({ ms: 286, usualMs: 301, days: 5 })).toBe(nb('286~мс · обычно 301~мс'));
    expect(warmupLine({ ms: 286, usualMs: null, days: 1 })).toBe(nb('286~мс · „обычно“ появится после трёх разминок'));
    expect(warmupLine({ ms: 286, usualMs: null, days: 2 })).toBe(nb('286~мс · „обычно“ появится после трёх разминок'));
    expect(warmupLine({ ms: 286, usualMs: null, days: 0 })).toBe(nb('286~мс'));
  });
});

/** Every row of the tip tables of §7.4: the ref and its text. */
const TIPS: Readonly<Record<TipId, readonly [TipRef, string]>> = {
  r_nogo: [{ id: 'r_nogo', n: 2 }, '2 раза нажал, когда было нельзя. Сначала узнай сигнал — потом нажимай.'],
  r_wrong_key: [{ id: 'r_wrong_key', n: 5 }, '5 раз нажал не ту клавишу. Лучше чуть медленнее, но точно.'],
  r_early: [{ id: 'r_early', n: 3 }, '3 раза нажал раньше сигнала. Дождись сигнала — потом нажимай.'],
  r_missed: [{ id: 'r_missed', n: 21 }, '21 раз не успел нажать. Смотри в центр экрана и держи палец на клавише.'],
  r_slower: [{ id: 'r_slower' }, 'Сегодня медленнее обычного. Так бывает — работай спокойно и точно.'],
  r_uneven: [{ id: 'r_uneven' }, 'Нажимал неровно: то быстро, то с задержкой. Держи один темп.'],
  r_stroop_cost: [{ id: 'r_stroop_cost', ms: 134 }, 'Несовпадение цвета и слова замедляет тебя на 134~мс. Смотри на цвет, не читай слово.'],
  r_switch_cost: [{ id: 'r_switch_cost', ms: 120 }, 'После смены правила ты отвечаешь на 120~мс дольше. Читай подсказку сразу, как она появилась.'],
  r_noise_cost: [{ id: 'r_noise_cost', ms: 151 }, 'Помехи замедляют тебя на 151~мс. Смотри только в центр.'],
  r_faster: [{ id: 'r_faster' }, 'Быстрее обычного и без лишних ошибок.'],
  r_one_error: [{ id: 'r_one_error' }, 'Одна ошибка — почти чисто.'],
  r_clean: [{ id: 'r_clean' }, 'Ошибок нет, темп ровный.'],
  r_few_errors: [{ id: 'r_few_errors' }, 'Ошибок мало — так держать.'],
  d_early: [{ id: 'd_early', n: 4 }, '4 раза нажал слишком рано. Веди точку взглядом до самой отметки.'],
  d_bias_early: [{ id: 'd_bias_early' }, 'Чаще нажимаешь чуть раньше. Подожди долю секунды.'],
  d_bias_late: [{ id: 'd_bias_late' }, 'Чаще нажимаешь чуть позже. Начинай движение заранее.'],
  d_worse: [{ id: 'd_worse' }, 'Сегодня попадаешь менее точно, чем обычно. Следи за точкой, а не за отметкой.'],
  d_better: [{ id: 'd_better' }, 'Точнее обычного.'],
  d_even: [{ id: 'd_even' }, 'Попадаешь ровно, без перекоса.'],
  t_unfinished: [{ id: 't_unfinished' }, 'Не успел закончить таблицу. Веди взгляд по строкам и не возвращайся назад.'],
  t_extra: [{ id: 't_extra', n: 7 }, 'Много лишних нажатий: 7. Сначала найди число глазами, потом нажимай.'],
  t_slower: [{ id: 't_slower' }, 'Сегодня медленнее обычного. Смотри в центр таблицы и ищи боковым зрением.'],
  t_faster: [{ id: 't_faster' }, 'Быстрее обычного.'],
  t_no_extra: [{ id: 't_no_extra' }, 'Без лишних нажатий.'],
  t_few_extra: [{ id: 't_few_extra' }, 'Лишних нажатий мало.'],
  m_hard: [{ id: 'm_hard' }, 'Ряд пока даётся трудно. Дели его на группы по три.'],
  m_positions: [{ id: 'm_positions' }, 'Чаще всего ошибка в одной-двух позициях. Проговаривай ряд про себя.'],
  m_worse: [{ id: 'm_worse' }, 'Сегодня запоминается хуже обычного. Не торопись с вводом.'],
  m_better: [{ id: 'm_better' }, 'Запоминаешь лучше обычного.'],
  m_good: [{ id: 'm_good' }, 'Хорошо держишь ряд в памяти.'],
  s_timeouts: [{ id: 's_timeouts', n: 4 }, '4 задания не успел. Сначала точность — скорость придёт сама.'],
  s_pattern: [{ id: 's_pattern', pattern: 'arith' }, 'Чаще всего ошибался в заданиях на ряды с постоянным шагом. Найди разность соседних чисел: она одна и та же.'],
  s_scattered: [{ id: 's_scattered' }, 'Ошибки в разных заданиях — посмотри разбор.'],
  s_all_correct: [{ id: 's_all_correct' }, 'Все ответы верные.'],
};

describe('the tip (spec §7.4)', () => {
  it.each(Object.entries(TIPS))('%s', (_id, [ref, text]) => {
    expect(view(outcome({ tip: ref })).tip).toBe(nb(text));
  });

  it('{N} {раз} and {N} {заданий} by plural: «1 раз», «2 раза», «5 раз»', () => {
    const tip = (ref: TipRef): string | null => view(outcome({ tip: ref })).tip;
    expect(tip({ id: 'r_missed', n: 3 })).toBe('3 раза не успел нажать. Смотри в центр экрана и держи палец на клавише.');
    expect(tip({ id: 'r_missed', n: 11 })).toBe('11 раз не успел нажать. Смотри в центр экрана и держи палец на клавише.');
    expect(tip({ id: 's_timeouts', n: 1 })).toBe('1 задание не успел. Сначала точность — скорость придёт сама.');
    expect(tip({ id: 's_timeouts', n: 5 })).toBe('5 заданий не успел. Сначала точность — скорость придёт сама.');
  });

  it('no tip without a counted block', () => {
    expect(view(outcome({ tip: null })).tip).toBeNull();
  });

  it('rule 2 of the sets names the kind by patternNames: its tipName and its advice, a family of number series too', () => {
    const tip = (pattern: PatternId): string | null => view(outcome({ exercise: 'mental', identity: 'set', tip: { id: 's_pattern', pattern } })).tip;
    const names = patternNames('m_chain');
    expect(tip('m_chain')).toBe(`Чаще всего ошибался в заданиях ${names.tipName}. ${names.advice}`);
    expect(tip('m_chain')).toBe('Чаще всего ошибался в заданиях на счёт цепочкой. Считай строго слева направо и держи в уме только последний результат.');
    expect(tip('letters')).toBe(`Чаще всего ошибался в заданиях ${patternNames('letters').tipName}. ${patternNames('letters').advice}`);
  });

  it('rule 2 without a kind, or of a kind without names, says what rule 3 says', () => {
    const scattered = 'Ошибки в разных заданиях — посмотри разбор.';
    expect(view(outcome({ tip: { id: 's_pattern' } })).tip).toBe(scattered);
    expect(view(outcome({ tip: { id: 's_pattern', pattern: 'digitsum' } })).tip).toBe(scattered);
  });
});

describe('the difficulty (spec §7.5)', () => {
  const text = (difficulty: ExerciseOutcome['difficulty']): string | null => view(outcome({ difficulty })).difficulty;

  it('the three texts', () => {
    expect(text({ change: 'harder', reason: null })).toBe('Дальше будет чуть сложнее.');
    expect(text({ change: 'same', reason: null })).toBe('Сложность останется такой же.');
    expect(text({ change: 'easier', reason: null })).toBe('Дальше будет чуть легче.');
  });

  it('the reasons where the words part from the verdict', () => {
    expect(text({ change: 'easier', reason: 'interrupted' })).toBe('Дальше будет чуть легче: одна часть была прервана.');
    expect(text({ change: 'easier', reason: 'errors' })).toBe('Дальше будет чуть легче: мешали ошибки.');
    expect(text({ change: 'harder', reason: 'accurate' })).toBe('Дальше будет чуть сложнее: ошибок почти нет.');
    expect(text({ change: 'same', reason: 'uneven' })).toBe('Сложность останется такой же: нажимал неровно.');
  });

  it('no line for a long run, a boosted exercise', () => {
    expect(text(null)).toBeNull();
  });
});

/** Every row of §7.7: the flag and its sentence. */
const FLAGS: Readonly<Record<FlagId, readonly [ResultFlag, string]>> = {
  unreliable_all: [{ id: 'unreliable_all' }, 'Компьютер притормозил — результат мог получиться неточным и не засчитан.'],
  unreliable_some: [{ id: 'unreliable_some', n: 1 }, 'В одной из частей компьютер притормозил — она в результат не вошла.'],
  interrupted: [{ id: 'interrupted', n: 1 }, 'Одна часть была прервана и считается неудачной.'],
  boosted: [{ id: 'boosted' }, 'Это усиленное упражнение — оно труднее обычных. На сложность оно не влияет.'],
  mix: [{ id: 'mix' }, 'Каждая вторая часть была усиленной — в результат они не вошли.'],
  long_run: [{ id: 'long_run', n: 70 }, 'Это длинная серия: 70 сигналов подряд, как на отборе. На сложность она не влияет.'],
  slow_warmup: [{ id: 'slow_warmup' }, 'Разминка сегодня медленнее обычного — работай спокойно, без спешки.'],
  fatigue: [{ id: 'fatigue' }, 'Похоже на усталость — последние части на сложность не влияют.'],
  no_sound: [{ id: 'no_sound' }, 'Звук не воспроизводился: проверь наушники и громкость помех в настройках.'],
  calibration: [{ id: 'calibration' }, 'Первые тренировки: сложность подбирается и меняется быстро.'],
  new_variant: [{ id: 'new_variant' }, 'Задание стало сложнее — сравнить пока не с чем.'],
  new_keys: [{ id: 'new_keys' }, 'Сегодня другие кнопки — первые нажатия обычно медленнее.'],
};

describe('the difficulty of a set (spec §7.5, ruling U-R35)', () => {
  it('«сложнее» with «Слабее обычного»: the recent sets were almost all right — not today’s errors', () => {
    const set = (verdict: ExerciseOutcome['verdict']): string | null =>
      view(outcome({ exercise: 'percent', identity: 'set', world: 'paper', key: { value: 5, unit: 'count', of: 10 }, usual: 8, verdict, difficulty: { change: 'harder', reason: 'accurate' } })).difficulty;
    expect(set('worse')).toBe('Дальше будет чуть сложнее: в последних наборах почти все ответы верные.');
    expect(view(outcome({ verdict: 'worse', difficulty: { change: 'harder', reason: 'accurate' } })).difficulty).toBe('Дальше будет чуть сложнее: ошибок почти нет.');
    expect(view(outcome({ identity: 'set', difficulty: { change: 'easier', reason: 'errors' } })).difficulty).toBe('Дальше будет чуть легче: мешали ошибки.');
    expect(view(outcome({ identity: 'set', difficulty: { change: 'harder', reason: null } })).difficulty).toBe('Дальше будет чуть сложнее.');
  });
});

describe('the flag (spec §7.7)', () => {
  it.each(Object.entries(FLAGS))('%s', (_id, [flag, text]) => {
    expect(view(outcome({ flags: [flag] })).flag).toBe(text);
  });

  it('several interrupted parts; a long run without a stored count of signals', () => {
    expect(view(outcome({ flags: [{ id: 'interrupted', n: 2 }] })).flag).toBe('Несколько частей были прерваны и считаются неудачными.');
    expect(view(outcome({ flags: [{ id: 'long_run', n: 21 }] })).flag).toBe('Это длинная серия: 21 сигнал подряд, как на отборе. На сложность она не влияет.');
    expect(view(outcome({ flags: [{ id: 'long_run' }] })).flag).toBe('Это длинная серия, как на отборе. На сложность она не влияет.');
  });

  it('the card shows the first flag; the others go to «Подробнее» as rows without a label, after the rows', () => {
    const card = view(outcome({ flags: [{ id: 'interrupted', n: 1 }, { id: 'fatigue' }, { id: 'calibration' }], details: [d('signals', [60])] }));
    expect(card.flag).toBe('Одна часть была прервана и считается неудачной.');
    expect(card.details).toEqual([
      pair('Скорость', '286~мс'),
      pair('Сигналов', '60'),
      pair('', 'Похоже на усталость — последние части на сложность не влияют.'),
      pair('', 'Первые тренировки: сложность подбирается и меняется быстро.'),
    ]);
  });

  it('no flag: null', () => {
    expect(view(outcome()).flag).toBeNull();
  });
});

/** One example per label of §7.6: the ref, the outcome it sits in (if it matters) and the pair. */
const DETAILS: Readonly<Record<DetailId, readonly [DetailRef, Partial<ExerciseOutcome>, string, string]>> = {
  signals: [d('signals', [60]), {}, 'Сигналов', '60'],
  correct_presses: [d('correct_presses', [57, 60]), {}, 'Верных нажатий', '57 из 60'],
  early: [d('early', [1]), {}, 'Раньше сигнала', '1'],
  wrong_key: [d('wrong_key', [2]), {}, 'Не та клавиша', '2'],
  nogo_presses: [d('nogo_presses', [0]), { exercise: 'gonogo' }, 'Нажал, когда нельзя', '0'],
  missed: [d('missed', [0]), {}, 'Не успел', '0'],
  mean_time: [d('mean_time', [291]), {}, 'Среднее время', '291~мс'],
  evenness: [d('evenness', [0]), {}, 'Ровность', 'ровно'],
  window: [d('window', [412, 389]), {}, 'Время на ответ', '412~→~389~мс'],
  conditions: [d('conditions', [], '3 цвета, интервал 0,3–1,2 с'), {}, 'Условия', '3 цвета, интервал 0,3–1,2~с'],
  stroop_same: [d('stroop_same', [520]), { exercise: 'stroop' }, 'Цвет и слово совпадают', '520~мс'],
  stroop_diff: [d('stroop_diff', [610]), { exercise: 'stroop' }, 'Не совпадают', '610~мс'],
  stroop_cost: [d('stroop_cost', [90]), { exercise: 'stroop' }, 'Несовпадение замедляет', 'на 90~мс'],
  switch_same: [d('switch_same', [610]), { exercise: 'taskswitch' }, 'Правило то же', '610~мс'],
  switch_changed: [d('switch_changed', [700]), { exercise: 'taskswitch' }, 'Правило сменилось', '700~мс'],
  switch_cost: [d('switch_cost', [90]), { exercise: 'taskswitch' }, 'Задержка после смены', '90~мс'],
  noise_off: [d('noise_off', [455]), { exercise: 'pomeh' }, 'Без помех', '455~мс'],
  noise_on: [d('noise_on', [498]), { exercise: 'pomeh' }, 'С помехами', '498~мс'],
  noise_cost: [d('noise_cost', [43]), { exercise: 'pomeh' }, 'Помехи замедляют', 'на 43~мс'],
  norm: [d('norm', [195, 240]), { exercise: 'pzmr' }, 'Для сравнения', 'у большинства людей 195–240~мс (опубликованные данные для прибора плюс 30~мс на клавиатуру).'],
  rdo_hits: [d('rdo_hits', [14, 20]), { exercise: 'rdo' }, 'Попал точно', '14 из 20'],
  rdo_early: [d('rdo_early', [4]), { exercise: 'rdo' }, 'Рано', '4'],
  rdo_late: [d('rdo_late', [2]), { exercise: 'rdo' }, 'Поздно', '2'],
  rdo_bias: [d('rdo_bias', [-18]), { exercise: 'rdo' }, 'Перекос', 'на 18~мс раньше'],
  rdo_tolerance: [d('rdo_tolerance', [55]), { exercise: 'rdo' }, 'Точность, которую требует задание', '±55~мс'],
  gorbov_black: [d('gorbov_black', [41.2]), { exercise: 'gorbov' }, 'Чёрные по порядку', '41,2~с'],
  gorbov_red: [d('gorbov_red', [44]), { exercise: 'gorbov' }, 'Красные в обратном порядке', '44,0~с'],
  gorbov_alternate: [d('gorbov_alternate', [92]), { exercise: 'gorbov' }, 'С чередованием', '1~мин 32~с'],
  extra_clicks: [d('extra_clicks', [3]), { exercise: 'gorbov' }, 'Лишних нажатий', '3'],
  table_limit: [d('table_limit', [120]), { exercise: 'gorbov' }, 'Время на таблицу', '120~с'],
  tables: [d('tables', [4]), { exercise: 'schulte' }, 'Таблиц', '4'],
  unfinished_tables: [d('unfinished_tables', [0]), { exercise: 'schulte' }, 'Не закончено', '0'],
  memory_exact_rows: [d('memory_exact_rows', [12, 30]), { exercise: 'memory' }, 'Рядов без единой ошибки', '12 из 30'],
  memory_mode: [d('memory_mode', [85], 'digits'), { exercise: 'memory' }, 'Цифры', '85~%'],
  memory_length: [d('memory_length', [7]), { exercise: 'memory' }, 'Длина ряда', '7'],
  set_correct: [d('set_correct', [8, 10]), { exercise: 'numseries', identity: 'set' }, 'Верно', '8 из 10'],
  set_timeouts: [d('set_timeouts', [1]), { exercise: 'numseries', identity: 'set' }, 'Не успел', '1'],
  set_skipped: [d('set_skipped', [0]), { exercise: 'numseries', identity: 'set' }, 'Пропустил', '0'],
  set_mean_time: [d('set_mean_time', [16.3]), { exercise: 'numseries', identity: 'set' }, 'Среднее время на задание', '16,3~с'],
  set_limit: [d('set_limit', [30]), { exercise: 'numseries', identity: 'set' }, 'Времени на задание', 'до 30~с'],
  set_kind: [d('set_kind', [3, 3], 'm_fracof'), { exercise: 'mental', identity: 'set' }, 'дробь от числа', '3 из 3'],
  set_lesson: [d('set_lesson', [], 'chain'), { exercise: 'mental', identity: 'set' }, 'Как решать', 'Счёт цепочкой'],
  run_signals: [d('run_signals', [70]), { identity: 'long_run' }, 'Сигналов подряд', '70'],
  run_errors: [d('run_errors', [2]), { identity: 'long_run' }, 'Ошибок', '2'],
  run_early: [d('run_early', [0]), { identity: 'long_run' }, 'Раньше сигнала', '0'],
  run_thirds: [d('run_thirds', [340, 352, 371]), { identity: 'long_run' }, 'В начале, середине и конце', '340 / 352 / 371~мс'],
  best: [d('best', [262], null, '2026-11-12T12:00:00.000Z'), {}, 'Лучший результат', '262~мс (12 ноября)'],
  warmup_today: [d('warmup_today', [286, 301]), {}, 'Разминка сегодня', '286~мс · обычно 301~мс'],
  warmup_spread: [d('warmup_spread', [31, 35]), {}, 'Ровность в разминке', '31~мс · обычно 35~мс'],
  parts_played: [d('parts_played', [3, 7]), {}, 'Сыграно частей', '3 из 7'],
};

describe('«Подробнее» (spec §7.6)', () => {
  it.each(Object.entries(DETAILS).filter(([id]) => id !== 'set_lesson'))('%s', (_id, [ref, over, label, value]) => {
    expect(view(outcome({ key: null, ...over, details: [ref] })).details).toEqual([pair(label, value)]);
  });

  it('no «Как решать» row in this release: lessons are not shown (ruling U-R38)', () => {
    const [ref, over] = DETAILS.set_lesson;
    const card = view(outcome({ key: null, ...over, details: [d('set_correct', [8, 10]), ref] }));
    expect(card.details).toEqual([pair('Верно', '8 из 10')]);
    expect(card.details.some((p) => p.label === 'Как решать' || p.value.includes('Как решать'))).toBe(false);
  });

  it('«Ровность: неровно»; one window when it did not change', () => {
    expect(view(outcome({ key: null, details: [d('evenness', [1]), d('window', [412])] })).details).toEqual([pair('Ровность', 'неровно'), pair('Время на ответ', '412~мс')]);
  });

  it('«Перекос»: later, and «нет» below 15 ms (the row stored as 0)', () => {
    const rows = view(outcome({ exercise: 'rdo', key: null, details: [d('rdo_bias', [21]), d('rdo_bias', [0])] })).details;
    expect(rows).toEqual([pair('Перекос', 'на 21~мс позже'), pair('Перекос', 'нет')]);
  });

  it('the memory modes by name; an unknown stored mode has no row', () => {
    const rows = view(
      outcome({
        exercise: 'memory',
        key: null,
        details: [d('memory_mode', [80], 'positions'), d('memory_mode', [78], 'card3x3'), d('memory_mode', [82], 'letters'), d('memory_mode', [70], 'card'), d('memory_mode', [1], 'other')],
      }),
    ).details;
    expect(rows).toEqual([pair('Клетки', '80~%'), pair('Карточка 3×3', '78~%'), pair('Буквы', '82~%'), pair('Карточка', '70~%')]);
  });

  it('a row without its text has no row (conditions, a memory mode)', () => {
    expect(view(outcome({ key: null, details: [d('conditions', []), d('memory_mode', [80])] })).details).toEqual([]);
  });

  it('«Лучший результат» in the unit of the number; a long run and a set have their own label', () => {
    const best = (over: Partial<ExerciseOutcome>, nums: number[]): { label: string; value: string }[] =>
      view(outcome({ ...over, details: [d('best', nums, null, '2026-11-14T12:00:00.000Z')] })).details.slice(-1);
    expect(best({ exercise: 'rdo', key: { value: 30, unit: 'miss_ms', of: null } }, [24])).toEqual([pair('Лучший результат', 'мимо на 24~мс (14 ноября)')]);
    expect(best({ exercise: 'gorbov', key: { value: 92, unit: 's', of: null } }, [85])).toEqual([pair('Лучший результат', '1~мин 25~с (14 ноября)')]);
    expect(best({ exercise: 'schulte', key: null, unfinished: true }, [36.2])).toEqual([pair('Лучший результат', '36,2~с (14 ноября)')]);
    expect(best({ exercise: 'memory', key: { value: 85, unit: 'percent', of: null } }, [90])).toEqual([pair('Лучший результат', '90~% (14 ноября)')]);
    expect(best({ exercise: 'pzmr', identity: 'long_run', key: { value: 352, unit: 'ms', of: null } }, [341])).toEqual([pair('Лучшая длинная серия', '341~мс (14 ноября)')]);
    expect(best({ exercise: 'numseries', identity: 'set', key: { value: 8, unit: 'count', of: 10 } }, [10, 10])).toEqual([pair('Лучший набор', '10 из 10 (14 ноября)')]);
  });

  it('the warm-up rows without «обычно»: the number alone', () => {
    expect(view(outcome({ key: null, details: [d('warmup_today', [286]), d('warmup_spread', [31])] })).details).toEqual([
      pair('Разминка сегодня', '286~мс'),
      pair('Ровность в разминке', '31~мс'),
    ]);
  });

  it('a time limit with a tenth keeps it', () => {
    expect(view(outcome({ exercise: 'schulte', key: null, details: [d('table_limit', [47.5])] })).details).toEqual([pair('Время на таблицу', '47,5~с')]);
  });
});

describe('whole cards, one per exercise (spec §7.1–§7.7)', () => {
  it('«Реакция с выбором» (spec §7.1)', () => {
    const card = view(
      outcome({
        tip: { id: 'r_wrong_key', n: 2 },
        difficulty: { change: 'harder', reason: null },
        details: [
          d('signals', [60]),
          d('correct_presses', [57, 60]),
          d('early', [1]),
          d('wrong_key', [2]),
          d('missed', [0]),
          d('mean_time', [291]),
          d('evenness', [0]),
          d('window', [412, 389]),
          d('conditions', [], '2 цвета на 2 клавиши'),
          d('norm', [270, 330]),
          d('best', [262], null, '2026-11-12T12:00:00.000Z'),
        ],
      }),
    );
    expect(card).toEqual({
      title: 'Реакция с выбором',
      world: 'device',
      verdict: 'better',
      verdictText: 'Лучше обычного',
      keyLine: nb('286~мс · обычно 301~мс'),
      tip: '2 раза нажал не ту клавишу. Лучше чуть медленнее, но точно.',
      difficulty: 'Дальше будет чуть сложнее.',
      flag: null,
      details: [
        pair('Скорость', '286~мс'),
        pair('Сигналов', '60'),
        pair('Верных нажатий', '57 из 60'),
        pair('Раньше сигнала', '1'),
        pair('Не та клавиша', '2'),
        pair('Не успел', '0'),
        pair('Среднее время', '291~мс'),
        pair('Ровность', 'ровно'),
        pair('Время на ответ', '412~→~389~мс'),
        pair('Условия', '2 цвета на 2 клавиши'),
        pair('Для сравнения', 'у большинства людей 270–330~мс (опубликованные данные для прибора плюс 30~мс на клавиатуру).'),
        pair('Лучший результат', '262~мс (12 ноября)'),
      ],
      mistakes: [],
    });
  });

  it('«Цвет и слово», slower than usual, an interrupted part', () => {
    const card = view(
      outcome({
        exercise: 'stroop',
        key: { value: 640, unit: 'ms', of: null },
        usual: 590,
        verdict: 'worse',
        tip: { id: 'r_slower' },
        difficulty: { change: 'easier', reason: null },
        flags: [{ id: 'interrupted', n: 1 }],
        details: [d('stroop_same', [520]), d('stroop_diff', [610]), d('stroop_cost', [90]), d('parts_played', [3, 5])],
      }),
    );
    expect(card.title).toBe('Цвет и слово');
    expect(card.verdictText).toBe('Слабее обычного');
    expect(card.keyLine).toBe(nb('640~мс · обычно 590~мс'));
    expect(card.tip).toBe('Сегодня медленнее обычного. Так бывает — работай спокойно и точно.');
    expect(card.difficulty).toBe('Дальше будет чуть легче.');
    expect(card.flag).toBe('Одна часть была прервана и считается неудачной.');
    expect(card.details).toEqual([
      pair('Скорость', '640~мс'),
      pair('Цвет и слово совпадают', '520~мс'),
      pair('Не совпадают', '610~мс'),
      pair('Несовпадение замедляет', 'на 90~мс'),
      pair('Сыграно частей', '3 из 5'),
    ]);
  });

  it('«Поймай момент», even', () => {
    const card = view(
      outcome({
        exercise: 'rdo',
        variant: 'all',
        key: { value: 34, unit: 'miss_ms', of: null },
        usual: 38,
        verdict: 'usual',
        tip: { id: 'd_even' },
        difficulty: { change: 'same', reason: null },
        details: [d('rdo_hits', [14, 20]), d('rdo_early', [4]), d('rdo_late', [2]), d('rdo_bias', [0]), d('rdo_tolerance', [55])],
      }),
    );
    expect(card.title).toBe('Поймай момент');
    expect(card.keyLine).toBe(nb('В среднем мимо на 34~мс · обычно 38~мс'));
    expect(card.tip).toBe('Попадаешь ровно, без перекоса.');
    expect(card.difficulty).toBe('Сложность останется такой же.');
    expect(card.details).toEqual([pair('В среднем мимо', 'на 34~мс'), pair('Попал точно', '14 из 20'), pair('Рано', '4'), pair('Поздно', '2'), pair('Перекос', 'нет'), pair('Точность, которую требует задание', '±55~мс')]);
  });

  it('«Красно-чёрная таблица»', () => {
    const card = view(
      outcome({
        exercise: 'gorbov',
        variant: 'all',
        key: { value: 92, unit: 's', of: null },
        usual: 98,
        verdict: 'better',
        tip: { id: 't_faster' },
        difficulty: { change: 'harder', reason: null },
        details: [d('gorbov_black', [41.2]), d('gorbov_red', [44]), d('gorbov_alternate', [92]), d('extra_clicks', [3]), d('table_limit', [120])],
      }),
    );
    expect(card.title).toBe('Красно-чёрная таблица');
    expect(card.keyLine).toBe(nb('Чередование цветов: 1~мин 32~с · обычно 1~мин 38~с'));
    expect(card.tip).toBe('Быстрее обычного.');
    expect(card.details).toEqual([
      pair('Чёрные по порядку', '41,2~с'),
      pair('Красные в обратном порядке', '44,0~с'),
      pair('С чередованием', '1~мин 32~с'),
      pair('Лишних нажатий', '3'),
      pair('Время на таблицу', '120~с'),
    ]);
  });

  it('«Поиск чисел», a table not finished', () => {
    const card = view(
      outcome({
        exercise: 'schulte',
        variant: 'size5',
        key: null,
        unfinished: true,
        usual: 41,
        verdict: 'worse',
        tip: { id: 't_unfinished' },
        difficulty: { change: 'easier', reason: null },
        details: [d('tables', [4]), d('unfinished_tables', [1]), d('extra_clicks', [1]), d('table_limit', [48])],
      }),
    );
    expect(card.title).toBe('Поиск чисел');
    expect(card.verdictText).toBe('Слабее обычного');
    expect(card.keyLine).toBe(nb('Не закончил за отведённое время · обычно 41,0~с'));
    expect(card.tip).toBe('Не успел закончить таблицу. Веди взгляд по строкам и не возвращайся назад.');
    expect(card.details).toEqual([pair('Таблиц', '4'), pair('Не закончено', '1'), pair('Лишних нажатий', '1'), pair('Время на таблицу', '48~с')]);
  });

  it('«Память», the first result of a new variant', () => {
    const card = view(
      outcome({
        exercise: 'memory',
        variant: 'all',
        key: { value: 85, unit: 'percent', of: null },
        usual: null,
        verdict: 'first',
        tip: { id: 'm_good' },
        difficulty: { change: 'harder', reason: null },
        flags: [{ id: 'new_variant' }],
        details: [d('memory_exact_rows', [12, 30]), d('memory_mode', [85], 'digits'), d('memory_length', [7])],
      }),
    );
    expect(card.title).toBe('Память');
    expect(card.verdictText).toBe('Первый результат');
    expect(card.keyLine).toBe(nb('Запомнил 85~%'));
    expect(card.tip).toBe('Хорошо держишь ряд в памяти.');
    expect(card.flag).toBe('Задание стало сложнее — сравнить пока не с чем.');
    expect(card.details).toEqual([pair('Запомнил', '85~%'), pair('Рядов без единой ошибки', '12 из 30'), pair('Цифры', '85~%'), pair('Длина ряда', '7')]);
  });

  it('«Числовые ряды» (a set of 0.3.0)', () => {
    const card = view(
      outcome({
        exercise: 'numseries',
        identity: 'set',
        variant: 'all',
        world: 'paper',
        key: { value: 8, unit: 'count', of: 10 },
        usual: 7,
        verdict: 'usual',
        tip: { id: 's_scattered' },
        details: [d('set_correct', [8, 10]), d('set_timeouts', [1]), d('set_skipped', [0]), d('set_mean_time', [16]), d('set_limit', [30]), d('best', [10, 10], null, '2026-11-14T12:00:00.000Z')],
      }),
    );
    expect(card.world).toBe('paper');
    expect(card.keyLine).toBe('Верно 8 из 10 · обычно 7');
    expect(card.tip).toBe('Ошибки в разных заданиях — посмотри разбор.');
    expect(card.difficulty).toBeNull();
    expect(card.details).toEqual([
      pair('Верно', '8 из 10'),
      pair('Не успел', '1'),
      pair('Пропустил', '0'),
      pair('Среднее время на задание', '16,0~с'),
      pair('Времени на задание', 'до 30~с'),
      pair('Лучший набор', '10 из 10 (14 ноября)'),
    ]);
  });

  it('a long run of «Простая реакция»', () => {
    const card = view(
      outcome({
        exercise: 'pzmr',
        identity: 'long_run',
        variant: 'all',
        key: { value: 352, unit: 'ms', of: null },
        usual: 361,
        verdict: 'usual',
        tip: { id: 'r_clean' },
        flags: [{ id: 'long_run', n: 70 }],
        details: [d('run_signals', [70]), d('run_errors', [0]), d('run_early', [0]), d('run_thirds', [340, 352, 371]), d('best', [341], null, '2026-11-12T12:00:00.000Z')],
      }),
    );
    expect(card.title).toBe('Длинная серия: простая реакция');
    expect(card.keyLine).toBe(nb('352~мс · обычно 361~мс'));
    expect(card.difficulty).toBeNull();
    expect(card.flag).toBe('Это длинная серия: 70 сигналов подряд, как на отборе. На сложность она не влияет.');
    expect(card.details).toEqual([
      pair('Среднее время', '352~мс'),
      pair('Сигналов подряд', '70'),
      pair('Ошибок', '0'),
      pair('Раньше сигнала', '0'),
      pair('В начале, середине и конце', '340 / 352 / 371~мс'),
      pair('Лучшая длинная серия', '341~мс (12 ноября)'),
    ]);
  });

  it('a boosted «Нажать или удержаться» after a slow warm-up', () => {
    const card = view(
      outcome({
        exercise: 'gonogo',
        identity: 'boosted',
        variant: 'all',
        key: { value: 330, unit: 'ms', of: null },
        usual: 335,
        verdict: 'usual',
        tip: { id: 'r_nogo', n: 3 },
        flags: [{ id: 'boosted' }, { id: 'slow_warmup' }],
        details: [d('nogo_presses', [3]), d('warmup_today', [301, 286]), d('warmup_spread', [40, 31])],
      }),
    );
    expect(card.title).toBe('Усиленное: нажать или удержаться');
    expect(card.tip).toBe('3 раза нажал, когда было нельзя. Сначала узнай сигнал — потом нажимай.');
    expect(card.flag).toBe('Это усиленное упражнение — оно труднее обычных. На сложность оно не влияет.');
    expect(card.details).toEqual([
      pair('Скорость', '330~мс'),
      pair('Нажал, когда нельзя', '3'),
      pair('Разминка сегодня', '301~мс · обычно 286~мс'),
      pair('Ровность в разминке', '40~мс · обычно 31~мс'),
      pair('', 'Разминка сегодня медленнее обычного — работай спокойно, без спешки.'),
    ]);
  });
});

describe('fix round 1: band labels, cost, the key number in «Подробнее», flag 2, dates', () => {
  it('«Условия» says «no-go» in plain words (ruling U-R17); other labels stay as they are', () => {
    expect(shownBandLabel('no-go 20 %, интервал 0,5–2,5 с')).toBe('нельзя нажимать на 20 % сигналов, интервал 0,5–2,5 с');
    expect(shownBandLabel('no-go — красный квадрат, интервал 0,3–1 с')).toBe('нельзя нажимать на красный квадрат, интервал 0,3–1 с');
    expect(shownBandLabel('no-go — круг с белой точкой, интервал 0,3–1 с, звук, помехи')).toBe('нельзя нажимать на круг с белой точкой, интервал 0,3–1 с, звук, помехи');
    expect(shownBandLabel('4 цвета, интервал 0,3–1,2 с')).toBe('4 цвета, интервал 0,3–1,2 с');
    const card = view(outcome({ exercise: 'gonogo', key: null, details: [d('conditions', [], 'no-go 15 %, интервал 0,3–1 с')] }));
    expect(card.details).toEqual([pair('Условия', 'нельзя нажимать на 15~% сигналов, интервал 0,3–1~с')]);
  });

  it('a cost of zero or less is «нет» (ruling U-R19)', () => {
    const rows = view(
      outcome({ exercise: 'stroop', key: null, details: [d('stroop_cost', [-20]), d('stroop_cost', [0]), d('switch_cost', [-5]), d('noise_cost', [0]), d('noise_cost', [1])] }),
    ).details;
    expect(rows).toEqual([
      pair('Несовпадение замедляет', 'нет'),
      pair('Несовпадение замедляет', 'нет'),
      pair('Задержка после смены', 'нет'),
      pair('Помехи замедляют', 'нет'),
      pair('Помехи замедляют', 'на 1~мс'),
    ]);
  });

  it('the first row repeats the key number as on the card (ruling U-R20)', () => {
    const first = (over: Partial<ExerciseOutcome>): { label: string; value: string } | undefined => view(outcome({ ...over, details: [d('signals', [60])] })).details[0];
    expect(first({})).toEqual(pair('Скорость', '286~мс'));
    expect(first({ exercise: 'gonogo', identity: 'boosted' })).toEqual(pair('Скорость', '286~мс'));
    expect(first({ exercise: 'rdo', key: { value: 34, unit: 'miss_ms', of: null } })).toEqual(pair('В среднем мимо', 'на 34~мс'));
    expect(first({ exercise: 'rdo', identity: 'long_run', key: { value: 31, unit: 'miss_ms', of: null } })).toEqual(pair('В среднем мимо', 'на 31~мс'));
    expect(first({ exercise: 'schulte', key: { value: 38.4, unit: 's', of: null } })).toEqual(pair('Таблица', '38,4~с'));
    expect(first({ exercise: 'memory', key: { value: 85, unit: 'percent', of: null } })).toEqual(pair('Запомнил', '85~%'));
    expect(first({ exercise: 'pzmr', identity: 'long_run', key: { value: 352, unit: 'ms', of: null } })).toEqual(pair('Среднее время', '352~мс'));
  });

  it('no key row where a row already carries the key, or without a number', () => {
    const labels = (over: Partial<ExerciseOutcome>): string[] => view(outcome({ ...over, details: [d('signals', [60])] })).details.map((p) => p.label);
    expect(labels({ exercise: 'gorbov', key: { value: 92, unit: 's', of: null } })).toEqual(['Сигналов']);
    expect(labels({ exercise: 'numseries', identity: 'set', key: { value: 8, unit: 'count', of: 10 } })).toEqual(['Сигналов']);
    expect(labels({ key: null })).toEqual(['Сигналов']);
    expect(labels({ exercise: 'schulte', key: null, unfinished: true })).toEqual(['Сигналов']);
  });

  it('flag 2 with two or more unreliable parts (ruling U-R21)', () => {
    expect(view(outcome({ flags: [{ id: 'unreliable_some', n: 2 }] })).flag).toBe('В нескольких частях компьютер притормозил — они в результат не вошли.');
    expect(view(outcome({ flags: [{ id: 'unreliable_some', n: 1 }] })).flag).toBe('В одной из частей компьютер притормозил — она в результат не вошла.');
  });

  it('«Лучший результат» of the same day reads «(сегодня)»; of another year carries the year (ruling U-R23)', () => {
    const best = (at: string): string | undefined => view(outcome({ key: null, details: [d('best', [262], null, at)] })).details[0]?.value;
    expect(best('2026-11-20T08:00:00.000Z')).toBe(nb('262~мс (сегодня)'));
    expect(best('2025-11-04T12:00:00.000Z')).toBe(nb('262~мс (4 ноября 2025)'));
    expect(best('2026-01-04T12:00:00.000Z')).toBe(nb('262~мс (4 января)'));
    expect(best('not a date')).toBe(nb('262~мс'));
  });

  it('a long run of «Поймай момент»: the rows of its main card and «Перекос» (U-R23, U-R24)', () => {
    const card = view(
      outcome({
        exercise: 'rdo',
        identity: 'long_run',
        key: { value: 31, unit: 'miss_ms', of: null },
        usual: 33,
        verdict: 'usual',
        tip: { id: 'd_early', n: 2 },
        details: [d('run_signals', [40]), d('rdo_hits', [30, 40]), d('rdo_early', [6]), d('rdo_late', [3]), d('run_thirds', [29, 31, 33]), d('rdo_bias', [0])],
      }),
    );
    expect(card.title).toBe('Длинная серия: поймай момент');
    expect(card.tip).toBe('2 раза нажал слишком рано. Веди точку взглядом до самой отметки.');
    expect(card.details).toEqual([
      pair('В среднем мимо', 'на 31~мс'),
      pair('Сигналов подряд', '40'),
      pair('Попал точно', '30 из 40'),
      pair('Рано', '6'),
      pair('Поздно', '3'),
      pair('В начале, середине и конце', '29 / 31 / 33~мс'),
      pair('Перекос', 'нет'),
    ]);
  });
});

describe('the mistakes of a set (spec §7.3, §8.8)', () => {
  const unit: Mistake['task'] = {
    id: 't_x:5',
    exercise: 'problems',
    pattern: 'm_mul',
    seed: 5,
    targetD: 1010,
    difficulty: 1020,
    prompt: { kind: 'text', text: 'Цену 800 руб. снизили на 20 %, потом подняли на 20 %. Сколько стоит товар теперь?', lines: [] },
    answer: { kind: 'number', value: { n: 768, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'руб.' },
    solution: ['После скидки: 800 × 0,8 = 640.', 'После наценки: 640 × 1,2 = 768.', 'Ответ: 768 руб.'],
    column: null,
    baseLimitMs: 60_000,
    params: {},
  };
  const choice: Mistake['task'] = {
    ...unit,
    id: 'v_antonym:3',
    exercise: 'words',
    pattern: 'v_antonym',
    seed: 3,
    prompt: { kind: 'choice', stem: 'Какое слово противоположно по смыслу слову «смелый»?', context: [], options: ['весёлый', 'храбрый', 'трусливый', 'честный', 'сильный'], order: [4, 1, 0, 3, 2] },
    answer: { kind: 'choice', key: 0, options: 5 },
    solution: ['Смелый идёт навстречу опасности, трусливый от неё убегает.'],
  };

  it('a MistakeView per mistake in order: its number in the set, the task, the given answer, the right one with its unit, the steps without «Ответ: …»', () => {
    const card = view(outcome({ exercise: 'problems', identity: 'set', world: 'paper', mistakes: [{ number: 4, task: unit, given: '800', reason: 'wrong' }, { number: 9, task: choice, given: '#5', reason: 'wrong' }] }));
    expect(card.mistakes).toEqual([
      {
        number: 4,
        prompt: unit.prompt,
        given: '800',
        right: nb('768~руб.'),
        solution: ['После скидки: 800 × 0,8 = 640.', 'После наценки: 640 × 1,2 = 768.'],
        column: null,
        flagRef: { pattern: 'm_mul', seed: 5, targetD: 1010, given: '800' },
      },
      {
        number: 9,
        prompt: choice.prompt,
        given: 'весёлый',
        right: 'трусливый',
        solution: ['Смелый идёт навстречу опасности, трусливый от неё убегает.'],
        column: null,
        flagRef: { pattern: 'v_antonym', seed: 3, targetD: 1010, given: '#5' },
      },
    ]);
  });

  it('a typed answer with spaces around it never breaks the card; the flag keeps it as given', () => {
    const [m] = view(outcome({ identity: 'set', mistakes: [{ number: 1, task: unit, given: ' 2,5', reason: 'wrong' }] })).mistakes;
    expect(m?.given).toBe('2,5');
    expect(m?.flagRef.given).toBe(' 2,5');
  });

  it('no answer reads «—»; the flag keeps null', () => {
    const [m] = view(outcome({ identity: 'set', mistakes: [{ number: 1, task: unit, given: null, reason: 'timeout' }] })).mistakes;
    expect(m?.given).toBe('—');
    expect(m?.flagRef.given).toBeNull();
  });
});
