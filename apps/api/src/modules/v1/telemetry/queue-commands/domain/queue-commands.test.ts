import { describe, expect, it } from "vitest";
import { expiryCutoff, hasRoomForCommand, isExpired, outcomeStatus, trimResult } from "./queue-commands";
import { COMMAND_TTL_MS, MAX_COMMAND_RESULT_LENGTH, MAX_PENDING_COMMANDS } from "./queue-commands.constants";

const now = new Date("2026-12-02T10:00:00Z");

describe("queue command rules", () => {
  it("expires a command after the time to live", () => {
    expect(isExpired(new Date(now.getTime() - COMMAND_TTL_MS - 1), now)).toBe(true);
    expect(isExpired(new Date(now.getTime() - COMMAND_TTL_MS + 1000), now)).toBe(false);
  });

  it("computes the cutoff before which pending commands are stale", () => {
    expect(expiryCutoff(now).getTime()).toBe(now.getTime() - COMMAND_TTL_MS);
  });

  it("limits how many commands can wait at once", () => {
    expect(hasRoomForCommand(MAX_PENDING_COMMANDS - 1)).toBe(true);
    expect(hasRoomForCommand(MAX_PENDING_COMMANDS)).toBe(false);
  });

  it("maps the SDK result to a status", () => {
    expect(outcomeStatus(true)).toBe("succeeded");
    expect(outcomeStatus(false)).toBe("failed");
  });

  it("trims results and caps their length", () => {
    expect(trimResult("  done  ")).toBe("done");
    expect(trimResult("   ")).toBeNull();
    expect(trimResult(undefined)).toBeNull();
    expect(trimResult("x".repeat(MAX_COMMAND_RESULT_LENGTH + 50))).toHaveLength(MAX_COMMAND_RESULT_LENGTH);
  });
});
