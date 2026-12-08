export const QUEUE_COMMAND_ACTIONS = ["retry"] as const;

export const MAX_PENDING_COMMANDS = 20;

export const COMMAND_TTL_MS = 10 * 60_000;

export const MAX_CLAIMED_COMMANDS = 10;

export const MAX_COMMAND_RESULT_LENGTH = 500;

export const DEFAULT_COMMAND_LIST_LIMIT = 50;
