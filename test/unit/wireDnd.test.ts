import { describe, it, expect, beforeEach } from "vitest";
import { isUserInDnd, setCachedUserStatus, getPresence } from "../../backend/src/services/wireHub";

describe("Wire Do Not Disturb (DND) & Schedule (R1.4)", () => {
  const testUserId = "user_test_dnd_456";

  beforeEach(() => {
    setCachedUserStatus(testUserId, {
      statusText: "",
      statusEmoji: "",
      statusExpiresAt: null,
      isManualAway: false,
      dndUntil: null,
      dndSchedule: { enabled: false },
    });
  });

  describe("Manual DND (dndUntil)", () => {
    it("returns false when dndUntil is null and schedule is disabled", () => {
      expect(isUserInDnd({ dndUntil: null, dndSchedule: { enabled: false } })).toBe(false);
    });

    it("returns true when dndUntil is in the future", () => {
      const future = new Date(Date.now() + 60 * 60 * 1000);
      expect(isUserInDnd({ dndUntil: future })).toBe(true);
    });

    it("returns false when dndUntil is in the past", () => {
      const past = new Date(Date.now() - 60 * 1000);
      expect(isUserInDnd({ dndUntil: past })).toBe(false);
    });
  });

  describe("Scheduled DND (Overnight: 22:00 to 08:00)", () => {
    const overnightSchedule = {
      enabled: true,
      start: "22:00",
      end: "08:00",
      weekendsOff: false,
    };

    it("evaluates true during evening hours (23:30)", () => {
      const eveningTime = new Date("2026-10-17T23:30:00");
      expect(isUserInDnd({ dndSchedule: overnightSchedule }, eveningTime)).toBe(true);
    });

    it("evaluates true during early morning hours (06:45)", () => {
      const morningTime = new Date("2026-10-17T06:45:00");
      expect(isUserInDnd({ dndSchedule: overnightSchedule }, morningTime)).toBe(true);
    });

    it("evaluates false during midday (14:15)", () => {
      const dayTime = new Date("2026-10-17T14:15:00");
      expect(isUserInDnd({ dndSchedule: overnightSchedule }, dayTime)).toBe(false);
    });
  });

  describe("Scheduled DND (Same-day: 13:00 to 17:00)", () => {
    const afternoonSchedule = {
      enabled: true,
      start: "13:00",
      end: "17:00",
      weekendsOff: false,
    };

    it("evaluates true at 15:00", () => {
      const targetTime = new Date("2026-10-17T15:00:00");
      expect(isUserInDnd({ dndSchedule: afternoonSchedule }, targetTime)).toBe(true);
    });

    it("evaluates false outside window at 11:30 and 17:30", () => {
      const beforeTime = new Date("2026-10-17T11:30:00");
      const afterTime = new Date("2026-10-17T17:30:00");
      expect(isUserInDnd({ dndSchedule: afternoonSchedule }, beforeTime)).toBe(false);
      expect(isUserInDnd({ dndSchedule: afternoonSchedule }, afterTime)).toBe(false);
    });
  });

  describe("Weekend Exclusion (weekendsOff)", () => {
    const weekendOffSchedule = {
      enabled: true,
      start: "22:00",
      end: "08:00",
      weekendsOff: true,
    };

    it("evaluates false on Sunday even if time is within night window", () => {
      // 2026-10-18 is Sunday (getDay() === 0)
      const sundayNight = new Date("2026-10-18T23:00:00");
      expect(sundayNight.getDay()).toBe(0);
      expect(isUserInDnd({ dndSchedule: weekendOffSchedule }, sundayNight)).toBe(false);
    });

    it("evaluates true on Wednesday within night window", () => {
      // 2026-10-14 is Wednesday (getDay() === 3)
      const wednesdayNight = new Date("2026-10-14T23:00:00");
      expect(wednesdayNight.getDay()).toBe(3);
      expect(isUserInDnd({ dndSchedule: weekendOffSchedule }, wednesdayNight)).toBe(true);
    });
  });

  describe("Presence Integration", () => {
    it("reports isDnd: true in getPresence when user has future dndUntil", () => {
      const future = new Date(Date.now() + 30 * 60 * 1000);
      setCachedUserStatus(testUserId, {
        dndUntil: future,
      });

      const presence = getPresence(testUserId);
      expect(presence.isDnd).toBe(true);
      expect(presence.dndUntil).toEqual(future);
    });

    it("reports isDnd: false when DND is cleared", () => {
      setCachedUserStatus(testUserId, {
        dndUntil: null,
        dndSchedule: { enabled: false },
      });

      const presence = getPresence(testUserId);
      expect(presence.isDnd).toBe(false);
      expect(presence.dndUntil).toBeNull();
    });
  });
});
