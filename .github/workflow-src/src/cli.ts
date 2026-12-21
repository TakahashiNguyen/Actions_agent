import * as fs from 'fs';
import { Octokit } from '@octokit/rest';
import { ClaudeInvoker } from './scripts/claude_invoke/ClaudeInvoker';
import { ClaudeSetupOrchestrator } from './scripts/claude_setup/ClaudeSetupOrchestrator';
import { CommandsModule } from './scripts/commands/CommandsModule';
import { StateManager } from './scripts/state/StateManager';
import type { SolutionEntry, StateProps } from './scripts/state/StateModels';
import { StatePhase } from './scripts/state/StatePhase';

function readFlag(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  if (i === -1 || i + 1 >= argv.length) {
    return undefined;
  }
  return argv[i + 1];
}

function requireFlag(argv: string[], flag: string): string {
  const value = readFlag(argv, flag);
  if (value === undefined) {
    throw new Error(`Lỗi: thiếu tham số ${flag}`);
  }
  return value;
}

function requireIntFlag(argv: string[], flag: string): number {
  const raw = requireFlag(argv, flag);
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Lỗi: ${flag} phải là số nguyên dương, nhận: ${raw}`);
  }
  return value;
}

function initialPhaseState(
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

/**
 * CLI dispatcher SDLC cho GitHub Actions.
 * CI: job `build` compile TypeScript (tsc), các job khác download artifact
 * dist và chạy `node .github/workflow-src/dist/cli.js <command>`.
 */
export class SdlcCli {
  private readonly octokit: Octokit;
  private readonly commands: CommandsModule;
  private readonly state: StateManager;

  constructor() {
    this.octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
    this.commands = new CommandsModule();
    this.state = new StateManager();
  }

  async main(argv: string[]): Promise<void> {
    const [command, ...rest] = argv;
    switch (command) {
      case 'parse':
        await this.parse();
        break;
      case 'labels':
        await this.labels(rest);
        break;
      case 'add-label':
        await this.addLabel(rest);
        break;
      case 'state-load':
        await this.stateLoad();
        break;
      case 'state-save':
        await this.stateSave(rest);
        break;
      case 'aggregate':
        await this.aggregate(rest);
        break;
      case 'run-role':
        await this.runRole(rest);
        break;
      case 'po':
        await this.po(rest);
        break;
      case 'post-help':
        await this.postHelp(rest);
        break;
      case 'command-arg':
        await this.commandArg(rest);
        break;
      case 'pr-head-repo':
        await this.prHeadRepo(rest);
        break;
      case 'pr-head-ref':
        await this.prHeadRef(rest);
        break;
      case 'state-increment-remediation':
        await this.stateIncrementRemediation(rest);
        break;
      default:
        console.error(
          'Usage: cli.js <parse|labels|add-label|state-load|state-save|aggregate|run-role|po|post-help|command-arg|pr-head-repo|pr-head-ref|state-increment-remediation>',
        );
        process.exitCode = 2;
    }
  }

  /** Job parse: chống bot + quyền write + validate lệnh. Đọc event từ env. */
  private async parse(): Promise<void> {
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

  private splitRepository(repository?: string): [string, string] {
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

  /** In tên label của PR/issue (một label mỗi dòng) — job protected-paths. */
  private async labels(argv: string[]): Promise<void> {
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

  private async addLabel(argv: string[]): Promise<void> {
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

  private async createCommentOnIssue(
    issueNumber: string,
    body: string,
  ): Promise<void> {
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: Number(issueNumber),
      body,
    });
  }

  /** In state JSON hiện tại (marker comment, hoặc fallback labels + PR). */
  private async stateLoad(): Promise<void> {
    const state = await this.state.stateLoad();
    console.log(JSON.stringify(state));
  }

  /** Lưu state JSON (từ file hoặc chuỗi) vào comment bot qua marker. */
  private async stateSave(argv: string[]): Promise<void> {
    const file = requireFlag(argv, '--file');
    await this.state.stateSave(file);
    console.log('OK');
  }

  /**
   * Job aggregate: build state tổng hợp từ kết quả matrix solutions
   * (success -> awaiting-selection, failure -> intake).
   */
  private async aggregate(argv: string[]): Promise<void> {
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

  /** Gọi Claude (setup + invoke) cho một role, in output role ra stdout. */
  private async runRole(argv: string[]): Promise<void> {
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

  private async invokeRole(role: string, input: string): Promise<string> {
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

  /**
   * Lệnh /po: gọi Claude role PO, build state intake, gộp output + marker
   * state vào 1 comment (PATCH comment cũ nếu có, không thì tạo mới).
   */
  private async po(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    const commentBody = process.env.COMMENT_BODY ?? '';
    const poArg = this.commands.extractArgument(commentBody, '/po').trim();
    const input =
      `Issue #${issue}: ${process.env.ISSUE_TITLE ?? ''} | ` +
      `Body: ${process.env.ISSUE_BODY ?? ''} | ` +
      `Comment: ${commentBody}` +
      (poArg ? ` | Cập nhật từ người dùng: ${poArg}` : '');

    const output = await this.invokeRole('po', input);
    const state = initialPhaseState(issue, StatePhase.INTAKE, 'dispatch');
    await this.state.postWithState(output, state);
    console.log(`::notice::Đã đăng phản hồi PO + state cho issue #${issue}.`);
  }

  /** Lệnh /help: đăng bảng lệnh lên issue. */
  private async postHelp(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    await this.createCommentOnIssue(String(issue), this.commands.renderHelp());
    console.log(`Đã đăng bảng lệnh /help lên issue #${issue}.`);
  }

  /** Trích argument của lệnh từ comment body (dùng cho /choose, /combine, /new). */
  private async commandArg(argv: string[]): Promise<void> {
    const cmd = requireFlag(argv, '--cmd');
    const body = process.env.COMMENT_BODY ?? '';
    console.log(this.commands.extractArgument(body, cmd).trim());
  }

  /** In head.repo.full_name của PR (trống nếu không tồn tại) — cho /combine fork-check. */
  private async prHeadRepo(argv: string[]): Promise<void> {
    const pr = requireIntFlag(argv, '--pr');
    const [owner, repo] = this.splitRepository();
    const full = await this.headField(owner, repo, pr);
    console.log(full);
  }

  /** In head.ref của PR (trống nếu không tồn tại) — cho /combine merge. */
  private async prHeadRef(argv: string[]): Promise<void> {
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

  /**
   * Tăng vòng remediation cho key `combined_<n1>_<n2>` trong state hiện tại
   * rồi ghi lại (dùng trong /combine khi có conflict).
   */
  private async stateIncrementRemediation(argv: string[]): Promise<void> {
    const key = requireFlag(argv, '--key');
    const state = await this.state.stateLoad();
    const current = Number(state.remediation[key] ?? 0);
    state.remediation[key] = Number.isInteger(current) ? current + 1 : 1;
    state.updated_at = new Date().toISOString();
    state.updated_by = 'combine-job';
    const tmp = `/tmp/sdlc-combine-state-${Date.now()}.json`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    await this.state.stateSave(tmp);
    console.log(JSON.stringify(state));
  }
}

async function runCli(): Promise<void> {
  const cli = new SdlcCli();
  await cli.main(process.argv.slice(2));
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`::error::${message}`);
    process.exit(1);
  });
}
