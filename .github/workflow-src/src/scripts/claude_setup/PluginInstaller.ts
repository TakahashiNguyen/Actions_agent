import { z } from 'zod';
import { AcceptCommandMap } from './AcceptCommandMap';

const NonEmptyString = z.string().min(1);

export interface PluginInstallResult {
  plugin: string;
  success: boolean;
  error?: string;
}

export interface PluginInstallerProps {
  acceptCommandMap?: AcceptCommandMap;
}

/**
 * Cài plugin qua `claude plugin install --yes [--accept-command] <plugin>`.
 * Hỗ trợ bypass bằng env `SDLC_SKIP_PLUGIN_INSTALL=1`.
 *
 * Lưu ý: `@anthropic-ai/claude-code` chỉ là wrapper CLI, không expose Node SDK
 * để cài plugin, và dự án cấm `child_process`. Do đó phần cài thực tế không thể
 * tự động qua Node — ném lỗi rõ ràng khuyên cài qua CLI thủ công hoặc bật
 * SDLC_SKIP_PLUGIN_INSTALL=1.
 */
export class PluginInstaller {
  private readonly acceptCommandMap: AcceptCommandMap;

  constructor(props: PluginInstallerProps = {}) {
    this.acceptCommandMap = props.acceptCommandMap ?? new AcceptCommandMap();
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
      console.log(`Đang cài plugin: ${plugin}`);
      const accept = this.acceptCommandMap.get(plugin);
      const success = false;
      let error: string | undefined;

      try {
        // Không thể gọi `claude plugin install` từ Node mà không dùng child_process,
        // và @anthropic-ai/claude-code không expose API cài plugin. Báo lỗi rõ ràng.
        throw new Error(
          'Không thể cài plugin qua Node SDK (cấm child_process). Hãy cài thủ công bằng lệnh: ' +
            `claude plugin install --yes${accept ? ` --accept-command ${accept}` : ''} ${plugin}`,
        );
      } catch (err: unknown) {
        error = err instanceof Error ? err.message : String(err);
        console.error(`::error::${error}`);
      }

      results.push({ plugin, success, error });
    }

    console.log('::endgroup::');
    return { results, skipped: false };
  }
}
