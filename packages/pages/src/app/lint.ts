/**
 * The clear tells that a page was designed by default rather than on purpose, found in its HTML.
 * Each warning says what to change; the mate fixes them with edits in the same reply. Warnings
 * never block a save: a person can ask for a purple gradient and get one.
 */

const EMOJI = /\p{Extended_Pictographic}/u;

/** Tag contents, for the elements where emoji stand in for icons. */
function textsOf(html: string, tags: string[]): string[] {
  const pattern = new RegExp(`<(${tags.join("|")})\\b[^>]*>([\\s\\S]*?)<\\/\\1>`, "gi");
  return [...html.matchAll(pattern)].map((match) => match[2]!.replace(/<[^>]+>/g, "").trim());
}

export function appStyleWarnings(html: string): string[] {
  const warnings: string[] = [];
  const lower = html.toLowerCase();

  if (/#667eea|#764ba2|#6366f1|#8b5cf6|#a855f7|#7c3aed/.test(lower) && /gradient\(/.test(lower))
    warnings.push("A violet or indigo gradient is the most common sign of a default design. Use solid surfaces from the kit (var(--m-surface), var(--m-bg)) with the tint as the one accent.");
  else if (/(linear|radial)-gradient\([^)]*(violet|purple|indigo)/.test(lower)) warnings.push("Drop the purple gradient; solid kit surfaces with the tint read as designed.");
  if (/background-clip\s*:\s*text|-webkit-background-clip\s*:\s*text/.test(lower)) warnings.push("Gradient text: make headings solid var(--m-label) and let size and weight carry them.");
  if (/font-family\s*:\s*['"]?(inter|poppins|montserrat)\b/.test(lower) || /fonts\.googleapis\.com\/css2?\?family=(inter|poppins|montserrat)\b/.test(lower))
    warnings.push("Inter, Poppins or Montserrat as the main font: use the kit's system font (var(--m-font)), which is SF on Apple devices.");
  if ((lower.match(/backdrop-filter\s*:/g) ?? []).length > 1) warnings.push("Frosted glass on several surfaces: keep surfaces solid; at most a tab bar may blur.");
  if (/lorem ipsum|john doe|jane doe|john smith|jane smith|acme (corp|inc)/.test(lower)) warnings.push("Placeholder content: use what the user gave or what you found, or an empty state that says what to add.");
  if (/border-left\s*:\s*([3-9]|\d{2,})px/.test(lower) && /border-radius/.test(lower)) warnings.push("A thick coloured border down one side of a rounded card: use a kit row icon, a badge or the section header instead.");
  if (textsOf(html, ["h1", "h2", "h3", "button", "th"]).some((text) => EMOJI.test(text)) || /<li\b[^>]*>\s*\p{Extended_Pictographic}/u.test(html))
    warnings.push("Emoji used as icons or bullets: use the kit's icons (<svg class=\"m-icon\"><use href=\"#i-…\"/></svg>) or none.");
  if (!/class\s*=\s*["'][^"']*\bm-[a-z]/.test(html)) warnings.push("The page doesn't use the kit: build it from .m-screen, .m-nav, .m-section/.m-list/.m-row, .m-btn, .m-field and the --m-* tokens.");
  return warnings;
}
