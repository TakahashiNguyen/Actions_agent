export enum CommandType {
  PO = '/po',
  ARCHITECT = '/architect',
  SECURITY = '/security',
  DEVOPS = '/devops',
  DEV = '/dev',
  TESTER = '/tester',
  QA = '/qa',
  AUTO = '/auto',
  CHOOSE = '/choose',
  COMBINE = '/combine',
  NEW = '/new',
  MERGE = '/merge',
  HELP = '/help',
}

export const ALL_COMMAND_TYPES: readonly CommandType[] =
  Object.values(CommandType);
export const VALID_COMMANDS: readonly string[] =
  ALL_COMMAND_TYPES as readonly string[];
