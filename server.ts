/**
 * Royal Doctor platform server: Next.js (API + management web app) and Socket.IO on one port.
 *   npm run dev     → development with hot reload
 *   npm start       → production (after `npm run build`)
 * Needs a long-lived Node process (Docker / VM / AWS ECS in me-central-1) — not serverless.
 */
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import next from "next";
import { attachSocketServer } from "./src/server/socket";
import { blockedReason, countRequest, maxBody, noteProbe, refreshBlocks } from "./src/server/firewall";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev, hostname: "0.0.0.0", port });
const handle = app.getRequestHandler();

await app.prepare();
await refreshBlocks(true);
setInterval(() => void refreshBlocks(true), 4000).unref(); // blocks and unblocks take effect within 4 seconds, on every request

/**
 * The real visitor address, used for sign-in limits and blocking. Works by itself (TRUST_PROXY unset = "auto"):
 * - a request that arrives from inside this machine or a private network (nginx on the same server, an AWS load
 *   balancer inside the VPC, Elastic Beanstalk, Lightsail) came through a proxy, so the visitor is the last
 *   public address that proxy appended to X-Forwarded-For (a visitor can only write at the FRONT of that list);
 * - a request that arrives straight from the internet ignores X-Forwarded-For entirely, so it can't be faked.
 * Override only for CDNs whose servers have public addresses (CloudFront, Cloudflare): TRUST_PROXY=2 counts two
 * proxies from the end. TRUST_PROXY=false never reads the header.
 */
const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i;
const PROXY_MODE = (() => {
  const v = (process.env.TRUST_PROXY ?? "auto").trim().toLowerCase();
  if (v === "false" || v === "off" || v === "0" || v === "no") return 0;
  if (v === "true") return 1;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 10 ? n : "auto";
})();
const callerIp = (req: import("node:http").IncomingMessage) => {
  const sock = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  if (PROXY_MODE === 0) return sock;
  const chain = String(req.headers["x-forwarded-for"] ?? "").split(",").map((x) => x.trim().replace(/^::ffff:/, "")).filter(Boolean);
  if (!chain.length) return sock;
  if (PROXY_MODE !== "auto") return chain[chain.length - PROXY_MODE] ?? chain[0];
  if (!PRIVATE.test(sock)) return sock; // straight from the internet: the header is the visitor's own words
  for (let i = chain.length - 1; i >= 0; i--) if (!PRIVATE.test(chain[i])) return chain[i]; // last public hop
  return chain[chain.length - 1]; // only private addresses (office network / local testing)
};
const refuse = (res: import("node:http").ServerResponse, status: number, code: string, message: string, api: boolean) => {
  res.writeHead(status, api ? { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } : { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(api ? JSON.stringify({ error: { code, message } }) : `<!doctype html><meta charset="utf-8"><title>Royal Doctor</title><body style="font-family:system-ui;padding:40px;color:#1b2245"><h2>Access blocked</h2><p>${message}</p></body>`);
};

const server = createServer((req, res) => {
  // The real caller address for rate limits (a client can't fake this header: we overwrite it).
  const ip = callerIp(req);
  req.headers["x-rd-client-ip"] = ip;
  const path = (req.url ?? "/").split("?")[0];
  const api = path.startsWith("/api/");
  // 1. Blocked addresses are refused everywhere.
  const why = blockedReason(ip);
  if (why) return refuse(res, 403, "blocked", `This network address has been blocked (${why}). If this is a mistake, contact Royal Doctor.`, api);
  // 2. Scanners and floods.
  noteProbe(ip, path);
  if (!path.startsWith("/_next/static/") && !path.startsWith("/brand/") && !countRequest(ip)) {
    res.setHeader("retry-after", "60");
    return refuse(res, 429, "too_many", "Too many requests from this network — wait a minute and try again.", api);
  }
  // 3. Request size: refuse big bodies before reading them (uploads get more room).
  if (api && req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    const len = Number(req.headers["content-length"] ?? NaN);
    const limit = maxBody(path);
    if (!Number.isFinite(len) && req.headers["transfer-encoding"]) return refuse(res, 411, "length_required", "Send the request with a Content-Length.", true);
    if (len > limit) {
      res.setHeader("connection", "close");
      refuse(res, 413, "too_large", `The request is too large (${Math.round(limit / 1048576)} MB max).`, true);
      req.resume();
      return;
    }
  }
  return handle(req, res);
});
// The live connection (Socket.IO upgrade) is refused for blocked addresses too.
server.prependListener("upgrade", (req, socket) => {
  req.headers["x-rd-client-ip"] = callerIp(req); // live connection sees the same address as the API
  if (blockedReason(req.headers["x-rd-client-ip"] as string)) socket.destroy();
});
await attachSocketServer(server);
/** This computer's addresses on the local network (Wi-Fi / Ethernet) — what a phone on the same Wi-Fi uses. */
function lanAddresses() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => ({ name, address: a.address })))
    .filter((a) => !/^169\.254\./.test(a.address) && !/vEthernet|VirtualBox|VMware|docker|WSL/i.test(a.name));
}

// Listen on every network interface (not only localhost) so phones on the same Wi-Fi can connect.
server.listen(port, "0.0.0.0", () => {
  console.log(`[server] ${dev ? "development" : "production"}`);
  console.log(`[server] Local:   http://localhost:${port}`);
  for (const a of lanAddresses()) console.log(`[server] Network: http://${a.address}:${port}   (${a.name}) ← use this on phones`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
