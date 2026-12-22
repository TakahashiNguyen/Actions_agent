import { Octokit } from '@octokit/rest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PermissionChecker } from '../../src/scripts/commands/PermissionChecker';

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn(),
}));

const MockedOctokit = Octokit;

describe('PermissionChecker', () => {
  const origRepo = process.env.GITHUB_REPOSITORY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GITHUB_REPOSITORY;
  });

  afterEach(() => {
    if (origRepo === undefined) {
      delete process.env.GITHUB_REPOSITORY;
    } else {
      process.env.GITHUB_REPOSITORY = origRepo;
    }
  });

  it('ném lỗi nếu GITHUB_REPOSITORY chưa được thiết lập', () => {
    expect(() => new PermissionChecker()).toThrow(
      'GITHUB_REPOSITORY chưa được thiết lập',
    );
  });

  it('ném lỗi khi gọi authorPermission với repository không hợp lệ', async () => {
    const checker = new PermissionChecker({ githubRepository: 'not-a-repo' });
    await expect(checker.authorPermission('alice')).rejects.toThrow(
      'repository không hợp lệ',
    );
  });

  it('lấy repository từ env và trả về quyền từ GitHub API', async () => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    const getPerm = vi
      .fn()
      .mockResolvedValue({ data: { permission: 'write' } });
    MockedOctokit.mockImplementation(function () {
      this.rest = {
        repos: { getCollaboratorPermissionLevel: getPerm },
      };
    });

    const checker = new PermissionChecker({});
    const permission = await checker.authorPermission('alice');

    expect(permission).toBe('write');
    expect(getPerm).toHaveBeenCalledWith({
      owner: 'owner',
      repo: 'repo',
      username: 'alice',
    });
  });

  it.each([
    ['admin', true],
    ['maintain', true],
    ['write', true],
    ['read', false],
    ['triage', false],
  ])('isWriteUser(%s) = %s', async (permission, expected) => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    const getPerm = vi.fn().mockResolvedValue({ data: { permission } });
    MockedOctokit.mockImplementation(function () {
      this.rest = {
        repos: { getCollaboratorPermissionLevel: getPerm },
      };
    });

    const checker = new PermissionChecker({});
    expect(await checker.isWriteUser('alice')).toBe(expected);
  });

  it('ném lỗi khi API không trả về quyền', async () => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    const getPerm = vi.fn().mockResolvedValue({ data: {} });
    MockedOctokit.mockImplementation(function () {
      this.rest = {
        repos: { getCollaboratorPermissionLevel: getPerm },
      };
    });

    const checker = new PermissionChecker({});
    await expect(checker.authorPermission('alice')).rejects.toThrow(
      'không lấy được quyền',
    );
  });

  it('ném lỗi khi Octokit tự ném lỗi (network/API lỗi)', async () => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    const getPerm = vi.fn().mockRejectedValue(new Error('network error'));
    MockedOctokit.mockImplementation(function () {
      this.rest = {
        repos: { getCollaboratorPermissionLevel: getPerm },
      };
    });

    const checker = new PermissionChecker({});
    await expect(checker.authorPermission('alice')).rejects.toThrow(
      'network error',
    );
  });

  it('ném lỗi khi Octokit ném lỗi không phải Error instance', async () => {
    process.env.GITHUB_REPOSITORY = 'owner/repo';
    const getPerm = vi.fn().mockRejectedValue('lỗi chuỗi');
    MockedOctokit.mockImplementation(function () {
      this.rest = {
        repos: { getCollaboratorPermissionLevel: getPerm },
      };
    });

    const checker = new PermissionChecker({});
    await expect(checker.authorPermission('alice')).rejects.toThrow(
      'lỗi chuỗi',
    );
  });
});
