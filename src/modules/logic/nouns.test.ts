/**
 * The word lists of the syllogisms from forms (spec §3.6, lint 9 of §3.7): the hobby nouns of l_cat, the objects of
 * l_order and the verbs of l_rel. The meaning rules of §3.6.1 (hobbies only, any two compatible, none a kind of
 * another) are checked by hand in the blind review (§3.5); here — what a machine can see.
 */
import { describe, expect, it } from 'vitest';
import { HOBBY_NOUNS, ORDER_KINDS, REL_VERBS } from './nouns';

const WORD = /^[а-яё]+(?:-[а-яё]+)*$/;

describe('HOBBY_NOUNS (§3.6.1, lint 9)', () => {
  it('holds at least 40 nouns (44: 46 delivered, 2 deleted after the review), each with its three forms', () => {
    expect(HOBBY_NOUNS.length).toBeGreaterThanOrEqual(40);
    expect(HOBBY_NOUNS).toHaveLength(44);
    for (const noun of HOBBY_NOUNS) {
      expect(Object.keys(noun).sort()).toEqual(['genPl', 'nomPl', 'nomSg']);
      for (const form of [noun.nomPl, noun.genPl, noun.nomSg]) expect(form).not.toBe('');
    }
  });

  it('gives each noun its own first five letters of nomPl', () => {
    const heads = HOBBY_NOUNS.map((n) => n.nomPl.slice(0, 5));
    expect(new Set(heads).size).toBe(heads.length);
  });

  it('writes every form in lower-case Cyrillic letters with an optional hyphen: no names, no Latin letters', () => {
    for (const noun of HOBBY_NOUNS) for (const form of [noun.nomPl, noun.genPl, noun.nomSg]) expect(form).toMatch(WORD);
  });

  it('has the forms of one masculine animate noun: «рыболовы — рыболовов — рыболов», «пловцы — пловцов — пловец»', () => {
    for (const { nomPl, genPl, nomSg } of HOBBY_NOUNS) {
      // The plural ends in -ы or -и; the genitive plural adds -ов (or -ей after ч, ш, щ, ж) to the stem.
      expect(nomPl).toMatch(/[ыи]$/);
      const stem = nomPl.slice(0, -1);
      expect([`${stem}ов`, `${stem}ей`]).toContain(genPl);
      // The singular is the stem itself (рыболов) or, with a fleeting vowel, -ец (пловец from пловц-).
      const fleeting = stem.endsWith('ц') ? `${stem.slice(0, -1)}ец` : null;
      expect([stem, fleeting]).toContain(nomSg);
      // A masculine noun of the second declension ends in a hard consonant: none ends in -а, -я, -о, -е or -ь.
      expect(nomSg).toMatch(/[бвгджзклмнпрстфхцчшщ]$/);
    }
  });

  it('keeps the nouns of comparable length: 6 to 13 letters', () => {
    for (const { nomPl } of HOBBY_NOUNS) {
      expect(nomPl.length).toBeGreaterThanOrEqual(6);
      expect(nomPl.length).toBeLessThanOrEqual(13);
    }
  });
});

describe('ORDER_KINDS (§3.6.2, lint 9: eight records)', () => {
  it('are the eight rows of the table, with «=» for all but the train and the boat (speed)', () => {
    expect(ORDER_KINDS).toEqual([
      { noun: 'башня', plural: 'башни', more: 'выше', less: 'ниже', same: 'такой же высоты, как' },
      { noun: 'ящик', plural: 'ящики', more: 'тяжелее', less: 'легче', same: 'весит столько же, сколько' },
      { noun: 'верёвка', plural: 'верёвки', more: 'длиннее', less: 'короче', same: 'такой же длины, как' },
      { noun: 'поезд', plural: 'поезда', more: 'быстрее', less: 'медленнее', same: null },
      { noun: 'столб', plural: 'столбы', more: 'выше', less: 'ниже', same: 'такой же высоты, как' },
      { noun: 'мешок', plural: 'мешки', more: 'тяжелее', less: 'легче', same: 'весит столько же, сколько' },
      { noun: 'доска', plural: 'доски', more: 'длиннее', less: 'короче', same: 'такой же длины, как' },
      { noun: 'лодка', plural: 'лодки', more: 'быстрее', less: 'медленнее', same: null },
    ]);
  });
});

describe('REL_VERBS (§3.6.3, lint 9: eight verbs)', () => {
  it('are the eight verbs with the dative, each with its negation «не …»', () => {
    expect(REL_VERBS).toEqual([
      { yes: 'позвонил', no: 'не позвонил' },
      { yes: 'написал', no: 'не написал' },
      { yes: 'помог', no: 'не помог' },
      { yes: 'посочувствовал', no: 'не посочувствовал' },
      { yes: 'подарил открытку', no: 'не подарил открытку' },
      { yes: 'принёс газету', no: 'не принёс газету' },
      { yes: 'оставил записку', no: 'не оставил записку' },
      { yes: 'пожаловался', no: 'не пожаловался' },
    ]);
    for (const verb of REL_VERBS) expect(verb.no).toBe(`не ${verb.yes}`);
  });
});
