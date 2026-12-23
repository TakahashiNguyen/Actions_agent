import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import {
  COMBINE_MAX_ROUNDS,
  COMBINE_TIMEOUT_MIN,
  PROTECTED_PATTERNS,
} from './JobCommands';

interface CombineJob {
  commands: { extractArgument(body: string, cmd: string): string };
  headRepo(pr: number): Promise<string>;
  headRef(pr: number): Promise<string>;
  incrementRemediation(key: string, issue: number): Promise<void>;
  invokeRole(role: string, input: string): Promise<string>;
  addWorkflowChangeLabel(issue: number): Promise<void>;
}

export class JobCombineLogic {
  static async run(job: CombineJob): Promise<void> {
    const issue = Number(
      process.env.ISSUE ?? process.env.SDLC_ISSUE_NUMBER ?? '0',
    );
    const defaultBranch = process.env.DEFAULT_BRANCH ?? '';
    const repository = process.env.GITHUB_REPOSITORY ?? '';
    if (!repository)
      throw new Error('Lỗi: GITHUB_REPOSITORY chưa được thiết lập');
    if (!defaultBranch)
      throw new Error('Lỗi: DEFAULT_BRANCH chưa được thiết lập');
    if (!Number.isInteger(issue) || issue <= 0) {
      throw new Error(
        `Lỗi: số issue không hợp lệ cho /combine, nhận: '${process.env.ISSUE}'`,
      );
    }
    const commentBody = process.env.COMMENT_BODY ?? '';
    const arg = job.commands.extractArgument(commentBody, '/combine').trim();
    const [n1Raw, n2Raw] = arg.split('+').map((s: string) => s.trim());
    // Reject empty strings explicitly (Number('') === 0)
    if (n1Raw === '' || n2Raw === '') {
      throw new Error(
        `/combine cần định dạng <n>+<m> với n, m là số PR và n khác m, nhận: '${arg}'`,
      );
    }
    const n1 = Number(n1Raw);
    const n2 = Number(n2Raw);
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 === n2) {
      throw new Error(
        `/combine cần định dạng <n>+<m> với n, m là số PR và n khác m, nhận: '${arg}'`,
      );
    }
    const p1Repo = await job.headRepo(n1);
    const p2Repo = await job.headRepo(n2);
    if (p1Repo !== repository || p2Repo !== repository) {
      throw new Error(
        `Không /combine PR từ fork hoặc PR không tồn tại (#${n1}, #${n2}).`,
      );
    }
    const p1Ref = await job.headRef(n1);
    const p2Ref = await job.headRef(n2);
    if (!p1Ref || !p2Ref) {
      throw new Error(
        `Không lấy được branch hợp lệ cho PR #${n1} hoặc #${n2}.`,
      );
    }
    const git: SimpleGit = simpleGit(process.cwd());
    await git.addConfig('user.name', 'github-actions[bot]');
    await git.addConfig(
      'user.email',
      '41898282+github-actions[bot]@users.noreply.github.com',
    );
    const combinedBranch = `sdlc/issue-${issue}/combined`;
    await git.raw(['fetch', 'origin', '--', defaultBranch, p1Ref, p2Ref]);
    await git.raw([
      'checkout',
      '-B',
      combinedBranch,
      `origin/${defaultBranch}`,
    ]);
    const hasMergeHead = async (): Promise<boolean> => {
      try {
        await git.revparse(['--verify', 'MERGE_HEAD']);
        return true;
      } catch {
        return false;
      }
    };
    const unmergedFiles = async (): Promise<string[]> => {
      const out = await git.raw(['diff', '--name-only', '--diff-filter=U']);
      return out
        .split('\n')
        .map((s: string) => s.trim())
        .filter((s: string) => s.length > 0);
    };
    let p1Merged = false;
    let p2Merged = false;
    let resolved = false;
    let round = 0;
    const deadline = Date.now() + COMBINE_TIMEOUT_MIN * 60 * 1000;
    while (round < COMBINE_MAX_ROUNDS && Date.now() < deadline && !resolved) {
      if (!p1Merged && !(await hasMergeHead())) {
        try {
          await git.merge(['--no-ff', '--no-edit', `origin/${p1Ref}`]);
          p1Merged = true;
        } catch {
          // conflict
        }
      }
      if (p1Merged && !p2Merged && !(await hasMergeHead())) {
        try {
          await git.merge(['--no-ff', '--no-edit', `origin/${p2Ref}`]);
          p2Merged = true;
        } catch {
          // conflict
        }
      }
      if (p1Merged && p2Merged) {
        resolved = true;
        break;
      }
      if (Date.now() >= deadline) {
        console.log('::warning::Đã hết timeout.');
        break;
      }
      round++;
      const conflictFiles = await unmergedFiles();
      console.log(
        `::warning::Vòng ${round}/${COMBINE_MAX_ROUNDS}: conflict trên file: ${conflictFiles.join(', ') || '<không xác định>'}`,
      );
      // Use shared PROTECTED_PATTERNS instead of inline regex
      if (
        conflictFiles.some((f: string) =>
          PROTECTED_PATTERNS.some(p => p.test(f)),
        )
      ) {
        try {
          await job.addWorkflowChangeLabel(issue);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`::warning::addWorkflowChangeLabel failed: ${message}`);
        }
      }
      const rKey = `combined_${n1}_${n2}`;
      try {
        await job.incrementRemediation(rKey, issue);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`::warning::incrementRemediation failed: ${message}`);
      }
      await job
        .invokeRole(
          'dev',
          `Resolve merge conflict for /combine PR #${n1} + #${n2} on branch ${combinedBranch}. Conflict files: ${conflictFiles.join(', ') || 'none'}. Do NOT push, do NOT auto-merge. If conflict involves .github/** or sdlc.config.yml, consult Architect first.`,
        )
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`::warning::Dev resolve conflict thất bại: ${message}`);
        });
      if ((await unmergedFiles()).length === 0) {
        if (await hasMergeHead()) await git.raw(['commit', '--no-edit']);
        // Track which merge the resolution was for; avoid flag flip bug
        if (!p1Merged) {
          p1Merged = true;
        } else if (!p2Merged) {
          p2Merged = true;
        }
      }
    }
    if (resolved) {
      console.log(
        `::notice::/combine PR #${n1} + #${n2} đã resolve trên branch ${combinedBranch}. KHÔNG auto-merge.`,
      );
      return;
    }
    const finalConflict = await unmergedFiles();
    throw new Error(
      `/combine PR #${n1} + #${n2} không tự resolve sau ${COMBINE_MAX_ROUNDS} vòng (hoặc hết timeout).\nFile còn conflict: ${finalConflict.join(', ') || '<không có>'}\nNgười dùng resolve thủ công trên branch ${combinedBranch}, rồi tạo PR và review.`,
    );
  }
}
