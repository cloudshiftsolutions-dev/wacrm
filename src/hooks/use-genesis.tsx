'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import { genesis, GenesisError, genesisSession, SESSION_ENDED_EVENT } from '@/lib/genesis/client';
import type { Me } from '@/lib/genesis/types';

export type GenesisPermission =
  | 'oms:read'
  | 'oms:write'
  | 'oms:users'
  | 'oms:chats'
  | 'oms:stock'
  | 'oms:prices'
  | 'oms:invoices'
  | 'oms:payments';

type Status = 'loading' | 'signed-out' | 'not-configured' | 'error' | 'ready';

type GenesisContextValue = {
  status: Status;
  me: Me | null;
  error: string | null;
  can: (permission: GenesisPermission) => boolean;
  signIn: (email: string, password: string, business?: string) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
};

const GenesisContext = createContext<GenesisContextValue | null>(null);

export function GenesisProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: Status; me: Me | null; error: string | null }>({
    status: 'loading',
    me: null,
    error: null,
  });

  const load = useCallback(async () => {
    try {
      const me = await genesisSession<Me>('GET');
      setState({ status: 'ready', me, error: null });
    } catch (err) {
      const code = err instanceof GenesisError ? err.code : null;
      const status: Status =
        code === 'not_configured'
          ? 'not-configured'
          : code === 'genesis_session' || code === 'genesis_no_staff'
            ? 'signed-out'
            : 'error';
      // Kept for the sign-in form only when it explains why CRM sign-in didn't work.
      const message = err instanceof Error ? err.message : null;
      setState({
        status,
        me: null,
        error: status === 'signed-out' && code !== 'genesis_no_staff' ? null : message,
      });
    }
  }, []);

  useEffect(() => {
    // Reads the session from the server; state is set when it answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const ended = () => setState({ status: 'signed-out', me: null, error: null });
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, ended);
  }, [load]);

  const value = useMemo<GenesisContextValue>(
    () => ({
      ...state,
      can: (permission) => !!state.me?.permissions.includes(permission),
      signIn: async (email, password, business) => {
        await genesisSession('POST', { email, password, business });
        await load();
      },
      signOut: async () => {
        await genesisSession('DELETE');
        setState({ status: 'signed-out', me: null, error: null });
      },
      retry: () => {
        setState({ status: 'loading', me: null, error: null });
        void load();
      },
    }),
    [state, load]
  );
  return <GenesisContext.Provider value={value}>{children}</GenesisContext.Provider>;
}

export function useGenesis(): GenesisContextValue {
  const ctx = useContext(GenesisContext);
  if (!ctx) throw new Error('useGenesis must be used inside GenesisProvider');
  return ctx;
}

/**
 * Load something from Genesis. While a new path loads, the previous result
 * stays in `data` and `loading` is true, so lists don't flash empty.
 */
export function useGenesisQuery<T>(
  path: string | null,
  options: { body?: string; refreshMs?: number } = {}
) {
  const { body, refreshMs } = options;
  const key = path === null ? null : `${path}|${body ?? ''}`;
  const [result, setResult] = useState<{ key: string; data: T | null; error: string | null }>({
    key: '',
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (path === null || key === null) return;
    const controller = new AbortController();
    genesis<T>(path, {
      signal: controller.signal,
      ...(body === undefined ? {} : { method: 'POST', body: JSON.parse(body) }),
    }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ key, data, error: null });
      },
      (err: Error) => {
        if (!controller.signal.aborted) {
          setResult((old) => ({ key, data: old.data, error: err.message }));
        }
      }
    );
    return () => controller.abort();
  }, [path, body, key, version]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs, reload]);

  return {
    data: result.data,
    error: result.key === key ? result.error : null,
    loading: key !== null && result.key !== key,
    reload,
  };
}

/** Run a change once at a time, showing Genesis's own message if it fails. */
export function useGenesisAction() {
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const run = useCallback(async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await action();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  return { run, pending };
}
