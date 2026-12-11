// Run with node scripts/generate-widget-shapes.cjs after changing the shared mascot artwork.
// WidgetKit loads these bundled vector assets without needing the React Native renderer.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = path.resolve(__dirname, "../../../packages/mascot/src/index.tsx");
const compiled = ts.transpileModule(fs.readFileSync(source, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
}).outputText;
const mascotModule = { exports: {} };
new Function("require", "module", "exports", compiled)(require, mascotModule, mascotModule.exports);
const { SHAPE_NAMES, SHAPES, FACE_BOX, EXPRESSIONS, POOLS, toPath, anchorTransform } = mascotModule.exports;
const destination = path.resolve(__dirname, "../assets/widget-shapes");
fs.mkdirSync(destination, { recursive: true });
const eyes = EXPRESSIONS[POOLS.idle[0]].map(ring => `<path d="${toPath(ring)}"/>`).join("");
for (const name of SHAPE_NAMES) {
  const shape = SHAPES[name];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FACE_BOX}" height="${FACE_BOX}" viewBox="0 0 ${FACE_BOX} ${FACE_BOX}"><g transform="${shape.fit}">${shape.body.replaceAll("{{GRADIENT}}", "#FFFFFF")}</g><g fill="#242424" transform="${anchorTransform(shape.anchor)}">${eyes}</g></svg>\n`;
  fs.writeFileSync(path.join(destination, `${name}.svg`), svg);
}
