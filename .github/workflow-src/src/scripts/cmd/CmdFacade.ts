import * as z from 'zod';
import { ArgsExtractor } from './ArgsExtractor';
import { CommandParser } from './CommandParser';
import { ForkChecker } from './ForkChecker';
import { PermissionChecker } from './PermissionChecker';

export interface CmdFacadeProps {
  githubRepository?: string;
}

export const CmdFacadePropsSchema = z.object({
  githubRepository: z.string().min(1).optional(),
});

// Facade điều phối các thao tác xử lý lệnh/cmd.
export class CmdFacade {
  private readonly permissionChecker: PermissionChecker;
  private readonly forkChecker: ForkChecker;

  constructor(props: CmdFacadeProps = {}) {
    const parsed = CmdFacadePropsSchema.parse(props);
    this.permissionChecker = new PermissionChecker({
      githubRepository: parsed.githubRepository,
    });
    this.forkChecker = new ForkChecker({
      githubRepository: parsed.githubRepository,
    });
  }

  parseCommand(body: string): string | null {
    const validatedBody = z.string().parse(body);
    const parser = new CommandParser({ body: validatedBody });
    return parser.parseCommand();
  }

  chooseArgs(cmd: string, args: string[]): string {
    const extractor = new ArgsExtractor({ cmd, args });
    return extractor.chooseArgs();
  }

  combineArgs(cmd: string, args: string[]): string {
    const extractor = new ArgsExtractor({ cmd, args });
    return extractor.combineArgs();
  }

  async authorPermission(user: string): Promise<string> {
    return this.permissionChecker.authorPermission(user);
  }

  async isWriteUser(user: string): Promise<boolean> {
    return this.permissionChecker.isWriteUser(user);
  }

  async isForkPr(number: number | string): Promise<boolean> {
    return this.forkChecker.isForkPr(number);
  }
}
