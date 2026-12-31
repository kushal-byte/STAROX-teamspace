import { describe, it, expect } from "vitest";
import {
  parseSpecialMentions,
  canUseChannelMentions,
  expandMentions,
} from "../../backend/src/services/wireMentions";

describe("Wire @channel, @here and User Groups (R1.7)", () => {
  describe("parseSpecialMentions", () => {
    it("detects @channel and @here case-insensitively", () => {
      expect(parseSpecialMentions("Hello @channel please read")).toEqual({
        hasChannel: true,
        hasHere: false,
        groupHandles: [],
      });
      expect(parseSpecialMentions("@HERE urgent issue")).toEqual({
        hasChannel: false,
        hasHere: true,
        groupHandles: [],
      });
      expect(parseSpecialMentions("Hey @channel and @here!")).toEqual({
        hasChannel: true,
        hasHere: true,
        groupHandles: [],
      });
    });

    it("extracts custom user group handles but excludes clerk user IDs", () => {
      const parsed = parseSpecialMentions("Ping @design and @backend and @user_2abc123 for review");
      expect(parsed.hasChannel).toBe(false);
      expect(parsed.hasHere).toBe(false);
      expect(parsed.groupHandles).toContain("design");
      expect(parsed.groupHandles).toContain("backend");
      expect(parsed.groupHandles).not.toContain("user_2abc123");
    });
  });

  describe("canUseChannelMentions", () => {
    it("returns false for non-channels (DMs, group DMs)", () => {
      expect(canUseChannelMentions({ type: "dm", createdBy: "user_owner" }, "user_owner", "owner")).toBe(false);
      expect(canUseChannelMentions({ type: "group", createdBy: "user_owner" }, "user_owner", "owner")).toBe(false);
    });

    it("allows any member when restriction is disabled", () => {
      expect(
        canUseChannelMentions(
          { type: "channel", createdBy: "user_owner", restrictChannelMentionsToAdmins: false },
          "user_member",
          "member"
        )
      ).toBe(true);
    });

    it("restricts to creator or workspace admin/owner when enabled", () => {
      const conv = { type: "channel", createdBy: "user_creator", restrictChannelMentionsToAdmins: true };
      expect(canUseChannelMentions(conv, "user_creator", "member")).toBe(true);
      expect(canUseChannelMentions(conv, "user_admin", "admin")).toBe(true);
      expect(canUseChannelMentions(conv, "user_owner", "owner")).toBe(true);
      expect(canUseChannelMentions(conv, "user_random", "member")).toBe(false);
    });
  });

  describe("expandMentions", () => {
    const members = [
      { userId: "sender_user" },
      { userId: "member_alice" },
      { userId: "member_bob" },
      { userId: "member_charlie" },
    ];

    it("expands @channel to all members except sender", () => {
      const res = expandMentions({
        body: "Announcement for @channel",
        convMembers: members,
        conv: { type: "channel", createdBy: "sender_user" },
        senderId: "sender_user",
      });
      expect(res.hasChannelMention).toBe(true);
      expect(res.finalMentions).toHaveLength(3);
      expect(res.finalMentions).toContain("member_alice");
      expect(res.finalMentions).toContain("member_bob");
      expect(res.finalMentions).toContain("member_charlie");
      expect(res.finalMentions).not.toContain("sender_user");
    });

    it("expands @here only to online members", () => {
      const isOnline = (uid: string) => uid === "member_alice";
      const res = expandMentions({
        body: "Quick question @here",
        convMembers: members,
        conv: { type: "channel", createdBy: "sender_user" },
        senderId: "sender_user",
        isOnline,
      });
      expect(res.hasHereMention).toBe(true);
      expect(res.finalMentions).toEqual(["member_alice"]);
    });

    it("ignores @channel if caller is restricted", () => {
      const res = expandMentions({
        body: "Trying @channel",
        convMembers: members,
        conv: { type: "channel", createdBy: "creator_user", restrictChannelMentionsToAdmins: true },
        senderId: "sender_user",
        senderRole: "member",
      });
      expect(res.hasChannelMention).toBe(false);
      expect(res.finalMentions).toEqual([]);
    });

    it("expands user groups while enforcing conversation membership boundary", () => {
      const userGroups = [
        {
          handle: "design",
          // note: user_outsider is in design group, but NOT a member of this conversation!
          memberIds: ["member_alice", "user_outsider", "sender_user"],
        },
      ];

      const res = expandMentions({
        body: "Paging @design team",
        convMembers: members,
        conv: { type: "channel", createdBy: "sender_user" },
        senderId: "sender_user",
        userGroups,
      });

      expect(res.mentionedGroupHandles).toEqual(["design"]);
      // member_alice is in conversation and design group -> included
      expect(res.finalMentions).toContain("member_alice");
      // sender_user is sender -> excluded
      expect(res.finalMentions).not.toContain("sender_user");
      // user_outsider is NOT in conversation -> excluded (isolated)
      expect(res.finalMentions).not.toContain("user_outsider");
    });
  });
});
