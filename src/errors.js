// An AmpError (or anything) -> an ActionFailure in the four languages, shown
// in red by Gladys.

import { ActionFailure, ERRORS, localized } from './i18n.js';
import { AmpError } from './lyngdorf/amplifier.js';

export function failureOf(err) {
  if (err instanceof ActionFailure) {
    return err;
  }
  const entry = err instanceof AmpError ? ERRORS[err.code] : undefined;
  return new ActionFailure(localized(entry ?? ERRORS.unreachable));
}
