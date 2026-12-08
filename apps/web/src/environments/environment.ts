const isBrowser = typeof window !== 'undefined';
const port = isBrowser ? window.location.port : '';
const useDevProxy = isBrowser && (port === '4240' || port === '4321' || port === '80' || port === '');

export const environment = {
  backendMode: 'LOCAL' as const,
  localBackendTarget: 'http://127.0.0.1:3040',
  apiBaseUrl: useDevProxy ? '/api/space' : 'http://127.0.0.1:3040/api/space',
  upstreamUrls: {
    economyWeb: isBrowser ? `http://${window.location.hostname}:4220` : 'http://localhost:4220',
    tasksWeb: isBrowser ? `http://${window.location.hostname}:4230` : 'http://localhost:4230',
    universeWeb: isBrowser ? `http://${window.location.hostname}:4210` : 'http://localhost:4210',
    heroesWeb: isBrowser ? `http://${window.location.hostname}:4250` : 'http://localhost:4250',
  },
};
