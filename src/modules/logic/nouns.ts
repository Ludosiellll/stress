/**
 * The word lists of the syllogisms from forms (spec §3.6): the groups of people of l_cat, the objects of l_order and
 * the verbs of l_rel. Written for the trainer and checked by the order of §3.5 (docs/content/review-log.md).
 */

/**
 * A group of people by a hobby or a habit (§3.6.1): a masculine animate noun, so that «Ни один из {genPl} не {nomSg}»
 * agrees without variants. Hobbies and habits only; any two fit one person; none is a kind of another.
 */
export interface HobbyNoun {
  /** «рыболовы»: the frame, «Все рыболовы — …», «Некоторые рыболовы — …». */
  nomPl: string;
  /** «рыболовов»: «Ни один из рыболовов не …». */
  genPl: string;
  /** «рыболов»: «… не рыболов». */
  nomSg: string;
}

const noun = (nomPl: string, genPl: string, nomSg: string): HobbyNoun => ({ nomPl, genPl, nomSg });

export const HOBBY_NOUNS: readonly HobbyNoun[] = [
  noun('пловцы', 'пловцов', 'пловец'),
  noun('бегуны', 'бегунов', 'бегун'),
  noun('гребцы', 'гребцов', 'гребец'),
  noun('лыжники', 'лыжников', 'лыжник'),
  noun('боксёры', 'боксёров', 'боксёр'),
  noun('танцоры', 'танцоров', 'танцор'),
  noun('лучники', 'лучников', 'лучник'),
  noun('хористы', 'хористов', 'хорист'),
  noun('шашисты', 'шашистов', 'шашист'),
  noun('геймеры', 'геймеров', 'геймер'),
  noun('рыболовы', 'рыболовов', 'рыболов'),
  noun('грибники', 'грибников', 'грибник'),
  noun('садоводы', 'садоводов', 'садовод'),
  noun('охотники', 'охотников', 'охотник'),
  noun('театралы', 'театралов', 'театрал'),
  noun('киноманы', 'киноманов', 'киноман'),
  noun('кофеманы', 'кофеманов', 'кофеман'),
  noun('яхтсмены', 'яхтсменов', 'яхтсмен'),
  noun('краеведы', 'краеведов', 'краевед'),
  noun('самбисты', 'самбистов', 'самбист'),
  noun('баянисты', 'баянистов', 'баянист'),
  noun('хоккеисты', 'хоккеистов', 'хоккеист'),
  noun('гитаристы', 'гитаристов', 'гитарист'),
  noun('нумизматы', 'нумизматов', 'нумизмат'),
  noun('книголюбы', 'книголюбов', 'книголюб'),
  noun('пчеловоды', 'пчеловодов', 'пчеловод'),
  noun('наездники', 'наездников', 'наездник'),
  noun('скалолазы', 'скалолазов', 'скалолаз'),
  noun('штангисты', 'штангистов', 'штангист'),
  noun('каратисты', 'каратистов', 'каратист'),
  noun('дзюдоисты', 'дзюдоистов', 'дзюдоист'),
  noun('шахматисты', 'шахматистов', 'шахматист'),
  noun('футболисты', 'футболистов', 'футболист'),
  noun('теннисисты', 'теннисистов', 'теннисист'),
  noun('собаководы', 'собаководов', 'собаковод'),
  noun('филателисты', 'филателистов', 'филателист'),
  noun('парашютисты', 'парашютистов', 'парашютист'),
  noun('барабанщики', 'барабанщиков', 'барабанщик'),
  noun('бильярдисты', 'бильярдистов', 'бильярдист'),
  noun('полуночники', 'полуночников', 'полуночник'),
  noun('культуристы', 'культуристов', 'культурист'),
  noun('велосипедисты', 'велосипедистов', 'велосипедист'),
  noun('волейболисты', 'волейболистов', 'волейболист'),
  noun('мотоциклисты', 'мотоциклистов', 'мотоциклист'),
];

/** Objects of one kind compared in l_order (§3.6.2): «Башня А выше, чем башня Б.»; speed has no «=» (поезд, лодка). */
export interface OrderKind {
  /** The object: «башня». */
  noun: string;
  /** Its plural, for the explanation «Башни Б и В сравнивали только с А…». */
  plural: string;
  /** «X > Y»: «выше». */
  more: string;
  /** «X < Y»: «ниже». */
  less: string;
  /** «X = Y» between the two objects: «такой же высоты, как»; null — the kind is not used in forms with «=». */
  same: string | null;
}

export const ORDER_KINDS: readonly OrderKind[] = [
  { noun: 'башня', plural: 'башни', more: 'выше', less: 'ниже', same: 'такой же высоты, как' },
  { noun: 'ящик', plural: 'ящики', more: 'тяжелее', less: 'легче', same: 'весит столько же, сколько' },
  { noun: 'верёвка', plural: 'верёвки', more: 'длиннее', less: 'короче', same: 'такой же длины, как' },
  { noun: 'поезд', plural: 'поезда', more: 'быстрее', less: 'медленнее', same: null },
  { noun: 'столб', plural: 'столбы', more: 'выше', less: 'ниже', same: 'такой же высоты, как' },
  { noun: 'мешок', plural: 'мешки', more: 'тяжелее', less: 'легче', same: 'весит столько же, сколько' },
  { noun: 'доска', plural: 'доски', more: 'длиннее', less: 'короче', same: 'такой же длины, как' },
  { noun: 'лодка', plural: 'лодки', more: 'быстрее', less: 'медленнее', same: null },
];

/**
 * A verb of l_rel (§3.6.3), with the dative: «Сосед А позвонил соседу Б.», «Сосед А не позвонил соседу Б.», and with the
 * words the other way round, «Соседу Б позвонил сосед А.»
 */
export interface RelVerb {
  yes: string;
  no: string;
}

export const REL_VERBS: readonly RelVerb[] = [
  { yes: 'позвонил', no: 'не позвонил' },
  { yes: 'написал', no: 'не написал' },
  { yes: 'помог', no: 'не помог' },
  { yes: 'посочувствовал', no: 'не посочувствовал' },
  { yes: 'подарил открытку', no: 'не подарил открытку' },
  { yes: 'принёс газету', no: 'не принёс газету' },
  { yes: 'оставил записку', no: 'не оставил записку' },
  { yes: 'пожаловался', no: 'не пожаловался' },
];
