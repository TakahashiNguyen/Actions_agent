import type * as OctokitRest from '@octokit/rest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GhApiClient } from '../../src/scripts/state/GhApiClient';

const holder = vi.hoisted(() => ({
  request: vi.fn(),
  rest: {
    issues: {
      listComments: vi.fn(async () => ({ data: [{ id: 1, body: 'c' }] })),
      listLabelsOnIssue: vi.fn(async () => ({
        data: [{ name: 'a' }, { name: 'b' }],
      })),
      createComment: vi.fn(async () => ({})),
      updateComment: vi.fn(async () => ({})),
    },
    pulls: {
      get: vi.fn(async () => ({
        data: { head: { repo: { full_name: 'owner/repo' } } },
      })),
    },
  },
}));

vi.mock('@octokit/rest', async () => {
  const actual = await vi.importActual<typeof OctokitRest>('@octokit/rest');
  return {
    ...actual,
    Octokit: class {
      request = holder.request;
      rest = holder.rest;
    },
  };
});

describe('GhApiClient', () => {
  let client: GhApiClient;

  beforeEach(() => {
    vi.clearAllMocks();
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
    await expect(client.createComment('invalid', 1, 'x')).rejects.toThrow(
      'repository không hợp lệ',
    );
    await expect(client.updateComment('invalid', 1, 'x')).rejects.toThrow(
      'repository không hợp lệ',
    );
    await expect(client.prHeadRepo('invalid', 1)).rejects.toThrow(
      'repository không hợp lệ',
    );
  });

  it('listComments trả dữ liệu comments', async () => {
    const result = await client.listComments('owner/repo', 1);
    const parsed = JSON.parse(result);
    expect(Array.isArray(parsed)).toBe(true);
    expect(holder.rest.issues.listComments).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 1,
      per_page: 100,
    });
  });

  it('listLabels trả chuỗi label nối nhau', async () => {
    const result = await client.listLabels('owner/repo', 1);
    expect(result).toBe('a\nb');
    expect(holder.rest.issues.listLabelsOnIssue).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 1,
      per_page: 100,
    });
  });

  it('listPulls trả mảng pulls', async () => {
    holder.request.mockResolvedValueOnce({
      data: [{ number: 3, head: { ref: 'feature/a' } }],
    });
    const result = await client.listPulls('owner/repo', 1);
    const parsed = JSON.parse(result);
    expect(parsed).toEqual([
      {
        id: 3,
        branch: 'feature/a',
        status: 'open',
        gate: 'pending',
        rounds: 0,
      },
    ]);
    expect(holder.request).toHaveBeenCalledWith(
      'GET /repos/{owner}/{repo}/issues/{issue_number}/pulls',
      { owner: 'owner', repo: 'repo', issue_number: 1, per_page: 100 },
    );
  });

  it('createComment gọi issues.createComment', async () => {
    await client.createComment('owner/repo', 1, 'body');
    expect(holder.rest.issues.createComment).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      issue_number: 1,
      body: 'body',
    });
  });

  it('updateComment gọi issues.updateComment', async () => {
    await client.updateComment('owner/repo', 5, 'body');
    expect(holder.rest.issues.updateComment).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      comment_id: 5,
      body: 'body',
    });
  });

  it('prHeadRepo trả full_name của head repo', async () => {
    const result = await client.prHeadRepo('owner/repo', 3);
    expect(result).toBe('owner/repo');
    expect(holder.rest.pulls.get).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      pull_number: 3,
    });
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
