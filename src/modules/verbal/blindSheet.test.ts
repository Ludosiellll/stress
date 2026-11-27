import { describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { createRng, deriveSeed } from '../../engine/rng';
import { blindSheet } from './blindSheet';
import { bankTaskFrom } from './build';
import { BANK_OF, FULL_BANKS, type BankSet } from './source';

const BANKS = Object.keys(FIXTURE_BANKS) as (keyof BankSet)[];
const ALL = { from: 1, to: 1000 };
const PATTERN_OF = Object.fromEntries(Object.entries(BANK_OF).map(([pattern, bank]) => [bank, pattern])) as Record<keyof BankSet, keyof typeof BANK_OF>;

/** Another valid key for a five-option record. */
const nextKey = (key: number): 0 | 1 | 2 | 3 | 4 => ((key + 1) % 5) as 0 | 1 | 2 | 3 | 4;

/** The small banks with every key changed and every explanation and sentence replaced. */
const REKEYED: BankSet = {
  antonyms: FIXTURE_BANKS.antonyms.map((r) => ({ ...r, key: nextKey(r.key), why: 'Другое пояснение.' })),
  wordPairs: FIXTURE_BANKS.wordPairs.map((r) => ({ ...r, key: r.key === 'same' ? 'neither' : 'same', why: 'Другое пояснение.' })),
  oddWords: FIXTURE_BANKS.oddWords.map((r) => ({ ...r, key: nextKey(r.key), why: 'Другое пояснение.' })),
  analogies: FIXTURE_BANKS.analogies.map((r) => ({ ...r, key: nextKey(r.key), rel: 'doer', why: 'Другое пояснение.' })),
  proverbPairs: FIXTURE_BANKS.proverbPairs.map((r) => ({ ...r, key: r.key === 'same' ? 'opposite' : 'same', why: 'Другое пояснение.' })),
  proverbTwos: FIXTURE_BANKS.proverbTwos.map((r) => ({ ...r, key: r.key[0] === 0 ? [3, 4] : [0, 1], why: 'Другое пояснение.' })),
  wordOrder: FIXTURE_BANKS.wordOrder.map((r) => ({ ...r, key: !r.key, sentence: r.sentence === null ? 'Другое предложение.' : null, why: 'Другое пояснение.' })),
  knowledge: FIXTURE_BANKS.knowledge.map((r) => ({ ...r, key: r.key === 0 ? 1 : 0, why: 'Другое пояснение.' })),
  syllogisms: FIXTURE_BANKS.syllogisms.map((r) => ({ ...r, key: r.key === 'true' ? 'unknown' : 'true', why: 'Другое пояснение.' })),
};

describe('blindSheet', () => {
  it('shows every record of the range with its question, the lines above it and the options', () => {
    for (const bank of BANKS) {
      const sheet = blindSheet(bank, FIXTURE_BANKS, ALL);
      for (const r of FIXTURE_BANKS[bank]) {
        const task = bankTaskFrom(FIXTURE_BANKS, PATTERN_OF[bank], r.id, r.id);
        expect(sheet).toContain(`№ ${String(r.id)}\n`);
        expect(sheet).toContain(task.prompt.stem);
        for (const option of task.prompt.options) expect(sheet).toContain(option);
        if (task.prompt.kind === 'choice') for (const line of task.prompt.context) expect(sheet).toContain(line);
      }
    }
  });

  it('holds neither the explanations nor the keys: changing them does not change the sheet', () => {
    for (const bank of BANKS) {
      const sheet = blindSheet(bank, FIXTURE_BANKS, ALL);
      for (const r of FIXTURE_BANKS[bank]) expect(sheet).not.toContain(r.why);
      expect(blindSheet(bank, REKEYED, ALL)).toBe(sheet);
    }
    for (const r of FIXTURE_BANKS.wordOrder) if (r.sentence !== null) expect(blindSheet('wordOrder', FIXTURE_BANKS, ALL)).not.toContain(r.sentence);
  });

  it('shows the options shuffled by the record number, numbered from 1', () => {
    const sheet = blindSheet('antonyms', FIXTURE_BANKS, ALL);
    let moved = 0;
    for (const r of FIXTURE_BANKS.antonyms) {
      const options: readonly string[] = r.options;
      const order = createRng(deriveSeed(r.id, 'options')).shuffle([0, 1, 2, 3, 4]);
      const lines = order.map((i, place) => `  ${String(place + 1)}) ${options[i] ?? ''}`).join('\n');
      expect(sheet).toContain(lines);
      if (order.join() !== '0,1,2,3,4') moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('takes only the records with numbers in the range and says how many', () => {
    const sheet = blindSheet('antonyms', FIXTURE_BANKS, { from: 2, to: 3 });
    expect(sheet.startsWith('Слепой лист: антонимы, номера 2–3: 2 записи.\n')).toBe(true);
    expect(blindSheet('antonyms', FIXTURE_BANKS, { from: 1, to: 1 }).startsWith('Слепой лист: антонимы, номера 1–1: 1 запись.\n')).toBe(true);
    expect(sheet.match(/^№ \d+$/gm)).toEqual(['№ 2', '№ 3']);
    expect(blindSheet('antonyms', { ...FIXTURE_BANKS, antonyms: [] }, { from: 1, to: 9 })).toBe(
      'Слепой лист: антонимы, номера 1–9: 0 записей.\nОтвечай номером варианта; в «выбери две» — двумя номерами.\n',
    );
  });

  it('prints a whole record as the screen shows it', () => {
    expect(blindSheet('proverbPairs', FIXTURE_BANKS, { from: 4, to: 4 })).toBe(
      [
        'Слепой лист: пары пословиц, номера 4–4: 1 запись.',
        'Отвечай номером варианта; в «выбери две» — двумя номерами.',
        '',
        '№ 4',
        'Тише едешь — дальше будешь.',
        'Делай всё как можно быстрее, медлить нельзя.',
        'Как связаны по смыслу эти две фразы?',
        '  1) близки по смыслу',
        '  2) противоположны',
        '  3) ни то ни другое',
        '',
      ].join('\n'),
    );
  });
});

/**
 * The bank protocol: BLIND=<bank>:<from>-<to> prints the blind sheet of the full banks, BLIND_SET=fixture of the small
 * ones; BLIND_KEYS=1 prints the keys of the same records instead (for the author's self-check table, never for the
 * reviewer before the blind solve).
 */
const blind = process.env.BLIND;
if (blind !== undefined) {
  describe('blind sheet from the environment', () => {
    it(`prints ${blind}`, () => {
      const m = /^(\w+):(\d+)-(\d+)$/.exec(blind);
      const bank = m?.[1] as keyof BankSet | undefined;
      if (m === null || bank === undefined || !BANKS.includes(bank)) throw new Error(`BLIND must be <bank>:<from>-<to> with a bank of ${BANKS.join(', ')}`);
      const set = process.env.BLIND_SET === 'fixture' ? FIXTURE_BANKS : FULL_BANKS;
      const range = { from: Number(m[2]), to: Number(m[3]) };
      if (process.env.BLIND_KEYS === undefined) {
        console.log(blindSheet(bank, set, range));
        return;
      }
      const keys = set[bank]
        .filter((r) => r.id >= range.from && r.id <= range.to)
        .map((r) => {
          const { prompt, answer } = bankTaskFrom(set, PATTERN_OF[bank], r.id, r.id);
          const picked = answer.kind === 'pick2' ? [...answer.key] : answer.kind === 'choice' ? [answer.key] : [];
          const shown = picked.map((k) => `${String(prompt.order.indexOf(k) + 1)}) ${prompt.options[prompt.order.indexOf(k)] ?? ''}`);
          return `№ ${String(r.id)} · метка ${String(r.d)} · ${shown.join(' + ')} · ${r.why}`;
        });
      console.log(keys.join('\n'));
    });
  });
}
