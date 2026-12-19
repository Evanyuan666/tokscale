import test from "node:test";
import assert from "node:assert/strict";
import { parseFx } from "../reports.mjs";
import { attachCosts, csv } from "../public/stats.mjs";

const base = {
  model: "gpt-6.2-sol",
  input: 1000000,
  output: 100000,
  reasoning: 100000,
  cacheRead: 1000000,
  cacheWrite: 1000000,
  tokens: 3200000,
};
const fx = { rate: 7, date: "2026-12-18" };
function priced(...rows) {
  return attachCosts(
    {
      days: [
        {
          date: "2026-12-19",
          clients: rows,
          tokens: rows.reduce((s, r) => s + r.tokens, 0),
        },
      ],
      projects: [],
      undated: 0,
      today: "2026-12-19",
    },
    fx,
  );
}
test("apply public base rates per bucket once, then convert USD to yuan", () => {
  const data = priced({ ...base });
  assert.ok(Math.abs(data.costs.day.costCny - 46.2) < 1e-9);
  assert.equal(data.costs.all.estimatedCny, data.costs.day.costCny);
  assert.ok(csv(data).includes('"46.2","snapshot","0","7","2026-12-18"'));
});
test("reported zero and custom estimates win over fallback prices", () => {
  const data = priced(
    { ...base, costUsd: 0, costProvenance: { kind: "providerReported" } },
    {
      ...base,
      costUsd: 1,
      costProvenance: { kind: "estimated", estimateSource: "custom" },
    },
    { ...base, costUsd: 2, costProvenance: { kind: "providerReported" } },
    { ...base, costUsd: 0.5, costProvenance: { kind: "mixed" } },
  );
  assert.equal(data.days[0].clients[0].costCny, 0);
  assert.equal(data.costs.all.costCny, 24.5);
  assert.equal(data.costs.all.reportedCny, 14);
  assert.equal(data.costs.all.estimatedCny, 7);
  assert.equal(data.costs.all.mixedCny, 3.5);
});
test("unquoted tokens and unpriced writes do not look free", () => {
  for (const model of ["unknown", "constructor", "kimi-k3"]) {
    const data = priced({
      ...base,
      model,
      costUsd: 0,
      costProvenance: { kind: "unknown" },
    });
    assert.equal(data.costs.all.costCny, null);
    assert.equal(data.costs.day.unpricedTokens, base.tokens);
    assert.equal(data.costs.week.incomplete, true);
  }
});
test("dated cost periods exclude other months and undated balances", () => {
  const data = priced({
    ...base,
    costUsd: 1,
    costProvenance: { kind: "estimated" },
  });
  data.undated = 15;
  data.days.push({
    date: "2026-11-01",
    tokens: base.tokens,
    clients: [
      { ...base, costUsd: 4, costProvenance: { kind: "providerReported" } },
    ],
  });
  attachCosts(data, fx);
  assert.equal(data.costs.month.costCny, 7);
  assert.equal(data.costs.week.unpricedTokens, 0);
  assert.equal(data.costs.all.costCny, 35);
  assert.equal(data.costs.all.unpricedTokens, 15);
});
test("ECB cross rate needs both currencies and a current reference date", () => {
  const xml =
    "<Cube time='2026-12-18'><Cube currency='USD' rate='1.0704'/><Cube currency='CNY' rate='7.1757'/></Cube>";
  assert.equal(parseFx(xml).rate, 6.7038);
  assert.throws(() => parseFx(xml.replace("USD", "EUR")));
  assert.throws(() => parseFx(xml.replace("2026", "2025")));
});
