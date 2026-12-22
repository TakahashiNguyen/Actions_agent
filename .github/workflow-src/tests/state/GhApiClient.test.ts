import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GhApiClient } from '../../src/scripts/state/GhApiClient';

vi.mock('@octokit/rest', async () => {
  const actual = await vi.importActual('@octokit/rest');
  return actual;
});

describe('GhApiClient (mock GitHub API via @octokit/fixtures + nock)', () => {
  let client: GhApiClient;

  beforeEach(() => {
    client = new GhApiClient({ auth: 'test-token' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws on invalid repository format', async () => {
    await expect(client.listComments('invalid', 1)).rejects.toThrow(
      'repository không hợp lệ',
    );
    await expect(client.listComments('a/b/c', 1)).rejects.toThrow(
      'repository không hợp lệ',
    );
    await expect(client.listLabels('invalid', 1)).rejects.toThrow(
      'repository không hợp lệ',
    );
    await expect(client.listPulls('invalid', 1)).rejects.toThrow(
      'repository không hợp lệ',
    );
  });

  it('has all required methods', () => {
    expect(typeof client.listComments).toBe('function');
    expect(typeof client.listLabels).toBe('function');
    expect(typeof client.listPulls).toBe('function');
    expect(typeof client.createComment).toBe('function');
    expect(typeof client.updateComment).toBe('function');
    expect(typeof client.prHeadRepo).toBe('function');
  });
});
