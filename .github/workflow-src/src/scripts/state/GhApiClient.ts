import { Octokit } from '@octokit/rest';

/** Giao diện các thao tác GitHub API cần cho state — injectable để test. */
export interface GhApiLike {
  listComments(repository: string, issueNumber: number): Promise<string>;
  listLabels(repository: string, issueNumber: number): Promise<string>;
  listPulls(repository: string, issueNumber: number): Promise<string>;
  createComment(
    repository: string,
    issueNumber: number,
    body: string,
  ): Promise<void>;
  updateComment(
    repository: string,
    commentId: number | string,
    body: string,
  ): Promise<void>;
}

export interface GhApiClientOptions {
  auth?: string;
}

/** Thực thi GitHub API qua Octokit (thay cho `gh api` qua child_process). */
export class GhApiClient implements GhApiLike {
  private readonly octokit: Octokit;

  constructor(options: GhApiClientOptions = {}) {
    this.octokit = new Octokit({
      auth: options.auth ?? process.env.GITHUB_TOKEN,
    });
  }

  async listComments(repository: string, issueNumber: number): Promise<string> {
    const [owner, repo] = this.splitRepository(repository);
    const { data } = await this.octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
    });
    return JSON.stringify(data);
  }

  async listLabels(repository: string, issueNumber: number): Promise<string> {
    const [owner, repo] = this.splitRepository(repository);
    const { data } = await this.octokit.rest.issues.listLabelsOnIssue({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
    });
    return data.map(label => label.name).join('\n');
  }

  async listPulls(repository: string, issueNumber: number): Promise<string> {
    const [owner, repo] = this.splitRepository(repository);
    const { data } = await this.octokit.request(
      'GET /repos/{owner}/{repo}/issues/{issue_number}/pulls',
      {
        owner,
        repo,
        issue_number: issueNumber,
        per_page: 100,
      },
    );
    const items: Array<{
      number: number;
      head: { ref: string };
    }> = data;
    return JSON.stringify(
      items.map(item => ({
        id: item.number,
        branch: item.head.ref,
        status: 'open',
        gate: 'pending',
        rounds: 0,
      })),
    );
  }

  async createComment(
    repository: string,
    issueNumber: number,
    body: string,
  ): Promise<void> {
    const [owner, repo] = this.splitRepository(repository);
    await this.octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: issueNumber,
      body,
    });
  }

  async updateComment(
    repository: string,
    commentId: number | string,
    body: string,
  ): Promise<void> {
    const [owner, repo] = this.splitRepository(repository);
    await this.octokit.rest.issues.updateComment({
      owner,
      repo,
      comment_id: Number(commentId),
      body,
    });
  }

  async prHeadRepo(repository: string, pullNumber: number): Promise<string> {
    const [owner, repo] = this.splitRepository(repository);
    const { data } = await this.octokit.rest.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
    });
    return data.head?.repo?.full_name ?? '';
  }

  private splitRepository(repository: string): string[] {
    const parts = repository.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(`Lỗi: repository không hợp lệ: ${repository}`);
    }
    const owner = parts[0];
    const repo = parts[1];
    return [owner, repo];
  }
}
