import {
  CliCommands,
  initialPhaseState,
  requireFlag,
  requireIntFlag,
} from './cli/CliCommands';
import { ConfigReader } from './scripts/claude_invoke/ConfigReader';
import type { StateProps } from './scripts/state/StateModels';
import { StatePhase } from './scripts/state/StatePhase';

/**
 * CLI dispatcher SDLC cho GitHub Actions.
 * Lệnh được chia: phần lớn nằm trong `CliCommands` (src/cli/CliCommands.ts),
 * SdlcCli giữ dispatcher + các lệnh cần nhiều bước (handle-command, merge).
 * CI: job `build` compile TypeScript (tsc), các job khác download artifact
 * dist và chạy `node .github/workflow-src/dist/cli.js <command>`.
 */
export class SdlcCli extends CliCommands {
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
        await this.stateLoad(rest);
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
      case 'handle-command':
        await this.handleCommand(rest);
        break;
      case 'merge':
        await this.merge(rest);
        break;
      default:
        console.error(
          'Usage: cli.js <parse|labels|add-label|state-load|state-save|aggregate|run-role|po|post-help|command-arg|pr-head-repo|pr-head-ref|state-increment-remediation|handle-command|merge>',
        );
        process.exitCode = 2;
    }
  }

  /**
   * Job dispatch: CLI tự đọc lệnh /command mới nhất từ comment của issue
   * (Octokit) rồi xử lý /po../qa, /auto, /choose, /new, /help.
   * (/combine cần git merge nên chạy trong workflow, không ở đây.)
   */
  private async handleCommand(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    const { command, body } = await this.latestUserCommand(issue);
    switch (command) {
      case '/po':
        await this.po(['--issue', String(issue), '--body', body]);
        break;
      case '/architect':
        console.log(
          `Bắt đầu pha Architect: thiết kế kiến trúc cho issue ${issue}.`,
        );
        break;
      case '/security':
        console.log(
          `Bắt đầu pha Security: rà soát bảo mật cho issue ${issue}.`,
        );
        break;
      case '/devops':
        console.log(
          `Bắt đầu pha DevOps: xác định stack và tạo/cập nhật CI cho issue ${issue}.`,
        );
        break;
      case '/dev':
        console.log(
          `Bắt đầu pha Dev: triển khai solution trên branch đã chỉ định cho issue ${issue}.`,
        );
        break;
      case '/tester':
        console.log(
          `Bắt đầu pha Tester: kiểm thử solution cho issue ${issue}.`,
        );
        break;
      case '/qa':
        console.log(`Bắt đầu pha QA: review PR/solution cho issue ${issue}.`);
        break;
      case '/auto':
        console.log(
          'Auto mode: đã chạy matrix solutions, dùng cho chọn solution. KHÔNG auto-merge.',
        );
        break;
      case '/choose': {
        const arg = this.commands.extractArgument(body, '/choose').trim();
        console.log(
          `Yêu cầu /choose: giữ PR số ${arg}, đóng các PR phương án không chọn, tiếp tục test/review trên PR được chọn. KHÔNG auto-merge.`,
        );
        break;
      }
      case '/new': {
        const arg = this.commands.extractArgument(body, '/new').trim();
        if (!arg) {
          console.log(
            `Yêu cầu /new (ý tưởng trong): role tự đề xuất phương án thứ 4, mở PR thứ 4 cho issue ${issue}.`,
          );
        } else {
          console.log(
            `Yêu cầu /new [${arg}]: tạo solution thứ 4 theo ý tưởng người dùng, mở PR thứ 4 cho issue ${issue}.`,
          );
        }
        break;
      }
      case '/help':
        await this.postHelp(['--issue', String(issue)]);
        break;
      case '/merge':
        await this.merge(['--issue', String(issue)]);
        break;
      default:
        console.log(
          `Lệnh không hợp lệ${command ? `: ${command}` : ''}. Gọi /help để xem bảng lệnh đầy đủ.`,
        );
        break;
    }
  }

  /**
   * Tăng vòng remediation cho key `combined_<n1>_<n2>` trong state hiện tại
   * trên nhánh `issue/<issue>` rồi ghi lại (dùng trong /combine khi có conflict).
   */
  private async stateIncrementRemediation(argv: string[]): Promise<void> {
    const key = requireFlag(argv, '--key');
    const issue = this.requireIssue(argv);
    const [owner, repo] = this.splitRepository();
    const raw = await this.store.readState(`${owner}/${repo}`, issue);
    const state = raw
      ? (JSON.parse(raw) as StateProps)
      : initialPhaseState(issue, StatePhase.INTAKE, 'combine-job');
    const current = Number(state.remediation[key] ?? 0);
    state.remediation[key] = Number.isInteger(current) ? current + 1 : 1;
    state.updated_at = new Date().toISOString();
    state.updated_by = 'combine-job';
    await this.store.writeState(
      `${owner}/${repo}`,
      issue,
      JSON.stringify(state),
    );
    console.log(JSON.stringify(state));
  }

  /**
   * Lệnh /merge: tạo PR từ nhánh issue/<issue> vào base branch
   * (merge_base_branch trong config, hoặc default_branch của repo), đóng các
   * solution PR liên quan, cập nhật state lên nhánh issue/<issue>. KHÔNG auto-merge.
   */
  private async merge(argv: string[]): Promise<void> {
    const issue = requireIntFlag(argv, '--issue');
    const [owner, repo] = this.splitRepository();
    const repository = `${owner}/${repo}`;

    // Head branch là nhánh tích lũy code của issue.
    const headBranch = this.store.branchName(issue);

    // Base branch: config override, không thì default_branch của repo.
    const configured = ConfigReader.getMergeBaseBranch();
    let baseBranch = configured ?? '';
    if (!baseBranch) {
      const { data: repoInfo } = await this.octokit.rest.repos.get({
        owner,
        repo,
      });
      baseBranch = repoInfo.default_branch;
    }

    // Đọc state hiện tại (hoặc khởi tạo rỗng) để biết các solution PR cần đóng.
    let state: StateProps;
    try {
      const raw = await this.store.readState(repository, issue);
      state = raw
        ? (JSON.parse(raw) as StateProps)
        : initialPhaseState(issue, StatePhase.INTAKE, 'merge');
    } catch {
      state = initialPhaseState(issue, StatePhase.INTAKE, 'merge');
    }

    // Đóng các solution PR liên quan (tránh đóng PR merge nếu trùng số).
    const solutionPrNumbers = new Set<number>();
    for (const sol of state.solutions) {
      if (sol.pr && sol.pr > 0) {
        solutionPrNumbers.add(sol.pr);
      }
    }

    for (const pr of solutionPrNumbers) {
      try {
        await this.octokit.rest.pulls.update({
          owner,
          repo,
          pull_number: pr,
          state: 'closed',
        });
        console.log(
          `::notice::Đã đóng solution PR #${pr} sau /merge issue #${issue}.`,
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(
          `::warning::Không đóng được solution PR #${pr}: ${message}`,
        );
      }
    }

    // Tạo PR từ nhánh issue/<issue> vào base branch.
    const title = `sdlc: merge issue #${issue} into ${baseBranch}`;
    const body = `Tạo PR từ nhánh \`issue/${issue}\` vào \`${baseBranch}\` qua lệnh /merge.\n\nKhông auto-merge, cần review của con người trước khi merge.`;
    let prNumber: number;
    try {
      const { data: pr } = await this.octokit.rest.pulls.create({
        owner,
        repo,
        title,
        body,
        head: headBranch,
        base: baseBranch,
      });
      prNumber = pr.number;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Lỗi: không tạo PR /merge từ \`${headBranch}\` vào \`${baseBranch}\`: ${message}`,
      );
    }

    // Cập nhật state: gắn combined_pr = số PR mới, đánh dấu solution đã combined.
    state.combined_pr = prNumber;
    state.updated_at = new Date().toISOString();
    state.updated_by = 'merge';
    for (const sol of state.solutions) {
      if (sol.pr && sol.pr > 0) {
        sol.status = 'combined';
      }
    }
    await this.store.writeState(repository, issue, JSON.stringify(state));

    console.log(
      `::notice::Đã tạo PR #${prNumber} từ \`issue/${issue}\` vào \`${baseBranch}\` cho issue #${issue}.`,
    );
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
