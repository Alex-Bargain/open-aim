#!/usr/bin/env node
// preview-serve-v1 (26 Dec 2026): serves the preview build (scripts/build-preview.mjs) on your computer with the
// same URL rules GitHub Pages uses: / → index.html, a folder URL without the last slash redirects to the slash
// form, files are served as they are. Usage: node scripts/serve-preview.mjs [--dir preview-dist] [--port 3000]
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
let dir = "preview-dist", port = 3000;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--dir") dir = argv[++i];
  else if (argv[i].startsWith("--dir=")) dir = argv[i].slice(6);
  else if (argv[i] === "--port") port = Number(argv[++i]);
  else if (argv[i].startsWith("--port=")) port = Number(argv[i].slice(7));
  else { console.error(`unknown option ${argv[i]}`); process.exit(1); }
}
const root = path.resolve(ROOT, dir);
if (!fs.existsSync(path.join(root, "aim", "index.html"))) {
  console.error(`preview-serve: ${root} has no aim/index.html; run node scripts/build-preview.mjs first`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".glb": "model/gltf-binary",
  ".bin": "application/octet-stream", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
  ".wav": "audio/wav", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".webmanifest": "application/manifest+json", ".gz": "application/gzip",
};

const LOG = process.env.PREVIEW_LOG === "1"; // PREVIEW_LOG=1 prints every request (debugging)
const started = Date.now();

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }).end(); return; }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400).end(); return; }
  if (LOG) res.on("finish", () => console.log(`${((Date.now() - started) / 1000).toFixed(1)}s ${res.statusCode} ${req.method} ${pathname}${new URL(req.url, "http://x").search}`));
  if (pathname.endsWith("/index.html")) { res.writeHead(301, { Location: pathname.slice(0, -"index.html".length) }).end(); return; }
  const file = path.join(root, path.normalize(pathname));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  let stat;
  try { stat = fs.statSync(file); } catch { stat = null; }
  if (stat && stat.isDirectory()) {
    if (!pathname.endsWith("/")) { res.writeHead(301, { Location: pathname + "/" + (req.url.includes("?") ? "?" + req.url.split("?")[1] : "") }).end(); return; }
    return send(path.join(file, "index.html"), pathname, req, res);
  }
  if (stat && stat.isFile()) return send(file, pathname, req, res);
  // Pages serves extensionless files it finds; a missing path is a plain 404
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
});

function send(file, pathname, req, res) {
  let stat;
  try { stat = fs.statSync(file); } catch { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found"); return; }
  if (!stat.isFile()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found"); return; }
  const ext = path.extname(file).toLowerCase();
  const isData = !ext && (pathname.startsWith("/local-api/") || pathname.startsWith("/prod-api/"));
  const type = TYPES[ext] || (isData ? "application/json; charset=utf-8" : "application/octet-stream");
  const map = pathname.startsWith("/aim-maps/");
  const cache = map ? "public, max-age=86400" : "no-cache";
  res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Cache-Control": cache });
  if (req.method === "HEAD") { res.end(); return; }
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

server.listen(port, "0.0.0.0", () => console.log(`preview-serve: http://localhost:${port}/  (folder ${root})`));
