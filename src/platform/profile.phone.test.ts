import { describe, expect, it } from 'vitest';
import { profileOf } from './profile';

/**
 * How the app knows it runs on a phone (phone spec §3.1, decision M-R18): inside the Tauri app by the word «Android» in
 * the system WebView's user agent; in a browser (the e2e) by `profile=mobile` in the address.
 */

/** The agent string of the Android System WebView (the app sets none of its own). */
const ANDROID_WEBVIEW =
  'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36';
/** The agent string of WebView2 on Windows. */
const WINDOWS_WEBVIEW = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0';

describe('profileOf (phone spec §3.1)', () => {
  it('the Tauri app in the Android System WebView: the phone', () => {
    expect(ANDROID_WEBVIEW).toMatch(/Linux; Android 14/);
    expect(ANDROID_WEBVIEW).toMatch(/\bwv\b/);
    expect(profileOf({ kind: 'tauri', userAgent: ANDROID_WEBVIEW, search: '' })).toBe('mobile');
  });

  it('the Tauri app in WebView2 on Windows: the laptop, whatever the address says', () => {
    expect(profileOf({ kind: 'tauri', userAgent: WINDOWS_WEBVIEW, search: '' })).toBe('desktop');
    expect(profileOf({ kind: 'tauri', userAgent: WINDOWS_WEBVIEW, search: '?profile=mobile' })).toBe('desktop');
  });

  it('a browser: the phone with profile=mobile in the address, the laptop without it or with profile=desktop', () => {
    expect(profileOf({ kind: 'web', userAgent: WINDOWS_WEBVIEW, search: '?e2e=1&profile=mobile' })).toBe('mobile');
    expect(profileOf({ kind: 'web', userAgent: WINDOWS_WEBVIEW, search: '?e2e=1&scale=0.02&profile=mobile' })).toBe('mobile');
    expect(profileOf({ kind: 'web', userAgent: WINDOWS_WEBVIEW, search: '?e2e=1' })).toBe('desktop');
    expect(profileOf({ kind: 'web', userAgent: WINDOWS_WEBVIEW, search: '' })).toBe('desktop');
    expect(profileOf({ kind: 'web', userAgent: WINDOWS_WEBVIEW, search: '?e2e=1&profile=desktop' })).toBe('desktop');
  });

  it('a browser on an Android phone without the parameter: the laptop (the web preview is not the phone app)', () => {
    expect(profileOf({ kind: 'web', userAgent: ANDROID_WEBVIEW, search: '' })).toBe('desktop');
    expect(profileOf({ kind: 'web', userAgent: ANDROID_WEBVIEW, search: '?e2e=1' })).toBe('desktop');
  });

  it('a word that only contains «Android» is not the system', () => {
    expect(profileOf({ kind: 'tauri', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) NotAndroidish/1.0', search: '' })).toBe('desktop');
  });
});
