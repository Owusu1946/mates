import { describe, expect, it } from "vitest";
import { partialField } from "./page-drafts.js";

describe("reading a page from arguments still being written", () => {
  it("reads a field so far, then whole once it's closed", () => {
    expect(partialField('{"title":"Tip calc', "title")).toBe("Tip calc");
    expect(partialField('{"title":"Tip calculator","html":"<main', "title")).toBe("Tip calculator");
    expect(partialField('{"title":"Tip calculator","html":"<main class=\\"m-screen\\">\\n<h1>Ti', "html")).toBe('<main class="m-screen">\n<h1>Ti');
  });

  it("decodes escapes and unicode, and waits on one cut off at the end", () => {
    expect(partialField('{"html":"GH\\u00a2120 \\/ day\\t!', "html")).toBe("GH¢120 / day\t!");
    expect(partialField('{"html":"line\\', "html")).toBe("line");
    expect(partialField('{"html":"price \\u00a', "html")).toBe("price ");
  });

  it("finds nothing before the field starts", () => {
    expect(partialField('{"title":"x"', "html")).toBeNull();
    expect(partialField("", "title")).toBeNull();
  });
});
