'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';

type Render = (query: URLSearchParams) => ReactNode;

/**
 * Renders with the page's query. Static pages don't know it on the server, so there the same
 * content renders with an empty query first, inside the Suspense boundary that Next.js asks for.
 */
export function WithQuery({ children }: { children: Render }) {
  return (
    <Suspense fallback={children(new URLSearchParams())}>
      <Query>{children}</Query>
    </Suspense>
  );
}

function Query({ children }: { children: Render }) {
  return children(new URLSearchParams(useSearchParams()));
}
