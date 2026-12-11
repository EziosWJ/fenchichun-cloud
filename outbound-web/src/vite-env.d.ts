/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WEB_ENTRY_KEY?: string;
  readonly VITE_API_PROXY_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
