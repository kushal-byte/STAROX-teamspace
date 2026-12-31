import { describe, it, expect } from "vitest";
import { replaceShortcodes, searchShortcodes } from "./emojiShortcodes";

describe("emoji shortcodes", () => {
  it("replaces known codes and keeps unknown ones", () => {
    expect(replaceShortcodes("ship it :rocket: :nope:")).toBe("ship it 🚀 :nope:");
    expect(replaceShortcodes(":+1: :100:")).toBe("👍 💯");
  });

  it("leaves code spans alone", () => {
    expect(replaceShortcodes("`:rocket:` :rocket:")).toBe("`:rocket:` 🚀");
  });

  it("does not touch times like 10:30:45", () => {
    expect(replaceShortcodes("at 10:30:45")).toBe("at 10:30:45");
  });

  it("searches by prefix first, one row per emoji", () => {
    expect(searchShortcodes("roc")[0]).toEqual({ code: "rocket", emoji: "🚀" });
    const thumbs = searchShortcodes("thumbs").map((r) => r.emoji);
    expect(new Set(thumbs).size).toBe(thumbs.length);
  });
});
