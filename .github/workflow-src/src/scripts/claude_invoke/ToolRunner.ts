import type { Octokit } from '@octokit/rest';
import { execFile as nativeExecFile } from 'node:child_process';
import fs from 'node:fs';
import * as path from 'node:path';

/**
 * Tool runner cho tool-use loop của Claude (roles dev/architect/po).
 * Claude gọi tool qua Anthropic messages API; module này thực thi tool
 * an toàn: git (argv array, không shell) + tạo PR qua Octokit.
 *
 * Chặn: flag nguy hiểm (--force, --amend...), push vào branch protected
 * (main/master/develop/release/*), mask credential trong log.
 */

const GIT_DANGEROUS_FLAGS = new Set([
  '--force',
  '-f',
  '--force-with-lease',
  '--amend',
  '+:force',
]);

const PROTECTED_BRANCHES: string[] = ['main', 'master', 'develop'];

export class ToolRunner {
  /** Kiểm tra branch có phải branch protected (không cho push qua tool). */
  public static isProtectedBranch(branch: string): boolean {
    if (PROTECTED_BRANCHES.includes(branch)) {
      return true;
    }
    return branch.startsWith('release/');
  }

  /**
   * Kiểm tra lệnh git push có vi phạm quy tắc không:
   * - remote phải là 'origin'
   * - không được push branch protected (main/master/develop/release/*)
   * - refspec không được chứa force flag (e.g., +branch, +branch:branch)
   */
  public static checkPushSpec(spec: string): string | null {
    // Detect force prefix before splitting
    const isForce = spec.startsWith('+');
    const cleanSpec = isForce ? spec.slice(1) : spec;
    const parts = cleanSpec.split(':');
    const ref = parts.length === 2 ? parts[1] : cleanSpec;
    const branch = ref.replace(/^refs\/heads\//, '');
    if (branch === '') {
      return `refspec push không hợp lệ: '${spec}'`;
    }
    if (this.isProtectedBranch(branch)) {
      return `Cấm push vào branch protected: '${branch}'`;
    }
    if (isForce) {
      return `Cấm force push trong refspec: '${spec}'`;
    }
    return null;
  }

  /** Mask credential (scheme://user:token@host) trong argv trước khi log. */
  public static sanitizeArgv(argv: string[]): string[] {
    return argv.map(arg => {
      if (!arg.includes('://')) {
        return arg;
      }
      const parts = arg.split('://');
      if (parts.length < 2) {
        return arg;
      }
      const authPart = parts[1];
      if (authPart.includes('@')) {
        const atIdx = authPart.indexOf('@');
        const host = authPart.slice(atIdx + 1);
        return `${parts[0]}://<masked>@${host}`;
      }
      return `${parts[0]}://<masked>`;
    });
  }

  public static async runGitCommand(argv: string[]): Promise<string> {
    const cleanArgs = this.sanitizeArgv(argv);

    for (const arg of cleanArgs) {
      if (GIT_DANGEROUS_FLAGS.has(arg)) {
        throw new Error(`Cấm flag nguy hiểm cho git: '${arg}'.`);
      }
    }

    // Push: remote phải là 'origin', refspec không vi phạm protected branch.
    if (cleanArgs[0] === 'push') {
      const remote = cleanArgs[1];
      if (remote !== 'origin') {
        throw new Error(
          `Cấm push remote '${remote ?? ''}': chỉ được push vào 'origin'.`,
        );
      }
      for (let i = 2; i < cleanArgs.length; i += 1) {
        const arg = cleanArgs[i];
        if (arg.includes(':') || arg.startsWith('refs/')) {
          const err = this.checkPushSpec(arg);
          if (err !== null) {
            throw new Error(err);
          }
        }
      }
    }

    const [stdout, stderr] = await new Promise<string[]>(resolve => {
      nativeExecFile(
        'git',
        cleanArgs,
        { cwd: process.cwd() },
        (error, out, err) => {
          if (error) {
            resolve([out?.trim() ?? '', err?.trim() ?? error.message]);
          } else {
            resolve([out?.trim() ?? '', '']);
          }
        },
      );
    });

    if (stderr !== '') {
      throw new Error(`Lệnh git thất bại: ${stderr}`);
    }
    return stdout;
  }

  public static async createPullRequest(
    octokit: Octokit,
    args: Record<string, unknown>,
  ): Promise<string> {
    // Validate and extract required string parameters
    function getRequiredString(key: string): string {
      const value = args[key];
      if (typeof value !== 'string' || value === '') {
        throw new Error(`create_pull_request thiếu tham số string: ${key}.`);
      }
      return value;
    }

    function maskBearer(str: string): string {
      return str.replace(/Bearer\s+\S+/gi, 'Bearer <masked>');
    }

    const owner = getRequiredString('owner');
    const repo = getRequiredString('repo');
    const title = maskBearer(getRequiredString('title'));
    const body = maskBearer(getRequiredString('body'));
    const head = getRequiredString('head');
    const base = getRequiredString('base');

    let labelArg: string[] | undefined;
    const labels = args.labels;
    if (Array.isArray(labels)) {
      labelArg = labels.filter((l): l is string => typeof l === 'string');
    }

    const { data } = await octokit.rest.pulls.create({
      owner,
      repo,
      title,
      body,
      head,
      base,
      labels: labelArg,
    });
    return `Đã tạo PR #${String(data.number)}: ${title} (${head} → ${base})`;
  }

  /** Kiểm tra file (đường dẫn repo-relative) có chạm protected path không. */
  public static isProtectedPath(filePath: string): boolean {
    const norm = filePath.replace(/^\/+/, '').replace(/\\/g, '/');
    return /^\.github\//.test(norm) || /^sdlc\.config\.yml$/.test(norm);
  }

  /**
   * write_file chỉ được ghi trong tập path được phép (nếu truyền allowedPaths).
   * Dùng để gỡ conflict: Claude chỉ được sửa ĐÚNG các file conflicted (Q7),
   * không thể viết đè nội dung integration hoặc file khác.
   */
  public static async writeFileTool(
    args: Record<string, unknown>,
    allowedPaths?: Set<string>,
  ): Promise<string> {
    function required(key: 'path' | 'content'): string {
      const value = args[key];
      if (typeof value !== 'string') {
        throw new Error(`write_file thiếu tham số string: ${key}.`);
      }
      return value;
    }
    const rel = required('path');
    const content = required('content');
    // Chỉ cho ghi file trong repo (cwd), cấm protected paths (.github/**, sdlc.config.yml).
    const cwd = path.resolve(process.cwd());
    const resolved = path.resolve(cwd, rel);
    if (resolved !== cwd && !resolved.startsWith(cwd + path.sep)) {
      throw new Error(`write_file cấm đường dẫn ngoài repo: '${rel}'.`);
    }
    const norm = resolved.slice(cwd.length + 1);
    if (this.isProtectedPath(norm)) {
      throw new Error(`write_file cấm ghi protected path: '${norm}'.`);
    }
    if (allowedPaths !== undefined && !allowedPaths.has(norm)) {
      throw new Error(
        `write_file cấm ghi file không trong danh sách conflict: '${norm}'.`,
      );
    }
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, content);
    return `Đã ghi ${rel} (${content.length} ký tự).`;
  }

  /** Thực thi 1 tool theo JSON input do Claude gọi. Trả về chuỗi kết quả (không throw). */
  public static async runTool(
    toolName: string,
    input: Record<string, unknown>,
    octokit?: Octokit,
    allowedPaths?: Set<string>,
  ): Promise<string> {
    if (toolName === 'run_git_command') {
      const args = input.args;
      if (!Array.isArray(args)) {
        return 'run_git_command cần args là mảng string.';
      }
      const argv = args.filter((a): a is string => typeof a === 'string');
      if (argv.length < 1) {
        return 'run_git_command cần ít nhất 1 subcommand git.';
      }
      try {
        return await this.runGitCommand(argv);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return `Lỗi: ${message}`;
      }
    }

    if (toolName === 'create_pull_request') {
      if (octokit === undefined) {
        return 'Thiếu Octokit instance để tạo PR.';
      }
      try {
        return await this.createPullRequest(octokit, input);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return `Lỗi: ${message}`;
      }
    }

    if (toolName === 'write_file') {
      try {
        return await this.writeFileTool(input, allowedPaths);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return `Lỗi: ${message}`;
      }
    }

    return `Lỗi: tool không xác định '${toolName}'.`;
  }
}
