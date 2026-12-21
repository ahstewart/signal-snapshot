/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEBUG_DB?: string;
  readonly VITE_DEBUG_AWARDS?: string;
  /** Public URL of the deployed site, with a trailing slash (default set in vite.config.ts). */
  readonly VITE_SITE_URL?: string;
}

/** True only in local builds (npm start, build:local). The public site has no Wrapped builder. */
declare const __WRAPPED_BUILDER__: boolean;
