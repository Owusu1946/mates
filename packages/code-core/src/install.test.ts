import { describe, expect, it } from "vitest";
import { installStamp, installUpToDate } from "./install.js";

describe("skipping an install that would change nothing", () => {
  const files = { "package.json": '{"dependencies":{"react":"19.2.3"}}', "package-lock.json": "lock v1" };

  it("the stamp follows the files that decide node_modules, and nothing else", () => {
    expect(installStamp(files)).toBe(installStamp({ ...files }));
    expect(installStamp(files)).not.toBe(installStamp({ ...files, "package-lock.json": "lock v2" }));
    // A lockfile that appears changes the stamp, as does one that's removed.
    expect(installStamp(files)).not.toBe(installStamp({ ...files, "pnpm-lock.yaml": "" }));
  });

  it("skips only a node package manager's install, with the same stamp on record", () => {
    const stamp = installStamp(files);
    expect(installUpToDate("npm", `${stamp}\n`, stamp)).toBe(true);
    expect(installUpToDate("npm", null, stamp)).toBe(false);
    expect(installUpToDate("npm", "old", stamp)).toBe(false);
    expect(installUpToDate("pip", stamp, stamp)).toBe(false);
  });
});
