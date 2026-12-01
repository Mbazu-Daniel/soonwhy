import "reflect-metadata";
import { Controller, HttpCode, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter, type NestNodeApplication } from "@nestjs/platform-node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyCors, corsOptionsFor } from "./cors";

@Controller("client-events")
class IntakeController {
  @Post()
  @HttpCode(204)
  take() {}
}

@Controller("projects")
class OtherController {
  @Post()
  @HttpCode(204)
  take() {}
}

@Module({ controllers: [IntakeController, OtherController] })
class TestModule {}

let app: NestNodeApplication;
let base = "";
const CUSTOMER = "https://shop.example.com";

beforeAll(async () => {
  process.env.FRONTEND_URL = "https://app.soonwhy.test";
  app = await NestFactory.create<NestNodeApplication>(TestModule, new NodeAdapter(), { logger: false });
  app.setGlobalPrefix("api/v1");
  app.enableCors(applyCors);
  await app.listen(0);
  base = (await app.getUrl()).replace("[::1]", "localhost");
});

afterAll(async () => {
  await app.close();
  delete process.env.FRONTEND_URL;
});

const preflight = (path: string, origin = CUSTOMER) =>
  fetch(`${base}${path}`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" },
  });

describe("browser event intake", () => {
  it("answers a customer site's preflight", async () => {
    const response = await preflight("/api/v1/client-events");
    expect(response.status).toBeLessThan(300);
    expect(response.headers.get("access-control-allow-origin")).toBe(CUSTOMER);
    expect(response.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("never allows credentials, since the key travels in a header", async () => {
    const response = await preflight("/api/v1/client-events");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("lets the real request through to the browser", async () => {
    const response = await fetch(`${base}/api/v1/client-events`, { method: "POST", headers: { origin: CUSTOMER } });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(CUSTOMER);
  });

  it("ignores a trailing slash and a query string", () => {
    expect(corsOptionsFor({ url: "/api/v1/client-events/?x=1" }).origin).toBe(true);
  });
});

describe("everything else stays locked to the dashboard", () => {
  it("does not open other routes to a customer origin", async () => {
    const response = await preflight("/api/v1/projects");
    expect(response.headers.get("access-control-allow-origin")).not.toBe(CUSTOMER);
    expect(response.headers.get("access-control-allow-origin")).not.toBe("*");
  });

  it("still serves the dashboard with credentials", async () => {
    const response = await preflight("/api/v1/projects", "https://app.soonwhy.test");
    expect(response.headers.get("access-control-allow-origin")).toBe("https://app.soonwhy.test");
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it.each([["/api/v1/source-maps"], ["/api/v1/client-events-extra"], ["/api/v1/other/client-events"]])("does not open %s", (path) => {
    expect(corsOptionsFor({ url: path }).credentials).toBe(true);
  });
});
