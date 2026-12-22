import { screen } from '@testing-library/react';
import { lazy } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithIntl } from '../../../test/render';

import { LoadBoundary } from './load-boundary';

/** A part whose file never arrives, and one whose file is gone, as after a new deployment. */
const Waiting = lazy(() => new Promise<never>(() => undefined));
const Gone = lazy(() => Promise.reject(new Error('Failed to load chunk')));

describe('LoadBoundary', () => {
  it('says that its part is loading, unless told to keep quiet', () => {
    const { unmount } = renderWithIntl(
      <LoadBoundary>
        <Waiting />
      </LoadBoundary>,
    );
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    unmount();

    const { container } = renderWithIntl(
      <LoadBoundary whileLoading={null}>
        <Waiting />
      </LoadBoundary>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('offers to reload when its file is gone, and leaves the rest of the page', async () => {
    // React reports the error it caught to the console.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithIntl(
      <>
        <p>The rest</p>
        <LoadBoundary whileLoading={null}>
          <Gone />
        </LoadBoundary>
      </>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This part didn't load. Lupa may have been updated.",
    );
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
    expect(screen.getByText('The rest')).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
