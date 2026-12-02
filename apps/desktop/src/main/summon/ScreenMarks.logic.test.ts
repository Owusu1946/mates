import assert from "node:assert/strict";
import { test } from "node:test";
import { type Look, overlayMarks, parsePoint, placeMark, windowMoved } from "./ScreenMarks.logic.ts";
import { visiblePart } from "./ScreenContext.logic.ts";

// A window on a second display, read and captured.
const look: Look = {
  display: { x: 1920, y: 0, width: 1707, height: 960 },
  window: { x: 2020, y: 100, width: 800, height: 600 },
  handle: "197536",
  images: { "Whole screen.jpg": { x: 1920, y: 0, width: 1707, height: 960 }, "Front window.jpg": { x: 2020, y: 100, width: 800, height: 600 } },
  elements: { e3: { x: 2600, y: 120, width: 64, height: 28 } },
};

test("the bar's request is checked: marks need an id or a box", () => {
  assert.deepEqual(parsePoint({ marks: [{ label: "Save", element: "e3" }, { label: "Nothing" }, { label: "Bad", box: { image: "x.png", x: 1, y: 1, width: 1, height: 1 } }], steps: [] }), { marks: [{ label: "Save", element: "e3" }], steps: [] });
  assert.deepEqual(parsePoint({ marks: [], steps: [{ text: "Click Save", marks: [{ label: "Save", element: "e3" }] }, { text: "", marks: [] }] }), { marks: [], steps: [{ text: "Click Save", marks: [{ label: "Save", element: "e3" }] }] });
  assert.equal(parsePoint({ marks: [{ label: "Nothing" }] }), null);
  assert.equal(parsePoint("nope"), null);
});

test("a mark lands on its control, or its box within the picture", () => {
  assert.deepEqual(placeMark({ label: "Save", element: "e3" }, look), { label: "Save", rect: { x: 2600, y: 120, width: 64, height: 28 } });
  // A box in the front window's picture: 0 to 1000 across the window.
  assert.deepEqual(placeMark({ label: "Menu", box: { image: "Front window.jpg", x: 500, y: 500, width: 100, height: 50 } }, look), { label: "Menu", rect: { x: 2420, y: 400, width: 80, height: 30 } });
  assert.deepEqual(placeMark({ label: "Clock", box: { image: "Whole screen.jpg", x: 900, y: 0, width: 100, height: 40 } }, look)?.rect, { x: 3456, y: 0, width: 171, height: 38 });
  // An id it didn't read, or a picture it didn't take: nowhere to draw.
  assert.equal(placeMark({ label: "?", element: "e99" }, look), null);
  assert.equal(placeMark({ label: "?", box: { image: "Selected area.jpg", x: 0, y: 0, width: 10, height: 10 } }, look), null);
});

test("marks follow the window when it's moved, but not the whole screen's", () => {
  const moved = windowMoved(look, { handle: "197536", bounds: { x: 2120, y: 150, width: 800, height: 600 } });
  assert.deepEqual(moved, { x: 100, y: 50 });
  assert.deepEqual(placeMark({ label: "Save", element: "e3" }, look, moved!)?.rect, { x: 2700, y: 170, width: 64, height: 28 });
  assert.deepEqual(placeMark({ label: "Clock", box: { image: "Whole screen.jpg", x: 0, y: 0, width: 100, height: 100 } }, look, moved!)?.rect.x, 1920);
  // Another app in front now: its marks would be on the wrong thing.
  assert.equal(windowMoved(look, { handle: "999", bounds: look.window! }), null);
  assert.equal(windowMoved(look, null), null);
  // An area or a whole-screen look has no window to follow.
  assert.deepEqual(windowMoved({ ...look, window: null }, null), { x: 0, y: 0 });
});

test("rings are drawn relative to the display, padded, with labels kept on screen", () => {
  assert.deepEqual(overlayMarks([{ label: "Save", rect: { x: 2600, y: 120, width: 64, height: 28 } }], look.display), [{ x: 674, y: 114, width: 76, height: 40, label: "Save", below: false }]);
  // At the very top, the label goes under the ring.
  assert.equal(overlayMarks([{ label: "Tab", rect: { x: 1930, y: 2, width: 100, height: 30 } }], look.display)[0]?.below, true);
});

test("the front window's picture covers only its part on the display", () => {
  assert.deepEqual(visiblePart({ x: 1820, y: -50, width: 400, height: 400 }, look.display), { x: 1920, y: 0, width: 300, height: 350 });
  assert.equal(visiblePart({ x: 0, y: 0, width: 100, height: 100 }, look.display), null);
});
