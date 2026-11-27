/**
 * The blind sheet of the bank protocol (spec §3.5): the records of a range as the screen shows them — the lines above
 * the question, the question, the options numbered in the shuffled order — without keys and explanations.
 */
import { plural } from '../../engine/text';
import { bankTaskFrom } from './build';
import { BANK_NAMES, BANK_OF, type BankPatternId, type BankSet } from './source';

const PATTERN_OF = Object.fromEntries(Object.entries(BANK_OF).map(([pattern, bank]) => [bank, pattern])) as Readonly<Record<keyof BankSet, BankPatternId>>;

/** The sheet of the records of `bank` with numbers from `from` to `to`; each record's options are shuffled by its number. */
export function blindSheet(bank: keyof BankSet, set: BankSet, o: { from: number; to: number }): string {
  const ids = set[bank].map((r) => r.id).filter((id) => id >= o.from && id <= o.to);
  const lines = [
    `Слепой лист: ${BANK_NAMES[bank]}, номера ${String(o.from)}–${String(o.to)}: ${String(ids.length)} ${plural(ids.length, 'запись', 'записи', 'записей')}.`,
    'Отвечай номером варианта; в «выбери две» — двумя номерами.',
  ];
  for (const id of ids) {
    const { prompt } = bankTaskFrom(set, PATTERN_OF[bank], id, id);
    lines.push('', `№ ${String(id)}`, ...(prompt.kind === 'choice' ? prompt.context : []), prompt.stem);
    lines.push(...prompt.options.map((option, i) => `  ${String(i + 1)}) ${option}`));
  }
  return lines.join('\n') + '\n';
}
