import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../common/db";
import { recordWebhookAttempt } from "./record-webhook-attempt";

vi.mock("../../../../common/db", () => ({ db: { insert: vi.fn(), select: vi.fn() } }));

describe("recordWebhookAttempt", () => {
  const values = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    values.mockResolvedValue(undefined);
    vi.mocked(db.insert).mockReturnValue({ values } as never);
  });

  it("stores the host, status and timing but never the full url", async () => {
    await recordWebhookAttempt({
      orgId: "org-1",
      projectId: "project-1",
      channelId: "channel-1",
      url: "https://hooks.example.com/secret/path?token=abc",
      eventType: "alert.triggered",
      ok: false,
      statusCode: 502,
      durationMs: 1234.6,
      error: "bad gateway",
    });

    expect(values).toHaveBeenCalledWith(expect.objectContaining({
      orgId: "org-1",
      projectId: "project-1",
      channelId: "channel-1",
      urlHost: "hooks.example.com",
      statusCode: 502,
      durationMs: 1235,
      ok: false,
      error: "bad gateway",
    }));
    expect(JSON.stringify(values.mock.calls[0])).not.toContain("secret");
  });

  it("never throws when the insert fails, so delivery is not affected", async () => {
    values.mockRejectedValue(new Error("db down"));

    await expect(recordWebhookAttempt({
      orgId: "o", projectId: "p", channelId: "c", url: "https://a.example", eventType: "e", ok: true,
    })).resolves.toBeUndefined();
  });
});
