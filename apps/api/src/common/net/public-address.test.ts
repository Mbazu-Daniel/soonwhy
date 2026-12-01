import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl, assertPublicHttpUrlSyntax, isPublicIpAddress, UnsafeOutboundUrlError } from "./public-address";

describe("assertPublicHttpUrlSyntax", () => {
  it("accepts ordinary public URLs", () => {
    expect(assertPublicHttpUrlSyntax("https://hooks.example.com/path?a=1").hostname).toBe("hooks.example.com");
    expect(assertPublicHttpUrlSyntax("http://93.184.216.34/x").hostname).toBe("93.184.216.34");
  });

  it.each([
    "http://169.254.169.254/latest/meta-data",
    "http://127.0.0.1:7280/api/v1/indexes",
    "http://10.0.0.5/",
    "http://192.168.1.1/",
    "http://[::1]/",
    "http://localhost:4222/",
    "http://svc.localhost/",
    "http://quickwit.internal/",
    "file:///etc/passwd",
    "ftp://example.com/",
    "https://user:pass@example.com/",
    "not a url",
  ])("rejects %s", (url) => {
    expect(() => assertPublicHttpUrlSyntax(url)).toThrow(UnsafeOutboundUrlError);
  });
});

describe("assertPublicHttpUrl", () => {
  it("rejects a private IP literal without a DNS lookup", async () => {
    await expect(assertPublicHttpUrl("http://172.16.0.9/")).rejects.toThrow(UnsafeOutboundUrlError);
  });
});

describe("reserved ranges and embedded addresses", () => {
  it.each(["240.0.0.1", "250.1.1.1", "255.255.255.255", "192.88.99.1"])("blocks reserved IPv4 %s", (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it.each(["2002:7f00:1::1", "2002:a9fe:a9fe::1", "2002:808:808::1", "2001::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2"])("blocks tunnelling prefix %s that can embed an internal IPv4", (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it("still allows ordinary public addresses", () => {
    for (const address of ["8.8.8.8", "1.1.1.1", "100.128.0.1", "172.32.0.1", "2606:4700::1111", "2001:4860:4860::8888"]) {
      expect(isPublicIpAddress(address)).toBe(true);
    }
  });

  it("rejects local hostnames written with a trailing dot", () => {
    for (const url of ["http://localhost./", "http://foo.internal./", "http://app.localhost../"]) {
      expect(() => assertPublicHttpUrlSyntax(url)).toThrow(UnsafeOutboundUrlError);
    }
  });
});
