import { z } from 'zod';

import { StatePhase } from './StatePhase';

export const SolutionEntrySchema = z.object({
  id: z.number().int().positive(),
  branch: z.string().min(1),
  pr: z.number().int().positive(),
  status: z.enum([
    'open',
    'choosing',
    'selected',
    'rejected',
    'combined',
    'failed',
    'gate-fail',
  ]),
  gate: z.enum(['pending', 'pass', 'fail', 'not-run']),
  rounds: z.number().int().nonnegative(),
});

export const StateSchema = z.object({
  version: z.number().int().positive(),
  issue: z.number().int().positive(),
  phase: z.nativeEnum(StatePhase),
  auto_step: z.number().int().nonnegative(),
  solutions: z.array(SolutionEntrySchema),
  selected: z.union([z.number(), z.null()]),
  combined_pr: z.union([z.number(), z.null()]),
  remediation: z.record(z.unknown()),
  updated_at: z.string().datetime(),
  updated_by: z.string().min(1),
});

export type StateSchemaOutput = z.infer<typeof StateSchema>;
