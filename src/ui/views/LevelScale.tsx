import { GOAL_LABEL, LEVEL_SCALE } from '../../session/wording/mock';

export interface LevelScaleProps {
  /** The part of the score, 1…5. */
  level: 1 | 2 | 3 | 4 | 5;
  score: number;
  /** The accessible name: «Уровень: выше среднего, 27 баллов. Цель — 25 и больше.» */
  label: string;
  /** The phone (mockup a-mock-result): each part labelled by its range alone, «до 13» … «30+»; without it, the word and the range. */
  ranges?: readonly string[];
}

/** The parts the bracket of the goal stands over: «выше среднего» and «высокий». */
const GOAL_FROM = 4;

/**
 * The scale of levels of «Как на тесте» (spec §5.5, §9.5; mockup frame 6: `.levels`, `.goal`, `.lvl`): five parts with
 * their labels — the word, and under it its range in the numbers' type —, the part of the score filled in the pen with
 * the score in it, the bracket «цель — 25 и больше» over the two right parts. One image for a screen reader, named by
 * `label`; the label of each part reads «низкий · до 13» (the dot is for reading, not drawn).
 */
export default function LevelScale({ level, score, label, ranges }: LevelScaleProps) {
  return (
    <div className="levels" role="img" aria-label={label}>
      <span className="goal-pad" />
      <span className="goal" data-over={`${String(GOAL_FROM)}-${String(LEVEL_SCALE.length)}`}>
        {GOAL_LABEL}
      </span>
      {LEVEL_SCALE.map((text, i) => {
        const on = i + 1 === level;
        const [word = text, range = ''] = text.split(' · ');
        return (
          <span key={text} className={on ? 'lvl is-on' : 'lvl'}>
            <i>{on ? String(score) : ''}</i>
            {ranges === undefined ? (
              <span className="lvl-name">
                {word}
                <span className="lvl-sep"> · </span>
                <small>{range}</small>
              </span>
            ) : (
              <small>{ranges[i] ?? range}</small>
            )}
          </span>
        );
      })}
    </div>
  );
}
