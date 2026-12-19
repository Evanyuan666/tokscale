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
    ]);
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
