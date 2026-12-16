// Ambient declarations for the browser build: globals Vite substitutes, browser extras the DOM typings lack,
// and module aliases from vite.config.js.

/** Build flags substituted by vite.config.js `define` (see src/flags.js). */
declare const __MULTIPLAYER__: boolean;
declare const __ONLINE__: boolean;
declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

interface Window {
  /** Safari < 14.1 */
  webkitAudioContext?: typeof AudioContext;
  /** Debug handle for automated testing (src/main.js). */
  __game?: Record<string, any>;
}

interface Navigator {
  /** iOS Safari: true when started from the home screen. */
  standalone?: boolean;
}

interface DeviceOrientationEventStatic {
  /** iOS Safari 13+: motion sensors need an explicit permission. */
  requestPermission?: () => Promise<'granted' | 'denied'>;
}
declare var DeviceOrientationEvent: {
  prototype: DeviceOrientationEvent;
  new (type: string, eventInitDict?: DeviceOrientationEventInit): DeviceOrientationEvent;
} & DeviceOrientationEventStatic;

/** vite.config.js alias: three.js's classic build (WebGLRenderer), used only by core/carthumbs.js. */
interface ImportMetaEnv {
  /** Multiplayer relay base URL, e.g. https://toyz-race-relay.example.workers.dev. Unset: same origin. */
  readonly VITE_RELAY_URL?: string;
}

declare module 'three-webgl' {
  export * from 'three';
}
