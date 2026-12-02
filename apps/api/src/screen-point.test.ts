import { describe, expect, it } from "vitest";
import { parsePointScreen, pointLabel } from "./screen-point.js";

describe("pointing at the user's screen", () => {
  it("keeps marks with an element or a box, trimmed and clamped", () => {
    const point = parsePointScreen({
      marks: [
        { label: "  Settings  ", element: "e12" },
        { label: "Save", box: { image: "Front window.jpg", x: 900, y: -5, width: 300, height: 40 } },
        { label: "Nowhere" },
        { label: "Bad id", element: "button-3" },
        { label: "Bad image", box: { image: "Desktop.png", x: 1, y: 1, width: 1, height: 1 } },
      ],
    });
    expect(point).toEqual({
      marks: [
        { label: "Settings", element: "e12" },
        { label: "Save", box: { image: "Front window.jpg", x: 900, y: 0, width: 100, height: 40 } },
      ],
      steps: [],
    });
  });

  it("takes steps, each with its own marks", () => {
    const point = parsePointScreen({ steps: [{ text: "Click Settings", marks: [{ label: "Settings", element: "e3" }] }, { text: "Turn on two-step", marks: [] }, { text: "", marks: [] }] });
    expect(point).toEqual({ marks: [], steps: [{ text: "Click Settings", marks: [{ label: "Settings", element: "e3" }] }, { text: "Turn on two-step", marks: [] }] });
    expect("error" in point ? "" : pointLabel(point)).toBe("Showed 2 steps on your screen");
  });

  it("says why when there's nothing to point at", () => {
    expect(parsePointScreen({ marks: [{ label: "Nowhere" }] })).toHaveProperty("error");
    expect(parsePointScreen({ steps: [{ text: "Think about it", marks: [] }] })).toHaveProperty("error");
    expect(parsePointScreen({})).toHaveProperty("error");
  });

  it("names what it pointed at", () => {
    expect(pointLabel({ marks: [{ label: "Settings", element: "e1" }, { label: "Save", element: "e2" }], steps: [] })).toBe("Pointed at Settings, Save on your screen");
  });
});
