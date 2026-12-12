import assert from "node:assert/strict";
import { test } from "node:test";
import { admitFiles, MAX_FILE_BYTES, MAX_FILES } from "./attachments.logic.ts";

test("duplicates are dropped quietly; too big and too many say why", () => {
  const current = [{ name: "a.png", size: 10 }];
  assert.deepEqual(admitFiles(current, [{ name: "a.png", size: 10 }, { name: "b.png", size: 20 }]), { added: [{ name: "b.png", size: 20 }], skipped: null });

  const big = admitFiles([], [{ name: "huge.mov", size: MAX_FILE_BYTES + 1 }]);
  assert.deepEqual(big.added, []);
  assert.equal(big.skipped, "Not added: 1 file is over 4.0 MB.");

  const full = Array.from({ length: MAX_FILES - 1 }, (_, index) => ({ name: `f${index}`, size: 1 }));
  const over = admitFiles(full, [{ name: "x", size: 1 }, { name: "y", size: 1 }]);
  assert.deepEqual(over.added.map((file) => file.name), ["x"]);
  assert.equal(over.skipped, `Not added: up to ${MAX_FILES} files a message.`);
});
