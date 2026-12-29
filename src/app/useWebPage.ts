import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePOSStore } from '../features/pos/store/posStore';

const isWeb = Platform.OS === 'web';

/** The page named in the address bar (#/suppliers), '' when there is none */
export const pageInAddress = (): string =>
  isWeb ? decodeURIComponent(window.location.hash.replace(/^#\/?/, '')) : '';

/** Browser only: F5 stays on the page, Back returns to the page before, and unsaved work is asked for. */
export const useWebPage = (page: string, openPage: (page: string) => void) => {
  const open = useRef(openPage);
  open.current = openPage;

  useEffect(() => {
    if (!isWeb || pageInAddress() === page) return;
    // The first page replaces the address without a page, so that Back does not stop there
    window.history[pageInAddress() ? 'pushState' : 'replaceState'](null, '', `#/${page}`);
  }, [page]);

  useEffect(() => {
    if (!isWeb) return undefined;
    const typed = new Set<Element>();
    const onInput = (e: Event) => {
      const field = e.target as Element;
      if (field.closest?.('[aria-modal="true"], #product-form')) typed.add(field);
    };
    const onBack = () => open.current(pageInAddress() || 'dashboard');
    const onLeave = (e: BeforeUnloadEvent) => {
      // A saved form is closed, so its fields are gone
      const unsaved = [...typed].some((field) => field.isConnected && (field as HTMLInputElement).value);
      if (unsaved || usePOSStore.getState().cart.length > 0) e.preventDefault();
    };
    document.addEventListener('input', onInput, true);
    window.addEventListener('popstate', onBack);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('input', onInput, true);
      window.removeEventListener('popstate', onBack);
      window.removeEventListener('beforeunload', onLeave);
      // Logged out: the next user starts on the first page
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    };
  }, []);
};
