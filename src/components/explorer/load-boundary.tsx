'use client';

import { Component, Suspense, type ReactNode } from 'react';

import { PanelStatus } from './filter-menu';

/**
 * Around a part of the page whose file loads on demand. While it loads, or if it can't, as in a tab left
 * open over a new deployment, only this part says so: without a boundary React would hide or drop the
 * whole page. Give it a new key to try again.
 */
export class LoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <PanelStatus failed />
    ) : (
      <Suspense fallback={<PanelStatus failed={false} />}>{this.props.children}</Suspense>
    );
  }
}
