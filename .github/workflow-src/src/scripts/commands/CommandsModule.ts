import type { Command } from './Command';
import { CommandArgumentExtractor } from './CommandArgumentExtractor';
import { CommandHelpRenderer } from './CommandHelpRenderer';
import { CommandParser } from './CommandParser';
import { CommandValidator } from './CommandValidator';
import { PermissionChecker } from './PermissionChecker';

export class CommandsModule {
  private readonly parser = new CommandParser();
  private readonly extractor = new CommandArgumentExtractor();
  private readonly validator = new CommandValidator();
  private readonly helpRenderer = new CommandHelpRenderer();
  private permissionChecker?: PermissionChecker;

  // Lazy: PermissionChecker cần GITHUB_REPOSITORY, chỉ tạo khi thực sự gọi
  // quyền (để CLI không vỡ ở các lệnh không cần repo env).
  private get checker(): PermissionChecker {
    if (!this.permissionChecker) {
      this.permissionChecker = new PermissionChecker();
    }
    return this.permissionChecker;
  }

  parseCommand(body: string): Command | null {
    return this.parser.parseCommand(body);
  }

  extractArgument(body: string, cmd: string): string {
    return this.extractor.extractArgument(body, cmd);
  }

  validate(cmd: string): { valid: boolean; error?: string } {
    return this.validator.validate(cmd);
  }

  renderHelp(): string {
    return this.helpRenderer.render();
  }

  authorPermission(user: string): Promise<string> {
    return this.checker.authorPermission(user);
  }

  isWriteUser(user: string): Promise<boolean> {
    return this.checker.isWriteUser(user);
  }
}
