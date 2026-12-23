/**
 * Conflict resolution cho /po accept: tạo PR, squash merge, tự gỡ conflict
 * bằng Claude (tool write_file) tối đa MAX_CONFLICT_RETRIES lần.
 */
import * as fs from 'node:fs';
import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import { PoComment } from './PoComment';
import type { PoFlowDeps } from './PoFlow';

export interface MergeResult {
  squashSha: string;
  prNumber: number;
}

export class PoFlowMerge {
  static readonly MAX_CONFLICT_RETRIES = 2;

  /**
   * Tạo PR từ working → integration, squash merge, tự gỡ conflict nếu cần.
   * Trả về squashSha và prNumber nếu thành công, throw nếu fail hết retry.
   * allowedPaths: tập hợp file paths được phép ghi (dùng cho write_file confinement).
   */
  static async mergeWithConflictResolution(
    deps: PoFlowDeps,
    issue: number,
    integration: string,
    working: string,
    owner: string,
    repo: string,
    allowedPaths?: Set<string>,
  ): Promise<MergeResult> {
    // Tạo PR
    const pr = await deps.Octokit.rest.pulls.create({
      owner,
      repo,
      head: working,
      base: integration,
      title: `docs(po): accept issue #${issue} specs`,
      body:
        `Squash merge \`${working}\` → \`${integration}\` qua /po accept ` +
        `(gate BLOCKER + PlantUML pass).\n\n${PoComment.BOT_MARKER}`,
    });

    let squashSha = '';
    for (let attempt = 0; attempt <= this.MAX_CONFLICT_RETRIES; attempt += 1) {
      try {
        const merged = await deps.Octokit.rest.pulls.merge({
          owner,
          repo,
          pull_number: pr.data.number,
          merge_method: 'squash',
        });
        squashSha = merged.data.sha ?? '';
        break;
      } catch (err: unknown) {
        if (attempt >= this.MAX_CONFLICT_RETRIES) {
          throw new Error(
            `Hết ${this.MAX_CONFLICT_RETRIES} lượt gỡ conflict; ${String(err)}. ` +
              `Dừng an toàn, không force-push. Xem PR #${pr.data.number}.`,
          );
        }
        const resolved = await this.resolveConflict(
          deps,
          issue,
          integration,
          working,
          allowedPaths,
        );
        if (!resolved.ok) {
          throw new Error(resolved.reason);
        }
        // re-gate sẽ do caller xử lý sau khi gọi mergeWithConflictResolution
      }
    }
    return { squashSha, prNumber: pr.data.number };
  }

  /**
   * Gỡ conflict bằng Claude trong repo rehearsal, commit+push nhánh PO.
   * allowedPaths: tập hợp file paths được phép ghi (dùng cho write_file confinement).
   */
  static async resolveConflict(
    deps: PoFlowDeps,
    issue: number,
    integration: string,
    working: string,
    allowedPaths?: Set<string>,
  ): Promise<{ ok: boolean; reason: string }> {
    const probe = `sdlc/po-issue-${issue}-conflict-probe`;
    try {
      const outcome = await this.runGit(async git => {
        await git.raw(['fetch', 'origin', integration, working]);
        await git.checkout(['-B', probe, `origin/${integration}`]);
        try {
          await git.merge(['--no-commit', '--no-ff', `origin/${working}`]);
          await git.raw(['merge', '--abort']);
          return { ok: true, reason: '' };
        } catch {
          /* conflict kỳ vọng */
        }
        const unmerged = (
          await git.raw(['diff', '--name-only', '--diff-filter=U'])
        )
          .split('\n')
          .map(s => s.trim())
          .filter(s => s.length > 0);
        if (unmerged.length === 0) {
          return {
            ok: false,
            reason: 'Conflict structural, không xác định được file.',
          };
        }
        const conflicted = unmerged
          .map(
            f => `=== ${f} ===\n${this.readDocFile(f) ?? '(không đọc được)'}`,
          )
          .join('\n');
        const prompt =
          `Gỡ conflict \`${working}\` → \`${integration}\` (issue #${issue}). ` +
          `File: ${unmerged.join(', ')}. Nội dung có markers:\n${conflicted}\n` +
          `Dùng write_file ghi nội dung đã giải quyết cho ĐÚNG các file này, ` +
          `không sửa file khác, không chạy git (CLI commit+push nhánh ${working}).`;
        try {
          await deps.invokeRole('po', prompt, allowedPaths);
        } catch (err: unknown) {
          await git.raw(['merge', '--abort']).catch(() => {
            /* probe branch */
          });
          return {
            ok: false,
            reason: `Claude gỡ conflict lỗi: ${String(err)}`,
          };
        }
        await git.add(unmerged);
        await git.commit(`docs(po): resolve conflicts for issue #${issue}`);
        await git.push(['origin', `HEAD:${working}`]);
        return { ok: true, reason: '' };
      });
      return outcome;
    } catch (err: unknown) {
      return { ok: false, reason: `Gỡ conflict thất bại: ${String(err)}` };
    }
  }

  private static async runGit<T>(
    fn: (git: SimpleGit) => Promise<T>,
  ): Promise<T> {
    const git = simpleGit(process.cwd());
    await git.addConfig('user.name', 'github-actions[bot]');
    await git.addConfig(
      'user.email',
      '41898282+github-actions[bot]@users.noreply.github.com',
    );
    return fn(git);
  }

  private static readDocFile(file: string): string | null {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }
}
