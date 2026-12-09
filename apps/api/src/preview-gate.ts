/**
 * The gate in front of a running app in the cloud. The sandbox's port is reachable from the
 * internet, so nothing reaches the dev server without a ticket (T3 Code's rule for remote previews:
 * never an unauthenticated route into the host, docs/internals/05_remote.md).
 *
 * Opening the link with `?mates_preview=<ticket>` sets a cookie and drops the ticket from the URL;
 * after that, requests and websockets (live reload) pass through. The dev server sees `localhost`
 * as its host and origin: Vite refuses hosts it doesn't know, and a tunnel's would be one.
 *
 * It runs inside the sandbox with plain Node, so it is a script, written there by the API.
 */
export const PREVIEW_GATE_SCRIPT = String.raw`
import http from "node:http";
import net from "node:net";

const TICKET = process.env.MATES_PREVIEW_TICKET;
const TARGET = Number(process.env.MATES_PREVIEW_TARGET);
const PORT = Number(process.env.MATES_PREVIEW_PORT);
const COOKIE = "mates_preview";
const LOCAL = "localhost:" + TARGET;

const hasTicket = (req) => (req.headers.cookie ?? "").split(";").some((part) => part.trim() === COOKIE + "=" + TICKET);

// What the dev server sees: our cookie removed, and its own host and origin.
function forwardHeaders(req) {
  const headers = { ...req.headers, host: LOCAL };
  if (headers.origin) headers.origin = "http://" + LOCAL;
  if (headers.referer) headers.referer = headers.referer.replace(/^https?:\/\/[^/]+/, "http://" + LOCAL);
  const rest = (req.headers.cookie ?? "").split(";").map((part) => part.trim()).filter((part) => part && !part.startsWith(COOKIE + "="));
  if (rest.length) headers.cookie = rest.join("; ");
  else delete headers.cookie;
  return headers;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://gate");
  if (url.searchParams.get(COOKIE) === TICKET) {
    url.searchParams.delete(COOKIE);
    res.writeHead(302, {
      location: url.pathname + url.search,
      "set-cookie": COOKIE + "=" + TICKET + "; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=7200",
      "cache-control": "no-store",
    });
    res.end();
    return;
  }
  if (!hasTicket(req)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("This preview link has expired. Open it again from Mates.");
    return;
  }
  const upstream = http.request({ host: "127.0.0.1", port: TARGET, method: req.method, path: req.url, headers: forwardHeaders(req) }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("The app isn’t answering yet. It may still be starting, so try again in a moment.");
  });
  req.pipe(upstream);
});

server.on("upgrade", (req, socket, head) => {
  if (!hasTicket(req)) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  const upstream = net.connect(TARGET, "127.0.0.1", () => {
    const headers = forwardHeaders(req);
    const lines = [req.method + " " + req.url + " HTTP/1.1"];
    for (const [name, value] of Object.entries(headers)) for (const one of [value].flat()) if (one !== undefined) lines.push(name + ": " + one);
    upstream.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(PORT, "0.0.0.0");
`;
