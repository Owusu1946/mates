/** Native app links, or the browser completion page on an explicitly allowed HTTPS origin. */
export function isIntegrationCallback(value: string, allowedOrigins: string[]) {
  if (/^(exp|exps|muse-clone|mates):\/\//.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && allowedOrigins.includes(url.origin)
      && url.pathname === "/connected" && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}
