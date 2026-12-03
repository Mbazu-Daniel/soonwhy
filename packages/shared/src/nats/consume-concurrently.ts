export async function consumeConcurrently<T>(
  messages: AsyncIterable<T>,
  concurrency: number,
  handle: (message: T) => Promise<void>,
): Promise<void> {
  const iterator = messages[Symbol.asyncIterator]();
  const workerCount = Number.isFinite(concurrency)
    ? Math.max(1, Math.floor(concurrency))
    : 1;
  const worker = async () => {
    while (true) {
      const next = await iterator.next();
      if (next.done) return;
      await handle(next.value);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, worker));
}
