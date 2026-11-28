import { useEffect, useState } from 'react';
import type { SessionPlan } from '../../engine/planner';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { loadExercisesModel, type ExerciseCard, type ExercisesModel } from '../exercisesModel';
import { localDate } from '../format';
import { MOCK_LABELS } from '../../session/wording/mock';
import { PAPER_NOTE } from '../../session/wording/phone';
import { useProfile } from '../profile';
import { dataScreen } from '../screenIds';

export interface ExercisesProps {
  /** Starts the plan of a card; leaving that session returns here (spec §8.1). */
  onStart: (plan: SessionPlan) => void;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The heading and the line of the page (the phone names its sections at the top, phone spec §4). */
const LEAD = 'Любое упражнение можно сделать отдельно.';

/**
 * «Упражнения» on the phone (phone spec §4.3; frame a-exercises): the title and the line, the card «Как на тесте» on top
 * with «Пройти сейчас», then the nine of «Счёт и логика», each a row the width of the screen that starts on a tap; under
 * the line of «Счёт на бумаге», that it needs paper and a pen.
 */
function PhoneExercises({ model, onStart }: { model: ExercisesModel; onStart: (plan: SessionPlan) => void }) {
  const cards = model.groups.find((g) => g.id === 'logic')?.cards ?? [];
  const test = cards.find((c) => c.id === 'mock');
  const rows = cards.filter((c) => c.id !== 'mock');
  const row = (c: ExerciseCard) => (
    <li key={c.id}>
      <button type="button" className="ex-row" data-exercise={c.id} onClick={() => { onStart(c.plan); }}>
        <span className="ex-head">
          <b>{c.title}</b>
          <span>{c.last}</span>
        </span>
        <span className="ex-about">
          {c.about}
          {c.id === 'written' && <span className="ex-note"> {PAPER_NOTE}</span>}
        </span>
      </button>
    </li>
  );
  return (
    <section className="exercises is-phone" aria-label="Упражнения" {...dataScreen('exercises')}>
      <div className="pagehead">
        <h1 className="t-title">Упражнения</h1>
        <p>{LEAD}</p>
      </div>
      {test !== undefined && (
        <section className="card ex-mock" aria-labelledby="ex-mock-title">
          <div className="part-head">
            <h2 className="t-card" id="ex-mock-title">
              {test.title}
            </h2>
            <span>{test.last}</span>
          </div>
          <p>{test.about}</p>
          <button type="button" className="btn btn-quiet" data-exercise="mock" onClick={() => { onStart(test.plan); }}>
            {MOCK_LABELS.playNow}
          </button>
        </section>
      )}
      <h2 className="ex-group" id="ex-group-logic">
        {model.groups.find((g) => g.id === 'logic')?.title}
      </h2>
      <ul className="ex-list" aria-labelledby="ex-group-logic">
        {rows.map(row)}
      </ul>
    </section>
  );
}

/**
 * «Упражнения» (spec §8.10; mockup frame 9а): one line on top, then the groups — «Счёт и логика», «Реакция и внимание»,
 * «Память» —, each a grid of cards in two columns. A card is a button (`data-exercise`): a click or Enter on it starts the
 * exercise on its own (a set of «Счёт и логика», 5 minutes of the others); the card «Как на тесте» after the nine of
 * «Счёт и логика» starts the test and says so («Пройти сейчас», §8.10). A group without a card is not shown, nor is
 * the link to the lessons (task I4b, ruling U-R38). Nothing takes the focus: Tab goes from the top bar into the cards. The
 * phone has its own page (PhoneExercises).
 */
export default function Exercises({ onStart }: ExercisesProps) {
  const { repo } = useApp();
  const profile = useProfile();
  const [model, setModel] = useState<ExercisesModel | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadExercisesModel(repo, localDate(), profile).then(
      (m) => {
        if (live) setModel(m);
      },
      (e: unknown) => {
        void logEvent(repo, 'error', `Упражнения: не удалось загрузить данные: ${errorText(e)}`);
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [repo, profile]);

  if (error !== null) {
    return (
      <section className="exercises" aria-label="Упражнения" {...dataScreen('load-error')}>
        <p role="alert">Не удалось загрузить данные: {error}</p>
      </section>
    );
  }
  if (model === null) return <p {...dataScreen('loading')}>Загрузка…</p>;
  if (profile === 'mobile') return <PhoneExercises model={model} onStart={onStart} />;

  return (
    <section className="exercises" aria-label="Упражнения" {...dataScreen('exercises')}>
      <div className="ex-top">
        <p>{LEAD}</p>
      </div>
      {model.groups
        .filter((g) => g.cards.length > 0)
        .map((g) => (
          <div key={g.id} className="ex-section">
            <h2 className="ex-group" id={`ex-group-${g.id}`}>
              {g.title}
            </h2>
            <ul className="ex-grid" aria-labelledby={`ex-group-${g.id}`}>
              {g.cards.map((c) => (
                <li key={c.id}>
                  <button type="button" className="ex" data-exercise={c.id} onClick={() => { onStart(c.plan); }}>
                    <span className="ex-head">
                      <b>{c.title}</b>
                      <span>{c.last}</span>
                    </span>
                    <span className="ex-about">{c.about}</span>
                    {c.id === 'mock' && <span className="ex-go">{MOCK_LABELS.playNow}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </section>
  );
}
