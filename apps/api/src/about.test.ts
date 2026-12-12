import { describe, expect, it } from "vitest";
import { aboutSchema, MAX_BIO_CHARS } from "./about.js";

describe("about you", () => {
  it("accepts an empty bio (clearing it) and caps its length", () => {
    expect(aboutSchema.safeParse({ bio: "" }).success).toBe(true);
    expect(aboutSchema.safeParse({ bio: "x".repeat(MAX_BIO_CHARS) }).success).toBe(true);
    expect(aboutSchema.safeParse({ bio: "x".repeat(MAX_BIO_CHARS + 1) }).success).toBe(false);
    expect(aboutSchema.safeParse({}).success).toBe(false);
  });

  it("takes the onboarding wait and the forget-what-was-learned choice", () => {
    expect(aboutSchema.parse({ bio: "", forgetLearned: true })).toEqual({ bio: "", forgetLearned: true });
    expect(aboutSchema.parse({ bio: "I bake", wait: true }).wait).toBe(true);
    expect(aboutSchema.safeParse({ bio: "", wait: "yes" }).success).toBe(false);
  });
});
