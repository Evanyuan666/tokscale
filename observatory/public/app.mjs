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
  attachCosts,
  costSummary,
} from "./stats.mjs";
import { exact, compact, spark, gauge, heatmap, plot } from "./charts.mjs";

const $ = (id) => document.getElementById(id);
const currency = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export function money(value) {
  if (value == null) return "未计价";
  return value > 0 && value < 0.01 ? "<¥0.01" : "¥" + currency.format(value);
}
const sourceNames = {
  reported: "平台回报",
  estimated: "目录估算",
  custom: "自定义估算",
  mixed: "混合来源",
  snapshot: "内置估算",
  unpriced: "缺价",
};
const palette = [
  "#b698ff",
  "#8076ed",
  "#61baea",
  "#6ad1bd",
  "#e6b36d",
  "#585470",
];
function billLabel(bill) {
  if (bill.costCny == null) return "未计价";
  const label = bill.incomplete
    ? "部分费用"
    : bill.sources.length === 1 && bill.sources[0] === "reported"
      ? "平台回报"
      : "费用估算";
  return label + " " + money(bill.costCny);
}
function billing() {
  const key = $("costPeriod").value;
  const bill = data.costs[key];
  const groups = new Map();
  for (const day of data.days) {
    if (
      key !== "all" &&
      (day.date < start(data.today, key) || day.date > data.today)
    )
      continue;
    for (const row of day.clients) {
      if (!row.tokens && !row.costCny) continue;
      if (!groups.has(row.model)) groups.set(row.model, []);
      groups.get(row.model).push(row);
    }
  }
  const models = Array.from(groups, ([name, items]) => ({
    name,
    tokens: sum(items),
    ...costSummary(items),
  })).sort((a, b) => (b.costCny ?? -1) - (a.costCny ?? -1));
  const fx = data.fx;
  $("fx").textContent =
    "1 美元 ≈ ¥" +
    fx.rate.toFixed(4) +
    " · " +
    fx.date +
    " ECB" +
    (fx.fallback ? "（内置）" : "");
  const summary = $("billTotal");
  summary.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = periods[key] + billLabel(bill);
  summary.append(heading);
  for (const [label, field, source] of [
    ["平台回报", "reportedCny", ["reported"]],
    ["估算", "estimatedCny", ["estimated", "custom", "snapshot"]],
    ["混合来源", "mixedCny", ["mixed"]],
  ]) {
    if (
      bill.sources.some((s) => source.includes(s)) &&
      (bill.sources.includes("reported") || bill.sources.includes("mixed")) &&
      bill.sources.length > 1
    ) {
      const part = document.createElement("span");
      part.textContent = label + " " + money(bill[field]);
      summary.append(part);
    }
  }
  const note = document.createElement("span");
  note.textContent =
    models.length + " 个模型 · 按 API 用量折算，实付以账单为准";
  summary.append(note);
  const bar = $("costBar"),
    legend = $("leaders"),
    body = $("costRows");
  bar.replaceChildren();
  legend.replaceChildren();
  body.replaceChildren();
  for (const model of models) {
    const amount = model.costCny,
      priced = model.tokens - model.unpricedTokens;
    const ratio = bill.costCny && amount != null ? amount / bill.costCny : null;
    const tr = document.createElement("tr");
    for (const text of [
      model.name,
      money(amount),
      ratio == null
        ? "—"
        : ratio > 0 && ratio < 0.001
          ? "<0.1%"
          : (ratio * 100).toFixed(1) + "%",
      exact(model.tokens),
      priced ? money((amount * 1e6) / priced) : "—",
      model.sources.map((s) => sourceNames[s]).join(" / "),
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    body.append(tr);
  }
  const paid = models.filter((m) => m.costCny > 0);
  const visible = paid.slice(0, 5);
  if (paid.length > 5)
    visible.push({
      name: "其他",
      costCny: paid.slice(5).reduce((n, m) => n + m.costCny, 0),
    });
  visible.forEach((m, i) => {
    const stripe = document.createElement("span");
    stripe.style.width = (m.costCny / bill.costCny) * 100 + "%";
    stripe.style.background = palette[i];
    stripe.title = m.name + " · " + money(m.costCny);
    bar.append(stripe);
    const item = document.createElement("span");
    item.style.setProperty("--dot", palette[i]);
    item.textContent = m.name + "  " + money(m.costCny);
    legend.append(item);
  });
  $("incomplete").textContent = [
    bill.unpricedTokens
      ? exact(bill.unpricedTokens) + " 个 Token 缺价或无日期，未计入费用。"
      : "",
    bill.incomplete && !bill.unpricedTokens
      ? "Tokscale 标记部分日期的价格不完整，费用仅供参考。"
      : "",
    !models.length ? "所选周期暂无带日期的用量。" : "",
    data.legacyPricing
      ? "当前服务使用内置参考价，下一次服务启动后自动使用 Tokscale 报价。"
      : "",
    data.pricingWarning
      ? "Tokscale 提示部分定价可能缺失或过期，合计可能偏低。"
      : "",
  ].join(" ");
}
$("costPeriod").onchange = billing;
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
  radar: "M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M12 12l6.3 -6.3",
};
const icon = (name) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
document.querySelectorAll("[data-icon]").forEach((el) => {
  el.innerHTML = icon(el.dataset.icon);
});
let data,
  modelsData,
  radarMode = "recent",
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
  const days = data.days.filter((d) => d.date >= since && d.date <= until);
  const bill = costSummary(days.flatMap((d) => d.clients));
  $("trendCost").textContent =
    money(bill.costCny) +
    (bill.unpricedTokens || days.some((d) => d.costIncomplete)
      ? "（部分）"
      : "");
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
      const subtitle = billLabel(data.costs[key]);
      return `<article class="panel metric"><div class="label"><i>${icon(key)}</i>${periods[key]} Tokens</div><strong title="${exact(value)}">${value >= 1e10 ? compact(value) : exact(value)}</strong><small>${subtitle}</small>${spark(data, key)}</article>`;
    })
    .join("");
  billing();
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
  renderRadar();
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
    if (!data.costs) {
      data.legacyPricing = true;
      attachCosts(data);
    }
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
      ? "radar"
      : $("radar").getBoundingClientRect().top <= 140 && data
        ? "radar"
        : $("compare").getBoundingClientRect().top <= 140 && data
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

function formatModelPrice(pricing) {
  if (!pricing || (pricing.input == null && pricing.output == null))
    return "暂无公开报价";
  const rate = data?.fx?.rate || 6.7038;
  const fmt = (usd) =>
    usd == null ? "—" : "¥" + (usd * rate < 0.01 && usd > 0 ? "<0.01" : (usd * rate).toFixed(2));
  const usdFmt = (usd) =>
    usd == null ? "—" : "$" + (usd < 0.01 && usd > 0 ? usd.toFixed(4) : usd.toFixed(2));
  return `入 ${fmt(pricing.input)} (${usdFmt(pricing.input)}) · 出 ${fmt(pricing.output)} (${usdFmt(pricing.output)})`;
}

function renderRadar() {
  const summaryEl = $("radarSummary");
  const listEl = $("radarList");
  const metaEl = $("radarMeta");
  if (!summaryEl || !listEl || !metaEl) return;
  summaryEl.replaceChildren();
  listEl.replaceChildren();
  if (!modelsData) {
    metaEl.textContent = "等待检测公开模型目录…";
    return;
  }
  const sourceText = (modelsData.sources || [])
    .map((s) => `${s.name} ${s.ok ? s.count : "离线"}`)
    .join(" · ");
  const checked = modelsData.lastCheckedAt
    ? new Date(modelsData.lastCheckedAt).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "未更新";
  metaEl.textContent =
    (modelsData.offline
      ? "离线模式 · "
      : modelsData.stale
        ? "缓存结果 · "
        : "已同步 · ") +
    checked +
    (sourceText ? " · " + sourceText : "");

  const chips = [
    ["追踪总数", modelsData.totalTracked ?? 0],
    ["本次新增", modelsData.newlyDiscovered?.length ?? 0],
    [`近 ${modelsData.days || 30} 天上新`, modelsData.recentReleases?.length ?? 0],
    ["价格变动", modelsData.priceChanges?.length ?? 0],
  ];
  for (const [label, val] of chips) {
    const chip = document.createElement("span");
    chip.className = "radarChip";
    chip.innerHTML = `${label} <strong>${val}</strong>`;
    summaryEl.append(chip);
  }

  const vendor = $("radarVendor").value;
  const pick = (items) =>
    (items || []).filter((m) => vendor === "all" || m.vendor === vendor);

  if (radarMode === "price") {
    const changes = pick(modelsData.priceChanges);
    if (!changes.length) {
      const empty = document.createElement("div");
      empty.className = "radarEmpty";
      empty.textContent = "暂未检测到价格变动记录。";
      listEl.append(empty);
      return;
    }
    for (const c of changes) {
      const card = document.createElement("article");
      card.className = "modelCard";
      const top = document.createElement("div");
      top.className = "modelCardTop";
      const tag = document.createElement("span");
      tag.className = "vendorTag";
      tag.textContent = c.vendorLabel || c.vendor;
      const dt = document.createElement("span");
      dt.className = "modelCardId";
      dt.textContent = (c.changedAt || "").slice(0, 10);
      top.append(tag, dt);
      const title = document.createElement("div");
      title.className = "modelCardTitle";
      title.textContent = c.name;
      const meta = document.createElement("div");
      meta.className = "modelCardMeta";
      meta.textContent = `调整前: ${formatModelPrice(c.before)} → 现价: ${formatModelPrice(c.after)}`;
      card.append(top, title, meta);
      listEl.append(card);
    }
    return;
  }

  const items =
    radarMode === "new"
      ? pick(modelsData.newlyDiscovered)
      : pick(modelsData.recentReleases);

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "radarEmpty";
    empty.textContent =
      radarMode === "new"
        ? "相比上次扫描暂无新增模型。首次运行会建立基线，后续新上线的模型会自动高亮显示。"
        : "所选筛选条件下近 30 天暂无新模型记录。";
    listEl.append(empty);
    return;
  }

  for (const m of items) {
    const card = document.createElement("article");
    card.className = "modelCard" + (m.isNew ? " isNew" : "");
    const top = document.createElement("div");
    top.className = "modelCardTop";
    const tag = document.createElement("span");
    tag.className = "vendorTag";
    tag.textContent = m.vendorLabel || m.vendor;
    top.append(tag);
    if (m.isNew) {
      const badge = document.createElement("span");
      badge.className = "newBadge";
      badge.textContent = "NEW";
      top.append(badge);
    } else if (m.createdAt || m.firstSeenAt) {
      const dt = document.createElement("span");
      dt.className = "modelCardId";
      dt.textContent = (m.createdAt || m.firstSeenAt).slice(0, 10);
      top.append(dt);
    }
    const title = document.createElement("div");
    title.className = "modelCardTitle";
    title.textContent = m.name;
    title.title = m.name;
    const idEl = document.createElement("div");
    idEl.className = "modelCardId";
    idEl.textContent = m.canonicalId;
    idEl.title = m.id;
    const meta = document.createElement("div");
    meta.className = "modelCardMeta";
    const ctxText = m.contextLength
      ? Math.round(m.contextLength / 1024) + "K 上下文"
      : "上下文未知";
    meta.textContent = `${ctxText} · ${formatModelPrice(m.pricingUsdPer1M)}`;
    card.append(top, title, idEl, meta);
    listEl.append(card);
  }
}

async function loadModels(force = false) {
  const btn = $("radarRefresh");
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  $("radarMeta").textContent = force ? "正在联网检测各厂新模型…" : "读取模型目录…";
  try {
    const res = await fetch(force ? "/api/models?refresh=1" : "/api/models", {
      headers: { "X-Observatory": "local" },
    });
    if (!res.ok) throw Error("Models unavailable");
    modelsData = await res.json();
    renderRadar();
  } catch (err) {
    console.error(err);
    $("radarMeta").textContent = "新模型检测失败，可稍后点击重试";
  } finally {
    btn.disabled = false;
  }
}

toggle("radarMode", radarMode, (key) => {
  radarMode = key;
  renderRadar();
});
$("radarVendor").onchange = renderRadar;
$("radarRefresh").onclick = () => loadModels(true);
loadModels(false);
