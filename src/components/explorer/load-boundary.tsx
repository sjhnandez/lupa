'use client';

import { Component, Suspense, type ReactNode } from 'react';

import { PanelStatus } from './filter-menu';

/**
 * Around a part of the page whose file loads on demand. While it loads, or if it can't, as in a tab left
 * open over a new deployment, only this part says so: without a boundary React would hide or drop the
 * whole page. React keeps a file's failure for as long as the page is open, so it offers to reload, which
 * loses nothing: the URL holds the view.
 */
export class LoadBoundary extends Component<
  {
    children: ReactNode;
    /** What shows while the file loads. By default, that it is loading. */
    whileLoading?: ReactNode;
  },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <PanelStatus failed />
    ) : (
      <Suspense
        fallback={
          this.props.whileLoading === undefined ? (
            <PanelStatus failed={false} />
          ) : (
            this.props.whileLoading
          )
        }
      >
        {this.props.children}
      </Suspense>
    );
  }
}
