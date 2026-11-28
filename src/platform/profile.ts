import type { Profile } from '../engine/types';
import type { Platform } from '.';

/** The system WebView of Android writes this word in its agent string; the app sets no agent of its own. */
const ANDROID = /\bAndroid\b/;

/**
 * The device of this start (phone spec §3.1, decision M-R18): the Tauri app is the phone when its WebView is Android's; a
 * browser (the preview, the e2e) is the phone only with `profile=mobile` in the address. Read once, by getPlatform: no
 * plugin and no build flag, so one build serves both.
 */
export function profileOf(host: { kind: Platform['kind']; userAgent: string; search: string }): Profile {
  if (host.kind === 'tauri') return ANDROID.test(host.userAgent) ? 'mobile' : 'desktop';
  return new URLSearchParams(host.search).get('profile') === 'mobile' ? 'mobile' : 'desktop';
}
