/**
 * The small banks of the e2e mode (spec §12.5, last paragraph; task I2b2): with `?e2e=1` main.tsx loads this file in a
 * chunk of its own before the first render and makes these banks the active ones (setActiveBanks), so the sets and the
 * screenshots of the e2e tests play their few fixed records and never wait for the full banks. Without `?e2e=1` this file
 * is never loaded and FULL_BANKS stay active.
 */
export { FIXTURE_BANKS } from '../../tests/fixtures/banks';
