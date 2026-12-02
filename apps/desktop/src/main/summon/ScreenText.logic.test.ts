import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanText, elementLine, pageUrl, parseRead, readingText, type ScreenItem, screenElements, screenTextDetails } from "./ScreenText.logic.ts";

const item = (role: string, name: string, value: string, x: number, y: number, width = 80, height = 30): ScreenItem => ({ role, name, value, rect: { x, y, width, height } });

test("the reader's answer is checked, and places become points", () => {
  const line = JSON.stringify({ text: "Hello", selected: "", partial: true, items: [["button", " Save ", "", 200, 100, 128, 56], ["bad"], ["edit", "Name", "Ada", 0, 0, 0, 10], ["AXStaticText", "", "Total", 10, 10, 50, 20]] });
  const read = parseRead(line, (rect) => ({ x: rect.x / 2, y: rect.y / 2, width: rect.width / 2, height: rect.height / 2 }));
  assert.deepEqual(read, {
    text: "Hello",
    selected: "",
    partial: true,
    items: [
      { role: "button", name: "Save", value: "", rect: { x: 100, y: 50, width: 64, height: 28 } },
      { role: "statictext", name: "", value: "Total", rect: { x: 5, y: 5, width: 25, height: 10 } },
    ],
  });
  assert.equal(parseRead("{}"), null);
  assert.equal(parseRead("nope"), null);
  assert.equal(parseRead(null), null);
});

test("text reads as a person would: letters joined, placeholders and blank runs gone", () => {
  // As Edge reads GitHub's "Skip to content" link.
  assert.equal(cleanText("Open pull request\nS\nk\ni\np \nt\no \nc\no\nn\nt\ne\nn\nt\nOwusu1946\n￼\nmates\n\n\n\nCode   Issues"), "Open pull request\nSkip to content\nOwusu1946\n\nmates\n\nCode Issues");
  assert.equal(cleanText("x".repeat(20), 10), `${"x".repeat(10)}\n[more not shown]`);
});

test("a page's address comes from the document, or the address bar", () => {
  assert.equal(pageUrl([item("document", "Inbox", "https://mail.google.com/mail/u/0/#inbox", 0, 0)]), "https://mail.google.com/mail/u/0/#inbox");
  assert.equal(pageUrl([item("webarea", "Docs", "https://docs.example.com/a", 0, 0)]), "https://docs.example.com/a");
  assert.equal(pageUrl([item("edit", "Address and search bar", "github.com/Owusu1946/mates/pulls", 0, 0)]), "https://github.com/Owusu1946/mates/pulls");
  assert.equal(pageUrl([item("edit", "Address and search bar", "how to bake bread", 0, 0)]), null);
  assert.equal(pageUrl([item("edit", "Search", "https://example.com", 0, 0)]), null);
});

test("controls are the window's own, in reading order, numbered, with secrets left out", () => {
  const window = { x: 100, y: 100, width: 800, height: 600 };
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  const elements = screenElements(
    [
      item("button", "Save", "", 700, 150),
      item("text", "Settings", "", 120, 120),
      item("edit", "Password", "hunter2", 120, 300),
      item("edit", "Email", "ada@example.com", 120, 260),
      item("button", "Elsewhere", "", 1500, 900),
      item("hyperlink", "Docs", "Docs", 400, 122),
      item("text", "Docs", "", 400, 122),
      item("group", "", "", 100, 100),
    ],
    window,
    display,
  );
  assert.deepEqual(elements.map(elementLine), [
    'e1 text "Settings" at 120,120 80x30',
    'e2 hyperlink "Docs" at 400,122 80x30',
    'e3 button "Save" at 700,150 80x30',
    'e4 edit "Email" = "ada@example.com" at 120,260 80x30',
    'e5 edit "Password" at 120,300 80x30',
  ]);
  // Places are from the display's top left.
  assert.deepEqual(screenElements([item("button", "OK", "", 2000, 50)], { x: 1920, y: 0, width: 800, height: 600 }, { x: 1920, y: 0, width: 1707, height: 960 })[0]?.rect, { x: 80, y: 50, width: 80, height: 30 });
});

test("without a text body, the labels in reading order are the text", () => {
  const elements = screenElements([item("statictext", "", "Total", 10, 40), item("statictext", "", "$42.00", 10, 80), item("button", "Pay", "", 10, 120)], { x: 0, y: 0, width: 500, height: 500 }, { x: 0, y: 0, width: 500, height: 500 });
  assert.equal(readingText(elements), "Total\n$42.00");
});

test("the details say what was read, and when nothing could be", () => {
  const window = { x: 0, y: 0, width: 800, height: 600 };
  const read = { text: "Error 0x80070005: Access is denied.", selected: "Access is denied.", partial: false, items: [item("document", "Page", "https://example.com/", 0, 0, 800, 600), item("button", "Retry", "", 10, 10)] };
  assert.deepEqual(screenTextDetails(read, window, window), {
    url: "https://example.com/",
    textSource: "accessibility",
    text: "Error 0x80070005: Access is denied.",
    selectedText: "Access is denied.",
    elements: ['e1 document "Page" at 0,0 800x600', 'e2 button "Retry" at 10,10 80x30'],
  });
  assert.equal(screenTextDetails({ ...read, partial: true }, window, window).textNote, "Only part of the window was read in time; the pictures show the rest.");
  assert.deepEqual(screenTextDetails({ text: null, selected: null, partial: false, items: [] }, window, window), {
    url: null,
    textSource: "none",
    textNote: "This app doesn't share its text; use the pictures.",
    text: null,
    selectedText: null,
    elements: [],
  });
  assert.equal(screenTextDetails({ unavailable: "permission" }, window, window).textNote, "Mates isn't allowed to read apps' text on this Mac yet; use the pictures.");
});
