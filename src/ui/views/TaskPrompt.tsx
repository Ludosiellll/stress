import type { Prompt } from '../../modules/tasks/types';
import { seriesQuestion, sheetText } from '../../session/wording/task';
import { SNAP_CLASS } from './Sheet';

/** A letter series: every term is one letter. */
const isLetters = (terms: readonly string[]): boolean => terms.every((t) => /^\p{L}$/u.test(t));

/** A block of task text, 22 / 32, padded to whole cells. */
function Text({ text }: { text: string }) {
  return <p className={`task ${SNAP_CLASS}`}>{sheetText(text)}</p>;
}

/**
 * What a task says, on the sheet (spec §8.6, §9.4): the text in the main font, expressions, series, lists of numbers and
 * pairs in the monospace font. A text with lines is a caption over them («Вычисли на бумаге:»); without lines it is the
 * task itself. The lines of `context` stand over the question, printed as they are (the statements of a syllogism are
 * numbered already, Р8). Pairs stand in two columns, one cell a row. The options are OptionList's.
 */
export default function TaskPrompt({ prompt }: { prompt: Prompt }) {
  switch (prompt.kind) {
    case 'text':
      if (prompt.lines.length === 0) return <Text text={prompt.text} />;
      return (
        <div className="prompt">
          {prompt.text !== '' && <p className="ask">{sheetText(prompt.text)}</p>}
          {prompt.lines.map((line, i) => (
            <p key={i} className="expr">
              {sheetText(line)}
            </p>
          ))}
        </div>
      );
    case 'series': {
      const terms = prompt.mode === 'next' ? [...prompt.terms, '?'] : prompt.terms;
      return (
        <div className="prompt">
          <p className="ask">{seriesQuestion(prompt.mode, isLetters(prompt.terms))}</p>
          <p className="expr">{terms.join(', ')}</p>
        </div>
      );
    }
    case 'choice':
      return (
        <div className="prompt">
          {prompt.context.length > 0 && (
            <div className={`task context ${SNAP_CLASS}`}>
              {prompt.context.map((line, i) => (
                <p key={i}>{sheetText(line)}</p>
              ))}
            </div>
          )}
          <Text text={prompt.stem} />
        </div>
      );
    case 'pick2':
      return (
        <div className="prompt">
          <Text text={prompt.stem} />
        </div>
      );
    case 'pairs':
      return (
        <div className="prompt">
          <Text text={prompt.stem} />
          <ol className="pairs">
            {prompt.rows.map(([a, b], i) => (
              <li key={i}>
                <span>{a}</span>
                <span>{b}</span>
              </li>
            ))}
          </ol>
        </div>
      );
  }
}
