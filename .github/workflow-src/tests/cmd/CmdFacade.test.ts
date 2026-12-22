import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockPullsGet = vi.fn();
const mockReposGetCollaboratorPermissionLevel = vi.fn();

vi.mock('@octokit/rest', () => {
  class MockOctokit {
    rest = {
      pulls: { get: mockPullsGet },
      repos: { getCollaboratorPermissionLevel: mockReposGetCollaboratorPermissionLevel },
    };
  }
  return { Octokit: MockOctokit };
});

import { CmdFacade } from '../../src/scripts/cmd/CmdFacade';

describe('CmdFacade', () => {
  beforeEach(() => {
    mockPullsGet.mockReset();
    mockReposGetCollaboratorPermissionLevel.mockReset();
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  afterEach(() => {
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  it('parseCommand trích xuất lệnh từ body', () => {
    const facade = new CmdFacade({ githubRepository: 'my/repo' });
    expect(facade.parseCommand('/PR 123 ghi_danh')).toBe('/pr 123 ghi_danh');
    expect(facade.parseCommand('plain text')).toBeNull();
  });

  it('chooseArgs và combineArgs ghép args bằng khoảng trắng', () => {
    const facade = new CmdFacade({ githubRepository: 'my/repo' });
    expect(facade.chooseArgs('pr', ['123', 'ghi_danh'])).toBe('123 ghi_danh');
    expect(facade.combineArgs('pr', ['123', 'ghi_danh'])).toBe('123 ghi_danh');
  });

  it('authorPermission chuyển quyền qua PermissionChecker', async () => {
    mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'write' },
    });
    const facade = new CmdFacade({ githubRepository: 'my/repo' });
    expect(await facade.authorPermission('alice')).toBe('write');
  });

  it('isForkPr chuyển qua ForkChecker', async () => {
    mockPullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'other/repo' } } },
    });
    const facade = new CmdFacade({ githubRepository: 'my/repo' });
    expect(await facade.isForkPr(1)).toBe(true);
  });

  it('ném lỗi nếu thiếu GITHUB_REPOSITORY', () => {
    expect(() => new CmdFacade()).toThrow('GITHUB_REPOSITORY chưa được thiết lập');
  });

  it('vi.mock không bị dính trạng thái giữa các test', async () => {
    mockReposGetCollaboratorPermissionLevel.mockResolvedValueOnce({
      data: { permission: 'admin' },
    });
    const facade = new CmdFacade({ githubRepository: 'my/repo' });
    expect(await facade.authorPermission('a')).toBe('admin');
    mockReposGetCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'read' },
    });
    expect(await facade.isWriteUser('b')).toBe(false);
  });
});
