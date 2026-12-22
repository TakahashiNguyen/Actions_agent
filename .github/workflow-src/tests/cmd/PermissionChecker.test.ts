import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockReposGetCollaboratorPermissionLevel = vi.fn();

vi.mock('@octokit/rest', () => {
  class MockOctokit {
    rest = {
      repos: { getCollaboratorPermissionLevel: mockReposGetCollaboratorPermissionLevel },
    };
  }
  return { Octokit: MockOctokit };
});

import { PermissionChecker } from '../../src/scripts/cmd/PermissionChecker';

describe('PermissionChecker', () => {
  beforeEach(() => {
    mockReposGetCollaboratorPermissionLevel.mockReset();
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  afterEach(() => {
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  it('trả về quyền admin/maintain/write', async () => {
    mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'admin' },
    });
    const checker = new PermissionChecker({ githubRepository: 'my/repo' });
    expect(await checker.authorPermission('alice')).toBe('admin');
    expect(mockReposGetCollaboratorPermissionLevel).toHaveBeenCalledWith({
      owner: 'my',
      repo: 'repo',
      username: 'alice',
    });
  });

  it('isWriteUser true với admin/maintain/write', async () => {
    for (const perm of ['admin', 'maintain', 'write']) {
      mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
        data: { permission: perm },
      });
      const checker = new PermissionChecker({ githubRepository: 'my/repo' });
      expect(await checker.isWriteUser('bob')).toBe(true);
    }
  });

  it('isWriteUser false với read/triage', async () => {
    for (const perm of ['read', 'triage']) {
      mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
        data: { permission: perm },
      });
      const checker = new PermissionChecker({ githubRepository: 'my/repo' });
      expect(await checker.isWriteUser('bob')).toBe(false);
    }
  });

  it('đọc GITHUB_REPOSITORY từ env', async () => {
    mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'write' },
    });
    process.env.GITHUB_REPOSITORY = 'env/repo';
    const checker = new PermissionChecker();
    expect(await checker.isWriteUser('bob')).toBe(true);
  });

  it('ném lỗi nếu thiếu GITHUB_REPOSITORY', () => {
    expect(() => new PermissionChecker()).toThrow(
      'GITHUB_REPOSITORY chưa được thiết lập',
    );
  });

  it('ném lỗi khi repository không hợp lệ (gọi authorPermission)', async () => {
    const checker = new PermissionChecker({ githubRepository: 'invalid' });
    await expect(checker.authorPermission('alice')).rejects.toThrow(
      'repository không hợp lệ',
    );
  });

  it('ném lỗi nếu user rỗng', async () => {
    const checker = new PermissionChecker({ githubRepository: 'my/repo' });
    await expect(checker.authorPermission('')).rejects.toThrow();
  });

  it('ném lỗi khi Octokit ném', async () => {
    mockReposGetCollaboratorPermissionLevel.mockRejectedValue(new Error('404'));
    const checker = new PermissionChecker({ githubRepository: 'my/repo' });
    await expect(checker.authorPermission('alice')).rejects.toThrow('404');
  });
});
