import { describe, expect, it } from 'vitest';

import {
  parsePage,
  previewsOf,
  removeAll,
  type Deployment,
  type Removal,
} from './preview-cleanup-lib.ts';

const deployment = (uid: string, branch: string | undefined, target: string | null = null) => ({
  uid,
  branch,
  target,
});

describe('previewsOf', () => {
  const all: Deployment[] = [
    deployment('a', 'm3/retro'),
    deployment('b', 'm3/retro', 'preview'),
    deployment('c', 'm3/retro', 'production'),
    deployment('d', 'm3/retro-2'),
    deployment('e', 'main', 'production'),
    deployment('f', 'main'),
    deployment('g', undefined),
  ];

  it("gives the branch's previews, whatever their state", () => {
    expect(previewsOf(all, 'm3/retro')).toEqual(['a', 'b']);
  });

  it('never gives a production deployment, even on the same branch', () => {
    expect(previewsOf(all, 'm3/retro')).not.toContain('c');
  });

  it('never gives anything for main, or for a branch with no name', () => {
    expect(previewsOf(all, 'main')).toEqual([]);
    expect(previewsOf(all, '')).toEqual([]);
  });

  it('matches the whole name, not a prefix', () => {
    expect(previewsOf(all, 'm3/retro-2')).toEqual(['d']);
  });
});

describe('parsePage', () => {
  it("reads each deployment's id, target and branch, and the next page", () => {
    expect(
      parsePage({
        deployments: [
          { uid: 'dpl_1', target: 'production', meta: { githubCommitRef: 'main' } },
          { uid: 'dpl_2', target: null, meta: {} },
          { uid: 'dpl_3' },
        ],
        pagination: { count: 3, next: 1766030000000, prev: null },
      }),
    ).toEqual({
      deployments: [
        { uid: 'dpl_1', target: 'production', branch: 'main' },
        { uid: 'dpl_2', target: null, branch: undefined },
        { uid: 'dpl_3', target: null, branch: undefined },
      ],
      next: 1766030000000,
    });
  });

  it('has no next page when Vercel gives none', () => {
    expect(parsePage({ deployments: [], pagination: { next: null } }).next).toBeNull();
    expect(parsePage({ deployments: [] }).next).toBeNull();
  });

  it('refuses an answer that is not a list of deployments with ids', () => {
    expect(() => parsePage({ error: { code: 'forbidden' } })).toThrow('without a list');
    expect(() => parsePage({ deployments: [{ target: 'preview' }] })).toThrow('without an id');
  });
});

describe('removeAll', () => {
  it('tries every id after one fails, and counts one already gone as done', async () => {
    const outcomes: Record<string, Removal> = { a: { failed: '429' }, b: 'gone', c: 'removed' };
    const tried: string[] = [];
    const result = await removeAll(['a', 'b', 'c'], (id) => {
      tried.push(id);
      return Promise.resolve(outcomes[id] ?? 'removed');
    });
    expect(tried).toEqual(['a', 'b', 'c']);
    expect(result).toEqual({ removed: 1, gone: 1, failed: ['a (429)'] });
  });

  it('goes on after a request that throws, such as a timeout', async () => {
    const result = await removeAll(['a', 'b'], (id) =>
      id === 'a'
        ? Promise.reject(new DOMException('slow', 'TimeoutError'))
        : Promise.resolve('removed'),
    );
    expect(result).toEqual({ removed: 1, gone: 0, failed: ['a (TimeoutError)'] });
  });
});
