import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { Repository } from '../data/repository';
import type { SessionPlan } from '../engine/planner';
import { getPlatform, type Platform } from '../platform';
import { browserAudioOut } from '../runtime/audio/audioOut';
import { AppContext } from './AppContext';
import { bootstrap } from './bootstrap';
import { dataAction, dataScreen } from './screenIds';
import Free from './screens/Free';
import Home from './screens/Home';
import Progress from './screens/Progress';
import Session from './screens/Session';
import Settings from './screens/Settings';

/** Current screen. */
type Route =
  | { screen: 'home' }
  | { screen: 'session'; plan: SessionPlan }
  | { screen: 'free' }
  | { screen: 'progress' }
  | { screen: 'settings' };

/** The two looks of the app (spec §9.1): «тетрадь» and «прибор». */
type World = 'paper' | 'device';

/** Paper outside a session; in a session, the world of its kind (spec §9.2): reaction and memory on the device. */
function worldOf(route: Route): World {
  if (route.screen !== 'session') return 'paper';
  switch (route.plan.kind) {
    case 'training':
    case 'diagnostic':
    case 'free':
      return 'device';
    case 'logic':
    case 'mock':
      return 'paper';
  }
}

type Boot = { status: 'loading' } | { status: 'ready'; repo: Repository } | { status: 'failed'; message: string };

export interface AppProps {
  /** Tests pass a fake; the app uses the host it runs in. */
  platform?: Platform;
}

function Screens({ route, go }: { route: Route; go: (next: Route) => void }) {
  const home = useCallback(() => { go({ screen: 'home' }); }, [go]);
  switch (route.screen) {
    case 'home':
      return (
        <Home
          onStart={(plan) => { go({ screen: 'session', plan }); }}
          onFree={() => { go({ screen: 'free' }); }}
          onProgress={() => { go({ screen: 'progress' }); }}
          onSettings={() => { go({ screen: 'settings' }); }}
        />
      );
    case 'session':
      return <Session plan={route.plan} onExit={home} />;
    case 'free':
      return <Free onStart={(plan) => { go({ screen: 'session', plan }); }} onBack={home} />;
    case 'progress':
      return <Progress onBack={home} />;
    case 'settings':
      return <Settings onBack={home} />;
  }
}

export default function App({ platform: given }: AppProps) {
  const platform = useMemo(() => given ?? getPlatform(), [given]);
  const audio = useMemo(() => browserAudioOut(window), []);
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [route, setRoute] = useState<Route>({ screen: 'home' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    bootstrap(platform).then(
      (repo) => {
        if (live) setBoot({ status: 'ready', repo });
      },
      (e: unknown) => {
        if (live) setBoot({ status: 'failed', message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [platform, attempt]);

  // Before the screen is painted: a session never shows a frame in the wrong world. The theme setting comes with U9.
  const world = worldOf(route);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.world = world;
    root.dataset.theme = 'light';
  }, [world]);

  const retry = (): void => {
    setBoot({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  // The new screens' rules apply inside .app-chrome only (spec §9.6). A session window carries the class itself, on its
  // text screens and never on a signal screen, so the page around it has none.
  return (
    <main className={route.screen === 'session' ? undefined : 'app-chrome'}>
      <h1>Тренажёр отбора</h1>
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
          <Screens route={route} go={setRoute} />
        </AppContext.Provider>
      )}
    </main>
  );
}
