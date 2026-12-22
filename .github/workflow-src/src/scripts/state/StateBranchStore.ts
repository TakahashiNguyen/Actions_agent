import { Octokit } from '@octokit/rest';

/** Giao diện lưu/đọc state trên nhánh GitHub — injectable để test. */
export interface StateStoreLike {
  readState(repository: string, issueNumber: number): Promise<string | null>;
  writeState(
    repository: string,
    issueNumber: number,
    stateJson: string,
  ): Promise<void>;
}

export const STATE_BRANCH_PREFIX = 'issue';
export const STATE_FILE_PATH = 'sdlc-state/state.json';

/**
 * Lưu state SDLC trên nhánh riêng `issue/<n>` (file `sdlc-state/state.json`)
 * qua Git Data API của Octokit — không dùng child_process. Nhánh mới được
 * tạo từ nhánh default; nhánh cũ được update (force) giữ nguyên repo.
 */
export class StateBranchStore implements StateStoreLike {
  private readonly octokit: Octokit;

  constructor(octokit?: Octokit) {
    this.octokit = octokit ?? new Octokit({ auth: process.env.GITHUB_TOKEN });
  }

  branchName(issueNumber: number): string {
    return `${STATE_BRANCH_PREFIX}/${issueNumber}`;
  }

  async readState(
    repository: string,
    issueNumber: number,
  ): Promise<string | null> {
    const [owner, repo] = this.splitRepository(repository);
    try {
      const { data } = await this.octokit.rest.repos.getContent({
        owner,
        repo,
        path: STATE_FILE_PATH,
        ref: this.branchName(issueNumber),
      });
      if (Array.isArray(data) || data.type !== 'file') {
        return null;
      }
      let decoded: string;
      try {
        decoded = Buffer.from(data.content, 'base64').toString('utf8');
      } catch {
        decoded = data.content;
      }
      return decoded;
    } catch {
      return null;
    }
  }

  async writeState(
    repository: string,
    issueNumber: number,
    stateJson: string,
  ): Promise<void> {
    const [owner, repo] = this.splitRepository(repository);
    const branch = this.branchName(issueNumber);

    const { data: blob } = await this.octokit.rest.git.createBlob({
      owner,
      repo,
      content: stateJson,
    });

    // Nhánh tồn tại -> dựa trên commit/tree hiện tại; không -> tạo từ nhánh default.
    let parentSha = '';
    let baseTree: string;
    try {
      const { data: commit } = await this.octokit.rest.git.getCommit({
        owner,
        repo,
        commit_sha: branch,
      });
      parentSha = commit.sha;
      baseTree = commit.tree.sha;
    } catch {
      const { data: repoInfo } = await this.octokit.rest.repos.get({
        owner,
        repo,
      });
      const { data: head } = await this.octokit.rest.git.getCommit({
        owner,
        repo,
        commit_sha: repoInfo.default_branch,
      });
      parentSha = head.sha;
      baseTree = head.tree.sha;
    }

    const { data: tree } = await this.octokit.rest.git.createTree({
      owner,
      repo,
      base_tree: baseTree,
      tree: [
        { path: STATE_FILE_PATH, mode: '100644', type: 'blob', sha: blob.sha },
      ],
    });

    const { data: commit } = await this.octokit.rest.git.createCommit({
      owner,
      repo,
      message: `sdlc: update state for issue ${issueNumber}`,
      tree: tree.sha,
      parents: parentSha ? [parentSha] : [],
    });

    try {
      await this.octokit.rest.git.createRef({
        owner,
        repo,
        ref: `refs/heads/${branch}`,
        sha: commit.sha,
      });
    } catch {
      await this.octokit.rest.git.updateRef({
        owner,
        repo,
        ref: `heads/${branch}`,
        sha: commit.sha,
        force: true,
      });
    }
  }

  private splitRepository(repository: string): [string, string] {
    const parts = repository.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(`Lỗi: repository không hợp lệ: ${repository}`);
    }
    return [parts[0], parts[1]] as [string, string];
  }
}
