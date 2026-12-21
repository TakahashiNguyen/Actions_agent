import { Octokit } from '@octokit/rest';
import * as z from 'zod';

export interface ForkCheckerProps {
  githubRepository?: string;
}

export const ForkCheckerSchema = z.object({
  githubRepository: z.string().min(1).optional(),
});

// Kiểm tra PR có phải fork hay không: head.repo.full_name != GITHUB_REPOSITORY.
// Dùng Octokit (GitHub REST API) thay vì `gh api` qua child_process.
export class ForkChecker {
  private readonly githubRepository: string;
  private readonly octokit: Octokit;

  constructor(props: ForkCheckerProps = {}) {
    const parsed = ForkCheckerSchema.parse(props);
    this.githubRepository =
      parsed.githubRepository ?? process.env.GITHUB_REPOSITORY ?? '';
    if (!this.githubRepository) {
      throw new Error(
        'Lỗi: GITHUB_REPOSITORY chưa được thiết lập (env hoặc constructor)',
      );
    }
    this.octokit = new Octokit({
      auth: process.env.GITHUB_TOKEN,
    });
  }

  async isForkPr(number: number | string): Promise<boolean> {
    const validatedNumber = z
      .union([z.number().int().positive(), z.string().regex(/^\d+$/)])
      .parse(number);
    const numStr =
      typeof validatedNumber === 'number'
        ? String(validatedNumber)
        : validatedNumber;
    const [owner, repo] = this.splitRepository(this.githubRepository);
    try {
      const { data } = await this.octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: parseInt(numStr, 10),
      });
      const full = data.head?.repo?.full_name ?? '';
      return full !== this.githubRepository;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Lỗi: không kiểm tra PR #${numStr}: ${message}`);
      throw new Error(message);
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
