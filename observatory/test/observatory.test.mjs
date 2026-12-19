import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { dayInZone, normalize, projects } from "../reports.mjs";
import {
  csv,
  totals,
  series,
  start,
  ranked,
  validGoal,
} from "../public/stats.mjs";
import { dashboard } from "../server.mjs";

// Synthetic fixtures are confined to the test suite.
const usage = {
  input: 1,
  output: 2,
  cacheRead: 3,
  cacheWrite: 4,
  cacheWrite1h: 2,
  reasoning: 5,
};
const entry = {
  workspaceLabel: "tree",
  workspaceKey: "/a/tree",
  model: "model",
  ...usage,
};
function report() {
  const contributions = ["2024-12-29", "2024-12-30", "2025-01-01"].map(
    (date) => ({
      date,
      totals: { tokens: 15 },
      clients: [{ client: "client", modelId: "model", tokens: usage }],
    }),
  );
  const workspaces = { entries: Array(4).fill(entry), undatedTokens: usage };
  const graph = { meta: { version: "test" }, contributions };
  return { graph, workspaces };
}
function snapshot() {
  const { graph, workspaces } = report();
  return normalize(graph, workspaces, "UTC", new Date("2025-01-01T12:00Z"));
}

test("Monday weeks cross New Year, undated balances only affect all-time totals", () => {
  const data = snapshot();
  assert.equal(data.mismatch, false);
  assert.deepEqual(totals(data), { day: 15, week: 30, month: 15, all: 60 });
  assert.equal(start("2025-01-05", "week"), "2024-12-30");
  assert.equal(start("2025-01-06", "week"), "2025-01-06");
  assert.deepEqual(ranked(data.projects, "name"), [
    { name: "tree", tokens: 60 },
  ]);
  assert.equal(data.days[0].clients[0].tokens, 15);
});

test("calendar series fill leap day and preserve partial periods", () => {
  const data = snapshot();
  const range = (unit) =>
    series(data.days, "2024-12-29", "2025-01-02", unit).map((r) => r.tokens);
  assert.deepEqual(range("month"), [30, 15]);
  assert.deepEqual(range("week"), [15, 30]);
  assert.deepEqual(range("day"), [15, 15, 0, 15, 0]);
  assert.equal(
    series([], "2024-02-28", "2024-03-01", "day")[1].from,
    "2024-02-29",
  );
});

test("use scanner zone independently of host zone and DST", () => {
  const now = new Date("2026-03-08T07:59Z");
  assert.equal(dayInZone(now, "Asia/Shanghai"), "2026-03-08");
  assert.equal(dayInZone(now, "America/Los_Angeles"), "2026-03-07");
});

test("empty, inconsistent and unsafe reports stay distinguishable", () => {
  const { graph, workspaces } = report();
  const empty = normalize(
    { ...graph, contributions: [] },
    {
      entries: [],
      undatedTokens: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        reasoning: 0,
      },
    },
    "UTC",
  );
  assert.deepEqual(totals(empty), { day: 0, week: 0, month: 0, all: 0 });
  assert.ok(normalize(graph, { ...workspaces, entries: [] }, "UTC").mismatch);
  assert.throws(() =>
    normalize(
      graph,
      { ...workspaces, undatedTokens: { ...usage, input: 2 ** 53 } },
      "UTC",
    ),
  );
  graph.contributions[0].totals.tokens++;
  assert.throws(() => normalize(graph, workspaces, "UTC"), /Inconsistent/);
});

test("workspace keys disambiguate duplicate labels, paths stay private", () => {
  const rows = projects([
    entry,
    { ...entry, workspaceKey: "/b/tree" },
    entry,
    { ...entry, workspaceKey: null },
  ]);
  assert.deepEqual(
    rows.map((r) => r.name),
    ["tree", "tree · 2", "tree", "未归类"],
  );
  assert.ok(!JSON.stringify(rows).includes("/a/"));
});

test("CSV covers both views and escapes quotes, multiline cells and formulas", () => {
  const data = snapshot();
  data.projects[0].name = '  =A1,"\n';
  const file = csv(data);
  assert.ok(file.startsWith("\uFEFF"));
  assert.ok(file.includes('"summary","all","","","","","60"'));
  assert.ok(
    file.includes('"daily","2025-01-01","client","未知","model","","15"'),
  );
  assert.ok(file.includes('"undated"'));
  assert.ok(file.includes('"\'  =A1,""\n"'));
});

test("goal must be a positive safe integer with known period", () => {
  assert.ok(validGoal({ period: "all", target: 1 }));
  for (const target of [NaN, Infinity, 0, -1, 1.2, "10", 2 ** 53])
    assert.ok(!validGoal({ period: "day", target }));
  assert.ok(!validGoal({ period: "bad", target: 1 }));
});

test("loopback endpoint restricts host, origin, methods, assets and concurrent scans", async (t) => {
  let calls = 0;
  const server = dashboard(async () => {
    calls++;
    await new Promise((ok) => setTimeout(ok, 50));
    return snapshot();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const query = (path = "/api/usage", headers = {}, method = "GET") =>
    new Promise((ok, fail) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path,
          headers,
          method,
        },
        (res) => {
          res.resume();
          res.on("end", () => ok(res.statusCode));
        },
      );
      req.on("error", fail);
      req.end();
    });
  const headers = { "x-observatory": "local" };
  assert.equal(await query("/"), 200);
  assert.equal(await query("/reports.mjs"), 404);
  assert.equal(await query(), 403);
  assert.equal(
    await query(undefined, { ...headers, host: "outside.invalid" }),
    403,
  );
  assert.equal(
    await query(undefined, { ...headers, origin: "https://outside.invalid" }),
    403,
  );
  assert.equal(await query(undefined, headers, "POST"), 405);
  assert.deepEqual(
    await Promise.all([query(undefined, headers), query(undefined, headers)]),
    [200, 200],
  );
  assert.equal(calls, 1);
});
