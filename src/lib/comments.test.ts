import { describe, expect, it } from "vitest";
import { canDeleteComment } from "./comments";

describe("canDeleteComment", () => {
  const H = 60 * 60 * 1000;
  it("allows deleting within 12 hours", () => {
    expect(canDeleteComment(0, 0)).toBe(true);
    expect(canDeleteComment(0, 12 * H - 1)).toBe(true);
  });
  it("blocks deleting after 12 hours", () => {
    expect(canDeleteComment(0, 12 * H)).toBe(false);
    expect(canDeleteComment(0, 48 * H)).toBe(false);
  });
});
