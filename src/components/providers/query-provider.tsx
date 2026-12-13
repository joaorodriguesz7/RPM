'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ApiErrorEnvelope } from '@/shared/errors';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;

  constructor(message: string, status: number, code?: string, requestId?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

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

export async function fetchApiJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    if (isApiErrorEnvelope(parsed)) {
      throw new ApiClientError(
        parsed.error.message,
        response.status,
        parsed.error.code,
        parsed.error.requestId,
      );
    }
    throw new ApiClientError(
      `Falha ao consultar dados do servidor (HTTP ${response.status}).`,
      response.status,
    );
  }

  return parsed as T;
}

export function createRpmQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState<QueryClient>(() => createRpmQueryClient());
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
