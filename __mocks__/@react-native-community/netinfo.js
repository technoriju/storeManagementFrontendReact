// Web version: the browser tells whether it is online
const currentState = () => {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  return {
    type: online ? 'wifi' : 'none',
    isConnected: online,
    isInternetReachable: online,
    details: { isConnectionExpensive: false },
  };
};

const NetInfo = {
  fetch: async () => currentState(),
  addEventListener: (listener) => {
    const notify = () => listener(currentState());
    notify();
    if (typeof window === 'undefined' || !window.addEventListener) return () => {};
    window.addEventListener('online', notify);
    window.addEventListener('offline', notify);
    return () => {
      window.removeEventListener('online', notify);
      window.removeEventListener('offline', notify);
    };
  },
  useNetInfo: () => currentState(),
};

export default NetInfo;
export const useNetInfo = NetInfo.useNetInfo;
export const fetch = NetInfo.fetch;
export const addEventListener = NetInfo.addEventListener;
