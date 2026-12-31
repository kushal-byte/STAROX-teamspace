import { describe, it, expect } from "vitest";
import { formatTypingIndicatorText, getActiveTypingUserIds } from "../../frontend/src/pages/pmx/wire/typingUtils";

describe("Wire Typing Indicators (R1.6)", () => {
  describe("formatTypingIndicatorText", () => {
    it("returns empty string when no one is typing", () => {
      expect(formatTypingIndicatorText([])).toBe("");
    });

    it("formats 1 user correctly", () => {
      expect(formatTypingIndicatorText(["Alice"])).toBe("Alice is typing…");
    });

    it("formats 2 users correctly", () => {
      expect(formatTypingIndicatorText(["Alice", "Bob"])).toBe("Alice and Bob are typing…");
    });

    it("formats 3 or more users as 'Several people are typing…'", () => {
      expect(formatTypingIndicatorText(["Alice", "Bob", "Charlie"])).toBe("Several people are typing…");
      expect(formatTypingIndicatorText(["Alice", "Bob", "Charlie", "Dave"])).toBe("Several people are typing…");
    });
  });

  describe("getActiveTypingUserIds", () => {
    const now = 1000000;

    it("returns empty array for undefined or empty typingMap", () => {
      expect(getActiveTypingUserIds(undefined, now)).toEqual([]);
      expect(getActiveTypingUserIds({}, now)).toEqual([]);
    });

    it("filters out expired typing entries", () => {
      const typingMap = {
        user1: now - 100, // expired
        user2: now + 3000, // active
        user3: now, // expired (boundary)
      };
      expect(getActiveTypingUserIds(typingMap, now)).toEqual(["user2"]);
    });

    it("filters out self user ID even if active", () => {
      const typingMap = {
        self_user: now + 3000,
        other_user: now + 3000,
      };
      expect(getActiveTypingUserIds(typingMap, now, "self_user")).toEqual(["other_user"]);
    });

    it("handles multiple active other users", () => {
      const typingMap = {
        user_a: now + 4000,
        user_b: now + 2000,
        self_id: now + 1000,
        expired_user: now - 500,
      };
      const active = getActiveTypingUserIds(typingMap, now, "self_id");
      expect(active).toHaveLength(2);
      expect(active).toContain("user_a");
      expect(active).toContain("user_b");
      expect(active).not.toContain("self_id");
      expect(active).not.toContain("expired_user");
    });
  });
});
