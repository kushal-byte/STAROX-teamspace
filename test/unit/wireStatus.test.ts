import { describe, it, expect, beforeEach } from "vitest";
import { setCachedUserStatus, getPresence } from "../../backend/src/services/wireHub";

describe("Wire Custom Status & Presence (R1.5)", () => {
  const testUserId = "user_test_status_123";

  beforeEach(() => {
    // Reset cached status before each test
    setCachedUserStatus(testUserId, {
      statusText: "",
      statusEmoji: "",
      statusExpiresAt: null,
      isManualAway: false,
      dndUntil: null,
    });
  });

  it("defaults to offline without custom status for unconnected user", () => {
    const presence = getPresence(testUserId);
    expect(presence.status).toBe("offline");
    expect(presence.customStatus).toBeNull();
    expect(presence.isManualAway).toBe(false);
  });

  it("reflects cached custom status with text and emoji", () => {
    setCachedUserStatus(testUserId, {
      statusText: "In a meeting",
      statusEmoji: "📅",
      statusExpiresAt: null,
    });

    const presence = getPresence(testUserId);
    expect(presence.customStatus).toEqual({
      text: "In a meeting",
      emoji: "📅",
      expiresAt: null,
    });
  });

  it("preserves unexpired status with a future expiry timestamp", () => {
    const futureDate = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    setCachedUserStatus(testUserId, {
      statusText: "Focusing",
      statusEmoji: "🎧",
      statusExpiresAt: futureDate,
    });

    const presence = getPresence(testUserId);
    expect(presence.customStatus).toEqual({
      text: "Focusing",
      emoji: "🎧",
      expiresAt: futureDate,
    });
  });

  it("expires status automatically when statusExpiresAt is in the past", () => {
    const pastDate = new Date(Date.now() - 10000).toISOString();
    setCachedUserStatus(testUserId, {
      statusText: "Temporary break",
      statusEmoji: "☕",
      statusExpiresAt: pastDate,
    });

    const presence = getPresence(testUserId);
    expect(presence.customStatus).toBeNull();
  });

  it("resolves status as 'away' when isManualAway is true", () => {
    setCachedUserStatus(testUserId, {
      isManualAway: true,
    });

    const presence = getPresence(testUserId);
    expect(presence.status).toBe("away");
    expect(presence.isManualAway).toBe(true);
  });

  it("clears custom status when text and emoji are emptied", () => {
    setCachedUserStatus(testUserId, {
      statusText: "Working remotely",
      statusEmoji: "🏡",
    });
    expect(getPresence(testUserId).customStatus).not.toBeNull();

    setCachedUserStatus(testUserId, {
      statusText: "",
      statusEmoji: "",
      statusExpiresAt: null,
    });
    expect(getPresence(testUserId).customStatus).toBeNull();
  });

  it("preserves dndUntil timestamp if set", () => {
    const dndTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    setCachedUserStatus(testUserId, {
      dndUntil: dndTime,
    });

    const presence = getPresence(testUserId);
    expect(presence.dndUntil).toBe(dndTime);
  });
});
