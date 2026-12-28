import { z } from 'zod';
import { ValidationError } from './errors.js';

/**
 * Parses input with a Zod schema and throws a consistent 422 error.
 */
export function parse(schema, data, message = 'Validation failed') {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_form';
      if (!details[key]) details[key] = issue.message;
    }
    throw new ValidationError(message, details);
  }
  return result.data;
}

export function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const idParamSchema = z.object({ id: z.string().uuid('Invalid identifier.') });

export function idParam(req) {
  return parse(idParamSchema, req.params, 'Invalid identifier.').id;
}
