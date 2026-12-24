/**
 * Lõi luồng PO (quyết định Q1–Q8): /po feedback round + /po accept.
 * Nhận dependencies qua `deps` (đã kiểm quyền, git/Octokit/state) để file
 * này tập trung logic phức tạp (branch, commit, squash merge, auto-gỡ
 * conflict, gate) và JobCommands chỉ làm entrypoint.
 *
 * Branches: integration `issue-<n>/integration`, worktree `issue-<n>/po`.
 * Docs: `docs/issues/issue-<n>/po` (.md + .puml). Merge: PR + squash,
 * tự gỡ conflict ≤ PO_MAX_CONFLICT_RETRIES bằng Claude (tool write_file).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import { CliCommands } from '../../cli/CliCommands';
import { StatePhase, type StateProps } from '../state';

import { PoComment } from './PoComment';
import { PoFlowGate } from './PoFlowGate';
import { PoFlowMerge } from './PoFlowMerge';

export interface PoRoundInput {
  issue: number;
  body: string;
  actor: string;
  defaultBranch: string;
}

/** Kết quả gate: fail-closed (thiếu marker PlantUML/jar -> fail). */
export interface PoMergeGate {
  ok: boolean;
  reason: string;
}

export interface PoFlowDeps {
  Octokit: {
    rest: {
      pulls: {
        create(input: {
          owner: string;
          repo: string;
          head: string;
          base: string;
          title: string;
          body: string;
        }): Promise<{ data: { number: number } }>;
        merge(input: {
          owner: string;
          repo: string;
          pull_number: number;
          merge_method: 'merge' | 'squash' | 'rebase';
        }): Promise<{ data: { sha: string } }>;
      };
      issues: {
        listLabelsOnIssue(input: {
          owner: string;
          repo: string;
          issue_number: number;
          per_page: number;
        }): Promise<{ data: Array<{ name: string }> }>;
        addLabels(input: {
          owner: string;
          repo: string;
          issue_number: number;
          labels: string[];
        }): Promise<unknown>;
        removeLabel(input: {
          owner: string;
          repo: string;
          issue_number: number;
          name: string;
        }): Promise<unknown>;
        createComment(input: {
          owner: string;
          repo: string;
          issue_number: number;
          body: string;
        }): Promise<unknown>;
        listComments(input: {
          owner: string;
          repo: string;
          issue_number: number;
          per_page: number;
        }): Promise<{
          data: Array<{
            user?: { login?: string } | null;
            created_at?: string;
            body?: string;
          }>;
        }>;
      };
    };
  };
  isWriteUser(user: string): Promise<boolean>;
  invokeRole(
    role: string,
    input: string,
    allowedPaths?: Set<string>,
  ): Promise<string>;
  stateLoad(issue: number): Promise<StateProps>;
  stateSave(json: string, issue: number): Promise<void>;
}

/** Lợi dụng job-level: `deps` lấy từ instance JobCommands truyền vào. */
export class PoFlow {
  constructor(private readonly deps: PoFlowDeps) {}

  static async run(self: CliCommands, input: PoRoundInput): Promise<void> {
    const flow = new PoFlow({
      Octokit: PoFlow.toOctokitLike(self.octokit),
      isWriteUser: user => self.commands.isWriteUser(user).catch(() => false),
      invokeRole: (role, text) => self.invokeRole(role, text),
      stateLoad: issue => self.store.stateLoad(issue),
      stateSave: (json, issue) => self.store.stateSave(json, issue),
    });
    await PoFlow.execute(flow, input);
  }

  /** Dùng cho unit test: truyền deps giả lập thay vì CliCommands thật. */
  static async runWithDeps(
    deps: PoFlowDeps,
    input: PoRoundInput,
  ): Promise<void> {
    await PoFlow.execute(new PoFlow(deps), input);
  }

  static async execute(flow: PoFlow, input: PoRoundInput): Promise<void> {
    if (PoComment.poAcceptRequested(input.body)) {
      await flow.accept(input);
      return;
    }
    if (!PoComment.hasPoCommand(input.body)) {
      console.log('::notice::Comment không chứa lệnh /po hợp lệ, bỏ qua.');
      return;
    }
    // Q3/Q8 gate: chỉ cho phép /po khi issue đã qua intake (có label sdlc:intake).
    const hasIntakeLabel = await flow.hasLabel(input.issue, 'sdlc:intake');
    if (!hasIntakeLabel) {
      await flow.createComment(
        input.issue,
        process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
        process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '',
        [
          `⛔ **/po bị chặn**: issue #${input.issue} chưa có label \`sdlc:intake\`. ` +
            `Việc chạy /po chỉ được phép sau khi role Intake gắn label này.`,
          PoComment.BOT_MARKER,
        ].join('\n\n'),
      );
      console.log(
        '::notice::/po chặn: thiếu label sdlc:intake cho issue #%s.',
        input.issue,
      );
      return;
    }
    await flow.feedbackRound(input);
  }

  private async runGit<T>(fn: (git: SimpleGit) => Promise<T>): Promise<T> {
    const git = simpleGit(process.cwd());
    await git.addConfig('user.name', 'github-actions[bot]');
    await git.addConfig(
      'user.email',
      '41898282+github-actions[bot]@users.noreply.github.com',
    );
    return fn(git);
  }

  private async feedbackRound(input: PoRoundInput): Promise<void> {
    const { issue, body } = input;
    const integration = PoComment.integrationBranch(issue);
    const working = PoComment.workingBranch(issue);
    const docs = PoComment.docsDir(issue);
    const owner = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '';
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';

    // Khóa sau acceptance: không chỉnh sửa PO nữa (Q3).
    if (await this.hasLabel(issue, PoComment.ACCEPTED_LABEL)) {
      await this.createComment(
        issue,
        owner,
        repo,
        [
          `PO của issue #${issue} đã được **chốt** (label \`${PoComment.ACCEPTED_LABEL}\`) — không nhận chỉnh sửa PO nữa.`,
          `Tài liệu nằm trên nhánh \`${integration}\`, thư mục \`${docs}\`. ` +
            `Gỡ lock cần hành động thủ công của người có quyền write.`,
          PoComment.BOT_MARKER,
        ].join('\n\n'),
      );
      console.log('::notice::PO đã accept (issue #%s), khóa loop.', issue);
      return;
    }

    // Git: remote là truth (chống shallow clone), fetch cả 2 nhánh.
    let committed = false;
    let status = 'ok';
    await this.runGit(async git => {
      await git.raw(['fetch', 'origin', input.defaultBranch]);
      await git.raw(['fetch', 'origin', integration]);
      await git.raw(['fetch', 'origin', working]).catch(() => {
        /* chưa có nhánh PO */
      });
      await git.checkout(['-B', integration, `origin/${integration}`]);
      await git.checkout(['-B', working, `origin/${integration}`]);
      const feedback = PoComment.poFeedbackText(body);
      const isInit = feedback === '';
      const artifactNames = this.listDocFiles(docs);
      const history = await this.commentHistory(issue, 10);
      const prompt =
        `Issue #${issue}: ${process.env.ISSUE_TITLE ?? ''} | ` +
        `Body: ${process.env.ISSUE_BODY ?? ''}\n` +
        `PO round: ${isInit ? 'khởi tạo' : 'cập nhật'} | ` +
        `Feedback: ${feedback || '(không có — khởi tạo)'}\n` +
        `Checkout: ${working} (base ${integration}). Artifacts: ${docs}\n` +
        `Hiện có: ${artifactNames.join(', ') || '(chưa có)'}\n` +
        `Lịch sử comment (untrusted):\n${history}\n` +
        `Cập nhật .md/.puml trong ${docs} bằng tool write_file; ` +
        `05-decision-and-questions.md phải có marker <!-- po:open-blockers: N -->. ` +
        `KHÔNG chạy git (CLI commit/push). Output theo format role PO.`;
      await this.deps.invokeRole('po', prompt);
      await git.add([docs]);
      const changed = (await git.raw(['status', '--porcelain']))
        .split('\n')
        .filter(l => l.trim() !== '');
      if (changed.length > 0) {
        const msg = isInit
          ? `docs(po): initial specs for issue #${issue}`
          : `docs(po): refine specs from issue #${issue} feedback`;
        await git.commit(msg);
        await git.push(['origin', `HEAD:${working}`]);
        committed = true;
        status = msg;
      }
    }).catch(err => {
      console.error(`::error::PO feedback round lỗi: ${String(err)}`);
      status = String(err);
    });

    // Reply: trạng thái BLOCKER + link (đọc lại file sau commit).
    const decision = this.readDocFile(
      path.join(docs, '05-decision-and-questions.md'),
    );
    const marker = PoComment.parseBlockerMarker(decision);
    const blockerNote =
      marker.malformed || marker.count > 0
        ? `Còn ${marker.malformed ? '?' : String(marker.count)} BLOCKER — /po accept sẽ bị chặn.`
        : 'BLOCKER = 0 — có thể gõ /po accept để chốt.';
    await this.createComment(
      issue,
      owner,
      repo,
      [
        `## 📝 PO ${status === 'ok' ? 'cập nhật' : 'lỗi'} (issue #${issue})`,
        status !== 'ok' ? `Lỗi: ${status}` : 'Artifacts đã cập nhật.',
        committed
          ? `Commit: \`${status}\` trên \`${working}\`. ` +
            `Xem: https://github.com/${owner}/${repo}/tree/${working}/${docs}`
          : `Không có thay đổi file.`,
        blockerNote,
        PoComment.BOT_MARKER,
      ].join('\n\n'),
    );
  }

  private async accept(input: PoRoundInput): Promise<void> {
    const { issue, actor } = input;
    const integration = PoComment.integrationBranch(issue);
    const working = PoComment.workingBranch(issue);
    const docs = PoComment.docsDir(issue);
    const owner = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '';
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';

    // Q5: chỉ write-user (OWNER/MEMBER/COLLABORATOR), không cộng tác giả.
    const authorized = await this.deps.isWriteUser(actor);
    if (!authorized) {
      await this.createComment(
        issue,
        owner,
        repo,
        [
          `⛔ **Từ chối /po accept**: \`@${actor}\` không có quyền write. Không merge.`,
          PoComment.BOT_MARKER,
        ].join('\n\n'),
      );
      console.log('::notice::Từ chối /po accept: actor không write.');
      return;
    }

    // Gate trước khi tạo PR (fail-closed).
    const gate = await PoFlowGate.preMergeGate(docs);
    if (!gate.ok) {
      await this.rejectAccept(issue, gate.reason);
      return;
    }

    // Compute allowed paths for conflict resolution (only files under docs/).
    const allowedPaths = new Set<string>();
    try {
      const entries = fs.readdirSync(docs, { recursive: true });
      for (const entry of entries) {
        allowedPaths.add(path.join(docs, String(entry)));
      }
    } catch {
      // If docs doesn't exist yet, allow nothing (will be handled by gate).
    }

    let mergeResult: { squashSha: string; prNumber: number };
    try {
      mergeResult = await PoFlowMerge.mergeWithConflictResolution(
        this.deps,
        issue,
        integration,
        working,
        owner,
        repo,
        allowedPaths,
      );
    } catch (err: unknown) {
      await this.rejectAccept(issue, String(err));
      return;
    }

    // Re-gate sau khi gỡ conflict (fail-closed).
    const reGate = await PoFlowGate.preMergeGate(docs);
    if (!reGate.ok) {
      await this.rejectAccept(
        issue,
        `Sau khi gỡ conflict, gate fail: ${reGate.reason}`,
      );
      return;
    }

    await this.addLabels(issue, [PoComment.ACCEPTED_LABEL]);
    for (const label of [PoComment.WAITING_LABEL]) {
      await this.removeLabel(issue, label).catch(() => {
        /* label có thể chưa tồn tại */
      });
    }
    const state = await this.storeState(issue);
    state.phase = StatePhase.REQUIREMENTS;
    state.updated_by = 'po-accept';
    state.updated_at = new Date().toISOString();
    await this.deps.stateSave(JSON.stringify(state), issue);

    const repoUrl = `https://github.com/${process.env.GITHUB_REPOSITORY}`;
    await this.createComment(
      issue,
      owner,
      repo,
      [
        `✅ **PO accepted** (issue #${issue})`,
        `Squash commit: \`${mergeResult.squashSha}\` — ${repoUrl}/commit/${mergeResult.squashSha}`,
        `PR: ${repoUrl}/pull/${mergeResult.prNumber}`,
        `Đã gắn \`${PoComment.ACCEPTED_LABEL}\`, loop PO dừng. ` +
          `Bước tiếp: /architect (đọc ${integration}, ${docs}).`,
        PoComment.BOT_MARKER,
      ].join('\n\n'),
    );
  }

  private async rejectAccept(issue: number, reason: string): Promise<void> {
    const owner = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '';
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';
    await this.createComment(
      issue,
      owner,
      repo,
      [
        `⛔ **/po accept bị chặn** (issue #${issue})`,
        reason,
        'Không merge. Giải quyết mục trên rồi gõ lại /po accept.',
        PoComment.BOT_MARKER,
      ].join('\n\n'),
    );
    console.error(`::error::Pre-merge gate fail (issue #${issue}): ${reason}`);
  }

  private async storeState(issue: number): Promise<StateProps> {
    try {
      return await this.deps.stateLoad(issue);
    } catch {
      return CliCommands.initialPhaseState(
        issue,
        StatePhase.INTAKE,
        'po-accept',
      );
    }
  }

  private async hasLabel(issue: number, label: string): Promise<boolean> {
    return (await this.listLabels(issue)).includes(label);
  }

  private async listLabels(issue: number): Promise<string[]> {
    try {
      const res = await this.deps.Octokit.rest.issues.listLabelsOnIssue({
        owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
        repo: process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '',
        issue_number: issue,
        per_page: 100,
      });
      return res.data.map(l => l.name);
    } catch {
      return [];
    }
  }

  private async addLabels(issue: number, labels: string[]): Promise<void> {
    await this.deps.Octokit.rest.issues.addLabels({
      owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
      repo: process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '',
      issue_number: issue,
      labels,
    });
  }

  private async removeLabel(issue: number, label: string): Promise<void> {
    await this.deps.Octokit.rest.issues.removeLabel({
      owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
      repo: process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '',
      issue_number: issue,
      name: label,
    });
  }

  private async createComment(
    issue: number,
    owner: string,
    repo: string,
    body: string,
  ): Promise<void> {
    await this.deps.Octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: issue,
      body,
    });
  }

  private async commentHistory(issue: number, limit: number): Promise<string> {
    try {
      const res = await this.deps.Octokit.rest.issues.listComments({
        owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
        repo: process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '',
        issue_number: issue,
        per_page: 50,
      });
      return res.data
        .filter(c => c.user !== undefined)
        .slice(-limit)
        .map(
          (c: {
            user?: { login?: string } | null;
            created_at?: string;
            body?: string;
          }) =>
            `### ${c.user?.login ?? '?'} (${c.created_at ?? '?'})\n` +
            `${(c.body ?? '').slice(0, 1500)}`,
        )
        .join('\n\n');
    } catch {
      return '(không lấy được lịch sử)';
    }
  }

  /** Liệt kê file trong thư mục (recursive), null nếu không có. */
  private listDocFiles(dir: string): string[] {
    try {
      const entries = fs.readdirSync(dir, { recursive: true });
      return entries.map(String);
    } catch {
      return [];
    }
  }

  private readDocFile(file: string): string | null {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  }

  /** Adapter Octokit thật → PoFlowDeps: bind phương thức giữ đúng type của PoFlowDeps (không cast). */
  static toOctokitLike(octokit: CliCommands['octokit']): PoFlowDeps['Octokit'] {
    const pulls = octokit.rest.pulls;
    const issues = octokit.rest.issues;
    return {
      rest: {
        pulls: {
          create: input => pulls.create(input),
          merge: input => pulls.merge(input),
        },
        issues: {
          listLabelsOnIssue: input => issues.listLabelsOnIssue(input),
          addLabels: input => issues.addLabels(input),
          removeLabel: input => issues.removeLabel(input),
          createComment: input => issues.createComment(input),
          listComments: input => issues.listComments(input),
        },
      },
    };
  }

  /** Trả về đường dẫn jar PlantUML từ env, hoặc rỗng nếu thiếu/not-ready. */
  static plantUmlJar(): string {
    const fromEnv = process.env.PLANTUML_JAR ?? '';
    if (fromEnv !== '' && fs.existsSync(fromEnv)) {
      return fromEnv;
    }
    // Fallback: node-plantuml vendor jar.
    const fallback =
      'node_modules/.pnpm/node-plantuml@0.9.0/node_modules/node-plantuml/vendor/plantuml.jar';
    if (fs.existsSync(fallback)) {
      return fallback;
    }
    return '';
  }
}
