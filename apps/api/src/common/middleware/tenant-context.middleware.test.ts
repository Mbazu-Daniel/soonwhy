import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TenantContextMiddleware } from "./tenant-context.middleware";

const { getSession, limit } = vi.hoisted(() => ({ getSession: vi.fn(), limit: vi.fn() }));

vi.mock("../config/better-auth.config", () => ({ auth: { api: { getSession } } }));
vi.mock("../db", () => ({
  db: {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit }) }), where: () => ({ limit }) }) }),
    execute: vi.fn(),
  },
}));



const request = (extra: Record<string, unknown> = {}) =>
  ({
    headers: { authorization: "Bearer token" },
    originalUrl: "/api/v1/organization/01a1c62c-157e-7123-bb7b-677072297070/projects",
    ...extra,
  }) as never;

describe("TenantContextMiddleware", () => {
  beforeEach(() => {
    getSession.mockReset();
    limit.mockReset();
  });

  it("rejects a non-member with 403 so the browser keeps its session", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    limit.mockResolvedValue([]);
    await expect(new TenantContextMiddleware().use(request(), {} as never, vi.fn())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a deleted organization with 403", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    limit.mockResolvedValue([{ role: "owner", deletedAt: new Date() }]);
    await expect(new TenantContextMiddleware().use(request(), {} as never, vi.fn())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a project that belongs to another organization with 404", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    limit.mockResolvedValueOnce([{ role: "member", deletedAt: null }]).mockResolvedValueOnce([]);
    const req = request({ originalUrl: "/api/v1/organization/org-a/projects/foreign-project/services" });
    await expect(new TenantContextMiddleware().use(req, {} as never, vi.fn())).rejects.toBeInstanceOf(NotFoundException);
  });

  it("rejects a foreign projectId given as a query parameter", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    limit.mockResolvedValueOnce([{ role: "member", deletedAt: null }]).mockResolvedValueOnce([]);
    const req = request({ originalUrl: "/api/v1/organization/org-a/environments?projectId=foreign-project" });
    await expect(new TenantContextMiddleware().use(req, {} as never, vi.fn())).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lets a project of the organization through", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    limit.mockResolvedValueOnce([{ role: "member", deletedAt: null }]).mockResolvedValueOnce([{ id: "p1" }]);
    const next = vi.fn();
    const req = request({ originalUrl: "/api/v1/organization/org-a/projects/p1/services" });
    await new TenantContextMiddleware().use(req, {} as never, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it("lets an unauthenticated request through for the guards to answer", async () => {
    const next = vi.fn();
    await new TenantContextMiddleware().use({ headers: {} } as never, {} as never, next);
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("TenantContextMiddleware with a session cookie", () => {
  const cookie = "better-auth.session_token=abc.def";
  const cookieRequest = (method: string, headers: Record<string, string> = {}) =>
    ({ method, headers: { cookie, ...headers }, originalUrl: "/api/v1/auth/session" }) as never;

  beforeEach(() => {
    getSession.mockReset();
    limit.mockReset();
    process.env.FRONTEND_URL = "https://app.example.com";
  });

  it("signs a dashboard read in from the cookie alone", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    const req = cookieRequest("GET") as { user?: { id: string } };
    const next = vi.fn();
    await new TenantContextMiddleware().use(req as never, {} as never, next);
    expect(getSession).toHaveBeenCalledWith({ headers: { cookie } });
    expect(req.user).toEqual({ id: "u1" });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("signs a dashboard write in from the cookie", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" } });
    const req = cookieRequest("POST", { origin: "https://app.example.com" }) as { user?: { id: string } };
    await new TenantContextMiddleware().use(req as never, {} as never, vi.fn());
    expect(req.user).toEqual({ id: "u1" });
  });

  it("hands a cookie session to downstream code as a bearer token", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" }, session: { token: "tok" } });
    const req = cookieRequest("GET") as { headers: Record<string, string> };
    await new TenantContextMiddleware().use(req as never, {} as never, vi.fn());
    expect(req.headers.authorization).toBe("Bearer tok");
  });

  it("does not overwrite a bearer token the caller already sent", async () => {
    getSession.mockResolvedValue({ user: { id: "u1" }, session: { token: "cookie-token" } });
    const req = cookieRequest("GET", { authorization: "Bearer sent" }) as { headers: Record<string, string> };
    await new TenantContextMiddleware().use(req as never, {} as never, vi.fn());
    expect(req.headers.authorization).toBe("Bearer sent");
  });

  it("does not use the cookie for a write from another site", async () => {
    const req = cookieRequest("POST", { origin: "https://evil.example" }) as { user?: unknown };
    const next = vi.fn();
    await new TenantContextMiddleware().use(req as never, {} as never, next);
    expect(getSession).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

