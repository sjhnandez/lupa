'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { useState } from 'react';

import { ExplorerView, type ExplorerProps } from './explorer-view';

/** The explorer with what it needs around it: the answers already loaded, and the URL. */
export function Explorer(props: ExplorerProps) {
  const [client] = useState(
    () =>
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  return (
    <NuqsAdapter>
      <QueryClientProvider client={client}>
        <ExplorerView {...props} />
      </QueryClientProvider>
    </NuqsAdapter>
  );
}
