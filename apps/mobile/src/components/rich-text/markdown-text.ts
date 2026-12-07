const FENCE = /^\s*(```|~~~)/;

export function prepareMarkdown(text: string): string {
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (FENCE.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      const inTable = /^\s*\|/.test(line);
      return (
        line
          .replace(/^(\s*)[-*+] \[ \] /, "$1- ☐ ")
          .replace(/^(\s*)[-*+] \[[xX]\] /, "$1- ☑ ")
          // A line break inside a table cell would end the row; elsewhere it's a real break.
          .replace(/<br\s*\/?>/gi, inTable ? " " : "  \n")
          .replace(/<\/?(?:b|strong)>/gi, "**")
          .replace(/<\/?(?:i|em)>/gi, "*")
          .replace(/<\/?(?:u|sub|sup|span)[^>]*>/gi, "")
          .replace(/\\\((.+?)\\\)/g, "$1")
          .replace(/\\\[(.+?)\\\]/g, "$1")
      );
    })
    .join("\n");
}

export function plainPreview(text: string): string {
  return (
    text
      .split("\n")
      .filter((line) => !FENCE.test(line) && !/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/.test(line))
      .map((line) =>
        line
          .replace(/^\s*\|(.*?)\|?\s*$/, (_, cells: string) => cells.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · "))
          .replace(/^\s{0,3}#{1,6}(?:\s+|$)/, "")
          .replace(/^\s*>\s?/, "")
          .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ""),
      )
      .join(" ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/!?\[([^\]]*)\]\([^)]*$/, "$1")
      .replace(/\[s\d+\]/g, "")
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/(^|[\s(])[*_](?=\S)/g, "$1")
      .replace(/(\S)[*_](?=[\s).,;:!?]|$)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
  );
}
