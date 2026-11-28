import { useEffect, useState } from 'react';
import type { SessionPlan } from '../../engine/planner';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { loadExercisesModel, type ExercisesModel } from '../exercisesModel';
import { localDate } from '../format';
import { MOCK_LABELS } from '../../session/wording/mock';
import { dataScreen } from '../screenIds';

export interface ExercisesProps {
  /** Starts the plan of a card; leaving that session returns here (spec §8.1). */
  onStart: (plan: SessionPlan) => void;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * «Упражнения» (spec §8.10; mockup frame 9а): one line on top, then the groups — «Счёт и логика», «Реакция и внимание»,
 * «Память» —, each a grid of cards in two columns. A card is a button (`data-exercise`): a click or Enter on it starts the
 * exercise on its own (a set of «Счёт и логика», 5 minutes of the others); the card «Как на тесте» after the nine of
 * «Счёт и логика» starts the test and says so («Пройти сейчас», §8.10). A group without a card is not shown, nor is
 * the link to the lessons (task I4b, ruling U-R38). Nothing takes the focus: Tab goes from the top bar into the cards.
 */
export default function Exercises({ onStart }: ExercisesProps) {
  const { repo } = useApp();
  const [model, setModel] = useState<ExercisesModel | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadExercisesModel(repo, localDate()).then(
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
  }, [repo]);

  if (error !== null) {
    return (
      <section className="exercises" aria-label="Упражнения" {...dataScreen('load-error')}>
        <p role="alert">Не удалось загрузить данные: {error}</p>
      </section>
    );
  }
  if (model === null) return <p {...dataScreen('loading')}>Загрузка…</p>;

  return (
    <section className="exercises" aria-label="Упражнения" {...dataScreen('exercises')}>
      <div className="ex-top">
        <p>Любое упражнение можно сделать отдельно.</p>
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
