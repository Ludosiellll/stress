import { useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { parseExportBundle, type ExportBundle } from '../../data/bundleSchema';
import { previewImport, reasonText, type ImportPreview, type ImportReport } from '../../data/importBundle';
import { RESTORE_NOTE_PHONE } from '../../session/wording/phone';
import { useApp } from '../AppContext';
import { revealAboveTabs } from '../phone/reveal';
import { useProfile } from '../profile';
import { previewText, progressText, reportLines, RestoreBackupError, runRestore } from '../restore';

export interface RestoreSectionProps {
  /** Another action of the settings screen runs: choosing a file and «Восстановить» wait. */
  busy: boolean;
  /** true while a restore writes (the settings screen locks everything else), false when it ends. */
  onBusy: (on: boolean) => void;
  /** What stands first in the row of «Восстановить из копии», in every state: «Сохранить копию данных» (§8.11). */
  lead?: ReactNode;
}

const EXPLANATION =
  'Загрузит тренировки из копии, которую сохранила кнопка „Сохранить копию данных“. Записи на этом компьютере не меняются и не удаляются: те, что уже есть, из копии пропускаются.';
const BACKUP_NOTE = ' Перед загрузкой делается резервная копия базы.';
const INTERRUPTED_TAIL = 'Записанное сохранено; запусти восстановление ещё раз — добавленное пропустится.';

type State =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'invalid'; message: string }
  | { kind: 'preview'; bundle: ExportBundle; preview: ImportPreview }
  /** `total` null: the backup is being made, no block written yet. */
  | { kind: 'running'; done: number; total: number | null }
  | { kind: 'done'; report: ImportReport; backupPath: string | null }
  /** `details`: the raw reason under the message (a backup failure said in Russian). */
  | { kind: 'failed'; message: string; details?: string };

/**
 * «Копия данных» of «Настройки» (spec §8.11): «Восстановить из копии» — file → check → preview → backup → write with
 * progress → result, as in 0.3.0; `lead` (the button that saves a copy) stands first in its row. Where the platform has a
 * file picker of its own (the phone app, phone spec §7) the button opens it instead of the page's field; the phone's
 * explanation speaks of the phone.
 */
export default function RestoreSection({ busy, onBusy, lead }: RestoreSectionProps) {
  const { repo, platform } = useApp();
  const phone = useProfile() === 'mobile';
  const [state, setState] = useState<State>({ kind: 'idle' });
  /** The system picker is open: a second tap opens no second one. */
  const [picking, setPicking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  /** A restore is writing (set before the re-render that hides «Восстановить»). */
  const running = useRef(false);

  /** The text of a chosen file: the copy's check, then the preview against the database. */
  const readText = async (read: () => Promise<string>): Promise<void> => {
    setState({ kind: 'reading' });
    let bundle: ExportBundle;
    try {
      const parsed = parseExportBundle(await read());
      if (!parsed.ok) {
        setState({ kind: 'invalid', message: parsed.error });
        return;
      }
      bundle = parsed.bundle;
    } catch (err) {
      setState({ kind: 'invalid', message: `Не удалось прочитать файл: ${reasonText(err)}.` });
      return;
    }
    // The file is fine here: a failure now is the database's (reading what is already stored).
    try {
      setState({ kind: 'preview', bundle, preview: await previewImport(repo, bundle) });
    } catch (err) {
      setState({ kind: 'failed', message: `Не удалось сравнить файл с базой: ${reasonText(err)}.` });
    }
  };

  const readFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    // Cleared, so choosing the same file again (after a fix or a stop) is a change again.
    input.value = '';
    if (file === undefined) return;
    await readText(() => file.text());
  };

  /** The system picker of the phone: the text of the file chosen goes the same way; closed without a choice — nothing. */
  const pickFile = async (open: () => Promise<string | null>): Promise<void> => {
    setPicking(true);
    let text: string | null;
    try {
      text = await open();
    } catch (err) {
      setState({ kind: 'invalid', message: `Не удалось прочитать файл: ${reasonText(err)}.` });
      return;
    } finally {
      setPicking(false);
    }
    if (text === null) return;
    await readText(() => Promise.resolve(text));
  };

  const choose = (): void => {
    const open = platform.openTextFile;
    if (open === null) fileInput.current?.click();
    else void pickFile(open);
  };

  const restore = async (bundle: ExportBundle): Promise<void> => {
    // Two clicks before the screen re-renders (a double click) start one restore.
    if (running.current) return;
    running.current = true;
    onBusy(true);
    setState({ kind: 'running', done: 0, total: null });
    try {
      const { report, backupPath } = await runRestore({
        repo,
        platform,
        bundle,
        onProgress: (done, total) => {
          setState({ kind: 'running', done, total });
        },
      });
      setState({ kind: 'done', report, backupPath });
    } catch (err) {
      if (err instanceof RestoreBackupError) {
        setState(err.details === null ? { kind: 'failed', message: err.message } : { kind: 'failed', message: err.message, details: err.details });
      } else {
        setState({ kind: 'failed', message: `Восстановление прервано: ${reasonText(err)}. ${INTERRUPTED_TAIL}` });
      }
    } finally {
      running.current = false;
      onBusy(false);
    }
  };

  // On the phone the preview with its buttons, a refusal and the result are scrolled above the tab bar as they appear
  // (review A5, Minor 1): the last line of the section is the one to see. In the commit that shows it, before the screen
  // is drawn, so it is never seen under the tabs.
  useLayoutEffect(() => {
    if (phone && (state.kind === 'preview' || state.kind === 'invalid' || state.kind === 'failed' || state.kind === 'done')) {
      revealAboveTabs(section.current?.lastElementChild ?? null);
    }
  }, [phone, state.kind]);

  // The file is chosen in the idle, reading, failed and done states; the preview and the writing have their own buttons.
  const choosing = state.kind !== 'preview' && state.kind !== 'running';
  const row = (
    <div className="set-line">
      {lead}
      {choosing && (
        <button type="button" className="btn btn-quiet btn-small" disabled={busy || picking || state.kind === 'reading'} onClick={choose}>
          Восстановить из копии
        </button>
      )}
    </div>
  );

  let body: ReactNode;
  switch (state.kind) {
    case 'idle':
      body = null;
      break;
    case 'reading':
      body = <p role="status">Чтение файла…</p>;
      break;
    case 'invalid':
    case 'failed':
      body = (
        <>
          <p role="alert">{state.message}</p>
          {state.kind === 'failed' && state.details !== undefined && <p className="small">Подробности: {state.details}</p>}
        </>
      );
      break;
    case 'preview': {
      const { bundle } = state;
      body = (
        <>
          <p>{previewText(state.preview)}</p>
          <div className="set-line">
            <button type="button" className="btn btn-quiet btn-small" disabled={busy} onClick={() => void restore(bundle)}>
              Восстановить
            </button>
            <button type="button" className="link" onClick={() => { setState({ kind: 'idle' }); }}>
              Отмена
            </button>
          </div>
        </>
      );
      break;
    }
    case 'running':
      body =
        state.total === null ? (
          <p role="status">Резервная копия…</p>
        ) : (
          <>
            <p role="status">{progressText(state.done, state.total)}</p>
            <progress max={state.total} value={state.done} aria-label="Записано частей" />
          </>
        );
      break;
    case 'done': {
      const { alert, lines } = reportLines(state.report);
      body = (
        <>
          {alert !== null && <p role="alert">{alert}</p>}
          <div role="status">
            {lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          {state.backupPath !== null && <p className="small">Резервная копия базы: {state.backupPath}</p>}
        </>
      );
      break;
    }
  }

  return (
    <section ref={section} className="more-item restore">
      <h3>Копия данных</h3>
      {row}
      <input
        ref={fileInput}
        type="file"
        accept=".json"
        hidden
        aria-label="Файл копии"
        disabled={busy}
        onChange={(e) => void readFile(e)}
      />
      {/* Only while a file can be chosen: beside the preview or the writing it would read as one of «Сохранить копию данных» (U-R46). */}
      {choosing && (
        <p className="small">
          {phone ? RESTORE_NOTE_PHONE : EXPLANATION}
          {platform.kind === 'tauri' && BACKUP_NOTE}
        </p>
      )}
      {body}
    </section>
  );
}
