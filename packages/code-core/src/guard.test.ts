import { describe, expect, it } from "vitest";
import { checkDiff, compareWithBaseline } from "./plan.js";

const check = (command: string, passed: boolean) => ({ name: command.split(" ").pop()!, command, passed, output: "" });
const token = `ghp_${"a".repeat(36)}`;

describe("the diff guard", () => {
  it("blocks env files and private keys by name, but allows examples", () => {
    expect(checkDiff([{ path: ".env", bytes: 10 }], "").blocked).toMatch(/environment file \(\.env\)/);
    expect(checkDiff([{ path: "apps/api/.env.production", bytes: 10 }], "").blocked).toMatch(/environment file/);
    expect(checkDiff([{ path: "deploy/id_rsa", bytes: 10 }], "").blocked).toMatch(/private key file/);
    expect(checkDiff([{ path: "certs/server.pem", bytes: 10 }], "").blocked).toMatch(/private key file/);
    expect(checkDiff([{ path: ".env.example", bytes: 10 }], "").blocked).toBeNull();
  });

  it("blocks a secret on an added line and names the file", () => {
    const patch = `diff --git a/src/config.ts b/src/config.ts\n+++ b/src/config.ts\n+export const token = "${token}";`;
    expect(checkDiff([{ path: "src/config.ts", bytes: 40 }], patch).blocked).toBe("The change included what looks like a secret in src/config.ts. Nothing was pushed.");
    expect(checkDiff([{ path: "k.ts", bytes: 1 }], "+++ b/k.ts\n+-----BEGIN RSA PRIVATE KEY-----").blocked).toMatch(/secret in k\.ts/);
    expect(checkDiff([{ path: "aws.ts", bytes: 1 }], "+++ b/aws.ts\n+const id = 'AKIAABCDEFGHIJKLMNOP'").blocked).toMatch(/secret/);
  });

  it("ignores secrets on removed lines (taking one out is fine)", () => {
    expect(checkDiff([{ path: "src/config.ts", bytes: 40 }], `+++ b/src/config.ts\n-const token = "${token}";\n+const token = process.env.TOKEN;`).blocked).toBeNull();
  });
});

describe("baselines, installs and PR text", () => {
  it("counts only checks that passed on the base as the change's failures", () => {
    const { failures, alreadyFailing } = compareWithBaseline([check("pnpm lint", false), check("pnpm test", false), check("pnpm typecheck", true)], [check("pnpm lint", false), check("pnpm test", true)]);
    expect(failures.map((c) => c.command)).toEqual(["pnpm test"]);
    expect(alreadyFailing.map((c) => c.command)).toEqual(["pnpm lint"]);
    expect(compareWithBaseline([check("pnpm test", false)], null).failures).toHaveLength(1);
  });
});
