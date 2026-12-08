import { ENCRYPTED_TOKEN_PATTERN, HIDDEN_VALUE_LABEL } from './protected-values.constants';

export function maskProtectedValues(text: string): string {
  return text.replace(ENCRYPTED_TOKEN_PATTERN, HIDDEN_VALUE_LABEL);
}
