import type { SaveErrorWhat } from '../../session/steps';
import { noBreakUnits } from '../format';
import { PAUSE_LABELS } from '../../session/wording/phone';
import { fromControl, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { dataAction, dataScreen, type NoticeReason } from '../screenIds';

/** Small session screens: fatigue question, save error, interruption notice, lesson, pause menu. */

export function FatiguePrompt({ busy, onAnswer }: { busy: boolean; onAnswer: (stop: boolean) => void }) {
  return (
    <div className="screen-center" {...dataScreen('fatigue')}>
      <h2 tabIndex={-1}>Усталость</h2>
      <p>Похоже на усталость: реакция замедлилась, ошибок больше. Закончить этот модуль?</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} autoFocus disabled={busy} onClick={() => { onAnswer(true); }}>
          Закончить модуль
        </button>
        <button type="button" {...dataAction('secondary')} disabled={busy} onClick={() => { onAnswer(false); }}>
          Продолжить
        </button>
      </div>
    </div>
  );
}

export interface SaveErrorProps {
  message: string;
  canAbandon: boolean;
  what: SaveErrorWhat;
  busy: boolean;
  onRetry: () => void;
  onAbandon: () => void;
  /** Leaves the session (offered when the writes cannot be skipped: nothing else is held in memory then). */
  onExit: () => void;
}

/** What giving up on the failed writes means, by what is pending (Ruling R32). */
const ABANDON: Record<SaveErrorWhat, { label: string; note: string | null }> = {
  block: { label: 'Пропустить этот блок', note: null },
  block_cache: {
    label: 'Продолжить без обновления уровня',
    note: 'Блок сохранён. Не записался только уровень: он пересчитается при следующем запуске программы.',
  },
  session_start: { label: 'Пропустить', note: null },
  session_end: { label: 'Завершить без сохранения итога', note: null },
};

/** The writes failed three times; the data is still in memory. */
export function SaveError({ message, canAbandon, what, busy, onRetry, onAbandon, onExit }: SaveErrorProps) {
  const abandon = ABANDON[what];
  return (
    <div className="screen-center" {...dataScreen('save-error')}>
      <h2 tabIndex={-1}>Ошибка сохранения</h2>
      <p role="alert" className="warning">
        {message}
      </p>
      {canAbandon && abandon.note !== null && <p className="muted">{abandon.note}</p>}
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} autoFocus disabled={busy} onClick={onRetry}>
          Повторить
        </button>
        {canAbandon ? (
          <button type="button" {...dataAction('secondary')} disabled={busy} onClick={onAbandon}>
            {abandon.label}
          </button>
        ) : (
          <button type="button" {...dataAction('exit')} disabled={busy} onClick={onExit}>
            Завершить сессию
          </button>
        )}
      </div>
      {busy && <p className="muted">Сохраняю…</p>}
    </div>
  );
}

/**
 * A training or free session could read neither its block history nor its level rows (T-R78): it has not started and
 * nothing is stored; «Повторить» reads again.
 */
export function HistoryError({ busy, onRetry, onExit }: { busy: boolean; onRetry: () => void; onExit: () => void }) {
  return (
    <div className="screen-center" {...dataScreen('history-error')}>
      <h2 tabIndex={-1}>Ошибка чтения</h2>
      <p role="alert" className="warning">
        Не удалось прочитать историю тренировок. Данные не изменены.
      </p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} autoFocus disabled={busy} onClick={onRetry}>
          Повторить
        </button>
        <button type="button" {...dataAction('exit')} disabled={busy} onClick={onExit}>
          На главную
        </button>
      </div>
    </div>
  );
}

export interface NoticeProps {
  /** Heading; default «Блок прерван». */
  title?: string;
  text: string;
  /** Why the block starts again (`data-reason`, spec §8.14). */
  reason: NoticeReason;
  onContinue: () => void;
  /** Offered after repeated failures: leave the session instead of trying again. */
  onExit?: (() => void) | undefined;
}

/** Why the block was thrown away; Enter goes on to a fresh block. */
export function Notice({ title = 'Блок прерван', text, reason, onContinue, onExit }: NoticeProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onContinue();
  });
  return (
    <div className="screen-center" {...dataScreen('notice')} data-reason={reason}>
      <h2 tabIndex={-1}>{title}</h2>
      <p className="notice">{text}</p>
      <p className="hint">Нажми Enter, чтобы продолжить. Esc — пауза.</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} onClick={onContinue}>
          Дальше (Enter)
        </button>
        {onExit !== undefined && (
          <button type="button" {...dataAction('exit')} onClick={onExit}>
            Завершить сессию
          </button>
        )}
      </div>
    </div>
  );
}

export interface LessonProps {
  /** The lesson's lines: the first is its heading, the rest its points (F13: CARD_LESSON). */
  lines: readonly string[];
  onContinue: () => void;
}

/** A one-time lesson before a new kind of block (F13: the strategy before the first 3×3 card); Enter goes on. */
export function Lesson({ lines, onContinue }: LessonProps) {
  useKeyDown((e) => {
    if (!isEnter(e) || fromControl(e)) return;
    e.preventDefault();
    onContinue();
  });
  const [title = '', ...points] = lines;
  return (
    <div className="screen-center lesson" {...dataScreen('lesson')}>
      <h2 tabIndex={-1}>{title}</h2>
      <ul className="lesson-points">
        {points.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="hint">Нажми Enter, чтобы продолжить. Esc — пауза.</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} onClick={onContinue}>
          Понятно (Enter)
        </button>
      </div>
    </div>
  );
}

export interface PauseMenuProps {
  /** What Escape did to the block on screen (discardText, F11); '' when the pause stopped no block. */
  text: string;
  /** The block starts again (a free restart): «Продолжить блок заново»; otherwise «Продолжить». */
  restartBlock: boolean;
  onResume: () => void;
  onExit: () => void;
}

/**
 * Escape does nothing here: going on takes Enter on the focused button or a click. On the phone (phone spec §4.10;
 * mockup a-pause) the buttons stand at the bottom, «Продолжить» over «Закончить на сегодня».
 */
export function PauseMenu({ text, restartBlock, onResume, onExit }: PauseMenuProps) {
  const phone = useProfile() === 'mobile';
  return (
    <div className={phone ? 'screen-center is-phone' : 'screen-center'} {...dataScreen('pause')}>
      <h2 tabIndex={-1}>{phone ? PAUSE_LABELS.title : 'Пауза'}</h2>
      {text !== '' && <p>{noBreakUnits(text)}</p>}
      <p>Сохранённые результаты не пропадут.</p>
      <div className="actions">
        <button type="button" className="primary" {...dataAction('primary')} autoFocus onClick={onResume}>
          {restartBlock ? 'Продолжить блок заново' : phone ? PAUSE_LABELS.resume : 'Продолжить'}
        </button>
        <button type="button" {...dataAction('exit')} onClick={onExit}>
          {phone ? PAUSE_LABELS.exit : 'Завершить сессию'}
        </button>
      </div>
    </div>
  );
}
