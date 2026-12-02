import { describe, expect, it } from "vitest";
import { allowedPath, collectFiles, fileType, looksLike, MAX_FILE_BYTES, MAX_FILES, parseFound } from "./computer-files.js";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);
const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0x14);

/** A desktop whose `find` lists `files` and whose disk holds `disk`; `links` resolve elsewhere. */
function fakeDesktop(listing: string, disk: Record<string, Uint8Array>, links: string[] = []) {
  const read: string[] = [];
  return {
    read,
    desktop: {
      exec: async (command: string) => {
        if (command.startsWith("find")) return { code: 0, output: listing };
        const path = command.match(/realpath -e -- '(.+)'$/)?.[1]?.replace(/'"'"'/g, "'") ?? "";
        return links.includes(path) ? { code: 0, output: "/etc/passwd" } : { code: path in disk ? 0 : 1, output: path };
      },
      readFile: async (path: string) => {
        read.push(path);
        return disk[path]!;
      },
    },
  };
}

describe("files from the computer", () => {
  it("takes only plain paths in the user's own folders", () => {
    expect(allowedPath("/home/user/Shared/flights.xlsx")).toBe(true);
    expect(allowedPath("/home/daytona/Documents/report/q4.pdf")).toBe(true);
    expect(allowedPath("/root/Downloads/a.csv")).toBe(true);
    expect(allowedPath("/home/user/.config/secrets.json")).toBe(false);
    expect(allowedPath("/home/user/Shared/../.ssh/id_rsa")).toBe(false);
    expect(allowedPath("/home/user/Shared/.hidden.txt")).toBe(false);
    expect(allowedPath("/etc/passwd")).toBe(false);
    expect(allowedPath("/home/user/Shared")).toBe(false);
    expect(allowedPath("Shared/a.pdf")).toBe(false);
  });

  it("knows a file's type from an allowlist, and checks its bytes match", () => {
    expect(fileType("Flights.XLSX")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(fileType("run.sh")).toBeNull();
    expect(fileType("noextension")).toBeNull();
    expect(looksLike("application/pdf", PDF)).toBe(true);
    // A program renamed to .pdf is not a PDF.
    expect(looksLike("application/pdf", bytes(0x7f, 0x45, 0x4c, 0x46))).toBe(false);
    expect(looksLike(fileType("a.docx")!, ZIP)).toBe(true);
    expect(looksLike("text/csv", text("city,price\nMalé,450"))).toBe(true);
    expect(looksLike("text/csv", bytes(0x61, 0x00, 0x62))).toBe(false);
    expect(looksLike("text/plain", bytes(0xff, 0xfe, 0xfd))).toBe(false);
  });

  it("reads find's lines, dropping anything outside the folders", () => {
    expect(parseFound("1200\t/home/user/Shared/a.pdf\nbad line\n12\t/home/user/.ssh/key\n")).toEqual([{ path: "/home/user/Shared/a.pdf", name: "a.pdf", size: 1200 }]);
  });

  it("brings back what's safe and names the rest with why", async () => {
    const listing = [
      `${PDF.length}\t/home/user/Shared/flights.pdf`,
      `5\t/home/user/Shared/notes.txt`,
      `10\t/home/user/Shared/fake.pdf`,
      `100\t/home/user/Downloads/setup.sh`,
      `${MAX_FILE_BYTES + 1}\t/home/user/Downloads/video.png`,
      `${ZIP.length}\t/home/user/Shared/link.xlsx`,
    ].join("\n");
    const { desktop, read } = fakeDesktop(listing, {
      "/home/user/Shared/flights.pdf": PDF,
      "/home/user/Shared/notes.txt": text("hello"),
      "/home/user/Shared/fake.pdf": bytes(0x4d, 0x5a, 0x90, 0x00),
      "/home/user/Shared/link.xlsx": ZIP,
    }, ["/home/user/Shared/link.xlsx"]);
    const saved: string[] = [];
    const files = await collectFiles(desktop, new Date(0), async (file) => {
      saved.push(file.name);
      return `id-${file.name}`;
    });
    expect(saved).toEqual(["flights.pdf", "notes.txt"]);
    expect(files).toEqual([
      { name: "flights.pdf", size: PDF.length, id: "id-flights.pdf", contentType: "application/pdf" },
      { name: "notes.txt", size: 5, id: "id-notes.txt", contentType: "text/plain" },
      { name: "fake.pdf", size: 4, skipped: "type" },
      { name: "setup.sh", size: 100, skipped: "type" },
      { name: "video.png", size: MAX_FILE_BYTES + 1, skipped: "too_big" },
    ]);
    // A file reached through a link is never read.
    expect(read).not.toContain("/home/user/Shared/link.xlsx");
  });

  it("brings back at most a handful, naming the rest", async () => {
    const paths = Array.from({ length: MAX_FILES + 2 }, (_, i) => `/home/user/Shared/f${i}.txt`);
    const { desktop } = fakeDesktop(paths.map((path) => `2\t${path}`).join("\n"), Object.fromEntries(paths.map((path) => [path, text("ok")])));
    const files = await collectFiles(desktop, new Date(0), async (file) => file.name);
    expect(files.filter((file) => file.id)).toHaveLength(MAX_FILES);
    expect(files.filter((file) => file.skipped === "limit")).toHaveLength(2);
  });

  it("brings nothing back from a computer that can't read files", async () => {
    expect(await collectFiles({ exec: async () => ({ code: 0, output: "" }) }, new Date(0), async () => "x")).toEqual([]);
  });
});
