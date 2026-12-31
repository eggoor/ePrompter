import type { KbaseApi } from '../shared/ipc';

declare global {
  interface Window {
    kbase: KbaseApi;
  }
}
