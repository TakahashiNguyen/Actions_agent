import { z } from 'zod';

import { GateResultSchema } from '../domain/GateResult';
import { RoleResultSchema } from '../domain/RoleResult';
import { SdLCStateSchema } from '../domain/SdLCState';
import { SolutionSchema } from '../domain/Solution';
import { CommandSchema } from '../scripts/commands';

export { CommandType } from '../scripts/commands';
export type { CommandProps } from '../scripts/commands';
export type {
  SolutionProps,
  SolutionStatus,
  SolutionGate,
} from '../domain/Solution';
export type { SdLCStateProps, SdLCPhase } from '../domain/SdLCState';
export type { RoleResultProps } from '../domain/RoleResult';
export type { GateResultProps, GateName } from '../domain/GateResult';

export const ValidCommands = z.enum([
  '/po',
  '/architect',
  '/security',
  '/devops',
  '/dev',
  '/tester',
  '/qa',
  '/auto',
  '/merge',
  '/help',
]);

export type ValidCommand = z.infer<typeof ValidCommands>;

export const domainSchemas = {
  command: CommandSchema,
  solution: SolutionSchema,
  sdlcState: SdLCStateSchema,
  roleResult: RoleResultSchema,
  gateResult: GateResultSchema,
} as const;
