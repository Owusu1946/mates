import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFilesTree, fileSize, type FileNode } from "./filesTree.logic.ts";

const files = [
  { path: "src/components/Menu.tsx", size: 10 },
  { path: "src/components/Hero.tsx", size: 10 },
  { path: "src/main.tsx", size: 10 },
  { path: "README.md", size: 10 },
  { path: "public/img/logo10.png", size: 10 },
  { path: "public/img/logo2.png", size: 10 },
  { path: "index.html", size: 10 },
];

const shape = (nodes: FileNode[]): unknown[] => nodes.map((node) => (node.kind === "dir" ? [node.name, node.files, shape(node.children)] : node.name));

test("folders come first, names in natural order, and a folder with one folder inside is one row", () => {
  assert.deepEqual(shape(buildFilesTree(files)), [
    ["public/img", 2, ["logo2.png", "logo10.png"]],
    ["src", 3, [["components", 2, ["Hero.tsx", "Menu.tsx"]], "main.tsx"]],
    "index.html",
    "README.md",
  ]);
});

test("a folder row keeps its full path, so opening a file inside it works", () => {
  const publicImg = buildFilesTree(files)[0] as Extract<FileNode, { kind: "dir" }>;
  assert.equal(publicImg.path, "public/img");
  assert.equal(publicImg.children[0]!.path, "public/img/logo2.png");
});

test("search keeps the files whose path holds it, any case, with their folders", () => {
  assert.deepEqual(shape(buildFilesTree(files, "MENU")), [["src/components", 1, ["Menu.tsx"]]]);
  assert.deepEqual(shape(buildFilesTree(files, "nothing")), []);
});

test("sizes read short", () => {
  assert.deepEqual([fileSize(900), fileSize(1_500), fileSize(50_000), fileSize(3 * 1024 * 1024)], ["900 B", "1.5 KB", "49 KB", "3.0 MB"]);
});
