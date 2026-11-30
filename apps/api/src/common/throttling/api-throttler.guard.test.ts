import { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { ApiThrottlerGuard } from "./api-throttler.guard";

async function harness(limit: number) {
  const counts = new Map<string, number>();
  const storage = {
    increment: async (key: string, ttl: number, max: number) => {
      const totalHits = (counts.get(key) ?? 0) + 1;
      counts.set(key, totalHits);
      return { totalHits, timeToExpire: ttl, isBlocked: totalHits > max, timeToBlockExpire: 0 };
    },
  };
  const options = { throttlers: [{ name: "burst", ttl: 1000, limit }] };
  const guard = new ApiThrottlerGuard(options as never, storage as never, new Reflector());
  await guard.onModuleInit();
  const call = async (headers: Record<string, string>, ip = "9.9.9.9") => {
    const request = { ip, url: "/api/v1/organization/o/logs", headers };
    const response = { header: () => undefined, setHeader: () => undefined };
    const context = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }), getHandler: () => () => undefined, getClass: () => class {} } as unknown as ExecutionContext;
    return (guard as unknown as { handleRequest(props: unknown): Promise<boolean> }).handleRequest({
      context, limit, ttl: 1000, blockDuration: 1000, throttler: { name: "burst" },
      getTracker: (req: never) => (guard as never as { getTracker(r: never): Promise<string> }).getTracker(req),
      generateKey: (_c: unknown, tracker: string, name: string) => `${name}:${tracker}`,
    });
  };
  return { call };
}

describe("per-address ceiling", () => {
  it("still isolates two real credentials behind one address", async () => {
    const { call } = await harness(2);
    expect(await call({ "x-api-key": "a" })).toBe(true);
    expect(await call({ "x-api-key": "a" })).toBe(true);
    await expect(call({ "x-api-key": "a" })).rejects.toThrow();
    expect(await call({ "x-api-key": "b" })).toBe(true);
  });

  it("stops one address that rotates a fresh bogus credential on every request", async () => {
    const { call } = await harness(2);
    let rejectedAt = -1;
    for (let index = 0; index < 100 && rejectedAt < 0; index += 1) {
      try {
        await call({ "x-api-key": `bogus-${index}` });
      } catch {
        rejectedAt = index;
      }
    }
    expect(rejectedAt).toBe(40);
  });
});
