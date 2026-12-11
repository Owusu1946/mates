import "./load-env.js";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { app } from "./app.js";
import { getEnv } from "./env.js";
import { hostPcLinks, pcLink } from "./pc/pc-link.js";
import { liveTranscription } from "./transcribe-live.js";

const env = getEnv();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
app.get("/v1/transcribe/live", upgradeWebSocket(() => liveTranscription()));
app.get("/v1/pc/link", upgradeWebSocket(() => pcLink()));
hostPcLinks();
const server = serve({ fetch: app.fetch, port: env.PORT }, ({ port }) => console.log("API listening on http://localhost:" + port));
injectWebSocket(server);
