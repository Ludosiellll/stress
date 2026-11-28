import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { installE2eHooks } from './testing/e2eHooks';
import App from './ui/App';
import './ui/fonts';
import './ui/styles/tokens.css';
import './ui/styles/paper.css';
import './ui/styles/device.css';
import './ui/styles/legacy.css';
import './ui/styles/stimulus.css';

// Only with ?e2e=1 in the address; otherwise nothing is exposed.
const hooks = installE2eHooks(window);

const container = document.getElementById('root');
if (!container) {
  throw new Error('Элемент #root не найден');
}
const root = createRoot(container);
const show = (node: ReactNode): void => {
  root.render(<StrictMode>{node}</StrictMode>);
};

if (hooks.probe === 'pzmr') {
  // The e2e timing probe (Task 17) lives in its own chunk, loaded only on ?e2e=1&probe=pzmr.
  void import('./testing/ProbeHarness').then(({ default: ProbeHarness }) => {
    show(<ProbeHarness />);
  });
} else if (hooks.gallery !== null) {
  // One screen of the e2e screen gallery (task U5a), in its own chunk too.
  const name = hooks.gallery;
  void import('./testing/ScreenGallery').then(({ default: ScreenGallery }) => {
    show(<ScreenGallery name={name} />);
  });
} else if (hooks.task !== null) {
  // The set probe (task I2b1): one task on the set screen, from the gallery's chunk.
  const id = hooks.task;
  void import('./testing/ScreenGallery').then(({ TaskProbe }) => {
    show(<TaskProbe id={id} />);
  });
} else {
  show(<App />);
}
