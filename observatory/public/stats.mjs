export const periods = {
  day: "今日",
  week: "本周",
  month: "本月",
  all: "累计",
};
export const buckets = [
  "input",
  "output",
  "cacheRead",
  "cacheWrite",
  "reasoning",
];
export const sum = (rows) => rows.reduce((n, row) => n + row.tokens, 0);

// ECB euro reference rates, rounded to four decimals for reproducible exports.
export const offlineFx = {
  date: "2026-12-18",
  rate: 6.7038,
  source: "ECB",
  fallback: true,
};

// 2026-12-19 Tokscale public catalog snapshot (LiteLLM/OpenRouter).
// USD per million input, output (including reasoning), cache read, cache write.
// Only used when Tokscale has no quote, including on older desktop servers.
const rates = {
  "gpt-6.3-astra": [8, 40, 0.4, 10],
  "gpt-6.2-astra": [8, 40, 0.4, 10],
  "gpt-6.2-sol": [2, 10, 0.1, 2.5],
  "gpt-6.1-sol": [2, 10, 0.1, 2.5],
  "gpt-6.1-terra": [1, 5, 0.05, 1.25],
  "gpt-6-sol": [2, 10, 0.2, 2.5],
  "gpt-6-astra": [10, 50, 1, 12.5],
  "gpt-6-luna": [0.1, 0.5, 0.01, 0.125],
  "gpt-5.4": [2.5, 15, 0.25, 2.5],
  "gpt-5.5": [5, 30, 0.5, 5],
  "gpt-5.4-mini": [0.75, 4.5, 0.075, 0.75],
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-opus-4-8": [5, 25, 0.5, 6.25],
  "claude-opus-4-7": [5, 25, 0.5, 6.25],
  "claude-opus-4-6": [5, 25, 0.5, 6.25],
  "claude-sonnet-4-6": [3, 15, 0.3, 3.75],
  "claude-haiku-4-5": [1, 5, 0.1, 1.25],
  "deepseek-flash": [0.3, 1.2, 0.006, 0],
  "deepseek-v4-flash": [0.3, 1.2, 0.006, 0],
  "deepseek-v4.1-flash": [0.05, 0.48, 0.018],
  "deepseek-v4-pro": [1.32, 3.96, 0.044, 0],
  "gemini-4-hydrogen": [1.5, 7.5, 0.075],
  "gemini-4-hydrogen-tiered-high": [1.5, 7.5, 0.075],
  "gemini-4-neon": [3, 15, 0.15],
  "gemini-3.1-pro-preview": [2, 12, 0.2],
  "gemini-3-flash-preview": [0.5, 3, 0.05],
  "glm-5.2": [1.4, 4.4, 0.26],
  "glm-5.2-a": [1.4, 4.4, 0.26],
  "glm-5": [0.6, 1.92, 0.12],
  "kimi-k3": [3, 15, 0.3],
  "kimi-k2.5": [0.5, 2.5, 0.15],
};

function quote(item, fx) {
  const { kind, estimateSource } = item.costProvenance ?? {};
  const known = Number.isFinite(item.costUsd) && item.costUsd >= 0;
  let source = "unpriced",
    usd = null;
  if (
    known &&
    (kind === "providerReported" ||
      kind === "estimated" ||
      kind === "mixed" ||
      item.costUsd > 0)
  ) {
    source =
      kind === "providerReported"
        ? "reported"
        : kind === "estimated"
          ? estimateSource === "custom"
            ? "custom"
            : "estimated"
          : "mixed";
    usd = item.costUsd;
  } else if (
    (!kind || kind === "unknown") &&
    (item.costUsd == null || item.costUsd === 0) &&
    Object.hasOwn(rates, item.model)
  ) {
    const [input, output, read, write] = rates[item.model];
    if (!item.cacheWrite || write != null) {
      usd =
        (item.input * input +
          (item.output + item.reasoning) * output +
          item.cacheRead * read +
          item.cacheWrite * (write ?? 0)) /
        1e6;
      source = "snapshot";
    }
  }
  return { costSource: source, costCny: usd === null ? null : usd * fx.rate };
}

export function costSummary(rows, undated = 0) {
  let costCny = null,
    unpricedTokens = undated,
    reportedCny = 0,
    estimatedCny = 0,
    mixedCny = 0;
  const sources = new Set();
  for (const row of rows) {
    if (!row.tokens && !row.costCny) continue;
    sources.add(row.costSource);
    if (row.costCny == null) {
      unpricedTokens += row.tokens;
      continue;
    }
    costCny = (costCny ?? 0) + row.costCny;
    if (row.costSource === "reported") reportedCny += row.costCny;
    else if (row.costSource === "mixed") mixedCny += row.costCny;
    else estimatedCny += row.costCny;
  }
  return {
    costCny,
    reportedCny,
    estimatedCny,
    mixedCny,
    unpricedTokens,
    sources: [...sources],
  };
}

export function attachCosts(data, fx = offlineFx) {
  data.fx = fx;
  for (const day of data.days) {
    for (const item of day.clients) Object.assign(item, quote(item, fx));
    day.cost = costSummary(day.clients);
  }
  data.costs = Object.fromEntries(
    Object.keys(periods).map((key) => {
      const since = start(data.today, key);
      const days = data.days.filter(
        (d) => key === "all" || (d.date >= since && d.date <= data.today),
      );
      const cost = costSummary(
        days.flatMap((d) => d.clients),
        key === "all" ? data.undated : 0,
      );
      cost.incomplete =
        cost.unpricedTokens > 0 || days.some((d) => d.costIncomplete);
      return [key, cost];
    }),
  );
  return data;
}

export function shift(date, days) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function start(date, period) {
  if (period === "all") return "";
  if (period === "month") return date.slice(0, 7) + "-01";
  if (period === "week")
    return shift(date, -((new Date(date).getUTCDay() + 6) % 7));
  return date;
}

export function totals(data) {
  return Object.fromEntries(
    Object.keys(periods).map((key) => {
      const since = start(data.today, key);
      return [
        key,
        key === "all"
          ? sum(data.days) + data.undated
          : sum(
              data.days.filter((d) => d.date >= since && d.date <= data.today),
            ),
      ];
    }),
  );
}

export function series(days, since, until, unit) {
  const values = new Map(days.map((d) => [d.date, d.tokens]));
  const result = [];
  for (let date = since; date <= until; date = shift(date, 1)) {
    const key = start(date, unit);
    if (result.at(-1)?.key !== key) result.push({ key, from: date, tokens: 0 });
    const item = result.at(-1);
    item.to = date;
    item.tokens += values.get(date) ?? 0;
  }
  return result;
}

export function ranked(rows, field) {
  const counts = new Map();
  for (const row of rows)
    counts.set(row[field], (counts.get(row[field]) ?? 0) + row.tokens);
  return [...counts]
    .map(([name, tokens]) => ({ name, tokens }))
    .sort((a, b) => b.tokens - a.tokens);
}

export function validGoal(goal) {
  return (
    goal &&
    Object.hasOwn(periods, goal.period) &&
    Number.isSafeInteger(goal.target) &&
    goal.target > 0
  );
}

function csvCell(value) {
  const str = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}

// These are alternative views of the same usage. Never sum across sections.
export function csv(data) {
  const price = (amount, source, missing) => [
    amount == null ? "" : Number(amount.toFixed(8)),
    source,
    missing,
    data.fx?.rate ?? "",
    data.fx?.date ?? "",
  ];
  const rows = [
    [
      "section",
      "date_or_period",
      "client",
      "provider",
      "model",
      "workspace",
      "tokens",
      ...buckets,
      "cost_cny",
      "cost_source",
      "unpriced_tokens",
      "usd_cny",
      "fx_date",
    ],
  ];
  for (const [key, value] of Object.entries(totals(data)))
    rows.push([
      "summary",
      key,
      "",
      "",
      "",
      "",
      value,
      ...buckets.map(() => ""),
      ...price(
        data.costs?.[key]?.costCny,
        data.costs?.[key]?.sources.join("+"),
        data.costs?.[key]?.unpricedTokens,
      ),
    ]);
  for (const d of data.days)
    for (const item of d.clients)
      rows.push([
        "daily",
        d.date,
        item.client,
        item.provider,
        item.model,
        "",
        item.tokens,
        ...buckets.map((key) => item[key]),
        ...price(
          item.costCny,
          item.costSource,
          item.costCny == null ? item.tokens : 0,
        ),
      ]);
  if (data.undated)
    rows.push([
      "undated",
      "",
      "",
      "",
      "",
      "",
      data.undated,
      ...buckets.map(() => ""),
      ...price(null, "unpriced", data.undated),
    ]);
  for (const item of data.projects)
    rows.push([
      "workspace",
      "all",
      "",
      "",
      item.model,
      item.name,
      item.tokens,
      ...buckets.map((key) => item[key]),
      ...price(null, "not_applicable", ""),
    ]);
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
