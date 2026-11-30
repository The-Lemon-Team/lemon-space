// Временно переключено на локальный бэкенд Lemon Space (127.0.0.1:4320)
const isBrowser = typeof window !== 'undefined';
const port = isBrowser ? window.location.port : '';
const useDevProxy = isBrowser && port === '4321';

export const environment = {
  backendMode: 'LOCAL' as const,
  localBackendTarget: 'http://127.0.0.1:4320',
  apiBaseUrl: useDevProxy ? '/api/space' : 'http://127.0.0.1:4320/api/space',
};
