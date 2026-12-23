import * as cp from 'child_process';
import { z } from 'zod';

import { AcceptCommandMap } from './AcceptCommandMap';

const NonEmptyString = z.string().min(1);
const INSTALL_TIMEOUT_MS = 5 * 60 * 1000;

export interface PluginInstallResult {
  plugin: string;
  success: boolean;
  error?: string;
}

/** Runner thực thi lệnh cài plugin; inject được để test đơn vị. */
export type PluginRunner = (
  cmd: string,
  args: string[],
) => Promise<{ ok: boolean; error?: string }>;

export interface PluginInstallerProps {
  acceptCommandMap?: AcceptCommandMap;
  /** Binary CLI dùng để cài plugin (mặc định `claude`). */
  cmd?: string;
  /** Runner thực thi lệnh; mặc định dùng child_process. */
  run?: PluginRunner;
}

/**
 * Cài plugin bằng cách spawn `claude plugin install --yes [--accept-command] <plugin>`
 * qua child_process (theo role đọc từ sdlc.config.yml).
 * Hỗ trợ bypass bằng env `SDLC_SKIP_PLUGIN_INSTALL=1`.
 */
export class PluginInstaller {
  private readonly acceptCommandMap: AcceptCommandMap;
  private readonly cmd: string;
  private readonly run: PluginRunner;

  private static defaultRunner: PluginRunner = (cmd, args) =>
    new Promise(resolve => {
      cp.execFile(cmd, args, { timeout: INSTALL_TIMEOUT_MS }, error => {
        if (error) {
          resolve({
            ok: false,
            error: `Cài plugin thất bại: ${error.message}`,
          });
        } else {
          resolve({ ok: true });
        }
      });
    });

  constructor(props: PluginInstallerProps = {}) {
    this.acceptCommandMap = props.acceptCommandMap ?? new AcceptCommandMap();
    this.cmd = props.cmd ?? 'claude';
    this.run = props.run ?? PluginInstaller.defaultRunner;
  }

  async install(
    plugins: string[],
    role: string,
  ): Promise<{ results: PluginInstallResult[]; skipped: boolean }> {
    z.array(z.string().min(1)).parse(plugins);
    NonEmptyString.parse(role);

    if (process.env.SDLC_SKIP_PLUGIN_INSTALL === '1') {
      console.log(
        `::group::Bỏ qua cài plugin cho role ${role} (SDLC_SKIP_PLUGIN_INSTALL=1)`,
      );
      console.log('::endgroup::');
      return { results: [], skipped: true };
    }

    console.log(
      `::group::Cài plugin Claude cho role ${role}: ${plugins.join(' ')}`,
    );
    const results: PluginInstallResult[] = [];

    for (const plugin of plugins) {
      const accept = this.acceptCommandMap.get(plugin);
      const args = ['plugin', 'install', '--yes'];
      if (accept !== undefined && accept !== null) {
        args.push('--accept-command', accept);
      }
      args.push(plugin);

      console.log(`Đang cài plugin: ${plugin}`);
      const { ok, error } = await this.run(this.cmd, args);
      if (!ok) {
        console.error(`::error::${error ?? 'không rõ lý do'}`);
      }
      results.push({ plugin, success: ok, error: ok ? undefined : error });
    }

    console.log('::endgroup::');
    return { results, skipped: false };
  }
}
