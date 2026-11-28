import { SOLUTION_TITLE, sheetText } from '../../session/wording/task';

/**
 * The worked solution under the sheet (spec §8.6, §9.5; mockup `.note`): «Решение» and the steps as a numbered list.
 * A single line (the explanation of a bank task) is not numbered. Nothing without lines.
 */
export default function SolutionSteps({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="note">
      <h3>{SOLUTION_TITLE}</h3>
      <ol className="steps">
        {lines.map((line, i) => (
          <li key={i}>{sheetText(line)}</li>
        ))}
      </ol>
    </div>
  );
}
