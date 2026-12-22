import * as fs from 'fs';
import { Octokit } from '@octokit/rest';
import { ClaudeInvoker } from '../scripts/claude_invoke/ClaudeInvoker';
import { ClaudeSetupOrchestrator } from '../scripts/claude_setup/ClaudeSetupOrchestrator';
import { CommandsModule } from '../scripts/commands/CommandsModule';
import { StateBranchStore } from '../scripts/state/StateBranchStore';
import type { SolutionEntry, StateProps } from '../scripts/state/StateModels';
import { StatePhase } from '../scripts/state/StatePhase';

export function readFlag(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  if (i === -1 || i + 1 >= argv.length) {
    return undefined;
  }
  return argv[i + 1];
}

export function requireFlag(argv: string[], flag: string): string {
  const value = readFlag(argv, flag);
  if (value === undefined) {
    throw new Error(`Lỗi: thiếu tham số ${flag}`);
  }
  return value;
}

export function requireIntFlag(argv: string[], flag: string): number {
  const raw = requireFlag(argv, flag);
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Lỗi: ${flag} phải là số nguyên dương, nhận: ${raw}`);
  }
  return value;
}

export function initialPhaseState(
  issue: number,
  phase: StatePhase,
  updatedBy: string,
): StateProps {
  const solutions: SolutionEntry[] = [];
  return {
    version: 1,
    issue,
    phase,
    auto_step: 1,
    solutions,
    selected: null,
    combined_pr: null,
    remediation: {},
    updated_at: new Date().toISOString(),
    updated_by: updatedBy,
  };
}

/** Lệnh SDLC (phần thực thi) — SdlcCli kế thừa và thêm dispatcher main. */
export class CliCommands {
  readonly octokit: Octokit;
  readonly commands: CommandsModule;
  readonly store: StateBranchStore;

  constructor() {
    this.octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
    this.commands = new CommandsModule();
    this.store = new StateBranchStore();
  }

  /** Issue number: flag --issue (nếu có) hoặc env SDLC_ISSUE_NUMBER. */
  requireIssue(argv: string[]): number {
    const flag = readFlag(argv, '--issue');
    if (flag !== undefined) {
      return requireIntFlag(argv, '--issue');
    }
    const raw = process.env.SDLC_ISSUE_NUMBER?.trim() ?? '';
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(
        'Lỗi: thiếu --issue hoặc env SDLC_ISSUE_NUMBER (issue số để lưu state)',
      );
    }
    return value;
  }

  splitRepository(repository?: string): [string, string] {
    const repo = repository ?? process.env.GITHUB_REPOSITORY;
    if (!repo) {
      throw new Error('Lỗi: GITHUB_REPOSITORY chưa được thiết lập');
    }
    const parts = repo.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(`Lỗi: repository không hợp lệ: ${repo}`);
    }
    return [parts[0], parts[1]] as [string, string];
  }

  async createCommentOnIssue(issueNumber: string, body: string): Promise<void> {
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: Number(issueNumber),
      body,
    });
  }

  /** Gọi Claude (setup + invoke) cho một role, in output role ra stdout. */
  async invokeRole(role: string, input: string): Promise<string> {
    const setup = await new ClaudeSetupOrchestrator({ role }).run();
    if (!setup.isSuccess()) {
      const problems = [...setup.getErrors(), ...setup.getWarnings()];
      throw new Error(
        `Lỗi: setup role ${role} thất bại: ${problems.join(' | ') || 'xem log'}`,
      );
    }
    const invoker = new ClaudeInvoker({ role, userInput: input });
    const result = await invoker.invoke();
    if (!result.success) {
      throw new Error(
        `Lỗi: role ${role} thất bại: ${result.error ?? 'không rõ lý do'}`,
      );
    }
    return result.output ?? '';
  }

  /** Lệnh /command mới nhất trong comment của user (bỏ qua bot) + body comment đó. */
  async latestUserCommand(issue: number): Promise<{
    command: string;
    body: string;
  }> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issue,
      per_page: 100,
    });
    const userComments = data.filter(c => c.user?.type !== 'Bot');
    const body = userComments.length
      ? (userComments[userComments.length - 1].body ?? '')
      : '';
    const parsed = this.commands.parseCommand(body);
    return { command: parsed?.getRaw().toLowerCase() ?? '', body };
  }

  /** Job parse: chống bot + quyền write + validate lệnh. Đọc event từ env. */
  async parse(): Promise<void> {
    const isBot =
      process.env.COMMENT_USER_TYPE === 'Bot' ||
      process.env.ISSUE_USER_TYPE === 'Bot' ||
      process.env.ACTOR === 'github-actions[bot]';
    const issueNumber =
      process.env.EVENT_ISSUE_NUMBER || process.env.EVENT_PR_NUMBER || '';

    if (isBot) {
      this.emitParse({ isBot: true, issueNumber: '', command: '' });
      return;
    }

    let command = '';
    const body =
      process.env.EVENT_NAME === 'issue_comment'
        ? (process.env.COMMENT_BODY ?? '')
        : '';
    const user = process.env.COMMENT_USER ?? '';

    // Trích token lệnh đầu dòng bắt đầu bằng '/' (khớp parse_command của bash cũ).
    const tokenLine =
      body
        .split('\n')
        .map(line => line.trim())
        .find(line => line.startsWith('/')) ?? '';
    if (tokenLine) {
      const raw = tokenLine.split(/\s+/)[0].toLowerCase();
      let isWrite = false;
      if (user) {
        isWrite = await this.commands.isWriteUser(user).catch(() => {
          console.error(
            `::warning::User ${user} không có quyền write, lệnh bị bỏ qua.`,
          );
          return false;
        });
      } else {
        console.error('::warning::Thiếu COMMENT_USER, lệnh bị bỏ qua.');
      }

      if (isWrite) {
        const validation = this.commands.validate(raw);
        if (validation.valid) {
          command = raw;
        } else if (/^[0-9]+$/.test(issueNumber)) {
          const warningBody =
            `CẢNH BÁO: ${validation.error ?? 'Lệnh không hợp lệ.'}\n\n` +
            'Lệnh của bạn không được nhận. Gọi `/help` để xem bảng lệnh đầy đủ.\n';
          await this.createCommentOnIssue(issueNumber, warningBody);
        }
      }
    }

    this.emitParse({ isBot: false, issueNumber, command });
  }

  private emitParse(result: {
    isBot: boolean;
    issueNumber: string;
    command: string;
  }): void {
    const output = process.env.GITHUB_OUTPUT;
    if (output) {
      fs.appendFileSync(
        output,
        `is_bot=${result.isBot}\nissue_number=${result.issueNumber}\ncommand=${result.command}\n`,
      );
    } else {
      console.log(
        JSON.stringify({
          is_bot: result.isBot,
          issue_number: result.issueNumber,
          command: result.command,
        }),
      );
    }
  }

  /** In tên label của PR/issue (một label mỗi dòng) — job protected-paths. */
  async labels(argv: string[]): Promise<void> {
    const pr = requireIntFlag(argv, '--pr');
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.issues.listLabelsOnIssue({
      owner,
      repo,
      issue_number: pr,
      per_page: 100,
    });
    for (const label of data) {
      console.log(label.name);
    }
  }

  async addLabel(argv: string[]): Promise<void> {
    const pr = requireIntFlag(argv, '--pr');
    const label = requireFlag(argv, '--label');
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: pr,
      labels: [label],
    });
  }

  /** In state JSON hiện tại từ nhánh `issue/<n>` (null nếu chưa có). */
  async stateLoad(argv: string[]): Promise<void> {
    const issue = this.requireIssue(argv);
    const [owner, repo] = this.splitRepository();
    const raw = await this.store.readState(`${owner}/${repo}`, issue);
    console.log(raw ?? 'null');
  }

  /** Lưu state JSON (từ file hoặc chuỗi) lên nhánh `issue/<n>`. */
  async stateSave(argv: string[]): Promise<void> {
    const issue = this.requireIssue(argv);
    const file = requireFlag(argv, '--file');
    const raw = fs.readFileSync(file, 'utf8');
    const state = JSON.parse(raw) as StateProps;
    await this.store.writeState(
      this.splitRepository().join('/'),
      issue,
      JSON.stringify(state),
    );
    console.log('OK');
  }

  /**
   * Job aggregate: build state tổng hợp từ kết quả matrix solutions
   * (success -> awaiting-selection, failure -> intake).
   */
  async aggregate(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    const result = requireFlag(argv, '--result');
    const out = requireFlag(argv, '--out');

    const state = initialPhaseState(
      issue,
      result === 'success' ? StatePhase.AWAITING_SELECTION : StatePhase.INTAKE,
      'aggregate-job',
    );
    fs.writeFileSync(out, `${JSON.stringify(state, null, 2)}\n`);
    console.log(JSON.stringify(state));
  }

  /** Chạy role (gọi Claude) và in output — lệnh run-role. */
  async runRole(argv: string[]): Promise<void> {
    const role = requireFlag(argv, '--role');
    const input = requireFlag(argv, '--input');
    try {
      const output = await this.invokeRole(role, input);
      process.stdout.write(`${output}\n`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`::error::${message}`);
      process.exitCode = 1;
    }
  }

  /**
   * Lệnh /po: CLI tự đọc title + body issue (Octokit), gọi Claude role PO,
   * rồi lưu state phase intake lên nhánh `issue/<n>`. Ý kiến bổ sung của
   * user (từ comment `/po [ý kiến]`) truyền qua --body; nếu chạy trực tiếp
   * `po --issue` mà không có --body thì fallback env COMMENT_BODY.
   */
  async po(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    const commentBody =
      readFlag(argv, '--body') ?? process.env.COMMENT_BODY ?? '';
    const poArg = this.commands.extractArgument(commentBody, '/po').trim();
    const [owner, repo] = this.splitRepository();
    const { data: issueData } = await this.octokit.rest.issues.get({
      owner,
      repo,
      issue_number: issue,
    });
    const input =
      `Issue #${issue}: ${issueData.title ?? ''} | ` +
      `Body: ${issueData.body ?? ''}` +
      (poArg ? ` | Cập nhật từ người dùng: ${poArg}` : '');

    const output = await this.invokeRole('po', input);
    const state = initialPhaseState(issue, StatePhase.INTAKE, 'dispatch');
    await this.store.writeState(
      `${owner}/${repo}`,
      issue,
      JSON.stringify(state),
    );
    console.log(
      `::notice::Đã đăng phản hồi PO + state (nhánh issue/${issue}) cho issue #${issue}.`,
    );
    process.stdout.write(`${output}\n`);
  }

  /** Lệnh /help: đăng bảng lệnh lên issue. */
  async postHelp(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    await this.createCommentOnIssue(String(issue), this.commands.renderHelp());
    console.log(`Đã đăng bảng lệnh /help lên issue #${issue}.`);
  }

  /** Trích argument của lệnh từ comment body (dùng cho /choose, /combine, /new). */
  async commandArg(argv: string[]): Promise<void> {
    const cmd = requireFlag(argv, '--cmd');
    const body = process.env.COMMENT_BODY ?? '';
    console.log(this.commands.extractArgument(body, cmd).trim());
  }

  /** In head.repo.full_name của PR (trống nếu không tồn tại) — cho /combine fork-check. */
  async prHeadRepo(argv: string[]): Promise<void> {
    const pr = requireIntFlag(argv, '--pr');
    const [owner, repo] = this.splitRepository();
    console.log(await this.headField(owner, repo, pr));
  }

  /** In head.ref của PR (trống nếu không tồn tại) — cho /combine merge. */
  async prHeadRef(argv: string[]): Promise<void> {
    const pr = requireIntFlag(argv, '--pr');
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    const ref = data?.head?.ref ?? '';
    console.log(ref);
  }

  private async headField(
    owner: string,
    repo: string,
    pr: number,
  ): Promise<string> {
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    return data?.head?.repo?.full_name ?? '';
  }
}
