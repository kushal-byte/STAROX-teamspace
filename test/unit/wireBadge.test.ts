import { describe, it, expect } from "vitest";
import { calculateWireUnreadBadge, formatInTabTitle } from "../../frontend/src/pages/pmx/wire/wireBadgeUtils";

describe("Wire In-Tab Badges & Title (R1.3)", () => {
  describe("calculateWireUnreadBadge", () => {
    it("returns zero counts when conversations list is empty and summary has 0", () => {
      const result = calculateWireUnreadBadge([], { unreadConversations: 0, mentions: 0 });
      expect(result).toEqual({ unreadCount: 0, hasMention: false });
    });

    it("aggregates unreadCount across unmuted conversations", () => {
      const convs = [
        { unreadCount: 3, hasMention: false, isMuted: false },
        { unreadCount: 2, hasMention: false, isMuted: false },
        { unreadCount: 5, hasMention: false, isMuted: true }, // muted, should be ignored
      ];
      const result = calculateWireUnreadBadge(convs);
      expect(result.unreadCount).toBe(5);
      expect(result.hasMention).toBe(false);
    });

    it("flags hasMention if any unmuted conversation has mention", () => {
      const convs = [
        { unreadCount: 1, hasMention: true, isMuted: false },
        { unreadCount: 4, hasMention: false, isMuted: false },
      ];
      const result = calculateWireUnreadBadge(convs);
      expect(result.unreadCount).toBe(5);
      expect(result.hasMention).toBe(true);
    });

    it("flags hasMention if unreadSummary reports mentions > 0", () => {
      const result = calculateWireUnreadBadge([], { unreadConversations: 1, mentions: 2 });
      expect(result.unreadCount).toBe(1);
      expect(result.hasMention).toBe(true);
    });
  });

  describe("formatInTabTitle", () => {
    const base = "Starox Wire";

    it("returns clean base title when unreadCount is 0 and no mention", () => {
      expect(formatInTabTitle(base, 0, false)).toBe("Starox Wire");
    });

    it("formats (N) when unreadCount > 0 and no mention", () => {
      expect(formatInTabTitle(base, 4, false)).toBe("(4) Starox Wire");
    });

    it("formats * (N) when both unreadCount > 0 and hasMention are true", () => {
      expect(formatInTabTitle(base, 3, true)).toBe("* (3) Starox Wire");
    });

    it("formats * when hasMention is true but unreadCount is 0", () => {
      expect(formatInTabTitle(base, 0, true)).toBe("* Starox Wire");
    });

    it("cleans existing prefixes from baseTitle without repeating them", () => {
      expect(formatInTabTitle("(2) Starox Wire", 5, false)).toBe("(5) Starox Wire");
      expect(formatInTabTitle("* (2) Starox Wire", 3, true)).toBe("* (3) Starox Wire");
      expect(formatInTabTitle("* Starox Wire", 0, false)).toBe("Starox Wire");
    });
  });
});
