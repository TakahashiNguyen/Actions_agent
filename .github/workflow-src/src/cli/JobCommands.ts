import * as fs from 'fs';
import * as path from 'path';

import { ConfigReader } from '../scripts/claude_invoke';
import { PoComment } from '../scripts/po/PoComment';
import { PoFlow, type PoRoundInput } from '../scripts/po/PoFlow';
import { StatePhase, type StateProps } from '../scripts/state';

import { CliCommands } from './CliCommands';
import { JobCombineLogic } from './JobCombineLogic';

/** Số vòng tự gỡ conflict tối đa trước khi dừng an toàn (Q7). */
export const PO_MAX_CONFLICT_RETRIES = 2;

/**
 * Các lệnh chạy trong jobs GitHub Actions — thay toàn bộ logic bash của
 * sdlc-dispatcher.yml. Mỗi lệnh đọc input từ env (workflow set) rồi thực thi
 * qua Octokit / simple-git; YAML chỉ còn 1 dòng `node "${CLI}" <cmd>`, không
 * có shell logic.
 *
 *  - build:            stage-artifact
 *  - check-fork:       fork-check
 *  - protected-paths:  protected-paths
 *  - intake:           intake
 *  - solutions:        run-roles
 *  - aggregate:        aggregate-save
 *  - dispatch:         combine + notify
 */

export const SDLC_ROLES = [
  'intake',
  'po',
  'architect',
  'security',
  'devops',
  'dev',
  'tester',
  'qa',
] as const;

export const COMBINE_TIMEOUT_MIN = 30;
export const COMBINE_MAX_ROUNDS = 2;

export const PROTECTED_PATTERNS = [/^\.github\//, /^sdlc\.config\.yml$/];

export class JobCommands extends CliCommands {
  public static isProtected(file: string): boolean {
    return PROTECTED_PATTERNS.some(p => p.test(file));
  }

  private static setOutput(name: string, value: string): void {
    const output = process.env.GITHUB_OUTPUT;
    if (output !== undefined) {
      fs.appendFileSync(output, `${name}=${value}\n`);
    } else {
      console.log(`${name}=${value}`);
    }
  }

  /**
   * Duyệt toàn bộ cây thư mục đã copy, thay mọi symlink còn sót lại (do pnpm tạo
   * symlink lồng bên trong package folder) bằng bản copy thật của mục tiêu.
   * Tránh ERR_MODULE_NOT_FOUND đối với transitive dep (ví dụ @octokit/core)
   * khi artifact được giải nén trên runner không có .pnpm store.
   */
  private static async materializeSymlinks(dir: string): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        const target = await fs.promises.readlink(full);
        const abs = path.resolve(dir, target);
        const stat = await fs.promises.stat(abs);
        await fs.promises.rm(full, { recursive: true, force: true });
        if (stat.isDirectory()) {
          await fs.promises.cp(abs, full, { recursive: true });
          await JobCommands.materializeSymlinks(full);
        } else {
          await fs.promises.cp(abs, full);
        }
      } else if (entry.isDirectory()) {
        await JobCommands.materializeSymlinks(full);
      }
    }
  }

  /**
   * pnpm không hoist transitive dep lên node_modules cấp cao nhất
   * (ví dụ @octokit/core chỉ nằm trong .pnpm store). Quét đệ quy toàn bộ
   * .pnpm store, copy mỗi package theo `name` duy nhất vào
   * runtime/node_modules/, rồi materialize symlinks lồng. Điều này làm artifact
   * hoàn toàn self-contained, không cần .pnpm store trên runner.
   */
  private static async copyTransitiveDeps(
    stageNodeModules: string,
  ): Promise<void> {
    const pnpmStore = path.join('.github/workflow-src/node_modules/.pnpm');
    const copied = new Set<string>();
    async function walk(dir: string): Promise<void> {
      let entries: string[];
      try {
        entries = await fs.promises.readdir(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry);
        let stat: fs.Stats;
        try {
          stat = await fs.promises.stat(full);
        } catch {
          continue;
        }
        if (stat.isSymbolicLink()) {
          let target: string;
          try {
            target = await fs.promises.readlink(full);
          } catch {
            continue;
          }
          const abs = path.resolve(dir, target);
          try {
            stat = await fs.promises.stat(abs);
          } catch {
            continue;
          }
          if (stat.isDirectory()) {
            await walk(abs);
          }
          continue;
        }
        if (stat.isDirectory()) {
          const pkgJsonPath = path.join(full, 'package.json');
          let pkgJson: { name?: string } | null = null;
          try {
            pkgJson = JSON.parse(
              await fs.promises.readFile(pkgJsonPath, 'utf8'),
            );
          } catch {
            /* không phải package */
          }
          if (
            pkgJson !== null &&
            pkgJson.name !== undefined &&
            !copied.has(pkgJson.name)
          ) {
            copied.add(pkgJson.name);
            const dest = path.join(stageNodeModules, pkgJson.name);
            try {
              await fs.promises.access(dest);
              continue;
            } catch {
              /* copy xuống dưới */
            }
            await fs.promises.cp(full, dest, { recursive: true });
            await JobCommands.materializeSymlinks(dest);
            continue;
          }
          await walk(full);
        }
      }
    }
    await walk(pnpmStore);
  }
  /** Job build: stage dist + node_modules thành 1 thư mục cho upload-artifact. */
  async stageArtifact(): Promise<void> {
    const stage = '.github/workflow-src/.runtime';
    await fs.promises.rm(stage, { recursive: true, force: true });
    await fs.promises.mkdir(stage, { recursive: true });
    await fs.promises.cp('.github/workflow-src/dist', stage, {
      recursive: true,
    });
    // pnpm đặt symlink node_modules/<pkg> -> .pnpm/... (tuyệt đối). Nếu giữ
    // symlink thì artifact trên runner không resolve được module phụ thuộc
    // (ERR_MODULE_NOT_FOUND @octokit/core). Dùng dereference:true để copy
    // bản thân mục đích của mỗi symlink thành file/thư mục thật, artifact
    // hoàn toàn self-contained, không cần .pnpm và không cần symlink.
    await fs.promises.cp(
      '.github/workflow-src/node_modules',
      path.join(stage, 'node_modules'),
      { recursive: true, dereference: true },
    );
    // Materialize mọi symlink còn sót lại bên trong package folder (pnpm tạo
    // symlink lồng cho transitive dep) để artifact chạy độc lập.
    await JobCommands.materializeSymlinks(path.join(stage, 'node_modules'));
    // Copy transitive dep (ví dụ @octokit/core) từ .pnpm store vào
    // runtime/node_modules để artifact hoàn toàn self-contained.
    await JobCommands.copyTransitiveDeps(path.join(stage, 'node_modules'));
    console.log(`::notice::Đã stage runtime artifact vào ${stage}.`);
  }

  /** Job check-fork: fork PR = head.repo != base repo khi event pull_request. */
  async forkCheck(): Promise<void> {
    const eventName = process.env.EVENT_NAME ?? '';
    const headRepo = process.env.HEAD_REPO ?? '';
    const baseRepo = process.env.BASE_REPO ?? '';
    const isFork =
      eventName === 'pull_request' &&
      headRepo.length > 0 &&
      headRepo !== baseRepo;
    JobCommands.setOutput('is_fork', String(isFork));
    console.log(`::notice::Fork check: is_fork=${isFork}.`);
  }

  /**
   * Job protected-paths: list file của PR qua API (thay `git diff`), chạm
   * .github/** hay sdlc.config.yml thì gắn label sdlc:workflow-change.
   * Số PR từ env PR_NUMBER (workflow set).
   */
  async protectedPaths(): Promise<void> {
    const prRaw = process.env.PR_NUMBER ?? '';
    const prNumber = Number(prRaw);
    if (!Number.isInteger(prNumber) || prNumber <= 0) {
      throw new Error(`Lỗi: env PR_NUMBER phải là số PR, nhận: '${prRaw}'`);
    }
    const [owner, repo] = this.splitRepository();

    // Duyệt đủ file của PR (bảo toàn git diff --name-only, có phân trang).
    const files = await this.prFileNames(owner, repo, prNumber);
    const touch = files.some(JobCommands.isProtected);
    JobCommands.setOutput('touch', String(touch));
    console.log(`::notice::Protected paths touched: ${touch}.`);

    if (touch) {
      const labels = await this.labelsOutput(prNumber);
      if (!labels.includes('sdlc:workflow-change')) {
        await this.addWorkflowChangeLabel(prNumber);
        console.log(
          '::notice::Đã gắn label sdlc:workflow-change vì PR chạm protected paths. Cần review con người trước khi merge.',
        );
      }
    }
  }

  /** Lấy toàn bộ tên file của PR (phân trang), dừng sớm nếu chạm protected. */
  private async prFileNames(
    owner: string,
    repo: string,
    pr: number,
  ): Promise<string[]> {
    const names: string[] = [];
    let page = 1;
    for (; page <= 10; page++) {
      const { data: files } = await this.octokit.rest.pulls.listFiles({
        owner,
        repo,
        pull_number: pr,
        per_page: 100,
        page,
      });
      names.push(...files.map(f => f.filename ?? ''));
      if (names.some(JobCommands.isProtected) || files.length < 100) {
        break;
      }
    }
    return names;
  }

  private async labelsOutput(pr: number): Promise<string[]> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.issues.listLabelsOnIssue({
      owner,
      repo,
      issue_number: pr,
      per_page: 100,
    });
    return data.map(l => l.name);
  }

  public async addWorkflowChangeLabel(target: number): Promise<void> {
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: target,
      labels: ['sdlc:workflow-change'],
    });
  }

  /**
   * Job intake: gọi role intake cho issue mới. Input ghép đúng format
   * "Issue #<n>: <title> | Body: <body>" (thay dòng INPUT trong bash).
   * Sau khi invoke role: đăng comment intake + state phase INTAKE + gắn label
   * sdlc:intake + tạo nhánh tích hợp issue-<n>/integration từ default branch.
   */
  async intake(): Promise<void> {
    const issue = Number(process.env.SDLC_ISSUE_NUMBER ?? '');
    if (!Number.isInteger(issue) || issue <= 0) {
      throw new Error(
        `Lỗi: SDLC_ISSUE_NUMBER không hợp lệ cho intake, nhận: '${process.env.SDLC_ISSUE_NUMBER}'`,
      );
    }
    const title = process.env.ISSUE_TITLE ?? '';
    const body = process.env.ISSUE_BODY ?? '';
    const input = `Issue #${issue}: ${title} | Body: ${body}`;
    const output = await this.invokeRole('intake', input);

    // Post intake output + state INTAKE as single bot comment
    const state = initialPhaseState(issue, StatePhase.INTAKE, 'intake-job');
    await this.store.postWithState(output, state, issue);

    // Apply sdlc:intake label
    const [owner, repo] = this.splitRepository();
    await this.octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: issue,
      labels: ['sdlc:intake'],
    });

    // Tạo nhánh tích hợp issue-<issue>/integration từ default branch
    const integrationBranch = `issue-${issue}/integration`;
    const defaultBranch = process.env.DEFAULT_BRANCH ?? 'main';
    await this.createIntegrationBranch(issue, integrationBranch, defaultBranch);

    console.log(
      `::notice::Đã đăng phân tích intake + state (marker comment), gắn label sdlc:intake và tạo nhánh ${integrationBranch} cho issue #${issue}.`,
    );
    process.stdout.write(`${output}\n`);
  }

  /** Tạo/cập nhật nhánh tích hợp issue-<issue>/integration từ default branch và push lên remote. */
  private async createIntegrationBranch(
    issue: number,
    branch: string,
    defaultBranch: string,
  ): Promise<void> {
    const git = simpleGit(process.cwd());
    await git.addConfig('user.name', 'github-actions[bot]');
    await git.addConfig(
      'user.email',
      '41898282+github-actions[bot]@users.noreply.github.com',
    );
    await git.fetch('origin', defaultBranch);
    await git.checkout(['-B', branch, `origin/${defaultBranch}`]);
    await git.push('origin', branch);
    console.log(
      `::notice::Đã tạo nhánh tích hợp ${branch} từ ${defaultBranch} cho issue #${issue}.`,
    );
  }

  /**
   * Job solutions (mỗi matrix item): chạy 8 role theo thứ tự; role nào fail
   * thì dừng với exit code 1 (thay vòng for + if trong bash).
   */
  async runRoles(): Promise<void> {
    const issue = Number(process.env.SDLC_ISSUE_NUMBER ?? '');
    const command = process.env.COMMAND ?? '';
    const commentBody = process.env.COMMENT_BODY ?? '';
    const title = process.env.ISSUE_TITLE ?? '';
    const body = process.env.ISSUE_BODY ?? '';
    const solution = process.env.SOLUTION ?? '';
    const mergeBaseBranch =
      ConfigReader.getMergeBaseBranch() ?? process.env.MERGE_BASE_BRANCH ?? '';
    const solutionNum = solution.replace('sol-', '');
    // MergeBaseBranch = nhánh tích hợp issue-<n>/integration (contract mới).
    const input = `Issue #${issue}: ${title} | Body: ${body} | Comment: ${commentBody} | Command: ${command} | Solution: ${solution} | SolutionNum: ${solutionNum} | MergeBaseBranch: ${mergeBaseBranch || PoComment.integrationBranch(issue)}`;

    for (const role of SDLC_ROLES) {
      console.log(`=== Running role: ${role} for ${solution} ===`);
      try {
        const output = await this.invokeRole(role, input);
        process.stdout.write(`${output}\n`);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(
          `::error::Role ${role} failed for ${solution}: ${message}`,
        );
        process.exitCode = 1;
        return;
      }
    }
  }

  /**
   * Job aggregate: build state theo kết quả solutions rồi lưu TRỰC TIẾP vào
   * marker ẩn trên comment state (thay `aggregate` + `state-save` + file /tmp).
   */
  async aggregateSave(): Promise<void> {
    const issue = Number(process.env.SDLC_ISSUE_NUMBER ?? '');
    const result = process.env.SOLUTIONS_RESULT ?? '';
    if (!Number.isInteger(issue) || issue <= 0) {
      throw new Error(
        `Lỗi: SDLC_ISSUE_NUMBER không hợp lệ cho aggregate, nhận: '${process.env.SDLC_ISSUE_NUMBER}'`,
      );
    }
    if (result !== 'success' && result !== 'failure') {
      throw new Error(
        `Lỗi: SOLUTIONS_RESULT phải là 'success' hoặc 'failure', nhận: '${result}'`,
      );
    }
    const state = CliCommands.initialPhaseState(
      issue,
      result === 'success' ? StatePhase.AWAITING_SELECTION : StatePhase.INTAKE,
      'aggregate-job',
    );
    await this.store.stateSave(JSON.stringify(state), issue);
    console.log(JSON.stringify(state));
  }

  async combine(): Promise<void> {
    await JobCombineLogic.run(this);
  }

  /**
   * Job `po-run`: entrypoint cho /po (feedback) và /po accept.
   * Logic phức tạp nằm ở PoFlow (file riêng) — class giữ entry + auth/handler.
   */
  async poRun(): Promise<void> {
    const issue = Number(process.env.SDLC_ISSUE_NUMBER ?? '');
    if (!Number.isInteger(issue) || issue <= 0) {
      throw new Error(
        `Lỗi: SDLC_ISSUE_NUMBER không hợp lệ cho po-run, nhận: '${process.env.SDLC_ISSUE_NUMBER}'`,
      );
    }
    const input: PoRoundInput = {
      issue,
      body: process.env.COMMENT_BODY ?? '',
      actor: process.env.COMMENT_USER ?? '',
      defaultBranch: process.env.DEFAULT_BRANCH ?? '',
    };
    await PoFlow.run(this, input);
  }

  /** Job notify: nhắc không auto-merge (thay block echo trong bash). */
  async notify(): Promise<void> {
    console.log('All merges require human action — no auto-merge.');
  }

  public async headRepo(pr: number): Promise<string> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    return data?.head?.repo?.full_name ?? '';
  }

  public async headRef(pr: number): Promise<string> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    return data?.head?.ref ?? '';
  }

  public async incrementRemediation(key: string, issue: number): Promise<void> {
    let state: StateProps;
    try {
      state = await this.store.stateLoad(issue);
    } catch {
      state = CliCommands.initialPhaseState(
        issue,
        StatePhase.INTAKE,
        'combine-job',
      );
    }
    const current = Number(state.remediation?.[key] ?? 0);
    state.remediation = state.remediation ?? {};
    state.remediation[key] = Number.isInteger(current) ? current + 1 : 1;
    state.updated_at = new Date().toISOString();
    state.updated_by = 'combine-job';
    await this.store.stateSave(JSON.stringify(state), issue);
    console.log(`::notice::Đã tăng remediation_rounds cho ${key}.`);
  }
}
// trigger
