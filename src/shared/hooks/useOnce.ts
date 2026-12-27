import { useRef } from 'react';

const DOUBLE_CLICK_MS = 300;

/**
 * A very fast double click saved a record twice. The second call does nothing while the returned
 * promise runs, or for the time of a double click when the action returns none.
 */
export const useOnce = <A extends any[]>(action?: (...args: A) => any) => {
  const running = useRef(false);
  return (...args: A) => {
    if (running.current) return undefined;
    running.current = true;
    const done = () => {
      running.current = false;
    };
    let result: any;
    try {
      result = action?.(...args);
    } finally {
      if (typeof result?.then === 'function') result.then(done, done);
      else setTimeout(done, DOUBLE_CLICK_MS);
    }
    return result;
  };
};
