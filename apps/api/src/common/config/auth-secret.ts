const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER = /replace[-_ ]?with|changeme|change[-_ ]me|your[-_ ]?secret|example/i;

export function resolveAuthSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET env var is required");
  if (env.NODE_ENV === "production" && (secret.length < MIN_SECRET_LENGTH || PLACEHOLDER.test(secret))) {
    throw new Error(`BETTER_AUTH_SECRET must be a random value of at least ${MIN_SECRET_LENGTH} characters in production, not a placeholder`);
  }
  return secret;
}
