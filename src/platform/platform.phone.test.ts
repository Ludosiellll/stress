import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The host on the phone (phone spec §3.2, §5): the system Back button (`onBack`), leaving the app (`leaveApp`) and the
 * status bar that stays (`setFullscreen` does nothing). In a browser Back and leaving are window events, so the e2e can
 * press and see them; in the Tauri app they are `onBackButtonPress` and `exit` of `@tauri-apps/api/app`, on the phone
 * only — the laptop app registers nothing and never exits from here.
 */

const onBackButtonPress = vi.fn();
const exit = vi.fn();
const unregister = vi.fn();
const setFullscreen = vi.fn();

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: () => Promise.resolve('0.4.0'),
  onBackButtonPress: (handler: () => void) => onBackButtonPress(handler) as unknown,
  exit: (code?: number) => exit(code) as unknown,
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: () => Promise.resolve(null) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setFullscreen: (on: boolean) => setFullscreen(on) as unknown }) }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: () => Promise.resolve({ execute: vi.fn(), select: vi.fn() }) } }));

const { createTauriPlatform } = await import('./tauri');
const { createWebPlatform } = await import('./web');
const { getPlatform } = await import('.');

const ANDROID_WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36';

/** Lets the promises of a registration settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.resetAllMocks();
  onBackButtonPress.mockResolvedValue({ unregister });
  unregister.mockResolvedValue(undefined);
  exit.mockResolvedValue(undefined);
  // What the window plugin answers on Android: set_fullscreen is a desktop-only command.
  setFullscreen.mockRejectedValue(new Error('command set_fullscreen not found'));
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  window.history.replaceState(null, '', '/');
});

describe('the browser host (e2e)', () => {
  it('is the laptop unless told otherwise; the profile it was made with', () => {
    expect(createWebPlatform().profile).toBe('desktop');
    expect(createWebPlatform('mobile').profile).toBe('mobile');
  });

  it('onBack: the handler runs on each window event «trainer:back», and no more once its unsubscribe ran', () => {
    const handler = vi.fn();
    const off = createWebPlatform('mobile').onBack(handler);
    window.dispatchEvent(new Event('trainer:back'));
    window.dispatchEvent(new Event('trainer:back'));
    expect(handler).toHaveBeenCalledTimes(2);
    off();
    window.dispatchEvent(new Event('trainer:back'));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('leaveApp: one window event «trainer:left» per call', async () => {
    const left = vi.fn();
    window.addEventListener('trainer:left', left);
    await createWebPlatform('mobile').leaveApp();
    expect(left).toHaveBeenCalledTimes(1);
    window.removeEventListener('trainer:left', left);
  });
});

describe('the Tauri app on the laptop', () => {
  it('registers no Back listener and never exits; fullscreen goes to the window as before', async () => {
    const p = createTauriPlatform();
    expect(p.profile).toBe('desktop');
    const off = p.onBack(vi.fn());
    off();
    await p.leaveApp();
    expect(onBackButtonPress).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
    setFullscreen.mockResolvedValue(undefined);
    await p.setFullscreen(true);
    expect(setFullscreen).toHaveBeenCalledWith(true);
  });

  it('createTauriPlatform("desktop") is the same host', () => {
    createTauriPlatform('desktop').onBack(vi.fn());
    expect(onBackButtonPress).not.toHaveBeenCalled();
  });
});

describe('the Tauri app on the phone', () => {
  it('onBack: the handler runs on each press of the system Back; unsubscribing unregisters the listener', async () => {
    const handler = vi.fn();
    const off = createTauriPlatform('mobile').onBack(handler);
    expect(onBackButtonPress).toHaveBeenCalledTimes(1);
    const press = onBackButtonPress.mock.calls[0]?.[0] as (payload: { canGoBack: boolean }) => void;
    press({ canGoBack: false });
    press({ canGoBack: true });
    expect(handler).toHaveBeenCalledTimes(2);
    await settle();
    off();
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('unsubscribed before the listener was registered: it is unregistered as soon as it is, and a press meanwhile is not its', async () => {
    let resolve: (l: { unregister: () => Promise<void> }) => void = () => undefined;
    onBackButtonPress.mockReturnValue(new Promise((r) => { resolve = r; }));
    const handler = vi.fn();
    const off = createTauriPlatform('mobile').onBack(handler);
    off();
    (onBackButtonPress.mock.calls[0]?.[0] as () => void)();
    expect(handler).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
    resolve({ unregister });
    await settle();
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('a registration that fails is reported to onError (the app logs it, M-R21); an unregistration that fails is not an error of the page', async () => {
    const failure = new Error('not allowed');
    onBackButtonPress.mockRejectedValue(failure);
    const onError = vi.fn();
    const off = createTauriPlatform('mobile').onBack(vi.fn(), onError);
    await settle();
    expect(onError).toHaveBeenCalledWith(failure);
    off();
    // Without onError the failure is not an unhandled rejection either.
    createTauriPlatform('mobile').onBack(vi.fn());
    await settle();
    onBackButtonPress.mockResolvedValue({ unregister });
    unregister.mockRejectedValue(new Error('gone'));
    const second = createTauriPlatform('mobile').onBack(vi.fn(), onError);
    await settle();
    second();
    await settle();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('leaveApp: exit(0), which on Android finishes the activity', async () => {
    await createTauriPlatform('mobile').leaveApp();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('setFullscreen does nothing: the status bar stays, and the desktop-only command is never called (no warning row)', async () => {
    const p = createTauriPlatform('mobile');
    await expect(p.setFullscreen(true)).resolves.toBeUndefined();
    await expect(p.setFullscreen(false)).resolves.toBeUndefined();
    expect(setFullscreen).not.toHaveBeenCalled();
  });
});

describe('getPlatform reads the profile once, from the host', () => {
  it('a browser with profile=mobile in the address: the phone', () => {
    window.history.replaceState(null, '', '/?e2e=1&profile=mobile');
    expect(getPlatform()).toMatchObject({ kind: 'web', profile: 'mobile' });
    window.history.replaceState(null, '', '/?e2e=1');
    expect(getPlatform()).toMatchObject({ kind: 'web', profile: 'desktop' });
  });

  it('the Tauri app in the Android WebView: the phone; elsewhere the laptop', () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    expect(getPlatform()).toMatchObject({ kind: 'tauri', profile: 'desktop' });
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ANDROID_WEBVIEW);
    expect(getPlatform()).toMatchObject({ kind: 'tauri', profile: 'mobile' });
  });
});
