import { DEFAULT_COMMAND_POLL_INTERVAL_MS, MAX_COMMAND_MESSAGE_LENGTH, QUEUE_COMMANDS_PATH } from "./queue-commands.constants.js";
import type { ClaimedCommand, CommandQueue, QueueCommandListener, QueueCommandOptions } from "./queue-commands.types.js";

interface Outcome {
  ok: boolean;
  message: string;
}

async function execute(command: ClaimedCommand, queues: Map<string, CommandQueue>): Promise<Outcome> {
  if (command.action !== "retry") return { ok: false, message: `Unsupported action: ${command.action}` };
  const queue = queues.get(command.queue);
  if (!queue) return { ok: false, message: "Queue is not enabled for remote commands in this service" };
  try {
    const job = await queue.getJob(command.jobId);
    if (!job) return { ok: false, message: "Job no longer exists" };
    await job.retry();
    return { ok: true, message: "Job moved back to waiting" };
  } catch (error) {
    return { ok: false, message: (error instanceof Error ? error.message : String(error)).slice(0, MAX_COMMAND_MESSAGE_LENGTH) };
  }
}

export function listenForQueueCommands(options: QueueCommandOptions): QueueCommandListener {
  const send = options.fetch ?? fetch;
  const queues = new Map(options.queues.map((queue) => [queue.name, queue]));
  const base = `${options.apiEndpoint.replace(/\/+$/, "")}/${QUEUE_COMMANDS_PATH}`;
  const request = (path: string, body?: unknown) =>
    send(`${base}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });

  let running = false;

  async function poll(): Promise<number> {
    if (running) return 0;
    running = true;
    try {
      const response = await request("claim");
      if (!response.ok) return 0;
      const { commands } = (await response.json()) as { commands?: ClaimedCommand[] };
      for (const command of commands ?? []) {
        const outcome = await execute(command, queues);
        await request(`${encodeURIComponent(command.id)}/result`, outcome);
      }
      return commands?.length ?? 0;
    } catch (error) {
      options.onError?.(error);
      return 0;
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => void poll(), options.intervalMs ?? DEFAULT_COMMAND_POLL_INTERVAL_MS);
  timer.unref?.();

  return { stop: () => clearInterval(timer), poll };
}
