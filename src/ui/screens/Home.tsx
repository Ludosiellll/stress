import { useEffect, useState, type MouseEvent } from 'react';
import type { PartId } from '../../engine/dayPlan';
import type { SessionPlan } from '../../engine/planner';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { localDate } from '../format';
import { loadHomeModel, type DayCardModel, type HomeModel } from '../homeModel';
import { fromControl, isEnter, useKeyDown } from '../keys';
import { useProfile } from '../profile';
import { dataAction, dataScreen } from '../screenIds';
import DayCard from '../views/DayCard';

export interface HomeProps {
  /** Starts a card's plan; `otherCard`: the other card of the day while it is not done (the end of a card names it). */
  onStart: (plan: SessionPlan, otherCard: PartId | null) => void;
  /** «Указать дату теста»: the settings. */
  onSettings: () => void;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** How often an open Home looks whether the local day changed. */
const DAY_CHECK_MS = 60_000;

/** The test date at the top right: the days left with their number in the numbers' type, or the link to set it. */
function TestLine({ test, onSettings }: { test: HomeModel['test']; onSettings: () => void }) {
  if (test.kind === 'unset') {
    const open = (e: MouseEvent<HTMLAnchorElement>): void => {
      e.preventDefault();
      onSettings();
    };
    return (
      <p>
        <a href="#settings" className="link" onClick={open}>
          {test.text}
        </a>
      </p>
    );
  }
  if (test.kind !== 'days') return <p>{test.text}</p>;
  return <p>{test.text.split(/(\d+)/).map((piece, i) => (/^\d+$/.test(piece) ? <b key={i}>{piece}</b> : piece))}</p>;
}

/**
 * «Сегодня» (spec §8.2, §6.6; mockup frames 1а–1в): the date and the test, the cards of the day, the lines under them.
 * The card Enter starts is expanded; Enter on the page starts it (not from a focused control, §8.13). «Не сегодня —
 * обычная тренировка» writes today to the setting and reads the day again; if it cannot, the screen says so (U-R40). A
 * window left open past midnight reads the new day when it gets the focus back, within a minute even without a focus
 * event (the computer slept with the window in front), and on Enter, which then starts nothing until the new day is on
 * screen (Review Focus 4, U-R40). Nothing takes the focus: Tab starts at the top bar. On the phone (phone spec §4.2;
 * frames a-today, a-today-done) the day has card 1 only, from the phone's plan, and no other card to name at its end.
 */
export default function Home({ onStart, onSettings }: HomeProps) {
  const { repo } = useApp();
  const profile = useProfile();
  /** The model on screen and the local day it was read for. */
  const [shown, setShown] = useState<{ day: string; model: HomeModel } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(() => localDate());
  const [attempt, setAttempt] = useState(0);
  const model = shown?.model ?? null;

  useEffect(() => {
    const refresh = (): void => {
      if (!document.hidden) setToday(localDate());
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const minute = setInterval(refresh, DAY_CHECK_MS);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(minute);
    };
  }, []);

  useEffect(() => {
    let live = true;
    loadHomeModel(repo, today, profile).then(
      (m) => {
        if (!live) return;
        setShown({ day: today, model: m });
        setError(null);
      },
      (e: unknown) => {
        void logEvent(repo, 'error', `Главная: не удалось загрузить данные: ${errorText(e)}`, e instanceof Error ? (e.stack ?? '') : '');
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [repo, today, attempt, profile]);

  const cards = model === null ? [] : profile === 'mobile' ? [model.cards.logic] : [model.cards.logic, model.cards.reaction];
  const start = (card: DayCardModel): void => {
    const other = cards.find((c) => c.part !== card.part && c.state !== 'done');
    onStart(card.plan, other?.part ?? null);
  };
  /** «Не сегодня»: the test puts off «Как на тесте» (mockPostponedOn), the check «Проверка» (checkPostponedOn). */
  const postpone = (card: DayCardModel): void => {
    const test = card.mode === 'mock';
    repo.saveSettings(test ? { mockPostponedOn: today } : { checkPostponedOn: today }).then(
      () => {
        setAttempt((n) => n + 1);
      },
      (e: unknown) => {
        void logEvent(repo, 'error', `Главная: не удалось отложить ${test ? 'тест' : 'проверку'}: ${errorText(e)}`);
        setShown(null);
        setError(errorText(e));
      },
    );
  };

  useKeyDown((e) => {
    if (!isEnter(e) || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || fromControl(e)) return;
    // Another local day than the one on screen: read it first, start nothing.
    const now = localDate();
    if (now !== today || shown?.day !== today) {
      e.preventDefault();
      setToday(now);
      return;
    }
    const next = cards.find((c) => c.part === model?.next);
    if (next === undefined) return;
    e.preventDefault();
    start(next);
  }, model !== null);

  if (error !== null && model === null) {
    return (
      <div {...dataScreen('load-error')}>
        <p role="alert">Не удалось загрузить данные: {error}</p>
        <div className="actions">
          <button type="button" {...dataAction('primary')} onClick={() => { setError(null); setAttempt((n) => n + 1); }}>
            Повторить
          </button>
        </div>
      </div>
    );
  }
  if (model === null) return <p {...dataScreen('loading')}>Загрузка…</p>;

  const lines = [model.allDoneLine, model.streakLine, model.taperLine].filter((l) => l !== null);
  return (
    <div className="today" {...dataScreen('home')}>
      <div className="day">
        <h1 className="t-title">{model.dateLine}</h1>
        <TestLine test={model.test} onSettings={onSettings} />
      </div>
      {cards.map((card) => (
        <DayCard
          key={card.part}
          card={card}
          primary={card.part === model.next}
          onStart={() => { start(card); }}
          {...(card.postponeLabel === null ? {} : { onPostpone: () => { postpone(card); } })}
        />
      ))}
      {lines.length > 0 && (
        <div className="day-lines">
          {lines.map((l) => (
            <p key={l} className={l === model.allDoneLine ? 'is-all-done' : undefined}>
              {l}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
