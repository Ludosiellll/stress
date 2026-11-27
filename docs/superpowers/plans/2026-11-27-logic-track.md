# «Счёт и логика»: поток L — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Чистая логика релиза 0.4.0: каркас заданий, разбор и проверка ответов, 58 новых видов заданий (генераторы и банки), адаптация наборов (темп, состав, работа над ошибками), состав «Как на тесте», уроки и симуляции — всё новыми файлами с тестами, без экранов, контроллера и данных.

**Architecture:** Движок (`src/engine`) получает идентификаторы, правила темпа, состава набора, повторений и таблицу мест теста; он по-прежнему не импортирует `modules`. Модули (`src/modules`) дают каркас `tasks/*`, генераторы по упражнениям, банки `verbal/*`, силлогизмы, адаптер рядов, сборку набора и теста; каждое задание — чистая функция вида, зерна и запрошенной D. Реестр и файлы-заготовки создаются в начале потока, поэтому задачи генераторов и банков не делят файлов и идут параллельно; стыки с потоками U и I — экспортируемые интерфейсы спеки §2–§5, §11 и раздел «Новые интерфейсы» этого плана.

**Tech Stack:** TypeScript 6 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Vitest 5 + fast-check 4, React 19 (один чистый компонент `ColumnWork`), ESLint strictTypeChecked. Новых пакетов нет.

**Spec:** docs/superpowers/specs/2026-11-27-logic-and-simple-ui-design.md (дальше «спека», ссылки вида §2.7). Где план и спека расходятся — действует спека, расхождение пишется в отчёт; исключения — решения Р1–Р25 ниже (они закрывают пробелы спеки).

## Global Constraints

- **Чистота слоёв (§11.1).** `src/engine/**` — без DOM, I/O и `Math.random`; не импортирует `modules`, `runtime`, `ui`, `data`, `platform`. `src/modules/**` — без DOM и `Math.random`; импортирует только `engine` и другие `modules`. `eslint.config.js` не ослабляется.
- **Случайность** — только `Rng` от зерна: `createRng(deriveSeed(seed, соль))`. `Math.random`, `Date.now`, `new Date()` в `engine` и `modules` запрещены.
- **Детерминизм.** `generateTask(pattern, seed, targetD)` — чистая функция: одинаковая тройка даёт одно и то же задание на любой машине. Попытка i строится из `createRng(deriveSeed(seed, 'attempt:' + i))`; окно выбора `TASK_WINDOW = { below: 150, above: 50 }`, ближайший из первых 200 попыток, предел 2000.
- **Покрытие** `src/engine/**` и `src/modules/**` — 100 % строк, ветвей, функций и операторов; задача L1a закрепляет это порогом в `vitest.config.ts` (для остальных путей остаётся 95). Банки — данные, их покрывают линты.
- **Тесты на свойствах** — fast-check, не меньше 1000 прогонов на свойство; у генераторов — не меньше 1000 на каждый вид и каждую ступень. G9 — перебор `targetD` от 600 до 1800 с шагом 50 на 40 зёрнах.
- **Никаких настоящих заданий.** Авторы и проверяющие генераторов, банков, списков слов и уроков не открывают опубликованные формы тестов и сборники (и заметки о содержании теста вне репозитория) — ни при работе, ни для сверки. Шаблон и запись пишутся по определению вида из спеки: что дано, что найти, какая ловушка; предмет, обстановка и построение фразы — свои. Списков и хэшей опубликованных заданий в репозитории нет.
- **Репозиторий публичный:** в коде, банках, тестах, документах и сообщениях коммитов нет названий организаций, стран и имён реальных людей. Названия методик и библиографические ссылки допустимы. Личных имён в заданиях нет: герои — роли («мастер», «первый насос»), в логике — буквы А, Б, В, Г.
- **Русские тексты спеки точные** (названия, `tipName`, `advice`, подсказки, шаблоны разбора, уроки): переформулировать нельзя. Минус — «−» (U+2212), десятичная запятая, целая часть от 10 000 — группами по три через неразрывный пробел, кавычки «…» и „…“. Текст задания — не длиннее 240 знаков, строка разбора — не длиннее 90, предложение не начинается с числа, существительное согласовано с числом (`plural`, после дробного числа — форма «двух»).
- **Какие файлы можно трогать.** Задача потока L трогает только новые файлы и файлы, названные в её разделе **Files**. Никогда: `src/session`, `src/ui`, `src/data`, `src-tauri`, `tests/e2e`, `src/runtime`, файлы §1.3 спеки. Три исключения, названные спекой: L1a меняет `src/session/steps.ts` и `src/ui/format.ts` (только реэкспорт перенесённых функций), L4a создаёт `src/ui/views/ColumnWork.tsx` с тестом. Поток идёт в своей рабочей копии параллельно с потоком U.
- **Снимок диагностики** `src/session/__snapshots__/blocks.test.ts.snap` и `src/modules/numseries/generate.test.ts` не меняются ни в одной строке (в ревью L2a и L9a — пустой `git diff` по ним).
- **Гейт потока:** `npm run lint && npm run typecheck && npm run test:coverage`, вывод без предупреждений. Задачи с симуляциями (L1a, L18, L19b, L22) дополнительно: `npm run test:sim`. e2e чистые новые файлы не затрагивают: его гоняют поток U и CI.
- **Коммит** — один на задачу (и по одному на каждый круг правок после ревью), сообщение — conventional, из шага 5; каждое сообщение кончается ровно двумя строками:
  ```
  Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01DyMAoKiN9vQVwkteAH8CG1
  ```
- **Стиль кода** — как в `src/modules/numseries`: числа в шаблонных строках через `String(n)`, комментарии по-английски, тесты рядом с файлом (`x.ts` → `x.test.ts`).

## Review Focus

1. **Порождённое задание с неверным ключом.** Условие: любой вид, любая ступень, любое зерно. Ожидание: `answer` равен значению эталонной функции, написанной в тесте отдельно от генератора на своей арифметике `BigInt` (G2). Тесты: `describePattern` в каждой задаче генераторов (L3–L10), сверка таблиц форм силлогизмов с перебором моделей и расстановок (L11), арифметика записи в столбик (L4a), ключи уроков (L21).
2. **Задание с двумя верными ответами.** Условие: сравнение чисел с близкими значениями, ряд с ошибкой, пары строк, «лишнее слово», «найди две». Ожидание: `p_smallest` — один крайний элемент с зазором не меньше 1/200; `s_replace` — одно место и одно значение по перебору четырёх классов правил; `d_*` — одинаковых пар ровно `answer`, остальные отличаются ровно в одном месте; запись банка со вторым делением 4 + 1 удаляется. Тесты: G5 в L6a, L9a, L10; слепое решение в L13b, L16b.
3. **Некрасивое или невозможное задание на краю диапазона.** Условие: `targetD` от 600 до 1800, крайние значения параметров (1, 21, дробное число перед существительным, ответ с единицей «руб.»). Ожидание: генерация сходится в первых 200 попытках (G9); числа в диапазонах таблицы (G3); нет «undefined», «NaN», двойных пробелов, «1 часов», «3 дней», «руб..»; промежуточные величины не отрицательны. Тесты: G3, G7, G9 набора проверок (L2b) и листинг по 10 заданий на ступень в отчёте каждой задачи генераторов.
4. **Ответ в другой записи засчитан как ошибка.** Условие: «0,5» вместо «1/2», «2/4», «33,3» вместо 33 1/3, «15,385» при «округли до сотых», «1.500» вместо 1500, минус любым из семи знаков тире, «50 %», «½», «12 500». Ожидание: равное значение — верно либо подсказка (не ошибка), в режиме `mock` — верно; только другое значение — `wrong`. Тесты: таблицы §2.4.1–§2.4.3 в L1b; G8 для каждого вида (`checkAnswer(answer, encodeAnswer(answer))` — `correct`).
5. **Словесная запись со спорным ключом.** Условие: любая запись банка, список слов силлогизмов, пример урока. Ожидание: проверяющий решает запись вслепую по одному заданию; несовпадение с ключом, второй допустимый ответ, редкое слово — запись удаляется; линты §3.7 зелёные; согласованность `wordPairs` и `antonyms`. Тесты и порядок: линты L12, «Протокол банка» в L12–L17, L11, L21.

## Порядок и зависимости

Спека делит поток на 26 задач; здесь их 35. Что изменено и почему:

| Изменение | Причина |
|---|---|
| L1 → L1a, L1b | L1a — единственная задача потока, меняющая общие файлы (`engine/types.ts`, конфигурация); сливается первой и сразу. Разбор ответов (L1b) — большой чистый файл со своим ревью |
| проект `sim` перенесён из L18 в L1a | `vitest.config.ts` и `package.json` — общие с потоком U; поток L трогает их один раз, в самом начале (Р2) |
| `SessionKind` в L1a не расширяется | без правки `src/ui/progressModel.ts:180` и `src/data/bundleSchema.ts:37` это ломает `typecheck`; значения `logic` и `mock` добавляет задача I1a (§10.1) (Р1) |
| L2 → L2a, L2b | каркас с реестром и заготовками отдельно от набора проверок генераторов G1–G10 |
| L4 → L4a, L4b | запись в столбик и `ColumnWork` — отдельный алгоритм; от L4a зависит L21 |
| L6 → L6a, L6b | 7 видов в двух файлах: `fractions.ts` и `proportion.ts` |
| L9 → L9a, L9b | `composeSeriesSet` нужны `seriesLimitMs` (L18) и `ReviewDue` (L19a); адаптер и `s_replace` от них не зависят |
| L13, L15, L16 → a, b | один банк — одна задача: слепое решение не больше 140 записей на одно ревью |
| L19 → L19a, L19b | правила (движок и сборка набора) отдельно от симуляций; L19a нужна L9b и задаче I2a |
| L20 зависит не от L3 и L4, а от L5a–L12 | в местах теста нет видов устного и письменного счёта |
| L22 зависит ещё и от L20, L21 | дни «Как на тесте» в симуляции повторений; сверка уроков с реестром |

| Задача | Зависит от | Файлы | Параллельно с |
|---|---|---|---|
| L1a идентификаторы, текст, пороги, проект `sim` | — | общие: `engine/types.ts`, `session/steps.ts`, `ui/format.ts`, `vitest.config.ts`, `package.json`, `.github/workflows/ci.yml`; новые: `engine/text.ts` | — |
| L1b рациональные числа и ответы | L1a | новые: `modules/tasks/types.ts`, `rational.ts`, `answer.ts` | L18 |
| L2a каркас, реестр, заготовки | L1b | общий: `numseries/generate.ts`; `tasks/types.ts` (после L1b); новые: `tasks/*`, заготовки видов, `docs/content/review-log.md` | L18 |
| L2b набор проверок генераторов | L2a | новые: `tests/kit/*`, `modules/tasks/kit.test.ts` | L12, L18, L4a |
| L3 «Устный счёт» | L2b | своя заготовка `arith/mental.ts` | все задачи видов, L12–L18 |
| L4a запись в столбик, `ColumnWork` | L2a | своя заготовка `arith/column.ts`; новый `ui/views/ColumnWork.tsx` | то же |
| L4b «Счёт на бумаге» | L2b, L4a | своя заготовка `arith/written.ts` | то же |
| L5a, L5b, L6a, L6b «Проценты и дроби» | L2b | свои заготовки `percent/*.ts` | то же |
| L7a, L7b, L8a, L8b «Задачи» | L2b | свои заготовки `problems/*.ts` | то же |
| L9a ряды: адаптер, разбор, названия, `s_replace` | L2b | своя заготовка `numseries/replace.ts`; новые: `numseries/tasks.ts`, `explain.ts`, `tasks/names.ts` | то же |
| L9b набор рядов | L9a, L18, L19a | `numseries/tasks.ts` (после L9a) | банки, генераторы |
| L10 «Внимание к деталям» | L2b | своя заготовка `details/pairs.ts` | то же |
| L11 силлогизмы и списки слов | L2b | своя заготовка `logic/syllogism.ts`; новый `logic/nouns.ts` | то же |
| L12 каркас банков, линты, малые банки | L2a | своя заготовка `verbal/patterns.ts`; новые: `verbal/*`, `tests/fixtures/banks/*` | генераторы, L18 |
| L13a, L13b, L14a, L15a, L15b, L16a, L16b, L17 банки | L12 | свои заготовки `verbal/banks/*.ts` и свои `*.test.ts` | друг с другом и с генераторами |
| L14b пары слов, вторая половина | L14a | `banks/wordPairs.ts` (после L14a) | то же |
| L18 темп, цель, состояние упражнения | L1a | новые: `engine/logicPace.ts`, `deriveLogic.ts`, `tests/sim/numseries-pace.sim.test.ts` | L1b, L2a, L2b, L12 |
| L19a состав набора, повторения, сборка набора | L18, L11, L12 | новые: `engine/logicSet.ts`, `review.ts`, `modules/tasks/assemble.ts` | генераторы, банки |
| L19b симуляции на «Устном счёте» | L3, L19a | новые: `tests/sim/logic-ladder`, `logic-pace`, `logic-review`, `models/logicLearner.ts` | генераторы, банки |
| L20 «Как на тесте» | L5a–L8b, L9a, L10, L11, L12 | новые: `engine/mockPlan.ts`, `modules/mock/compose.ts` | банки, L4b, L21 |
| L21 уроки | L4a | новый `modules/lessons.ts` | всё, кроме L4a |
| L22 завершение потока | все | общие: `verbal/banks.test.ts`, `tasks/registry.test.ts`, `tests/sim/logic-ladder`, `logic-review`; новый `tests/sim/logic-patterns`; удаляет `tasks/stub.ts` | — |

**Порядок, если задачи идут по одной** (банки начинаются рано: они самая долгая часть; L18 и L19a — рано: их ждут I1 и I2a): L1a → L1b → L2a → L18 → L12 → L2b → L13a → L3 → L11 → L19a → L13b → L19b → L4a → L14a → L4b → L21 → L14b → L9a → L9b → L15a → L10 → L5a → L15b → L5b → L6a → L16a → L6b → L7a → L16b → L7b → L8a → L17 → L8b → L20 → L22.

**Волны при нескольких рабочих копиях:** (0) L1a; (1) L1b ∥ L18; (2) L2a; (3) L2b ∥ L12 ∥ L4a; (4) все задачи видов L3–L11, банки L13a–L17, L21, затем L4b, L19a, L14b; (5) L9b, L19b, L20; (6) L22. Файл `docs/content/review-log.md` общий для L11–L17 и L21: каждая задача правит только свой раздел (заготовку разделов создаёт L2a), поэтому правки сливаются без конфликтов.

## Новые интерфейсы (нет в спеке)

Имена и сигнатуры спеки (§2–§5, §11) используются дословно. Ниже — то, чего спека не определяет или определяет неполно; план потоков U и I выравнивается по этим именам. `LogicDeriveItem`, `SetBoundary`, `composeSeriesSet`, `MockGroup`, поле `substitute`, `mockLevel`, `LESSONS` и имена экспортов малых банков уже совпадают с разделом «Швы с потоком L» плана `2026-11-27-interface-track.md`; `ReviewInput` отличается от него одним добавленным полем `bank`.

```ts
// src/engine/types.ts (L1a) — сверх §2.3
export const SET_SIZE: Readonly<Record<LogicExerciseId, number>>;   // 20, 6, 10, 8, 10, 16, 12, 12, 8 (§2.1)
export const ALL_PATTERN_IDS: readonly PatternId[];                 // 72 вида: списки PATTERN_IDS подряд
export function isLogicExerciseId(m: string): m is LogicExerciseId;
export function isPatternId(p: string): p is PatternId;
export type SeriesRatingKey = FamilyId | 's_replace';               // §10.4 называет тип без файла
export interface FlaggedItem { pattern: PatternId; seed: number; targetD: number; given: string | null; at: string; appVersion: string } // §3.9, файл не назван

// src/engine/text.ts (L1a)
export const NBSP = ' ';
export const MINUS = '−';
/** Целое в русской записи: «−», группы по три через NBSP от 10 000. */
export function ruInt(n: number): string;

// src/modules/tasks/rational.ts (L1b)
export function rat(n: number, d?: number): Rational;               // нормализует знак и НОД; d = 0 или небезопасное целое — RangeError
export function ratAdd(a: Rational, b: Rational): Rational;         // также ratSub, ratMul, ratDiv
export function ratCmp(a: Rational, b: Rational): -1 | 0 | 1;       // перекрёстное умножение в BigInt
export function ratEq(a: Rational, b: Rational): boolean;
export function ratOfDec(digits: number, scale: number): Rational;  // digits / 10^scale
export function decPlaces(r: Rational): number | null;              // число знаков конечной десятичной записи; null — не конечная
/** Русская запись для экрана и текста задания; form по умолчанию: целое → 'integer', конечная дробь → 'decimal', иначе |r| > 1 → 'mixed', иначе 'fraction'. */
export function fmt(r: Rational, form?: AnswerForm, places?: number | null): string;

// src/modules/tasks/answer.ts (L1b) — сверх §2.4
export type HintId = 'syntax' | 'empty' | 'zero_denominator' | 'improper_mixed' | 'form_decimal' | 'form_fraction' | 'form_mixed' | 'reduce' | 'exact' | 'round' | 'thousands' | 'letter';
export const HINT_TEXT: Readonly<Record<HintId, string>>;           // тексты таблицы §2.4.2
export function parseNumber(raw: string, o: { percent: boolean }): ParsedNumber;
/** Второй аргумент обязателен для choice и pick2: текст варианта берётся из prompt (Р6). */
export function showAnswer(spec: AnswerSpec, prompt?: { options: readonly string[]; order: readonly number[] }): string;
export function encodeAnswer(spec: AnswerSpec): string;
export function encodeGiven(spec: AnswerSpec, given: string | null): string | null;
/** Исходные номера вариантов (с нуля) → «#3», «#2+#5» (по возрастанию): в таком виде экран передаёт выбор в checkAnswer. */
export function encodeChoice(indices: readonly number[]): string;

// src/modules/tasks/draft.ts (L2a) — общие заготовки генераторов
export const UNIT_LABELS: readonly string[];                        // 'руб.', 'ч', 'мин', 'с', 'дн.', 'км', 'м', 'см', 'кг', 'г', 'л', 'м³', 'га', '%', 'км/ч', 'м/с' (Р5)
export function numberAnswer(value: Rational, o?: Partial<Pick<Extract<AnswerSpec, { kind: 'number' }>, 'forms' | 'reduced' | 'display' | 'places' | 'unitLabel'>>): AnswerSpec;
/** «Ответ: {showAnswer}.» — без второй точки после «руб.» (Р5). */
export function answerLine(spec: AnswerSpec, prompt?: { options: readonly string[]; order: readonly number[] }): string;
export function textPrompt(text: string, lines?: readonly string[]): Prompt;

// src/modules/tasks/stage.ts, words.ts, select.ts, registry.ts, stub.ts (L2a)
export function pickStage<T extends { d: number }>(stages: readonly T[], targetD: number, rng: Rng): T;   // Р3
export interface Noun { one: string; few: string; many: string }
export function count(n: number | Rational, noun: Noun): string;    // «5 тетрадей», «1,5 часа», «33 1/3 процента»
export const UNITS: Readonly<Record<'hour' | 'minute' | 'second' | 'day' | 'year' | 'ruble' | 'kg' | 'gram' | 'litre' | 'km' | 'metre' | 'cm' | 'percent' | 'sign' | 'part' | 'piece', Noun>>;
export function generateFrom(def: PatternDef, seed: number, targetD: number): TaskItem;   // generateTask = generateFrom(PATTERNS[pattern], …)
export type TaskPatternId = Exclude<PatternId, FamilyId>;
export function patternsOf(exercise: LogicExerciseId | 'mock'): readonly PatternDef[];    // в порядке PATTERN_IDS; у 'numseries' — только s_replace
export function stubPattern(id: TaskPatternId, source: 'generator' | 'bank'): PatternDef;  // временно; удаляет L22
export function isStub(def: PatternDef): boolean;

// src/modules/numseries/tasks.ts, explain.ts, replace.ts; src/modules/tasks/names.ts (L9a, L9b)
export const TRAINING_SERIES_PATTERNS: readonly SeriesRatingKey[];  // [...TRAINING_FAMILIES, 's_replace']
/** Сигнатура спеки `seriesTask(item: TrainingSeriesItem)` не даёт заполнить TaskItem.targetD и не принимает SeriesItem из generateItem (Р17). */
export function seriesTask(item: SeriesItem, targetD: number): TaskItem;
export interface SeriesSetItem { task: TaskItem; timeLimitMs: number; review: 1 | 2 | 3 | null }   // по строению равен SetItem из §11.4
export function composeSeriesSet(i: { size: number; rng: Rng; ratings: ReadonlyMap<SeriesRatingKey, Rating>; pace: number; due: readonly ReviewDue[] }): SeriesSetItem[];
export interface PatternNames { title: string; tipName: string; advice: string }
export const FAMILY_NAMES: Readonly<Partial<Record<FamilyId, PatternNames>>>;   // 11 тренировочных семейств, §2.13
export function explainSeries(family: FamilyId, shown: readonly number[], answer: number): string[];
export const REPLACE_D_MAX = 1350;
export const REPLACE_QUESTION = 'В ряду одно число записано с ошибкой. Какое число должно стоять на его месте?';
/** Названия любого вида для «Подробнее» и совета (§7.4): PATTERNS либо FAMILY_NAMES; отложенное семейство — RangeError. */
export function patternNames(p: PatternId): PatternNames;

// src/engine/logicPace.ts (L18) — сверх §4.2–§4.3
export const PACE_WINDOW = 20;
export const PACE_MIN_ITEMS = 10;
export const PACE_MAX_SERIES = 8;
/** max(itemTimeLimit(targetD, dStruct), min(30 000, round100(30 000 · 2^(−pace/4)))) — §4.3 «Числовые ряды». */
export function seriesLimitMs(targetD: number, dStruct: number, pace: number): number;

// src/engine/deriveLogic.ts (L18) — §4.9 называет типы, не определяет
/** Задание засчитываемой сессии (training, free, logic); exercise — module его блока. Вызывающий передаёт только такие задания. */
export interface LogicDeriveItem { blockId: string; exercise: LogicExerciseId; family: PatternId; difficulty: number; dEff: number | null; correct: boolean; timeMs: number; timeLimitMs: number | null; at: string }
/** Блок набора засчитываемой сессии: module блока — упражнение. */
export interface SetBoundary { blockId: string; exercise: LogicExerciseId; startedAt: string }
export const PATTERN_WINDOW = 12;
export interface PatternStat { n: number; correct: number; sinceLast: number | null }   // §4.4; logicSet.ts реэкспортирует
export function defaultExerciseState(exercise: LogicExerciseId): ExerciseState;        // рейтинг 1000, n 0, темп 0, окно [], null, 0
/** Один набор поверх состояния — единственное правило и для контроллера (I2a), и для полного пересчёта (Р11). */
export function applySet(prev: ExerciseState, seriesRatings: ReadonlyMap<SeriesRatingKey, Rating>, set: SetBoundary, items: readonly LogicDeriveItem[]): { state: ExerciseState; seriesRatings: ReadonlyMap<SeriesRatingKey, Rating> };

// src/engine/review.ts, logicSet.ts (L19a) — §4.6 называет ReviewInput, не определяет
export type ReviewSessionKind = 'logic' | 'free' | 'training' | 'mock' | 'diagnostic';   // совпадёт с SessionKind после I1
/** Задание истории в порядке времени ответа: answered — given_text не NULL; day — localDayNumber(at); modern — answer_text заполнен (0.4.0 и новее); flagged — отмечено «Задание с ошибкой?»; bank — PATTERNS[pattern].source === 'bank' (у семейств рядов — false). */
export interface ReviewInput { pattern: PatternId; seed: number; difficulty: number; correct: boolean; answered: boolean; day: number; kind: ReviewSessionKind; reviewStage: 1 | 2 | 3 | null; modern: boolean; flagged: boolean; bank: boolean }
export const REVIEW_PER_SET = 2;
export const STARVE_AFTER = 40;

// src/modules/tasks/assemble.ts (L19a) — места набора → задания: одна реализация для контроллера и симуляций
export function assembleSet(slots: readonly SetSlot[], o: { blockSeed: number; lastShown: (pattern: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[] }): TaskItem[];

// src/modules/verbal/source.ts, lint.ts, blindSheet.ts; tests/fixtures/banks/index.ts (L12)
export type BankPatternId = 'v_antonym' | 'v_pair' | 'v_odd' | 'v_analogy' | 'pr_pair' | 'pr_two' | 'l_curated' | 'l_wordorder' | 'k_fact';
export interface BankSet { antonyms: readonly AntonymItem[]; wordPairs: readonly WordPairItem[]; oddWords: readonly OddWordItem[]; analogies: readonly AnalogyItem[]; proverbPairs: readonly ProverbPairItem[]; proverbTwos: readonly ProverbTwoItem[]; wordOrder: readonly WordOrderItem[]; knowledge: readonly KnowledgeItem[]; syllogisms: readonly CuratedSyllogism[] }
export const FULL_BANKS: BankSet;
/** Тесты потока L подставляют малые банки; null возвращает полные. Сборка e2e может либо вызвать эту функцию, либо подменить файлы banks/*.ts псевдонимом: файлы малых банков экспортируют те же имена. */
export function setActiveBanks(set: BankSet | null): void;
export function activeBanks(): BankSet;
export function lintBanks(set: BankSet): string[];                  // линты 1–8 §3.7 без минимумов; пустой массив — чисто
export function minimumProblems(set: BankSet, banks?: readonly (keyof BankSet)[]): string[];   // минимумы и распределения §3.2
export function soundAlike(a: string, b: string): boolean;          // Р15
export function blindSheet(bank: keyof BankSet, set: BankSet, o: { from: number; to: number }): string;
export const FIXTURE_BANKS: BankSet;                                // tests/fixtures/banks/index.ts; файлы antonyms.ts … syllogisms.ts там экспортируют ANTONYMS … SYLLOGISMS, как полные банки

// src/engine/mockPlan.ts, src/modules/mock/compose.ts (L20)
export type MockGroup = 'problems' | 'words' | 'proverbs' | 'inference' | 'series' | 'details' | 'knowledge';
export const MOCK_GROUPS: readonly MockGroup[];                     // в порядке «Итого» §5.1; русские названия групп — в wording (I5a)
/** substitute — место «вместо фигур»; patterns[0] — основной вид, остальные — запасные (pick: 'main') либо равноправные семейства (pick: 'uniform'). */
export interface MockSlot { slot: number; group: MockGroup; substitute: boolean; patterns: readonly PatternId[]; pick: 'main' | 'uniform'; targetD: number; options: 2 | 4 | null }
export const MOCK_GOAL = 25;
export function mockSlotNumbers(scale: number): readonly number[];  // 1…50 либо MOCK_E2E_SLOTS при scale < 1
export function mockLimitMs(scale: number): number;                 // 900 000 либо max(60 000, round(900 000 · scale))
export function mockLevel(score: number): 1 | 2 | 3 | 4 | 5;
export function mockLevelOf(score: number, total: number): 1 | 2 | 3 | 4 | 5;   // от round(score · 50 / total)
/** `slots` — номера мест (по умолчанию все 50): сигнатура §5.2 не даёт передать масштаб e2e (Р16). i-е задание — i-е место списка. */
export function buildMock(mockSeed: number, o: { lastShown: (pattern: PatternId) => ReadonlyMap<number, string>; flagged: readonly FlaggedItem[]; slots?: readonly number[] }): TaskItem[];

// src/modules/lessons.ts (L21)
export interface Lesson { id: LessonId; title: string; patterns: readonly PatternId[]; lines: readonly string[]; example: { text: string; column: ColumnLayout | null }; short: string }
export const LESSONS: Readonly<Record<LessonId, Lesson>>;

// src/ui/views/ColumnWork.tsx (L4a): export default function ColumnWork(props: { layout: ColumnLayout }) — один <figure class="column-work"> со встроенным SVG, без внешних стилей (Р18)
```

Только для тестов (не входят в сборку и в покрытие): `tests/kit/patternKit.ts` — `describePattern(id, checks)`, `checkItem(def, item, checks)`, `PatternChecks`; `tests/kit/bigFrac.ts` — дроби на `BigInt` для эталонов.

## Решения планировщика

- **Р1. `SessionKind` в потоке L не меняется** (его и `BLOCK_MODULE_IDS` вводит I1a). Движок потока L не зависит от новых значений: `deriveExerciseStates` получает уже отобранные строки, `review.ts` объявляет свой `ReviewSessionKind`.
- **Р2. Проект `sim`** создаёт L1a: проекты vitest — `unit` (бывший `node`, без `tests/sim`), `jsdom`, `sim` (`tests/sim/**/*.test.ts`, `testTimeout: 120_000`); скрипты: `test` и `test:coverage` — `--project unit --project jsdom`, `test:sim` — `--project sim`; CI получает шаг `npm run test:sim`. Покрытие `engine` и `modules` без симуляций — 100 % (проверено при планировании: 98 файлов тестов, 61 с).
- **Р3. Выбор ступени.** Сначала номинальная D: ближайшая к `targetD`, при равном расстоянии — меньшая. Затем среди ступеней и вариантов таблицы с этой номинальной D — равновероятно от `rng` (`pickStage`). Так варианты `m_fact`, `p_convert` и ступени с одинаковой D не пропадают.
- **Р4. `params`.** Всегда есть `kind: string` — имя формулы, по которой тест пересчитывает ответ, и `stage: number` — номер строки таблицы вида (варианты a–e — 0–4). У текстовых видов ещё `wrap: number` — номер обёртки.
- **Р5. Единица и строка ответа.** `unitLabel` — только несклоняемое сокращение из `UNIT_LABELS` либо `null`: «дней» и «лет» дали бы «3 дней», «2 лет». Дни — «дн.»; возраст, сотки и счётные предметы — `null`. Последняя строка разбора — `answerLine`: «Ответ: 768 руб.» (одна точка), «Ответ: 4 ч.»
- **Р6. `showAnswer(spec, prompt)`.** В `AnswerSpec` вариантов нет текстов, поэтому для `choice` и `pick2` текст берётся из `prompt.options[prompt.order.indexOf(key)]`; без `prompt` — `RangeError`. Буква — сама буква.
- **Р7. Подсказка о виде записи** — по первому значению `forms`, отличному от `'integer'`: `decimal` → `form_decimal`, `fraction` → `form_fraction`, `mixed` → `form_mixed`. Проверка вида записи идёт раньше проверки сократимости. Целое значение в целой записи принимается всегда.
- **Р8. Нумерация строк над вопросом.** Строки `prompt.context` силлогизмов уже содержат «1. », «2. », «3. »; рамка `l_cat` — первая строка без номера. Экран печатает `context` как есть.
- **Р9. `generateTask`** работает только для видов с `source: 'generator'`; для семейства рядов и вида банка — `RangeError` (их строят `seriesTask` и `bankTask`). Файлы видов не импортируют `tasks/select.ts`, `tasks/registry.ts`, `numseries/generate.ts` и `numseries/tasks.ts`: реестр импортирует их сам, обратный импорт даёт цикл.
- **Р10. G1 для конечных таблиц.** Доля различных заданий меряется по виду в целом (`targetD` равномерно из `[dMin; dMax]`), порог 0,95. У видов с конечным набором из таблицы (`m_fact`, `p_twice`, `t_work`, ступень 3 `t_average`, ступень 0 `m_mul`) порог недостижим: задача ставит свой `minDistinct` (не ниже 0,80), объясняет его в комментарии теста и проверяет, что за прогоны встретился каждый элемент таблицы.
- **Р11. Рейтинг и темп набора.** Задания набора по времени ответа: успех = `correct` и (`timeLimitMs === null` или `timeMs ≤ timeLimitMs`); D_eff = `dEff ?? itemEffectiveDifficulty(item)`; `updateRating`. Потом темп: `paceAfterSet(окно, успехи набора, desiredPace(рейтинг после набора, диапазон), PACE_MAX)`; у рядов — желаемый 8 и предел 8. Каждый записанный блок — отдельный набор (после Esc их два). Рейтинг рядов — среднее рейтингов ключей с `n ≥ 10`, без таких — 1000; `n` — сумма по ключам. `meanFamilyRating` лежит в `src/session` и в движке не используется: формула повторена и сверена тестом.
- **Р12. Цепочки повторения.** Ключ: `bank ? pattern + ':' + seed : pattern`. Строки идут в порядке времени ответа (порядок входа). Неверный ответ (`correct === false`, включая «время вышло» и пропуск в наборе) начинает или перезапускает цепочку: `errorDay` — `day` ответа, `done = 0`, `lastReviewDay = null`, `seed` и `difficulty` — этого задания. Не в счёт: `modern === false`; `kind === 'diagnostic'`; `kind === 'mock'` при `answered === false`; `flagged`; виды с `patternOwner === 'mock'`. Верный ответ с `reviewStage !== null` при открытой цепочке: `done + 1`, `lastReviewDay` — день; после третьего цепочка закрыта и в результат не входит. Порядок `dueReviews`: срок, день ошибки, `pattern` (сравнение строк), `seed`.
- **Р13. `composeSet`.** Счётчик «⌈size/3⌉» считает все места набора, включая повторения. Вид, уже взятый повторением, правилом «давно не было» второй раз не берётся. Если исключения (сосед, предел, третий урок) не оставили ни одного вида, они снимаются по одному в порядке: предел, сосед, урок. Место повторения: `targetD = difficulty` цепочки, `seed` — новый от `rng`, `review` — номер повторения, `bankSeed = key !== pattern ? seed цепочки : null`. У обычного места `bankSeed = null`; для вида банка `seed` места — зерно `rng` выбора записи.
- **Р14. Форма R5** (`l_rel`, вывод повторяет утверждение) — не больше одной на набор: это обеспечивает `assembleSet` (второе такое задание порождается заново с зерном `deriveSeed(seed, 'r5:' + k)`), а не генератор.
- **Р15. Банки.** Активный набор банков — модульная переменная (`setActiveBanks`); малые и полные банки независимы. Минимум каждого банка проверяет свой тест рядом с банком; общий тест минимумов включает L22. «Похожи по звучанию» (`soundAlike`): после замены «ё» на «е» общее начало не короче трёх букв либо расстояние Левенштейна не больше двух. Распределение пар пословиц — доли 40 / 30 / 30 % с допуском ± 3 процентных пункта при общем числе не меньше 100. Линт 2 читается буквально: фраза встречается в своём банке один раз.
- **Р16. «Как на тесте».** Вид места выбирает `createRng(deriveSeed(slotSeed, 'pattern'))`: основной с вероятностью 0,6, запасные поровну; без запасных — основной. Запись банка: `pickBankItem` с `rng = createRng(deriveSeed(slotSeed, 'pick'))`, порядок вариантов — `bankTask(pattern, id, slotSeed)`. Число вариантов `k_fact` обеспечивается исключением записей с другим числом вариантов.
- **Р17. Ряды в каркасе.** `TaskItem.targetD` ряда — аргумент порождающей функции: у задания набора — цель Эло, с которой вызван `generateTrainingItem`; у повторения и места теста — D, с которой вызван `generateItem`; у `s_replace` — запрошенная структурная D. Строки разбора рядов не длиннее 120 знаков (перечисление двух рядов в 90 не помещается).
- **Р18. `ColumnWork`** рисует встроенный SVG: клетка 24 px, цифры 20 px шрифтом `var(--font-mono, monospace)`, цвет `currentColor`, черта и уголок 2 px, знак поднят на 12 px; `role="img"`, доступное имя «Запись в столбик: умножение» или «Запись в столбик: деление»; пояснения — абзацы под рисунком. Файлы стилей не меняются.
- **Р19. Пробелы.** В тексте задания между числом и словом — обычный пробел; неразрывный — только внутри групп разрядов и перед единицей в `showAnswer`.
- **Р20. Запись задания.** Выражение, список чисел и моноширинные строки — в `prompt.lines`; слова — в `prompt.text` (у чистого выражения `text = ''`). Правило «предложение не начинается с цифры» относится к `text`, `stem` и строкам `context` после номера.
- **Р21. Обёртки.** Не меньше трёх обёрток (`wrap`) — у всех видов `t_*` и у `p_rest`, `p_direct`, `p_inverse`, `p_rate`, `p_discount`; где спека даёт меньше трёх, исполнитель дописывает свои по определению вида. У видов-формул («Найди {p} % от {N}.») формулировка одна, как в спеке.
- **Р22. `patternStats`** считает `correct` как успех (Р11) по последним 12 заданиям вида; `sinceLast` — число заданий того же упражнения после последнего задания вида.
- **Р23. Пороги симуляций не подбираются.** Если симуляция не проходит: сначала искать ошибку в модели и правилах; если правила спеки дают число вне порога — статус BLOCKED с числами по зёрнам в отчёте (таблицы D правит контролёр, §13.1).
- **Р24. `plural` для целых** не меняется (прежние тесты `steps.test.ts` зелёные без правок); нецелое число — всегда форма `few`.
- **Р25. Подсказка `round`.** Правило спеки «после округления получается ответ» не выполняется на её же примере: «15,385» при ответе 15,38 по правилу «половина — вверх» даёт 15,39. Правило плана: введено больше знаков, чем `places`, и введённое число отличается от ответа не больше чем на половину единицы последнего разряда ответа (0,005 для сотых), граница включена. Тогда «15,385», «15,384», «15,3846» дают `round`, а «15,386» — `wrong`.
- **L-R7 (2026-11-27, решение контролёра) — подсказка `exact`.** Заменяет правило «отличие меньше половины последнего введённого разряда» (§2.4.2, шаг 3 задачи L1b): десятичное приближение числа без конечной десятичной записи даёт `exact` (в `mock` — верно), только если оно не равно нулю, в нём не меньше двух знаков после запятой или не меньше трёх значащих цифр и оно равно истинному значению, округлённому («половина — вверх») или отброшенному до введённого разряда: «33,3», «33,33» при 33 1/3, «0,67», «0,66» при 2/3, «0,14» при 1/7 — подсказка; «0,7» при 2/3, «0,1» при 1/7, «33» при 33 1/3, «0,00» при 1/300 — `wrong` (условие «не ноль» — дополнение 2026-11-27).

## Общие протоколы

### Протокол генератора (задачи L3–L10, L11 в части форм)

1. **Тест** — файл рядом с генератором; на каждый вид один вызов `describePattern(id, checks)` (L2b). Он проверяет G1–G10 из §12.2, по 1000 прогонов на каждую ступень (`checks.stages`), и перебор G9. Исполнитель пишет для вида: `stages` (ступень и `targetD`, при котором она выбирается), `reference` (эталон на каждое `params.kind`, только на `tests/kit/bigFrac.ts`, без импорта генератора и `rational.ts`), `conditions` (диапазоны и условия таблицы вида, единственность), `difficulty` и `limitMs` (формула D и время ступени, записанные в тесте заново по таблице спеки). Сверх этого — по одному примеру с постоянным зерном на каждую ступень: условие, ответ и все строки разбора сверены дословно (так проверяется, что разбор согласован с ответом и с шаблоном спеки).
2. **Генератор** — `build(rng, targetD): TaskDraft | null`: ступень через `pickStage`; кандидат, нарушающий условия, не чинится — `null`; ответ через `numberAnswer`; последняя строка разбора — `answerLine`; числа в тексте — `fmt` и `count`. Определение вида (`title`, `tipName`, `advice`, `lesson`, `dMin`, `dMax`) — дословно из спеки (§2.13 и раздел вида).
3. **Листинг** — `LIST=1 npx vitest run <файл теста> --project unit` печатает по 10 заданий на каждую ступень: условие, ответ, D, время, разбор. Исполнитель читает его сам (согласование слов, правдоподобие чисел, один ясный вопрос) и вставляет в отчёт целиком. В репозиторий листинг не попадает.
4. **Проверяющий** читает листинг как пользователь, пересчитывает вручную или черновым скриптом вне репозитория не меньше трёх заданий на вид, сверяет тексты `title`, `tipName`, `advice` и шаблоны разбора со спекой, отвечает на вопросы «соответствует ли определению вида» и «свой ли это текст».

### Протокол банка (§3.5; задачи L12 — малые банки, L13a–L17)

**Исполнитель:**
1. Читает §3.4 (общие правила и строку своего банка), §3.2, §3.7, строку вида в §3.1. Записи придумывает сам; опубликованные формы и сборники не открывает.
2. Пишет тест минимума рядом с банком (`banks/<bank>.test.ts`): `expect(minimumProblems({ ...EMPTY, <bank>: BANK }, ['<bank>'])).toEqual([])` — на пустой заготовке он падает.
3. Составляет записи пакетами не больше 40; `id` — подряд с 1, после удаления не переиспользуется. После каждого пакета — `npx vitest run src/modules/verbal --project unit`.
4. Для каждого пакета печатает слепой лист: `BLIND=<bank>:<from>-<to> npx vitest run src/modules/verbal/blindSheet.test.ts --project unit` — записи без `key` и `why`, варианты перемешаны; сохраняет рядом с отчётом (не в репозиторий) и называет пути в отчёте.
5. **Сдаёт:** файл банка с числом записей не меньше целевого; зелёные линты и тест минимума; таблицу самопроверки по пакетам (id · метка `d` · ключ · признак или ловушка одной фразой · «второй ответ искал — нет»); счётчики по `d`, ключам и отношениям; строку «Опубликованные формы тестов при работе не открывались.»; заготовку записи в своём разделе `docs/content/review-log.md` (дата, банк, сдано).

**Проверяющий** (режим «только чтение»):
1. **До того как открыть диф и файл банка** решает по слепым листам все записи и записывает ответы (id → ответ) в свой отчёт.
2. Сверяет с ключами: каждое несовпадение — «удалить». Единственное исключение — собственная описка: запись помечается «описка проверяющего», контролёр отдаёт её третьему исполнителю вслепую; запись остаётся, только если он получил ключ автора.
3. Читает оставшиеся записи с ключами и `why`: помечает спорные, слишком редкие слова, второй допустимый ответ, нарушения строки банка из §3.4, `why`, повторяющее ключ, имена и названия. Для «лишнего слова» ищет другое деление 4 + 1 в каждой записи и пишет, что искал.
4. Проверяет счётчики, линты, строку о формах. Итог — таблица: id, ответ проверяющего, ключ, причина; число записей к удалению.

**Круг правок:** исполнитель удаляет названные записи (спорная запись не исправляется; править можно только опечатку, не затрагивающую ключ), при числе ниже минимума пишет новый пакет — он проходит слепое решение заново. В `docs/content/review-log.md` дописывает: сколько сдано, сколько удалено и по каким причинам (без имён), две строки о том, что формы не открывались (автор и проверяющий). Коммит `fix(banks): …`.

### Протокол симуляции (L18, L19b, L22)

Модели учеников — в `tests/sim/models/`; правила — только из кода приложения: `composeSet`, `assembleSet`, `generateTask`, `taskLimitMs`, `taskEffectiveDifficulty`, `deriveExerciseStates`, `patternStats`, `reviewChains`, `dueReviews`, `paceAfterSet`, `seriesLimitMs`, `generateTrainingItem`. Копий формул в симуляции нет. Зёрна 1–10. Время ожидания — 120 с на тест (проект `sim`); если тест локально идёт дольше 60 с, он делится по упражнениям. Пороги — из §4.10, не подбираются (Р23). Прежние симуляции не меняются.

---

### Task L1a: идентификаторы, текстовые функции, пороги покрытия, проект `sim`

**Files:**
- Modify: `src/engine/types.ts`, `src/session/steps.ts` (только: `plural` становится реэкспортом и импортом из `../engine/text`), `src/ui/format.ts` (только: `noBreakUnits` — реэкспорт), `vitest.config.ts`, `package.json` (только `scripts`), `.github/workflows/ci.yml` (шаг `npm run test:sim` после `test:coverage`)
- Create: `src/engine/text.ts`, `src/engine/text.test.ts`, `src/engine/types.test.ts`

**Interfaces:**
- Consumes: —
- Produces: дословно блок §2.3 (`LOGIC_EXERCISE_IDS`, `LogicExerciseId`, `ExerciseId`, `BlockModuleId`, `isModuleId`, `NUMERIC_EXERCISES`, `VERBAL_EXERCISES`, `PATTERN_IDS`, `PatternId`, `patternOwner`, `LESSON_IDS`, `LessonId`); из «Новых интерфейсов»: `SET_SIZE`, `ALL_PATTERN_IDS`, `isLogicExerciseId`, `isPatternId`, `SeriesRatingKey`, `FlaggedItem`; `plural`, `noBreakUnits`, `NBSP`, `MINUS`, `ruInt` в `engine/text.ts`. `FamilyId`, `ModuleId`, `MODULE_IDS`, `SessionKind` не меняются; `SessionKind` и `BLOCK_MODULE_IDS` — задача I1a (Р1).

**Spec:** §2.1 (таблица размеров наборов), §2.3, §2.6 п. 1 (правило `plural` для нецелых), §3.9 (`FlaggedItem`), §12.1 (пороги и проект `sim`), §11.3 (строки `vitest.config.ts`, `steps.ts`, `format.ts`).

- [ ] **Step 1: Write the failing test.**
  - `types.test.ts`: `LOGIC_EXERCISE_IDS` — девять значений в порядке §2.3; длины списков `PATTERN_IDS`: 6, 5, 15, 17, 15, 4, 2, 5, 2, 1; `ALL_PATTERN_IDS` — 72 разных значения, из них 14 — семейства рядов; `patternOwner('arith') === 'numseries'`, `patternOwner('s_replace') === 'numseries'`, `patternOwner('k_fact') === 'mock'`, для каждого вида владелец — ключ его списка; `isModuleId('numseries')` и `isLogicExerciseId('numseries')` истинны, `isModuleId('mental')` ложно; `SET_SIZE` равен `{ mental: 20, written: 6, percent: 10, problems: 8, numseries: 10, words: 16, proverbs: 12, inference: 12, details: 8 }`; `LESSON_IDS` — 12; проверка типа: `const p: PatternId = 'arith' satisfies FamilyId`.
  - `text.test.ts`: `plural` для 1, 2, 5, 11, 21, 22, 25, 111, 112 — как прежде; для 1.5, 2.5, 0.5, 100 / 3 — форма `few` («1,5 дюжины», «2,5 часа», «33 1/3 процента»); `ruInt(9999) === '9999'`, `ruInt(10000) === '10 000'`, `ruInt(-12500) === '−12 500'`, `ruInt(1234567) === '1 234 567'`; `noBreakUnits` — три примера из `src/ui/format.test.ts`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/engine/types.test.ts src/engine/text.test.ts` → FAIL: модуль `./text` не найден, экспортов нет.
- [ ] **Step 3: Implement.** Идентификаторы — копией блока §2.3; `patternOwner` — по таблице, построенной из `PATTERN_IDS`. `plural` и `noBreakUnits` переносятся без изменения логики, `plural` получает первую ветку для нецелых. `vitest.config.ts`: `thresholds: { lines: 95, branches: 95, functions: 95, statements: 95, 'src/engine/**': { lines: 100, branches: 100, functions: 100, statements: 100 }, 'src/modules/**': { lines: 100, branches: 100, functions: 100, statements: 100 } }`; проекты и скрипты — по Р2.
- [ ] **Step 4: Run tests / gate.** `npm run lint && npm run typecheck && npm run test:coverage && npm run test:sim` → зелёно; `test:coverage` больше не запускает `tests/sim` (98 файлов тестов плюс два новых), покрытие 100 %; `test:sim` проходит 14 прежних файлов; `git diff --stat` не содержит файлов `src/session` и `src/ui`, кроме двух названных, и в них изменены только строки `plural` и `noBreakUnits`.
- [ ] **Step 5: Commit.** `feat(tasks): exercise and pattern ids, text helpers, coverage gate at 100, sim project`

---

### Task L1b: рациональные числа, разбор и проверка ответов

**Files:**
- Create: `src/modules/tasks/types.ts` (только `AnswerForm`, `Rational`, `AnswerSpec` — дословно из §2.2), `src/modules/tasks/rational.ts`, `rational.test.ts`, `src/modules/tasks/answer.ts`, `answer.test.ts`

**Interfaces:**
- Consumes: `NBSP`, `MINUS`, `ruInt` (L1a); `ALPHABET`, `letterPosition` из `src/modules/numseries/letters.ts`.
- Produces: `rat`, `ratAdd`, `ratSub`, `ratMul`, `ratDiv`, `ratCmp`, `ratEq`, `ratOfDec`, `decPlaces`, `fmt`; `ParsedNumber`, `parseNumber`, `Check`, `checkAnswer(spec, given, mode)`, `HintId`, `HINT_TEXT`, `showAnswer`, `encodeAnswer`, `encodeGiven`, `encodeChoice` — сигнатуры из §2.4 и «Новых интерфейсов».

**Spec:** §2.4.1–§2.4.4 целиком (нормализация, грамматика, таблица проверки, таблица подсказок, таблица видов записи, показ и запись), §12.2 абзац «Ответы», решения Р6, Р7, Р25.

- [ ] **Step 1: Write the failing test.**
  - `rational.test.ts`: `rat(2, 4)` → `{ n: 1, d: 2 }`, `rat(3, -6)` → `{ n: -1, d: 2 }`, `rat(1, 0)` — `RangeError`; свойства (1000 прогонов): четыре действия совпадают с эталоном на `BigInt`; `decPlaces(rat(3, 8)) === 3`, `decPlaces(rat(1, 3)) === null`, `decPlaces(rat(7)) === 0`; `fmt`: `rat(-3)` → «−3», `rat(5, 2)` → «2,5», `rat(3, 4)`, `'fraction'` → «3/4», `rat(7, 4)`, `'mixed'` → «1 3/4», `rat(100, 3)` → «33 1/3», `rat(12500)` → «12 500» с NBSP, `rat(1429, 100)`, `'decimal'`, `2` → «14,29», `rat(15)`, `'decimal'`, `2` → «15,00».
  - `answer.test.ts`, грамматика — таблица «принимается»: «12», «007», «-3» и каждый из семи знаков тире §2.4.1, «2,5», «2.5», «3,0» (вид `decimal`), «2/5», «2 / 5», «2/4» (`reduced: false`), «1 3/4», «−1 3/4» (значение −7/4), «12 500» (целое), «1 234 567», «½», «1⅔» (смешанное 5/3), «50 %» и «50%» при `percent: true`, неразрывный и узкий пробелы; таблица «отвергается» с причиной: «» и «   » — `empty`; «+5», «,5», «5,», «12 50», «1 2 3/4», «1/2/3», «abc», «50%» при `percent: false`, 17 знаков, 13 цифр — `syntax`; «3/0» — `zero_denominator`; «1 7/4» — `improper_mixed`.
  - Свойство: `parseNumber(encodeAnswer(spec))` возвращает значение `spec` — для целых, десятичных, дробей и смешанных, по 1000 прогонов.
  - `checkAnswer`, каждая клетка таблицы §2.4.2 в обоих режимах: `null` → `wrong`; нечитаемая запись → подсказка по причине; ответ 100/3: «33,3» и «33,33» — `exact` в тренировке и `correct` в `mock`, «33,4» — `wrong`; ответ 15,38 с `places: 2`: «15,385», «15,384», «15,3846» — `round` / `correct`, «15,386» и «15,39» — `wrong` (Р25); ответ 1500: «1.500» — `thousands` / `correct`, «1500» и «1 500» — `correct`; ответ 1,5: «1.500» — `correct`; `forms: ['fraction']`, `reduced: true`, значение 3/8: «0,375» — `form_fraction` / `correct`, «6/16» — `reduce` / `correct`, «3/8» — `correct`; `forms: ['integer', 'decimal']`: «3/8» — `form_decimal`; `forms: ['integer', 'mixed']`, значение 7/4: «7/4» — `form_mixed`, «1 6/8» — `reduce`; вид по умолчанию, значение 1/2: «0,5», «1/2», «2/4», «0,50» — `correct`; `choice` с ключом 2: «#3» — `correct`, «#1» — `wrong`; `pick2` с ключом `[1, 4]`: «#2+#5» и «#5+#2» — `correct`, «#2+#4» — `wrong`; `letter` с позицией 5: «Д» и «д» — `correct`, «Г» — `wrong`, «5» — подсказка `letter`.
  - `HINT_TEXT` — 12 строк таблицы §2.4.2 дословно. `showAnswer`: «−3», «2,5», «3/4», «1 3/4», «12 500», «14,29» при `places: 2`, «4 ч», «768 руб.», «25 %» (единица через NBSP), текст варианта и «{a} и {b}» с `prompt`, без `prompt` — `RangeError`, буква «Д». `encodeAnswer`: «-3», «2,5», «3/4», «1 3/4», «15,38», «#3», «#2+#5», «Д». `encodeGiven`: нормализованная строка числа, «#3» как есть, `null` → `null`. `encodeChoice([4, 1]) === '#2+#5'`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/tasks` → FAIL: модули не найдены.
- [ ] **Step 3: Implement.** Разбор — по порядку §2.4.1: нормализация, затем смешанное → дробь → десятичное → целое. `checkAnswer` — порядок: `null`; варианты и буква; разбор числа; при равном значении — вид записи, затем сократимость (Р7); при неравном — `thousands` (нормализованная строка вида «d.ddd» или «dd.ddd»), `round` (по Р25), `exact` (десятичная запись, `decPlaces(value) === null`, отличие меньше половины последнего введённого разряда), иначе `wrong`. Сравнения — `ratCmp`.
- [ ] **Step 4: Run tests / gate.** `npm run lint && npm run typecheck && npm run test:coverage` → зелёно, покрытие 100 %.
- [ ] **Step 5: Commit.** `feat(tasks): rational numbers, answer parsing and checking`

---

### Task L2a: каркас заданий, выбор кандидата, реестр и заготовки

**Files:**
- Modify: `src/modules/tasks/types.ts` (добавить `Prompt`, `TaskItem`, `TaskDraft`, `PatternDef` — дословно из §2.2), `src/modules/numseries/generate.ts` (`selectCandidate` и `DWindow` уезжают в `tasks/select.ts`; остаётся `export { selectCandidate, type DWindow } from '../tasks/select'`)
- Create: `src/modules/tasks/select.ts`, `select.test.ts`, `stage.ts`, `stage.test.ts`, `words.ts`, `words.test.ts`, `draft.ts`, `draft.test.ts`, `stub.ts`, `stub.test.ts`, `registry.ts`, `registry.test.ts`
- Create (заготовки, каждая — `export const DEFS = { <id>: stubPattern('<id>', '<source>'), … } satisfies Record<…, PatternDef>`): `src/modules/arith/mental.ts` (m_*), `arith/written.ts` (w_*), `percent/basic.ts` (p_of, p_whole, p_what, p_change), `percent/price.ts` (p_discount, p_reverse, p_twice, p_rest), `percent/fractions.ts` (p_smallest, p_fracadd, p_fracmul, p_convert), `percent/proportion.ts` (p_direct, p_inverse, p_rate), `problems/price.ts` (t_price, t_profitcount, t_margin, t_profitpct), `problems/motion.ts` (t_motion, t_towards, t_chase, t_river), `problems/work.ts` (t_work), `problems/parts.ts` (t_parts, t_split), `problems/age.ts`, `problems/average.ts`, `problems/mixture.ts`, `problems/units.ts`, `problems/twocond.ts` (t_twocond, t_peritem), `numseries/replace.ts` (s_replace), `details/pairs.ts` (d_*), `logic/syllogism.ts` (l_cat, l_order, l_rel), `verbal/patterns.ts` (девять видов банков, `source: 'bank'`)
- Create: `src/modules/arith/column.ts` (типы §2.5 дословно; `longMultiplication` и `longDivision` бросают `Error('не реализовано')`), `arith/column.test.ts` (проверяет, что бросают), `docs/content/review-log.md` (заголовок и пустые разделы: «Малые банки», «Антонимы», «Лишнее слово», «Пары слов», «Аналогии», «Общие вопросы», «Пары пословиц», «Найди две», «Порядок слов», «Авторские силлогизмы», «Списки слов силлогизмов», «Уроки»; в каждом — строка-шапка таблицы «дата · сдано · удалено · причины»)

**Interfaces:**
- Consumes: всё из L1a и L1b; `createRng`, `deriveSeed`, `Rng`.
- Produces: типы §2.2; `TASK_WINDOW`, `generateTask(pattern, seed, targetD)`, `generateFrom`, `selectCandidate`, `DWindow`; `PATTERNS: Readonly<Record<TaskPatternId, PatternDef>>`, `patternsOf`, `TaskPatternId`; `pickStage`; `Noun`, `count`, `UNITS`; `UNIT_LABELS`, `numberAnswer`, `answerLine`, `textPrompt`; `stubPattern`, `isStub`; типы `CellRole`, `ColumnCell`, `ColumnRule`, `ColumnCorner`, `ColumnLayout`, `Dec`.

**Spec:** §2.2 (типы и абзац «Детерминизм»), §2.3 (последний абзац), §2.5 (только блок типов), §2.6 (правила 1–8), §12.2 (строка «Реестр»), §13.2 (абзац «Заготовки»), решения Р3, Р4, Р5, Р9, Р19, Р20.

- [ ] **Step 1: Write the failing test.**
  - `select.test.ts`: `TASK_WINDOW` равен `{ below: 150, above: 50 }`; `generateFrom` с поддельным видом: два вызова дают равные объекты; первая попытка получает `createRng(deriveSeed(seed, 'attempt:0'))` (поддельный `build` возвращает первое `rng.next()` в `params`); `null`-кандидаты пропускаются; берётся первый кандидат с D в `[targetD − 150; targetD + 50]`, иначе ближайший из первых 200 (ранний при равенстве); поля `id === pattern + ':' + seed`, `exercise`, `pattern`, `seed`, `targetD` заполнены; `generateTask('arith', 1, 1000)` и `generateTask('v_antonym', 1, 1000)` — `RangeError`; `targetD = NaN` — `RangeError`; `selectCandidate`, импортированный из `numseries/generate`, — та же функция.
  - `stage.test.ts`: ступени с D 700, 760, 850 при цели 730 → 700 (равное расстояние — меньшая), при 731 → 760; две ступени с D 1350 на 200 зёрнах выпадают обе.
  - `words.test.ts`: `count(1, UNITS.hour)` → «1 час», 2 → «2 часа», 5 → «5 часов», 21 → «21 час», 1.5 → «1,5 часа», `rat(100, 3)` с `UNITS.percent` → «33 1/3 процента», 12500 с `UNITS.ruble` → «12 500 рублей».
  - `draft.test.ts`: `numberAnswer(rat(5, 2))` — `forms` четыре вида, `reduced: false`, `display: 'decimal'`, `places: null`, `unitLabel: null`; `display` по умолчанию: целое — `integer`, 7/4 — `mixed`, 3/4 — `fraction`; `answerLine` → «Ответ: 2,5.», с `unitLabel: 'руб.'` → «Ответ: 768 руб.», с «ч» → «Ответ: 4 ч.»; `unitLabel` вне `UNIT_LABELS` — `RangeError`.
  - `registry.test.ts`: ключи `PATTERNS` — 58 видов (`ALL_PATTERN_IDS` без 14 семейств); `def.id` равен ключу, `def.exercise === patternOwner(id)`; у генератора `build` — функция, у банка — `null`; `patternsOf('mental')` — шесть видов в порядке `PATTERN_IDS`, `patternsOf('numseries')` — один `s_replace`; у каждой заготовки `isStub` истинно, а `build` генератора бросает «не реализовано»; для не-заготовок (пока их нет): `title`, `tipName`, `advice` не пусты, `advice` не длиннее 100 знаков и кончается точкой, «Чаще всего ошибался в заданиях {tipName}. {advice}» не длиннее 180, `dMin ≤ dMax`, обе кратны 10, `lesson` — из `LESSON_IDS` или `null` (у `k_fact` `tipName` и `advice` пусты).
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/tasks src/modules/arith` → FAIL: модулей нет.
- [ ] **Step 3: Implement.** `selectCandidate` переносится без изменения логики и значений по умолчанию (`ANY_NEAR` ± 150); `generate.ts` импортирует его обратно. Реестр: `PATTERNS = { ...MENTAL, ...WRITTEN, … }` с аннотацией типа — компилятор требует запись на каждый новый id. `stubPattern` даёт пустые `title`, `tipName`, `advice`, `dMin = dMax = 0`, `lesson: null`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; `git diff` по `src/modules/numseries/generate.test.ts` и `src/session/__snapshots__/blocks.test.ts.snap` пуст; `npm run test:sim` зелёный (перенос `selectCandidate` не изменил ряды).
- [ ] **Step 5: Commit.** `feat(tasks): task framework — types, candidate selection, registry with stubs`

---

### Task L2b: набор проверок генераторов и листинг

**Files:**
- Create: `tests/kit/patternKit.ts`, `tests/kit/bigFrac.ts`, `src/modules/tasks/kit.test.ts`

**Interfaces:**
- Consumes: `PATTERNS`, `generateTask`, `generateFrom`, `TASK_WINDOW` (L2a); `checkAnswer`, `encodeAnswer`, `showAnswer`, `parseNumber` (L1b); `answerLine`, `UNIT_LABELS` (L2a).
- Produces (только для тестов):
  ```ts
  export type Params = TaskItem['params'];
  export type Expected = Frac | { key: number } | { pair: readonly [number, number] } | { letter: number };
  export interface PatternChecks {
    stages: ReadonlyArray<{ stage: number; target: number }>;
    reference: Readonly<Record<string, (p: Params) => Expected>>;
    conditions: (item: TaskItem) => void;
    difficulty: (p: Params) => number;
    limitMs: (p: Params) => number;
    minDistinct?: number;            // по умолчанию 0,95 (Р10)
    solutionLines?: readonly [number, number];   // по умолчанию [2, 4]
  }
  export function checkItem(def: PatternDef, item: TaskItem, checks: PatternChecks): void;   // G2–G8 для одного задания
  export function describePattern(id: TaskPatternId, checks: PatternChecks): void;          // G1–G10, ступени, листинг
  // bigFrac.ts: frac(n, d?), fAdd, fSub, fMul, fDiv, fEq, fCmp — на BigInt
  ```

**Spec:** §12.2 таблица G1–G10 дословно; §2.6 п. 3, 4, 8; решения Р4, Р5, Р10, Р20.

- [ ] **Step 1: Write the failing test.** `kit.test.ts` с поддельным видом «сумма двух чисел»: `checkItem` проходит на верном задании и бросает на каждом из испорченных: ответ на 1 больше (G2); D не по формуле и не кратна 10 (G4); последняя строка разбора не равна `answerLine` (G6); строка разбора длиннее 90 знаков (G6); текст начинается с цифры, содержит двойной пробел, «undefined», пробел перед запятой (G7); `unitLabel` не из `UNIT_LABELS`; `params` без `kind` или `stage`. `bigFrac`: `fAdd(frac(1, 2), frac(1, 3))` равно `frac(5, 6)`, деление на ноль — ошибка.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/tasks/kit.test.ts` → FAIL: `tests/kit/patternKit` не найден.
- [ ] **Step 3: Implement.** `describePattern` регистрирует тесты (каждому `{ timeout: 60_000 }`): G1 — равенство двух вызовов и доля различных пар по 1000 парам зёрен при `targetD` из `[dMin; dMax]`; для каждой ступени 1000 зёрен при её `target`: `checkItem` на каждом задании и проверка, что ступень встретилась; все ключи `reference` встретились; G4, выбор — тест сам перебирает попытки `def.build(createRng(deriveSeed(seed, 'attempt:' + i)), targetD)` и сравнивает с выбранным; G9 — для 25 целей и 40 зёрен есть принятый кандидат среди первых 200 попыток; G10 — названия (кроме `k_fact`). При `process.env.LIST` дополнительно регистрируется тест, печатающий листинг: по 10 заданий каждой ступени в виде «[вид · ступень · D · время] условие → ответ ｜ разбор». Эталон сравнивается с `answer.value` перекрёстным умножением в `BigInt`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; `LIST=1 npx vitest run src/modules/tasks/kit.test.ts --project unit` печатает листинг поддельного вида.
- [ ] **Step 5: Commit.** `test(tasks): pattern test kit for G1–G10 and the per-stage listing`

---

### Task L3: «Устный счёт» — шесть видов

**Files:**
- Modify: `src/modules/arith/mental.ts` (заготовка → виды `m_addsub`, `m_mul`, `m_div`, `m_chain`, `m_fact`, `m_fracof`)
- Create: `src/modules/arith/mental.test.ts`

**Interfaces:**
- Consumes: `PatternDef`, `TaskDraft`, `pickStage`, `numberAnswer`, `answerLine`, `textPrompt`, `fmt`, `rat*`, `describePattern`.
- Produces: `export const DEFS` — шесть определений; `exercise: 'mental'`; `lesson: 'chain'` у `m_chain`, у остальных `null`.

**Spec:** §2.7 целиком (шесть таблиц, надбавки, `dMin` и `dMax`, шаблоны разбора), §2.13 строки `m_*`, §2.4.3 строки `m_fact`, «Протокол генератора».

- [ ] **Step 1: Write the failing test.** Шесть `describePattern`. Эталоны по `kind`: сложение, вычитание, умножение, деление (в дробях), цепочка (свёртка слева направо по `params.ops`), пять вариантов `m_fact`, дробь от числа. `conditions`, сверх диапазонов таблиц: `m_addsub` — ступень 1 без перехода через десяток, ступень 2 с переходом в единицах, при вычитании a > b, надбавка +40 ровно при двух и больше переходах на ступенях 3, 4, 7, D ступени 5 — 980 / 1060 / 1140 по a, ступени 6 — 1120 / 1180 по k; `m_mul` — условия ступеней 3, 4, 5, ответ не длиннее трёх знаков; `m_div` — частное целое либо конечная дробь не длиннее трёх знаков, на ступени 6 a < 100; `m_chain` — все промежуточные значения целые в [0; 100], нет двух обратных действий подряд с одним числом, нет умножения нуля, число действий × и : по таблице, надбавка +60 тогда и только тогда, когда счёт по школьному порядку действий даёт другое число; `m_fact` — наборы вариантов a–e равны таблице (тест перечисляет их заново), `forms` по §2.4.3, у варианта b `unitLabel: '%'`; `m_fracof` — НОД(k, n) = 1, N кратно n. `minDistinct` для `m_fact` и ступени 0 `m_mul` — по Р10.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/arith/mental.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Выражение — в `prompt.lines`, у `m_chain` `text` — «Считай по порядку, слева направо.», у словесных вариантов `m_fact` вопрос целиком в `text` (Р20). Десятичные числа печатаются без лишних нулей. Ответ варианта b `m_fact` для 1/3 — 100/3 с `display: 'mixed'`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг `LIST=1 npx vitest run src/modules/arith/mental.test.ts --project unit` прочитан и вложен в отчёт.
- [ ] **Step 5: Commit.** `feat(arith): mental arithmetic — six patterns`

---

### Task L4a: запись в столбик и компонент `ColumnWork`

**Files:**
- Modify: `src/modules/arith/column.ts` (заготовка → `longMultiplication`, `longDivision`), `src/modules/arith/column.test.ts` (заменить тест заготовки)
- Create: `src/ui/views/ColumnWork.tsx`, `src/ui/views/ColumnWork.test.tsx`

**Interfaces:**
- Consumes: типы `ColumnLayout`, `ColumnCell`, `ColumnRule`, `ColumnCorner`, `Dec` (L2a); `plural`.
- Produces: `longMultiplication(a: Dec, b: Dec): ColumnLayout`; `longDivision(dividend: Dec, divisor: Dec, o: { places: number | null }): ColumnLayout`; `export default function ColumnWork(props: { layout: ColumnLayout })`.

**Spec:** §2.5 целиком (абзацы «Умножение» и «Деление» — правила расстановки клеток и точные тексты пояснений), §12.2 абзац «Запись в столбик», §9.5 строка `ColumnWork`, решение Р18.

- [ ] **Step 1: Write the failing test.**
  - Примеры с прочтением строк записи: 406 × 37 (строки «406», «× 37», «2842», «+ 1218» со сдвигом на разряд, «15022»; две черты); 67 × 8 (одно неполное произведение — оно и есть итог, знака «+» нет); 7,36 × 14 = 103,04 (запятая после третьей цифры итога, пояснение «В множителях вместе 2 знака после запятой — столько же отделяем в ответе.»); множитель с нулём внутри (305): строки для цифры 0 нет; 2484 : 23 = 108 (после первой цифры частного снесённое 18 меньше делителя — в частном 0, строки вычитания нет); 3 : 8 = 0,375; 2,4 : 8 = 0,3; 0,24 : 8 = 0,03; 1,26 : 0,035 = 36 с пояснением «Перенеси запятую в обоих числах на 3 знака вправо: 1260 : 35.»; 200 : 13 при `places: 2` — частное в записи «15,384», пояснение «Следующая цифра — 4: округляем до сотых — 15,38.»
  - Свойства (по 1000 прогонов на множителях и делимых из диапазонов `w_*` §2.8): клетки в пределах `rows × cols` и не накладываются; из строк 0–1 читаются исходные числа; каждое неполное произведение равно множителю на цифру со сдвигом, их сумма равна итогу; число знаков после запятой в итоге равно `a.scale + b.scale`; в делении каждое вычитаемое равно цифре частного на делитель, каждый остаток меньше делителя, частное × делитель + остаток = делимое; при целой части делимого меньше делителя частное начинается с «0,» и число нулей после запятой верное; минус стоит в строке вычитаемого, в столбце левее его первой цифры, роль `sign`; уголок — только строки 0–1.
  - `ColumnWork.test.tsx`: число элементов `<text>` равно числу клеток; число линий равно числу черт плюс уголок; клетка `sign` поднята на 12 px; запятая нарисована у клеток с `comma`; `role="img"` и доступное имя по `layout.kind`; пояснения — абзацы.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/arith/column.test.ts src/ui/views/ColumnWork.test.tsx` → FAIL: «не реализовано», компонента нет.
- [ ] **Step 3: Implement.** Вся арифметика — в целых (`digits`, `scale`), без чисел с плавающей точкой. Деление: один проход «неполное делимое → цифра частного → вычитаемое → остаток → снос»; ветка «0,» в начале частного и ветка `places` — по тексту §2.5. `ColumnWork` — без состояния и без внешних стилей.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно. В отчёт — текстовая распечатка шести записей из примеров (строки клеток), чтобы проверяющий прочитал их глазами.
- [ ] **Step 5: Commit.** `feat(arith): column layouts for long multiplication and division, ColumnWork`

---

### Task L4b: «Счёт на бумаге» — пять видов

**Files:**
- Modify: `src/modules/arith/written.ts` (заготовка → `w_mul`, `w_muldec`, `w_div`, `w_divdec`, `w_mixed`)
- Create: `src/modules/arith/written.test.ts`

**Interfaces:**
- Consumes: `longMultiplication`, `longDivision`, `Dec` (L4a); каркас L2a; `describePattern`.
- Produces: `DEFS` — пять определений, `exercise: 'written'`; уроки: `long_multiplication` (`w_mul`, `w_muldec`), `long_division` (`w_div`, `w_divdec`), `fraction_division` (`w_mixed`).

**Spec:** §2.8 целиком, §2.5 (текст пометки об округлении), §2.13 строки `w_*`, §2.4.3 последняя строка, «Протокол генератора».

- [ ] **Step 1: Write the failing test.** Пять `describePattern`. Эталоны: произведение, частное, частное с округлением «половина — вверх» до сотых, действия со смешанными числами. `conditions`: ни один множитель не оканчивается на 0; надбавка +40 у `w_mul`, если внутри a есть цифра 0; у `w_div` делитель не кратен 10, на ступени 1 в частном есть цифра 0, надбавка +40 на ступенях 2–4 при нуле в частном; `w_muldec` — x и y не кратны 10, в ответе не больше трёх знаков; `w_divdec` — на ступенях 0–3 частное конечное, на ступени 4 бесконечное, `places: 2`, `forms: ['integer', 'decimal']`, вторая строка разбора равна пометке записи в столбик; `w_mixed` — на ступени 2 m₁ — смешанное число со знаменателем не больше 8, на ступени 3 произведение целое или смешанное со знаменателем не больше 12. Для четырёх видов с записью: `item.column` равен результату `longMultiplication` или `longDivision` от чисел `params`, а число, прочитанное из итоговой строки записи, равно ответу; у `w_mixed` `column === null`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/arith/written.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Текст — «Вычисли на бумаге:», выражение — в `lines`; на ступени 4 `w_divdec` — «Вычисли на бумаге. Округли до сотых:». Смешанные числа печатаются «1 4/5»; ответ `w_mixed` — целое или смешанное, вид записи по умолчанию.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(arith): written arithmetic — five patterns with column work`

---

### Task L5a: проценты — `p_of`, `p_whole`, `p_what`, `p_change`

**Files:**
- Modify: `src/modules/percent/basic.ts` (заготовка → четыре вида)
- Create: `src/modules/percent/basic.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS` — четыре определения, `exercise: 'percent'`; уроки: `reverse_percent` (`p_whole`), `percent_change` (`p_what`, `p_change`).

**Spec:** §2.9 от начала до `p_change` включительно, §2.13 строки этих видов, «Протокол генератора».

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. Эталоны: p % от N; число по проценту; A от B в процентах; изменение в процентах (ступень 0 — от X, ступень 1 — «больше, чем» от B и «меньше, чем» от A). `conditions`: кратности N и W по таблицам (ответ целый); у `p_what` A ≠ B, на ступени 1 p — кратные 5 от 5 до 95, кроме 10, 20, 25, 50, 75; `unitLabel: '%'` у `p_what` и `p_change`; у `p_whole` на ступени 2 примерно половина заданий — в одной из трёх обёрток («км», «л», `null` для страниц); у `p_change` на ступени 1 пары (p; q) равны списку спеки, ответ q может быть 37,5, 33 1/3, 16 2/3. Диапазон `p_what` по правилу 5 §2.6: `dMin` 1050, `dMax` 1200; `p_change`: 1150–1250.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/percent/basic.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Проценты печатаются «12,5 %», «33 1/3 %». Разбор `p_of` на ступени 3 и `p_whole` — через долю числа, остальные — шаблонами спеки.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(percent): percent of a number, whole by percent, share and change`

---

### Task L5b: проценты и цена — `p_discount`, `p_reverse`, `p_twice`, `p_rest`

**Files:**
- Modify: `src/modules/percent/price.ts` (заготовка → четыре вида)
- Create: `src/modules/percent/price.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS` — четыре определения, `exercise: 'percent'`; уроки: `reverse_percent` (`p_reverse`), `percent_change` (`p_twice`); у `p_discount` и `p_rest` — `null`.

**Spec:** §2.9 от `p_discount` до `p_rest` включительно, §2.13 строки этих видов, «Протокол генератора», Р21.

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. Эталоны: цена после скидки или наценки; цена до изменения; два изменения подряд (процент от начальной и рубли); остаток в процентах. `conditions`: товаров `p_discount` не меньше пяти, местоимение согласовано с родом товара (он, она, оно), `unitLabel: 'руб.'`, ответ целый; `p_reverse` — Y целое, ответ X; `p_twice` — пара из одиннадцати пар спеки (тест перечисляет их и пересчитывает итог), половина заданий — в обратном порядке, строки разбора идут в порядке задания, на ступени 0 `unitLabel: '%'`, на ступени 1 — «руб.»; `p_rest` — три обёртки, две разные дроби из набора, сумма долей меньше 1, в половине заданий первая доля дана процентом, слово после дроби повторено. Диапазоны по правилу 5: `p_discount` 1050–1250, `p_reverse` 1300–1380, `p_twice` 1350–1400, `p_rest` 1300–1300.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/percent/price.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** У товара — формы именительного и родительного падежа и род. Для дробных p разбор — через долю («осталось 7/8 цены»).
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(percent): discount, reverse percent, two changes, the rest`

---

### Task L6a: дроби, сравнение, перевод — `p_smallest`, `p_fracadd`, `p_fracmul`, `p_convert`

**Files:**
- Modify: `src/modules/percent/fractions.ts` (заготовка → четыре вида)
- Create: `src/modules/percent/fractions.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS` — четыре определения, `exercise: 'percent'`; урок `fraction_division` у `p_fracmul`.

**Spec:** §2.9 от `p_smallest` до `p_convert` включительно, §2.4.3 (виды записи `p_fracadd`, `p_fracmul`, `p_convert`), §2.13, «Протокол генератора».

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. `p_smallest`: эталон — наименьшее или наибольшее из пяти чисел `params` (сравнение дробей на `BigInt`); G5: значения попарно различны, искомое отличается от ближайшего не меньше чем на 1/200, «наименьшее» — примерно три раза из четырёх, надбавка +50 только на ступенях 0–1 при отрицательных числах, `dMax` 1250. `p_fracadd`: дроби условия правильные и несократимые, результат больше нуля, `forms: ['integer', 'fraction', 'mixed']`, `reduced: true`. `p_fracmul`: числитель и знаменатель ответа не больше 100; на ступенях 2–3 N из U[2..40], знаменатели из U[2..10] (спека их не называет — берутся диапазоны ступеней 0–1). `p_convert`: пять вариантов, `forms` и `reduced` по §2.4.3, k — U[1..n − 1] при НОД(k, n) = 1, у варианта b знаменатель ответа не больше 200, время 30 с и 40 с у варианта b, у варианта e `unitLabel: '%'`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/percent/fractions.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** У `p_smallest` пять чисел — одной строкой `lines` через «; »; `display` ответа — та запись, в которой число стоит в списке. Ответы дробных видов показываются целым, дробью или смешанным числом.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(percent): comparison, fraction arithmetic and conversion`

---

### Task L6b: пропорции — `p_direct`, `p_inverse`, `p_rate`

**Files:**
- Modify: `src/modules/percent/proportion.ts` (заготовка → три вида)
- Create: `src/modules/percent/proportion.test.ts`

**Interfaces:**
- Consumes: каркас L2a (`count`, `UNITS`, `Noun`), `describePattern`.
- Produces: `DEFS` — три определения, `exercise: 'percent'`, урок `proportion` у всех.

**Spec:** §2.9 от `p_direct` до конца раздела, §2.13, «Протокол генератора», Р5, Р21.

- [ ] **Step 1: Write the failing test.** Три `describePattern`. Эталоны: прямая пропорция (u × q₂; масштаб k × L₃), обратная (W : n₂; обратный вопрос W : t₂), производительность (r × T; с переводом единиц — r × 60 × T). `conditions`: `p_direct` — на ступени 1 q₂ не кратно q₁, на ступени 2 c₁ и ответ целые, на ступени 3 L₃ ≠ L₁ и обе кратны знаменателю k; `p_inverse` — на ступени 1 ни одно из n₁, n₂ не делит другое, на ступени 2 ответ вида x,5 либо обратный вопрос с целым ответом; `p_rate` — вопрос стоит первым, четыре обёртки без расстояний, r — целое из [20..600], не кратное 50 (на ступени 2 — из [2..40]), f печатается дробью или десятичной. Согласование: «{n} комбайнов / комбайна», «за {T} минуты / минут», «за 0,5 минуты», «{n} лошадям» — тест сверяет каждую пару число-слово с `plural`. `unitLabel`: «руб.», «л», «см», «дн.», «ч» либо `null` (булки, комбайны, детали, страницы).
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/percent/proportion.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Списки предметов обёрток — в этом файле (`tasks/words.ts` не меняется). Обёртки, где слово стоит в косвенном падеже («лошадям»), допускают только числа, с которыми форма верна; иначе кандидат — `null`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(percent): direct and inverse proportion, work rate`

---

### Task L7a: «Задачи» — цена и прибыль

**Files:**
- Modify: `src/modules/problems/price.ts` (заготовка → `t_price`, `t_profitcount`, `t_margin`, `t_profitpct`)
- Create: `src/modules/problems/price.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS` — четыре определения, `exercise: 'problems'`; урок `reverse_percent` у `t_profitpct`.

**Spec:** §2.10 вводный абзац и виды `t_price`, `t_profitcount`, `t_margin`, `t_profitpct`; §2.13; «Протокол генератора»; Р5, Р21.

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. Эталоны на каждый вариант вопроса: стоимость, сдача, цена m штук из дюжины, килограммы по упаковкам, цена килограмма, количество по цене за 100 г и за 10 см; прибыль с вещи и число вещей; цена продажи с потерями; процент прибыли и закупочная цена. `conditions`: `t_price` — D и время ступени 0 зависят от варианта (850 и 30 с; со сдачей 950 и 40 с), B больше стоимости, на ступени 2 k·g кратно 100 и ответ в варианте «цена килограмма» целый, на ступени 3 S целое; `t_margin` — C кратно 60, цена не длиннее одного знака после запятой, m — одно из пяти значений; `t_profitpct` — предмет один из пяти, на ступени 1 прибыль или убыток. У каждого вида не меньше трёх обёрток (`wrap`). `unitLabel`: «руб.», «кг», «м», «%» либо `null`.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/problems/price.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Предложение не начинается с числа («Из них {s} пришлось списать» — по образцу спеки). Недостающие обёртки пишутся по определению вида: другой предмет, обстановка и построение фразы.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(problems): price, profit per item, margin with losses, profit percent`

---

### Task L7b: «Задачи» — части, пропорциональное деление, два условия, равные куски

**Files:**
- Modify: `src/modules/problems/parts.ts` (заготовка → `t_parts`, `t_split`), `src/modules/problems/twocond.ts` (заготовка → `t_twocond`, `t_peritem`)
- Create: `src/modules/problems/parts.test.ts`, `src/modules/problems/twocond.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: два `DEFS`; уроки: `parts` (`t_parts`, `t_split`), `fraction_division` (`t_peritem`), у `t_twocond` — `null`.

**Spec:** §2.10 виды `t_parts`, `t_split`, `t_twocond`, `t_peritem`; §2.13; «Протокол генератора»; Р5, Р21.

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. Эталоны: части (пять ступеней, оба варианта вопроса), доля первой бригады и разница «поровну против по часам», число больших предметов, число кусков (в том числе целых с остатком). `conditions`: `t_parts` — a и b взаимно просты, в отношении трёх a < b < c; `t_split` — A > B > C кратны 5, P кратно 3, ответ ступени 1 больше нуля, три обёртки; `t_twocond` — пары (a; b) по обёртке равны спискам спеки, ответ x из [2..n − 2] (ступень 0 — из [1..n − 1]); `t_peritem` — L целое, на ступени 2 остаток r целый и 0 < r < m, ответ — целая часть. `unitLabel`: «руб.», «кг» либо `null` (книги, билеты, ящики, монеты, бруски).
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/problems/parts.test.ts src/modules/problems/twocond.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Смешанное число куска печатается «1 3/4 м»; разбор ступени 2 `t_peritem` кончается строкой про остаток и строкой ответа (всего не больше четырёх строк).
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(problems): parts, proportional split, two conditions, equal pieces`

---

### Task L8a: «Задачи» — движение

**Files:**
- Modify: `src/modules/problems/motion.ts` (заготовка → `t_motion`, `t_towards`, `t_chase`, `t_river`)
- Create: `src/modules/problems/motion.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS` — четыре определения; урок `motion` у `t_towards`, `t_chase`, `t_river`; у `t_motion` — `null`.

**Spec:** §2.10 виды `t_motion`, `t_towards`, `t_chase`, `t_river`; §2.13; «Протокол генератора»; Р5, Р21.

- [ ] **Step 1: Write the failing test.** Четыре `describePattern`. Эталоны: путь, скорость, время; путь за время с минутами; минуты пути; расстояние между удаляющимися, время до встречи, расстояние до встречи; время погони в двух постановках; путь по реке, скорость течения, время туда и обратно. `conditions`: `t_motion` — на ступени 1 v кратно 12 и ответ целый, на ступени 2 S целое; `t_towards` — скорости соответствуют участникам (пешеход 4–6, велосипедист 10–20, остальные 30–90 км/ч), на ступенях 1–2 пары без пешехода, на ступени 2 встреча ещё не произошла; `t_chase` — v₂ целое и не больше 120; `t_river` — v > c, t₂ целое и не больше 12. `unitLabel`: «км», «км/ч», «ч», «мин».
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/problems/motion.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Время с минутами — строками спеки («20 минут», «1 ч 15 мин», «1,5 часа»). У `t_motion` три обёртки дают три формулировки ступени 0 с разными участниками; у остальных видов обёртки — пары участников и постановки.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт.
- [ ] **Step 5: Commit.** `feat(problems): motion — speed, towards, chase, river`

---

### Task L8b: «Задачи» — работа, возраст, среднее, смеси, единицы

**Files:**
- Modify: `src/modules/problems/work.ts`, `age.ts`, `average.ts`, `mixture.ts`, `units.ts` (заготовки → `t_work`, `t_age`, `t_average`, `t_mixture`, `t_units`)
- Create: по тесту рядом с каждым файлом (`work.test.ts`, `age.test.ts`, `average.test.ts`, `mixture.test.ts`, `units.test.ts`)

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: пять `DEFS`; уроки: `joint_work` (`t_work`), `average` (`t_average`), `mixtures` (`t_mixture`); у `t_age` и `t_units` — `null`.

**Spec:** §2.10 виды `t_work`, `t_age`, `t_average`, `t_mixture`, `t_units`; §2.13; «Протокол генератора»; Р5, Р10, Р21.

- [ ] **Step 1: Write the failing test.** Пять `describePattern`. Эталоны считают ответ из условия заново (не читают его из таблицы): 1 / (1/a + 1/b), 1 / (1/a − 1/b), 1 / (1/t − 1/a); возраст (три ступени, оба варианта вопроса); среднее, недостающее значение, взвешенное среднее, средняя скорость 2·v₁·v₂ / (v₁ + v₂); граммы соли, процент после воды, процент смеси; пять ступеней единиц. `conditions`: `t_work` — тройки равны таблицам спеки, на ступени 1 роли труб не переставляются (a < b), на ступенях 0 и 2 порядок исполнителей случайный; `t_age` — 20 ≤ F − S ≤ 40, на ступени 2 ответ целый из [4..20], возраст матери из [24..60], `unitLabel: null`; `t_average` — на ступени 0 среднее целое или вида x,5, на ступени 1 значения не все равны и последнее от 1 до 2M; `t_mixture` — на ступени 1 p' < p и M + W кратно 10, на ступени 2 ответ не длиннее одного знака; `t_units` — на ступени 1 время в виде «8:05», м₂ < м₁, длительность 1–9 ч; определения сотки, гектара и кубометра стоят только в разборе.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/problems` → FAIL: «не реализовано» в пяти файлах.
- [ ] **Step 3: Implement.** `unitLabel`: «ч», «мин», «г», «%», «кг», «км/ч», «м/с», «га», «м³»; для соток и возраста — `null`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг пяти файлов в отчёт.
- [ ] **Step 5: Commit.** `feat(problems): joint work, age, average, mixtures, units`

---

### Task L9a: ряды — адаптер, разбор, названия семейств, «ошибка в ряду»

**Files:**
- Modify: `src/modules/numseries/replace.ts` (заготовка → `s_replace`)
- Create: `src/modules/numseries/tasks.ts`, `tasks.test.ts`, `explain.ts`, `explain.test.ts`, `replace.test.ts`, `src/modules/tasks/names.ts`, `names.test.ts`

**Interfaces:**
- Consumes: `SeriesItem`, `generateItem`, `generateTrainingItem` (в `tasks.ts`), `generateTerms`, `TRAINING_FAMILIES`, `ALPHABET`; каркас L2a; `PATTERNS`; `describePattern`.
- Produces: `TRAINING_SERIES_PATTERNS`, `seriesTask(item, targetD)`, `FAMILY_NAMES`, `PatternNames`, `explainSeries`, `REPLACE_D_MAX`, `REPLACE_QUESTION`, `DEFS = { s_replace }`, `patternNames`.

**Spec:** §2.11 целиком, §2.13 (строка `s_replace` и таблица «Семейства рядов»), §2.4.3 строка «`s_replace` с дробями», §12.2 G5, Р9, Р17.

- [ ] **Step 1: Write the failing test.**
  - `tasks.test.ts`: для каждого тренировочного семейства, 1000 зёрен: `seriesTask(generateTrainingItem(f, targetD, seed), targetD)` — `prompt.kind === 'series'`, `mode: 'next'`, члены — строки («−12», у `letters` — буквы), ответ — число или `{ kind: 'letter', position }`, `baseLimitMs === 40000`, `exercise: 'numseries'`, `pattern === f`, `id`, `seed`, `targetD` и `difficulty` — как у ряда, `column === null`; `checkAnswer(task.answer, encodeAnswer(task.answer), 'training')` — `correct`. `TRAINING_SERIES_PATTERNS` — 12 значений, последнее — `s_replace`.
  - `explain.test.ts`: для каждого из 11 семейств, 1000 рядов: две строки, вторая равна строке ответа, первая не длиннее 120 знаков, начинается с шаблона таблицы §2.11 и называет параметры, пересчитанные в тесте (шаг `arith` — разность соседних, множитель `geom` — отношение, у `letters` — три правила). Для отложенного семейства — `RangeError`.
  - `names.test.ts`: `FAMILY_NAMES` — 11 записей, строки таблицы §2.13 дословно (тест перечисляет `title` всех одиннадцати); `patternNames('arith').title === 'постоянный шаг'`; `patternNames('powstep')` — `RangeError`.
  - `replace.test.ts`: `describePattern('s_replace', …)` с эталоном «верное значение на испорченном месте»; G5 — своя переборная проверка теста: для каждого места ищется правило одного из четырёх классов таблицы, которому удовлетворяют остальные члены и которое даёт другое значение; такое место одно и значение одно. `conditions`: места и величины порчи по таблице (δ не равно модулю шага, испорченное значение периода не равно x, y, z, знаменатель ± 1), на ступени 2 `forms: ['fraction']`, `reduced: false`, члены — «1/n»; `mode: 'replace'`; D ступеней 1100, 1150, 1300, 1350.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/numseries src/modules/tasks/names.test.ts` → FAIL: модулей нет, «не реализовано».
- [ ] **Step 3: Implement.** `replace.ts` не импортирует `generate.ts` и `tasks.ts` (Р9); прогрессии ступени 3 берёт через `generateTerms('geom' | 'second', rng)` из `families.ts`. `explainSeries` находит параметры правила по членам. Генератор рядов (`families.ts`, `generate.ts`, `check.ts`) не меняется.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг `s_replace` и по пять разборов на семейство — в отчёт; `git diff` по `generate.test.ts` пуст.
- [ ] **Step 5: Commit.** `feat(numseries): task adapter, explanations, family names, error-in-series`

---

### Task L9b: набор рядов — повторения и условие точности

**Files:**
- Modify: `src/modules/numseries/tasks.ts`, `tasks.test.ts` (добавить `composeSeriesSet`)

**Interfaces:**
- Consumes: `seriesTask`, `TRAINING_SERIES_PATTERNS`, `REPLACE_D_MAX` (L9a); `seriesLimitMs`, `PACE_MAX_SERIES` (L18); `ReviewDue`, `REVIEW_PER_SET` (L19a); `familyWeights`, `pickWeighted`, `targetDifficulty`, `R0`, `structTarget`, `generateTrainingItem`, `generateItem`, `generateTask`.
- Produces: `SeriesSetItem`, `composeSeriesSet(i)`.

**Spec:** §2.11 последний абзац, §4.3 абзац «Числовые ряды», §4.6 п. 4–5, Р17.

- [ ] **Step 1: Write the failing test.** Свойства (1000 прогонов): длина результата равна `size`; первые места — повторения из `due`, не больше двух и разных видов, у них `review` — номер повторения, семейство порождено `generateItem(family, difficulty, seed)`, `s_replace` — `generateTask('s_replace', seed, difficulty)`; остальные места: вид — из `TRAINING_SERIES_PATTERNS`, семейство — `generateTrainingItem(family, targetDifficulty(R), seed)`, `s_replace` — `generateTask('s_replace', seed, structTarget(targetDifficulty(R), REPLACE_D_MAX))`; `timeLimitMs === seriesLimitMs(targetDifficulty(R вида), task.difficulty, pace)` для каждого места, в том числе для повторений; детерминизм по `rng`. Примеры: рейтинги 1000, темп 0 → все лимиты 30 000; рейтинг 1500, темп 0 → 30 000; рейтинг 1500, темп 8 → каждый лимит не меньше 7500 и равен `max(itemTimeLimit(…), 7500)`; слабое семейство выпадает чаще сильного (веса `familyWeights`).
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/numseries/tasks.test.ts` → FAIL: `composeSeriesSet` не экспортирован.
- [ ] **Step 3: Implement.** Отсутствующий рейтинг — `R0`. Чередования видов нет: выбор — прежними `familyWeights` и `pickWeighted`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно.
- [ ] **Step 5: Commit.** `feat(numseries): series set with reviews and the accuracy pace`

---

### Task L10: «Внимание к деталям» — `d_numbers`, `d_names`

**Files:**
- Modify: `src/modules/details/pairs.ts` (заготовка → два вида и список `SYLLABLES`)
- Create: `src/modules/details/pairs.test.ts`

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `DEFS = { d_numbers, d_names }`, `export const SYLLABLES: readonly string[]`; `exercise: 'details'`; `prompt.kind === 'pairs'`.

**Spec:** §2.12 целиком, §2.13 строки `d_*`, §12.2 G5 и G6 (разбор 2–3 строки), «Протокол генератора».

- [ ] **Step 1: Write the failing test.** Два `describePattern` с `solutionLines: [2, 3]`. Эталон — число пар, в которых левая и правая строки `params` равны посимвольно (пары записаны в `params` строками `left0`, `right0`, …). G5: одинаковых пар ровно `answer`; каждая неодинаковая пара отличается ровно в одном месте — по правилу своей ступени (замена одного знака; перестановка двух соседних разных знаков; замена похожим знаком из списков спеки; другой инициал); числа не начинаются с нуля; одна строка не встречается в двух парах; число пар и длина чисел — по таблице. Распределение за 1000 прогонов ступени: встречаются и 0, и N, доля каждого — от 2 до 9 %. `SYLLABLES` — не меньше 30 слогов «согласная + гласная», строчные, без повторов; фамилия — 2–3 слога и окончание из шести, инициалы — две согласные. Разбор: не больше двух строк о неодинаковых парах, «…и ещё {m} {пары}», «Все пары одинаковы.», последняя — строка ответа.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/details/pairs.test.ts` → FAIL: «не реализовано».
- [ ] **Step 3: Implement.** Вопрос — `stem` из спеки; ответ — целое от 0 до N, единицы нет. Отличие словами в разборе: «цифра 3 заменена на 8», «переставлены соседние цифры», «другой инициал».
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг в отчёт (проверяющий смотрит, что фамилии — синтетические строки и среди них нет узнаваемых имён).
- [ ] **Step 5: Commit.** `feat(details): matching pairs of numbers and names`

---

### Task L11: силлогизмы из форм и списки слов

**Files:**
- Modify: `src/modules/logic/syllogism.ts` (заготовка → `l_cat`, `l_order`, `l_rel`, перебор моделей и расстановок)
- Create: `src/modules/logic/nouns.ts`, `nouns.test.ts`, `syllogism.test.ts`
- Modify: `docs/content/review-log.md` (раздел «Списки слов силлогизмов»)

**Interfaces:**
- Consumes: каркас L2a, `describePattern`.
- Produces: `HOBBY_NOUNS: ReadonlyArray<{ nomPl: string; genPl: string; nomSg: string }>`, `ORDER_KINDS`, `REL_VERBS`; `verdictByModels(premises, conclusion)`, `verdictByOrders(premises, conclusion, n)` → `'true' | 'false' | 'unknown'`; `CAT_FORMS`, `ORDER_FORMS`, `REL_FORMS`; `DEFS = { l_cat, l_order, l_rel }`; `params.form` — имя формы («C1», «O7», «R5»); ответ — `choice` с тремя вариантами: 0 — «верно», 1 — «неверно», 2 — «неопределённо», порядок не перемешивается.

**Spec:** §3.6 целиком (три таблицы форм, шаблоны, пояснения), §3.1 строки `l_cat`, `l_order`, `l_rel`, §3.7 линт 9, §2.13 строки `l_*`, §12.2 абзац «Силлогизмы», §3.4 п. 1–3 и §3.5 (для списков), Р8, Р14.

- [ ] **Step 1: Write the failing test.**
  - Таблицы: вердикт каждой из 23 форм `l_cat` равен `verdictByModels` (128 моделей, остаются те, где A, B, C непусты и утверждения истинны); каждой из 11 форм `l_order` — `verdictByOrders` (все расстановки с равенствами); формы `l_rel` — пять строк таблицы; D форм — значения таблиц.
  - Три `describePattern`: эталон — вердикт по `params.form`, пересчитанный перебором в тесте. `conditions`: три существительных различны; вердикт выбран равновероятно (за 1000 прогонов каждый — от 28 до 39 %), форма внутри вердикта — ближайшая по D; рамка `l_cat` называет все три группы; пояснение о слове «некоторые» стоит тогда и только тогда, когда слово есть в утверждениях или выводе; строки утверждений и вывода пронумерованы; `stem` — по числу утверждений; текст вывода не совпадает дословно с утверждением, кроме формы R5; в `l_order` «поезд» не встречается в формах с «=»; в текстах `l_order` и `l_rel` нет слов с заглавной буквы длиннее одной буквы, кроме первого слова предложения; разбор — пояснение формы и строка ответа.
  - `nouns.test.ts` (линт 9): `HOBBY_NOUNS` — не меньше 40 записей, три формы заданы, первые пять букв `nomPl` уникальны, только кириллица и дефис; `ORDER_KINDS` — четыре записи таблицы §3.6.2; `REL_VERBS` — четыре глагола с формой отрицания.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/logic` → FAIL: «не реализовано», `nouns.ts` нет.
- [ ] **Step 3: Implement.** `HOBBY_NOUNS` — 46 слов (запас на удаление): только увлечения и привычки, мужской род, любые два совместимы, ни одно не разновидность другого. Ступень — правило спеки: вердикт от `rng`, затем ближайшая по D форма этого вердикта, при равенстве — от `rng`; так же для `l_order` и `l_rel`. Порядок двух утверждений `l_cat` меняется с вероятностью 1/2.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; листинг по 10 заданий на форму — в отчёт.
- [ ] **Step 5: Commit.** `feat(logic): syllogisms from forms, model checking, word lists`

**Сдаёт исполнитель** (сверх протокола генератора): список `nomPl` всех слов отдельным файлом рядом с отчётом — слепой лист; строку о том, что формы тестов не открывались. **Делает проверяющий:** до чтения дифа по слепому листу сам пишет `genPl` и `nomSg` каждого слова и сверяет с файлом (несовпадение — слово исправляется или удаляется); проверяет каждое слово по пяти правилам списка §3.6.1 и каждую пару подозрительных слов на совместимость и «род — вид»; читает листинг и для трёх заданий каждого вида выводит вердикт сам. Удалённые слова и причины исполнитель вносит в `review-log.md`.

---

### Task L12: каркас банков — типы, сборка задания, выбор записи, линты, малые банки

**Files:**
- Modify: `src/modules/verbal/patterns.ts` (заготовка → девять определений видов банков)
- Create: `src/modules/verbal/bankTypes.ts` (дословно §3.2), `source.ts`, `source.test.ts`, `build.ts`, `build.test.ts`, `pick.ts`, `pick.test.ts`, `lint.ts`, `banks.test.ts`, `blindSheet.ts`, `blindSheet.test.ts`
- Create (пустые массивы): `src/modules/verbal/banks/antonyms.ts` (`ANTONYMS`), `wordPairs.ts` (`WORD_PAIRS`), `oddWords.ts` (`ODD_WORDS`), `analogies.ts` (`ANALOGIES`), `proverbPairs.ts` (`PROVERB_PAIRS`), `proverbTwos.ts` (`PROVERB_TWOS`), `wordOrder.ts` (`WORD_ORDER`), `knowledge.ts` (`KNOWLEDGE`), `syllogisms.ts` (`SYLLOGISMS`)
- Create (малые банки, те же имена файлов и экспортов, что у полных): `tests/fixtures/banks/antonyms.ts`, `wordPairs.ts`, `oddWords.ts`, `analogies.ts`, `proverbPairs.ts`, `proverbTwos.ts`, `wordOrder.ts`, `knowledge.ts`, `syllogisms.ts`, `index.ts` (`FIXTURE_BANKS`)
- Modify: `docs/content/review-log.md` (раздел «Малые банки»)

**Interfaces:**
- Consumes: каркас L2a (`TaskItem`, `Prompt`, `AnswerSpec`), `createRng`, `deriveSeed`, `patternOwner`.
- Produces: типы §3.2; `bankTask(pattern, itemId, shuffleSeed)`; `pickBankItem(pattern, targetD, o)`; `BankPatternId`, `BankSet`, `FULL_BANKS`, `setActiveBanks`, `activeBanks`; `lintBanks`, `minimumProblems`, `soundAlike`; `blindSheet`; `FIXTURE_BANKS`; `DEFS` девяти видов банков.

**Spec:** §3.1 (таблица видов: вопросы, варианты, D, время), §3.2, §3.3, §3.4, §3.5, §3.7, §3.9 (исключение записи), §2.13 (строки `v_*`, `pr_*`, `l_curated`, `l_wordorder` и таблица `title`), §12.3, Р8, Р15.

- [ ] **Step 1: Write the failing test.**
  - `build.test.ts` (на `FIXTURE_BANKS`, в `afterEach` — `setActiveBanks(null)`), для каждого вида: вопрос — строка §3.1; у видов с перемешиванием `prompt.order` равен `createRng(deriveSeed(shuffleSeed, 'options')).shuffle([0 … n − 1])` и `prompt.options[i] === запись.options[order[i]]`; у видов с постоянными вариантами порядок `[0, 1, 2]` или `[0, 1]` и тексты «близки по смыслу», «противоположны», «ни то ни другое»; «верно», «неверно», «неопределённо»; «да», «нет»; ключ — исходный номер (`same` → 0, `opposite` → 1, `neither` → 2; `true` → 0, `false` → 1, `unknown` → 2; `key: true` → 0); `pr_two` — `prompt.kind === 'pick2'` и ключ — пара по возрастанию; `context`: `pr_pair` — две фразы, `l_wordorder` — одна строка слов через « · » строчными без знаков препинания, `l_curated` — пронумерованные утверждения и вывод, вопрос по числу утверждений; `difficulty === база + 150 · (d − 1)`, `baseLimitMs` — из §3.1; `solution` равен `[why]`; `seed === itemId`, `id === pattern + ':' + itemId`, `column === null`; `k_fact` с двумя вариантами не перемешивается; неизвестный номер записи — `RangeError`; `checkAnswer(task.answer, encodeAnswer(task.answer), 'training')` — `correct`.
  - `pick.test.ts`: берётся запись с наименьшим |D записи − targetD|; при равенстве — ни разу не показанная, затем показанная раньше всех; среди равных — порядок от `rng` (одно зерно — один выбор, на 50 зёрнах — разные); исключённая запись не возвращается никогда; все исключены — `RangeError`; свойство: повторные выборы с дописыванием `lastShown` обходят все записи нужной метки, прежде чем повторить.
  - `banks.test.ts`: `lintBanks(FULL_BANKS)` и `lintBanks(FIXTURE_BANKS)` — пустые массивы; на каждый пункт линтов 1–8 §3.7 — испорченный мини-банк, который линт ловит (повтор `id`; пара в обратном порядке; вариант равен слову-заданию; ключ вне диапазона; пара `pr_two` не по возрастанию; латиница; слово длиннее 16 знаков; фраза длиннее 80; пустой и слишком длинный `why`; заглавная буква в середине фразы; антоним с приставкой «не»; однокоренная пара `same`; слово-задание среди вариантов `v_odd`; несогласованность `wordPairs` и `antonyms`; мультимножество слов `sentence` не равно `words`; порядок слов совпал; `sentence` при `key: false`). `minimumProblems` — на синтетических наборах: каждая строка таблицы §3.2 даёт сообщение, когда не хватает записей или распределения, и молчит, когда хватает; доли пар пословиц — по Р15; `soundAlike('абонент', 'абонемент')` истинно, `soundAlike('дом', 'река')` ложно.
  - `source.test.ts`: по умолчанию `activeBanks()` — `FULL_BANKS`; после `setActiveBanks(FIXTURE_BANKS)` — малые банки; `setActiveBanks(null)` возвращает полные.
  - `blindSheet.test.ts`: лист не содержит ни `why`, ни ключа; варианты перемешаны; при `process.env.BLIND` (`<bank>:<from>-<to>`) — печать листа в заданном диапазоне номеров из полных банков, а при `BLIND_SET=fixture` — из малых.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal` → FAIL: модулей нет.
- [ ] **Step 3: Implement.** Определения видов — `title`, `tipName`, `advice` из §2.13, `dMin` и `dMax` — первое и третье значение D из §3.1, `lesson: null`, `build: null`; у `k_fact` `tipName` и `advice` пусты. Малые банки — по «Протоколу банка»: по 8 записей (пары слов, пары пословиц, авторские силлогизмы — по 9, по три на ключ; общие вопросы — 5 с четырьмя вариантами и 3 «да / нет»; порядок слов — 4 и 4; всего 75), в каждом банке есть все три метки `d`. Этого хватает на полный тест из 50 мест (шесть мест `v_pair`) и на набор любого упражнения.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно.
- [ ] **Step 5: Commit.** `feat(verbal): bank types, task building, record picking, lints, small banks`

**Сдаёт исполнитель:** по «Протоколу банка» для малых банков (один пакет на все девять, 75 записей; слепые листы — `BLIND_SET=fixture BLIND=<bank>:1-9 npx vitest run src/modules/verbal/blindSheet.test.ts --project unit`). **Делает проверяющий:** слепое решение всех записей малых банков по протоколу; сверка девяти определений видов с §2.13 и §3.1 дословно; проверка, что каждый пункт линтов имеет тест, который падает на испорченном банке.

---

### Task L13a: банк антонимов

**Files:**
- Modify: `src/modules/verbal/banks/antonyms.ts`, `docs/content/review-log.md` (раздел «Антонимы»)
- Create: `src/modules/verbal/banks/antonyms.test.ts`

**Interfaces:**
- Consumes: `AntonymItem`, `minimumProblems`, `lintBanks` (L12).
- Produces: `ANTONYMS` — не меньше 120 записей после ревью, каждая метка `d` — не меньше 30.

**Spec:** §3.4 (общие правила и строка «антонимы»), §3.2, §3.7 (линты 2, 3, 4, 6, 7), §3.1 строка `v_antonym`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `antonyms.test.ts`: `minimumProblems` для банка `antonyms` — пустой массив; в каждой записи среди вариантов нет слова-задания.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/antonyms.test.ts` → FAIL: «антонимы: 0 записей, нужно 120».
- [ ] **Step 3: Implement.** Автор составляет **140 записей** (47, 47 и 46 по меткам 1, 2, 3) четырьмя пакетами. В каждой записи: ровно один антоним слова в основном значении; хотя бы один вариант — синоним слова-задания; все варианты — та же часть речи; нет однокоренных пар и антонимов с приставками не-, без-, анти-.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; четыре слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): antonyms`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; дополнительно проверяющий в каждой записи называет вариант-синоним (нет синонима — замечание). Если банк пар слов уже слит и линт 7 нашёл несогласованность — исправляется запись этого банка.

---

### Task L13b: банк «лишнее слово»

**Files:**
- Modify: `src/modules/verbal/banks/oddWords.ts`, `docs/content/review-log.md` (раздел «Лишнее слово»)
- Create: `src/modules/verbal/banks/oddWords.test.ts`

**Interfaces:**
- Consumes: `OddWordItem`, `minimumProblems` (L12).
- Produces: `ODD_WORDS` — не меньше 100 записей после ревью, каждая метка — не меньше 25.

**Spec:** §3.4 (общие правила и строка «лишнее слово»), §3.2, §3.7 (линты 2, 3, 4, 6), §3.1 строка `v_odd`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `oddWords.test.ts`: `minimumProblems` для банка `oddWords` — пустой массив.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/oddWords.test.ts` → FAIL: «лишнее слово: 0 записей, нужно 100».
- [ ] **Step 3: Implement.** Автор составляет **116 записей** (39, 39, 38 по меткам) тремя пакетами. Четыре слова объединяет один признак, названный в `why`; у пятого его нет; часть речи у всех пяти одна. Для каждой записи автор сам ищет другое деление 4 + 1 (по роду, числу слогов, первой букве, теме) и убирает запись, если оно есть.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; три слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): odd word out`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; поиск второго деления 4 + 1 проверяющим обязателен для каждой записи, найденное деление — удаление.

---

### Task L14a: банк пар слов — первая половина

**Files:**
- Modify: `src/modules/verbal/banks/wordPairs.ts`, `docs/content/review-log.md` (раздел «Пары слов»)
- Create: `src/modules/verbal/banks/wordPairs.test.ts`

**Interfaces:**
- Consumes: `WordPairItem`, `soundAlike`, `lintBanks` (L12).
- Produces: `WORD_PAIRS` — не меньше 120 записей после ревью: каждый ключ — не меньше 40, среди `neither` не меньше 20 пар, похожих по звучанию.

**Spec:** §3.4 (общие правила и строка «пары слов»), §3.2, §3.7 (линты 2, 4, 6, 7), §3.1 строка `v_pair`, §3.5, «Протокол банка», Р15.

- [ ] **Step 1: Write the failing test.** `wordPairs.test.ts`: записей не меньше 120; `same`, `opposite`, `neither` — не меньше 40 каждого; среди `neither` не меньше 20 пар с `soundAlike(a, b)`. (L14b поднимает числа до минимума банка.)
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/wordPairs.test.ts` → FAIL: записей 0.
- [ ] **Step 3: Implement.** Автор составляет **140 записей** (47, 47, 46 по ключам; среди `neither` 26 пар, похожих по звучанию, остальные — близкие по теме) четырьмя пакетами, `id` 1–140. Одна часть речи в паре; `same` — синонимы в основном значении; `opposite` — антонимы; пара «род — вид» в банк не входит; у `same` и `opposite` слова не совпадают по первым четырём буквам.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; четыре слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): word pairs, first half`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; проверяющий для каждой пары `neither` отдельно отвечает «не синонимы и не антонимы — да».

---

### Task L14b: банк пар слов — вторая половина

**Files:**
- Modify: `src/modules/verbal/banks/wordPairs.ts`, `wordPairs.test.ts`, `docs/content/review-log.md` (раздел «Пары слов»)

**Interfaces:**
- Consumes: записи L14a.
- Produces: `WORD_PAIRS` — не меньше 240 записей после ревью: каждый ключ — не меньше 80, среди `neither` не меньше 40 пар, похожих по звучанию.

**Spec:** те же разделы, что в L14a.

- [ ] **Step 1: Write the failing test.** `wordPairs.test.ts` заменяется проверкой минимума банка: `minimumProblems` для `wordPairs` — пустой массив.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/wordPairs.test.ts` → FAIL: «пары слов: {N} записей, нужно 240».
- [ ] **Step 3: Implement.** Автор дописывает столько записей, чтобы стало **280** (по 93–94 на ключ, среди `neither` не меньше 50 похожих по звучанию), пакетами не больше 40; `id` продолжают нумерацию L14a, удалённые номера не занимаются. Новые пары не повторяют пары первой половины ни в каком порядке (линт 2).
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; слепые листы новых пакетов сохранены.
- [ ] **Step 5: Commit.** `feat(banks): word pairs, second half`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка», только для новых записей.

---

### Task L15a: банк аналогий

**Files:**
- Modify: `src/modules/verbal/banks/analogies.ts`, `docs/content/review-log.md` (раздел «Аналогии»)
- Create: `src/modules/verbal/banks/analogies.test.ts`

**Interfaces:**
- Consumes: `AnalogyItem`, `AnalogyRel`, `minimumProblems` (L12).
- Produces: `ANALOGIES` — не меньше 100 записей после ревью, каждое из восьми отношений `rel` — не меньше 8.

**Spec:** §3.4 (общие правила и строка «аналогии»), §3.2, §3.7 (линты 2, 3, 4, 6), §3.1 строка `v_analogy`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `analogies.test.ts`: `minimumProblems` для банка `analogies` — пустой массив.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/analogies.test.ts` → FAIL: «аналогии: 0 записей, нужно 100».
- [ ] **Step 3: Implement.** Автор составляет **116 записей** тремя пакетами: на каждое отношение (`part`, `tool`, `kind`, `cause`, `opposite`, `measure`, `place`, `doer`) — не меньше 12, метки `d` — примерно поровну. Верный вариант состоит с c в том же отношении и в том же направлении, что b с a; среди вариантов есть слово, связанное с c по теме, но другим отношением; слова a, b, c среди вариантов нет.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; три слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): analogies`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; проверяющий после слепого решения называет отношение пары a–b одной фразой и сверяет с `rel`.

---

### Task L15b: банк общих вопросов

**Files:**
- Modify: `src/modules/verbal/banks/knowledge.ts`, `docs/content/review-log.md` (раздел «Общие вопросы»)
- Create: `src/modules/verbal/banks/knowledge.test.ts`

**Interfaces:**
- Consumes: `KnowledgeItem`, `minimumProblems` (L12).
- Produces: `KNOWLEDGE` — не меньше 60 записей после ревью, из них не меньше 15 «да / нет»; у остальных ровно четыре варианта.

**Spec:** §3.4 (общие правила и строка «общие вопросы»), §3.2, §3.8, §3.1 строка `k_fact`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `knowledge.test.ts`: `minimumProblems` для банка `knowledge` — пустой массив; у каждой записи `options` — либо ровно `['да', 'нет']`, либо четыре разных варианта.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/knowledge.test.ts` → FAIL: «общие вопросы: 0 записей, нужно 60».
- [ ] **Step 3: Implement.** Автор составляет **70 записей** двумя пакетами: 20 «да / нет» (ключи `да` и `нет` — примерно поровну) и 50 с четырьмя вариантами; метки `d` — примерно поровну. Только школьные устойчивые факты: календарь, единицы длины, массы и времени, стороны света, простая геометрия и естествознание. Ничего, что меняется со временем или зависит от страны; названий стран, организаций и имён нет.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; два слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): general knowledge questions`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; проверяющий помечает к удалению любой вопрос, ответ на который зависит от места, года или источника.

---

### Task L16a: банк пар пословиц

**Files:**
- Modify: `src/modules/verbal/banks/proverbPairs.ts`, `docs/content/review-log.md` (раздел «Пары пословиц»)
- Create: `src/modules/verbal/banks/proverbPairs.test.ts`

**Interfaces:**
- Consumes: `ProverbPairItem`, `minimumProblems` (L12).
- Produces: `PROVERB_PAIRS` — не меньше 100 записей после ревью; доли `same`, `opposite`, `neither` — 40, 30 и 30 % с допуском ± 3 пункта (Р15).

**Spec:** §3.4 (общие правила, п. 1 — о народных пословицах, и строка «пары пословиц»), §3.2, §3.7 (линты 2, 4, 5), §3.1 строка `pr_pair`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `proverbPairs.test.ts`: `minimumProblems` для банка `proverbPairs` — пустой массив.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/proverbPairs.test.ts` → FAIL: «пары пословиц: 0 записей, нужно 100».
- [ ] **Step 3: Implement.** Автор составляет **116 записей** (46 `same`, 35 `opposite`, 35 `neither`) тремя пакетами. Пара — пословица и пословица либо пословица и простое предложение; сами пословицы народные, пары составляются заново. `same` — одна мысль; `opposite` — противоположные советы; `neither` — мысли разные, хотя слова могут быть похожи. Каждая фраза не длиннее 80 знаков и встречается в банке один раз; заглавная буква — только в начале фразы.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; три слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): proverb pairs`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; проверяющий пересказывает каждую фразу своими словами (одной строкой в отчёте для спорных записей). После удалений исполнитель выравнивает доли: удаляет лишние или дописывает пакет.

---

### Task L16b: банк «найди две фразы»

**Files:**
- Modify: `src/modules/verbal/banks/proverbTwos.ts`, `docs/content/review-log.md` (раздел «Найди две»)
- Create: `src/modules/verbal/banks/proverbTwos.test.ts`

**Interfaces:**
- Consumes: `ProverbTwoItem`, `minimumProblems` (L12).
- Produces: `PROVERB_TWOS` — не меньше 50 записей после ревью.

**Spec:** §3.4 (общие правила и строка «выбери две»), §3.2, §3.7 (линты 2, 3, 4, 5), §3.1 строка `pr_two`, §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** `proverbTwos.test.ts`: `minimumProblems` для банка `proverbTwos` — пустой массив; ключ каждой записи — два разных номера по возрастанию.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/proverbTwos.test.ts` → FAIL: «найди две: 0 записей, нужно 50».
- [ ] **Step 3: Implement.** Автор составляет **58 записей** двумя пакетами, метки `d` — примерно поровну. Ровно две фразы из пяти выражают одну мысль; остальные три — три разные мысли, ни одна не близка к паре и друг к другу. Положение пары в `options` меняется от записи к записи. Каждая фраза не длиннее 80 знаков и встречается в банке один раз.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; два слепых листа сохранены.
- [ ] **Step 5: Commit.** `feat(banks): two phrases with one meaning`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; проверяющий в каждой записи проверяет все десять пар фраз: вторая пара с общей мыслью — удаление.

---

### Task L17: банки «порядок слов» и авторских силлогизмов

**Files:**
- Modify: `src/modules/verbal/banks/wordOrder.ts`, `src/modules/verbal/banks/syllogisms.ts`, `docs/content/review-log.md` (разделы «Порядок слов», «Авторские силлогизмы»)
- Create: `src/modules/verbal/banks/wordOrder.test.ts`, `src/modules/verbal/banks/syllogisms.test.ts`

**Interfaces:**
- Consumes: `WordOrderItem`, `CuratedSyllogism`, `minimumProblems` (L12).
- Produces: `WORD_ORDER` — не меньше 80 записей после ревью, `key: true` и `key: false` — не меньше 35 каждого; `SYLLOGISMS` — не меньше 40, каждый вердикт — не меньше 10.

**Spec:** §3.4 (общие правила и строки «порядок слов», «авторские силлогизмы»), §3.2, §3.7 (линты 4, 5, 8), §3.1 строки `l_wordorder`, `l_curated`, §3.6 (вопрос и смысл вердиктов), §3.5, «Протокол банка».

- [ ] **Step 1: Write the failing test.** Два теста минимума: `minimumProblems` для `wordOrder` и для `syllogisms` — пустые массивы; у силлогизмов 2 или 3 утверждения.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/verbal/banks/wordOrder.test.ts src/modules/verbal/banks/syllogisms.test.ts` → FAIL: записей 0.
- [ ] **Step 3: Implement.** Порядок слов — **92 записи** (46 и 46) тремя пакетами: 4–8 слов; при `key: true` из всех слов без изменения формы собирается грамотное осмысленное предложение, оно записано в `sentence`, порядок `words` с ним не совпадает; при `key: false` запись получена из верного предложения заменой формы одного слова или подменой одного слова, `why` называет мешающее слово, `sentence: null`. Силлогизмы — **48 записей** (по 16 на вердикт) двумя пакетами: 2–3 утверждения и вывод на бытовом материале; вердикт следует только из формы; содержание не противоречит общеизвестному; если вывод верен только при непустой группе, одно из утверждений прямо говорит, что она есть; слово «некоторые» не стоит там, где вердикт зависит от его чтения; участники — роли или буквы.
- [ ] **Step 4: Run tests / gate.** `npx vitest run src/modules/verbal --project unit`, затем гейт потока → зелёно; пять слепых листов сохранены.
- [ ] **Step 5: Commit.** `feat(banks): word order and curated syllogisms`

**Сдаёт исполнитель** и **делает проверяющий** — по «Протоколу банка»; для порядка слов проверяющий при ответе «да» записывает своё предложение, при ответе «нет» пробует все перестановки смыслового ядра и при найденном грамотном предложении помечает запись к удалению; для силлогизмов выводит вердикт рисунком кругов или перебором и помечает записи, где вердикт зависит от знаний о мире.

---

### Task L18: темп, цель сложности, состояние упражнения; симуляция темпа рядов

**Files:**
- Create: `src/engine/logicPace.ts`, `logicPace.test.ts`, `src/engine/deriveLogic.ts`, `deriveLogic.test.ts`, `tests/sim/numseries-pace.sim.test.ts`

**Interfaces:**
- Consumes: `LogicExerciseId`, `PatternId`, `SeriesRatingKey`, `patternOwner` (L1a); `R0`, `Rating`, `updateRating`, `targetDifficulty`; `itemTimeLimit`, `itemEffectiveDifficulty`.
- Produces: дословно §4.2–§4.3: `PACE_STEP_D`, `PACE_MAX`, `PACE_FROM_D`, `PACE_D_PER_STEP`, `MIN_TASK_LIMIT_MS`, `EXERCISE_D_RANGE`, `structTargetFor`, `desiredPace`, `taskLimitMs`, `taskEffectiveDifficulty`, `PaceState`, `paceAfterSet(s, successes, desired, max?)`; дословно §4.9: `ExerciseState`, `deriveExerciseStates(items, sets)`, `patternStats(items)`; из «Новых интерфейсов»: `PACE_WINDOW`, `PACE_MIN_ITEMS`, `PACE_MAX_SERIES`, `seriesLimitMs`, `LogicDeriveItem`, `SetBoundary`, `PATTERN_WINDOW`, `PatternStat`, `defaultExerciseState`, `applySet`.

**Spec:** §4.1, §4.2, §4.3, §4.9, §4.10 (строка `numseries-pace`), §12.2 абзац «Адаптация», решения Р11, Р22, «Протокол симуляции».

- [ ] **Step 1: Write the failing test.**
  - `logicPace.test.ts`, таблицы: `taskLimitMs(8000, 0…6)` → 8000, 6700, 5700, 4800, 4000, 4000, 4000; `taskLimitMs(60000, 0…6)` → 60000, 50500, 42400, 35700, 30000, 25200, 21200; `taskLimitMs(6000, 3) === 4000`; `taskEffectiveDifficulty(1000, 8000, 4000) === 1200`, `taskEffectiveDifficulty(1000, 8000, 8000) === 1000`; `desiredPace(R, { min: 700, max: 1260 })` для R 1000, 1190, 1300, 1400, 1500, 1600, 1700, 1800 → 0, 0, 2, 3, 4, 5, 6, 6; второе слагаемое: `desiredPace(1400, { min: 900, max: 1000 })` → 5; `structTargetFor(1000, 0, { min: 700, max: 1260 })` ≈ 809,15, `structTargetFor(1500, 2, …)` ≈ 1209,15, `structTargetFor(1700, 0, …) === 1260`, `structTargetFor(900, 0, { min: 850, max: 1450 }) === 850`; `EXERCISE_D_RANGE` — восемь строк §4.2; `seriesLimitMs`: нижняя граница по темпу 0…8 — 30000, 25200, 21200, 17800, 15000, 12600, 10600, 8900, 7500; при цели ниже 1000 лимит 30 000 при любом темпе.
  - `paceAfterSet`, примеры на каждое из семи правил §4.3 и свойства (1000 прогонов): темп растёт только при точности окна ≥ 0,85, размере окна ≥ 10 и `pace < desired`; падает при точности < 0,70 либо при `pace > desired`; окно не длиннее 20; после шагов 4 и 5 окно пусто, после шага 6 сохранено; темп всегда в [0; max].
  - `deriveLogic.test.ts`: пустая история — девять состояний по умолчанию; успех считается по Р11; строка без `dEff` получает `itemEffectiveDifficulty`; строки, чей `blockId` не входит в `sets`, не учитываются; упражнение задания — поле `exercise`; `sets` и `lastTrainedAt` — по блокам; рейтинг рядов — среднее по ключам с `n ≥ 10` (пример: ключ с 9 заданиями не входит), `n` — сумма; K = 48 на первых 20 заданиях упражнения. Свойство (1000 прогонов на случайных историях из нескольких упражнений): `deriveExerciseStates` равен свёртке `applySet` по наборам в порядке `startedAt`. `patternStats`: `n` и `correct` — по последним 12 заданиям вида; `sinceLast` — число заданий упражнения после последнего задания вида; вида нет в истории — записи нет.
  - `numseries-pace.sim.test.ts`: ученик `elo.sim` (ряды `geom`, сила 1500, время решения 12 + 23·e^(−n/200) с, логнормальное, σ 0,35; 600 заданий наборами по 10): лимит — `seriesLimitMs(targetD, D, pace)`, после набора — `paceAfterSet(…, PACE_MAX_SERIES, PACE_MAX_SERIES)`. Пороги: успех в заданиях 301–600 в среднем по зёрнам 1–10 — от 0,70 до 0,85; ни один лимит не меньше `min(30 000, round100(30 000 · 2^(−pace/4)))` для темпа своего набора; каждое увеличение темпа — при точности окна ≥ 0,85.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/engine/logicPace.test.ts src/engine/deriveLogic.test.ts` и `npm run test:sim -- numseries-pace` → FAIL: модулей нет.
- [ ] **Step 3: Implement.** `targetD` — прежний `targetDifficulty(R)`. `round100` — как в `itemLimit.ts`. `deriveExerciseStates` — свёртка `applySet` от состояний по умолчанию; наборы упорядочены по `startedAt` (равные — в порядке входа), задания набора — по `at`. Движок не импортирует `modules` и `session`.
- [ ] **Step 4: Run tests / gate.** Гейт потока и `npm run test:sim` → зелёно; прежние `elo.sim` и `numseries-limit.sim` не изменены и проходят.
- [ ] **Step 5: Commit.** `feat(engine): logic pace, structural target and exercise state; numseries pace simulation`

---

### Task L19a: состав набора, работа над ошибками, сборка набора

**Files:**
- Create: `src/engine/logicSet.ts`, `logicSet.test.ts`, `src/engine/review.ts`, `review.test.ts`, `src/modules/tasks/assemble.ts`, `assemble.test.ts`

**Interfaces:**
- Consumes: `PatternStat`, `PATTERN_WINDOW` (L18); `pickWeighted`; `patternOwner`, `FlaggedItem`; `generateTask`, `PATTERNS` (L2a); `bankTask`, `pickBankItem`, `setActiveBanks`, `FIXTURE_BANKS` (L12); вид `l_rel` и `params.form` (L11).
- Produces: дословно §4.4: `PatternMeta`, `SetSlot`, `composeSet(i)` и реэкспорт `PatternStat`; дословно §4.6: `REVIEW_OFFSETS`, `ReviewChain`, `ReviewDue`, `reviewChains(items)`, `dueReviews(chains, patterns, today)`; из «Новых интерфейсов»: `ReviewInput`, `ReviewSessionKind`, `REVIEW_PER_SET`, `STARVE_AFTER`, `assembleSet(slots, o)`.

**Spec:** §4.4 (семь правил), §4.6 (пять правил), §3.9 (отмеченные задания), §12.2 абзац «Адаптация», решения Р12, Р13, Р14.

- [ ] **Step 1: Write the failing test.**
  - `logicSet.test.ts`, свойства (1000 прогонов на случайных видах, статистике, сроках и уроках): длина равна `size`; первые места — повторения из `due`, не больше двух и разных видов; при двух и больше доступных видах нет двух одинаковых видов подряд; вид встречается не чаще ⌈size/3⌉ раз, пока есть другие; доступный вид, которого не было никогда или не было 40 заданий, включён сразу после повторений (не больше двух таких, сначала не встречавшиеся); видов с ещё не показанными уроками — не больше двух разных уроков на набор; `targetD` места — в пределах ± 50 от `structTarget` и в диапазоне вида; `seed` — целое от 0 до 2³¹ − 1; одинаковый вход — одинаковый выход. Примеры: доступность (`dMin ≤ T + 100` и `dMax ≥ T − 150`), пустой список доступных → виды с ближайшей границей; вес 2 без истории, 1 при 12 из 12, 3 при 0 из 12 (доли выпадения сходятся к весам); место повторения по Р13 (`bankSeed` — номер записи у цепочки банка, `null` у порождённого вида).
  - `review.test.ts`, примеры в номерах дней: ошибка в день 10 → срок 11; верное повторение в день 11 → срок 13; верное в день 14 → срок `max(10 + 7, 14 + 1) = 17`; третье верное — цепочки нет; неверное повторение в день 13 → `errorDay` 13, `done` 0; неверный ответ на обычном задании при открытой цепочке — перезапуск; верный ответ на обычном задании цепочку не трогает; не начинают цепочку: строка с `modern: false`, `kind: 'diagnostic'`, пропуск в `mock` (`answered: false`), отмеченное задание, вид `k_fact`; неверный ответ в `mock` с `answered: true` — начинает; ключ банка — по записи (две записи одного вида — две цепочки), порождённого вида — по виду; `dueReviews` — только виды списка, только наступившие сроки, порядок по Р12. Свойство (1000 прогонов): срок повторения номер k не раньше `errorDay + REVIEW_OFFSETS[k − 1]` и не раньше дня после прошлого повторения.
  - `assemble.test.ts` (на `FIXTURE_BANKS`): порождённый вид — `generateTask(slot.pattern, slot.seed, slot.targetD)`; вид банка — `bankTask(pattern, id, deriveSeed(blockSeed, 'opt:' + i))`, где `id` — `slot.bankSeed` либо выбор `pickBankItem` с `rng = createRng(slot.seed)`, `lastShown` вида и исключением отмеченных и уже взятых в набор; запись банка в наборе не повторяется; отмеченная запись не берётся; в наборе не больше одного задания `l_rel` с `params.form === 'R5'` (200 наборов из двенадцати мест `l_rel` на цели 900); семейство рядов в местах — `RangeError`; детерминизм.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/engine/logicSet.test.ts src/engine/review.test.ts src/modules/tasks/assemble.test.ts` → FAIL: модулей нет.
- [ ] **Step 3: Implement.** `composeSet` — по порядку правил §4.4: повторения, доступные виды, обязательные «давно не было», взвешенный выбор с исключениями, цель и зерно места. Порядок обращений к `rng` фиксирован: сначала все виды мест, затем по месту — цель и зерно. `reviewChains` перебирает строки в порядке входа; день — поле `day`.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно.
- [ ] **Step 5: Commit.** `feat(engine): set composition and review chains; set assembly from slots`

---

### Task L19b: симуляции лестницы, темпа и повторений на «Устном счёте»

**Files:**
- Create: `tests/sim/models/logicLearner.ts`, `tests/sim/logic-ladder.sim.test.ts`, `tests/sim/logic-pace.sim.test.ts`, `tests/sim/logic-review.sim.test.ts`

**Interfaces:**
- Consumes: `composeSet`, `assembleSet`, `reviewChains`, `dueReviews` (L19a); `deriveExerciseStates`, `patternStats`, `applySet`, `structTargetFor`, `desiredPace`, `taskLimitMs`, `taskEffectiveDifficulty`, `EXERCISE_D_RANGE` (L18); `patternsOf`, `SET_SIZE`; `expectedScore`; `Rand` из `tests/sim/models/learner.ts`.
- Produces (для симуляций): `playExercise(exercise, seed, o: { items: number; solve?: (theta: number, d: number) => number })` → строки заданий с рейтингом, темпом, лимитом, окном точности и исходом; `learnerTheta(n)`, `solveTimeMs(baseLimitMs, n, rand)`.

**Spec:** §4.10 (модель ученика и строки `logic-ladder`, `logic-pace`, `logic-pace (неточный ученик)`, `logic-review`), §12.6, «Протокол симуляции», Р23.

- [ ] **Step 1: Write the failing test.**
  - Модель: сила `θ(n) = 1000 + 500 · (1 − e^(−n/400))`; задание решено с вероятностью `expectedScore(θ, D)`; время — логнормальное с медианой `baseLimitMs · (0,30 + 0,35 · e^(−n/300))`, σ = 0,35; успех — решено и время не больше лимита. Каждый набор: состояние — `deriveExerciseStates` по накопленным строкам; `structTargetFor`; `composeSet` с `patternsOf('mental')`, `patternStats`, сроками `dueReviews`; `assembleSet`; лимит — `taskLimitMs(task.baseLimitMs, pace)`; D_eff — `taskEffectiveDifficulty`.
  - `logic-ladder` (800 заданий «Устного счёта», зёрна 1–10): доля успехов в заданиях 201–800 в среднем по зёрнам — от 0,70 до 0,85, у каждого зерна — от 0,66 до 0,88; средний рейтинг заданий 601–800 выше среднего рейтинга заданий 201–400 и не ниже 1300.
  - `logic-pace` (то же прохождение): каждое увеличение темпа — при точности окна ≥ 0,85 и размере окна ≥ 10; лимит каждого задания равен `taskLimitMs(baseLimitMs, темп набора)`; ни один лимит не меньше 4000 мс. Неточный ученик (вероятность решения `min(0,65, expectedScore(θ, D))`): после задания 100 темп равен 0 во всех наборах, лимиты равны опорным.
  - `logic-review` (30 дней, набор в день, ошибка с вероятностью 0,25): у каждой ошибки повторения приходят не раньше 1-го, 3-го и 7-го дня после неё; в наборе не больше двух повторений; повторение — задание того же вида с новым зерном и D ошибки. В конце каждого прохождения: свёртка `applySet` равна `deriveExerciseStates`.
- [ ] **Step 2: Run it to see it fail.** `npm run test:sim -- logic-` → FAIL: модели нет.
- [ ] **Step 3: Implement.** Одно прохождение на зерно кэшируется на файл (как `runs` в `numseries-limit.sim`), чтобы `logic-ladder` и `logic-pace` не играли его дважды. Строки истории собираются в виде `LogicDeriveItem` и `ReviewInput` (`kind: 'logic'`, `modern: true`, `bank: false`, `day` — номер дня симуляции).
- [ ] **Step 4: Run tests / gate.** Гейт потока и `npm run test:sim` → зелёно; в отчёт — таблица по зёрнам: доля успехов, средние рейтинги двух окон, наибольший темп. Порог не проходит — действовать по Р23.
- [ ] **Step 5: Commit.** `test(sim): logic ladder and pace on mental arithmetic, review schedule`

---

### Task L20: «Как на тесте» — места, уровень, построение

**Files:**
- Create: `src/engine/mockPlan.ts`, `mockPlan.test.ts`, `src/modules/mock/compose.ts`, `compose.test.ts`

**Interfaces:**
- Consumes: `PatternId`, `FamilyId`, `FlaggedItem`, `deriveSeed`, `createRng`; `generateTask` (L2a); `generateItem`, `seriesTask` (L9a); `bankTask`, `pickBankItem`, `activeBanks`, `setActiveBanks`, `FIXTURE_BANKS` (L12); виды L5a–L8b, L9a, L10, L11.
- Produces: `MOCK_SLOTS`, `MOCK_LIMIT_MS = 900_000`, `MOCK_E2E_SLOTS`, `MOCK_GROUPS`, `MockGroup`, `MockSlot`, `MOCK_GOAL`, `mockSlotNumbers`, `mockLimitMs`, `mockLevel`, `mockLevelOf`; `buildMock(mockSeed, o)`.

**Spec:** §5.1 (таблица 50 мест и «Итого»), §5.2, §5.4, §3.8, §3.9, решение Р16.

- [ ] **Step 1: Write the failing test.**
  - `mockPlan.test.ts`: 50 мест с номерами 1–50; по группам 14, 13, 6, 5, 5, 4, 3 в порядке `MOCK_GROUPS`; полная таблица «место → основной вид, запасные, цель D» — тест перечисляет её заново по §5.1; места `substitute` («вместо фигур») — 17, 29, 32, 49; у мест 1 и 23 `options: 4`, у места 4 — 2; места рядов 22, 29, 49 — `pick: 'uniform'` и списки семейств спеки; `MOCK_E2E_SLOTS` равен `[1, 2, 4, 10, 11, 13, 15, 16, 21, 22, 24, 45]`; `mockSlotNumbers(1)` — 50 номеров, `mockSlotNumbers(0.02)` — 12; `mockLimitMs(1) === 900000`, `mockLimitMs(0.02) === 60000`, `mockLimitMs(0.5) === 450000`; `mockLevel` для 13, 14, 18, 19, 24, 25, 29, 30 → 1, 2, 2, 3, 3, 4, 4, 5; `mockLevelOf(6, 12) === 4` (от 25).
  - `compose.test.ts` (на `FIXTURE_BANKS`): два вызова с одним зерном дают равные списки; 50 заданий; вид i-го задания — из списка места; на 1000 зёрен доля основного вида у мест с запасными — от 0,55 до 0,65, запасные — поровну, семейства рядов — поровну; порождённое задание равно `generateTask(pattern, deriveSeed(mockSeed, 'slot:' + №), цель D)`, ряд — `seriesTask(generateItem(family, цель D, зерно места), цель D)`; запись банка в одном тесте не повторяется; отмеченная запись (`flagged` с тем же `pattern` и `seed`) не берётся; ни разу не показанные записи берутся раньше показанных; у места 4 два варианта, у мест 1 и 23 — четыре; при `slots: MOCK_E2E_SLOTS` — 12 заданий в порядке списка, среди них есть `prompt.kind` `text`, `series`, `choice`, `pick2`, `pairs`, а ответ места 45 — дробь (`forms: ['fraction']`); результат — массив `TaskItem` без своих лимитов и без признака повторения: в «Как на тесте» действует общий лимит `mockLimitMs`, повторений нет.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/engine/mockPlan.test.ts src/modules/mock` → FAIL: модулей нет.
- [ ] **Step 3: Implement.** `MOCK_SLOTS` — данные таблицы §5.1; движок хранит идентификаторы групп, не русские названия. `buildMock` идёт по местам по порядку и копит взятые записи банков по видам для исключения.
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно; в отчёт — распечатка одного полного теста (50 строк: место, вид, условие, ответ) на малых банках.
- [ ] **Step 5: Commit.** `feat(mock): fifty slots, level, building the test`

---

### Task L21: уроки «Как решать»

**Files:**
- Create: `src/modules/lessons.ts`, `src/modules/lessons.test.ts`
- Modify: `docs/content/review-log.md` (раздел «Уроки»)

**Interfaces:**
- Consumes: `LessonId`, `LESSON_IDS`, `PatternId` (L1a); `ColumnLayout` (L2a); `longDivision`, `longMultiplication` (L4a).
- Produces: `Lesson`, `LESSONS: Readonly<Record<LessonId, Lesson>>`.

**Spec:** §4.8 (таблица двенадцати уроков — тексты точные), §3.4 п. 1 и §3.5 (порядок проверки для уроков), §8.5.

- [ ] **Step 1: Write the failing test.** `lessons.test.ts`: ключи `LESSONS` равны `LESSON_IDS`; у каждого урока `id` равен ключу, заголовок не пуст, строк от 3 до 5 (число строк каждого урока — по таблице §4.8, тест перечисляет двенадцать чисел), `short` не пуст и кончается точкой; заголовки и строки `short` всех двенадцати уроков сверяются дословно (тест перечисляет их заново); `patterns` — столбец «Виды» таблицы; у `long_division` `example.column` равен `longDivision({ digits: 2484, scale: 0 }, { digits: 23, scale: 0 }, { places: null })`, у `long_multiplication` — `longMultiplication({ digits: 406, scale: 0 }, { digits: 37, scale: 0 })`, у остальных `column === null`; ни одна строка не содержит латиницы и двойных пробелов.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/lessons.test.ts` → FAIL: модуля нет.
- [ ] **Step 3: Implement.** Тексты — перенос таблицы §4.8 знак в знак (кавычки „…“ внутри строк, «−», неразрывный пробел перед «%» не ставится — строки хранятся с обычными пробелами). У двух уроков с записью в столбик `example.text` — «2484 : 23 = 108» и «406 × 37 = 15 022».
- [ ] **Step 4: Run tests / gate.** Гейт потока → зелёно.
- [ ] **Step 5: Commit.** `feat(lessons): twelve «Как решать» lessons`

**Сдаёт исполнитель:** слепой лист — только условия двенадцати примеров без решений («После скидки 30 % рюкзак стоит 1400 руб. Сколько он стоил?», «2484 : 23», …), рядом с отчётом; строку о том, что формы тестов не открывались. **Делает проверяющий:** до чтения дифа решает двенадцать примеров и сверяет ответы с текстами уроков; сверяет каждую строку урока со спекой знак в знак; проверяет, что каждая строка — верное утверждение и что пример относится к видам урока. Расхождение текста со спекой исправляется; ошибка в самом тексте спеки — в отчёт контролёру (текст меняется только через §3.5). Итог исполнитель вносит в `review-log.md`.

---

### Task L22: завершение потока — симуляции на всех видах, минимумы банков, сверка реестра

**Files:**
- Modify: `tests/sim/logic-ladder.sim.test.ts`, `tests/sim/logic-review.sim.test.ts`, `src/modules/verbal/banks.test.ts`, `src/modules/tasks/registry.test.ts`
- Create: `tests/sim/logic-patterns.sim.test.ts`
- Delete: `src/modules/tasks/stub.ts`, `src/modules/tasks/stub.test.ts`

**Interfaces:**
- Consumes: всё из L1a–L21.
- Produces: —

**Spec:** §4.10 (строки `logic-ladder`, `logic-patterns`, `logic-review`), §3.2 (минимумы), §12.2 (строка «Реестр»), §12.3, §13.2 (абзац «Заготовки»), «Протокол симуляции», Р23.

- [ ] **Step 1: Write the failing test.**
  - `registry.test.ts`: ни одно определение не заготовка — фильтр `isStub` убирается, проверки названий и G10 идут по всем 58 видам; `EXERCISE_D_RANGE[e]` равен `{ min: наименьшая dMin, max: наибольшая dMax }` видов `patternsOf(e)` для восьми упражнений; у каждого `lesson` вида есть урок в `LESSONS`, и `LESSONS[id].patterns` равен множеству видов реестра с этим уроком; `patternNames` отвечает на все 58 видов и 11 тренировочных семейств.
  - `banks.test.ts`: `minimumProblems(FULL_BANKS)` — пустой массив; `lintBanks(FULL_BANKS)` — пустой массив; на полных банках 200 тестов `buildMock` и по 100 наборов `assembleSet` для `words`, `proverbs`, `inference` строятся без повторов записей.
  - `logic-ladder`: тот же ученик (`tests/sim/models/logicLearner.ts`, модель §4.10) и те же пороги для «Процентов и дробей» и «Задач» (800 заданий, зёрна 1–10): успех в заданиях 201–800 в среднем — от 0,70 до 0,85, у каждого зерна — от 0,66 до 0,88; средний рейтинг заданий 601–800 выше, чем заданий 201–400, и не ниже 1300. Слова и банки в этих упражнениях не участвуют; время ожидания — 120 с на тест, упражнения — отдельными тестами.
  - `logic-patterns`: 60 наборов «Задач» при постоянном рейтинге 1300 (исходы — успех с вероятностью 0,75, рейтинг не обновляется): ни один доступный вид не отсутствует дольше 56 заданий подряд; доля любого вида — не больше 35 % заданий; двух заданий одного вида подряд нет.
  - `logic-review`: в дни 7, 14, 21, 28 вместо набора — `buildMock`: неверные ответы (`answered: true`) начинают цепочки, задания без ответа — нет; у заданий теста нет признака повторения; в следующих наборах по-прежнему не больше двух повторений и сроки не раньше 1-го, 3-го и 7-го дня.
- [ ] **Step 2: Run it to see it fail.** `npx vitest run src/modules/tasks/registry.test.ts src/modules/verbal/banks.test.ts` и `npm run test:sim -- logic-` → FAIL там, где остались заготовки, банк меньше минимума или нет файла `logic-patterns` (если всё уже слито — падает только новая симуляция).
- [ ] **Step 3: Implement.** Удаляется `stub.ts` с тестом; реестр больше его не импортирует. Никакие D, лимиты и пороги не правятся: расхождение `EXERCISE_D_RANGE` с реестром или непроходящая симуляция — по Р23, с таблицей чисел в отчёте.
- [ ] **Step 4: Run tests / gate.** `npm run lint && npm run typecheck && npm run test:coverage && npm run test:sim` → зелёно; покрытие `engine` и `modules` 100 %; `git grep -n 'не реализовано' src` пуст. В отчёт — таблицы симуляций по зёрнам и итог `docs/content/review-log.md` (по банкам: сдано, удалено, осталось).
- [ ] **Step 5: Commit.** `test(sim): ladders for percent and problems, pattern rotation; bank minimums and registry checks on`

---

## Самопроверка плана

**1. Разделы спеки, за которые отвечает поток L (§13.2, «Кто отвечает за разделы спеки») → задачи.**

| Раздел | Задача |
|---|---|
| §2.1 (размеры наборов), §2.3 | L1a |
| §2.4 | L1b |
| §2.2, §2.6 | L2a (каркас, общие правила), L2b (их проверка G1–G10) |
| §2.5 | L4a; §2.8 — L4b |
| §2.7 | L3 |
| §2.9 | L5a, L5b, L6a, L6b |
| §2.10 | L7a, L7b, L8a, L8b; таблица покрытия числовых типов — проверяется видами этих задач и L6b, L9a, L10 |
| §2.11 | L9a (адаптер, разбор, `s_replace`), L9b (`composeSeriesSet`) |
| §2.12 | L10 |
| §2.13 | каждая задача видов; семейства рядов — L9a; виды банков — L12; сверка всех 58 — L22 |
| §3.1–§3.3, §3.7 | L12 (линт 9 — L11) |
| §3.4, §3.5 | L12 (малые банки), L13a–L17, L11 (списки слов), L21 (уроки) |
| §3.6 | L11 |
| §3.8 | L15b (банк), L20 (места) |
| §3.9 | L12 (исключение записи в `pickBankItem`), L19a (`assembleSet`, цепочки), L20 (`buildMock`); `FlaggedItem` — L1a |
| §4.1–§4.3, §4.9 | L18 |
| §4.4, §4.6 | L19a |
| §4.8 (тексты) | L21 |
| §4.10 | L18 (`numseries-pace`), L19b (`logic-ladder` и `logic-pace` на «Устном счёте», `logic-review`), L22 (остальное) |
| §5.1, §5.2, §5.4 | L20 |
| §12.1 | L1a (пороги и проект `sim`) |
| §12.2, §12.3 | L2b и задачи видов; L12–L17 |
| §12.6 | L18, L19b, L22 |

Не в потоке L и здесь не планируется: `SessionKind`, `BLOCK_MODULE_IDS`, `isCountedSession`, `deriveRatings` (I1a, I1b); `EXERCISES` и `moduleTitles` (U4b); `setMinutes`, `isMockDue`, `planLogic` (`engine/dayPlan.ts` — U6, I3, I5a); `session/taskSet.ts` (I2a); экраны.

**2. Согласованность типов между задачами.**
- `AnswerSpec`, `Rational` создаёт L1b в `tasks/types.ts`; L2a дописывает туда же `Prompt`, `TaskItem`, `PatternDef` — второй аргумент `showAnswer` и `answerLine` задан строением (`options`, `order`), поэтому L1b не ждёт L2a.
- `ColumnLayout` объявляет L2a (заготовка `arith/column.ts`), функции дописывает L4a: `TaskItem.column` компилируется с самого начала.
- `PatternStat` объявляет L18, `logicSet.ts` (L19a) реэкспортирует: имя и путь импорта спеки сохранены.
- `ReviewDue` (L19a) потребляют L9b и L19b; `SetSlot` (L19a) — `assembleSet` и I2a; `SeriesSetItem` (L9b) по строению равен `SetItem` (§11.4).
- `seriesTask(item, targetD)` — одна сигнатура в L9a, L9b, L20; `buildMock(…, { slots })` — в L20 и L22.
- Вердикт силлогизма — литералы `'true' | 'false' | 'unknown'` и в `logic/syllogism.ts` (L11), и в `Verdict3` (L12): L11 не зависит от L12.
- Каждый файл видов экспортирует `DEFS`; реестр после L2a не меняется до L22 (удаление `stub.ts`).

**3. Review Focus → тесты.**

| № | Где проверяется |
|---|---|
| 1 неверный ключ | L2b (`checkItem`, G2), шаг 1 задач L3–L10; L11 (таблицы форм против перебора); L4a (свойства записи); L21 (слепое решение примеров) |
| 2 два ответа | L6a (`p_smallest`, зазор 1/200), L9a (`s_replace`, перебор), L10 (пары), L13b и L16b (поиск второго ответа проверяющим), L12 (линты 3, 6) |
| 3 край диапазона | L2b (G3, G7, G9, `UNIT_LABELS`), листинг по 10 заданий на ступень в L3–L11, L2a (`answerLine`, `count`), L6b (косвенные падежи) |
| 4 другая запись | L1b (таблицы §2.4, семь знаков тире, «½», «50 %», `exact`, `round`, `thousands`, режим `mock`), G8 в L2b |
| 5 спорный ключ | «Протокол банка» в L12–L17, L11 (формы слов), L21; линты L12; общий тест минимумов и линтов L22 |

**4. Соразмерность.** 35 задач: каждая — один исполнитель и одно ревью. Самые крупные — L2a (много мелких файлов по одному образцу), L4a (один алгоритм), L8b (пять видов), L12 (каркас и около 76 записей), L19a (три файла правил); делить их дальше — значит резать по живому: внутри каждой общий тест или общий протокол. Самые мелкие — L9b и L14b; они отдельны из-за зависимостей, а не из-за объёма. Значения таблиц в план не переписаны: задачи ссылаются на разделы спеки, а в плане стоят только решения, которых в спеке нет, и контрольные числа тестов.

**5. Что исправлено по итогам самопроверки.**
- В L19a добавлена зависимость от L11 и L12 (`assembleSet` проверяется на `l_rel` и малых банках); в таблице зависимостей L9b и L19b ждут L19a.
- У L20 убрана зависимость от L3 и L4: в местах теста нет видов `m_*` и `w_*`.
- В L22 добавлены сверка `LESSONS` с реестром (зависимость от L21) и дни «Как на тесте» в `logic-review` (зависимость от L20): проверка §4.10 «в „Как на тесте“ повторений нет» в L19b невозможна — `buildMock` тогда ещё нет.
- Листинг и слепой лист запускаются через vitest с переменной окружения: в проекте нет исполнителя TypeScript вне vitest.
- Правило G1 «95 % различных» для видов с конечной таблицей заменено решением Р10; `unitLabel` «дней» и «лет» из примеров спеки — решением Р5.
