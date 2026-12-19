import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  attachCosts,
  offlineFx,
  buckets,
  shift,
  sum,
} from "./public/stats.mjs";

const execute = promisify(execFile);
const local = fileURLToPath(
  new URL(
    "../target/release/tokscale" + (process.platform === "win32" ? ".exe" : ""),
    import.meta.url,
  ),
);
const launcher = fileURLToPath(
  new URL("./node_modules/@tokscale/cli/bin.js", import.meta.url),
);

async function report(args, refresh = false) {
  const bin = process.env.TOKSCALE_BIN || (existsSync(local) ? local : null);
  const flags = refresh
    ? ["pricing", "refresh", "--json", "--no-spinner"]
    : [...args, "--offline", "--no-spinner"];
  const { stdout, stderr } = await execute(
    bin || process.execPath,
    bin ? flags : [launcher, ...flags],
    {
      windowsHide: true,
      timeout: 300000,
      maxBuffer: 128 * 1024 * 1024,
      encoding: "utf8",
    },
  );
  if (stderr.trim()) console.warn(stderr.trim());
  return {
    data: JSON.parse(stdout),
    warning: /warning|incomplete|partial|error/i.test(stderr),
    pricingWarning:
      /unpriced|stale pricing|cost totals may be incomplete/i.test(stderr),
  };
}

export function parseFx(xml) {
  const date = xml.match(/<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const read = (code) =>
    Number(
      xml.match(
        new RegExp(
          "currency=['\"]" + code + "['\"]\\s+rate=['\"]([0-9.]+)['\"]",
        ),
      )?.[1],
    );
  const rate = Number((read("CNY") / read("USD")).toFixed(4));
  if (!date || date < offlineFx.date || !(rate > 0 && rate < 100))
    throw Error("Invalid ECB quote");
  return { date, rate, source: "ECB", fallback: false };
}

let currentFx = offlineFx,
  nextUpdate = 0,
  updating;
async function updateRates() {
  if (process.env.PARADOX_OFFLINE === "1") return;
  if (updating) return updating;
  if (Date.now() < nextUpdate) return;
  // Requests carry no session data, model IDs, file paths or usage.
  const exchange = async () => {
    const response = await fetch(
      "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml",
      { signal: AbortSignal.timeout(6000) },
    );
    if (!response.ok) throw Error("Exchange rates unavailable");
    const quote = parseFx(await response.text());
    if (quote.date >= currentFx.date) currentFx = quote;
  };
  updating = Promise.allSettled([exchange(), report([], true)])
    .then((results) => {
      const ok =
        results.every((r) => r.status === "fulfilled") &&
        results[1].value.data.sources?.every((s) => !s.error);
      nextUpdate = Date.now() + (ok ? 24 : 1) * 3600000;
      if (!ok)
        console.warn(
          "Using cached or bundled rates where public sources are unavailable.",
        );
    })
    .finally(() => {
      updating = undefined;
    });
  return updating;
}

async function zone() {
  const env = process.env;
  const base =
    process.platform === "win32"
      ? env.APPDATA
      : process.platform === "linux" && env.XDG_CONFIG_HOME;
  const dir =
    env.TOKSCALE_CONFIG_DIR ||
    join(base || join(homedir(), ".config"), "tokscale");
  try {
    const settings = JSON.parse(
      await readFile(join(dir, "settings.json"), "utf8"),
    );
    const name = settings.scanner.bucketTimezone.trim();
    new Intl.DateTimeFormat("en", { timeZone: name });
    return name;
  } catch {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
}

export function dayInZone(now, timeZone) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function count(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw Error("Invalid or unsafe token count");
  return n;
}

// Mirror TokenBreakdown::total. cacheWrite1h is already included in cacheWrite.
function breakdown(raw) {
  const values = Object.fromEntries(
    buckets.map((key) => [key, count(raw[key])]),
  );
  return {
    ...values,
    tokens: count(Object.values(values).reduce((a, b) => a + b, 0)),
  };
}
export function projects(entries) {
  const labels = new Map(),
    used = new Set();
  return entries.map((row) => {
    const key = row.workspaceKey;
    if (!labels.has(key)) {
      const label = key
        ? (row.workspaceLabel || key).split(/[\\/]/).filter(Boolean).at(-1) ||
          "工作目录"
        : "未归类";
      let name = label;
      for (let i = 2; used.has(name); i++) name = label + " · " + i;
      used.add(name);
      labels.set(key, name);
    }
    return { name: labels.get(key), model: row.model, ...breakdown(row) };
  });
}

export function normalize(graph, workspaces, timeZone, now = new Date()) {
  const today = dayInZone(now, timeZone);
  const days = graph.contributions
    .map((d) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || shift(d.date, 0) !== d.date)
        throw Error("Invalid report date");
      const clients = d.clients.map((c) => ({
        client: c.client,
        model: c.modelId,
        provider: c.providerId || "未知",
        costUsd: c.cost ?? null,
        costProvenance: c.costProvenance ?? null,
        ...breakdown(c.tokens),
      }));
      if (sum(clients) !== d.totals.tokens)
        throw Error("Inconsistent daily report");
      return {
        date: d.date,
        tokens: count(d.totals.tokens),
        clients,
        costIncomplete: d.totals.costIsComplete === false,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  if (new Set(days.map((d) => d.date)).size !== days.length)
    throw Error("Duplicate report date");
  const undated = breakdown(workspaces.undatedTokens).tokens;
  const rows = projects(workspaces.entries);
  const total = count(sum(days) + undated);
  return attachCosts(
    {
      version: graph.meta.version,
      scannedAt: now.toISOString(),
      timeZone,
      today,
      days,
      undated,
      projects: rows,
      mismatch: count(sum(rows)) !== total,
      warning: Boolean(
        workspaces.warnings?.length || workspaces.diagnostics?.length,
      ),
    },
    currentFx,
  );
}

export async function scan() {
  // Never block the local dashboard indefinitely on pricing network requests.
  await Promise.race([
    updateRates(),
    new Promise((resolve) => setTimeout(resolve, 6500).unref()),
  ]);
  // Sequential execution avoids racing Tokscale's first-run settings and shared caches.
  let graph = await report(["graph"]);
  const workspaces = await report([
    "models",
    "--json",
    "--group-by",
    "workspace,model",
  ]);
  const timeZone = await zone();
  let result = normalize(graph.data, workspaces.data, timeZone);
  // A running client may append usage between scans. Retry the older view once.
  if (
    result.mismatch &&
    sum(result.projects) > sum(result.days) + result.undated
  ) {
    graph = await report(["graph"]);
    result = normalize(graph.data, workspaces.data, timeZone);
  }
  result.warning ||= graph.warning || workspaces.warning;
  result.pricingWarning = graph.pricingWarning;
  return result;
}
