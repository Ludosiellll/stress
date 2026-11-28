import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { Repository } from '../data/repository';
import type { PartId } from '../engine/dayPlan';
import { playsOnPaper, type SessionPlan } from '../engine/planner';
import { getPlatform, type Platform } from '../platform';
import { browserAudioOut } from '../runtime/audio/audioOut';
import { AppContext } from './AppContext';
import { bootstrap } from './bootstrap';
import { dataAction, dataScreen } from './screenIds';
import Exercises from './screens/Exercises';
import Home from './screens/Home';
import Results from './screens/Results';
import ResultsExercise from './screens/ResultsExercise';
import type { PageExerciseId } from './resultsModel';
import Session from './screens/Session';
import Settings, { type Theme } from './screens/Settings';
import TopBar, { type Section } from './TopBar';

/**
 * Current screen (spec §8.1): a section of the top bar, a nested page, or a session with the section it was started
 * from. I4b adds the lesson page. «Результаты» back from the page of an exercise puts the focus on its row (`focus`).
 */
type Route =
  | { screen: 'home' }
  | { screen: 'results'; focus?: PageExerciseId }
  | { screen: 'results-exercise'; exercise: PageExerciseId }
  | { screen: 'exercises' }
  | { screen: 'settings' }
  | { screen: 'session'; plan: SessionPlan; from: 'home' | 'exercises'; otherCard?: PartId | null };

/** The two looks of the app (spec §9.1): «тетрадь» and «прибор». */
type World = 'paper' | 'device';

/**
 * Paper outside a session; in a session, the world of what it plays (spec §9.1, §9.2; playsOnPaper): the sets of «Счёт и
 * логика» and «Как на тесте» in the notebook — a free set from «Упражнения» too —, reaction and memory on the device.
 */
export function worldOf(route: Route): World {
  if (route.screen !== 'session') return 'paper';
  return playsOnPaper(route.plan) ? 'paper' : 'device';
}

type Boot = { status: 'loading' } | { status: 'ready'; repo: Repository } | { status: 'failed'; message: string };

/** The theme setting, light when it cannot be read: the app opens all the same. */
const themeOf = (repo: Repository): Promise<Theme> => repo.getSettings().then((s) => s.theme, () => 'light' as const);

export interface AppProps {
  /** Tests pass a fake; the app uses the host it runs in. */
  platform?: Platform;
}

function Screens({ route, go, lock, theme }: { route: Route; go: (next: Route) => void; lock: (locked: boolean) => void; theme: (t: Theme) => void }) {
  switch (route.screen) {
    case 'home':
      return <Home onStart={(plan, otherCard) => { go({ screen: 'session', plan, from: 'home', otherCard }); }} onSettings={() => { go({ screen: 'settings' }); }} />;
    case 'session': {
      const { from } = route;
      return <Session plan={route.plan} otherCard={route.otherCard ?? null} onExit={() => { go({ screen: from }); }} onHome={() => { go({ screen: 'home' }); }} />;
    }
    case 'exercises':
      return <Exercises onStart={(plan) => { go({ screen: 'session', plan, from: 'exercises' }); }} />;
    case 'results':
      return <Results {...(route.focus === undefined ? {} : { focus: route.focus })} onOpen={(exercise) => { go({ screen: 'results-exercise', exercise }); }} />;
    case 'results-exercise': {
      const { exercise } = route;
      return (
        <ResultsExercise
          key={exercise}
          exercise={exercise}
          onBack={() => { go({ screen: 'results', focus: exercise }); }}
          onStart={(plan) => { go({ screen: 'session', plan, from: 'exercises' }); }}
        />
      );
    }
    case 'settings':
      return <Settings onNavLock={lock} onTheme={theme} />;
  }
}

export default function App({ platform: given }: AppProps) {
  const platform = useMemo(() => given ?? getPlatform(), [given]);
  const audio = useMemo(() => browserAudioOut(window), []);
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [route, setRoute] = useState<Route>({ screen: 'home' });
  // A section that must stay open (Settings while a restore writes) locks the bar.
  const [navLocked, setNavLocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [theme, setTheme] = useState<Theme>('light');

  // The theme is read with the database, so the first section is drawn in it (no light frame before a dark page).
  useEffect(() => {
    let live = true;
    bootstrap(platform).then(
      async (repo) => {
        const saved = await themeOf(repo);
        if (!live) return;
        setTheme(saved);
        setBoot({ status: 'ready', repo });
      },
      (e: unknown) => {
        if (live) setBoot({ status: 'failed', message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [platform, attempt]);

  // Before the screen is painted: a session never shows a frame in the wrong world. The theme follows the setting; it
  // colours the paper world only, the device has one look (tokens.css, spec §9.2).
  const world = worldOf(route);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.world = world;
    root.dataset.theme = theme;
  }, [world, theme]);

  const retry = (): void => {
    setBoot({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  const goSection = useCallback((section: Section): void => { setRoute({ screen: section }); }, []);

  // The new screens' rules apply inside .app-chrome only (spec §9.6). A session window carries the class itself, on its
  // text screens and never on a signal screen, so the page around it has none. The bar is the paper world's: outside a
  // session, once the sections can load (the app's name is in the window title only, §7.13).
  return (
    <>
      {boot.status === 'ready' && route.screen !== 'session' && (
        <TopBar current={route.screen === 'results-exercise' ? 'results' : route.screen} onGo={goSection} locked={navLocked} />
      )}
      <main className={route.screen === 'session' ? undefined : 'app-chrome'}>
        {boot.status === 'loading' && <p {...dataScreen('loading')}>Загрузка…</p>}
        {boot.status === 'failed' && (
          <div {...dataScreen('boot-error')}>
            <p role="alert">Не удалось открыть базу данных: {boot.message}</p>
            <div className="actions">
              <button type="button" {...dataAction('primary')} onClick={retry}>
                Повторить
              </button>
            </div>
          </div>
        )}
        {boot.status === 'ready' && (
          <AppContext.Provider value={{ platform, repo: boot.repo, audio }}>
            <Screens route={route} go={setRoute} lock={setNavLocked} theme={setTheme} />
          </AppContext.Provider>
        )}
      </main>
    </>
  );
}
