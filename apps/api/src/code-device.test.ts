import { describe, expect, it } from "vitest";
import { folderRefusal } from "./code-device.js";

describe("why a computer didn't take a folder run", () => {
  it("says what to do, for each reason the computer gives", () => {
    expect(folderRefusal("UNKNOWN_METHOD", "asaselink")).toMatch(/out of date.*Quit it fully/);
    expect(folderRefusal("PC_OFFLINE", "asaselink")).toMatch(/isn’t answering/);
    expect(folderRefusal("FOLDER_GONE", "asaselink")).toMatch(/moved or deleted/);
    expect(folderRefusal("SOMETHING_NEW", "asaselink")).toContain("(SOMETHING_NEW)");
  });
});
