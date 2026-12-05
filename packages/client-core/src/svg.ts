/** Hugeicons' portable element data, shared by web and native renderers. */
export type IconData = readonly (readonly [string, Readonly<Record<string, string | number>>])[];

export const escapeSvgAttribute = (value: string | number) =>
  String(value).replace(
    /[&"<>]/g,
    (character) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[character]!,
  );

const sources = new WeakMap<IconData, string>();

/** Convert imported icon data once; BetterSVG handles parsing, sanitisation and rendering. */
export function iconSource(icon: IconData) {
  const cached = sources.get(icon);
  if (cached) return cached;
  const body = icon
    .map(([tag, attributes]) => {
      const attrs = Object.entries(attributes)
        .filter(([name]) => name !== "key")
        .map(
          ([name, value]) =>
            `${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}="${escapeSvgAttribute(value)}"`,
        )
        .join(" ");
      return `<${tag} ${attrs}/>`;
    })
    .join("");
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  sources.set(icon, source);
  return source;
}
