/*
 * The bundled fonts (spec §9.4): a file per subset and weight, so the app needs no network. Vite puts the font files
 * into dist/assets; their licences ship in public/licenses. The signal screens never use them (--font-stimulus, §9.6).
 */
import '@fontsource/golos-text/cyrillic-400.css';
import '@fontsource/golos-text/latin-400.css';
import '@fontsource/golos-text/cyrillic-500.css';
import '@fontsource/golos-text/latin-500.css';
import '@fontsource/golos-text/cyrillic-600.css';
import '@fontsource/golos-text/latin-600.css';
import '@fontsource/ibm-plex-mono/cyrillic-500.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/caveat/cyrillic-600.css';
import '@fontsource/caveat/latin-600.css';
