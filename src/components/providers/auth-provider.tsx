'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuthProvidersStatus,
  AuthSessionResponse,
  AuthUser,
  FavoriteMutationResponse,
  FavoritesListResponse,
} from '@/shared/api-contracts';
import type { ApiErrorEnvelope } from '@/shared/errors';
import { ApiClientError } from '@/components/providers/query-provider';
import { useToast } from '@/components/ui/toast';
import { AuthDialog, type AuthDialogTab } from '@/components/domain/auth-dialog';

function isApiErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) {
    return false;
  }
  const errorPart = (payload as { error: unknown }).error;
  return (
    typeof errorPart === 'object' &&
    errorPart !== null &&
    'message' in errorPart &&
    typeof (errorPart as { message: unknown }).message === 'string'
  );
}

/**
 * Authenticated same-origin mutation helper enforcing the RPM CSRF header (`X-Requested-With: RPM`).
 */
export async function mutateApiJson<T>(
  url: string,
  options: {
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  },
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'RPM',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    method: options.method,
    credentials: 'same-origin',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    if (isApiErrorEnvelope(parsed)) {
      const firstFieldMsg = parsed.error.fieldErrors?.[0]?.message;
      throw new ApiClientError(
        firstFieldMsg ? `${parsed.error.message} ${firstFieldMsg}` : parsed.error.message,
        response.status,
        parsed.error.code,
        parsed.error.requestId,
      );
    }
    throw new ApiClientError(
      `Falha ao processar solicitação no servidor (HTTP ${response.status}).`,
      response.status,
    );
  }

  return parsed as T;
}

export interface AuthContextValue {
  user: AuthUser | null;
  authenticated: boolean;
  isLoading: boolean;
  providers: AuthProvidersStatus;
  databaseState: 'ready' | 'not_configured';
  authDialogOpen: boolean;
  authDialogTab: AuthDialogTab;
  favoriteVersionIds: ReadonlySet<string>;
  togglingFavoriteId: string | null;
  toggleFavorite: (versionId: string) => Promise<void>;
  openAuthDialog: (tab?: AuthDialogTab) => void;
  closeAuthDialog: () => void;
  refreshSession: () => Promise<void>;
  clearLocalAccountCache: () => void;
  signIn: (input: { email: string; password: string }) => Promise<void>;
  register: (input: { name?: string; email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
}

const EMPTY_FAVORITES_SET: ReadonlySet<string> = new Set<string>();

const DEFAULT_VISITOR_SESSION: AuthSessionResponse['data'] = {
  authenticated: false,
  user: null,
  providers: { credentials: true, google: false },
  databaseState: 'ready',
};

const DEFAULT_VISITOR_CONTEXT: AuthContextValue = {
  user: null,
  authenticated: false,
  isLoading: false,
  providers: { credentials: true, google: false },
  databaseState: 'ready',
  authDialogOpen: false,
  authDialogTab: 'login',
  favoriteVersionIds: EMPTY_FAVORITES_SET,
  togglingFavoriteId: null,
  toggleFavorite: async () => undefined,
  openAuthDialog: () => undefined,
  closeAuthDialog: () => undefined,
  refreshSession: async () => undefined,
  clearLocalAccountCache: () => undefined,
  signIn: async () => {
    throw new Error('Autenticação indisponível fora do AuthProvider.');
  },
  register: async () => {
    throw new Error('Cadastro indisponível fora do AuthProvider.');
  },
  signOut: async () => undefined,
};

const AuthContext = createContext<AuthContextValue>(DEFAULT_VISITOR_CONTEXT);

async function fetchAuthSession(signal?: AbortSignal): Promise<AuthSessionResponse['data']> {
  try {
    const response = await fetch('/api/v1/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });

    if (!response.ok) {
      return DEFAULT_VISITOR_SESSION;
    }

    const payload = (await response.json()) as Partial<AuthSessionResponse>;
    if (!payload || typeof payload !== 'object' || !payload.data) {
      return DEFAULT_VISITOR_SESSION;
    }

    return {
      authenticated: Boolean(payload.data.authenticated && payload.data.user),
      user: payload.data.user ?? null,
      providers: payload.data.providers ?? { credentials: true, google: false },
      databaseState: payload.data.databaseState ?? 'ready',
    };
  } catch {
    return DEFAULT_VISITOR_SESSION;
  }
}

async function fetchUserFavorites(signal?: AbortSignal): Promise<FavoritesListResponse | null> {
  const response = await fetch('/api/v1/me/favorites', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json().catch(() => null)) as FavoritesListResponse | null;
  return payload && typeof payload === 'object' && payload.data ? payload : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authDialogTab, setAuthDialogTab] = useState<AuthDialogTab>('login');
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['auth', 'session'],
    queryFn: ({ signal }) => fetchAuthSession(signal),
    staleTime: 60_000,
    retry: false,
  });

  const sessionData = sessionQuery.data ?? DEFAULT_VISITOR_SESSION;

  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    enabled: sessionData.authenticated,
    queryFn: ({ signal }) => fetchUserFavorites(signal),
    staleTime: 60_000,
    retry: false,
  });

  const favoriteVersionIds = useMemo<ReadonlySet<string>>(() => {
    if (!sessionData.authenticated) return EMPTY_FAVORITES_SET;
    const items = favoritesQuery.data?.data?.items;
    if (!items || items.length === 0) return EMPTY_FAVORITES_SET;
    return new Set(items.map((item) => item.versionId));
  }, [favoritesQuery.data?.data?.items, sessionData.authenticated]);

  const openAuthDialog = useCallback((tab: AuthDialogTab = 'login') => {
    setAuthDialogTab(tab);
    setAuthDialogOpen(true);
  }, []);

  const closeAuthDialog = useCallback(() => {
    setAuthDialogOpen(false);
  }, []);

  const refreshSession = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'session'] });
  }, [queryClient]);

  const toggleFavorite = useCallback(
    async (versionId: string) => {
      if (!sessionData.authenticated) {
        openAuthDialog('login');
        return;
      }
      if (!versionId || togglingFavoriteId === versionId) {
        return;
      }

      const isCurrentlyFavorited = favoriteVersionIds.has(versionId);
      setTogglingFavoriteId(versionId);

      try {
        if (isCurrentlyFavorited) {
          await mutateApiJson<FavoriteMutationResponse>(
            `/api/v1/me/favorites/${encodeURIComponent(versionId)}`,
            { method: 'DELETE' },
          );
          notify({
            title: 'Removido dos favoritos',
            tone: 'neutral',
          });
        } else {
          await mutateApiJson<FavoriteMutationResponse>('/api/v1/me/favorites', {
            method: 'POST',
            body: { versionId },
          });
          notify({
            title: 'Salvo nos favoritos',
            description: 'Versão sincronizada com sua conta.',
            tone: 'success',
          });
        }

        await queryClient.invalidateQueries({ queryKey: ['favorites'] });
      } catch (error: unknown) {
        notify({
          title: isCurrentlyFavorited
            ? 'Não foi possível remover dos favoritos'
            : 'Não foi possível salvar nos favoritos',
          description: error instanceof Error ? error.message : undefined,
          tone: 'error',
        });
      } finally {
        setTogglingFavoriteId((current) => (current === versionId ? null : current));
      }
    },
    [
      favoriteVersionIds,
      notify,
      openAuthDialog,
      queryClient,
      sessionData.authenticated,
      togglingFavoriteId,
    ],
  );

  const signIn = useCallback(
    async (input: { email: string; password: string }) => {
      const response = await mutateApiJson<AuthSessionResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: input,
      });

      queryClient.setQueryData(['auth', 'session'], response.data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['garage'] }),
        queryClient.invalidateQueries({ queryKey: ['saved-comparisons'] }),
        queryClient.invalidateQueries({ queryKey: ['saved-simulations'] }),
      ]);

      notify({
        title: 'Sessão iniciada',
        description: response.data.user?.name
          ? `Bem-vindo(a), ${response.data.user.name}.`
          : 'Sua conta e garagem pessoal estão ativas.',
        tone: 'success',
      });
    },
    [notify, queryClient],
  );

  const register = useCallback(
    async (input: { name?: string; email: string; password: string }) => {
      const response = await mutateApiJson<AuthSessionResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: input,
      });

      queryClient.setQueryData(['auth', 'session'], response.data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['garage'] }),
        queryClient.invalidateQueries({ queryKey: ['saved-comparisons'] }),
        queryClient.invalidateQueries({ queryKey: ['saved-simulations'] }),
      ]);

      notify({
        title: 'Conta criada com sucesso',
        description: 'Você já pode favoritar versões e gerenciar sua garagem pessoal.',
        tone: 'success',
      });
    },
    [notify, queryClient],
  );

  const clearLocalAccountCache = useCallback(() => {
    queryClient.setQueryData(['auth', 'session'], {
      authenticated: false,
      user: null,
      providers: sessionData.providers,
      databaseState: sessionData.databaseState,
    } satisfies AuthSessionResponse['data']);
    queryClient.removeQueries({ queryKey: ['favorites'] });
    queryClient.removeQueries({ queryKey: ['garage'] });
    queryClient.removeQueries({ queryKey: ['saved-comparisons'] });
    queryClient.removeQueries({ queryKey: ['saved-simulations'] });
  }, [queryClient, sessionData.databaseState, sessionData.providers]);

  const signOut = useCallback(async () => {
    try {
      await mutateApiJson<{ data: { loggedOut: boolean } }>('/api/v1/auth/logout', {
        method: 'POST',
      });
    } finally {
      clearLocalAccountCache();
      notify({
        title: 'Sessão encerrada',
        description: 'Você voltou ao modo visitante.',
        tone: 'neutral',
      });
    }
  }, [clearLocalAccountCache, notify]);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user: sessionData.user,
      authenticated: sessionData.authenticated,
      isLoading: sessionQuery.isLoading,
      providers: sessionData.providers,
      databaseState: sessionData.databaseState,
      authDialogOpen,
      authDialogTab,
      favoriteVersionIds,
      togglingFavoriteId,
      toggleFavorite,
      openAuthDialog,
      closeAuthDialog,
      refreshSession,
      clearLocalAccountCache,
      signIn,
      register,
      signOut,
    }),
    [
      authDialogOpen,
      authDialogTab,
      clearLocalAccountCache,
      closeAuthDialog,
      favoriteVersionIds,
      openAuthDialog,
      refreshSession,
      register,
      sessionData.authenticated,
      sessionData.databaseState,
      sessionData.providers,
      sessionData.user,
      sessionQuery.isLoading,
      signIn,
      signOut,
      toggleFavorite,
      togglingFavoriteId,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
      <AuthDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        activeTab={authDialogTab}
        onTabChange={setAuthDialogTab}
        providers={sessionData.providers}
        databaseState={sessionData.databaseState}
        onSignIn={signIn}
        onRegister={register}
      />
    </AuthContext.Provider>
  );
}

/**
 * Safe auth hook: returns a visitor context without throwing if rendered outside AuthProvider
 * (e.g., isolated component tests).
 */
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
