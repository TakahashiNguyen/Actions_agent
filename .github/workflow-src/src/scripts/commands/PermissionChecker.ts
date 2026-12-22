import { Octokit } from '@octokit/rest';
import * as z from 'zod';

export interface PermissionCheckerProps {
  githubRepository?: string;
}

export const PermissionCheckerSchema = z.object({
  githubRepository: z.string().min(1).optional(),
});

// Lấy quyền của người dùng qua GitHub REST API (Octokit) (admin/maintain/write/triage/read).
// Ném lỗi nếu không lấy được quyền. Thông báo lỗi tiếng Việt ra stderr.
export class PermissionChecker {
  private readonly githubRepository: string;
  private readonly octokit: Octokit;

  constructor(props: PermissionCheckerProps = {}) {
    const parsed = PermissionCheckerSchema.parse(props);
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

  async authorPermission(user: string): Promise<string> {
    const validatedUser = z.string().min(1).parse(user);
    const [owner, repo] = this.splitRepository(this.githubRepository);
    try {
      const { data } =
        await this.octokit.rest.repos.getCollaboratorPermissionLevel({
          owner,
          repo,
          username: validatedUser,
        });
      const permission = data.permission;
      if (!permission) {
        throw new Error(`Lỗi: không lấy được quyền cho ${validatedUser}`);
      }
      return permission;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Lỗi: không lấy được quyền cho ${validatedUser}`);
      throw new Error(message);
    }
  }

  // Thoát/trả về true nếu quyền là admin/maintain/write.
  async isWriteUser(user: string): Promise<boolean> {
    const validatedUser = z.string().min(1).parse(user);
    const perm = await this.authorPermission(validatedUser);
    return perm === 'admin' || perm === 'maintain' || perm === 'write';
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
