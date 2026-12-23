import { Octokit } from '@octokit/rest';
import * as fs from 'fs';

import { ClaudeInvoker } from '../scripts/claude_invoke';
import { ClaudeSetupOrchestrator } from '../scripts/claude_setup';
import { CommandsModule } from '../scripts/commands';
import { StateManager, StatePhase } from '../scripts/state';
import type { SolutionEntry, StateProps } from '../scripts/state';

/** Lệnh SDLC (phần thực thi) — SdlcCli kế thừa và thêm dispatcher main. */
export class CliCommands {
  readonly octokit: Octokit;
  readonly commands: CommandsModule;
  readonly store: StateManager;

  constructor() {
    this.octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
    this.commands = new CommandsModule();
    this.store = new StateManager();
  }

  /** Lấy giá trị sau flag trong argv. */
  public static readFlag(argv: string[], flag: string): string | undefined {
    const i = argv.indexOf(flag);
    if (i === -1 || i + 1 >= argv.length) {
      return undefined;
    }
    return argv[i + 1];
  }

  /** Yêu cầu giá trị của flag, ném lỗi nếu thiếu. */
  public static requireFlag(argv: string[], flag: string): string {
    const value = CliCommands.readFlag(argv, flag);
    if (value === undefined) {
      throw new Error(`Lỗi: thiếu tham số ${flag}`);
    }
    return value;
  }

  /** Yêu cầu flag là số nguyên dương. */
  public static requireIntFlag(argv: string[], flag: string): number {
    const raw = CliCommands.requireFlag(argv, flag);
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Lỗi: ${flag} phải là số nguyên dương, nhận: ${raw}`);
    }
    return value;
  }

  /** Tạo state ban đầu cho phase. */
  public static initialPhaseState(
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

  /** Issue number: flag --issue (nếu có) hoặc env SDLC_ISSUE_NUMBER. */
  requireIssue(argv: string[]): number {
    const flag = CliCommands.readFlag(argv, '--issue');
    if (flag !== undefined) {
      return CliCommands.requireIntFlag(argv, '--issue');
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

  splitRepository(repository?: string): string[] {
    const repo = repository ?? process.env.GITHUB_REPOSITORY;
    if (repo === undefined || repo === '') {
      throw new Error('Lỗi: GITHUB_REPOSITORY chưa được thiết lập');
    }
    const parts = repo.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(`Lỗi: repository không hợp lệ: ${repo}`);
    }
    const owner = parts[0];
    const repoName = parts[1];
    return [owner, repoName];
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
  async invokeRole(
    role: string,
    input: string,
    allowedPaths?: Set<string>,
  ): Promise<string> {
    const setup = await new ClaudeSetupOrchestrator({ role }).run();
    if (!setup.isSuccess()) {
      const problems = [...setup.getErrors(), ...setup.getWarnings()];
      throw new Error(
        `Lỗi: setup role ${role} thất bại: ${problems.join(' | ') || 'xem log'}`,
      );
    }
    const invoker = new ClaudeInvoker({ role, userInput: input, allowedPaths });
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
    type: string;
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
    return {
      type: parsed?.getType() ?? '',
      command: parsed?.getRaw().toLowerCase() ?? '',
      body,
    };
  }

  /** Job parse: chống bot + quyền write + validate lệnh. Đọc event từ env. */
  async parse(): Promise<void> {
    const isBot =
      process.env.COMMENT_USER_TYPE === 'Bot' ||
      process.env.ISSUE_USER_TYPE === 'Bot' ||
      process.env.ACTOR === 'github-actions[bot]';
    const issueNumber =
      process.env.EVENT_ISSUE_NUMBER ?? process.env.EVENT_PR_NUMBER ?? '';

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
    if (output !== undefined && output !== '') {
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
    const pr = CliCommands.requireIntFlag(argv, '--pr');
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
    const pr = CliCommands.requireIntFlag(argv, '--pr');
    const label = CliCommands.requireFlag(argv, '--label');
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: pr,
      labels: [label],
    });
  }

  /** In state JSON mới nhất từ marker ẩn trên comment (fallback labels + PR). */
  async stateLoad(argv: string[]): Promise<void> {
    const issue = this.requireIssue(argv);
    const state = await this.store.stateLoad(issue);
    console.log(JSON.stringify(state));
  }

  /** Lưu state JSON (file --file hoặc chuỗi JSON) vào marker comment state. */
  async stateSave(argv: string[]): Promise<void> {
    const issue = this.requireIssue(argv);
    const file = CliCommands.requireFlag(argv, '--file');
    await this.store.stateSave(file, issue);
    console.log('OK');
  }

  /**
   * Job aggregate: build state tổng hợp từ kết quả matrix solutions
   * (success -> awaiting-selection, failure -> intake).
   */
  async aggregate(argv: string[]): Promise<void> {
    const issue = CliCommands.requireIntFlag(argv, '--issue');
    const result = CliCommands.requireFlag(argv, '--result');
    const out = CliCommands.requireFlag(argv, '--out');

    const state = CliCommands.initialPhaseState(
      issue,
      result === 'success' ? StatePhase.AWAITING_SELECTION : StatePhase.INTAKE,
      'aggregate-job',
    );
    fs.writeFileSync(out, `${JSON.stringify(state, null, 2)}\n`);
    console.log(JSON.stringify(state));
  }

  /** Chạy role (gọi Claude) và in output — lệnh run-role. */
  async runRole(argv: string[]): Promise<void> {
    const role = CliCommands.requireFlag(argv, '--role');
    const input = CliCommands.requireFlag(argv, '--input');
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
   * rồi đăng output phản hồi + state phase intake (marker ẩn) thành 1
   * comment bot duy nhất. Ý kiến bổ sung của user (từ comment `/po [ý kiến]`)
   * truyền qua --body; nếu chạy trực tiếp `po --issue` mà không có --body
   * thì fallback env COMMENT_BODY.
   */
  async po(argv: string[]): Promise<void> {
    const issue = CliCommands.requireIntFlag(argv, '--issue');
    const commentBody =
      CliCommands.readFlag(argv, '--body') ?? process.env.COMMENT_BODY ?? '';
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
    const state = CliCommands.initialPhaseState(
      issue,
      StatePhase.INTAKE,
      'dispatch',
    );
    await this.store.postWithState(output, state, issue);
    console.log(
      `::notice::Đã đăng phản hồi PO + state (marker comment) cho issue #${issue}.`,
    );
    process.stdout.write(`${output}\n`);
  }

  /** Lệnh /help: đăng bảng lệnh lên issue. */
  async postHelp(argv: string[]): Promise<void> {
    const issue = CliCommands.requireIntFlag(argv, '--issue');
    await this.createCommentOnIssue(String(issue), this.commands.renderHelp());
    console.log(`Đã đăng bảng lệnh /help lên issue #${issue}.`);
  }

  /** Trích argument của lệnh từ comment body (dùng cho /choose, /combine, /new). */
  async commandArg(argv: string[]): Promise<void> {
    const cmd = CliCommands.requireFlag(argv, '--cmd');
    const body = process.env.COMMENT_BODY ?? '';
    console.log(this.commands.extractArgument(body, cmd).trim());
  }

  /** In head.repo.full_name của PR (trống nếu không tồn tại) — cho /combine fork-check. */
  async prHeadRepo(argv: string[]): Promise<void> {
    const pr = CliCommands.requireIntFlag(argv, '--pr');
    const [owner, repo] = this.splitRepository();
    console.log(await this.headField(owner, repo, pr));
  }

  /** In head.ref của PR (trống nếu không tồn tại) — cho /combine merge. */
  async prHeadRef(argv: string[]): Promise<void> {
    const pr = CliCommands.requireIntFlag(argv, '--pr');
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
