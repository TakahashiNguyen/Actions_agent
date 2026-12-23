import * as fs from 'fs';
import * as path from 'path';
import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import { ConfigReader } from '../scripts/claude_invoke';
import { StatePhase, type StateProps } from '../scripts/state';

import { CliCommands, initialPhaseState } from './CliCommands';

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

export function isProtected(file: string): boolean {
  return PROTECTED_PATTERNS.some(p => p.test(file));
}

function setOutput(name: string, value: string): void {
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
async function materializeSymlinks(dir: string): Promise<void> {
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
        await materializeSymlinks(full);
      } else {
        await fs.promises.cp(abs, full);
      }
    } else if (entry.isDirectory()) {
      await materializeSymlinks(full);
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
async function copyTransitiveDeps(stageNodeModules: string): Promise<void> {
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
          pkgJson = JSON.parse(await fs.promises.readFile(pkgJsonPath, 'utf8'));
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
          await materializeSymlinks(dest);
          continue;
        }
        await walk(full);
      }
    }
  }
  await walk(pnpmStore);
}

export class JobCommands extends CliCommands {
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
    await materializeSymlinks(path.join(stage, 'node_modules'));
    // Copy transitive dep (ví dụ @octokit/core) từ .pnpm store vào
    // runtime/node_modules để artifact hoàn toàn self-contained.
    await copyTransitiveDeps(path.join(stage, 'node_modules'));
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
    setOutput('is_fork', String(isFork));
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
    const touch = files.some(isProtected);
    setOutput('touch', String(touch));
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
      if (names.some(isProtected) || files.length < 100) {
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

  private async addWorkflowChangeLabel(target: number): Promise<void> {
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
    const input = `Issue #${issue}: ${title} | Body: ${body} | Comment: ${commentBody} | Command: ${command} | Solution: ${solution} | SolutionNum: ${solutionNum} | MergeBaseBranch: ${mergeBaseBranch || `issue/${issue}`}`;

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
    const state = initialPhaseState(
      issue,
      result === 'success' ? StatePhase.AWAITING_SELECTION : StatePhase.INTAKE,
      'aggregate-job',
    );
    await this.store.stateSave(JSON.stringify(state), issue);
    console.log(JSON.stringify(state));
  }

  /**
   * Lệnh /combine: merge hai PR nội bộ (không fork) lên branch
   * sdlc/issue-<n>/combined bằng simple-git (không child_process). Conflict
   * được role dev resolve theo COMBINE_MAX_ROUNDS vòng, có timeout; không
   * push, không auto-merge. Số PR n1+n2 trích từ comment (env COMMENT_BODY).
   */
  async combine(): Promise<void> {
    const issue = Number(
      process.env.ISSUE ?? process.env.SDLC_ISSUE_NUMBER ?? '0',
    );
    const defaultBranch = process.env.DEFAULT_BRANCH ?? '';
    const repository = process.env.GITHUB_REPOSITORY ?? '';
    if (!repository) {
      throw new Error('Lỗi: GITHUB_REPOSITORY chưa được thiết lập');
    }
    if (!defaultBranch) {
      throw new Error('Lỗi: DEFAULT_BRANCH chưa được thiết lập');
    }
    if (!Number.isInteger(issue) || issue <= 0) {
      throw new Error(
        `Lỗi: số issue không hợp lệ cho /combine, nhận: '${process.env.ISSUE}'`,
      );
    }

    // n1+n2 từ arg /combine trong comment (đúng như `command-arg` bash cũ).
    const commentBody = process.env.COMMENT_BODY ?? '';
    const arg = this.commands.extractArgument(commentBody, '/combine').trim();
    const [n1Raw, n2Raw] = arg.split('+').map(s => s.trim());
    const n1 = Number(n1Raw);
    const n2 = Number(n2Raw);
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 === n2) {
      throw new Error(
        `/combine cần định dạng <n>+<m> với n, m là số PR và n khác m, nhận: '${arg}'`,
      );
    }

    // Chỉ cho PR nội bộ (head repo == repo), không cho fork / không tồn tại.
    const p1Repo = await this.headRepo(n1);
    const p2Repo = await this.headRepo(n2);
    if (p1Repo !== repository || p2Repo !== repository) {
      throw new Error(
        `Không /combine PR từ fork hoặc PR không tồn tại (#${n1}, #${n2}).`,
      );
    }

    const p1Ref = await this.headRef(n1);
    const p2Ref = await this.headRef(n2);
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
        .map(s => s.trim())
        .filter(s => s.length > 0);
    };

    let p1Merged = false;
    let p2Merged = false;
    let resolved = false;
    let round = 0;
    const deadline = Date.now() + COMBINE_TIMEOUT_MIN * 60 * 1000;

    // Lặp cố định số vòng (COMBINE_MAX_ROUNDS) hoặc đến deadline; break ở trong thân.
    while (round < COMBINE_MAX_ROUNDS && Date.now() < deadline && !resolved) {
      if (!p1Merged && !(await hasMergeHead())) {
        try {
          await git.merge(['--no-ff', '--no-edit', `origin/${p1Ref}`]);
          p1Merged = true;
        } catch {
          // conflict: dev resolve + tăng remediation ở dưới.
        }
      }
      if (p1Merged && !p2Merged && !(await hasMergeHead())) {
        try {
          await git.merge(['--no-ff', '--no-edit', `origin/${p2Ref}`]);
          p2Merged = true;
        } catch {
          // conflict: dev resolve + tăng remediation ở dưới.
        }
      }
      if (p1Merged && p2Merged) {
        resolved = true;
        break;
      }
      if (round >= COMBINE_MAX_ROUNDS) {
        break;
      }
      if (Date.now() >= deadline) {
        console.log(
          `::warning::Đã hết timeout ${COMBINE_TIMEOUT_MIN} phút trước khi resolve conflict /combine.`,
        );
        break;
      }
      round++;

      const conflictFiles = await unmergedFiles();
      console.log(
        `::warning::Vòng ${round}/${COMBINE_MAX_ROUNDS}: conflict trên file: ${conflictFiles.join(', ') || '<không xác định>'}`,
      );

      if (conflictFiles.some(isProtected)) {
        await this.addWorkflowChangeLabel(issue);
        console.log(
          '::notice::Conflict chạm protected paths, đã gắn sdlc:workflow-change.',
        );
      }

      // Tăng vòng remediation trong state (API).
      const rKey = `combined_${n1}_${n2}`;
      await this.incrementRemediation(rKey, issue);

      // Role dev resolve conflict (giữ conflict markers, không push).
      await this.invokeRole(
        'dev',
        `Resolve merge conflict for /combine PR #${n1} + #${n2} on branch ${combinedBranch}. Conflict files: ${conflictFiles.join(', ') || 'none'}. Do NOT push, do NOT auto-merge. If conflict is structural (workflow/config/skills), consult Architect first. Report resolved or list remaining conflict files.`,
      ).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`::warning::Dev resolve conflict thất bại: ${message}`);
      });

      if ((await unmergedFiles()).length === 0) {
        if (await hasMergeHead()) {
          await git.raw(['commit', '--no-edit']);
        }
        if (!p1Merged) {
          p1Merged = true;
        } else if (!p2Merged) {
          p2Merged = true;
        }
      }
    }

    if (resolved) {
      console.log(
        `::notice::/combine PR #${n1} + #${n2} đã resolve trên branch ${combinedBranch}. KHÔNG auto-merge, cho người dùng tạo PR/review.`,
      );
      return;
    }

    const finalConflict = await unmergedFiles();
    throw new Error(
      `/combine PR #${n1} + #${n2} không tự resolve sau ${COMBINE_MAX_ROUNDS} vòng (hoặc hết timeout).\n` +
        `File còn conflict: ${finalConflict.join(', ') || '<không có>'}\n` +
        `Người dùng resolve thủ công trên branch ${combinedBranch}, rồi tạo PR và review. KHÔNG auto-merge, KHÔNG push branch gốc.`,
    );
  }

  /** Job notify: nhắc không auto-merge (thay block echo trong bash). */
  async notify(): Promise<void> {
    console.log('All merges require human action — no auto-merge.');
  }

  private async headRepo(pr: number): Promise<string> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    return data?.head?.repo?.full_name ?? '';
  }

  private async headRef(pr: number): Promise<string> {
    const [owner, repo] = this.splitRepository();
    const { data } = await this.octokit.rest.pulls
      .get({ owner, repo, pull_number: pr })
      .catch((): { data: null } => ({ data: null }));
    return data?.head?.ref ?? '';
  }

  private async incrementRemediation(
    key: string,
    issue: number,
  ): Promise<void> {
    let state: StateProps;
    try {
      state = await this.store.stateLoad(issue);
    } catch {
      state = initialPhaseState(issue, StatePhase.INTAKE, 'combine-job');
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
