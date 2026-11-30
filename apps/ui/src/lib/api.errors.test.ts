import { afterEach, describe, expect, it, vi } from "vitest";
import { api, apiProblem } from "./api";

afterEach(() => vi.unstubAllGlobals());

const failWith = (status: number, body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status, statusText: "Bad Thing" })));

describe("api error handling", () => {
  it.each(["null", "[]", "\"text\"", "42", "not json"])("raises an ApiError with the status for a %s error body", async (body) => {
    failWith(502, body);
    const error = await api.get("/auth/session").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(apiProblem(error).status).toBe(502);
  });

  it("surfaces the problem detail from a well-formed error body", async () => {
    failWith(409, JSON.stringify({ detail: "Already exists", code: "dup" }));
    const error = await api.post("/auth/session", {}).catch((caught: unknown) => caught);
    expect((error as Error).message).toBe("Already exists");
    expect(apiProblem(error)).toMatchObject({ status: 409, code: "dup" });
  });
});
