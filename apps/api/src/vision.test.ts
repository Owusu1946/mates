import { describe, expect, it } from "vitest";
import { VISION_MODEL } from "./models.js";
import { hasImages, imageInputs, isScreenShare, modelForImages } from "./vision.js";

const catalog = imageInputs([
  { id: "z-ai/glm-5.3", architecture: { input_modalities: ["text"] } },
  { id: "moonshotai/kimi-k3", architecture: { input_modalities: ["text", "image"] } },
  { id: "broken" },
  "not a model",
]);

describe("vision routing", () => {
  it("reads which models take images", () => {
    expect(catalog.get("z-ai/glm-5.3")).toBe(false);
    expect(catalog.get("moonshotai/kimi-k3")).toBe(true);
    expect(catalog.get("broken")).toBe(false);
    expect(imageInputs(null).size).toBe(0);
  });

  it("keeps a chat model that sees, and swaps one that doesn't", () => {
    expect(modelForImages("moonshotai/kimi-k3", catalog)).toBe("moonshotai/kimi-k3");
    expect(modelForImages("moonshotai/kimi-k3:nitro", catalog)).toBe("moonshotai/kimi-k3:nitro");
    expect(modelForImages("z-ai/glm-5.3", catalog)).toBe(VISION_MODEL);
    // Not listed (or the list couldn't be read): the model known to see.
    expect(modelForImages("someone/unknown", catalog)).toBe(VISION_MODEL);
    expect(modelForImages("z-ai/glm-5.3", new Map())).toBe(VISION_MODEL);
  });

  it("only looks for a seeing model when a picture is sent", () => {
    expect(hasImages([{ role: "user", content: "hi" }])).toBe(false);
    expect(hasImages([{ role: "user", content: [{ type: "text", text: "hi" }] }])).toBe(false);
    expect(hasImages([{ role: "user", content: [{ type: "text", text: "hi" }, { type: "image_url", image_url: { url: "data:" } }] }])).toBe(true);
  });

  it("knows a shared screen by its details file", () => {
    expect(isScreenShare(["Front window.jpg", "Whole screen.jpg", "Screen details.json"])).toBe(true);
    expect(isScreenShare(["photo.jpg"])).toBe(false);
  });
});
