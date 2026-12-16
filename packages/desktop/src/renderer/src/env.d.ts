/// <reference types="vite/client" />
import type { RelayDesktopApi } from '../../preload/index';

declare global {
  interface Window {
    relayApi: RelayDesktopApi;
  }
}
