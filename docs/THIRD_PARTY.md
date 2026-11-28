# Third-party components shipped with the app

## Fonts

The app bundles three fonts, so it needs no network to draw its screens. Each is licensed under the SIL Open Font
License, Version 1.1 (OFL-1.1). The licence requires its text to travel with the font: the full texts, with their
copyright lines, are in `public/licenses/` and ship in the build as `licenses/*.txt`.

| npm package | Version | Weights and subsets used | Licence | Licence text |
|---|---|---|---|---|
| `@fontsource/golos-text` | 5.3.0 | 400, 500, 600; cyrillic, latin | OFL-1.1 | `public/licenses/golos-text-OFL.txt` |
| `@fontsource/ibm-plex-mono` | 5.3.0 | 500; cyrillic, latin | OFL-1.1 | `public/licenses/ibm-plex-mono-OFL.txt` |
| `@fontsource/caveat` | 5.3.0 | 600; cyrillic, latin | OFL-1.1 | `public/licenses/caveat-OFL.txt` |

The licence files are copied byte for byte from each package's `LICENSE` (`src/ui/fonts.test.ts` checks it). The
fonts are loaded in `src/ui/fonts.ts`; the screens that measure reaction time do not use them.
