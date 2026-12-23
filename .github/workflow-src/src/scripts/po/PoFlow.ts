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
import { existsSync } from 'node:fs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import { initialPhaseState } from '../../cli/CliCommands';
import type { CliCommands } from '../../cli/CliCommands';
import { StatePhase, type StateProps } from '../state';

import { type BlockerMarkerResult, PoComment } from './PoComment';
import { PoPumlValidator } from './PoPumlValidator';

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
  invokeRole(role: string, input: string): Promise<string>;
  stateLoad(issue: number): Promise<StateProps>;
  stateSave(json: string, issue: number): Promise<void>;
}

/** Lợi dụng job-level: `deps` lấy từ instance JobCommands truyền vào. */
export class PoFlow {
  static readonly MAX_CONFLICT_RETRIES = 2;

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
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';

    // Q5: chỉ write-user (OWNER/MEMBER/COLLABORATOR), không cộng tác giả.
    const authorized = await this.deps.isWriteUser(actor);
    if (!authorized) {
      await this.createComment(
        issue,
        process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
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
    const gate = await this.preMergeGate(docs);
    if (!gate.ok) {
      await this.rejectAccept(issue, gate.reason);
      return;
    }

    const pr = await this.deps.Octokit.rest.pulls.create({
      owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
      repo,
      head: working,
      base: integration,
      title: `docs(po): accept issue #${issue} specs`,
      body:
        `Squash merge \`${working}\` → \`${integration}\` qua /po accept ` +
        `(gate BLOCKER + PlantUML pass).\n\n${PoComment.BOT_MARKER}`,
    });

    let squashSha = '';
    for (
      let attempt = 0;
      attempt <= PoFlow.MAX_CONFLICT_RETRIES;
      attempt += 1
    ) {
      try {
        const merged = await this.deps.Octokit.rest.pulls.merge({
          owner: process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
          repo,
          pull_number: pr.data.number,
          merge_method: 'squash',
        });
        squashSha = merged.data.sha ?? '';
        break;
      } catch (err: unknown) {
        if (attempt >= PoFlow.MAX_CONFLICT_RETRIES) {
          await this.rejectAccept(
            issue,
            `Hết ${PoFlow.MAX_CONFLICT_RETRIES} lượt gỡ conflict; ${String(err)}. ` +
              `Dừng an toàn, không force-push. Xem PR #${pr.data.number}.`,
          );
          return;
        }
        const resolved = await this.resolveConflict(
          issue,
          integration,
          working,
        );
        if (!resolved.ok) {
          await this.rejectAccept(issue, resolved.reason);
          return;
        }
        const reGate = await this.preMergeGate(docs);
        if (!reGate.ok) {
          await this.rejectAccept(
            issue,
            `Sau khi gỡ conflict, gate fail: ${reGate.reason}`,
          );
          return;
        }
      }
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
      process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
      repo,
      [
        `✅ **PO accepted** (issue #${issue})`,
        `Squash commit: \`${squashSha}\` — ${repoUrl}/commit/${squashSha}`,
        `PR: ${repoUrl}/pull/${pr.data.number}`,
        `Đã gắn \`${PoComment.ACCEPTED_LABEL}\`, loop PO dừng. ` +
          `Bước tiếp: /architect (đọc ${integration}, ${docs}).`,
        PoComment.BOT_MARKER,
      ].join('\n\n'),
    );
  }

  /** Gate fail-closed: marker BLOCKER + PlantUML validator thật. */
  private async preMergeGate(docs: string): Promise<PoMergeGate> {
    const decisionPath = path.join(docs, '05-decision-and-questions.md');
    const content = this.readDocFile(decisionPath);
    if (content === null) {
      return {
        ok: false,
        reason: `Thiếu \`${decisionPath}\` trên nhánh PO.`,
      };
    }
    const marker: BlockerMarkerResult = PoComment.parseBlockerMarker(content);
    if (marker.malformed || marker.count > 0) {
      const open = PoComment.openBlockerLines(content);
      return {
        ok: false,
        reason: marker.malformed
          ? `Marker \`<!-- po:open-blockers: N -->\` sai/thiếu (fail-closed).`
          : `Còn ${marker.count} BLOCKER: ${open.slice(0, 20).join(' | ') || '(liệt kê trong file)'}`,
      };
    }
    const pumlFiles = this.listDocFiles(docs)
      .filter(f => f.endsWith('.puml'))
      .map(f => path.join(docs, f));
    const jar = process.env.PLANTUML_JAR ?? '';
    const puml = await PoPumlValidator.validate(pumlFiles, jar);
    if (!puml.ok) {
      return {
        ok: false,
        reason: `PlantUML validator chặn merge (fail-closed):\n${puml.errors.map(e => `- ${e}`).join('\n')}`,
      };
    }
    return { ok: true, reason: '' };
  }

  /** Gỡ conflict bằng Claude trong repo rehearsal, commit+push nhánh PO. */
  private async resolveConflict(
    issue: number,
    integration: string,
    working: string,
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
          await this.deps.invokeRole('po', prompt);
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

  private async rejectAccept(issue: number, reason: string): Promise<void> {
    const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';
    await this.createComment(
      issue,
      process.env.GITHUB_REPOSITORY?.split('/')[0] ?? '',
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
      return initialPhaseState(issue, StatePhase.INTAKE, 'po-accept');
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
    if (fromEnv !== '' && existsSync(fromEnv)) {
      return fromEnv;
    }
    return '';
  }
}
