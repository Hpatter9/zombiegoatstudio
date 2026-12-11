import type { StudioApi } from '@shared/api';

declare global {
  /** The app's version from package.json, put in at build time. */
  const __APP_VERSION__: string;
  interface Window {
    studio: StudioApi;
  }
}
export {};
