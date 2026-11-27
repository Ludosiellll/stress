/** The records of the verbal banks (spec §3.2). Each bank file in ./banks exports a readonly array of one of them. */

/** id — постоянный номер записи: положительное целое, уникальное в банке, после удаления записи не переиспользуется. */
export interface BankBase { id: number; d: 1 | 2 | 3; /** Пояснение, одна строка: показывается при ошибке. */ why: string }
export type Five = readonly [string, string, string, string, string];
export interface AntonymItem extends BankBase { word: string; options: Five; key: 0 | 1 | 2 | 3 | 4 }
export type Sense = 'same' | 'opposite' | 'neither';
export interface WordPairItem extends BankBase { a: string; b: string; key: Sense }
export interface OddWordItem extends BankBase { options: Five; key: 0 | 1 | 2 | 3 | 4 }
export type AnalogyRel = 'part' | 'tool' | 'kind' | 'cause' | 'opposite' | 'measure' | 'place' | 'doer';
export interface AnalogyItem extends BankBase { a: string; b: string; c: string; options: Five; key: 0 | 1 | 2 | 3 | 4; rel: AnalogyRel }
export interface ProverbPairItem extends BankBase { a: string; b: string; key: Sense }
export interface ProverbTwoItem extends BankBase { options: Five; key: readonly [number, number] }
export interface WordOrderItem extends BankBase { words: readonly string[]; key: boolean; /** Собранное предложение (key = true) или null. */ sentence: string | null }
export interface KnowledgeItem extends BankBase { stem: string; options: readonly string[]; key: number }
export type Verdict3 = 'true' | 'false' | 'unknown';
export interface CuratedSyllogism extends BankBase { premises: readonly string[]; conclusion: string; key: Verdict3 }
