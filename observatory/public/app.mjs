import {
  periods,
  totals,
  shift,
  start,
  series,
  ranked,
  sum,
  validGoal,
  csv,
} from "./stats.mjs";
import { exact, compact, spark, gauge, heatmap, plot } from "./charts.mjs";

const $ = (id) => document.getElementById(id);
const icons = {
  refresh:
    "M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6M4 13a8 8 0 0 0 14 5l3-3m0 6v-6h-6",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  day: "M5 5h14v15H5zM8 3v4m8-4v4M5 10h14m-9 5h4",
  week: "M4 5h16v15H4zM8 3v4m8-4v4M4 10h16M8 14v2m4-2v2m4-2v2",
  month: "M4 5h16v15H4zM8 3v4m8-4v4M4 10h16M8 13h1m3 0h1m3 0h.5M8 17h1m3 0h1",
  all: "M12 12c-3-5-4-5-6-5a5 5 0 0 0 0 10c2 0 3-1 6-5s4-5 6-5a5 5 0 0 1 0 10c-2 0-3 0-6-5Z",
  target: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 8-8m-3 0v3h3",
  settings:
    "M4 6h5m4 0h7M4 18h9m4 0h3M4 12h2m4 0h10M9 4h4v4H9zM6 10h4v4H6zM13 16h4v4h-4z",
  trend: "M2 17l7-7 4 4 8-9m-6 0h6v6",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  layers: "M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",
  box: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10",
  folder: "M3 5h7l2 3h9v12H3z",
};
const icon = (name) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
document.querySelectorAll("[data-icon]").forEach((el) => {
  el.innerHTML = icon(el.dataset.icon);
});
let data,
  unit = "day",
  view = "2d";
let goal = { period: "month", target: 100000000 };
const storageKey = "paradox-haze:goal:v1";
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (validGoal(saved)) goal = saved;
} catch {
  /* Browser storage can be disabled. */
}

function trend() {
  if (!data) return;
  const range = $("range").value;
  const since =
    range === "all"
      ? data.days[0]?.date || data.today
      : shift(data.today, 1 - Number(range));
  const until =
    range === "all" && data.days.at(-1)?.date > data.today
      ? data.days.at(-1).date
      : data.today;
  const rows = series(data.days, since, until, unit);
  $("trendSum").textContent = exact(sum(rows));
  const shortDate = (d) =>
    d
      .slice(since.slice(0, 4) === until.slice(0, 4) ? 5 : 2)
      .replaceAll("-", ".");
  $("trendDates").textContent = shortDate(since) + " – " + shortDate(until);
  $("trendDates").title = since + " – " + until;
  plot($("plot"), rows);
}
function heat() {
  if (data) heatmap($("heat"), data, $("year").value, view === "3d");
}
function toggle(id, initial, change) {
  const buttons = $(id).querySelectorAll("button");
  const update = (key) => {
    buttons.forEach((btn) =>
      btn.setAttribute("aria-pressed", btn.dataset.key === key),
    );
    change(key);
  };
  buttons.forEach((btn) => (btn.onclick = () => update(btn.dataset.key)));
  update(initial);
}
toggle("unit", unit, (key) => {
  unit = key;
  trend();
});
toggle("view", view, (key) => {
  view = key;
  heat();
});
$("range").onchange = trend;
$("year").onchange = heat;
new ResizeObserver(trend).observe($("plot"));
let heatWidth = 0;
new ResizeObserver(([entry]) => {
  if (heatWidth !== entry.contentRect.width) {
    heatWidth = entry.contentRect.width;
    heat();
  }
}).observe($("heat").parentElement);
window.addEventListener(
  "scroll",
  () => {
    $("tip").hidden = true;
  },
  { passive: true },
);

function challenge() {
  const value = totals(data)[goal.period];
  gauge($("meter"), value, goal.target);
  $("progress").value = Math.min(1, value / goal.target);
  $("goalPeriod").textContent = periods[goal.period] + "目标";
  $("goalNumbers").textContent =
    compact(value) + " / " + compact(goal.target) + " Tokens";
  $("goalNumbers").title = exact(value) + " / " + exact(goal.target);
}
$("configure").onclick = () => {
  $("period").value = goal.period;
  $("target").value = goal.target;
  $("settings").showModal();
};
$("form").onsubmit = (e) => {
  e.preventDefault();
  const input = {
    period: $("period").value,
    target: $("target").valueAsNumber,
  };
  if (!validGoal(input)) return;
  goal = input;
  try {
    localStorage.setItem(storageKey, JSON.stringify(goal));
  } catch {
    alert("浏览器未允许存储，本次目标只在当前页面生效。");
  }
  $("settings").close();
  challenge();
};
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
$("export").onclick = () => $("download").showModal();
for (const b of document.querySelectorAll("[data-file]"))
  b.onclick = () => {
    const format = b.dataset.file;
    const json = format === "json";
    const blob = new Blob(
      [
        json
          ? JSON.stringify({ ...data, totals: totals(data) }, null, 2)
          : csv(data),
      ],
      { type: json ? "application/json" : "text/csv;charset=utf-8" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "paradox-haze-" + data.today + "." + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    $("download").close();
  };

function list(id, rows) {
  const el = $(id);
  el.replaceChildren();
  const total = sum(rows);
  if (!total) {
    el.textContent = "所选范围没有用量记录";
    return;
  }
  for (const row of rows) {
    if (!row.tokens) continue;
    const block = document.createElement("div");
    const percent = (100 * row.tokens) / total;
    block.className = "rank";
    block.innerHTML = `<div class="row"><span></span><span>${compact(row.tokens)}</span><small>${percent < 0.1 ? "<0.1" : percent.toFixed(1)}%</small></div><div class="track"><div style="width:${percent}%"></div></div>`;
    block.querySelector("span").textContent = row.name;
    block.title = row.name + " · " + exact(row.tokens) + " Tokens";
    el.append(block);
  }
}
function compare() {
  const scope = $("scope").value;
  const from = start(data.today, scope);
  const items = data.days
    .filter((d) => scope === "all" || (d.date >= from && d.date <= data.today))
    .flatMap((d) => d.clients);
  list("clients", ranked(items, "client"));
  list("models", ranked(items, "model"));
}
$("scope").onchange = compare;
function render() {
  $("content").hidden = false;
  $("date").textContent = data.today + " · " + data.timeZone;
  $("version").textContent = data.version;
  $("cards").innerHTML = Object.entries(totals(data))
    .map(([key, value]) => {
      const subtitle = {
        day: "当天",
        week: "周一至今",
        month: "月初至今",
        all: "全部记录",
      }[key];
      return `<article class="panel metric"><div class="label"><i>${icon(key)}</i>${periods[key]} Tokens</div><strong title="${exact(value)}">${value >= 1e10 ? compact(value) : exact(value)}</strong><small>${subtitle}</small>${spark(data, key)}</article>`;
    })
    .join("");
  const year = $("year"),
    prev = year.value;
  const years = [
    ...new Set(
      [data.today, ...data.days.map((d) => d.date)].map((s) => s.slice(0, 4)),
    ),
  ]
    .sort()
    .reverse();
  year.replaceChildren(...years.map((y) => new Option(y + " 年", y)));
  year.value = years.includes(prev) ? prev : data.today.slice(0, 4);
  trend();
  challenge();
  heat();
  compare();
  list("projects", ranked(data.projects, "name"));
  const notes = [
    "平台按 Tokscale 客户端统计。时间筛选适用于平台和模型，工作目录始终显示累计用量。",
  ];
  if (data.undated)
    notes.push(
      "含 " + exact(data.undated) + " 个无日期 Token，仅计入累计和工作目录。",
    );
  if (data.warning)
    notes.push(
      "Tokscale 报告采集或定价提示，详见本地终端。仅计入可读取的用量。",
    );
  if (data.mismatch)
    notes.push(
      "两次 CLI 扫描的总数不同，工作目录单独汇总。请在会话暂停后刷新核对。",
    );
  $("notes").replaceChildren(
    ...notes.map((n) => {
      const p = document.createElement("div");
      p.textContent = n;
      return p;
    }),
  );
}
async function refresh() {
  if ($("refresh").disabled) return;
  $("refresh").disabled = true;
  $("status").textContent = "扫描中";
  $("status").className = "";
  try {
    const response = await fetch("/api/usage", {
      headers: { "X-Observatory": "local" },
    });
    if (!response.ok) throw Error("Report unavailable");
    data = await response.json();
    render();
    $("message").hidden = Boolean(sum(data.days) + data.undated);
    $("message").textContent =
      "暂无 Token 记录。请确认 Tokscale 能读取本机的会话文件，然后重新扫描。";
    $("status").textContent =
      "本地 · " +
      new Date(data.scannedAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
    $("status").className = "ready";
    $("export").disabled = false;
  } catch (err) {
    console.error(err);
    $("status").textContent = "读取失败";
    $("message").hidden = false;
    $("message").textContent =
      "扫描失败。请检查终端、CLI 版本与安装状态后重试。" +
      (data ? "下方保留上一次扫描结果。" : "");
  } finally {
    $("refresh").disabled = false;
  }
}
$("refresh").onclick = refresh;
refresh();
// Avoid unnecessary CLI work while minimized, and catch up after sleep.
function refreshVisible() {
  if (document.hidden || document.querySelector("dialog[open]")) return;
  if (!data || Date.now() - Date.parse(data.scannedAt) >= 55000) refresh();
}
setInterval(refreshVisible, 60000);
document.addEventListener("visibilitychange", refreshVisible);
function nav() {
  const bottom =
    scrollY + innerHeight >= document.documentElement.scrollHeight - 3;
  const id =
    bottom && scrollY > 0
      ? "compare"
      : $("activity").getBoundingClientRect().top <= 110 && data
        ? "activity"
        : "overview";
  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("selected", a.hash === "#" + id));
}
window.addEventListener("scroll", nav, { passive: true });
nav();
