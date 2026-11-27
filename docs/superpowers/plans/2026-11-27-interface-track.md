# Простой интерфейс, результаты и стыковка: потоки U и I — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перевести тренажёр на интерфейс 0.4.0 — верхняя панель, две карточки дня, одна карточка результата на упражнение простыми словами, оформления «тетрадь» и «прибор» — и состыковать его с содержанием «Счёт и логика» и «Как на тесте» (данные, наборы в сессии, экраны, e2e, выпуск), не сдвинув ни одного пикселя и ни одной миллисекунды на экранах сигналов.

**Architecture:** Сессионный слой считает числа и идентификаторы (`resultModel`, `checkResult`, `mockResult`, `instructionView`, `cardDone`), каталог `src/session/wording/` превращает их в точные строки спеки, компоненты `src/ui` только рисуют модели по макету. Контроллер получает фиксированное число частей, шаги `rest`, `result`, `task_set`, `mock_block`, `mock_result` и явный разбор `plan.kind` вместо булева `counted`; план дня (`engine/dayPlan.ts`) — чистая функция истории до сегодня. Данные только добавляются: миграция 0003, новые виды сессий и модулей, кэш `exercise_state`.

**Tech Stack:** Tauri 2, TypeScript (strict), React 19, Vite 8, SQLite (sqlx-миграции), Vitest 5 + fast-check, Playwright 1.56 (`retries: 0`); новые пакеты — только `@fontsource/golos-text`, `@fontsource/ibm-plex-mono`, `@fontsource/caveat` версии 5.3.0.

**Spec:** docs/superpowers/specs/2026-11-27-logic-and-simple-ui-design.md (дальше «спека», ссылки вида §7.4). Макет — `docs/design/mockup.html` (кадры 1а–15б, у каждого `data-screen`). План потока L — `docs/superpowers/plans/2026-11-27-logic-track.md` (35 задач); его раздел «Новые интерфейсы (нет в спеке)» и решения Р1–Р25 обязательны для швов. Номера задач L ниже — по этому плану (L1a, L1b, L2a, L4a, L9a, L9b, L19a и так далее).

Задачи в файле стоят **в порядке выполнения и слияния**. Идентификаторы — из §13.2 спеки; где задача разделена, к номеру добавлена цифра или буква (таблица соответствия — в «Порядке и зависимостях»).

## Global Constraints

- **Неприкосновенные файлы** (§1.3): `src/runtime/canvasRenderer.ts`, `memoryRenderer.ts`, `reactionRunner.ts`, `frameClock.ts`, `input.ts`, `focusGuard.ts`, `memoryPresenter.ts`, `src/ui/frameSampler.ts`, `src/engine/reaction/*`, `src/engine/adaptive.ts`, `windowFloor.ts`, `readiness.ts`, `elo.ts`, `itemLimit.ts`, `src/modules/numseries/families.ts`, `check.ts`, прежние миграции `src-tauri/migrations/0001_init.sql`, `0002_logic_item_time_limit.sql`. «Не тронут» значит: `git diff --stat 5483880 -- <пути>` пуст (коммит `5483880` — версия 0.3.0). Эту команду исполнитель запускает перед коммитом каждой задачи и прикладывает вывод к отчёту; ревьюер повторяет.
- **Экраны сигналов** (`ReactionView.tsx`, `MemoryView.tsx`, `TableView.tsx`, `NumSeriesView.tsx`): логика, таймеры, метки кликов, перемешивание, классы и атрибуты (`.reaction canvas`, `.table-grid[data-task]`, `.table-cell[data-value][data-color]`, `.memory-response[data-e2e-answer]`, `.memory-cell[data-cell]`, `[data-frame-ms]`) не меняются. Разрешено одно: атрибут `data-screen` на корне (U1) и оформление вокруг по §9.6. Шрифт холста — `'Segoe UI', Arial`. `timing.spec.ts` не меняется.
- **`Session.tsx`**: маршрутизация шагов и Esc для блоков реакции, таблиц и памяти не меняются (`canStop`, `escapeBlock`, бесплатный перезапуск, подсказка об использованном перезапуске, фокус на заголовке). Разрешённые изменения — только перечисленные в §1.3 (строка про `Session.tsx`).
- **Замороженная «Проверка»:** `planDiagnostic`, `DIAGNOSTIC_PARAMS`, `DIAGNOSTIC_VOLUME`, шесть форм рядов, `diagnosticResults`, `parseResults`, поля `resultsJson` — как в 0.3.0. Файл `src/session/__snapshots__/blocks.test.ts.snap` не меняется ни в одной строке (`git diff --exit-code 5483880 -- src/session/__snapshots__/blocks.test.ts.snap`). Снимок прогона проверки из задачи U1 (`src/session/__snapshots__/diagnosticRun.test.ts.snap`) после U1 тоже не меняется.
- **Тексты правил модулей** (`ReactionModule.instruction`, `tableInstruction`, `memoryInstruction`, `MEMORY_SPAN_INSTRUCTION`, `seriesDiagnosticInstruction`, `blockInstruction`) возвращают строки 0.3.0. В `src/modules/reaction/*.ts` меняется только поле `title` (U4b2).
- **Решение контролёра о клавишах на экране правила:** строки клавиш несут значение («F — красный круг») везде, где его можно вывести из параметров самого блока в новом `instructionView` без правки замороженных файлов модулей: «Реакция с выбором», «Цвет и слово», «Смена правил», «Реакция при помехах» в режиме выбора. В остальных упражнениях клавиши показаны без значений, а что они значат — сказано в тексте правила. (Это шире §8.4, где значение бралось только из подсказки `legend`; разбор `legend` не делается.)
- **Макет и спека:** на внешний вид (токены, размеры, отступы, компоновка, вид компонентов) отвечает макет; на правила, поведение, имена и смысл текстов — спека. Согласованные расхождения — §9.8. Числа, заголовки заданий и тексты правил в кадрах макета условные.
- **Корень 16 px.** `html` и `body` остаются 16 px. База 18 px — в px на контейнере новых экранов (`.app-chrome { font: 400 18px/1.55 var(--font-ui) }`); все размеры новых экранов в px; селекторы новых кнопок, полей и ссылок начинаются с `:where(.app-chrome)`. Цвета компонентов — только через токены §9.3.
- **Простой язык.** Все строки для пользователя — в `src/session/wording/` (плюс `LOGIC_RULES`, `LOGIC_KEYS` в `instructionView.ts` по §8.4). Тексты берутся из спеки дословно; число и единица — через неразрывный пробел (`noBreakUnits`), минус — «−» (U+2212), запятая в дробях, кавычки «…» и „…“. Словарный линт §12.4 (список слов — там же) зелёный для каталога и, с задачи I6b, для текста каждого экрана. Строка, которой в спеке нет, пишется в том же стиле и называется в отчёте задачи.
- **Одно главное действие на экран.** Главная кнопка — `data-action="primary"`, срабатывает по Enter, несёт значок `<kbd>Enter</kbd>`, доступное имя «{подпись} (Enter)»; вторая — `data-action="secondary"`; выход из сессии — `data-action="exit"`. Enter не срабатывает, когда фокус на другой кнопке, ссылке или поле (`fromControl`). Корень каждого экрана несёт `data-screen` (§8.14). Тесты e2e управляют только по меткам; тексты — только для проверки содержания.
- **Слои** (§11.1): `engine` не импортирует `modules`, `runtime`, `ui`, `data`, `platform`; `modules` импортируют только `engine`; `ui` не содержит формулировок результата. `eslint.config.js` не ослабляется. Индексация `Record<ModuleId, …>` значением `ExerciseId` — только после сужения `isModuleId`; приведением типа не обходить.
- **Покрытие:** `src/engine/**` и `src/modules/**` — 100 % (строки, ветви, функции, операторы). Пороги по путям, проект vitest `sim`, скрипт `test:sim` и шаг CI ставит задача L1a потока L — единственная, которая для этого меняет `vitest.config.ts`, скрипты `package.json` и `ci.yml`; задачи этого плана их не трогают. fast-check — 1000 прогонов на свойство.
- **e2e:** `retries: 0`. Нестабильный тест — дефект: чинится причина, повтор и `waitForTimeout` «на всякий случай» не добавляются.
- **Данные:** миграция только добавляет; строки истории не переписываются; новые столбцы допускают NULL. Закреплённые файлы `tests/fixtures/export-0.2.0.json` и `export-0.3.0.json` восстанавливаются во всех задачах после I1b.
- **Публичный репозиторий:** в коде, тестах, снимках и документах нет названий организаций, стран и имён людей; нет заданий из опубликованных форм тестов и нет их списков или хэшей. Исполнители опубликованные формы не открывают. Единственное исключение из правила о названиях — тексты лицензий шрифтов в `public/licenses/`: они копируются байт в байт, строки об авторских правах в них обязательны.
- **Шрифты** — пакеты `@fontsource/*` 5.3.0 в `dependencies` с точной версией; тексты их лицензий лежат в `public/licenses/` и попадают в сборку.
- **Снимки экранов.** Каждая задача с экраном добавляет в `tests/e2e/screens.spec.ts` названные снимки (`shot(page, имя)`, папка `test-results/screens`) в окне 1280 × 800, а для экранов сессии — ещё и 1280 × 720 (суффикс `-720`). Исполнитель открывает PNG, сверяет с кадром макета (кадр снимается тем же Playwright с `docs/design/mockup.html`, элемент `[data-screen="…"]`) и прикладывает пути к отчёту. Список имён — §12.5; полный набор и проверки собирает I6b.
- **Гейт** после каждой задачи: `npm run lint && npm run typecheck && npm run test:coverage && npm run e2e`, вывод без предупреждений. После L1a симуляции в `test:coverage` не входят: задача, которая меняет `src/engine`, `src/modules`, `src/session` или `tests/sim`, запускает ещё `npm run test:sim`. Если меняются Rust или миграции — ещё `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace -- -D warnings`, `cargo test --manifest-path src-tauri/Cargo.toml --workspace` (тесты миграции собираются только под Windows: если локально не собираются, исполнитель пишет это в отчёте, а ревьюер смотрит сборку Windows в CI).
- **Версия** остаётся 0.3.0 до задачи I7.
- **Переделка тестов** — часть задачи, которая меняет поведение. У каждой задачи назван список файлов тестов и правило: тест удаляется вместе с удалённой функцией или экраном; тест потока переписывается на новые шаги; проверка строки переписывается на точный текст спеки. Формулировка «починить упавшие тесты» без списка запрещена.
- **Коммит** — один на задачу, сообщение в стиле conventional commits, в конце ровно две строки:
  ```
  Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01DyMAoKiN9vQVwkteAH8CG1
  ```
  `git push` и слияние делает контролёр.

## Review Focus

1. **Обновление длинной истории 0.3.0 и восстановление файлов 0.2.x и 0.3.0.** Условие: база с месяцами истории (все 11 модулей, проверки, самочувствие) открыта версией 0.4.0, либо на чистую установку восстановлен файл экспорта 0.2.0 или 0.3.0. Ожидание: ни одна строка не изменилась; уровни и рейтинги семейств те же, что считала 0.3.0; у прежних упражнений «обычно» есть с первого дня; блоки до 0.3.0 без полосы — отдельный вариант; сессия 0.3.0, сделанная сегодня до обновления, делает карточку «Реакция и внимание» сделанной; ошибки в рядах до 0.4.0 повторений не запускают. Тесты: I1a (`cargo test`: `upgrades_a_0_3_0_database`; `sqliteRepository.test`: три миграции подряд), I1b (`importBundle.test`: оба закреплённых файла; `export.test`: кэши равны закреплённым `caches-0.3.0.json`), U3a (`resultModel.test`: история формата 0.3.0 и блоки без полосы; I1b повторяет его на закреплённых файлах), U6b (`homeModel.test`: тренировка 0.3.0 сегодня), I6a1 (E6).
2. **Карточка результата, в которой слова спорят с числами.** Условие: любое сочетание числа, «обычно», ошибок, прерванных и ненадёжных частей, смены уровня. Ожидание: вердикт следует из показанных (уже округлённых) чисел; совет не противоречит вердикту и строкам «Подробнее»; слова о сложности получают причину, когда расходятся с вердиктом; одно упражнение — одно число на карточке, в конце карточки дня, на главной и в «Результатах». Тесты: U3b (свойства согласованности §7.12 на порождённых исходах), I2a1 (то же для наборов), U4b1 (`controller.test`: строки конца карточки берут готовый вердикт), U6b (`doneLine`), U8a (`resultsModel.test`: «обычно сейчас» равно числу после слова «обычно» на карточке), I5a (балл, уровень, строки и советы из одного списка заданий).
3. **Части реакции в «Проверке» изменились хоть в чём-то.** Условие: любая задача, трогающая `controller.ts`, `blocks.ts`, `steps.ts`, стили или шрифты. Ожидание: состав, параметры, зёрна, порядок, испытания, подсчёт и `resultsJson` проверки — как в 0.3.0; пиксели и вычисленные стили экранов сигналов прежние; время реакции в пределах кадра. Тесты: U1 (снимок прогона проверки `diagnosticRun.test.ts.snap`, снятый на коде 0.3.0 и дальше неизменный), снимок `blocks.test.ts.snap`, U2a (вычисленные стили и пиксельная сверка экранов сигналов), I6a2 (E7, E12), проверка неприкосновенных файлов в каждой задаче.
4. **Одна карточка сделана, другая нет — и полночь.** Условие: карточка 1 сделана, карточка 2 начата и брошена; тренировка начата в 23:50 и закончена в 00:10; приложение простояло открытым на главной до следующего дня. Ожидание: сессия и её блоки относятся к местному дню начала сессии (`startedAt`); сделанная карточка показывает строку «Сделано · …», начатая — «Продолжить» и остаток плана (состав не пересчитывается); Enter запускает первую несделанную; после полуночи обе карточки новые; строка «Ещё не сделано: …» в конце карточки соответствует дню начала сессии. Тесты: U6b (`dayPlan.test`, `homeModel.test`, `Home.test`: смена даты при возврате фокуса), U4b1 (`otherCardLine`), I3 (остаток набора после Esc; остаток плана равен исходному минус сделанное), I6a2 (E8).
5. **Только клавиатура в окне 1280 × 720.** Условие: мыши нет; окно 1280 × 720. Ожидание: любой экран проходится клавишами (Enter — главная кнопка; Tab — сверху вниз, главная кнопка первая среди кнопок; Esc — пауза или назад; 1…5, Пробел, стрелки — по §8.13); фокус всегда виден; Enter на ссылке или второй кнопке не запускает главную; экраны сессии из §9.7, п. 5 помещаются без прокрутки. Исключение — экраны сигналов таблиц и клеток памяти: они на мыши, как в 0.3.0, и не меняются. Тесты: в каждой задаче с экраном — модульный тест Enter и `fromControl`; U2b (панель с клавиатуры); I6a2 (E13 — день без мыши); I6b (`expectFitsViewport` в 1280 × 720).

## Порядок и зависимости

**Соответствие задачам спеки (§13.2).** Разделены: U2 → U2a (стили, шрифты, заморозка экранов сигналов) и U2b (панель и маршруты): заморозка пикселей ревьюится отдельно от навигации. U3 → U3a (числа) и U3b (строки). U4a → U4a1 (чистый `instructionView` и каталог `EXERCISES`) и U4a2 (части и отдых в контроллере). U4b → U4b1 (результат на упражнение) и U4b2 (самочувствие, `plan.kind`, названия). U5 → U5a (правило, отдых, результат, конец карточки) и U5b (служебные экраны и ошибки). U6 → U6a (состав карточки 2 в движке; **идёт раньше U4**, см. ниже) и U6b (план дня и главная). I1 → I1a (миграция, строки, репозитории) и I1b (файл экспорта, кэши, закреплённые файлы). I2a → I2a1 (чистый `taskSet`) и I2a2 (контроллер). I4 → I4a (разбор ошибок, отметка) и I4b (уроки) — у них разные зависимости. I2b → I2b1 (компоненты экрана набора) и I2b2 (набор в сессии, страница результата, «Упражнения»). I6a → I6a1 (E1–E6) и I6a2 (E7–E13). Итого 32 задачи вместо 21.

**Перестановки и переносы (решения плана):**
- U6a идёт сразу после U1: правило числа частей (U4a2) требует, чтобы у каждого сегмента с бюджетом было упражнение из `NOMINAL_PART_MS`; новый состав карточки 2 это обеспечивает.
- Каталог `EXERCISES` создаётся в U4a1 (он нужен `instructionView` и формулировкам U3b), а `moduleTitles` и `title` переводятся на новые названия в U4b2, как в спеке.
- Задача, которая вводит новый шаг контроллера, в том же коммите даёт ему рабочую ветку в `Session.tsx`: простой семантический компонент (верный `data-screen`, данные модели текстом, действия с `data-action`), чтобы приложение и e2e оставались рабочими. Оформление по макету делает задача экрана. Поэтому `Rest.tsx` появляется в U4a2, `ResultCard.tsx` и `CardDone.tsx` — в U4b1 (в спеке — «новые» в U5), а U5a их оформляет. Для шагов, до которых из интерфейса пока нельзя дойти (`task_set` до I2b2, `mock_block` и `mock_result` до I5b), ветка — заглушка `StepPending`; I5b удаляет её.
- Карточки упражнений «Счёт и логика» в разделе «Упражнения» переезжают из I3 в I2b2: иначе до экрана набора нельзя дойти ни человеку, ни e2e.
- Подключение карточки «Как на тесте» на главной (`homeModel`) переезжает из I5a в I5b: до появления `MockView` тест нельзя запускать из интерфейса.
- Ключи настроек, `SessionKind` (плюс `logic`, `mock`) и `BLOCK_MODULE_IDS` — в I1a (нужна только L1a), чтобы U6b и U9 не ждали L18. Поток L эти два списка не расширяет (его решение Р1): иначе ломается `typecheck` в `src/ui/progressModel.ts` и `src/data/bundleSchema.ts`.

| № | Задача | Зависит от | Файлы | Свои / общие |
|---|---|---|---|---|
| U1 | метки, бот, снимок проверки | L1a (слита в ветку) | `ui/screens/*`, `ui/views/*`, `ui/App.tsx`, `tests/e2e/*`; новые `ui/screenIds.ts`, `session/diagnosticRun.test.ts` | общие |
| U6a | состав карточки 2 в движке | U1 | `engine/planner.ts`, `phases.ts`, `layouts.ts`, `session/controller.ts` (одно правило), `ui/homeModel.ts`, `tests/sim/planner.sim.test.ts`, `tests/e2e/flows.spec.ts` | общие |
| U2a | токены, шрифты, лицензии, `stimulus.css`, `data-world` | U1 | `ui/theme.css` → `ui/styles/*`, `main.tsx`, `ui/App.tsx`, `ui/bootstrap.ts`, `package.json`; новые `ui/fonts.ts`, `public/licenses/*`, `docs/THIRD_PARTY.md` | общие |
| U2b | верхняя панель, маршруты | U2a | `ui/App.tsx`, `ui/screens/*` (кнопки навигации); новый `ui/TopBar.tsx` | общие |
| U3a | `verdict.ts`, `resultModel.ts` | L1a | новые `engine/verdict.ts`, `session/resultModel.ts` | свои |
| U4a1 | `EXERCISES`, `instructionView` | L1a | `modules/registry.ts` (добавление), `session/blocks.ts` (экспорт `plainInstruction`); новые `session/instructionView.ts`, `session/wording/instruction.ts` | почти свои |
| U3b | формулировки результата и отдыха, словарь, линт | U3a, U4a1 | новые `session/wording/{index,result,rest,glossary}.ts` | свои |
| U4a2 | контроллер: части, отдых, шаг правила с моделью | U1, U6a, U3b, U4a1 | `session/controller.ts`, `steps.ts`, `blocks.ts`, `ui/screens/Session.tsx`, `ui/views/Instruction.tsx`, `tests/sim/session-*`; новый `ui/views/Rest.tsx` | общие |
| U4b1 | контроллер: результат на упражнение, конец карточки | U4a2 | `session/controller.ts`, `steps.ts`, `ui/screens/Session.tsx`, `ui/views/Done.tsx`; новые `session/cardDone.ts`, `wording/cardDone.ts`, `ui/views/ResultCard.tsx`, `CardDone.tsx`; удаляется `BlockSummary.tsx` | общие |
| U4b2 | самочувствие убрано, `plan.kind`, новые названия | U4b1 | `session/controller.ts`, `steps.ts`, `modules/registry.ts`, `modules/reaction/*.ts` (`title`), `tests/e2e/bot.ts`; удаляется `Wellbeing.tsx` | общие |
| I1a | миграция 0003, строки, репозитории, ключи настроек, виды сессий | L1a | `data/rows.ts`, `repository.ts`, `sqliteRepository.ts`, `memoryRepository.ts`, `repository.contract.ts`, `engine/types.ts`, `engine/derive.ts`, `src-tauri/src/lib.rs`; новая миграция | общие |
| U5a | «прибор»: правило, отдых, результат, конец карточки | U2b, U4b2 | `ui/views/Instruction.tsx`, `Rest.tsx`, `ResultCard.tsx`, `CardDone.tsx`, `styles/device.css`; новые `KeyCaps.tsx`, `Badge.tsx`, `ResultPanel.tsx`, `Details.tsx`, `Mark.tsx`, `testing/ScreenGallery.tsx` | общие |
| U5b | пауза, уведомления, усталость, ошибки, проверка компьютера | U5a | `ui/screens/Session.tsx`, `ui/App.tsx`, `ui/views/Prompts.tsx`, `Warnings.tsx`, `session/steps.ts`; новый `wording/service.ts` | общие |
| U6b | план дня (карточка 2), главная | U6a, U4b2, U3b, U2b, I1a | `ui/homeModel.ts`, `screens/Home.tsx`, `tests/e2e/flows.spec.ts`; новые `engine/dayPlan.ts`, `wording/home.ts`, `ui/views/DayCard.tsx` | общие |
| U7 | «Проверка»: начало, результат | U5a, U6b | `session/controller.ts` (шаг `done`), `ui/views/Done.tsx` → `CheckDetails.tsx`, `ui/screens/Session.tsx`; новые `session/checkResult.ts`, `wording/check.ts`, `ui/views/CheckResult.tsx`, `Intro.tsx` | общие |
| U8a | «Результаты»: разделы 3–5, страницы упражнения и проверки | U2b, U3b, U7 | `ui/App.tsx` (маршруты); новые `ui/resultsModel.ts`, `wording/results.ts`, `screens/Results.tsx`, `ResultsExercise.tsx`, `ResultsCheck.tsx` | почти свои |
| U8b | прежний «Прогресс» в «Подробнее» | U8a | `ui/screens/Progress.tsx`, `progressModel.ts`, `session/assessment.ts`; удаляется `ReadinessBlock.tsx` | общие |
| U9 | «Настройки», «Упражнения» (карточка 2 и память) | U2b, I1a, U4b2, U6b | `ui/screens/Settings.tsx`, `views/RestoreSection.tsx`, `ui/restore.ts`, `ui/App.tsx`; новые `screens/Exercises.tsx`, `exercisesModel.ts`, `views/Segmented.tsx`; удаляется `Free.tsx` | общие |
| I1b | состояния упражнений, файл экспорта, кэши, закреплённые файлы | I1a, L18 | `data/*`, `engine/derive.ts`; новые `tests/fixtures/*`, `scripts/make-fixture.mjs` | общие |
| I2a1 | `taskSet.ts`, наборы в модели результата и на экране правила | L1b, L2a, L3, L9a, L9b, L12, L18, L19a, U3b, U4a1, I1b | `session/blocks.ts`, `steps.ts`, `resultModel.ts`, `wording/result.ts`, `instructionView.ts`; новый `session/taskSet.ts` | общие |
| I2a2 | наборы в контроллере | I2a1, U4b2 | `session/controller.ts`, `engine/planner.ts`, `ui/screens/Session.tsx`; новый `ui/views/StepPending.tsx` | общие |
| I2b1 | компоненты экрана набора | I2a2, L4a | `styles/paper.css`, `testing/ScreenGallery.tsx`, `main.tsx` (проба); новые `ui/views/{TaskSetView,TaskPrompt,AnswerField,OptionList,SolutionSteps,Sheet,TimeBar}.tsx` | почти свои |
| I2b2 | набор в сессии, страница результата «тетради», наборы в «Упражнениях» | I2b1, L12 (малые банки), U5a, U9 | `ui/screens/Session.tsx`, `ui/views/ResultCard.tsx`, `CardDone.tsx`, `exercisesModel.ts`, `session/{blocks,steps,controller}.ts`, `main.tsx`, `tests/e2e/bot.ts`; новые `ui/views/ResultPage.tsx`, `testing/e2eBanks.ts` | общие |
| I3 | карточка «Счёт и логика», раздел 2 «Результатов» | I2b2, U6b, U8a, L3–L11 | `engine/dayPlan.ts`, `ui/homeModel.ts`, `resultsModel.ts`; новый `tests/sim/day-plan.sim.test.ts` | общие |
| I4a | разбор ошибок, «Задание с ошибкой?» | I2b2, U9 | `session/controller.ts`, `ui/screens/Session.tsx`, `screens/Settings.tsx`; новый `ui/views/Mistakes.tsx` | общие |
| I4b | уроки в потоке и страница урока | I4a, L21 | `session/controller.ts`, `steps.ts`, `ui/views/Prompts.tsx`, `ui/App.tsx`, `exercisesModel.ts`; новые `ui/views/Lesson.tsx`, `screens/LessonPage.tsx` | общие |
| I5a | «Как на тесте» в сессии | L20, I3 | `session/controller.ts`, `steps.ts`, `engine/dayPlan.ts`; новые `session/mockResult.ts`, `wording/mock.ts` | общие |
| I5b | «Как на тесте» на экране | I5a, I4a | `ui/screens/Session.tsx`, `ui/homeModel.ts`, `resultsModel.ts`, `exercisesModel.ts`, `tests/e2e/bot.ts`; новые `ui/views/{MockView,MockStrip,MockResult,LevelScale}.tsx`; удаляется `StepPending.tsx` | общие |
| I6a1 | e2e E1–E6 | все U, I1a–I5b | `tests/e2e/*` | общие |
| I6a2 | e2e E7–E13 | I6a1 | `tests/e2e/*` | общие |
| I6b | снимки, 1280 × 720, словарный линт по экранам | I6a2 | `tests/e2e/screens.spec.ts`, `fixtures.ts`; удаляется `styles/legacy.css` | общие |
| I7 | выпуск 0.4.0 | все, включая поток L | `docs/*`, файлы версии | общие |

**Волны.**
- **Волна 0 — после L1a, без остального потока L:** U1 → U6a → U2a → U2b. U1 начинается, когда L1a слита в ветку: до неё ни одна задача U не стартует (L1a переносит `plural` и `noBreakUnits`, ставит пороги покрытия и проект `sim`). Дальше волна 0 от потока L не зависит и общих с ним файлов не меняет.
- **Волна 1 — та же зависимость (L1a):** U3a → U4a1 → U3b → U4a2 → U4b1 → U4b2. Параллельно, в отдельной рабочей копии, — I1a (данные); она сливается между задачами U по очереди (общий с ними файл — только `controller.ts`: ветка «вид сессии пока не поддержан»).
- **Волна 2 — прежние упражнения в новом виде:** U5a → U5b → U6b → U7 → U8a → U8b → U9. После волны 2 карточка «Реакция и внимание» готова целиком. I1b сливается, как только готов L18.
- **Волна 3 — стыковка:** I2a1 → I2a2 → I2b1 → I2b2 → I3 → I4a → I4b → I5a → I5b. Здесь задачи ждут поток L: I2a1 — L1b, L2a, L3, L9a, L9b, L12, L18, L19a; I2b1 — L4a; I2b2 — малые банки L12; I3 — генераторы L3–L11 (карточка 1 в e2e играет любое упражнение); I4b — L21; I5a — L20. Полные банки L13a–L17 не нужны ни одной задаче до I7.
- **Волна 4:** I6a1 → I6a2 → I6b → I7; итоговое ревью всей ветки делает контролёр после I7.

## Новые интерфейсы (нет в спеке)

Всё, что ниже, спека не задаёт или задаёт без сигнатуры. План потока L сверяется с подразделом «Швы с потоком L».

**Метки и маршруты**
- `src/ui/screenIds.ts`: `export const SCREEN_IDS = [...] as const; export type ScreenId = (typeof SCREEN_IDS)[number]` — значения §8.14 плюс `boot-error` (не открылась база) и `load-error` (не загрузился раздел): у этих двух экранов §8.12 меток в §8.14 нет.
- `data-nav="home|results|exercises|settings"` — пункт навигации (в U1 — на прежних кнопках главной и «Назад», с U2b — на пунктах `TopBar`); `data-action="back"` — «Назад» на вложенной странице; `data-reason="timing|focus|error|restart"` на корне экрана `notice` (бот проходит только `timing` и `restart`); `data-exercise` на кнопке запуска упражнения в «Упражнениях».
- Помощники e2e в `tests/e2e/fixtures.ts`: `goTo(page, 'home' | 'results' | 'exercises' | 'settings')`, `primary(page)`, `screenIs(page, id)`, `expectFitsViewport(page, what)`.
- Проба e2e (как `probe=pzmr`): `?e2e=1&probe=task:{pattern}:{seed}:{targetD}` показывает один экран набора с этим заданием (I2b1) — для снимков конкретных видов.
- Галерея экранов e2e: `?e2e=1&probe=gallery:{имя}` рисует один экран по заготовленной модели (`src/testing/ScreenGallery.tsx`, реестр `GALLERY`; модели строятся настоящими функциями `wording`). Нужна для снимков состояний, до которых сценарий не доходит детерминированно (усталость, ошибка сохранения, «слабее обычного» с пометкой). Создаёт U5a, пополняет каждая задача экрана.
- `data-lint="off"` — элемент, текст которого словарный линт экранов не читает: текст правила модуля и строка «На отборе это называют» (I6b).
- `src/session/wording/task.ts` — слова экрана набора (§8.6); тексты подсказок берутся из `HINT_TEXT` потока L. `src/session/wording/service.ts` — пауза, уведомления, усталость, ошибки, проверка компьютера; `src/session/wording/instruction.ts` — строки экрана правила. В списке файлов каталога §7.3 этих трёх нет.
- `src/ui/styles/legacy.css` — временный файл с правилами прежних экранов (U2a); каждая задача экрана удаляет свои правила, I6b удаляет файл.

**Каталог и экран правила (U4a1)**
```ts
// src/modules/registry.ts
export interface ExerciseInfo { id: ExerciseId | 'mock'; title: string; about: string; cardLine: string; alias: string; world: 'paper' | 'device'; group: 'logic' | 'reaction' | 'memory' }
export const EXERCISE_ORDER: readonly (ExerciseId | 'mock')[];              // порядок таблицы §8.3
export const EXERCISES: Readonly<Record<ExerciseId | 'mock', ExerciseInfo>>;
// src/session/wording/instruction.ts — строки экрана правила: partsLine, partLabel, значки, «На отборе это называют: …», замены при показе
// src/session/instructionView.ts
export function keyMeanings(plan: Extract<BlockPlan, { kind: 'reaction' }>): (string | null)[];   // по одной на plan.keys; решение контролёра
// параметр o функции instructionView (§8.4) расширен необязательным полем warmup?: boolean — значок «Разминка» по BlockPlan не вывести
```

**Результат (U3a, U3b, U4b1)**
```ts
// src/engine/verdict.ts
export const USUAL_UNITS = 8; export const USUAL_DAYS = 60;
export type VerdictId = 'better' | 'usual' | 'worse' | 'first';
export type KeyKind = 'speed_ms' | 'miss_ms' | 'table_s' | 'memory_percent' | 'set_correct';
export function shownValue(kind: KeyKind, value: number): number;          // округление «как показано» (§7.2)
export function usualOf(past: readonly { at: string; value: number | null }[], at: string): number | null;
export function toleranceOf(kind: KeyKind, usual: number, n?: number): number;
export function verdictOf(kind: KeyKind, value: number, usual: number | null, n?: number): VerdictId;
// src/session/resultModel.ts (Verdict = VerdictId)
export type TipId = /* по строке таблиц §7.4 */ 'r_nogo' | 'r_wrong_key' | 'r_early' | 'r_missed' | 'r_slower' | 'r_uneven' | 'r_stroop_cost' | 'r_switch_cost' | 'r_noise_cost' | 'r_faster' | 'r_one_error' | 'r_clean' | 'r_few_errors'
  | 'd_early' | 'd_bias_early' | 'd_bias_late' | 'd_worse' | 'd_better' | 'd_even' | 't_unfinished' | 't_extra' | 't_slower' | 't_faster' | 't_no_extra' | 't_few_extra'
  | 'm_hard' | 'm_positions' | 'm_worse' | 'm_better' | 'm_good' | 's_timeouts' | 's_pattern' | 's_scattered' | 's_all_correct';
export type FlagId = 'unreliable_all' | 'unreliable_some' | 'interrupted' | 'boosted' | 'mix' | 'long_run' | 'slow_warmup' | 'fatigue' | 'no_sound' | 'calibration' | 'new_variant' | 'new_keys';   // порядок §7.7
export interface ResultFlag { id: FlagId; n?: number }
export interface DetailRef { id: DetailId; nums: readonly number[]; text: string | null; at: string | null }   // DetailId — по подписи строки таблицы §7.6
export interface WarmupToday { ms: number; usualMs: number | null; spreadMs: number | null; usualSpreadMs: number | null; days: number; slower: boolean }
// вход exerciseOutcome расширен двумя необязательными полями (нужны строкам §7.6 и пометке 7 §7.7); параметр items появляется в I2a1:
export function exerciseOutcome(i: { blocks: readonly BlockRow[]; items: readonly SetItemResult[]; history: ResultHistory | null; now: Date; planned?: number | null; warmup?: WarmupToday | null }): ExerciseOutcome;   // history = null — историю не удалось прочитать: usual и verdict равны null
export interface RestPart { penaltyErrors: number; missed: number; tableUnfinished: boolean; extraClicks: number | null; memoryPercent: number | null; clean: boolean }
export function restPart(block: BlockRow): RestPart;                       // числа для строки экрана отдыха (§7.8)
/** Вердикты результатов данных сессий по той же функции, что карточка: для главной и «Результатов». */
export function sessionOutcomes(blocks: readonly BlockRow[], sessions: readonly SessionRow[], sessionIds: readonly string[]): ExerciseOutcome[];
// src/session/cardDone.ts
export interface CardDoneModel { part: PartId | null; at: string; minutes: number; rows: ReadonlyArray<{ exercise: ExerciseId | 'warmup'; identity: ResultIdentity; verdict: Verdict | null }>; tip: { exercise: ExerciseId; ref: TipRef } | null; otherCard: PartId | null }
export function cardDone(i: { part: PartId | null; outcomes: readonly ExerciseOutcome[]; warmup: WarmupToday | null; startedAt: string; endedAt: string; otherCard: PartId | null }): CardDoneModel;
// src/session/wording/cardDone.ts
export function cardDoneView(m: CardDoneModel): CardDoneView;
```

**Контроллер**
```ts
// SessionStartOptions — кроме lessonsSeen и flaggedItems из §11.4:
otherCard?: PartId | null;            // несделанная вторая карточка дня на момент старта (строка «Ещё не сделано: …»)
// Esc в наборе (§8.7): тот же discardBlock
discardBlock(reason: DiscardReason, progress: number, answered?: readonly SeriesAnswer[] | readonly TaskAnswer[]): Promise<DiscardOutcome>;
export type DiscardOutcome = /* прежние три */ | { kind: 'set_saved'; solved: number; left: number } | { kind: 'set_restarted' };
// переходный вид шага done до задачи U7:
export type DoneView = { kind: 'card'; view: CardDoneView } | { kind: 'check'; legacy: LegacyCheckDone } | { kind: 'none' };
// src/session/wording/service.ts — пауза, уведомления, усталость, ошибки, проверка компьютера
export interface PauseView { line: string | null; notes: readonly string[]; primary: string }
export function pauseView(o: DiscardOutcome | null, world: 'paper' | 'device'): PauseView;
```

**План дня**
```ts
// src/engine/layouts.ts — третий аргумент: id сессий, где есть блок упражнения карточки 2 (§6.6)
export function trainingDayNumber(sessions: readonly { id: string; startedAt: string; kind: SessionKind }[], todayIso: string, card2Sessions: ReadonlySet<string>): number;
// src/engine/dayPlan.ts
export interface DaySession { id: string; kind: SessionKind; startedAt: string; endedAt: string | null }
export interface DayBlock { sessionId: string; module: BlockModuleId; flags: readonly BlockFlag[]; items: number }
export interface LogicDayInput { states: Record<LogicExerciseId, ExerciseState>; setDurationsMs: Readonly<Partial<Record<LogicExerciseId, readonly number[]>>> }
export interface MockDayInput { lastMockAt: string | null; logicDays: number; postponedOn: string | null; startedMocks: number }
export interface DayInput {
  today: string;                                        // ГГГГ-ММ-ДД, местный день
  phase: PhaseInfo;
  moduleStates: Record<ModuleId, ModuleState>;          // по истории до сегодня
  todaySessions: readonly DaySession[]; todayBlocks: readonly DayBlock[];   // сессии с днём startedAt = today и их блоки
  sessionsBefore: number;                               // сессий, начатых до сегодня (зёрна)
  diagnosticDates: readonly string[]; diagnosticsStarted: number; testDate: string | null; checkPostponedOn: string | null;
  layout: { primary: LayoutId; rotation: boolean; trainingDay: number }; testFormatRuns: readonly string[];
  logic: LogicDayInput | null;                          // null до задачи I3
  mock: MockDayInput | null;                            // null до задачи I5b
}
export function planLogic(i: { states: Record<LogicExerciseId, ExerciseState>; today: string; seed: number; phase: PhaseInfo }): SessionPlan;
export function setMinutes(exercise: LogicExerciseId, durationsMs: readonly number[]): number;
export function planMock(startedMocks: number): SessionPlan;              // seed = hashString('mock:' + (startedMocks + 1))
// src/engine/planner.ts
export function planFreeSet(exercise: LogicExerciseId, seed: number): SessionPlan;
```
Правила, которых в спеке нет: день сессии — местный день её `startedAt` (блоки наследуют день сессии) — для состояния карточек, «сделано сегодня», серии дней и `trainingDayNumber`; зерно плана карточки считается по `sessionsBefore`, а зерно продолженной карточки — `deriveSeed(зерно, 'resume:' + число сегодняшних сессий)`; у карточек «Проверка» и «Как на тесте» состояния `started` не бывает (их нельзя продолжить — только начать заново).

**Модели страниц**
```ts
// src/ui/resultsModel.ts
export interface ResultsRow { exercise: ExerciseId; title: string; now: string | null; then: string | null; word: string | null }
export interface LogicRow { exercise: LogicExerciseId; title: string; usual: string; word: string | null }
export interface ResultsModel { mock: MockSection | null; logic: readonly LogicRow[] | null; reaction: readonly ResultsRow[]; memory: { row: ResultsRow; spanLine: string | null }; checks: ReadonlyArray<{ diagnosticId: string; title: string; headline: string }> }
export interface ExercisePageModel { exercise: ExerciseId; title: string; alias: string; chart: ChartSpec | null; chartNote: string | null; usualLine: string | null; bestLine: string | null }
export function loadResultsModel(repo: Repository, now: Date): Promise<ResultsModel>;
export function loadExercisePage(repo: Repository, exercise: ExerciseId, now: Date): Promise<ExercisePageModel>;
// src/ui/exercisesModel.ts
export interface ExerciseCard { id: ExerciseId | 'mock'; title: string; about: string; last: string; plan: SessionPlan }
export interface ExercisesModel { groups: ReadonlyArray<{ id: 'logic' | 'reaction' | 'memory'; title: string; cards: readonly ExerciseCard[] }>; lessons: ReadonlyArray<{ id: LessonId; title: string }> }
// src/session/checkResult.ts
export interface CheckDetails { table: readonly CheckTableRow[]; lines: readonly string[]; readinessLine: string | null; deferredNote: string | null }
```

**Наборы (I2a1)**
```ts
// src/session/taskSet.ts — тонкий слой над потоком L: места набора даёт composeSet, задания — assembleSet, состояние после набора — applySet
export interface SetContext { exercise: LogicExerciseId; size: number; state: ExerciseState; ratings: ReadonlyMap<SeriesRatingKey, Rating>; history: readonly LogicItemRow[]; sessionKinds: ReadonlyMap<string, SessionKind> /* по blockId */; lessonsSeen: ReadonlySet<LessonId>; flagged: readonly FlaggedItem[]; today: number; blockSeed: number }
export function buildSet(ctx: SetContext): { items: SetItem[]; structTarget: number; lessons: LessonId[] };
export function scoreSet(items: readonly SetItem[], answers: readonly TaskAnswer[]): SetItemResult[];
export function setRows(blockId: string, results: readonly SetItemResult[], at: string): LogicItemRow[];
export function setDeriveItems(blockId: string, exercise: LogicExerciseId, rows: readonly LogicItemRow[]): LogicDeriveItem[];   // вход applySet
export function reviewInputs(history: readonly LogicItemRow[], sessionKinds: ReadonlyMap<string, SessionKind>, flagged: readonly FlaggedItem[]): ReviewInput[];
export function setParams(ctx: SetContext, items: readonly SetItem[], structTarget: number): object;          // paramsJson §10.3
export function setSummary(results: readonly SetItemResult[], before: ExerciseState, after: ExerciseState): object;   // summaryJson §10.3
// src/testing/e2eBanks.ts (I2b2) — в режиме e2e main.tsx лениво грузит этот файл и вызывает setActiveBanks(FIXTURE_BANKS)
```

**Швы с потоком L.** Обязательны раздел «Новые интерфейсы (нет в спеке)» и решения Р1–Р25 плана `2026-11-27-logic-track.md`; имена ниже берутся оттуда дословно, свои варианты этих функций задачи I не пишут.

| Откуда | Что используют задачи этого плана |
|---|---|
| L1a, `engine/types.ts`, `engine/text.ts` | `LOGIC_EXERCISE_IDS`, `LogicExerciseId`, `ExerciseId`, `BlockModuleId`, `isModuleId`, `isLogicExerciseId`, `isPatternId`, `ALL_PATTERN_IDS`, `PATTERN_IDS`, `patternOwner`, `NUMERIC_EXERCISES`, `VERBAL_EXERCISES`, `SET_SIZE`, `LessonId`, `SeriesRatingKey`, `FlaggedItem`; `plural`, `noBreakUnits`, `NBSP`, `MINUS`, `ruInt`. `SessionKind` и `BLOCK_MODULE_IDS` L1a не трогает — их вводит I1a (Р1) |
| L1b, `tasks/answer.ts` | `checkAnswer(spec, given, mode)`, `parseNumber`, `HintId`, `HINT_TEXT`, `showAnswer(spec, prompt?)` — для `choice` и `pick2` второй аргумент обязателен (Р6), `encodeAnswer`, `encodeGiven`, `encodeChoice(indices)` — в таком виде экран передаёт выбор вариантов |
| L2a, `tasks/*` | `TaskItem`, `Prompt`, `AnswerSpec`, `PatternDef`, `PATTERNS` (только поля `lesson`, `source`), `patternsOf`, `generateTask` (только виды-генераторы, Р9) |
| L4a | `ColumnWork` — экспорт по умолчанию, встроенный SVG без внешних стилей (Р18); `ColumnLayout` |
| L9a, L9b | `patternNames(p)` (`tasks/names.ts`) — названия и советы любого вида, включая семейства рядов; `TRAINING_SERIES_PATTERNS`; `seriesTask(item, targetD)`; `composeSeriesSet(i)`, `SeriesSetItem` |
| L12 | `bankTask`, `pickBankItem`, `FULL_BANKS`, `setActiveBanks(set)`, `activeBanks()`, `FIXTURE_BANKS` (`tests/fixtures/banks/index.ts`) |
| L18, `engine/logicPace.ts`, `deriveLogic.ts` | `structTargetFor`, `EXERCISE_D_RANGE`, `desiredPace`, `taskLimitMs`, `taskEffectiveDifficulty`, `seriesLimitMs`, `ExerciseState`, `defaultExerciseState`, `LogicDeriveItem`, `SetBoundary`, `deriveExerciseStates`, `patternStats`, `applySet(prev, seriesRatings, set, items)` — единственное правило рейтинга и темпа и для контроллера, и для пересчёта (Р11) |
| L19a | `composeSet`, `SetSlot`, `PatternMeta`, `reviewChains`, `dueReviews`, `ReviewDue`, `ReviewInput` (с полями `bank` и `kind: ReviewSessionKind`), `ReviewSessionKind`, `assembleSet(slots, { blockSeed, lastShown, flagged })` — места набора → задания, с правилом R5 и исключениями банков (Р14) |
| L20 | `MOCK_SLOTS`, `MockSlot`, `MockGroup`, `MOCK_GROUPS`, `MOCK_GOAL`, `MOCK_LIMIT_MS`, `MOCK_E2E_SLOTS`, `mockSlotNumbers(scale)`, `mockLimitMs(scale)`, `mockLevel(score)`, `mockLevelOf(score, total)`, `buildMock(mockSeed, { lastShown, flagged, slots? })` |
| L21 | `LESSONS`, `Lesson` |

Поправки спеки из плана потока L, которые действуют и здесь: подсказка `round` — введено больше знаков, чем просили, и число отличается от ответа не больше чем на половину единицы последнего разряда ответа (Р25); `unitLabel` — только несклоняемое сокращение либо `null`, экран печатает его как есть и ничего не склоняет (Р5); масштаб e2e «Как на тесте» передаётся в `buildMock` списком мест `slots` (Р16); строки `prompt.context` силлогизмов уже пронумерованы — экран печатает их как есть (Р8).

---

## Волна 0 — после L1a

### Task U1: метки экранов и действий, бот на метках, снимок прогона «Проверки»

**Files:**
- Create: `src/ui/screenIds.ts`, `src/ui/screenIds.test.ts`, `src/session/diagnosticRun.test.ts` (снимок `src/session/__snapshots__/diagnosticRun.test.ts.snap`)
- Modify: `src/ui/App.tsx`, `src/ui/screens/{Home,Free,Progress,Settings,Session}.tsx`, `src/ui/views/{Instruction,BlockSummary,Done,Wellbeing,Prompts,Warnings,ReactionView,TableView,MemoryView,NumSeriesView}.tsx` (в четырёх последних — только атрибут корня), `tests/e2e/{bot,fixtures}.ts`, `tests/e2e/{flows,screens,restore,smoke}.spec.ts`
- Test: тесты рядом с каждым изменённым компонентом (`*.test.tsx`) — добавляются проверки меток

**Interfaces:**
- Consumes: `SessionController`, `planDiagnostic`, `MemoryRepository`, игроки `src/testing/sessionPlayers.ts` (`perfectPlayer`, `playTimeline`, `perfectTableRun`, `perfectSeriesAnswers`, `perfectMemoryAnswers`).
- Produces: `SCREEN_IDS`, `ScreenId` (раздел «Новые интерфейсы»); в `tests/e2e/fixtures.ts` — `goTo`, `primary`, `screenIs`; в `bot.ts` — `type Screen = ScreenId | 'none' | 'unknown'`.

**Spec:** §8.14 (таблица меток и дополнительные атрибуты), §11.6, §12.5 (первый абзац: сначала метки). Зависимость: L1a слита в ветку (пороги покрытия 100 для `src/engine/**` и `src/modules/**` и проект `sim` ставит она; U1 только убеждается, что они стоят, и `vitest.config.ts` не меняет). Кадров макета нет: внешний вид и тексты в этой задаче не меняются.

- [ ] **Step 1: Write the failing test**
  - `diagnosticRun.test.ts` — `a diagnostic run is the one of 0.3.0`: проверка № 1 (`planDiagnostic(1, 1)`, раскладка `keyboard`, `scale` 1, часы с шагом 1 с) проходится идеальными игроками; в снимок идёт список по блокам `{ kind, module, paramsJson, sha256(JSON.stringify(step)) }` и итоговый `resultsJson`. Тест пишется и проходит на нынешнем коде: это характеризация, снимок фиксируется в этом коммите и дальше не меняется (Review Focus 3).
  - `screenIds.test.ts`: значения уникальны; есть все значения §8.14 и `boot-error`, `load-error`.
  - Компоненты: корень каждого экрана 0.3.0 несёт метку — `Home` → `home`, `Free` → `exercises`, `Progress` → `results`, `Settings` → `settings`; в `App` «Загрузка…» → `loading`, ошибка базы → `boot-error`; в `Session`: `Warnings` → `checking` и `warn`, «Загрузка…» → `loading`, «Не удалось начать сессию» → `start-failed`, `Instruction` → `instruction`, `Lesson` → `lesson`, `BlockSummary` → `summary`, `Wellbeing` → `wellbeing`, `Done` → `done`, `PauseMenu` → `pause`, `Notice` → `notice` с `data-reason`, `FatiguePrompt` → `fatigue`, `SaveError` → `save-error`, `HistoryError` → `history-error`, экран сбоя → `crash`; `ReactionView` → `reaction`, `TableView` → `table`, `MemoryView` → `memory`, `NumSeriesView` → `series`. У главной кнопки каждого текстового экрана `data-action="primary"`, у «Завершить сессию» — `exit`, у «Продолжить» на экране усталости — `secondary`; кнопки навигации главной и «Назад» несут `data-nav`; кнопки модулей в `Free` — `data-exercise`.
  - e2e: новый тест в `smoke.spec.ts` — `the bot never meets a screen without data-screen` (бот бросает ошибку на `unknown`).
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui src/session/diagnosticRun.test.ts`: падают проверки меток (атрибутов ещё нет); тест прогона проверки проходит и пишет снимок.
- [ ] **Step 3: Implement**
  - Атрибуты ставятся на существующие корневые элементы и кнопки; ни классы, ни тексты, ни порядок элементов не меняются. Значения берутся из `SCREEN_IDS` (компилятор не даёт опечататься).
  - `bot.ts`: `claimScreen` читает `document.querySelector('.session [data-screen]')`, вне сессии — `document.querySelector('[data-screen]')`; классы и заголовки больше не читает. Текстовые экраны проходятся щелчком по `[data-action="primary"]`, `fatigue` — по `[data-action="secondary"]`, `wellbeing` — прежним `fillWellbeing`; `notice` с `data-reason` `timing` или `restart` — по главной кнопке, с другой причиной — ошибка, как раньше. `openApp` ждёт `[data-screen="home"] [data-action="primary"]`.
  - Спеки e2e: управление (щелчки, ожидание экрана) переводится на метки и `goTo`; проверки содержания по тексту остаются как есть.
  - Пороги покрытия и проект `sim` — не здесь: перед началом исполнитель проверяет, что L1a слита (`rg "src/engine/\*\*" vitest.config.ts` находит порог 100, `npm run test:sim` существует); если нет — задача не начинается.
- [ ] **Step 4: Run tests / gate** — гейт; `git diff --stat 5483880 -- src/runtime src/engine/reaction src/ui/frameSampler.ts` пуст; `git diff 5483880 -- src/ui/views/ReactionView.tsx src/ui/views/TableView.tsx src/ui/views/MemoryView.tsx src/ui/views/NumSeriesView.tsx` показывает только добавленный атрибут. Снимки экранов до и после совпадают на глаз (пути — в отчёт).
- [ ] **Step 5: Commit** — `test(e2e): data-screen and data-action hooks, the bot on hooks, a pinned diagnostic run` (в конце сообщения — две строки из Global Constraints)

### Task U6a: состав карточки «Реакция и внимание» в движке

**Files:**
- Modify: `src/engine/planner.ts`, `src/engine/phases.ts`, `src/engine/layouts.ts`, `src/session/controller.ts` (одно правило в `anotherBlock`), `src/ui/homeModel.ts`, `src/ui/screens/Free.tsx` (вызов `trainingDayNumber`), `tests/sim/planner.sim.test.ts`, `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Test: `src/engine/planner.test.ts`, `phases.test.ts`, `layouts.test.ts`, `src/session/controller.test.ts`, `src/ui/homeModel.test.ts`

**Interfaces:**
- Consumes: `modulePriority`, `isCalibrated`, `testFormatDue`, `nextTestFormat`, `dayLayout` — без изменений.
- Produces: `MAIN_POOL`, `SHORT_POOL`, `PART_MINUTES`, `GORBOV_SHORT_RUNS` (значения — §6.3, дословно); `trainingDayNumber(sessions, todayIso, card2Sessions)`; `planFree('gorbov', …)` даёт сегмент `{ budgetMs: 0, runs: GORBOV_SHORT_RUNS }`, `planFree('numseries', …)` — `{ budgetMs: 0, runs: 1 }` (до задачи I2b2). Удаляются `REACTION_POOL`, `ATTENTION_POOL`, `MEMORY_SLOT_POOL`, `REACTION_MINUTES`, `OVERLOAD_REACTION_MINUTES`, `FINISHER_MINUTES`; `TAPER_VOLUME` и `taperBudget` — если после замены у них не осталось импортёров.

**Spec:** §6.3 (таблица шагов и константы), §6.6 (пункт «Кнопки дня»), §6.7 (последний абзац — `planner.sim`), §11.3 (`planner.ts`, `layouts.ts`, `phases.ts`), решение 20 и 21 §14.1. Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `planner.test.ts`: по фазам — состав и бюджеты: разминка `pzmr` `warmup` минут; два упражнения из `MAIN_POOL` по `main` минут (`purpose: 'reaction'`); одно из `SHORT_POOL` (`purpose: 'attention'`): `memory` и `schulte` — `short` минут, `gorbov` — `{ budgetMs: 0, runs: 3 }`; усиленное: «развитие» 2 минуты, «перегрузка» 3, иначе нет. Сумма минут: база 15, развитие 17, перегрузка 20, подводка 9; с `gorbov` — на минуту больше. День длинной серии: серия первой, занимает одно основное место, её упражнение не повторяется, при серии `pzmr` разминки нет. Подводка не берёт ни разу не тренированное упражнение; смесь на плато — кроме подводки; `numseries` в плане нет ни в одной фазе. Тесты прежних трёх списков удаляются вместе со списками.
  - `phases.test.ts`: `uncalibrated` не содержит `numseries`, даже когда у рядов нет блоков; фаза «база → развитие» наступает без рядов.
  - `layouts.test.ts`: день считается, только если id его сессии `training` или `free` есть в `card2Sessions`; день с одним отдельным набором рядов не считается; сегодняшние сессии и проверки не считаются.
  - `controller.test.ts`: сегмент сессии `training` и `free` с `budgetMs = 0` играет `runs ?? 1` частей; три части `gorbov` идут на одной таблице, как в «Проверке».
  - `planner.sim.test.ts`: прежние проверки на новом составе — каждое упражнение карточки 2 получает обычную часть не реже раза в 7 дней, `pzmr` — в среднем не реже раза в 7 дней, длинные серии — 1,7–2,0 в неделю с 15-го дня; ряды из симуляции убраны.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/engine/planner.test.ts src/engine/phases.test.ts src/engine/layouts.test.ts tests/sim/planner.sim.test.ts`: нет новых констант, в плане есть `numseries`.
- [ ] **Step 3: Implement**
  - `planTraining`: шаги 1–5 таблицы §6.3; бюджеты — `PART_MINUTES[phase]`, без умножения на 0,6; приоритет и правила подводки и плато прежние.
  - `anotherBlock`: для сессий, двигающих уровни, сегмент с `budgetMs = 0` и не `test_format` играет `runs ?? 1` блоков; остальное — прежний цикл по времени (его заменит U4a2).
  - `homeModel.ts`: `card2Sessions` — id сессий с блоком любого `MODULE_IDS`, кроме `numseries` (из уже читаемых `listBlockLevels`); `planLine` для сегмента с `runs` пишет число заданий вместо минут; тексты фазы берут минуты из `PART_MINUTES`, фрагмент про «объём меньше на … %» убирается вместе со своим тестом (весь блок фазы удалит U6b).
  - e2e: сценарии, где бот играл ряды внутри тренировки, переписываются: в тренировке экрана `series` больше нет; ряды проверяются только отдельным упражнением.
  - Если `session-taper.sim` зависит от состава карточки — правится состав в модели, пороги не меняются.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; снимок `blocks.test.ts.snap` и снимок прогона проверки не изменились.
- [ ] **Step 5: Commit** — `feat(planner): the reaction card — two main exercises and a short one, number series leave it` (в конце сообщения — две строки из Global Constraints)

### Task U2a: токены, шрифты и их лицензии, `stimulus.css`, `data-world` и `data-theme`

**Files:**
- Create: `src/ui/styles/tokens.css`, `paper.css`, `device.css`, `stimulus.css`, `legacy.css`, `src/ui/styles/tokens.test.ts`, `src/ui/fonts.ts`, `src/ui/fonts.test.ts`, `public/licenses/golos-text-OFL.txt`, `ibm-plex-mono-OFL.txt`, `caveat-OFL.txt`, `docs/THIRD_PARTY.md`
- Modify: `src/main.tsx`, `src/ui/App.tsx` (+ тест), `src/ui/bootstrap.ts`, `package.json`, `package-lock.json`, `tests/e2e/screens.spec.ts`, `tests/e2e/smoke.spec.ts`
- Delete: `src/ui/theme.css`, `src/ui/theme.test.ts` (проверки контраста переезжают в `tokens.test.ts`)

**Interfaces:**
- Consumes: метки U1.
- Produces: токены §9.3 (имена дословно); `--font-ui`, `--font-mono`, `--font-hand`, `--font-stimulus` (§9.4); `document.documentElement.dataset.world` (`paper` вне сессии; в сессии по `plan.kind`: `training`, `diagnostic`, `free` → `device`) и `dataset.theme = 'light'`; класс-контейнер `.app-chrome` на всех экранах, кроме экранов сигналов.

**Spec:** §9.1–§9.4, §9.5 (первые шесть пунктов: шаги, колонки, скругления, панель, кнопки, фокус), §9.6 целиком, §9.7 (п. 1, 3, 4, 6), §13.1 (строка «Регресс замера времени и сигналов»), решения 32–34. Макет: блок «Система» (токены, шрифты, кнопки, поле, переключатель) — CSS-правила `.btn`, `.btn-primary`, `.btn-quiet`, `.key`, `.field`, `.seg`, `.card`, `.more`, `.kv`.

- [ ] **Step 1: Write the failing test**
  - **Сначала характеризация на нынешнем CSS** (`screens.spec.ts`, тест `stimulus screens keep their computed styles`): на экранах `reaction`, `table` (обе таблицы), `memory` (цифры, клетки, карточка, ответ), `series` снимаются вычисленные стили и записываются в тест как ожидания: `html` — `font-size: 16px`; `.reaction-legend` — 20 px; `.series-text` — 41,6 px; `.table-cell` и `.memory-cell` — `font-family`, `min-height`, `border-radius`, `font-weight`, `color`, `background-color`, `border-color`; корни экранов — `font-family`, `font-size` 16 px, `line-height`, `color`, `background-color`. Тест проходит до переноса и обязан проходить после.
  - `tokens.test.ts`: для трёх столбцов таблицы §9.3 контраст `--text`, `--text-soft`, `--pen`, `--correction` к `--bg` и к `--surface` не меньше 4,5; `--accent-text` к `--accent` — не меньше 4,5; значения токенов равны таблице (сравнение по шестнадцатеричным кодам); в «приборе» `--pen` и `--correction` равны `--text`.
  - `fonts.test.ts`: `fonts.ts` импортирует ровно 10 файлов CSS из §9.4; в `package.json` три пакета стоят в `dependencies` с версией `5.3.0` без `^`; три файла лицензий существуют и содержат слова «SIL Open Font License» (без учёта регистра) и «Version 1.1».
  - `App.test.tsx`: на главной `data-world="paper"`, `data-theme="light"`; в сессии `training`, `diagnostic` и `free` — `device`; после выхода — снова `paper`.
  - `smoke.spec.ts`: `GET /licenses/golos-text-OFL.txt` (и два других) отдаёт 200 — файлы попали в сборку.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/styles src/ui/fonts.test.ts src/ui/App.test.tsx`: файлов и атрибутов нет.
- [ ] **Step 3: Implement**
  - `tokens.css`: три блока — `:root[data-world='paper']`, `:root[data-world='paper'][data-theme='dark']`, `:root[data-world='device']`; значения — таблица §9.3; общие шаги, скругления и семейства шрифтов — в `:root`.
  - `stimulus.css`: правила из списка §9.6 переносятся без изменения значений; `var(--…)` заменяются буквальными значениями 0.3.0 (`#1f1f1f`, `#e8e8e8`, `#9a9a9a`, `#2a2a2a`, `#3a3a3a`), шрифт — `var(--font-stimulus)`; корень каждого экрана сигналов получает `font: 400 16px/1.5 var(--font-stimulus)`, цвет и фон 0.3.0; общее правило кнопки 0.3.0 повторено буквально для `.table-cell` и `.memory-cell`.
  - `paper.css`, `device.css`: базовые правила новых экранов (контейнер `.app-chrome`, кнопки, значок клавиши, карточка, поле, ссылка, фокус 3 px с отступом 3 px, `[tabindex="-1"]:focus { outline: none }`, `prefers-reduced-motion`) — только через токены и только под `:where(.app-chrome)`.
  - `legacy.css`: остальные правила `theme.css` (списки, таблицы, графики, формы прежних экранов) как есть, под `:where(.app-chrome)`; цвета — через новые токены.
  - `fonts.ts` импортируется из `main.tsx`; `bootstrap` ждёт `document.fonts.ready` не дольше 1 с.
  - Лицензии копируются байт в байт из пакетов (`node_modules/@fontsource/*/LICENSE`). Строки об авторских правах в них обязательны по лицензии — это единственное место репозитория, где допустимы чужие названия; `docs/THIRD_PARTY.md` называет шрифты по имени пакета и лицензию OFL-1.1.
  - Локальная пиксельная сверка (в отчёт, эталоны не коммитятся): на коммите до задачи `npx playwright test screens --update-snapshots` для временного теста `toHaveScreenshot` экранов сигналов, после переноса — тот же тест без обновления; расхождение — 0 пикселей.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; пиксельные проверки холста из прежнего `screens.spec.ts` зелёные; снимки `home`, `settings`, `instruction` в 1280 × 800 и `instruction-720` просмотрены (новые шрифты и цвета, прежняя разметка).
- [ ] **Step 5: Commit** — `feat(ui): tokens, bundled fonts with their licences, frozen stimulus styles, paper and device worlds` (в конце сообщения — две строки из Global Constraints)

### Task U2b: верхняя панель и маршруты

**Files:**
- Create: `src/ui/TopBar.tsx`, `src/ui/TopBar.test.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/screens/{Home,Free,Progress,Settings}.tsx`, `src/ui/styles/paper.css`, `tests/e2e/fixtures.ts`, `tests/e2e/*.spec.ts`
- Test: `src/ui/App.test.tsx`, `src/ui/screens/{Home,Free,Progress,Settings}.test.tsx`

**Interfaces:**
- Consumes: токены и `.app-chrome` (U2a), `data-nav` (U1).
- Produces: `TopBar({ current: 'home' | 'results' | 'exercises' | 'settings'; onGo(section): void })`; в `App.tsx` тип `Route` из §8.1 в части `home`, `results`, `exercises`, `settings`, `session` (с полем `from`); остальные варианты добавляют U8a и I4b. До U8a раздел `results` рисует прежний `Progress`, до U9 `exercises` — прежний `Free`.

**Spec:** §8.1, §8.13 (Tab, Enter, Esc вне сессии), §9.5 (панель: высота 64 px, промежуток 32 px, подчёркивание 3 px `--pen`), §7.13 (строки «заголовок „Тренажёр отбора“», «Назад»). Макет: кадр 1а (`.bar`, `.tabs`, `.tab`, `.tab.is-on`).

- [ ] **Step 1: Write the failing test**
  - `TopBar.test.tsx`: четыре пункта «Сегодня», «Результаты», «Упражнения», «Настройки» в этом порядке; у текущего `aria-current="page"`; каждый несёт `data-nav`; Enter и Пробел на пункте вызывают `onGo`.
  - `App.test.tsx`: заголовка `<h1>Тренажёр отбора</h1>` нет; панель есть на четырёх разделах и отсутствует в сессии; выход из сессии возвращает в раздел `from`; Esc на разделе ничего не делает.
  - Тесты экранов: кнопок «Свободная тренировка», «Прогресс», «Настройки» на главной и кнопки «Назад» на разделах больше нет (проверки удаляются вместе с пропсами `onFree`, `onProgress`, `onSettings`, `onBack`).
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/TopBar.test.tsx src/ui/App.test.tsx`.
- [ ] **Step 3: Implement** — `TopBar` — `<nav>` с четырьмя кнопками; порядок Tab: панель, затем содержимое раздела. Название приложения остаётся только в заголовке окна (`index.html`, `tauri.conf.json` не меняются). В e2e переходы идут через `goTo` — спеки правятся только там, где щёлкали по удалённым кнопкам.
- [ ] **Step 4: Run tests / gate** — гейт; снимки `home`, `results` (прежний «Прогресс» под панелью), `exercises`, `settings` в 1280 × 800 сверены с панелью кадра 1а; с клавиатуры: Tab проходит четыре пункта, фокус виден.
- [ ] **Step 5: Commit** — `feat(ui): the top bar with four sections replaces the app heading and the back buttons` (в конце сообщения — две строки из Global Constraints)

---

## Волна 1 — модель результата и контроллер

### Task U3a: число результата, «обычно», вердикт — `engine/verdict.ts` и `session/resultModel.ts`

**Files:**
- Create: `src/engine/verdict.ts`, `src/engine/verdict.test.ts`, `src/session/resultModel.ts`, `src/session/resultModel.test.ts`
- Modify: —
- Test: названные выше

**Interfaces:**
- Consumes: от L1a — `ExerciseId`, `isModuleId` (`src/engine/types.ts`); из кода 0.3.0 — `BlockRow`, `SessionRow`, `parseObject`, `storedBand`, `readTestFormat`, `displayedCost`, `dayForm`, `warmupDays`, `normSamples`, `isCountedSession`, `movesLevel`.
- Produces: `usualOf`, `toleranceOf`, `verdictOf`, `shownValue`, `USUAL_UNITS`, `USUAL_DAYS` (раздел «Новые интерфейсы»); из §7.3 дословно — `Verdict`, `ResultIdentity`, `KeyUnit`, `ExerciseOutcome`, `TipRef`, `ResultHistory`, `buildResultHistory(blocks, sessions)`, `exerciseOutcome(i)`; сверх спеки — `TipId`, `FlagId`, `ResultFlag`, `DetailRef`, `WarmupToday`, `sessionOutcomes`, и для экрана отдыха `export interface RestPart { penaltyErrors: number; missed: number; tableUnfinished: boolean; extraClicks: number | null; memoryPercent: number | null; clean: boolean }`, `export function restPart(block: BlockRow): RestPart`. Поля `mistakes` и параметра `items` пока нет (их добавит I2a1: они требуют типов каркаса L2). `history` может быть `null` (историю не удалось прочитать): тогда `usual` и `verdict` — `null`.

**Spec:** §7.2 (все четыре таблицы), §7.3, §7.4 (условия, без текстов), §7.5 (условия), §7.6 (какие строки и когда есть), §7.7 (условия и порядок), §7.12 (правила 1–3, 6), §10.8 (строки про «обычно» и историю рядов), решения 22, 23, 45. Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `verdict.test.ts`: `usualOf` — медиана не больше 8 последних значений не старше 60 дней до `at`, `null`-значения пропускаются, достаточно одного, сегодняшние более ранние входят; `toleranceOf` — по таблице §7.2: скорость max(10 мс, 4 %), «Поймай момент» max(5 мс, 10 %), таблицы max(2 с, 5 %), память 5 пунктов, наборы max(1, round(0,1·n)); `verdictOf` на границах: 289 против 301 → `usual`, 288 → `better`, 314 → `worse`; 86 % против 80 % → `better`, 85 % → `usual`; 9 из 10 против 7 → `better`, 8 → `usual`; времена от 60 с сравниваются в целых секундах; без «обычно» → `first`. Свойство: вердикт зависит только от `shownValue` числа и «обычно».
  - `resultModel.test.ts` (блоки собираются помощником из чисел; тексты не проверяются):
    - назначение по флагам (§7.2, первая таблица); усиленные части смеси в `main` не входят; засчитываемые — без `timing_unreliable` и `discarded`; без засчитываемых — `key = null`, `verdict = null`;
    - вариант: полоса с наибольшим числом засчитываемых блоков (при равенстве — старшая); блок без `band` в `paramsJson` — отдельный вариант; `schulte` — размер с наибольшим числом блоков (при равенстве — больший); остальные — один;
    - число: по строке на каждое упражнение таблицы «Число результата»; длинная серия — `summaryJson.testFormat.mean`; старый блок рядов — `set` с числом верных и `of`; таблица без законченного задания — `unfinished = true`, вердикт `worse` при наличии «обычно», иначе `first`;
    - «обычно» у наборов — `round(медиана долей · n)`;
    - совет: по примеру на каждую строку таблиц §7.4 для прежних упражнений (идентификаторы `TipId`); при нескольких видах ошибок — вид с наибольшим числом, при равенстве — по порядку таблицы;
    - сложность: `lAfter` последнего двигающего уровень блока минус `lBefore` первого: ≥ +0,5 — `harder`, ≤ −0,5 — `easier`; причина — по таблице §7.5; у длинной серии и усиленного упражнения `difficulty = null`;
    - пометки — в порядке §7.7; `details` — строка есть, только если есть значение; при среднем перекосе меньше 15 мс в `details` стоит «перекоса нет», а совет — `d_even`;
    - `buildResultHistory`: история из блоков формата 0.3.0 (`recordHistory` из `src/testing/history.ts`) даёт «обычно» каждому прежнему упражнению; результаты сессий `diagnostic` в историю не входят;
    - `sessionOutcomes` возвращает те же вердикты, что `exerciseOutcome` дал сразу после сегмента.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/engine/verdict.test.ts src/session/resultModel.test.ts`: модулей нет.
- [ ] **Step 3: Implement** — один внутренний отбор блоков результата (`назначение → засчитываемые → вариант → число`) используют и `exerciseOutcome`, и `buildResultHistory` (правило 2 §7.12: число и «обычно» считает одна функция). Ключ истории — `${exercise}|${identity}|${variant}`. Мир результата: `set` → `paper`, остальное → `device`. Строк для пользователя в файле нет.
- [ ] **Step 4: Run tests / gate** — гейт; покрытие `src/engine/verdict.ts` — 100 %.
- [ ] **Step 5: Commit** — `feat(results): one result per exercise — key number, usual, verdict, tip and difficulty as data` (в конце сообщения — две строки из Global Constraints)

### Task U4a1: каталог упражнений `EXERCISES` и модель экрана правила `instructionView`

**Files:**
- Create: `src/session/instructionView.ts`, `src/session/instructionView.test.ts`, `src/session/wording/instruction.ts`, `src/session/wording/instruction.test.ts`
- Modify: `src/modules/registry.ts` (добавление `EXERCISES`, `EXERCISE_ORDER`; `moduleTitles` пока не меняется), `src/modules/registry.test.ts`, `src/session/blocks.ts` (только `export` у `plainInstruction`)
- Test: названные выше

**Interfaces:**
- Consumes: от L1a — `ExerciseId`, `LOGIC_EXERCISE_IDS`, `plural` (`src/engine/text.ts`); из кода — `BlockPlan`, `plainInstruction(plan, layout): { text: string; keysHint: string }`, `keyLabel`, `COLORS`, `COLOR_NAMES`, `STROOP_COLORS`, `stressorsOf`, типы параметров модулей (`SzmrParams`, `StroopParams`, `TaskSwitchParams`, `PomehParams`).
- Produces: `EXERCISES`, `EXERCISE_ORDER`, `ExerciseInfo`; из §8.4 дословно — `KeyLine`, `InstructionView`, `instructionView(plan, layout, o)`; параметр `o` расширен необязательным `warmup?: boolean` (значок «Разминка»: по `BlockPlan` разминку не узнать); `keyMeanings(plan)`.

**Spec:** §8.3 (таблица каталога — все 21 строка дословно), §8.4 (кроме `LOGIC_RULES` и `LOGIC_KEYS` — они в I2a1), §6.4 (пункты «Строка частей» и про `runs`), §12.2 (абзац «Реестр», последняя фраза), §9.8 (строки про экран правила), решение контролёра о клавишах (Global Constraints). Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `registry.test.ts`: в `EXERCISES` 20 упражнений и `mock`; у каждого название, строка «Что тренирует», `cardLine` (строчными, без точки) и строка узнавания равны таблице §8.3; `world` — `paper` у девяти упражнений «Счёт и логика» и у `mock`, `device` у остальных; `group`.
  - `instructionView.test.ts`:
    - `rule` равен тексту `plainInstruction` с заменами при показе: «В блоке будут звуковые помехи, надень наушники.» → «Будут звуковые помехи — надень наушники.»; «В части блока будут звуковые помехи, надень наушники.» (так пишет «Реакция при помехах») → «Иногда будут звуковые помехи — надень наушники.»; в `rule` нет «Нагрузка:», «Блок с перегрузкой», вводной фразы длинной серии;
    - клавиши реакции — по записи на каждую `plan.keys`, подпись `keyLabel`; значения: «Реакция с выбором» — «красный круг», для нескольких цветов на клавише «красный и жёлтый круги», при `shapeDistractor` — только цвета; «Цвет и слово» — название цвета; «Смена правил» — признаки активных правил через « · » («красная · круг», с третьим правилом «красная · круг · большая»); «Реакция при помехах» в режиме выбора — «красный круг», «зелёный круг» с учётом `mapping`; у `pzmr`, `gonogo`, `rdo` и простого режима помех `meaning = null`;
    - **свойство-сверка с модулем:** для каждого уровня 0…40 с шагом 4, трёх раскладок и 20 зёрен `withMapping` каждая пара «значение — клавиша» из `keyMeanings` встречается в тексте `instruction` самого модуля (модуль — эталон; так копия таблицы признаков в `instructionView` не может разойтись с ним);
    - таблицы и память: `keys = []`, `keysNote` — прежняя строка `keysHint`;
    - значки — порядок и тексты таблицы §8.4, не больше двух; `partsLine`: «7 частей, около 5 минут», «1 часть, около 1 минуты», при `runs = 3` — «3 части», при одной части без бюджета — `null`; `partLabel` — «Часть 3 из 5»; `alias` — «На отборе это называют: …» из каталога.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/modules/registry.test.ts src/session/instructionView.test.ts`.
- [ ] **Step 3: Implement** — значения клавиш выводятся из `plan.params` теми же правилами, что в модулях (`mapping ?? каноническое`); файлы `src/modules/reaction/*.ts` не открываются на запись. Все строки (значки, строка частей, замены) — в `wording/instruction.ts`.
- [ ] **Step 4: Run tests / gate** — гейт; покрытие `src/modules/registry.ts` 100 %; `git diff 5483880 -- src/modules/reaction` пуст; снимок `blocks.test.ts.snap` не изменился.
- [ ] **Step 5: Commit** — `feat(session): the exercise catalogue and the instruction view with key meanings` (в конце сообщения — две строки из Global Constraints)

### Task U3b: формулировки результата и отдыха, словарь и словарный линт

**Files:**
- Create: `src/session/wording/index.ts`, `result.ts`, `rest.ts`, `glossary.ts`, тесты `result.test.ts`, `rest.test.ts`, `glossary.test.ts`, `consistency.test.ts`
- Modify: —
- Test: названные выше

**Interfaces:**
- Consumes: `ExerciseOutcome`, `TipRef`, `ResultFlag`, `DetailRef`, `RestPart` (U3a); `EXERCISES` (U4a1); `plural`, `noBreakUnits`, `NBSP`, `MINUS` (L1a).
- Produces: из §7.3 дословно — `ResultCardView`, `resultCard(o)` (поле `mistakes` — пустой массив до I2a1); `verdictWord(v: Verdict | null): string` («Лучше обычного», «Как обычно», «Слабее обычного», «Первый результат», «Без оценки»); `timeText(seconds: number): string`; `restLine(p: RestPart): string | null`; `FORBIDDEN`, `findForbidden(text: string, o?: { mock?: boolean; details?: boolean }): string[]`; `index.ts` реэкспортирует всё.

**Spec:** §7.1, §7.2 (колонка «Строка на карточке», абзацы «Запись времени», про незаконченную таблицу и про разминку), §7.4 (тексты), §7.5 (тексты), §7.6 (подписи и примеры значений), §7.7 (тексты), §7.8 (таблица строк), §7.12, §7.13 (весь словарь), §12.4 (первые четыре пункта). Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `result.test.ts`: для каждого упражнения — заготовленный исход → точные строки: название («Длинная серия: {название строчными}», «Усиленное: {…}»), вердикт, строка числа (все варианты колонки «Строка на карточке», без второй половины при `first`), совет, сложность с причиной, пометка, пары «Подробнее». Каждая строка таблиц §7.4–§7.7 покрыта примером; `timeText`: 38,4 → «38,4 с», 92 → «1 мин 32 с».
  - `rest.test.ts`: семь строк таблицы §7.8 в её порядке.
  - `glossary.test.ts`: `findForbidden` находит каждое слово списка §12.4 и пропускает исключения («баллы» и слова об уровне — только с `mock`; «уровень настоящего теста» — только с `details`); ни одна строка, собранная в `result.test.ts`, `rest.test.ts` и `instruction.test.ts` (кроме `rule` модулей и строки узнавания), не содержит запрещённых слов.
  - `consistency.test.ts` (fast-check, блоки порождаются, исход считает `exerciseOutcome`, карточку — `resultCard`): вердикт соответствует сравнению чисел, прочитанных из строки числа; строка «· обычно» есть тогда и только тогда, когда вердикт не `first`; при `better` в совете нет «медленнее», «хуже», «менее точно», при `worse` — «быстрее», «лучше», «точнее»; при совете «Ошибок нет, темп ровный.» все счётчики ошибок в «Подробнее» нулевые; при «Без лишних нажатий.» лишних нажатий 0; при «Попадаешь ровно, без перекоса.» в «Подробнее» стоит «Перекос: нет»; «легче» при вердикте не `worse` и «сложнее» при `worse` всегда с причиной; ключевое число в «Подробнее» записано так же, как на карточке.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/wording`.
- [ ] **Step 3: Implement** — по одной функции на строку карточки; тексты — из таблиц спеки дословно, подстановки через `plural` («1 раз», «2 раза», «5 раз») и `noBreakUnits`. Числа в строках не пересчитываются: берутся из `ExerciseOutcome`.
- [ ] **Step 4: Run tests / gate** — гейт.
- [ ] **Step 5: Commit** — `feat(wording): the result card in plain words, the rest line, the glossary lint` (в конце сообщения — две строки из Global Constraints)

### Task U4a2: контроллер — фиксированное число частей, шаг отдыха, шаг правила с моделью

**Files:**
- Create: `src/ui/views/Rest.tsx`, `src/ui/views/Rest.test.tsx`
- Modify: `src/session/blocks.ts`, `src/session/steps.ts`, `src/session/controller.ts`, `src/ui/screens/Session.tsx`, `src/ui/views/Instruction.tsx`, `tests/sim/session-taper.sim.test.ts`, `session-warmup.sim.test.ts`, `session-free.sim.test.ts` (и их общая модель в `tests/sim/models/`), `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Test: `src/session/blocks.test.ts`, `steps.test.ts`, `controller.test.ts`, `src/ui/screens/Session.test.tsx`, `src/ui/views/Instruction.test.tsx`

**Interfaces:**
- Consumes: `instructionView`, `InstructionView` (U4a1); `restPart` (U3a), `restLine` (U3b); `planBlock`, `buildBlock`.
- Produces: из §6.4 дословно — `NOMINAL_PART_MS`, `MAX_PARTS`, `plannedParts(segment, first, scale)`; шаги `{ kind: 'instruction'; view: InstructionView }` и `{ kind: 'rest'; module: ModuleId; part: number; of: number; line: string | null }`; метод `continueAfterRest(): Promise<void>`; `SegmentRun.parts`; компоненты `Rest` и `Instruction` со свойствами §11.5. Шаг `summary` остаётся до U4b1, но показывается только после последней части сегмента (и после каждого блока «Проверки»).

**Spec:** §6.4 целиком, §7.8, §8.4 (абзац «Когда показывается»), §11.4 (таблица потоков, строка `training`, `free`), §12.4 (пункт «Контроллер»: число частей, отдых либо правило), §12.6. Макет не сверяется: `Rest` и `Instruction` здесь — семантическая разметка, оформление — в U5a.

- [ ] **Step 1: Write the failing test**
  - `blocks.test.ts` — `plannedParts`: формула `clamp(round(budgetMs · scale / (NOMINAL_PART_MS[module] · sizeFactor)), 1, 12)`; `sizeFactor = mod.trials(first.params) / mod.blockSize` у упражнений реакции, 1 у «Поиска чисел» и «Памяти»; примеры: 5 минут «Реакции с выбором» при 20 сигналах — 7 частей, при масштабе 0,3 — 2, при 0,02 — 1; разминка 2 минуты «Простой реакции» при 15 сигналах — 3 части; число сигналов входит без масштаба (берётся `mod.trials(first.params)`, а не `first.size`); сегмент с `budgetMs = 0` — `runs ?? 1`; длинная серия — 1; сегмент с бюджетом у упражнения без `NOMINAL_PART_MS` — `RangeError`.
  - `controller.test.ts` (переписывается под новые шаги): сегмент играет ровно `plannedParts` частей, даже когда часы ушли за бюджет; часть, начатая заново (Esc до 30 %, потеря фокуса, сбой, повтор из-за замера), номера не занимает; засчитанная неудачной — занимает; после не последней части идёт ровно один текстовый экран: вопрос об усталости, либо правило с `partLabel` (когда строка `rule + '\n' + клавиши` изменилась), либо `rest` с `part` = номер следующей части и `of` = `plannedParts`; после последней части отдыха нет; `answerFatigue(true)` заканчивает сегмент раньше срока; строка отдыха — по `restLine`; три задания «Красно-чёрной таблицы» получают три правила и ни одного отдыха; новая полоса с тем же текстом правила правило не вызывает; первое правило упражнения реакции в день «чужих» кнопок несёт значок «Сегодня кнопки: …»; «Проверка» играет прежние `runs`.
  - `Session.test.tsx`, `Instruction.test.tsx`, `Rest.test.tsx`: `Instruction` рисует `view` (название и строка частей, надстрочная «Часть k из n», правило, клавиши списком или `keysNote`, значки, строка узнавания, «Начать» с `data-action="primary"`, мелко «Esc — пауза»), корень несёт `data-screen="instruction"` и `data-exercise`; `Rest` — `data-screen="rest"`, `data-exercise`, `data-part`, `data-parts`, заголовок «Часть {k} из {n}», строка, «Дальше» — главная, Enter вызывает `onContinue`.
  - Симуляции `session-*`: правятся под правило числа частей (сессия играет `plannedParts` частей), пороги прежние.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session src/ui/screens/Session.test.tsx src/ui/views`.
- [ ] **Step 3: Implement**
  - `enterSegment` считает `parts` один раз по первому плану блока; `anotherBlock` — `blocksDone < parts`; цикл по времени и поле `clockStart` удаляются.
  - Правило показывается перед первой частью каждого сегмента и перед следующей частью — только при изменившейся строке `rule + '\n' + клавиши` (решение плана: «один раз на упражнение» из §8.4 читается как «один раз на сегмент» — иначе между разминкой и «Простой реакцией» не было бы ни одного текстового экрана). Особое условие 0.3.0 «у Горбова правило всегда» удаляется: его заменяет сравнение строк.
  - Прежняя приписка `dayLayoutLine` и текст `blockInstruction` на экран больше не идут (`blockInstruction` остаётся для снимка замороженных планов).
  - Тесты, проверявшие цикл по бюджету времени и поля `text`, `keysHint` шага правила, переписываются на части и на `view`; тесты `dayLayoutLine` удаляются вместе с функцией, если у неё не осталось импортёров.
  - e2e: проверки текста экрана правила — на новый состав экрана; бот не меняется (метки).
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; оба снимка «Проверки» не изменились; снимки `instruction`, `rest` в 1280 × 800 и 1280 × 720 приложены (вид — черновой, до U5a).
- [ ] **Step 5: Commit** — `feat(session): a fixed number of parts per exercise, a rest step between them, the instruction step carries its view` (в конце сообщения — две строки из Global Constraints)

### Task U4b1: контроллер — один результат на упражнение, разминка без карточки, конец карточки дня

**Files:**
- Create: `src/session/cardDone.ts`, `src/session/cardDone.test.ts`, `src/session/wording/cardDone.ts`, `src/session/wording/cardDone.test.ts`, `src/ui/views/ResultCard.tsx`, `ResultCard.test.tsx`, `CardDone.tsx`, `CardDone.test.tsx`
- Modify: `src/session/steps.ts`, `src/session/controller.ts`, `src/ui/screens/Session.tsx`, `src/ui/views/Done.tsx`, `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`, `tests/e2e/bot.ts` (экран `summary` убран из типа)
- Delete: `src/ui/views/BlockSummary.tsx`, `BlockSummary.test.tsx`
- Test: `src/session/controller.test.ts`, `steps.test.ts`, `src/ui/screens/Session.test.tsx`, `src/ui/views/Done.test.tsx`

**Interfaces:**
- Consumes: `exerciseOutcome`, `buildResultHistory`, `WarmupToday` (U3a); `resultCard`, `verdictWord` (U3b); `dayForm`, `warmupDays`.
- Produces: шаги `{ kind: 'result'; view: ResultCardView; last: boolean }` и `{ kind: 'done'; sessionId: string; view: DoneView }` (переходный `DoneView` — раздел «Новые интерфейсы»; `LegacyCheckDone` — прежние поля шага `done` проверки: `diagnostic`, `seriesTotal`, `indexDeferred`, `comparison`, `layout`); `CardDoneView` из §11.4 дословно; `continueAfterResult(): Promise<void>`; `cardDone`, `cardDoneView`; `SessionStartOptions.otherCard`; компоненты `ResultCard` и `CardDone` со свойствами §11.5. Удаляются шаг `summary`, `BlockSummaryView`, `continueAfterSummary`.

**Spec:** §7.1, §7.9 (кроме `doneLine`), §11.4 (шаги, потоки `training`/`free` и `diagnostic`, абзац про `SegmentRun.parts` и результат сегмента), §12.4 (один результат на сегмент; у разминки шага `result` нет), §11.3 (строка `steps.ts`: какие функции удаляются). Макет не сверяется (оформление — U5a).

- [ ] **Step 1: Write the failing test**
  - `controller.test.ts`: после последней части сегмента (и после досрочного конца) — ровно один шаг `result`, построенный `exerciseOutcome` по блокам сегмента и истории; у сегмента разминки шага `result` нет — сразу правило следующего упражнения; первое упражнение после разминки получает `warmup` (строки «Разминка сегодня…» в «Подробнее», пометка 7); досрочно законченный сегмент несёт «Сыграно частей: k из n»; история пополняется блоками этой сессии: второй сегмент того же упражнения видит первый в «обычно»; при непрочитанной истории `verdict = null`; сессия `free` — `result` с `last = true`, затем `done` с `view.kind = 'none'`; сессия `training` заканчивается `done` с `view.kind = 'card'`; «Проверка» карточек результата не показывает: между блоками — отдых или правило, в конце `done` с `view.kind = 'check'` и прежними данными; блок, засчитанный неудачным после Esc, в результат входит пометкой 3 §7.7.
  - `cardDone.test.ts`, `wording/cardDone.test.ts`: надстрочная «{название карточки} · {дата}»; «Готово · {N} {минут}», N не меньше 1; строки в порядке прохождения — название и вердикт с заглавной буквы, без оценки — «Без оценки»; первая строка — «Разминка» с вердиктом по `dayForm` (меньше трёх разминок — «Первый результат»); общий совет: совет первого результата с `worse`, иначе совет об ошибках с наибольшим N, иначе «Хорошая тренировка.», перед советом из упражнения — «{название}. »; `otherCardLine` — «Ещё не сделано: „{название карточки}“ — можно в любое время.» только при `otherCard !== null`. Строки конца карточки берут вердикт из `ExerciseOutcome`, а не считают заново (Review Focus 2).
  - Компоненты: `ResultCard` — `data-screen="result"`, `data-exercise`, `data-verdict`, название, вердикт, строка числа, совет, сложность, пометка, главная кнопка с подписью `primaryLabel`, `<details>` «Подробнее» со строками; `CardDone` — `data-screen="done"`, две колонки строк, совет, «На главную», строка о второй карточке.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session src/ui`.
- [ ] **Step 3: Implement**
  - `completeBlock` больше не строит итог блока: после записи блока — `advance()`; результат строится при выходе из сегмента.
  - Удаляются вместе со своими тестами: вызов `assessBlock` из контроллера, `summaryView`, `runSummary`, `floorLines`, `dayFormOf` (числа разминки теперь идут в `WarmupToday`), поля `lines`, `title`, `viewScore` у `FinishedBlock`; в `steps.ts` — строковые функции итога блока, у которых после этого нет импортёров вне собственного теста (проверка: `rg "<имя>" src tests`); `plural`, `whole`, `round1`, `decimal`, `shownCost`, `displayedCost`, `periodSeconds`, `signedMs` остаются — их используют «Прогресс» и модель результата.
  - Правило переделки `controller.test.ts`: тест, проверявший строку итога блока, удаляется, если это правило теперь проверяют `resultModel.test.ts` или `wording/result.test.ts` (в отчёте — таблица «удалённый тест → где проверяется»); тест потока (сколько блоков, уровни, флаги, записи, очередь сохранения) переписывается: `continueAfterSummary` → `continueAfterRest` или `continueAfterResult`.
  - `Done.tsx`: раздел «Итог по модулям» удаляется; ветка проверки рисует прежнюю таблицу по `legacy`.
  - e2e: проверки «итог блока со 100 %» заменяются проверкой карточки результата (`data-verdict`, строка «Верных нажатий: n из n» в «Подробнее»).
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; оба снимка «Проверки» не изменились; снимки `result`, `done` (черновые) в 1280 × 800 и 1280 × 720 приложены.
- [ ] **Step 5: Commit** — `feat(session): one result card per exercise, no card for the warm-up, the end-of-card screen` (в конце сообщения — две строки из Global Constraints)

### Task U4b2: опросник самочувствия убран, разбор `plan.kind` вместо `counted`, новые названия упражнений

**Files:**
- Modify: `src/session/controller.ts`, `src/session/steps.ts`, `src/session/rowsBuild.ts` (`wellbeingRow` — если не осталось импортёров), `src/modules/registry.ts`, `src/modules/reaction/{pzmr,szmr,gonogo,rdo,pomeh,stroop,taskswitch}.ts` (только `title`), `src/ui/screens/Session.tsx`, `src/session/testFormat.ts` (`TEST_FORMAT_NAMES` из каталога), `tests/e2e/bot.ts`, `tests/e2e/*.spec.ts`
- Delete: `src/ui/views/Wellbeing.tsx`, `Wellbeing.test.tsx`
- Test: `src/session/controller.test.ts`, `src/modules/registry.test.ts`, `src/modules/reaction/*.test.ts` (проверки `title`), `src/ui/screens/{Session,Home,Free,Progress}.test.tsx`, `src/ui/homeModel.test.ts`, `src/ui/progressModel.test.ts`, `src/session/assessment.test.ts`, `testFormat.test.ts`, `diagnosticCompare.test.ts`

**Interfaces:**
- Consumes: `EXERCISES` (U4a1).
- Produces: `moduleTitles[m] === EXERCISES[m].title`; у модулей реакции `title` — новые названия §7.13; шаг `wellbeing`, `submitWellbeing`, `PlayOptions.wellbeing`, `fillWellbeing` удалены; в контроллере поле `counted` заменено закрытой функцией `sessionRules(kind: SessionKind)` с исчерпывающим `switch` (без `default`), возвращающей, что играется и что пишется (таблица §11.4).

**Spec:** §10.6 (абзац «Самочувствие»), §11.4 (абзац «Вид сессии вместо флага» и таблица), §7.13 (таблица «Упражнения»), §8.3 (последняя фраза), решения 18, 30. Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `controller.test.ts`: после последнего результата сессии `training` сразу `done` (шага `wellbeing` нет), строка самочувствия не пишется; таблица §11.4 для `diagnostic`, `training`, `free`: что пишется (`module_state`, строка диагностики) и чего не пишется; если в `SessionKind` уже есть `logic` и `mock` (I1a слита раньше) — `SessionController.start` с таким планом отклоняется ошибкой «вид сессии пока не поддержан» (ветки заменят I2a2 и I5a).
  - `registry.test.ts`: одиннадцать названий равны правому столбцу таблицы «Упражнения» §7.13.
  - Тесты экранов и моделей: каждое ожидание прежнего названия («ПЗМР», «Сложная реакция (СЗМР)», «Go/No-Go», «Реакция на движущийся объект», «Помехоустойчивость», «Струп», «Переключение правил», «Красно-чёрные таблицы Горбова», «Таблицы Шульте») переписывается на новое; других строк эта задача не меняет.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/controller.test.ts src/modules`.
- [ ] **Step 3: Implement** — каждое место, читавшее `this.counted`, получает вопрос к `sessionRules` с именем по смыслу (двигает уровни; пишет строку диагностики; читает историю; играет фиксированные `runs`). Таблица `wellbeing`, её строки, методы репозитория и раздел файла экспорта остаются. В e2e запуск упражнения в «Упражнениях» — по `data-exercise`, а не по названию.
- [ ] **Step 4: Run tests / gate** — гейт; `git diff 5483880 -- src/modules/reaction` показывает только строки `title`; `git diff --exit-code 5483880 -- src/session/__snapshots__/blocks.test.ts.snap`; снимок прогона проверки не изменился.
- [ ] **Step 5: Commit** — `refactor(session): explicit session kinds instead of counted, the wellbeing form leaves the flow, plain exercise names` (в конце сообщения — две строки из Global Constraints)

### Task I1a: миграция 0003, строки и репозитории, ключи настроек, новые виды сессий

**Files:**
- Create: `src-tauri/migrations/0003_logic.sql`
- Modify: `src-tauri/src/lib.rs`, `src/engine/types.ts` (`SessionKind` и `BLOCK_MODULE_IDS`; `SeriesRatingKey` и `FlaggedItem` уже объявила L1a), `src/engine/derive.ts`, `src/data/rows.ts`, `repository.ts`, `sqliteRepository.ts`, `memoryRepository.ts`, `repository.contract.ts`, `src/ui/progressModel.ts` (подписи двух новых видов сессий), `src/session/controller.ts` (ветки `logic` и `mock` в `sessionRules` — ошибка «пока не поддержан», если U4b2 уже слита)
- Test: `src/data/sqliteRepository.test.ts`, `memoryRepository.test.ts`, `src/engine/derive.test.ts`, тесты в `src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: от L1a — `PatternId`, `LessonId`, `BlockModuleId`, `LogicExerciseId`, `isModuleId`, `FlaggedItem`. Поток L не расширяет ни `SessionKind`, ни `BLOCK_MODULE_IDS` (Р1): оба значения вводит эта задача вместе с правкой мест, где без них не проходит `typecheck` (`src/ui/progressModel.ts`, `src/data/bundleSchema.ts`).
- Produces: `SessionKind = 'training' | 'diagnostic' | 'free' | 'logic' | 'mock'`; `BLOCK_MODULE_IDS`; `LogicItemRow` из §10.3 дословно (`answerText`, `givenText`, `dEff`, `reviewStage`); `Settings` с ключами `theme`, `lessonsSeen`, `flaggedItems`, `mockPostponedOn`, `checkPostponedOn` (типы и значения по умолчанию — таблица §10.6), `DEFAULT_SETTINGS`, `SETTINGS_KEYS`; `isCountedSession('logic') === true`.

**Spec:** §10.1, §10.2 (SQL — дословно, включая комментарии), §10.3 (`LogicItemRow`, правила `assertBlockPayload`), §10.4 (типы `listBlockLevels`; методы состояний упражнений — в I1b), §10.6, §10.8, §11.3 (`derive.ts`), §13.2 (пункт «CI»).

- [ ] **Step 1: Write the failing test**
  - `lib.rs`: `shipped_migration_checksums_are_pinned` — третья запись; `migrator_runs_once_and_is_a_no_op_on_the_next_start` — версии `[1, 2, 3]`; `migration_applies_on_sqlx_sqlite` — в списке таблиц есть `exercise_state`; новый `upgrades_a_0_3_0_database`: база на миграциях 1–2 с историей (сессии всех трёх видов, блоки нескольких модулей с флагами 0.3.0, испытания, задания рядов с `time_limit_ms`, проверка, самочувствие, `module_state`, `ratings`, настройки) → полный мигратор → версии `[1, 2, 3]`; число строк в каждой таблице прежнее; у старого задания `answer_text`, `given_text`, `d_eff`, `review_stage` — NULL, прежние столбцы прежние; `exercise_state` пуста; индекс `idx_logic_items_family_at` есть; вставка задания 0.4.0 со всеми четырьмя столбцами проходит.
  - `sqliteRepository.test.ts`: три миграции подряд на sql.js; задание читается и пишется с четырьмя новыми полями; строка до 0.4.0 читается с `null`.
  - `repository.contract.ts` (обе реализации): сессии видов `logic` и `mock`; блоки модулей `mental` … `details`, `mock`; `assertBlockPayload` отклоняет не конечный `dEff`, `reviewStage` вне 1–3, `answerText` длиннее 64 знаков, `givenText` длиннее 32; новые ключи настроек читаются значениями по умолчанию и сохраняются по одному.
  - `derive.test.ts`: `isCountedSession` — `training`, `free`, `logic`; `deriveModuleStates` пропускает блоки, чей `module` не `ModuleId`.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/data src/engine/derive.test.ts`; `cargo test --manifest-path src-tauri/Cargo.toml --workspace` (или отметка в отчёте, что крейт собирается только под Windows).
- [ ] **Step 3: Implement** — файл миграции — точный текст §10.2:
  ```sql
  -- 0.4.0: «Счёт и логика». Старые строки logic_items получают NULL в новых столбцах и остаются верными.
  ALTER TABLE logic_items ADD COLUMN answer_text TEXT;
  ALTER TABLE logic_items ADD COLUMN given_text TEXT;
  ALTER TABLE logic_items ADD COLUMN d_eff REAL;
  ALTER TABLE logic_items ADD COLUMN review_stage INTEGER;
  CREATE INDEX idx_logic_items_family_at ON logic_items (family, at);

  -- Кэш состояния упражнений «Счёт и логика»; полностью пересчитывается из истории (rebuildCaches).
  CREATE TABLE exercise_state (
    exercise         TEXT PRIMARY KEY NOT NULL,
    rating           REAL NOT NULL,
    n                INTEGER NOT NULL,
    pace             INTEGER NOT NULL,
    pace_window_json TEXT NOT NULL,
    last_trained_at  TEXT,
    sets             INTEGER NOT NULL,
    updated_at       TEXT NOT NULL
  );
  ```
  В самом файле строки идут без отступа, как в §10.2. В `migrations()` — версия 3, описание `logic exercises`. Окончания строк LF (`.gitattributes` это уже требует); контрольная сумма — SHA-384 файла (`sha384sum`), сверяется с тем, что печатает упавший тест. `INSERT` и `SELECT` заданий в обоих репозиториях включают четыре столбца. Прежние файлы миграций не открываются на запись. Исполнитель проверяет, как резервная копия перед миграцией узнаёт о новой версии (`src-tauri/backup`), и добавляет тест, если условие зависит от номера версии.
- [ ] **Step 4: Run tests / gate** — гейт и три команды `cargo`; `git diff --stat 5483880 -- src-tauri/migrations/0001_init.sql src-tauri/migrations/0002_logic_item_time_limit.sql` пуст.
- [ ] **Step 5: Commit** — `feat(data): migration 0003 — answer text, effective difficulty and review stage of items, the exercise state table, session kinds logic and mock` (в конце сообщения — две строки из Global Constraints)

---

## Волна 2 — прежние упражнения в новом виде

### Task U5a: экраны сессии в «приборе» — правило, отдых, карточка результата, конец карточки

**Files:**
- Create: `src/ui/views/KeyCaps.tsx`, `Badge.tsx`, `ResultPanel.tsx`, `Details.tsx`, `Mark.tsx` (с тестами), `src/testing/ScreenGallery.tsx`
- Modify: `src/ui/views/Instruction.tsx`, `Rest.tsx`, `ResultCard.tsx`, `CardDone.tsx`, `src/ui/styles/device.css`, `src/ui/styles/legacy.css` (удаляются правила этих экранов), `src/main.tsx` (проба `gallery`), `src/testing/e2eHooks.ts`, `tests/e2e/fixtures.ts` (`expectFitsViewport`), `tests/e2e/screens.spec.ts`
- Test: `src/ui/views/{Instruction,Rest,ResultCard,CardDone,KeyCaps,Details}.test.tsx`

**Interfaces:**
- Consumes: `InstructionView`, `ResultCardView`, `CardDoneView`; токены и базовые правила (U2a).
- Produces: `KeyCaps({ keys: readonly KeyLine[]; note: string | null })`, `Badge({ text })`, `ResultPanel({ children })`, `Details({ label: string; hint?: string; rows: ReadonlyArray<{ label: string; value: string }>; children? })`, `Mark({ kind: 'ok' | 'no' })`; `expectFitsViewport(page, what)`; галерея: `?e2e=1&probe=gallery:{имя}` и реестр `GALLERY` в `ScreenGallery.tsx` (экран по заготовленной модели, построенной настоящими функциями `wording`).

**Spec:** §8.4 (первый абзац и «Что в правиле»: размер правила 32/43 px, длиннее 140 знаков — 24/34 px), §7.1, §7.8, §7.9, §9.4 (строки «оценка словами, прибор», «правило, прибор», «клавиша на экране правила», «ключевое число», «заголовок экрана»), §9.5 (`ResultPanel`, `ResultCard`, `Details`, `KeyCaps`, `Badge`, `Mark`; колонка 640 px), §9.7 (п. 2, 5, 7), §8.13. **Макет:** кадр 11 (`reaction-instruction`), 12б (`reaction-rest`), 13 (`result-reaction`), 7 (`part-done` — в «приборе» на `ResultPanel`, без почерка).

- [ ] **Step 1: Write the failing test**
  - `KeyCaps`: при значениях — по строке на клавишу «{клавиша} — {значение}» (тире — отдельным элементом, как в макете); без значений — клавиши в один ряд; `note` — строкой под клавишами.
  - `Instruction`: строка «{название} · {partsLine}»; `partLabel` надстрочно; значков не больше двух; правило длиннее 140 знаков получает модификатор малого размера; Enter запускает `onStart`; Enter при фокусе на другой кнопке — нет.
  - `ResultCard`: «Подробнее» свёрнуто; Enter на `<summary>` раскрывает его и не вызывает `onContinue`; вторая половина строки числа («· обычно 301 мс») — отдельным элементом (цвет `--text-soft`); пометка стоит на той же карточке, что число.
  - `CardDone`: две колонки, вердикт справа; фокус при открытии — на заголовке.
  - e2e (`screens.spec.ts`): `expectFitsViewport` в 1280 × 720 для `instruction`, `rest`, `result` со свёрнутым «Подробнее», `done`; `data-world="device"` на всех экранах сессии карточки 2.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/views`.
- [ ] **Step 3: Implement** — размеры и отступы берутся из CSS кадров макета (`.dev`, `.dev-rule`, `.keycaps`, `.rest`, `.panel`, `.verdict` в `.world-device`, `.keyline`, `.tip`, `.next`, `.more`, `.kv`, `.day-rows`); цвета — только токены. Записи галереи: `result-device-better`, `result-device-worse-flag`, `result-device-details`, `result-long-run`, `instruction-device-badges`, `instruction-part-label`, `card-done-device`.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов. Снимки 1280 × 800: `instruction-device`, `instruction-device-badges`, `instruction-part-label`, `rest`, `result-device-better`, `result-device-worse-flag`, `result-device-details`, `result-long-run`, `card-done-device`; 1280 × 720: `instruction-device-720`, `rest-720`, `result-device-better-720`. Каждый сверен с кадром 11, 12б, 13 или 7; пути — в отчёт.
- [ ] **Step 5: Commit** — `feat(ui): device-world session screens — rule with keycaps, rest, result card, end of card` (в конце сообщения — две строки из Global Constraints)

### Task U5b: пауза, уведомления, усталость, экраны ошибок, проверка компьютера

**Files:**
- Create: `src/session/wording/service.ts`, `service.test.ts`
- Modify: `src/ui/views/Prompts.tsx`, `src/ui/views/Warnings.tsx` (только тексты и метки; логика замера не меняется), `src/ui/screens/Session.tsx`, `src/ui/App.tsx`, `src/session/steps.ts`, `src/session/controller.ts` (текст шага `notice` — из `wording`), `src/ui/styles/device.css`, `src/testing/ScreenGallery.tsx`, `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Test: `src/ui/screens/Session.test.tsx`, `src/ui/views/Warnings.test.tsx`, `src/ui/App.test.tsx`, `src/session/steps.test.ts`, `src/session/controller.test.ts`

**Interfaces:**
- Consumes: `DiscardOutcome`, `SaveErrorWhat`.
- Produces: `PauseView`, `pauseView(o, world)`; `NOTICE_TITLE`; `noticeText(reason: 'focus' | 'error' | 'timing' | 'restart'): string`; `RESTART_USED_HINT`; `FATIGUE: { text: string; primary: string; secondary: string }`; `saveErrorView(what: SaveErrorWhat, canAbandon: boolean): { text: string; note: string | null; skipLabel: string | null }`; `ERRORS: { boot; load; start; history; crash }`; `CHECKING: { title; note; battery; frames; go; back }`. Из `steps.ts` удаляются `discardText`, `UNRELIABLE_REPLAY_NOTICE`, `DIAGNOSTIC_RESTART_NOTICE`, прежний `RESTART_USED_HINT`, `AUDIO_NOT_PLAYED`, `saveErrorMessage` (с их тестами).

**Spec:** §8.7 (таблица паузы, уведомление, подсказка, вопрос об усталости; наборы — в I2a2), §8.12 (таблица целиком), §8.9 (второй абзац — тексты проверки компьютера), §7.13 (таблица «Состояния и сообщения»), §8.13. **Макет:** отдельных кадров нет — колонка 640 px «прибора», заголовок экрана 30/36, кнопки и «Подробнее» из блока «Система».

- [ ] **Step 1: Write the failing test**
  - `service.test.ts`: четыре строки таблицы §8.7 для упражнений карточки 2 → `pauseView` (строка, главная кнопка; две строки набора добавит I2a2); под строкой всегда «Сохранённые результаты не пропадут.», в «приборе» — ещё «Прервать часть без потерь можно в её первой трети.»; тексты уведомлений и подсказки — правый столбец таблицы «Состояния и сообщения» §7.13; `saveErrorView` — пять случаев второй кнопки из §8.12 («Пропустить эту часть», «Продолжить без обновления сложности», «Пропустить», «Закончить без сохранения итога», «Закончить на сегодня») и строка про несохранённый кэш; ни одна строка не проходит мимо `findForbidden`.
  - `Session.test.tsx`: экран паузы — `data-screen="pause"`, заголовок «Пауза», вторая кнопка «Закончить на сегодня» с `data-action="exit"`; уведомление — заголовок «Часть начнётся заново», `data-reason`; после двух сбоев экрана подряд — вторая кнопка «Закончить на сегодня»; усталость — главная «Закончить упражнение», вторая «Продолжить»; технический текст ошибки — в свёрнутом «Подробнее»; экран сбоя — «Что-то пошло не так. Сохранённые результаты на месте.»; «Не удалось начать тренировку.» — `start-failed`.
  - `App.test.tsx`: «Не удалось открыть данные тренажёра.» с «Повторить» (`boot-error`).
  - `Warnings.test.tsx`: «Проверяю компьютер…», «Не нажимай клавиши, это займёт секунду.»; замечания — «Подключи зарядку: на батарее время реакции измеряется неточно.», «Экран подтормаживает. Закрой лишние программы.»; кнопки «Всё равно начать» (главная) и «Назад». Проверки прежних текстов переписываются на эти.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/wording/service.test.ts src/ui`.
- [ ] **Step 3: Implement** — `Session.tsx` хранит в состоянии паузы `DiscardOutcome`, а не готовый текст; строку даёт `pauseView`. Маршрутизация Esc, `canStop`, бесплатный перезапуск и условие показа подсказки не меняются — меняются только строки и разметка. Записи галереи: `pause-restart`, `pause-counted`, `notice`, `fatigue`, `save-error`.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов. Снимки 1280 × 800 и 1280 × 720: `pause-restart`, `pause-counted`, `notice`, `fatigue`; 1280 × 800: `save-error`, `warn`. Пути — в отчёт.
- [ ] **Step 5: Commit** — `feat(ui): pause, restart notice, fatigue question and error screens in plain words` (в конце сообщения — две строки из Global Constraints)

### Task U6b: план дня для карточки «Реакция и внимание» и главная с карточками дня

**Files:**
- Create: `src/engine/dayPlan.ts`, `dayPlan.test.ts`, `src/session/wording/home.ts`, `home.test.ts`, `src/ui/views/DayCard.tsx`, `DayCard.test.tsx`
- Modify: `src/ui/homeModel.ts`, `src/ui/screens/Home.tsx`, `src/ui/App.tsx` (передаёт `otherCard` в сессию), `src/ui/screens/Session.tsx`, `src/ui/styles/paper.css`, `legacy.css`, `src/ui/progressModel.ts` (сюда переезжает `readinessOf`, если его импортирует «Прогресс»), `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Test: `src/ui/homeModel.test.ts`, `src/ui/screens/Home.test.tsx`

**Interfaces:**
- Consumes: `planTraining`, `PART_MINUTES`, `TEST_FORMAT_MINUTES`, `isDiagnosticDue`, `isRehearsalDue`, `planDiagnostic`, `trainingDayNumber` (U6a); `sessionOutcomes`, `verdictWord` (U3a, U3b); `EXERCISES`; `computeStreak`; настройка `checkPostponedOn` (I1a).
- Produces: из §6.6 дословно — `PartId`, `PartMode`, `DayPart`, `DayPlan`, `planDay(i: DayInput)`; `DayInput` и правила дня — раздел «Новые интерфейсы»; из §11.5 дословно — `DayCardModel`, `HomeModel`, `loadHomeModel(repo, today)`, но до задачи I3 `cards.logic` имеет тип `DayCardModel | null` и равен `null`; `DayCard({ card: DayCardModel; primary: boolean; onStart(): void; onPostpone?(): void })`; в `wording/home.ts` — `dateLine`, `testText`, `minutesText`, `cardRow`, `compactLine`, `doneLine`, `streakLine`, `TAPER_LINE`, `ALL_DONE_LINE`, `POSTPONE_LABEL`, `lastDoneText`.

**Spec:** §6.1, §6.3 (абзац о длительности), §6.5 (строка «Проверка»), §6.6 целиком, §7.9 (абзац `doneLine`), §8.2 (вся таблица, кроме строки «Как на тесте»), §11.5 (`HomeModel`), решения 35–37. **Макет:** кадры 1а (`today`) и 1б (`today-part-done`): `.day`, `.part`, `.part-head`, `.inside`, `.part.is-row`, `.under`.

- [ ] **Step 1: Write the failing test**
  - `dayPlan.test.ts` (покрытие 100 %): карточка 2 — режим `check`, когда `isDiagnosticDue` или `isRehearsalDue` и `checkPostponedOn` не сегодня (в первый день — проверка), иначе `training`; план — `planTraining` по состояниям «до сегодня» минус сегменты, у которых сегодня записана хоть одна часть того же назначения (разминка, длинная серия, обычное, усиленное); `done` — сегментов не осталось либо сегодня закончена сессия `training` или `diagnostic`; `started` — сегодня есть блоки `training`, но карточка не сделана; у `check` состояния `started` нет; `minutes` — сумма минут оставшихся сегментов (база 15, развитие 17, перегрузка 20, подводка 9; с «Красно-чёрной таблицей» +1); `exercises` — в порядке плана; `next` — первая несделанная карточка, сначала `logic`; `null`, когда всё сделано. Свойство: план, пересчитанный после любых k сделанных сегментов, равен исходному без них. Полночь: сессия с `startedAt` вчера в 23:50 и `endedAt` сегодня в 00:10 сегодня не считается — обе карточки `todo`.
  - `wording/home.test.ts`: строки таблицы §8.2 дословно: дата «Пятница, 27 ноября»; срок — «До теста 23 дня», «Тест сегодня», «Дата теста прошла — обнови её в настройках.», ссылка «Указать дату теста»; «около 15 минут»; строки развёрнутой карточки («Разминка — простая реакция, 2 минуты», «Длинная серия: {упражнение} — {N} {сигналов} подряд», «Усиленное: {упражнение} — труднее обычного», остальные — `cardLine`); свёрнутая строка через « · »; карточка «Проверка» — «10 упражнений, около 30 минут», «Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.», первая — «Первый замер: с ним будем сравнивать следующие.», ссылка «Не сегодня — обычная тренировка»; `doneLine` — четыре варианта §7.9; «Тренируешься 5 дней подряд» при N ≥ 2; строка подводки; «На сегодня всё. До завтра.».
  - `homeModel.test.ts`: состояния модулей для плана считаются по истории до сегодня (состав не меняется после первого упражнения); тренировка 0.3.0, законченная сегодня, даёт карточку 2 `done` (Review Focus 1); `doneLine` берёт вердикты из `sessionOutcomes` (Review Focus 2); серия дней считает сессии `logic`, `training`, `mock`, `diagnostic`, законченные или с блоком, по дню `startedAt`; `trainingDay` — по `card2Sessions`. Удаляются (вместе с функциями) тесты готовности на главной, названия и причины фазы, пронумерованного плана, напоминаний и строки раскладки.
  - `Home.test.tsx`: развёрнута карточка `next`, вторая свёрнута; Enter запускает `next` (и не срабатывает с фокусом на ссылке); «Начать» или «Продолжить»; сделанная карточка — строка `doneLine` с галочкой; ссылка «Не сегодня — обычная тренировка» пишет сегодняшнюю дату в `checkPostponedOn` и перечитывает модель; на карточках `data-part`, `data-state`; при возврате фокуса окна в другой местный день модель перечитывается (Review Focus 4); в сессию уходит `otherCard`.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/engine/dayPlan.test.ts src/session/wording/home.test.ts src/ui/homeModel.test.ts src/ui/screens/Home.test.tsx`.
- [ ] **Step 3: Implement** — `planDay` — чистая функция `DayInput`; `homeModel` только собирает вход из репозитория и вызывает `wording/home.ts`. Зерно плана — `hashString(today + ':' + sessionsBefore)`; продолженной карточки — по правилу раздела «Новые интерфейсы». Индекс готовности, фаза, пронумерованный план, напоминания и строка раскладки с главной убираются. e2e: запуск карточки — `[data-part="reaction"] [data-action]`; сценарий «за 20 дней до теста главная называет фазу» удаляется, вместо него — «за 9 дней до теста главная показывает строку подводки»; сценарий проверки ждёт на главной сделанную карточку.
- [ ] **Step 4: Run tests / gate** — гейт; покрытие `dayPlan.ts` 100 %. Снимки 1280 × 800: `home-first-day` (карточка «Проверка»), `home-check-day`, `home-both-todo` (пока одна карточка), `home-one-done`, `home-all-done`, `home-taper` — сверены с кадрами 1а и 1б; с клавиатуры: Tab — панель, главная кнопка, ссылка; Enter запускает карточку.
- [ ] **Step 5: Commit** — `feat(home): day cards — the reaction card planned from the history before today, started and done states` (в конце сообщения — две строки из Global Constraints)

### Task U7: «Проверка» — экран начала, результат в четыре колонки, «Подробнее»

**Files:**
- Create: `src/session/checkResult.ts`, `checkResult.test.ts`, `src/session/wording/check.ts`, `check.test.ts`, `src/ui/views/CheckResult.tsx`, `CheckResult.test.tsx`, `Intro.tsx`, `Intro.test.tsx`
- Modify: `src/session/steps.ts`, `src/session/controller.ts` (шаг `done` проверки), `src/ui/screens/Session.tsx` (экран начала; проверка компьютера по виду сессии), `src/ui/views/Done.tsx` → `src/ui/views/CheckDetails.tsx` (переименование; тест — `CheckDetails.test.tsx`), `src/ui/homeModel.ts` (`doneLine` проверки), `src/ui/styles/device.css`, `legacy.css`, `src/testing/ScreenGallery.tsx`, `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Test: `src/session/controller.test.ts`, `src/ui/screens/Session.test.tsx`, `src/ui/homeModel.test.ts`

**Interfaces:**
- Consumes: `DiagnosticResults`, `DiagnosticComparison`, `diagnosticValue`, `diagnosticChange`, `diagnosticComparable`, `diagnosticNorm`, `diagnosticDetailLines`, `readinessOfLatest`; `ResultPanel`, `Details` (U5a).
- Produces: из §7.10 дословно — `CheckRow`, `CheckResultView`, `checkResult(d, comparison, o)`; `CheckDetails` (раздел «Новые интерфейсы»); `DoneView` принимает окончательный вид §11.4 (`{ kind: 'check'; view: CheckResultView }`; `LegacyCheckDone` удаляется); `Intro({ title: string; lines: readonly string[]; onStart(): void; onBack(): void })`; `CheckResult({ view, onHome })`; в `wording/check.ts` — `CHECK_INTRO`, `checkHeadline`, `checkRowTexts`.

**Spec:** §7.10 целиком, §7.8 (последний пункт), §8.9 (столбец «Проверка»; абзац о проверке компьютера), §7.12 (правило 10), §7.13 (строки про диагностику и колонку «Перезапуск»), решения 26, 29. **Макет:** кадр 14 (`result-check`): `.check-head`, `.abil`.

- [ ] **Step 1: Write the failing test**
  - `checkResult.test.ts`: число строки — первый измеренный показатель списка §7.10; подпись упражнения — по таблице; слово — из сравнения этого же числа с прошлой проверкой по порогу `diagnosticChange` («так же» при разнице меньше 2 % или 5 мс); «первый замер» — нет прошлой проверки, показатель в ней не измерен или несравним (`diagnosticComparable`), колонка «было» пуста; «нет данных» — показатель не измерен; пример спеки целиком: «Проверка 3 · 27 ноября», «Лучше: реакция, переключение, числовые ряды. Слабее: память.», «Сравниваем с проверкой 13 ноября.», строки «262 мс / было 275 мс», «верно 95 % / было 95 %», «задержка 85 мс / было 110 мс», «6 цифр / было 7», «верно 14 из 20 / было 12»; все строки «так же» — «Без заметных изменений.»; первая проверка — «Первая проверка — с ней будем сравнивать следующие.» и нет второй строки; ненадёжный замер — `note` «Компьютер притормозил — это число может быть неточным.»; `details` — прежняя таблица с переименованными строками и колонкой «Начинал заново», «Готовность: {индекс} (в прошлый раз {индекс})», примечание об отложенных показателях. Свойство: слово строки соответствует сравнению показанных в ней чисел (Review Focus 2). Оценок 0–100 и строки «Логика» в модели нет.
  - `Intro.test.tsx`, `Session.test.tsx`: перед сессией `diagnostic` — экран `intro` с заголовком и четырьмя строками §8.9; до «Начать» строка сессии не создаётся; «Назад» возвращает на главную; экран `checking` показывается для `training`, `diagnostic` и `free` с упражнением «прибора».
  - `CheckResult.test.tsx`: `data-screen="done"`, четыре колонки, под названием способности мелко — упражнение; фокус на заголовке, автофокуса на нижней кнопке нет; «Подробнее» свёрнуто и содержит `CheckDetails`.
  - `homeModel.test.ts`: у сделанной карточки «Проверка» — «Сделано · {верхняя строка результата проверки}».
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/checkResult.test.ts src/session/wording/check.test.ts src/ui`.
- [ ] **Step 3: Implement** — `checkResult` считает числа и слова; тексты — `wording/check.ts`. `Done.test.tsx` переезжает в `CheckDetails.test.tsx`: проверки таблицы остаются, подписи — по §7.13 («проверка» вместо «диагностика», «Начинал заново»). Записи галереи: `check-result`, `check-result-details`.
- [ ] **Step 4: Run tests / gate** — гейт; оба снимка «Проверки» (блоков и прогона) не изменились. Снимки 1280 × 800: `check-intro`, `check-result`, `check-result-details`; 1280 × 720: `check-intro-720`; сверка с кадром 14.
- [ ] **Step 5: Commit** — `feat(check): the start screen and a five-row result — a word and one measured number per ability` (в конце сообщения — две строки из Global Constraints)

### Task U8a: «Результаты» — разделы 3–5, страница упражнения, страница проверки

**Files:**
- Create: `src/ui/resultsModel.ts`, `resultsModel.test.ts`, `src/session/wording/results.ts`, `results.test.ts`, `src/ui/screens/Results.tsx`, `ResultsExercise.tsx`, `ResultsCheck.tsx` (с тестами)
- Modify: `src/ui/App.tsx` (маршруты `results`, `results-exercise`, `results-check`), `src/ui/styles/paper.css`, `tests/e2e/screens.spec.ts`, `tests/e2e/flows.spec.ts`
- Test: `src/ui/App.test.tsx`

**Interfaces:**
- Consumes: `buildResultHistory`, `usualOf`, `verdictOf`, `shownValue` (U3a); `checkResult` (U7); `EXERCISES`; `LineChart`; `planFree`.
- Produces: `ResultsModel`, `ResultsRow`, `ExercisePageModel`, `loadResultsModel`, `loadExercisePage` (раздел «Новые интерфейсы»; `mock` и `logic` равны `null` до I5b и I3); в `wording/results.ts` — `keyText(kind, value)`, `trendWord`, `RESULTS_EMPTY`, `chartEmptyLine`, `bestLine`, `usualLine`.

**Spec:** §7.11 (разделы 3–6, оба абзаца о колонках, «Страница упражнения» — для упражнений реакции, таблиц и памяти), §7.12 (правило 6), §8.1 (маршруты, Esc на вложенной странице), §9.5 (колонка 640 px; «Подробнее» до 880 px). **Макет:** кадр 8 (`results`): `.sec`, `.row`, `.rows-2`, `.rows-link`, `.sec-note`.

- [ ] **Step 1: Write the failing test**
  - `resultsModel.test.ts`: раздел 3 — девять строк в порядке `pzmr`, `szmr`, `gonogo`, `rdo`, `pomeh`, `stroop`, `taskswitch`, `gorbov`, `schulte`; раздел 4 — «Память» и строка «На последней проверке: {N} {цифр} подряд.»; «обычно сейчас» — `usualOf` на сейчас для результатов `main` текущего варианта и **равно числу после слова «обычно» на карточке результата, построенной сейчас** (Review Focus 2); «две недели назад» — тот же `usualOf` на 14 дней назад; слово — по допуску §7.2; пустые случаи: «ещё не тренировал», «нет данных», «сравнить пока не с чем»; примеры: «231 мс · 244 мс · лучше», «мимо на 24 мс · на 31 мс», «1 мин 52 с · 2 мин 05 с», «запоминаешь 85 % · 80 % · так же»; раздел 5 — «Проверка {№} · {дата}» и верхняя строка её результата; длинная история (180 дней по две сессии) собирается, значения равны прямому пересчёту.
  - Страница упражнения: название, строка узнавания, график чисел результатов `main` текущего варианта за 60 дней, «Обычно: …», «Лучший: … ({дата})», кнопка «Тренировать отдельно»; меньше двух точек — «График появится после двух тренировок.».
  - Экраны: `data-screen` `results`, `results-exercise`, `results-check`; строка раздела открывает страницу; Esc на вложенной странице возвращает в раздел; раздел 6 «Подробнее» свёрнут, внутри — прежний «Прогресс», его модель грузится при раскрытии.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/resultsModel.test.ts src/session/wording/results.test.ts src/ui/screens`.
- [ ] **Step 3: Implement** — модель читает блоки и сессии одним проходом и использует те же функции, что карточка результата; своих формулировок в `resultsModel.ts` нет. Страница проверки рисует `CheckResult` по сохранённой строке диагностики.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки 1280 × 800: `results`, `results-details-open`, `results-exercise-device`, `results-check` — сверка с кадром 8; с клавиатуры: строки таблиц достижимы по Tab, Enter открывает страницу, Esc возвращает.
- [ ] **Step 5: Commit** — `feat(results): the Results page — usual now against two weeks ago, exercise and check pages` (в конце сообщения — две строки из Global Constraints)

### Task U8b: прежний «Прогресс» внутри «Подробнее» — подписи по словарю

**Files:**
- Modify: `src/ui/screens/Progress.tsx`, `src/ui/progressModel.ts`, `src/session/assessment.ts`, `src/ui/charts/LineChart.tsx`, `src/ui/styles/legacy.css`, `tests/e2e/restore.spec.ts`, `tests/e2e/flows.spec.ts`, `tests/e2e/screens.spec.ts`
- Delete: `src/ui/views/ReadinessBlock.tsx`
- Test: `src/ui/progressModel.test.ts`, `src/ui/screens/Progress.test.tsx`, `src/ui/charts/LineChart.test.tsx`, `src/session/assessment.test.ts`

**Interfaces:**
- Consumes: `findForbidden` (U3b).
- Produces: прежние экспорты `progressModel.ts` с новыми строками; `trendText` с текстами §7.11; у `assessModules` столбцы «Упражнение», «Обычно», «Лучший за 30 дней», «Для сравнения».

**Spec:** §7.13 (таблицы «Разделы прежнего „Прогресса“ внутри „Подробнее“» и «Показатели»), §7.11 (последний абзац — слова тренда), §13.3 (п. 1: эта задача — первая на урезание; тогда меняется только слово «диагностика» на «проверка»). Макета нет (содержимое «Подробнее»).

- [ ] **Step 1: Write the failing test** — в `progressModel.test.ts` и `Progress.test.tsx` каждое ожидание строки из левого столбца таблиц §7.13 переписывается на правый: заголовки разделов («Готовность», «Сложность по упражнениям», «Сегодняшняя форма», «Длинные серии», «Лучшие длинные серии», «Проверки: графики», «Сложность: графики», «Усиленные части за 28 дней: в среднем верных {x} %», «Поймай момент: перекос по скоростям за 28 дней», «Прерванные части по неделям», «История тренировок»), виды сессий («Счёт и логика», «Реакция и внимание», «Как на тесте», «Проверка», «Отдельное упражнение»), заголовки графиков по разделу «Показатели»; `trendText`: «Пока мало точек — нужно три.», «Заметных изменений нет.», «Стало лучше на {…} за {N} {недель}.», «Стало хуже на {…} за {N} {недель}.»; пустая карточка графика не рисуется (проверки «Нет данных» удаляются); столбцов «Ступень» и «Цель» нет. Новый тест: ни одна строка модели не содержит слов из `findForbidden(text, { details: true })`.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/progressModel.test.ts src/ui/screens/Progress.test.tsx src/session/assessment.test.ts`.
- [ ] **Step 3: Implement** — меняются только строки и состав столбцов; расчёты графиков не трогаются. Содержимое `ReadinessBlock` встраивается в раздел «Готовность». e2e: «История тренировок» ищется внутри раскрытого «Подробнее».
- [ ] **Step 4: Run tests / gate** — гейт. Снимок `results-details-open` (1280 × 800, вся страница) просмотрен: слов левого столбца словаря нет.
- [ ] **Step 5: Commit** — `feat(results): the former Progress page lives under Details with plain labels` (в конце сообщения — две строки из Global Constraints)

### Task U9: «Настройки» и «Упражнения» (упражнения карточки 2 и память)

**Files:**
- Create: `src/ui/screens/Exercises.tsx`, `Exercises.test.tsx`, `src/ui/exercisesModel.ts`, `exercisesModel.test.ts`, `src/ui/views/Segmented.tsx`, `Segmented.test.tsx`
- Modify: `src/ui/screens/Settings.tsx`, `src/ui/views/RestoreSection.tsx`, `src/ui/restore.ts`, `src/ui/App.tsx` (маршрут `exercises`; `data-theme` из настройки), `src/ui/styles/paper.css`, `legacy.css`, `src/session/wording/service.ts` (слова результата проверки компьютера), `tests/e2e/*.spec.ts`
- Delete: `src/ui/screens/Free.tsx`, `Free.test.tsx`
- Test: `src/ui/screens/Settings.test.tsx`, `src/ui/views/RestoreSection.test.tsx`, `src/ui/restore.test.ts`, `src/ui/App.test.tsx`

**Interfaces:**
- Consumes: настройка `theme` (I1a); `EXERCISES`; `planFree`; `lastDoneText` (U6b).
- Produces: `Segmented<T extends string>({ label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(v: T): void })`; `ExercisesModel`, `ExerciseCard`, `loadExercisesModel(repo: Repository, today: string): Promise<ExercisesModel>` (группа `logic` и список уроков пусты до I2b2 и I4b); `document.documentElement.dataset.theme` следует настройке `theme`.

**Spec:** §8.10 (группы «Реакция и внимание» и «Память»), §8.11 (вся таблица, кроме строки «Отмеченные задания» — она в I4a), §7.13 (таблица «Настройки»), §9.2 (второй пункт), §9.4 (абзац «Лицензии шрифтов»), §9.5 (`Segmented`). **Макет:** кадры 9а (`exercises`: `.ex-top`, `.ex-group`, `.ex-grid`, `.ex`) и 9б (`settings`: `.set`, `.set-line`, `.seg`, `.slider`, `.btn.is-small`).

- [ ] **Step 1: Write the failing test**
  - `Settings.test.tsx` (переписывается под новую компоновку): на виду четыре блока — «Дата теста» (поле и «Убрать дату»), «Кнопки» («Клавиатура», «Мышь», «Стрелки и цифры»; «Чем отвечать в упражнениях на реакцию.»), «Громкость помех» (ползунок 0–100 % с числом, «Проверить звук», пояснение), «Оформление» («Светлое», «Тёмное»); «Дополнительно» — свёрнутый `<details>`: «Проверка компьютера» с кнопкой «Проверить (3 секунды)» и результатом словами («Экран: 60 кадров в секунду», «Экран работает ровно» либо «Экран подтормаживает: пропущено {x} % кадров», «Точность замера реакции — около {x} мс»), флажок «Менять кнопки по дням» с пояснением, «Сохранить копию данных», «Восстановить из копии», «Сохранить отчёт об ошибке», «Версия {x}» и ссылка «Лицензии шрифтов» (три файла `licenses/*.txt`); изменение сохраняется сразу; обработчики (проверка компьютера, звук, экспорт, отчёт, восстановление) вызываются как раньше.
  - `RestoreSection.test.tsx`, `restore.test.ts`: предпросмотр и ход восстановления — со словами «тренировок», «частей», «проверок».
  - `App.test.tsx`: «Тёмное» ставит `data-theme="dark"` и сохраняется; при запуске атрибут берётся из настройки; на «прибор» настройка не влияет.
  - `exercisesModel.test.ts`, `Exercises.test.tsx`: строка «Любое упражнение можно сделать отдельно.»; группа «Реакция и внимание» — девять карточек (`pzmr` … `schulte`), «Память» — одна; на карточке название, строка «Что тренирует», «сегодня» / «вчера» / «{N} {дней} назад» / «ещё не делал»; щелчок или Enter запускает `planFree` (5 минут; «Красно-чёрная таблица» — три части) с `from: 'exercises'`; `data-screen="exercises"`, `data-exercise`.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui`.
- [ ] **Step 3: Implement** — в `Settings.tsx` меняются разметка и подписи; обработчики остаются. В тёмной «тетради» работают токены второго столбца §9.3 (проверка — снимки). `Free.tsx` удаляется вместе с тестом; e2e, запускавшие упражнение из списка, идут через карточки по `data-exercise`.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки 1280 × 800: `exercises`, `settings`, `settings-more`, `settings-dark`, `home-dark` — сверка с кадрами 9а и 9б и с токенами тёмной «тетради» (синяя ручка #9DB3FA, красная #F0897E, светлая главная кнопка); с клавиатуры: все переключатели и ползунок управляются клавишами.
- [ ] **Step 5: Commit** — `feat(ui): Settings with four visible blocks and a theme switch, the Exercises page replaces free training` (в конце сообщения — две строки из Global Constraints)

### Task I1b: состояния упражнений в репозитории, файл экспорта, пересчёт кэшей, закреплённые файлы

**Files:**
- Create: `tests/fixtures/export-0.2.0.json`, `tests/fixtures/export-0.3.0.json`, `tests/fixtures/caches-0.3.0.json`, `scripts/make-fixture.mjs`
- Modify: `src/data/repository.ts`, `sqliteRepository.ts`, `memoryRepository.ts`, `repository.contract.ts`, `bundleSchema.ts`, `importBundle.ts`, `export.ts`, `src/engine/derive.ts`
- Test: `src/data/bundleSchema.test.ts`, `importBundle.test.ts`, `export.test.ts`, `sqliteRepository.test.ts`, `memoryRepository.test.ts`, `src/engine/derive.test.ts`, `src/session/resultModel.test.ts`

**Interfaces:**
- Consumes: от L18 — `ExerciseState`, `defaultExerciseState`, `deriveExerciseStates(items, sets)`, `LogicDeriveItem`, `SetBoundary` (`src/engine/deriveLogic.ts`); от L1a — `SeriesRatingKey`, `isPatternId`, `patternOwner` — задания рядов отбираются как `patternOwner(family) === 'numseries'`.
- Produces: из §10.4 дословно — `getExerciseStates()`, `saveExerciseStates(s)`, `listBlockLevels(module: BlockModuleId)`, `getRatings(): Promise<Map<SeriesRatingKey, Rating>>`, `saveRatings(r)`; `ExerciseStateRow`; `rebuildCaches` с тремя шагами §10.7; `logicDeriveInput(sessions, blocks, items): { items: LogicDeriveItem[]; sets: SetBoundary[] }` в `src/data/export.ts`.

**Spec:** §10.4, §10.5 целиком (включая способ изготовления закреплённых файлов), §10.7, §10.8, §12.4 (пункт «Данные»).

- [ ] **Step 1: Write the failing test**
  - Контракт (обе реализации): `getExerciseStates()` без кэша — у всех девяти упражнений рейтинг 1000, `n` 0, темп 0, пустое окно, `lastTrainedAt` `null`, `sets` 0; `saveExerciseStates` заменяет кэш целиком; рейтинг с ключом `s_replace` сохраняется и читается; `listBlockLevels('mental')` возвращает блоки набора.
  - `bundleSchema.test.ts`: `kind` — пять значений; `module` — любой из `BLOCK_MODULE_IDS`; `family` — любой `PatternId`; четыре новых поля задания необязательны (нет поля — `null`; есть — проверяется: строка без повреждённых символов или `null`, `dEff` — конечное число или `null`, `reviewStage` — 1, 2, 3 или `null`); настройки из файла — по-прежнему только `testDate` и `layout`; оба закреплённых файла проходят проверку без изменений.
  - `importBundle.test.ts`: `export-0.2.0.json` и `export-0.3.0.json` восстанавливаются в пустую базу (`MemoryRepository` и sql.js): число строк по таблицам равно файлу; повторное восстановление ничего не добавляет; после восстановления вызван `rebuildCaches`; `lessonsSeen` и `flaggedItems` из файла не переносятся.
  - `export.test.ts`: экспорт пишет у заданий `answerText`, `givenText`, `dEff`, `reviewStage`, в `settings` — новые ключи, CSV — те же столбцы; `rebuildCaches` на истории файла 0.3.0 даёт состояния модулей и рейтинги семейств, равные `caches-0.3.0.json` (их посчитал код 0.3.0); состояния упражнений равны `deriveExerciseStates` по заданиям засчитываемых сессий; прежняя история рядов даёт упражнению `numseries` рейтинг и число наборов; закреплённые файлы не изменились (sha256 записаны в тесте).
  - `derive.test.ts`: `deriveRatings` берёт только задания, чей `family` — семейство рядов или `s_replace`.
  - `resultModel.test.ts`: история, построенная из файла 0.3.0, даёт «обычно» каждому упражнению, у которого в файле есть блоки; блоки файла 0.2.0 без полосы — отдельный вариант (Review Focus 1).
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/data src/engine/derive.test.ts`.
- [ ] **Step 3: Implement**
  - Закреплённые файлы делаются один раз и больше не меняются. `scripts/make-fixture.mjs` запускается **в рабочей копии версии 0.3.0** и использует только её код (через `createServer` из `vite` и `ssrLoadModule`: `SessionController`, `MemoryRepository`, `exportBundle`, `rebuildCaches`, `planDiagnostic`, `planTraining`, `planFree`, игроки `src/testing/sessionPlayers.ts`): зерно 1, часы с постоянным шагом, масштаб 0,02; история — проверка, три дня тренировок, отдельное упражнение каждого из 11 модулей, строка самочувствия. Команды (в отчёт):
    ```
    git worktree add ../stress-0.3.0 5483880
    cp scripts/make-fixture.mjs ../stress-0.3.0/scripts/ && (cd ../stress-0.3.0 && npm ci && node scripts/make-fixture.mjs --out ../stress/tests/fixtures)
    git worktree remove --force ../stress-0.3.0
    ```
    Скрипт пишет три файла: `export-0.3.0.json` (как есть), `caches-0.3.0.json` (`module_state` и `ratings` после `rebuildCaches` кода 0.3.0) и `export-0.2.0.json` — ту же историю без полей и значений, появившихся в 0.3.0 (флаги `warmup`, `test_format`, `discarded`; `band` в `paramsJson`; семейства рядов 0.3.0; поля `summaryJson` 0.3.0), с `appVersion = '0.2.0'`.
  - `rebuildCaches`: шаг 1 без изменений; шаг 2 — `deriveRatings` по отфильтрованным заданиям; шаг 3 — `deriveExerciseStates` и `saveExerciseStates`.
- [ ] **Step 4: Run tests / gate** — гейт; e2e `restore.spec.ts` зелёный.
- [ ] **Step 5: Commit** — `feat(data): exercise state cache, export and restore of 0.4.0 rows, pinned 0.2.0 and 0.3.0 export files` (в конце сообщения — две строки из Global Constraints)

---

## Волна 3 — стыковка с потоком L

### Task I2a1: `taskSet.ts` — состав, оценка и запись набора; наборы в модели результата и на экране правила

**Files:**
- Create: `src/session/taskSet.ts`, `taskSet.test.ts`, `src/session/wording/task.ts`, `task.test.ts`
- Modify: `src/session/steps.ts` (типы `SetItem`, `TaskAnswer`, `SetItemResult`), `src/session/blocks.ts` (`BlockPlan` + `{ kind: 'taskset'; exercise: LogicExerciseId; size: number }`), `src/session/resultModel.ts`, `src/session/wording/result.ts`, `src/session/instructionView.ts`
- Test: `src/session/resultModel.test.ts`, `wording/result.test.ts`, `wording/consistency.test.ts`, `instructionView.test.ts`

**Interfaces:**
- Consumes (поток L — имена его плана, таблица «Швы с потоком L»): `composeSet`, `SetSlot`, `PatternMeta`, `assembleSet(slots, { blockSeed, lastShown, flagged })`, `reviewChains`, `dueReviews`, `ReviewDue`, `ReviewInput` (L19a); `composeSeriesSet`, `SeriesSetItem`, `patternNames`, `TRAINING_SERIES_PATTERNS` (L9a, L9b); `structTargetFor`, `EXERCISE_D_RANGE`, `taskLimitMs`, `taskEffectiveDifficulty`, `ExerciseState`, `patternStats`, `LogicDeriveItem`, `SetBoundary`, `applySet`, `deriveExerciseStates` (L18); `checkAnswer(spec, given, mode)`, `showAnswer(spec, prompt?)`, `encodeAnswer`, `encodeGiven` (L1b); `TaskItem`, `PatternDef`, `PATTERNS` (только `lesson`), `patternsOf` (L2a); `setActiveBanks`, `FIXTURE_BANKS` — в тестах (L12); `SET_SIZE`, `FlaggedItem` (L1a); из кода — `deriveSeed`, `scaledCount`.
- Produces: `buildSet`, `scoreSet`, `setRows`, `setDeriveItems`, `reviewInputs`, `setParams`, `setSummary`, `SetContext` (раздел «Новые интерфейсы»); из §11.4 дословно — `SetItem`, `TaskAnswer`, `SetItemResult`; из §7.3 — `Mistake`, поле `ExerciseOutcome.mistakes`, параметр `items` у `exerciseOutcome`, `MistakeView`, `ResultCardView.mistakes`; из §8.4 — `LOGIC_RULES`, `LOGIC_KEYS`; `wording/task.ts` — слова экрана набора (§8.6). Своей сборки заданий и своего правила рейтинга и темпа в `taskSet.ts` нет: это `assembleSet` и `applySet` потока L.

**Spec:** §4.1–§4.7 (правила — как их исполняет набор), §2.4.2 (таблица подсказок), §2.4.4, §7.2 (строка «наборы»), §7.4 (таблица наборов), §7.5 (строка «наборы»), §7.6 (строка «наборы»), §8.4 (таблица правил и клавиш наборов), §10.3 (JSON блока набора), §10.7 (тест эквивалентности). Экранов нет.

- [ ] **Step 1: Write the failing test**
  - `taskSet.test.ts` (настоящие генераторы «Устного счёта» и малые банки через `setActiveBanks(FIXTURE_BANKS)`):
    - `buildSet`: цель — `structTargetFor(state.rating, state.pace, EXERCISE_D_RANGE[e])`; места — `composeSet` (размер, цель, `patternsOf` как `PatternMeta`, `patternStats` по истории, `dueReviews(reviewChains(reviewInputs(…)), …, today)`, `lessonsSeen`); задания — `assembleSet(slots, { blockSeed, lastShown, flagged })`, где `lastShown(pattern)` строится по истории всех сессий; `SetItem.timeLimitMs = taskLimitMs(task.baseLimitMs, state.pace)`, `review` — из места; повторения стоят первыми (не больше двух, разных видов); отмеченная запись банка в набор не попадает; `lessons` — уроки видов набора (`PATTERNS[p].lesson`), которых нет в `lessonsSeen`, в порядке появления, не больше двух; ряды — `composeSeriesSet({ size, rng, ratings, pace, due })` как есть; одинаковый `SetContext` даёт одинаковый набор. `reviewInputs`: поля `answered`, `day`, `kind`, `reviewStage`, `modern`, `flagged`, `bank` — по определению `ReviewInput` в плане потока L.
    - `scoreSet`: `checkAnswer(…, 'training')`; `given = null` — неверно; успех — верно и `timeMs ≤ timeLimitMs`; `reason` переносится; `dEff = taskEffectiveDifficulty(difficulty, baseLimitMs, limitMs)`; ответы не от этих заданий — `RangeError`.
    - `setRows`: поля §10.3 (`family` — вид; `answer` — 0 у новых видов и число у рядов; `answerText`, `givenText`, `dEff`, `reviewStage`, `timeLimitMs`).
    - `setDeriveItems` и `applySet`: строки набора, пропущенные через `setDeriveItems`, дают в `applySet` рейтинг, темп, `sets + 1` и (для рядов) рейтинги семейств. Свойство (1000 прогонов): состояние после нескольких наборов подряд через `applySet` равно `deriveExerciseStates` по тем же строкам; каждый записанный блок — отдельный набор (после Esc их два, Р11).
    - `setParams`, `setSummary`: формы JSON §10.3 поле в поле.
  - `resultModel.test.ts`: исход набора — число «верных из n», «обычно» `round(медиана долей · n)`, допуск `max(1, round(0,1·n))`; четыре правила совета (не успел ≥ 30 % → `s_timeouts`; вид с двумя и больше ошибками, при равенстве встретившийся раньше → `s_pattern` с `pattern`; иначе при ошибках → `s_scattered`; без ошибок → `s_all_correct`); сложность — рейтинг ±15 и темп по §7.5; строки «Подробнее» набора; `mistakes` — неверные задания по порядку с причиной.
  - `wording`: «Верно 8 из 10 · обычно 7»; совет правила 2 — «Чаще всего ошибался в заданиях {tipName}. {advice}» с названиями из `patternNames(pattern)` (в том числе для семейств рядов; `PATTERNS` напрямую не читается); строки «{title}: 3 из 3» в «Подробнее» — тоже из `patternNames`; «Как решать: {заголовок урока}» — только при совете по правилу 2 и виде с уроком; `MistakeView` — ответ пользователя текстом (у вариантов — текст выбранного, без ответа — «—»), верный ответ через `showAnswer(spec, prompt)` с единицей, шаги без последней строки «Ответ: …»; свойства согласованности U3b выполняются и для наборов.
  - `instructionView.test.ts`: правило и клавиши каждого из девяти упражнений — таблица §8.4 дословно; `partsLine` — «12 заданий».
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session`.
- [ ] **Step 3: Implement** — `taskSet.ts` не знает о контроллере и репозитории: всё приходит в `SetContext`; он только связывает функции потока L и переводит их результат в строки и JSON §10.3.
- [ ] **Step 4: Run tests / gate** — гейт; снимок `blocks.test.ts.snap` не изменился.
- [ ] **Step 5: Commit** — `feat(session): task sets — composition, scoring, rows, rating and pace; sets in the result model and the rule screen` (в конце сообщения — две строки из Global Constraints)

### Task I2a2: наборы в контроллере — сегменты `logic`, запись, Esc в наборе

**Files:**
- Create: `src/ui/views/StepPending.tsx`
- Modify: `src/engine/planner.ts`, `src/session/controller.ts`, `src/session/steps.ts`, `src/session/wording/service.ts` (две строки паузы набора), `src/ui/screens/Session.tsx`, файлы, читающие `segment.module` как `ModuleId` (`src/ui/homeModel.ts`, `src/engine/dayPlan.ts` — через `isModuleId`)
- Test: `src/engine/planner.test.ts`, `src/session/controller.test.ts`, `src/session/wording/service.test.ts`

**Interfaces:**
- Consumes: `buildSet`, `scoreSet`, `setRows`, `setDeriveItems`, `setParams`, `setSummary` (I2a1); `applySet` (L18) — состояние и рейтинги рядов после набора; `getExerciseStates`, `saveExerciseStates`, `saveRatings`, `listLogicItems` (I1b); `exerciseOutcome` с `items`.
- Produces: `Segment.module: ExerciseId | 'mock'`, `SegmentPurpose` + `'mock'`; `planFreeSet(exercise, seed)`; шаг `{ kind: 'task_set'; exercise; items; from; of }` (§11.4); `submitTaskSet(answers)`; `discardBlock` принимает `TaskAnswer[]` и возвращает `set_saved` или `set_restarted`; `SessionStartOptions.lessonsSeen`, `flaggedItems`; ветка `logic` в `sessionRules`.

**Spec:** §11.4 (таблица «что пишется», абзацы «Сегменты и `ModuleId`» и «Запись», поток `logic`, `free` (набор)), §6.2 (пункт «Сегменты»), §4.7, §8.7 (две строки набора и абзац «Esc в наборе»), §12.4 (набор с Esc; повторения на первых местах; очередь записи), решение 31. Экранов нет: ветка `task_set` в `Session.tsx` — заглушка `StepPending` (до I2b2 из интерфейса до набора не дойти).

- [ ] **Step 1: Write the failing test**
  - `planner.test.ts`: `planFreeSet('percent', seed)` — `{ kind: 'free', seed, segments: [{ module: 'percent', purpose: 'logic', budgetMs: 0, items: SET_SIZE.percent }] }`.
  - `controller.test.ts`: сессия `logic` и сессия `free` с набором: правило → `task_set` → `result`; блок пишется одним `addBlock` с заданиями (`lBefore = lAfter = 0`, `score = верных / всего`, флагов нет), затем в той же очереди `saveExerciseStates` (для рядов — ещё `saveRatings`); `module_state` и строка диагностики не пишутся; отдельный набор двигает рейтинг и темп; повторения стоят первыми; Esc без решённых заданий — `set_restarted`, ничего не записано, набор начинается с новым зерном; Esc с решёнными — `set_saved`: решённые записаны обычным блоком, сегмент продолжает новым блоком из оставшегося числа заданий (`from` — следующий номер, `of` — размер набора), текущее задание не засчитано и больше не показано, штрафа нет; сегмент играет блоки, пока записанных заданий меньше `items`; ошибка записи блока и ошибка записи кэша ведут на прежний экран `save_error`; после нескольких наборов `exercise_state` в репозитории равен результату `rebuildCaches` (эквивалентность §10.7); сессия `mock` по-прежнему отклоняется.
  - `service.test.ts`: «Решённые задания сохранены. Дальше — новые.» и «Набор начнётся заново, с новыми заданиями.»; у паузы набора нет строки про первую треть.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/controller.test.ts src/engine/planner.test.ts`.
- [ ] **Step 3: Implement** — сегменты `purpose: 'logic'` идут отдельной веткой контроллера; код уровней, полос и усталости получает модуль только после `isModuleId` (ошибки компиляции от расширения `Segment.module` исправляются сужением, без приведений типа). Контроллер читает `getExerciseStates()` и `listLogicItems()` при старте сессий с наборами. Уроки `buildSet().lessons` пока не показываются (I4b). Состояние упражнения и рейтинги рядов после набора — результат `applySet` по строкам `setDeriveItems`; он же пишется `saveExerciseStates` и `saveRatings`.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; оба снимка «Проверки» не изменились.
- [ ] **Step 5: Commit** — `feat(session): task sets in the controller — logic segments, one write per set, Esc keeps the solved items` (в конце сообщения — две строки из Global Constraints)

### Task I2b1: компоненты экрана набора на листе в клетку

**Files:**
- Create: `src/ui/views/TaskSetView.tsx`, `TaskPrompt.tsx`, `AnswerField.tsx`, `OptionList.tsx`, `SolutionSteps.tsx`, `Sheet.tsx`, `TimeBar.tsx` (с тестами)
- Modify: `src/ui/styles/paper.css`, `src/testing/ScreenGallery.tsx`, `src/testing/e2eHooks.ts`, `src/main.tsx` (проба `task:{pattern}:{seed}:{targetD}`), `tests/e2e/screens.spec.ts`
- Test: названные выше

**Interfaces:**
- Consumes: `StepOf<'task_set'>`, `TaskAnswer` (I2a1, I2a2); `checkAnswer`, `HINT_TEXT`, `encodeChoice`, `showAnswer(spec, prompt)` (L1b); `Prompt`, `AnswerSpec` (L2a); `ColumnWork` — экспорт по умолчанию из `src/ui/views/ColumnWork.tsx` (L4a); слова `wording/task.ts`.
- Produces: `TaskSetView` и `TaskPrompt` со свойствами §11.5 дословно; `AnswerField({ spec: AnswerSpec; hint: string | null; disabled: boolean; onSubmit(raw: string): void })`; `OptionList({ options: readonly string[]; pick: 1 | 2; chosen: readonly number[]; marks?: ReadonlyArray<'ok' | 'no' | null>; onToggle(i: number): void })`; `SolutionSteps({ lines: readonly string[] })`; `Sheet({ children })`; `TimeBar({ leftMs: number; limitMs: number })`.

**Spec:** §8.6 целиком, §4.5, §2.4.2 (подсказка не завершает задание), §9.4 (строки «текст задания», «подпись на листе», «выражение, ряд», «клетка», «единица у поля»), §9.5 (`Sheet`, `TimeBar`, `AnswerField`, `OptionList`, `ColumnWork`, `SolutionSteps`, `Mark`), §9.7 (п. 7, 8), §8.13, §11.5 (последний абзац — таймеры), решения 12, 49. **Макет:** кадры 2 (`task-number`), 3а (`task-feedback`), 3б (`task-feedback-column`), 4а (`task-choice-5`), 4б (`task-choice-3`).

- [ ] **Step 1: Write the failing test**
  - `TaskPrompt`: пять видов `Prompt`; текст — основным шрифтом, выражения, ряды и пары — моноширинным; у вариантов строки `context` стоят над вопросом и печатаются как есть (номера «1.», «2.», «3.» уже в строках, Р8 потока L); пары — в две колонки; единица `unitLabel` печатается как есть, без склонения (Р5).
  - `AnswerField`: Enter отдаёт ввод; единица стоит после поля; при `unitLabel = '%'` знак % в конце допустим; подсказка показывается под полем.
  - `OptionList`: клавиши 1…n выбирают (выбранный обведён), повторное нажатие снимает; в «двух из пяти» отмечено не больше двух; щелчок — выбор.
  - `TaskSetView` (поддельные часы): заголовок «{название упражнения} · задание {i} из {n}»; «Осталось: {N} с»; нечитаемая запись — подсказка `HINT_TEXT[hint]`, задание остаётся, время идёт; выбор вариантов уходит в `checkAnswer` и в `TaskAnswer.given` записью `encodeChoice` («#3», «#2+#5»); Enter без выбора — «Выбери вариант.», при неполной паре — «Отметь две фразы.»; Пробел — «Пропущено» с разбором; время вышло — «Время вышло» без строки «Твой ответ»; верно — «Верно» с галочкой и через 600 мс следующее задание; неверно — «Неверно», «Твой ответ: …» зачёркнут, «Верный ответ: …» с единицей, шаги без последней строки, запись в столбик, «Дальше» по Enter; у вариантов на обратной связи верный отмечен галочкой, выбранный неверный — крестом; «Верно» и «Неверно» объявляются через `aria-live="polite"`; после последнего задания — `onSubmit(answers)`; `onProgress(share, answered)` после каждого ответа; корень — `data-screen="taskset"`, `data-phase`; при `exposeAnswer` — `data-answer-kind` и `data-e2e-answer` (число — запись `encodeAnswer`, варианты — номера клавиш показа «3» или «2,5»); у буквенного ряда — подсказка «Ответ — буква. Алфавит без Ё. Раскладку переключать не нужно.»; потеря фокуса окна задание не прерывает (решение плана: время идёт).
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui/views`.
- [ ] **Step 3: Implement** — таймеры как в `NumSeriesView`: `performance.now`, `setTimeout` на срок, тик 250 мс (сам `NumSeriesView.tsx` не меняется). Все высоты на листе кратны клетке 24 px; блок текста дополняется снизу до целой клетки. Проба `task:` строит шаг из одного задания через `generateTask` или `bankTask`.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки через пробу, 1280 × 800: `taskset-number`, `taskset-series`, `taskset-choice5`, `taskset-choice3`, `taskset-pick2`, `taskset-pairs`, `taskset-hint`, `feedback-correct`, `feedback-wrong`, `feedback-wrong-column-division`, `feedback-wrong-column-multiplication`, `feedback-timeout`; 1280 × 720: `taskset-number-720`, `taskset-pairs-720`, `feedback-wrong-column-division-720` — сверка с кадрами 2–4б; линии клетки совпадают с базовыми линиями цифр.
- [ ] **Step 5: Commit** — `feat(ui): the task set screen — a squared sheet, an answer field, numbered options, feedback with the worked solution` (в конце сообщения — две строки из Global Constraints)

### Task I2b2: набор в сессии, страница результата «тетради», наборы в «Упражнениях»

**Files:**
- Create: `src/ui/views/ResultPage.tsx`, `ResultPage.test.tsx`, `src/testing/e2eBanks.ts`
- Modify: `src/ui/screens/Session.tsx`, `src/ui/views/ResultCard.tsx`, `CardDone.tsx`, `Instruction.tsx`, `src/ui/exercisesModel.ts`, `src/ui/screens/Exercises.tsx`, `src/ui/styles/paper.css`, `src/engine/planner.ts`, `src/session/blocks.ts`, `steps.ts`, `controller.ts` (удаление прежнего тренировочного пути рядов), `src/main.tsx`, `tests/e2e/bot.ts`, `tests/e2e/flows.spec.ts`, `screens.spec.ts`, `src/testing/ScreenGallery.tsx`
- Test: `src/ui/screens/Session.test.tsx`, `src/ui/views/{ResultCard,CardDone,Instruction}.test.tsx`, `src/ui/exercisesModel.test.ts`, `src/ui/screens/Exercises.test.tsx`, `src/session/blocks.test.ts`, `controller.test.ts`, `steps.test.ts`

**Interfaces:**
- Consumes: `TaskSetView` (I2b1); `planFreeSet` (I2a2); `setActiveBanks`, `FIXTURE_BANKS` (L12).
- Produces: `ResultPage({ children })`; в `bot.ts` — `playTaskSet(page, o?: { wrongAt?: number[]; skipAt?: number[] })` (§11.6) и экран `taskset` в `playSession`; группа «Счёт и логика» в `ExercisesModel` (девять карточек, запуск `planFreeSet`); малые банки в режиме e2e: при `?e2e=1` `main.tsx` до первого рисования лениво грузит `src/testing/e2eBanks.ts` (отдельный кусок сборки, как проба `pzmr`) и вызывает `setActiveBanks(FIXTURE_BANKS)`; без `?e2e=1` активны `FULL_BANKS`; `vite.config.ts` и `playwright.config.ts` не меняются. Удаляются: тренировочный `BlockPlan` рядов (`numseries` с `diagnostic: false`), `SERIES_INSTRUCTION_TRAINING`, `seriesLine`, засчёт Esc в рядах; `planFree('numseries')` — `RangeError` (ряды запускаются `planFreeSet`).

**Spec:** §7.1 (второй абзац: набор), §8.6 (последние два абзаца), §8.7 (Esc в наборе), §8.10 (группа «Счёт и логика», девять упражнений), §9.1, §9.4 (оценка словами в «тетради»: почерк 50/50, цвет `--correction`, наклон −2°), §9.5 (`ResultPage`), §11.6, §12.5 (последний абзац: малые банки). **Макет:** кадры 5а (`result-logic`), 7 (`part-done`), 9а (группа «Счёт и логика»), 15а (`result-logic-dark`).

- [ ] **Step 1: Write the failing test**
  - `Session.test.tsx`: ветка `task_set` рисует `TaskSetView` (заглушки больше нет); Esc в наборе вызывает `discardBlock('user', share, answered)` и открывает паузу со строкой набора; перед наборами нет экрана `checking`; `data-world="paper"` на всех экранах сессии с наборами.
  - `ResultCard`, `CardDone`, `Instruction`: в «тетради» карточка стоит на `ResultPage` (красная линия полей, вердикт почерком), в «приборе» — на `ResultPanel`; кнопка «Ошибки ({N})» есть только при переданном `onMistakes` (подключит I4a); экран правила набора — правило по строкам и клавиши списком.
  - `exercisesModel.test.ts`, `Exercises.test.tsx`: группа «Счёт и логика» — девять упражнений с `planFreeSet`; «Числовые ряды» запускают набор.
  - Удаление прежнего пути рядов: тесты тренировочных рядов в `blocks.test.ts`, `controller.test.ts`, `steps.test.ts` удаляются вместе с кодом (снимок диагностики и тесты рядов «Проверки» остаются без правок); сценарий e2e «пропущенное задание ряда — ошибка» переписывается на набор (Пробел → «Пропущено»).
  - e2e: отдельный набор «Устного счёта» и набор «Слов» (на малых банках) из «Упражнений» проходятся ботом до карточки результата; ошибка в «Счёте на бумаге» показывает запись в столбик.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui src/session`.
- [ ] **Step 3: Implement** — `playTaskSet` читает `data-answer-kind` и `data-e2e-answer`: число вводит и жмёт Enter; вариант — клавишу номера и Enter; два варианта — две клавиши и Enter; на местах `wrongAt` отвечает неверно (число — верный ответ плюс 1, вариант — следующий по кругу) и на обратной связи жмёт главную кнопку; на местах `skipAt` — Пробел. Записи галереи: `result-paper-better`, `result-paper-first`, `result-paper-details`, `card-done-paper`, `instruction-paper`.
- [ ] **Step 4: Run tests / gate** — гейт; проверка неприкосновенных файлов; оба снимка «Проверки» не изменились; `git diff 5483880 -- src/ui/views/NumSeriesView.tsx` — только атрибут из U1. Снимки 1280 × 800: `instruction-paper`, `result-paper-better`, `result-paper-first`, `result-paper-details`, `card-done-paper`, `taskset-dark`; 1280 × 720: `result-paper-better-720` — сверка с кадрами 5а, 7, 15а.
- [ ] **Step 5: Commit** — `feat(ui): task sets in a session, the paper result page, the nine logic exercises on the Exercises page` (в конце сообщения — две строки из Global Constraints)

### Task I3: карточка «Счёт и логика» в плане дня, раздел 2 «Результатов»

**Files:**
- Create: `tests/sim/day-plan.sim.test.ts`
- Modify: `src/engine/dayPlan.ts`, `src/ui/homeModel.ts`, `src/ui/screens/Home.tsx`, `src/ui/App.tsx`, `src/ui/resultsModel.ts`, `src/ui/screens/Results.tsx`, `ResultsExercise.tsx`, `src/session/wording/home.ts`, `results.ts`, `tests/e2e/flows.spec.ts`, `screens.spec.ts`
- Test: `src/engine/dayPlan.test.ts`, `src/ui/homeModel.test.ts`, `src/ui/screens/Home.test.tsx`, `src/ui/resultsModel.test.ts`

**Interfaces:**
- Consumes: `ExerciseState`, `deriveExerciseStates` (L18); `NUMERIC_EXERCISES`, `VERBAL_EXERCISES`, `SET_SIZE` (L1a); `getExerciseStates`, `listLogicItems` (I1b); набор в сессии (I2b2).
- Produces: из §6.2 дословно — `LOGIC_GOAL_RATING = 1400`, `logicPriority(s, todayIso)`; `planLogic`, `setMinutes` (раздел «Новые интерфейсы»); `planDay` с `logic` (режим `sets`); `HomeModel.cards.logic` — `DayCardModel` без `null`; `ResultsModel.logic`.

**Spec:** §6.2 целиком, §2.1 (абзац «Минут (оценка)»), §6.6 (пункт «Что уже сделано сегодня» — наборы), §6.7, §7.11 (раздел «Счёт и логика» и график упражнений «Счёт и логика»), §8.2, §13.3 (п. 4), решения 7, 8, 27, 36. **Макет:** кадры 1а, 1б и раздел «Счёт и логика» кадра 8.

- [ ] **Step 1: Write the failing test**
  - `dayPlan.test.ts`: порядок — `mental` → первое упражнение на счёт → упражнение на слова и логику → второе на счёт; выбор по приоритету `min(дней с последнего набора, 8)/2 + clamp((1400 − R)/400, 0, 1)` (без наборов — 8 дней), при равенстве — кого не было дольше, затем порядок списка; подводка (9 дней и меньше) — `mental`, одно на счёт, одно на слова и логику; день теста — только `mental`; сегмент — `{ module, purpose: 'logic', budgetMs: 0, items: SET_SIZE[module] }`; зерно — `hashString(today + ':logic:' + sessionsBefore)`; минуты — сумма `setMinutes` плюс по минуте на упражнение (для «Устный счёт, Проценты и дроби, Слова, Задачи» при оценках по умолчанию — 21); `setMinutes` — по умолчанию из таблицы §2.1, с третьего набора — медиана не больше пяти последних длительностей с округлением вверх до минуты; сегодня записано `items` заданий упражнения — сегмент убран, меньше — остаётся с остатком; приоритеты — по истории до сегодня (состав не меняется в течение дня); свойство «пересчёт равен остатку».
  - `day-plan.sim.test.ts` (60 дней, зёрна 1–10, среди моделей — «одно упражнение сильное, остальные слабые»): «Устный счёт» — в каждый день с обычной карточкой 1; каждое упражнение на счёт — не реже раза в 4 таких дня, на слова и логику — раза в 6, в подводке — 5 и 7; «Проверка» — в 1-й день и затем каждые 14; план, пересчитанный в середине дня, равен остатку исходного. (Проверки «Как на тесте» добавит I5a.)
  - `homeModel.test.ts`, `Home.test.tsx`: развёрнута карточка «Счёт и логика» со строками «{название} — {cardLine}» и «около {N} минут»; после Esc в середине карточки — «Продолжить» и остаток (Review Focus 4); `doneLine` карточки 1; `otherCard` передаётся в обе стороны; серия дней считает сессии `logic`. Переходного `null` в типе больше нет.
  - `resultsModel.test.ts`: девять строк «упражнение · обычно верно · сложность» («Устный счёт · 18 из 20 · растёт»); без наборов — «ещё не тренировал»; слово — по таблице §7.11 (наборов меньше 4 или первый набор меньше 7 дней назад — «мало данных»; разница рейтинга ≥ 40 — «растёт»; ≤ −40 — «снижается»; иначе «без изменений»), `R_then` — рейтинг по истории на 14 дней назад либо после первого набора; страница упражнения — рейтинг после каждого набора за 60 дней без чисел на оси, подпись «Чем выше линия, тем сложнее задания, которые ты решаешь.», «Лучший набор: {x} из {n} ({дата})».
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/engine/dayPlan.test.ts tests/sim/day-plan.sim.test.ts src/ui`.
- [ ] **Step 3: Implement** — `planLogic` — чистая функция состояний «до сегодня»; `homeModel` считает их `deriveExerciseStates` по заданиям до сегодняшнего дня. e2e: карточка 1 с главной проходится ботом (четыре набора), экран «Готово · …», главная показывает её сделанной, Enter запускает карточку 2.
- [ ] **Step 4: Run tests / gate** — гейт и симуляции; покрытие `dayPlan.ts` 100 %. Снимки 1280 × 800: `home-both-todo`, `home-one-done`, `home-all-done`, `home-taper`, `results`, `results-exercise-paper` — сверка с кадрами 1а, 1б, 8.
- [ ] **Step 5: Commit** — `feat(day): the logic card — mental arithmetic and three sets by staleness and weakness; logic exercises on the Results page` (в конце сообщения — две строки из Global Constraints)

### Task I4a: разбор ошибок и «Задание с ошибкой?»

**Files:**
- Create: `src/ui/views/Mistakes.tsx`, `Mistakes.test.tsx`
- Modify: `src/session/controller.ts`, `src/session/taskSet.ts`, `src/ui/screens/Session.tsx`, `src/ui/screens/Settings.tsx`, `src/ui/errorLog.ts` (отчёт об ошибке), `src/ui/styles/paper.css`, `src/testing/ScreenGallery.tsx`, `tests/e2e/flows.spec.ts`, `screens.spec.ts`
- Test: `src/session/controller.test.ts`, `taskSet.test.ts`, `src/ui/screens/{Session,Settings}.test.tsx`, `src/ui/errorLog.test.ts`

**Interfaces:**
- Consumes: `MistakeView` (I2a1); `TaskPrompt`, `SolutionSteps`, `ColumnWork`, `Mark`, `ResultPage`; настройка `flaggedItems` (I1a); `FlaggedItem`.
- Produces: `Mistakes` со свойствами §11.5; метод контроллера `flagItem(ref: MistakeView['flagRef']): Promise<void>` (§11.4).

**Spec:** §8.8 целиком, §3.9, §8.11 (строка «Отмеченные задания»), §4.6 (правило 1 — отмеченные задания цепочку не начинают), §8.13, решения 15, 44. **Макет:** кадры 5б (`mistakes`) и 15б (`mistakes-dark`): `.err`, `.err-n`, `.task-s`, `.err-ans`, `.err-sol`.

- [ ] **Step 1: Write the failing test**
  - `Mistakes.test.tsx`: `data-screen="mistakes"`; название упражнения и заголовок «Ошибки ({N})»; у каждого задания — крест и «Задание {i}», задание как оно выглядело, «Твой ответ: …» зачёркнут («—», если ответа не было; у вариантов — текст выбранного), «Верный ответ: …» с единицей, ссылка «Задание с ошибкой?», шаги без «Ответ: …», запись в столбик; главная кнопка — `backLabel`; Enter и Esc возвращают; ссылка достижима по Tab, Enter на ней отмечает задание и экран не закрывает; отмеченное — «Отмечено. Это задание больше не появится.».
  - `Session.test.tsx`: «Ошибки ({N})» на карточке результата набора открывает под-экран; возврат — на ту же карточку; без ошибок кнопки нет.
  - `controller.test.ts`, `taskSet.test.ts`: `flagItem` дописывает `FlaggedItem` (с `at` и `appVersion`) в настройку `flaggedItems`, повтор не дублирует; отмеченная запись банка исключена из следующих наборов; ошибка в отмеченном задании не начинает цепочку повторения; история и рейтинги не переписываются.
  - `Settings.test.tsx`, `errorLog.test.ts`: в «Дополнительно» — «Отмеченные задания: {N}» и «Вернуть все» (очищает список); отчёт об ошибке содержит список отмеченных заданий.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui src/session`.
- [ ] **Step 3: Implement** — разбор — под-экран внутри `Session.tsx` (разрешённое изменение §1.3), а не шаг контроллера. Записи галереи: `mistakes`, `mistakes-flagged`.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки 1280 × 800: `mistakes`, `mistakes-flagged`, `mistakes-dark` — сверка с кадрами 5б и 15б; в 1280 × 720 страница прокручивается, а карточка результата со свёрнутым «Подробнее» помещается без прокрутки.
- [ ] **Step 5: Commit** — `feat(ui): the mistakes review with worked solutions and the "task has an error?" flag` (в конце сообщения — две строки из Global Constraints)

### Task I4b: уроки «Как решать» в потоке и страница урока

**Files:**
- Create: `src/ui/views/Lesson.tsx`, `Lesson.test.tsx`, `src/ui/screens/LessonPage.tsx`, `LessonPage.test.tsx`
- Modify: `src/session/steps.ts`, `src/session/controller.ts`, `src/ui/views/Prompts.tsx` (прежний `Lesson` удаляется), `src/ui/screens/Session.tsx`, `src/ui/App.tsx` (маршрут `lesson`), `src/ui/exercisesModel.ts`, `src/ui/screens/Exercises.tsx`, `src/ui/views/ResultCard.tsx`, `src/ui/styles/paper.css`, `src/testing/ScreenGallery.tsx`, `tests/e2e/flows.spec.ts`, `screens.spec.ts`
- Test: `src/session/controller.test.ts`, `src/ui/screens/{Session,Exercises}.test.tsx`, `src/ui/exercisesModel.test.ts`, `src/ui/App.test.tsx`

**Interfaces:**
- Consumes: `LESSONS` (L21); `buildSet().lessons` (I2a1); `CARD_LESSON`; настройка `lessonsSeen` (I1a); `Sheet`, `ColumnWork`.
- Produces: из §11.4 дословно — `LessonView`, шаг `{ kind: 'lesson'; view: LessonView }`; `Lesson({ view: LessonView; primaryLabel: string; onDone(): void })`; маршрут `{ screen: 'lesson'; lesson: LessonId }`; `ExercisesModel.lessons` — двенадцать уроков.

**Spec:** §4.8 (пункты «Когда показывается», «Отметка», «Где найти потом», про урок карточки 3×3), §8.5, §8.10 (ссылка «Как решать: 12 разборов» и список), §7.6 (строка «Как решать: {заголовок урока}»), §12.4 (уроки: не больше двух, отметка после «Понятно»), решение 42. **Макет:** кадр 10 (`lesson`): `.lesson`, `.lesson-lines`.

- [ ] **Step 1: Write the failing test**
  - `controller.test.ts`: перед набором показываются уроки из `buildSet().lessons` (не больше двух, в порядке появления видов), затем правило, затем набор; после `ackLesson` id урока дописан в `lessonsSeen` и больше не показывается; урок карточки 3×3 идёт тем же шагом (`id: 'memory_card'`, заголовок и строки `CARD_LESSON`, `short = null`) по прежнему правилу показа и в `lessonsSeen` не пишется.
  - `Lesson.test.tsx`: `data-screen="lesson"`; надстрочная «Как решать», заголовок, строки списком, «Пример» на листе в клетку (с записью в столбик, если она есть), «Коротко: {short}», главная «Понятно»; у урока без `short` и примера этих частей нет.
  - `LessonPage`, `Exercises`, `App`: «Как решать: 12 разборов» ведёт к списку из двенадцати заголовков; щелчок открывает страницу (`data-screen="lesson-page"`, кнопка «Назад», Esc — назад); строка «Как решать: {заголовок}» в «Подробнее» карточки результата открывает урок под-экраном с «Назад».
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session/controller.test.ts src/ui`.
- [ ] **Step 3: Implement** — один компонент `Lesson` служит потоку, уроку карточки 3×3 и странице урока; тексты уроков берутся из `LESSONS` без правок. Записи галереи: `lesson`, `lesson-column`.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки 1280 × 800: `lesson`, `lesson-column`, `lesson-page`; 1280 × 720: `lesson-720` — сверка с кадром 10.
- [ ] **Step 5: Commit** — `feat(lessons): "how to solve" lessons before the first set with a new kind of task, and a lesson page` (в конце сообщения — две строки из Global Constraints)

### Task I5a: «Как на тесте» в сессии — шаги, подсчёт, хранение, расписание

**Files:**
- Create: `src/session/mockResult.ts`, `mockResult.test.ts`, `src/session/wording/mock.ts`, `mock.test.ts`
- Modify: `src/session/steps.ts`, `src/session/controller.ts`, `src/engine/dayPlan.ts`, `src/session/wording/home.ts` (`doneLine` теста), `src/ui/screens/Session.tsx` (заглушка `StepPending` для двух шагов), `tests/sim/day-plan.sim.test.ts`
- Test: `src/session/controller.test.ts`, `src/engine/dayPlan.test.ts`, `src/session/wording/home.test.ts`

**Interfaces:**
- Consumes (L20): `buildMock(mockSeed, { lastShown, flagged, slots? })`, `mockSlotNumbers(scale)`, `mockLimitMs(scale)`, `MOCK_SLOTS`, `MockSlot`, `MockGroup`, `MOCK_GROUPS`, `MOCK_GOAL`, `mockLevel`, `mockLevelOf(score, total)`; `checkAnswer(…, 'mock')`, `showAnswer(spec, prompt)` (L1b); `reviewChains`, `ReviewInput` (L19a); `FlaggedItem` (L1a).
- Produces: из §11.4 дословно — `MockAnswer`, шаги `mock_block` и `mock_result`, `MockResultView`, `submitMock(answers, usedMs)`, `continueAfterMockResult()`; из §5.7 дословно — `MOCK_EVERY_DAYS = 7`, `MOCK_FIRST_AFTER_LOGIC_DAYS = 2`, `isMockDue(i)`; `planMock(startedMocks)`; `planDay` с режимом `mock` при `DayInput.mock !== null`; `mockResult(i: { items: readonly TaskItem[]; answers: readonly MockAnswer[]; usedMs: number; limitMs: number; previous: { score: number; at: string } | null; at: string }): MockResultModel` и `mockResultView(m): MockResultView`; ветка `mock` в `sessionRules`.

**Spec:** §5.2 (зерно, масштаб e2e), §5.3 (что считается ответом по истечении времени), §5.4, §5.5 целиком (таблицы строк и советов), §5.6, §5.7, §6.5 (строка «Как на тесте»), §7.9 (`doneLine` теста), §7.12 (правило 11), §11.4 (строка `mock` таблицы, поток `mock`), §12.4, решения 16–18, 43. Экранов нет (ветки в `Session.tsx` — заглушка до I5b; `homeModel` передаёт `mock: null`).

- [ ] **Step 1: Write the failing test**
  - `dayPlan.test.ts`: `isMockDue` — теста не было и дней с законченной карточкой 1 не меньше двух → назначен; с последнего сохранённого теста прошло 7 календарных дней → назначен; `daysToTest ≤ 1` → нет; отложен на сегодня → нет; тест из «Упражнений» сдвигает неделю; `planDay`: в назначенный день карточка 1 — режим `mock`, план `planMock`, 20 минут, наборов нет; отложенный — обычные наборы; `done` — сегодня закончена сессия `mock`; прерванный тест оставляет карточку `todo`.
  - `day-plan.sim.test.ts`: «Как на тесте» — на 3-й день и затем каждые 7 дней; в этот день наборов нет.
  - `controller.test.ts`: сессия `mock` — `mock_block` с заданиями `buildMock(hashString('mock:' + k), { lastShown, flagged, slots: mockSlotNumbers(scale) })`, k — число начатых сессий `mock` плюс 1; лимит — `mockLimitMs(scale)` (900 000 мс; под масштабом — 12 мест и `max(60 000, round(900 000·scale))`); `submitMock` пишет один блок (`module = 'mock'`, `lBefore = lAfter = 0`, `score = балл / всего`, флагов нет, `paramsJson` и `summaryJson` — §5.6) и по строке `logic_items` на задание (`time_limit_ms`, `d_eff`, `review_stage` — NULL); **больше ничего не пишется**: ни строки диагностики, ни `exercise_state`, ни рейтингов, ни `module_state` (репозиторий-шпион); рейтинги и состояния после теста те же; затем `mock_result` → `done` (`none`); неверные непустые ответы начинают цепочки повторения, пропуски — нет.
  - `mockResult.test.ts`, `mock.test.ts`: балл — число верных по `checkAnswer(…, 'mock')` (ответы, которые в тренировке дали бы подсказки `exact`, `round`, `thousands` и подсказки о виде записи, засчитаны); уровень — `mockLevelOf(score, total)` (под масштабом — от `round(score·50/total)`), цель — `MOCK_GOAL`; группы и их порядок — `MOCK_GROUPS`, русские названия групп — в `wording/mock.ts`; строка числа «27 из 50 · в прошлый раз 24», на первом тесте — «27 из 50»; «До цели не хватает {k}.»; строки по видам — таблица §5.5 (доля ≥ 0,7; доля ≤ 0,4 при отвеченной половине; три и больше пропусков в группе; ровный результат; порядок при равенстве — «Итого» §5.1; группа не попадает в обе строки); советы — правила 1–6 и два запасных, всегда два или три; строка у кнопки — четыре варианта; строка про фигуры — дословно; «Подробнее» — четыре вида строк; разбор — сначала неверные по номерам, затем без ответа; доступное имя шкалы. Свойство (Review Focus 2): уровень — функция балла, а балл, строки и советы посчитаны из одного списка заданий. Линт: `findForbidden(text, { mock: true })` пуст.
  - `home.test.ts`: «Сделано · {балл} из 50 · уровень {слово}».
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/session src/engine/dayPlan.test.ts tests/sim/day-plan.sim.test.ts`.
- [ ] **Step 3: Implement** — числа — `mockResult.ts`, строки — `wording/mock.ts`; `tips` в `summaryJson` — номера правил. Контроллер для теста читает `listLogicItems()` (давность записей банков).
- [ ] **Step 4: Run tests / gate** — гейт и симуляции; покрытие `dayPlan.ts` 100 %.
- [ ] **Step 5: Commit** — `feat(mock): the 50-task test in a session — one block, a score and a level, nothing else is written; scheduled once a week` (в конце сообщения — две строки из Global Constraints)

### Task I5b: «Как на тесте» на экране — начало, лента, результат со шкалой, раздел 1 «Результатов»

**Files:**
- Create: `src/ui/views/MockView.tsx`, `MockStrip.tsx`, `MockResult.tsx`, `LevelScale.tsx` (с тестами)
- Modify: `src/ui/screens/Session.tsx`, `src/ui/homeModel.ts`, `src/ui/screens/Home.tsx`, `src/ui/exercisesModel.ts`, `src/ui/screens/Exercises.tsx`, `src/ui/resultsModel.ts`, `src/ui/screens/Results.tsx`, `src/session/wording/mock.ts`, `src/ui/styles/paper.css`, `src/testing/ScreenGallery.tsx`, `tests/e2e/bot.ts`, `tests/e2e/flows.spec.ts`, `screens.spec.ts`
- Delete: `src/ui/views/StepPending.tsx`
- Test: `src/ui/screens/{Session,Home,Exercises,Results}.test.tsx`, `src/ui/homeModel.test.ts`, `src/ui/exercisesModel.test.ts`, `src/ui/resultsModel.test.ts`

**Interfaces:**
- Consumes: шаги и модели I5a; `Intro` (U7); `Mistakes` (I4a); `TaskPrompt`, `AnswerField`, `OptionList` (I2b1); настройка `mockPostponedOn` (I1a).
- Produces: `MockView`, `MockResult`, `LevelScale` со свойствами §11.5 дословно; `MockStrip({ cells: ReadonlyArray<'blank' | 'skipped' | 'answered'>; current: number; onGo(i: number): void })`; в `bot.ts` — `playMock(page, o?: { skipFirst?: number; leaveBlank?: number[]; wrongAt?: number[] })` (§11.6); `ResultsModel.mock`; карточка «Как на тесте» на главной и в «Упражнениях».

**Spec:** §5.3 целиком (таблица клавиш), §5.5 (компоновка, шкала), §8.2 (строка «Как на тесте»), §8.8 (после теста), §8.9 (столбец «Как на тесте»), §8.10 (карточка «Как на тесте»), §7.11 (раздел 1), §8.13, §9.5 (`LevelScale`, `MockStrip`), §9.7 (п. 7, 8). **Макет:** кадры 1в (`today-mock-day`), 6 (`result-mock`: `.levels`, `.goal`, `.lvl`, `.pair`, `.dash`), раздел «Как на тесте» кадра 8 (`.mock`, `.mock-score`, `.chart`).

- [ ] **Step 1: Write the failing test**
  - `MockView` (поддельные часы): `data-screen="mock"`, `data-item`, `data-left-ms`; лента — два ряда по 25 клеток (12 под масштабом), «Осталось {мм:сс}»; каждая строка таблицы клавиш §5.3: Enter записывает и ведёт к следующему по номеру заданию без ответа (по кругу), при пустом ответе — «Введи ответ или нажми Пробел, чтобы пропустить.»; Пробел — пропуск с пометкой «вернуться»; ↑ / ↓ и PageUp / PageDown — без записи; 1…5 выбирают и снимают, в «выбери две» — ровно два; щелчок по клетке; ответ можно изменить и стереть; клетка — пустая, с точкой, заполненная, обведённая (различие не цветом); Esc — «Прервать? Результат не сохранится. Время идёт.» с «Продолжить» (главная) и «Прервать» → `onAbort`; «Закончить» — «Закончить? Без ответа осталось {N} {заданий}.» с «Вернуться» (главная) и «Закончить»; при всех ответах — «На все задания есть ответ. Осталось {мм:сс}.» с «Вернуться к ответам» и «Закончить» (главная); «Осталась минута» — один раз; по истечении времени ввод закрыт, набранный и не записанный ответ отдан как данный; часы идут по настенному времени и не останавливаются ни подтверждениями, ни потерей фокуса; обратной связи нет; `onSubmit(answers, usedMs)` несёт `visits`.
  - `LevelScale`: пять делений с подписями «низкий · до 13», «ниже среднего · 14–18», «средний · 19–24», «выше среднего · 25–29», «высокий · 30 и больше»; балл стоит в своём делении; скобка «цель — 25 и больше» над двумя правыми; доступное имя — `label`.
  - `MockResult`: `data-screen="mock-result"`; главная кнопка «Разобрать ошибки», без ошибок — «На главную»; строка у кнопки; строка про фигуры; «Подробнее».
  - `Session.test.tsx`: перед тестом — экран `intro` с четырьмя строками §8.9, проверки компьютера нет; «Прервать» выходит без записи результата; разбор ошибок после теста — главная кнопка «На главную».
  - `homeModel`, `Home`: в назначенный день карточка 1 — «Как на тесте», «около 20 минут», строки «50 заданий за 15 минут, как на настоящем тесте.» и «Потом — разбор ошибок.», ссылка «Не сегодня — обычная тренировка» пишет `mockPostponedOn` и возвращает наборы; сделанная — `doneLine` теста.
  - `Exercises`, `Results`: карточка «Как на тесте» («50 разных заданий за 15 минут.», «Пройти сейчас»); раздел 1 — «Последний раз: {балл} из 50 — уровень {слово} ({дата})», «Цель — 25 и больше», график баллов (ось 0–50, линия цели 25); тестов нет — «Первый тест — на третий день тренировок.».
  - `rg StepPending src` ничего не находит.
- [ ] **Step 2: Run it to see it fail** — `npx vitest run src/ui`.
- [ ] **Step 3: Implement** — `MockView` проверяет запись тем же `checkAnswer`, оценка контроллера окончательная. `playMock`: проходит задания по Enter, пропускает указанные Пробелом, возвращается к ним, заканчивает кнопкой «Закончить». Записи галереи: `mock-result`, `mock-result-first`, `mock-result-details`, `mock-finish-confirm`, `home-mock-day`.
- [ ] **Step 4: Run tests / gate** — гейт. Снимки 1280 × 800: `home-mock-day`, `mock-intro`, `mock-item-number`, `mock-item-choice`, `mock-strip-skipped`, `mock-finish-confirm`, `mock-result`, `mock-result-first`, `mock-result-details`; 1280 × 720: `mock-intro-720`, `mock-item-number-720`, `mock-item-choice-720` — сверка с кадрами 1в, 6, 8; весь тест проходится без мыши.
- [ ] **Step 5: Commit** — `feat(mock): the test screen with a 50-cell strip, a result with a level scale, the weekly card on Home` (в конце сообщения — две строки из Global Constraints)

---

## Волна 4 — сквозные проверки и выпуск

### Task I6a1: сценарии e2e E1–E6

**Files:**
- Create: `tests/e2e/day.spec.ts` (E1, E2), `tests/e2e/sets.spec.ts` (E3), `tests/e2e/mock.spec.ts` (E4, E5), `tests/e2e/upgrade.spec.ts` (E6)
- Modify: `tests/e2e/bot.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/flows.spec.ts` (сценарии, которые теперь повторяют E1–E6, удаляются — список в отчёте)
- Test: названные спеки

**Interfaces:**
- Consumes: метки §8.14; `playSession`, `playTaskSet`, `playMock`; `tests/fixtures/export-0.3.0.json`; `restoreBundle`, `historyBundle`.
- Produces: помощник `expectWorld(page, 'paper' | 'device')` в `fixtures.ts`; `playSession` возвращает пройденные экраны вместе с их `data-exercise` (нужно для подсчёта частей).

**Spec:** §12.5 (строки E1–E6 таблицы и абзац «Сохраняются… Добавляются…»), §11.6.

- [ ] **Step 1: Write the failing test** — по тесту на строку таблицы §12.5, проверки — из её правого столбца:
  - **E1** (масштаб 0,02): карточка «Счёт и логика» — урок → правило → набор → карточка результата по каждому из четырёх упражнений; на каждом экране `data-world="paper"`; конец карточки «Готово · …»; главная показывает карточку сделанной; Enter запускает вторую.
  - **E2** (масштаб 0,3): у разминки карточки результата нет; экран отдыха «Часть 2 из {n}», где n равно `data-parts` и числу из строки частей на экране правила; сыграно ровно n частей; одна карточка результата на упражнение; в конце карточки — строка «Разминка»; на главной «На сегодня всё. До завтра.»; на каждом экране сессии `data-world="device"`.
  - **E3**: бот ошибается в задании 2 «Счёта на бумаге» — обратная связь с верным ответом, разбором и записью в столбик; на карточке «Верно {n − 1} из {n}»; «Ошибки (1)» открывает разбор; «Задание с ошибкой?» сменяется на «Отмечено…»; в настройках «Отмеченные задания: 1».
  - **E4**: экран начала; 12 заданий; Пробел пропускает, задание возвращается; «Закончить»; балл без прошлого («{x} из 12»), при втором прохождении — «· в прошлый раз {y}»; уровень, шкала, строка про фигуры, 2–3 совета; разбор ошибок; строки «Счёт и логика» в «Результатах» не изменились; карточка дня сделана.
  - **E5**: `page.clock` переводится за лимит — ввод закрыт, результат показан, набранный в поле ответ засчитан.
  - **E6**: на чистой странице восстановлен `export-0.3.0.json` — главная с двумя карточками; в «Результатах» строки прежних упражнений с числами и «Проверки»; карточка 2 проходится, на карточке результата есть «обычно» (Review Focus 1).
- [ ] **Step 2: Run it to see it fail** — `npx playwright test day sets mock upgrade`.
- [ ] **Step 3: Implement** — сценарии управляют только по меткам; ожидания времени — через события приложения и `page.clock`, без `waitForTimeout`. Если сценарий обнаружил дефект приложения, он чинится в этой же задаче с модульным тестом в файле виновного кода; в отчёте — что нашлось.
- [ ] **Step 4: Run tests / gate** — гейт; `npm run e2e` три раза подряд без единого падения (вывод — в отчёт).
- [ ] **Step 5: Commit** — `test(e2e): scenarios E1–E6 — both day cards, a set with a mistake, the mock test, an upgrade from a 0.3.0 file` (в конце сообщения — две строки из Global Constraints)

### Task I6a2: сценарии e2e E7–E12 и день без мыши (E13)

**Files:**
- Create: `tests/e2e/check.spec.ts` (E7), `tests/e2e/pause.spec.ts` (E8), `tests/e2e/special-days.spec.ts` (E9), `tests/e2e/sections.spec.ts` (E10, E11), `tests/e2e/keyboard.spec.ts` (E13)
- Modify: `tests/e2e/bot.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/flows.spec.ts` (остаток: либо перенесён, либо удалён; файл удаляется, если опустел)
- Test: названные спеки; `tests/e2e/timing.spec.ts` не меняется

**Interfaces:**
- Consumes: всё из I6a1; `historyBundle` (история для особых дней).
- Produces: `keyboardOnly(page)` в `fixtures.ts` — запрещает события мыши в сценарии (любой щелчок — ошибка теста).

**Spec:** §12.5 (строки E7–E12), §8.13, §9.7 (п. 1, 2, 5).

- [ ] **Step 1: Write the failing test**
  - **E7** «Проверка»: экран начала; прохождение; результат открыт с начала страницы (прокрутка 0), пять строк, «Подробнее» свёрнуто; второй Esc в части не действует, подсказка показана; `data-world="device"`.
  - **E8** пауза: Esc в начале части, после трети части и в наборе — тексты §8.7; «Закончить на сегодня» возвращает на главную с карточкой «Продолжить» (Review Focus 4).
  - **E9** особые дни: при назначенном «Как на тесте» карточка 1 — «Как на тесте»; ссылка «Не сегодня — обычная тренировка» возвращает обычные наборы.
  - **E10** настройки: «Тёмное» ставит `data-theme="dark"`; «Дополнительно» свёрнуто; восстановление из копии с предпросмотром; «Стрелки и цифры» меняют клавиши на экране правила.
  - **E11** «Упражнения» и «Результаты»: отдельный набор и отдельное упражнение реакции; страница упражнения с графиком после двух тренировок; страница урока.
  - **E12** замер времени: `timing.spec.ts` проходит без изменений (`git diff 5483880 -- tests/e2e/timing.spec.ts` пуст).
  - **E13** день без мыши, окно 1280 × 720 (Review Focus 5): под `keyboardOnly` — Tab и Enter по панели; Enter на главной запускает карточку 1; набор решается клавишами; Tab и Enter открывают «Ошибки», Esc возвращает; отдельная «Простая реакция» из «Упражнений»; переключение оформления в настройках; на каждом шаге есть элемент с видимой рамкой фокуса; Enter на ссылке не запускает главную кнопку. Экраны сигналов таблиц и клеток памяти остаются на мыши, как в 0.3.0 (они не меняются, §1.3), и в E13 не входят.
- [ ] **Step 2: Run it to see it fail** — `npx playwright test check pause special-days sections keyboard`.
- [ ] **Step 3: Implement** — как в I6a1; дефекты приложения чинятся с модульным тестом.
- [ ] **Step 4: Run tests / gate** — гейт; `npm run e2e` три раза подряд без падений.
- [ ] **Step 5: Commit** — `test(e2e): scenarios E7–E12 and a keyboard-only day in a 1280×720 window` (в конце сообщения — две строки из Global Constraints)

### Task I6b: снимки экранов, окно 1280 × 720, словарный линт по тексту экранов

**Files:**
- Modify: `tests/e2e/screens.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/bot.ts`, компоненты, где текст правила модуля и строка узнавания получают `data-lint="off"` (`src/ui/views/Instruction.tsx`, `src/ui/screens/ResultsExercise.tsx`), `src/main.tsx` (импорт стилей)
- Delete: `src/ui/styles/legacy.css`
- Test: `tests/e2e/screens.spec.ts`

**Interfaces:**
- Consumes: `findForbidden` (U3b); галерея и проба `task:`; `expectFitsViewport`; `ALL_PATTERN_IDS` (L1a).
- Produces: `lintScreen(page)` в `fixtures.ts` — `findForbidden` по тексту корня `[data-screen]` без элементов `[data-lint="off"]` (в «Подробнее» — с `details`, на экранах теста — с `mock`); вызывается из `shot()` и из `playSession` на каждом экране.

**Spec:** §12.5 (абзацы «Сохраняются… Добавляются…» и «Снимки для визуальной проверки» — полный список имён), §9.7 (п. 5), §9.6 (последние три пункта), §12.4 (последняя фраза пункта «Словарный линт»), §13.3 (п. 2).

- [ ] **Step 1: Write the failing test**
  - `the screenshot list is complete`: множество имён сделанных снимков равно списку §12.5 (список выписан в спеке теста); каждый файл больше 1000 байт; имена прежних снимков экранов сигналов не изменились.
  - `session screens fit 1280×720`: правило, отдых, карточка результата со свёрнутым «Подробнее», «Как на тесте», пауза, экраны начала — без прокрутки; набор — для каждого вида из `PATTERN_IDS` самое длинное задание из 40 зёрен на наибольшей сложности вида (проба `task:`).
  - `no screen uses a retired word`: `lintScreen` пуст на каждом экране всех сценариев E1–E13 и на каждом снимке.
  - Сохраняются проверки U2a: вычисленные стили экранов сигналов, пиксели холста (оттенок мерцания #3a3a3a, отметка #bdbdbd на 5/6 высоты, положение слова правила, стимул в центре), клетки ответа памяти не меньше 48 px, отсутствие ошибок в консоли.
  - `legacy.css` удалён: правила, которые ещё использует «Подробнее» «Результатов», перенесены в `paper.css`; `rg legacy src` пуст.
- [ ] **Step 2: Run it to see it fail** — `npx playwright test screens`.
- [ ] **Step 3: Implement** — снимок берётся из настоящего сценария, когда тот детерминирован, иначе — из галереи. Найденное линтом слово исправляется в `wording` (с модульным тестом), а не заносится в исключения. Если контролёр решит урезать список снимков (§13.3, п. 2), остаются 25, которые смотрит человек, — решение записывается в отчёте.
- [ ] **Step 4: Run tests / gate** — гейт; исполнитель просматривает все снимки 1280 × 800 и отмеченные 1280 × 720 рядом с кадрами макета 1а–15б и прикладывает к отчёту таблицу «снимок → кадр → замечания».
- [ ] **Step 5: Commit** — `test(e2e): the screenshot suite, 1280×720 fit checks and the glossary lint over every rendered screen` (в конце сообщения — две строки из Global Constraints)

### Task I7: выпуск 0.4.0 — руководство, CHANGELOG, пометки в прежних спеках, лицензии, версия

**Files:**
- Modify: `docs/USER_GUIDE.md` (заново), `docs/CHANGELOG.md`, `docs/THIRD_PARTY.md`, `docs/superpowers/specs/2026-10-14-trainer-design.md`, `2026-10-15-assessment-design.md`, `2026-10-15-training-fixes-design.md`, `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`
- Test: существующие (версия читается в `vitest.config.ts`; `fonts.test.ts`; `smoke.spec.ts` — лицензии в сборке)

**Interfaces:** — (документы и номера версий).

**Spec:** §13.4 (таблица пометок — восемь строк для основной спеки, по одной для двух других), §10.5 (пункт «Вперёд»), §7.13 (словарь действует и для руководства; этапы «знакомство», «рост», «интенсив», «перед тестом»; прежние названия методик — только для узнавания), §11.3 (последние строки), §9.4 (лицензии).

- [ ] **Step 1: Write the failing test** — проверки-команды (вывод — в отчёт): `wc -l docs/USER_GUIDE.md` — не больше 150; `rg '"version": "0.4.0"' package.json src-tauri/tauri.conf.json` и `rg '^version = "0.4.0"' src-tauri/Cargo.toml` находят по строке; `rg -c 'Отклонение 2026-11-27' docs/superpowers/specs/2026-10-14-trainer-design.md` — 8; в двух других спеках — по одной пометке на названный в §13.4 раздел; в CHANGELOG есть раздел 0.4.0 со строкой о том, что файл копии 0.4.0 не открывается в 0.3.0.
- [ ] **Step 2: Run it to see it fail** — команды выше на нынешнем дереве.
- [ ] **Step 3: Implement**
  - Руководство пишется заново простым языком по словарю §7.13: что на главной, две карточки, «Как на тесте», «Проверка», как читать карточку результата, «Результаты», «Упражнения», настройки, копия данных, обновление с 0.3.0 (§10.8 — что происходит с историей), откуда числа «Для сравнения» (источник норм — здесь, а не на экранах). Названий организаций, стран и имён людей нет.
  - CHANGELOG 0.4.0: содержание, день, результаты, интерфейс, данные (миграция 0003, совместимость файлов 0.2.x и 0.3.0, несовместимость назад), что убрано (опросник самочувствия, итог после каждого блока).
  - Пометки «Отклонение 2026-11-27 (0.4.0, `2026-11-27-logic-and-simple-ui-design.md` §N)» — по таблице §13.4, в названных разделах, без правки прежнего текста.
  - Лицензии: `docs/THIRD_PARTY.md` сверяется с установленными версиями трёх пакетов; после `npm run build` в `dist/licenses/` лежат три файла; руководство называет, где их открыть («Настройки → Дополнительно → Лицензии шрифтов»). Файл лицензии самого проекта не добавляется: это решение владельца репозитория, в отчёте — строка-напоминание.
  - Версия 0.4.0 в пяти файлах; `Cargo.lock` обновляется командой `cargo update -p <имя крейта приложения> --precise 0.4.0` либо сборкой.
- [ ] **Step 4: Run tests / gate** — гейт и три команды `cargo`; `npm run test:sim`; проверка неприкосновенных файлов и обоих снимков «Проверки» — последний раз для всей ветки.
- [ ] **Step 5: Commit** — `chore: version 0.4.0 — user guide, changelog, deviation notes in the earlier specs` (в конце сообщения — две строки из Global Constraints)

После I7 итоговое ревью всей ветки (`git diff 5483880..HEAD`) делает контролёр: Review Focus 1–5, неприкосновенные файлы, словарь, публичность репозитория.

---

## Самопроверка плана

1. **Покрытие спеки (разделы потоков U и I по таблице «Кто отвечает» §13.2).**
   - §3.9 → I4a. §4.5, §8.6 → I2b1. §4.7 → I2a2. §4.8 (показ) → I4b. §5.3, §5.5 → I5a (подсчёт и строки), I5b (экраны). §5.6, §5.7 → I5a.
   - §6.1, §6.6 → U6b (карточка 1 — I3). §6.2 → I3. §6.3 → U6a. §6.4 → U4a2. §6.5 → U6b («Проверка»), I5a и I5b («Как на тесте»). §6.7 → U6a (`planner`), I3 и I5a (`day-plan`).
   - §7.1–§7.7 → U3a (числа), U3b (строки), U5a (экран), I2a1 (наборы). §7.8 → U3a и U3b (строка), U4a2 (шаг), U5a (экран). §7.9 → U4b1 (модель), U5a (экран), U6b, U7, I5a (`doneLine`). §7.10 → U7. §7.11 → U8a (разделы 3–5, страницы), U8b (раздел 6), I3 (раздел 2), I5b (раздел 1). §7.12, §7.13 → U3b (согласованность, словарь, линт), U4b2 (названия), U8b («Подробнее»), U9 (настройки), U5b (состояния и сообщения).
   - §8.1 → U2b. §8.2 → U6b, I3, I5b. §8.3 → U4a1 (каталог), U4b2 (названия). §8.4 → U4a1 (модель), U4a2 (когда показывается), U5a (экран), I2a1 (наборы). §8.5 → I4b. §8.7 → U5b, I2a2. §8.8 → I4a. §8.9 → U7, I5b, U5b (тексты проверки компьютера). §8.10 → U9, I2b2, I4b, I5b. §8.11 → U9, I4a. §8.12 → U5b. §8.13 → U2b, U5a, I2b1, I5b, I6a2 (E13). §8.14 → U1.
   - §9.1–§9.4, §9.6, §9.7 (п. 1–4, 6–8) → U2a (панель — U2b). §9.5 → U2a, U2b, затем задача каждого экрана. §9.7, п. 5 → I6b. §9.8 → в «Spec» задач экранов.
   - §10.1–§10.3, §10.6 → I1a. §10.4, §10.5, §10.7, §10.8 → I1b (сценарий E6 — I6a1). Удаление опросника → U4b2.
   - §11.3: `phases.ts` → U6a; `derive.ts` → I1a и I1b (в §13.2 у этих двух файлов нет задачи). §11.4 → U4a2, U4b1, U4b2, I2a2, I4b, I5a. §11.5 → задачи экранов. §11.6 → U1, I2b2, I5b, I6a1.
   - §12.1 → L1a потока L (пороги покрытия и проект `sim`); U1 только проверяет, что они стоят. §12.4 → U3a, U3b, U4a2, U4b1, U4b2, I2a1, I2a2, I1a, I1b. §12.5 → U1, I6a1, I6a2, I6b. §12.6 → U6a, U4a2, I3. §13.3 → отмечено в U8b, I3, I6b. §13.4 → I7.
   - Пробелов не найдено.
2. **Согласованность типов.** `ExerciseOutcome`, `TipRef`, `ResultFlag`, `DetailRef`, `WarmupToday` (U3a) → U3b, U4b1, I2a1; `exerciseOutcome` получает `items` в I2a1, а `planned`, `warmup` и `history | null` — с U3a. `InstructionView` (U4a1) → U4a2, U5a, I2a1. Шаги: `instruction`, `rest` — U4a2; `result`, `done` — U4b1 (окончательный `DoneView` — U7); `task_set` — I2a2; `lesson` — I4b; `mock_block`, `mock_result` — I5a; итог равен объединению §11.4. `DiscardOutcome` расширен в I2a2 и читается `pauseView` (U5b принимает прежние три вида, I2a2 добавляет два). `DayInput.logic` заполняет I3, `DayInput.mock` — I5b; `HomeModel.cards.logic` теряет `null` в I3. `SessionKind` из пяти значений — I1a; ветки `logic` и `mock` в `sessionRules` — I2a2 и I5a. Имена и сигнатуры потока L взяты из его плана (раздел «Новые интерфейсы» и решения Р1–Р25) и перечислены в таблице «Швы с потоком L»: `showAnswer(spec, prompt?)`, `ReviewInput` с полем `bank`, `patternNames`, `assembleSet`, `applySet`, `mockSlotNumbers`, `mockLimitMs`, `mockLevelOf`, `buildMock(…, { slots? })`, `HINT_TEXT`, `setActiveBanks`, `LESSONS`, `ColumnWork` из L4a. `SessionKind` и `BLOCK_MODULE_IDS` расширяет только I1a; `vitest.config.ts`, скрипты `package.json` и `ci.yml` меняет только L1a.
3. **Review Focus → тесты.** (1) I1a, I1b, U3a, U6b, I6a1 (E6). (2) U3b, I2a1, U4b1, U6b, U7, U8a, I5a. (3) U1 (снимок прогона), снимок блоков, U2a, I6a2 (E7, E12), проверка неприкосновенных файлов в каждой задаче. (4) U6b, U4b1, I3, I6a2 (E8). (5) модульные тесты Enter в задачах экранов, U2b, I6a2 (E13), I6b.
4. **Шаги.** В тестовых шагах — имена тестов и проверки со значениями спеки (таблицы спеки названы, а не переписаны); в шагах реализации — сигнатуры и решения там, где был выбор; тел функций нет. У каждой задачи с экраном названы кадры макета и снимки 1280 × 800 и 1280 × 720. У каждой задачи, меняющей строки или поток, назван список тестов и правило их переделки.
5. **Соразмерность.** 32 задачи вместо 21: разделены контроллер (U4 → четыре, I2a → две), стили и навигация, служебные экраны, данные, экран набора, e2e. Значения и тексты остаются в спеке; план хранит порядок, швы, решения и проверки.
6. **Замечания к спеке, найденные при планировании** (решения записаны в задачах):
   - §6.4: в `NOMINAL_PART_MS` нет «Красно-чёрной таблицы» и рядов, а §8.10 запускает любое упражнение на 5 минут — отдельная «Красно-чёрная таблица» играет три части (`runs`), ряды — набор; там же `blockSize` 15 приписан «Реакции с выбором» (в коде 15 у «Простой реакции»), и пример «5 минут „Простой реакции“… 45 000 = 7 частей» сходится только для упражнения с 45 000 и блоком 20 — тесты считают по формуле.
   - §13.2: U6 отвечает за ссылку «Не сегодня» «Проверки» (`checkPostponedOn`), но не зависит от I1, где появляются ключи настроек; сессионные задачи вводят шаги раньше задач экранов, хотя каждая задача должна оставлять e2e зелёным; у I2a нет зависимостей от L9 и L12, у I3 — от генераторов.
   - §7.3: `exerciseOutcome` не получает числа обещанных частей и данных разминки, нужных §7.6 и §7.7; типы `TipId`, `ResultFlag`, `DetailRef` не определены; файл `instructionView.ts` назван «без строк», а §8.4 кладёт в него `LOGIC_RULES`.
   - §8.4: значение клавиши берётся из `plan.legend`, которого у `BlockPlan` нет (заменено решением контролёра); замена при показе названа одна, а «Реакция при помехах» пишет другую фразу со словом «блок»; правило «один раз на упражнение» оставило бы разминку и «Простую реакцию» без экрана между ними.
   - §8.14: нет меток для двух экранов ошибок §8.12 и признака причины у уведомления; §8.7 и §11.4: у Esc в наборе нет метода и исхода; §7.9: контроллеру неоткуда знать состояние второй карточки; §6.6: не сказано, к какому дню относится сессия через полночь, и что значит «начата» для «Проверки» и «Как на тесте».
   - §12.5 и §13.2: способ подстановки малых банков в e2e не определён (решено: `setActiveBanks(FIXTURE_BANKS)` при `?e2e=1`); проект `sim` спека отдаёт L18, а нужен он с первой задачи (его ставит L1a); §0.2 запрещает чужие названия, а тексты лицензий шрифтов (§9.4) обязаны содержать строки об авторских правах.
   - Приняты поправки плана потока L: допуск подсказки `round` (Р25), `unitLabel` только как несклоняемое сокращение (Р5), `buildMock` со списком мест `slots` для масштаба e2e (Р16), второй аргумент `showAnswer` (Р6), строки `context` уже с номерами (Р8).
7. **Что исправлено по итогам самопроверки и сверки с планом потока L.** I2b разделена на I2b1 и I2b2; зависимости U9 (от U6b) и I5a, I5b приведены к коду; U5b проверяет четыре строки паузы, две строки набора — I2a2; SQL миграции выписан в I1a; пороги покрытия и проект `sim` убраны из U1 (их ставит L1a, U1 ждёт её слияния); `buildSet` собирает задания через `assembleSet`, состояние после набора считает `applySet`; названия видов для совета — из `patternNames`; малые банки в e2e подключаются `setActiveBanks`, а не псевдонимом сборки.
