import type { z } from 'zod';

import type { StateProps } from './StateModels';
import { StateSchema } from './StateSchema';

export class StateSchemaValidator {
  validate(json: unknown): z.SafeParseReturnType<StateProps, StateProps> {
    return StateSchema.safeParse(json);
  }

  isValid(json: unknown): boolean {
    return this.validate(json).success;
  }
}
