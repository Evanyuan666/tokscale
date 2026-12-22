import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scan } from "./reports.mjs";
import { checkNewModels } from "./model-watch.mjs";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ...["app", "stats", "charts"].map((name) => [
    "/" + name + ".mjs",
    [name + ".mjs", "text/javascript"],
  ]),
]);

export function dashboard(load = scan, loadModels = checkNewModels) {
  let running;
  let modelsRunning;
  const server = createServer(async (req, res) => {
    const host = "127.0.0.1:" + server.address().port;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site"
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "GET") return res.writeHead(405).end();
    try {
      const url = new URL(req.url || "/", "http://" + host);
      if (url.pathname === "/api/usage") {
        if (req.headers["x-observatory"] !== "local")
          return res.writeHead(403).end();
        running ??= load().finally(() => {
          running = undefined;
        });
        const data = await running;
        res
          .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
          .end(JSON.stringify(data));
        return;
      }
      if (url.pathname === "/api/models") {
        if (req.headers["x-observatory"] !== "local")
          return res.writeHead(403).end();
        const force = url.searchParams.get("refresh") === "1";
        const daysParam = Number(url.searchParams.get("days"));
        const days = Number.isInteger(daysParam) && daysParam > 0 && daysParam <= 365 ? daysParam : 30;
        const vendorsRaw = url.searchParams.get("vendor") || "";
        const vendors = vendorsRaw
          ? vendorsRaw.split(",").map((v) => v.trim()).filter(Boolean)
          : undefined;
        modelsRunning ??= loadModels({ force, days, vendors }).finally(() => {
          modelsRunning = undefined;
        });
        const modelsData = await modelsRunning;
        res
          .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
          .end(JSON.stringify(modelsData));
        return;
      }
      if (!files.has(url.pathname)) return res.writeHead(404).end();
      const [file, type] = files.get(url.pathname);
      const bytes = await readFile(
        new URL("./public/" + file, import.meta.url),
      );
      res
        .writeHead(200, { "Content-Type": type + "; charset=utf-8" })
        .end(bytes);
    } catch (error) {
      console.error("Report or file unavailable:", error.code || error.name);
      res.writeHead(500).end("Local report unavailable");
    }
  });
  return server;
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.title = "Paradox Haze - Token Observatory";
  const port = Number(process.env.PORT || 4317);
  function openDashboard(url) {
    if (process.platform === "win32" && process.argv.includes("--open")) {
      execFile("explorer.exe", [url], { windowsHide: true }, () => {});
    }
  }
  const server = dashboard();
  server.on("error", async (err) => {
    if (err.code === "EADDRINUSE") {
      const url = "http://127.0.0.1:" + port;
      try {
        const response = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(2500),
        });
        if (
          response.ok &&
          (await response.text()).includes(
            "<title>Paradox Haze — Token Observatory</title>",
          )
        ) {
          console.log("Paradox Haze is already running at " + url);
          openDashboard(url);
          return;
        }
      } catch {
        /* Another application may own the port. */
      }
    }
    console.error("Cannot start Paradox Haze:", err.message);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", function () {
    const url = "http://127.0.0.1:" + this.address().port;
    console.log("Paradox Haze — Token Observatory   " + url);
    openDashboard(url);
  });
}
