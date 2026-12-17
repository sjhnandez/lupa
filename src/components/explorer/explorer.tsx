'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import { ExplorerView, type ExplorerProps } from './explorer-view';

/** The explorer, with the answers it has already loaded. */
export function Explorer(props: ExplorerProps) {
  const [client] = useState(
    () =>
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <ExplorerView {...props} />
    </QueryClientProvider>
  );
}
