import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockPullsGet = vi.fn();

vi.mock('@octokit/rest', () => {
  class MockOctokit {
    rest = {
      pulls: { get: mockPullsGet },
    };
  }
  return { Octokit: MockOctokit };
});

import { ForkChecker } from '../../src/scripts/cmd/ForkChecker';

describe('ForkChecker', () => {
  beforeEach(() => {
    mockPullsGet.mockReset();
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  afterEach(() => {
    delete process.env.GITHUB_REPOSITORY;
    delete process.env.GITHUB_TOKEN;
  });

  it('trả true khi head.repo.full_name khác repository', async () => {
    mockPullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'other/repo' } } },
    });
    const checker = new ForkChecker({ githubRepository: 'my/repo' });
    expect(await checker.isForkPr(1)).toBe(true);
    expect(mockPullsGet).toHaveBeenCalledWith({
      owner: 'my',
      repo: 'repo',
      pull_number: 1,
    });
  });

  it('trả false khi head.repo.full_name giống repository', async () => {
    mockPullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'my/repo' } } },
    });
    const checker = new ForkChecker({ githubRepository: 'my/repo' });
    expect(await checker.isForkPr('2')).toBe(false);
  });

  it('đọc GITHUB_REPOSITORY từ env khi không truyền constructor', async () => {
    mockPullsGet.mockResolvedValue({
      data: { head: { repo: { full_name: 'other/repo' } } },
    });
    process.env.GITHUB_REPOSITORY = 'env/repo';
    const checker = new ForkChecker();
    expect(await checker.isForkPr(3)).toBe(true);
  });

  it('ném lỗi nếu thiếu GITHUB_REPOSITORY', () => {
    expect(() => new ForkChecker()).toThrow('GITHUB_REPOSITORY chưa được thiết lập');
  });

  it('ném lỗi khi repository không hợp lệ (gọi isForkPr)', async () => {
    const checker = new ForkChecker({ githubRepository: 'invalid' });
    await expect(checker.isForkPr(1)).rejects.toThrow('repository không hợp lệ');
  });

  it('ném lỗi khi Octokit ném', async () => {
    mockPullsGet.mockRejectedValue(new Error('Not Found'));
    const checker = new ForkChecker({ githubRepository: 'my/repo' });
    await expect(checker.isForkPr(1)).rejects.toThrow('Not Found');
  });

  it('ném lỗi khi số PR không hợp lệ', async () => {
    const checker = new ForkChecker({ githubRepository: 'my/repo' });
    await expect(checker.isForkPr('abc')).rejects.toThrow();
  });
});
