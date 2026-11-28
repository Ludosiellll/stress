import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { exportBundle, toCsv } from '../../data/export';
import type { Settings as SettingsRow } from '../../data/rows';
import type { AudioStressorParams } from '../../engine/audio/stressors';
import type { LayoutId } from '../../engine/types';
import { measureRefresh } from '../../engine/timing';
import { prepareQuietly } from '../../runtime/audio/audioOut';
import { ExportCancelled } from '../../platform/errors';
import { COPY_NOTE, COPY_SAVED } from '../../session/wording/phone';
import { checkedAtLine, computerCheckView } from '../../session/wording/service';
import { useApp } from '../AppContext';
import { buildReport, logEvent, safeAppVersion } from '../errorLog';
import { localDate, localStamp } from '../format';
import { collectFrameTimestamps } from '../frameSampler';
import { revealAboveTabs } from '../phone/reveal';
import { useProfile } from '../profile';
import { dataScreen } from '../screenIds';
import RestoreSection from '../views/RestoreSection';
import Segmented from '../views/Segmented';

export type Theme = SettingsRow['theme'];

export interface SettingsProps {
  /** true while a restore writes: the screen must stay open, so the app locks its top bar; false when it ends. */
  onNavLock?: (locked: boolean) => void;
  /** The theme was changed here (or put back after a failed save): the app redraws at once (spec §9.2). */
  onTheme?: (theme: Theme) => void;
  /** Frame timestamps for the computer check; tests replace the 3-second sampler. Must reject when `signal` aborts. */
  measureFrames?: (signal: AbortSignal) => Promise<number[]>;
  /** The text of a font licence shipped in `licenses/` (§9.4); tests replace the fetch. */
  readLicence?: (file: string) => Promise<string>;
}

const LAYOUTS: ReadonlyArray<{ value: LayoutId; label: string }> = [
  { value: 'keyboard', label: 'Клавиатура' },
  { value: 'mouse', label: 'Мышь' },
  { value: 'pult', label: 'Стрелки и цифры' },
];

const THEMES: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Светлое' },
  { value: 'dark', label: 'Тёмное' },
];

/** The three font licences of the build (spec §9.4), in the order of the fonts' table. */
export const LICENCE_FILES: ReadonlyArray<{ font: string; file: string }> = [
  { font: 'Golos Text', file: 'golos-text-OFL.txt' },
  { font: 'IBM Plex Mono', file: 'ibm-plex-mono-OFL.txt' },
  { font: 'Caveat', file: 'caveat-OFL.txt' },
];

const fetchLicence = async (file: string): Promise<string> => {
  const response = await fetch(`licenses/${file}`);
  if (!response.ok) throw new Error(`${file}: ${String(response.status)}`);
  return response.text();
};

const CHECK_MS = 3000;
/** Excel reads UTF-8 CSV as Cyrillic only with a BOM. */
const BOM = '﻿';

/** «Проверить звук»: 2 s of hum and beeps at the set volume. */
const SOUND_CHECK: AudioStressorParams = { layers: ['hum', 'beeps'], gain: 1 };
const SOUND_CHECK_SEED = 1;
const SOUND_CHECK_MS = 2000;
const SOUND_HINT = 'Помехи звучат в некоторых упражнениях на реакцию. Лучше в наушниках.';
const SOUND_UNAVAILABLE = 'Звук недоступен на этом компьютере';
const SOUND_SILENT = 'Звук не воспроизводился';
const SOUND_MUTED = 'Громкость помех — 0: звук выключен.';
/** The check waits this long for the context to resume; a resume that never settles must not hold the button. */
export const SOUND_UNLOCK_WAIT_MS = 1000;

/** The flagged tasks (§3.9, §8.11): their number and the button that empties the list. */
const flaggedLine = (n: number): string => `Отмеченные задания: ${String(n)}`;
const FLAGGED_RESET = 'Вернуть все';

const CHECK_NOTE = 'Клавиатура отвечает чуть медленнее, чем кнопка прибора. Сравнивай результаты со своими прошлыми.';
const ROTATION_NOTE = 'В половине дней — твои кнопки, в остальные — две другие схемы по очереди.';

interface SelfCheck {
  at: string;
  hz: number;
  intervalMs: number;
  jitterMs: number;
  droppedRatio: number;
  charging: boolean | null;
}

function parseSelfCheck(json: string | null): SelfCheck | null {
  if (json === null) return null;
  try {
    const v = JSON.parse(json) as Partial<Record<keyof SelfCheck, unknown>> | null;
    if (
      v !== null &&
      typeof v.at === 'string' &&
      typeof v.hz === 'number' &&
      typeof v.intervalMs === 'number' &&
      typeof v.jitterMs === 'number' &&
      typeof v.droppedRatio === 'number' &&
      (v.charging === null || typeof v.charging === 'boolean')
    ) {
      return { at: v.at, hz: v.hz, intervalMs: v.intervalMs, jitterMs: v.jitterMs, droppedRatio: v.droppedRatio, charging: v.charging };
    }
  } catch {
    // A damaged value is treated as "no check yet".
  }
  return null;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A failed save as one sentence: the setting, then the reason, with one full stop at the end (U-R46). */
function saveFailure(what: string, reason: string): string {
  const text = reason.trim();
  return `Не удалось сохранить настройку «${what}»: ${text}${/[.!?…]$/u.test(text) ? '' : '.'}`;
}

/** The result of the computer check in words (§7.13); a warning is an alert when fresh, a status when stored. */
function SelfCheckResult({ check, fresh }: { check: SelfCheck; fresh: boolean }) {
  return (
    <div className="check-result">
      {computerCheckView(check).map((row) => (
        <p key={row.text} {...(row.warn ? { role: fresh ? 'alert' : 'status', className: 'is-warn' } : {})}>
          {row.text}
        </p>
      ))}
      <p className="small">{checkedAtLine(check.at)}</p>
    </div>
  );
}

type Busy = 'check' | 'export' | 'report' | 'restore' | null;
type SoundCheck = 'idle' | 'playing' | 'unavailable' | 'silent' | 'muted';
type Licences = { kind: 'closed' } | { kind: 'loading' } | { kind: 'open'; texts: string[] } | { kind: 'failed'; message: string };

/**
 * «Настройки» (spec §8.11; mockup frame 9б): four blocks on view — the test date, the buttons, the volume of the noise,
 * the theme — and the rest folded in «Дополнительно»: the computer check, «Менять кнопки по дням», the copy of the data,
 * the flagged tasks with «Вернуть все», the error report, the version and the font licences. A change is saved at once;
 * a failed save puts the previous value back and says so. On the phone (phone spec §4.5; frame a-settings; M-R17)
 * nothing is folded and nothing of the reaction exercises or of the computer is there: the date, the theme, the copy, the
 * flagged tasks, the error report, the version. There the copy is the JSON file alone and both files go through the
 * system «Сохранить» dialog (phone spec §7): a dialog closed without a choice says nothing.
 */
export default function Settings({
  onNavLock,
  onTheme,
  measureFrames = (signal) => collectFrameTimestamps(CHECK_MS, signal),
  readLicence = fetchLicence,
}: SettingsProps) {
  const { platform, repo, audio } = useApp();
  const phone = useProfile() === 'mobile';
  const ids = useId();
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutId>('keyboard');
  const [rotation, setRotation] = useState(true);
  const [testDate, setTestDate] = useState('');
  const [volume, setVolume] = useState(60);
  const [theme, setTheme] = useState<Theme>('light');
  const [flagged, setFlagged] = useState<SettingsRow['flaggedItems']>([]);
  // Known at once when the window has no Web Audio: no need to click to find out.
  const [sound, setSound] = useState<SoundCheck>(() => (audio.available ? 'idle' : 'unavailable'));
  const [check, setCheck] = useState<{ result: SelfCheck; fresh: boolean } | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<{ ok: boolean; text: string; paths: string[] } | null>(null);
  const [reportMessage, setReportMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [licences, setLicences] = useState<Licences>({ kind: 'closed' });
  // The lines a save leaves: on the phone each is scrolled above the tab bar as it appears (review A5, Minor 1).
  const exportLine = useRef<HTMLDivElement>(null);
  const reportLine = useRef<HTMLParagraphElement>(null);
  // Aborted when the screen closes, so a running measurement stops and saves nothing.
  const lifetime = useRef<AbortController | null>(null);
  // A restore writes history: nothing else on the screen may run or change, and the screen stays open.
  const restoring = busy === 'restore';
  // The sound check synthesizes its loop on the main thread: it never overlaps the computer check (dropped frames),
  // a copy, a report or a restore (M3).
  const locked = busy !== null || sound === 'playing';

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    void (async () => {
      try {
        const [s, v] = await Promise.all([
          repo.getSettings(),
          platform.appVersion().catch((e: unknown) => {
            void logEvent(repo, 'warn', `Не удалось узнать версию приложения: ${errorText(e)}`);
            return null;
          }),
        ]);
        if (signal.aborted) return;
        setLayout(s.layout);
        setRotation(s.layoutRotation);
        setTestDate(s.testDate ?? '');
        setVolume(s.stressVolume);
        setTheme(s.theme);
        setFlagged(s.flaggedItems);
        audio.setVolume(s.stressVolume / 100);
        const previous = parseSelfCheck(s.lastSelfCheckJson);
        setCheck(previous === null ? null : { result: previous, fresh: false });
        setVersion(v);
        setLoaded(true);
      } catch (e) {
        if (signal.aborted) return;
        setLoadError(errorText(e));
        await logEvent(repo, 'error', `Настройки: не удалось загрузить: ${errorText(e)}`);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [repo, platform, audio]);

  // The screen stays open while a restore writes: the top bar is locked until it ends.
  useEffect(() => {
    if (!restoring) return;
    onNavLock?.(true);
    return () => {
      onNavLock?.(false);
    };
  }, [restoring, onNavLock]);

  // In the commit that shows the line, before the screen is drawn: the line is never seen under the tabs, however slow
  // the phone is (an effect after the drawing left it there for a moment — CI caught that moment).
  useLayoutEffect(() => {
    if (phone && exportMessage !== null) revealAboveTabs(exportLine.current);
  }, [phone, exportMessage]);

  useLayoutEffect(() => {
    if (phone && reportMessage !== null) revealAboveTabs(reportLine.current);
  }, [phone, reportMessage]);

  /** Saves one setting; on failure puts the previous value back, shows the failure and logs it. */
  const save = async (what: string, patch: Partial<SettingsRow>, rollback: () => void): Promise<void> => {
    setSaveError(null);
    try {
      await repo.saveSettings(patch);
    } catch (e) {
      rollback();
      setSaveError(saveFailure(what, errorText(e)));
      await logEvent(repo, 'error', `Настройки: не удалось сохранить «${what}»: ${errorText(e)}`);
    }
  };

  const chooseLayout = (next: LayoutId): void => {
    const previous = layout;
    setLayout(next);
    void save('Кнопки', { layout: next }, () => { setLayout(previous); });
  };

  const changeRotation = (next: boolean): void => {
    setRotation(next);
    void save('Менять кнопки по дням', { layoutRotation: next }, () => { setRotation(!next); });
  };

  const changeDate = (value: string): void => {
    const previous = testDate;
    setTestDate(value);
    void save('Дата теста', { testDate: value === '' ? null : value }, () => { setTestDate(previous); });
  };

  const chooseTheme = (next: Theme): void => {
    const previous = theme;
    setTheme(next);
    onTheme?.(next);
    void save('Оформление', { theme: next }, () => {
      setTheme(previous);
      onTheme?.(previous);
    });
  };

  const changeVolume = (value: number): void => {
    const previous = volume;
    setVolume(value);
    audio.setVolume(value / 100);
    setSound((s) => (s === 'muted' ? 'idle' : s));
    void save('Громкость помех', { stressVolume: value }, () => {
      setVolume(previous);
      audio.setVolume(previous / 100);
    });
  };

  /** «Вернуть все»: the flagged tasks may come into sets again (§3.9). */
  const resetFlagged = (): void => {
    const previous = flagged;
    setFlagged([]);
    void save('Отмеченные задания', { flaggedItems: [] }, () => { setFlagged(previous); });
  };

  /**
   * Plays hum and beeps for 2 s, then fades out (handle.stop); it fades out early when the screen closes. At volume 0
   * it only says the sound is off; a resume that has not settled in SOUND_UNLOCK_WAIT_MS counts as «не воспроизводился».
   */
  const checkSound = async (): Promise<void> => {
    const signal = lifetime.current?.signal;
    if (signal === undefined) return;
    if (volume === 0) {
      setSound('muted');
      return;
    }
    setSound('playing');
    audio.setVolume(volume / 100);
    let waited: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      audio.unlock(),
      new Promise<void>((resolve) => {
        waited = setTimeout(resolve, SOUND_UNLOCK_WAIT_MS);
      }),
    ]);
    clearTimeout(waited);
    if (signal.aborted) return;
    const handle = prepareQuietly(audio, SOUND_CHECK, SOUND_CHECK_SEED);
    if (handle === null) {
      setSound('unavailable');
      return;
    }
    if (!handle.start(0)) {
      handle.stop();
      setSound('silent');
      return;
    }
    handle.setActive(true);
    const end = (): void => {
      window.clearTimeout(timer);
      handle.stop();
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', end);
      end();
      setSound('idle');
    }, SOUND_CHECK_MS);
    signal.addEventListener('abort', end, { once: true });
  };

  const runCheck = async (): Promise<void> => {
    const signal = lifetime.current?.signal;
    if (signal === undefined) return;
    const stale = (): boolean => signal.aborted; // not a plain read: TypeScript would narrow it after the first check
    setBusy('check');
    setCheckError(null);
    try {
      const [frames, charging] = await Promise.all([measureFrames(signal), platform.powerCharging()]);
      if (stale()) return;
      const stats = measureRefresh(frames);
      const result: SelfCheck = {
        at: new Date().toISOString(),
        hz: stats.hz,
        intervalMs: stats.intervalMs,
        jitterMs: stats.jitterMs,
        droppedRatio: stats.droppedRatio,
        charging,
      };
      await repo.saveSettings({ lastSelfCheckJson: JSON.stringify(result) });
      if (stale()) return;
      setCheck({ result, fresh: true });
    } catch (e) {
      if (!stale()) setCheckError(errorText(e));
    } finally {
      if (!stale()) setBusy(null);
    }
  };

  /** A restore may have taken the test date and the buttons from the file: show what is stored now. */
  const restoreBusy = (on: boolean): void => {
    setBusy(on ? 'restore' : null);
    if (on) return;
    const signal = lifetime.current?.signal;
    repo.getSettings().then(
      (s) => {
        if (signal?.aborted === true) return;
        setLayout(s.layout);
        setTestDate(s.testDate ?? '');
      },
      (e: unknown) => {
        void logEvent(repo, 'warn', `Настройки: не удалось перечитать после восстановления: ${errorText(e)}`);
      },
    );
  };

  const exportData = async (): Promise<void> => {
    setBusy('export');
    setExportMessage(null);
    try {
      const date = localDate();
      if (phone) {
        // One system dialog, one file: the copy in JSON; the CSV files are for a look at the data on a computer (§7).
        await platform.exportFile(`trainer-export-${date}.json`, await exportBundle(repo, await safeAppVersion(platform)));
        setExportMessage({ ok: true, text: COPY_SAVED, paths: [] });
        return;
      }
      const paths = [
        await platform.exportFile(`trainer-export-${date}.json`, await exportBundle(repo, await safeAppVersion(platform))),
        await platform.exportFile(`blocks-${date}.csv`, BOM + toCsv((await repo.listBlocks()).map((r) => ({ ...r })))),
        await platform.exportFile(`trials-${date}.csv`, BOM + toCsv((await repo.listAllTrials()).map((r) => ({ ...r })))),
      ];
      setExportMessage({ ok: true, text: 'Сохранено:', paths });
    } catch (e) {
      if (e instanceof ExportCancelled) return;
      setExportMessage({ ok: false, text: `Не удалось сохранить: ${errorText(e)}`, paths: [] });
      await logEvent(repo, 'error', `Экспорт данных: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const saveReport = async (): Promise<void> => {
    setBusy('report');
    setReportMessage(null);
    try {
      const path = await platform.exportFile(`report-${localStamp()}.json`, await buildReport(repo, platform));
      setReportMessage({ ok: true, text: `Отчёт сохранён: ${path}` });
    } catch (e) {
      if (e instanceof ExportCancelled) return;
      setReportMessage({ ok: false, text: `Не удалось сохранить отчёт: ${errorText(e)}` });
      await logEvent(repo, 'error', `Отчёт об ошибке: ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  /** «Лицензии шрифтов»: shows the three texts under the link, or folds them again. */
  const toggleLicences = (): void => {
    if (licences.kind !== 'closed') {
      setLicences({ kind: 'closed' });
      return;
    }
    setLicences({ kind: 'loading' });
    Promise.all(LICENCE_FILES.map((l) => readLicence(l.file))).then(
      (texts) => {
        setLicences((s) => (s.kind === 'loading' ? { kind: 'open', texts } : s));
      },
      (e: unknown) => {
        setLicences((s) => (s.kind === 'loading' ? { kind: 'failed', message: errorText(e) } : s));
      },
    );
  };

  if (loadError !== null) {
    return (
      <section className="settings" aria-label="Настройки" {...dataScreen('load-error')}>
        <p role="alert">Не удалось загрузить настройки: {loadError}</p>
      </section>
    );
  }
  if (!loaded) return <p {...dataScreen('loading')}>Загрузка…</p>;

  const dateId = `${ids}-date`;
  const volumeId = `${ids}-volume`;

  const notes = (
    <>
      {platform.kind === 'web' && <p className="set-note">Веб-версия: данные хранятся только до закрытия страницы.</p>}
      {saveError !== null && (
        <p role="alert" className="set-note is-warn">
          {saveError}
        </p>
      )}
    </>
  );
  const dateBlock = (
    <section className="set">
      <h2>
        <label htmlFor={dateId}>Дата теста</label>
      </h2>
      <div className="set-line">
        <input
          id={dateId}
          className="field is-text"
          type="date"
          value={testDate}
          disabled={restoring}
          onChange={(e) => { changeDate(e.target.value); }}
        />
        <button type="button" className="link" disabled={restoring} onClick={() => { changeDate(''); }}>
          Убрать дату
        </button>
      </div>
    </section>
  );
  const themeBlock = (
    <section className="set">
      <h2>Оформление</h2>
      <div>
        <Segmented label="Оформление" options={THEMES} value={theme} onChange={chooseTheme} disabled={restoring} />
      </div>
    </section>
  );
  const exportButton = (
    <button type="button" className="btn btn-quiet btn-small" disabled={locked} onClick={() => void exportData()}>
      Сохранить копию данных
    </button>
  );
  const exportResult = exportMessage !== null && (
    <div ref={exportLine} role={exportMessage.ok ? 'status' : 'alert'} className="more-message">
      <p>{exportMessage.text}</p>
      {exportMessage.paths.length > 0 && (
        <ul>
          {exportMessage.paths.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
  const flaggedLineEl = (
    <div className="set-line">
      <span>{flaggedLine(flagged.length)}</span>
      <button type="button" className="link" disabled={restoring || flagged.length === 0} onClick={resetFlagged}>
        {FLAGGED_RESET}
      </button>
    </div>
  );
  const reportBlock = (
    <>
      <div className="set-line">
        <button type="button" className="btn btn-quiet btn-small" disabled={locked} onClick={() => void saveReport()}>
          Сохранить отчёт об ошибке
        </button>
      </div>
      {reportMessage !== null && (
        <p ref={reportLine} role={reportMessage.ok ? 'status' : 'alert'}>
          {reportMessage.text}
        </p>
      )}
    </>
  );
  const versionBlock = (
    <>
      <div className="set-line">
        <span>{version === null ? 'Версия неизвестна' : `Версия ${version}`}</span>
        <button type="button" className="link" aria-expanded={licences.kind !== 'closed'} onClick={toggleLicences}>
          Лицензии шрифтов
        </button>
      </div>
      {licences.kind === 'failed' && <p role="alert">Не удалось открыть лицензии: {licences.message}</p>}
      {licences.kind === 'open' && (
        <section className="licences" aria-label="Лицензии шрифтов">
          {LICENCE_FILES.map((l, i) => (
            <div key={l.file}>
              <h4>{l.font}</h4>
              <pre>{licences.texts[i]}</pre>
            </div>
          ))}
        </section>
      )}
    </>
  );

  if (phone) {
    return (
      <section className="settings is-phone" aria-label="Настройки" {...dataScreen('settings')}>
        <h1 className="t-title">Настройки</h1>
        {notes}
        {dateBlock}
        {themeBlock}
        <div className="set set-copy">
          <RestoreSection busy={locked} onBusy={restoreBusy} lead={exportButton} />
          {exportResult}
          <p className="small">{COPY_NOTE}</p>
        </div>
        <section className="set">{flaggedLineEl}</section>
        <section className="set">{reportBlock}</section>
        <section className="set set-version">{versionBlock}</section>
      </section>
    );
  }

  return (
    <section className="settings" aria-label="Настройки" {...dataScreen('settings')}>
      {notes}

      {dateBlock}

      <section className="set">
        <h2>Кнопки</h2>
        <div>
          <Segmented label="Кнопки" options={LAYOUTS} value={layout} onChange={chooseLayout} disabled={restoring} />
        </div>
        <p className="small">Чем отвечать в упражнениях на реакцию.</p>
      </section>

      <section className="set">
        <h2>
          <label htmlFor={volumeId}>Громкость помех</label>
        </h2>
        <div className="set-line">
          <input
            id={volumeId}
            className="slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            disabled={restoring}
            style={{ '--fill': `${String(volume)}%` } as CSSProperties}
            onChange={(e) => { changeVolume(Number(e.target.value)); }}
          />
          <span className="num">{volume}{' '}%</span>
          <button type="button" className="btn btn-quiet btn-small" disabled={locked} onClick={() => void checkSound()}>
            Проверить звук
          </button>
        </div>
        {sound === 'unavailable' && <p role="status" className="small">{SOUND_UNAVAILABLE}</p>}
        {sound === 'silent' && <p role="status" className="small">{SOUND_SILENT}</p>}
        {sound === 'muted' && <p role="status" className="small">{SOUND_MUTED}</p>}
        <p className="small">{SOUND_HINT}</p>
      </section>

      {themeBlock}

      <details className="more set-more">
        <summary>
          Дополнительно <span>проверка компьютера, копия данных, версия</span>
        </summary>

        <section className="more-item">
          <h3>Проверка компьютера</h3>
          <div className="set-line">
            <button type="button" className="btn btn-quiet btn-small" disabled={locked} onClick={() => void runCheck()}>
              Проверить (3 секунды)
            </button>
          </div>
          {busy === 'check' && <p role="status">Проверяю компьютер… Не нажимай клавиши.</p>}
          {checkError !== null && (
            <p role="alert" className="is-warn">
              Не удалось проверить компьютер: {checkError}
            </p>
          )}
          {check !== null && <SelfCheckResult check={check.result} fresh={check.fresh} />}
          <p className="small">{CHECK_NOTE}</p>
        </section>

        <section className="more-item">
          <label className="check">
            <input type="checkbox" checked={rotation} disabled={restoring} onChange={(e) => { changeRotation(e.target.checked); }} />
            <span>Менять кнопки по дням</span>
          </label>
          <p className="small">{ROTATION_NOTE}</p>
        </section>

        <RestoreSection busy={locked} onBusy={restoreBusy} lead={exportButton} />
        {exportResult}

        <section className="more-item">{flaggedLineEl}</section>

        <section className="more-item">{reportBlock}</section>

        <section className="more-item">{versionBlock}</section>
      </details>
    </section>
  );
}
