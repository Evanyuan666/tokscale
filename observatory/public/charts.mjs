import { series, shift, sum } from "./stats.mjs";

export const exact = (n) => n.toLocaleString("en-US");
export const compact = (n) =>
  Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
const colors = [
  "#252535",
  "#392e5b",
  "#563d8a",
  "#784ecd",
  "#a277fc",
  "#d4baff",
];
const line = (x, y, x2, y2, color, extra = "") =>
  `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${color}" ${extra}/>`;
const label = (x, y, text, anchor = "middle") =>
  `<text x="${x}" y="${y}" fill="#a19eb6" font-size="11" text-anchor="${anchor}">${text}</text>`;
const gradient = (id) =>
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a67aff" stop-opacity=".43"/><stop offset="1" stop-color="#935eff" stop-opacity=".015"/></linearGradient></defs>`;

export function spark(data, key) {
  const lengths = { day: 7, week: 28, month: 90, all: 180 };
  const from = shift(data.today, 1 - lengths[key]);
  const rows = series(
    data.days,
    from,
    data.today,
    key === "day" ? "day" : key === "all" ? "week" : "day",
  );
  const max = Math.max(1, ...rows.map((d) => d.tokens));
  const path = rows
    .map(
      (r, i) =>
        (i ? "L" : "M") +
        (i * 96) / (rows.length - 1) +
        "," +
        (29 - (r.tokens / max) * 25),
    )
    .join(" ");
  return `<svg viewBox="0 0 96 32" preserveAspectRatio="none"><title>近 ${lengths[key]} 天 · 按${key === "all" ? "周" : "日"}汇总</title>${gradient(key)}<path fill="url(#${key})" d="${path}V32H0Z"/><path d="${path}" fill="none" stroke="#ac89ff" stroke-linejoin="round" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

export function plot(el, rows) {
  const w = el.clientWidth,
    h = el.clientHeight;
  const left = 47,
    right = w - 14,
    bottom = h - 28,
    top = 12;
  const step = (right - left) / Math.max(1, rows.length - 1);
  const x = (i) => (rows.length === 1 ? (left + right) / 2 : left + step * i);
  const peak = Math.max(1, ...rows.map((row) => row.tokens));
  const scale = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = Math.ceil(peak / 4 / scale) * scale;
  const y = (v) => bottom - (v / (4 * tick)) * (bottom - top);
  const tip = document.querySelector("#tip");
  let svg = gradient("area");
  for (let i = 0; i <= 4; i++) {
    const pos = y(tick * i);
    svg +=
      line(left, pos, right, pos, "#343243", 'stroke-dasharray="3 5"') +
      label(left - 9, pos + 4, compact(tick * i), "end");
  }
  const ticks = Math.min(
    rows.length,
    Math.max(2, Math.floor((right - left) / 76)),
  );
  for (let i = 0; i < ticks; i++) {
    const index = Math.round((i * (rows.length - 1)) / Math.max(1, ticks - 1));
    const r = rows[index];
    const axisDate =
      rows[0].from.slice(0, 4) === rows.at(-1).to.slice(0, 4)
        ? r.from.slice(5)
        : r.from.slice(2);
    svg += label(
      x(index),
      h - 4,
      axisDate.replaceAll("-", "/"),
      i === ticks - 1 && ticks > 1 ? "end" : "middle",
    );
  }
  const path = rows
    .map((r, i) => (i ? "L" : "M") + x(i) + "," + y(r.tokens))
    .join(" ");
  svg += `<path d="${path}V${bottom}H${left}Z" fill="url(#area)"/><path d="${path}" fill="none" stroke="#af88ff" stroke-linejoin="round" stroke-width="2.5"/>`;
  rows.forEach((r, i) => {
    if (rows.length < 45 || i === rows.length - 1)
      svg += `<circle cx="${x(i)}" cy="${y(r.tokens)}" r="3.2" fill="#ceb5ff" stroke="#543599" stroke-width="1.4"/>`;
  });
  el.innerHTML = `<svg width="100%" height="100%">${svg}<g id="marker"></g></svg>`;
  let index = rows.length - 1;
  function show(i) {
    index = Math.max(0, Math.min(rows.length - 1, i));
    const row = rows[index],
      px = x(index),
      py = y(row.tokens);
    el.querySelector("#marker").innerHTML =
      line(px, top, px, bottom, "#cbaaff", 'stroke-dasharray="4 4"') +
      `<circle cx="${px}" cy="${py}" r="5" fill="#fff" stroke="#9c6bff" stroke-width="3"/>`;
    const rect = el.getBoundingClientRect();
    tip.textContent =
      row.from +
      (row.from === row.to ? "" : " – " + row.to) +
      " · " +
      exact(row.tokens) +
      " Tokens";
    tip.hidden = false;
    tip.style.left =
      Math.max(
        5,
        Math.min(
          innerWidth - tip.offsetWidth - 6,
          rect.left + px - tip.offsetWidth / 2,
        ),
      ) + "px";
    tip.style.top = Math.max(4, rect.top + py - 55) + "px";
  }
  el.onpointermove = el.onpointerdown = (e) =>
    show(
      Math.round((e.clientX - el.getBoundingClientRect().left - left) / step),
    );
  el.onpointerleave = el.onblur = () => {
    tip.hidden = true;
    el.querySelector("#marker").replaceChildren();
  };
  el.onkeydown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      show(index + (e.key === "ArrowRight" ? 1 : -1));
    }
    if (e.key === "Escape") el.onblur();
  };
}

export function gauge(el, value, target) {
  const ratio = value / target;
  const arc = Math.min(1, ratio) * 100;
  const percent =
    ratio < 1 ? Math.floor(ratio * 1000) / 10 : Math.round(ratio * 1000) / 10;
  const ticks = Array.from({ length: 100 }, (_, i) =>
    line(
      150,
      9,
      150,
      i % 5 ? 13 : 16,
      i < arc ? "#b28dff" : "#49415d",
      `transform="rotate(${i * 3.6} 150 110)" stroke-width="1.5"`,
    ),
  ).join("");
  el.innerHTML = `<svg viewBox="0 0 300 220" aria-hidden="true">
    <defs><linearGradient id="arc" x2="1" y2="1"><stop stop-color="#8051fa"/><stop offset=".62" stop-color="#ba90ff"/><stop offset="1" stop-color="#ecddff"/></linearGradient></defs>
    ${ticks}
    <circle cx="150" cy="110" r="85" stroke="#332b49" stroke-width="10" fill="none"/>
    <circle cx="150" cy="110" r="85" stroke="url(#arc)" stroke-width="10" fill="none" transform="rotate(-90 150 110)" pathLength="100" stroke-dasharray="${arc} 100" stroke-linecap="${arc ? "round" : "butt"}" style="filter:drop-shadow(0 0 6px #8b51f377)"/>
    <circle cx="150" cy="110" r="72" stroke="#514465" stroke-dasharray="2 5" fill="none"/>
    ${arc ? `<circle cx="150" cy="25" r="4" fill="#fff" transform="rotate(${3.6 * arc} 150 110)"/>` : ""}</svg>
    <div><strong>${percent > 999 ? compact(percent) : percent}%</strong><small>${ratio >= 1 ? "挑战达成" : "目标完成度"}</small></div>`;
}

export function heatmap(el, data, year, depth) {
  const jan = year + "-01-01";
  const until = year === data.today.slice(0, 4) ? data.today : year + "-12-31";
  const rows = series(data.days, jan, until, "day");
  const active = rows.filter((r) => r.tokens);
  const max = active.reduce((peak, r) => Math.max(peak, r.tokens), 1);
  const offset = (new Date(jan).getUTCDay() + 6) % 7;
  const pitch = 21,
    columns = Math.ceil((offset + rows.length) / 7);
  const width = pitch * Math.max(columns, 53) + 48 + (depth ? 105 : 0);
  const height = depth ? 295 : 176;
  const info = document.querySelector("#inspect");
  const legend = document.querySelector("#legend");
  legend.innerHTML =
    "低" + colors.map((c) => `<i style="background:${c}"></i>`).join("") + "高";
  let svg = "";
  let previousMonth = -1;
  for (let day = 0; day < 7; day += 2) {
    svg += depth
      ? label(25 + day * 13, 113 + day * 12, ["一", "三", "五", "日"][day / 2])
      : label(16, 40 + day * pitch, ["一", "三", "五", "日"][day / 2]);
  }
  const cells = [];
  rows.forEach(({ from, tokens }, i) => {
    const col = Math.floor((i + offset) / 7),
      day = (i + offset) % 7;
    const x = 36 + col * pitch + (depth ? day * 13 : 0);
    const y = depth ? 108 + day * 12 + col * 1.6 : 27 + day * pitch;
    const month = Number(from.slice(5, 7));
    if (month !== previousMonth) {
      previousMonth = month;
      svg += label(
        36 + col * pitch,
        depth ? 18 + col * 1.6 : 13,
        month + "月",
        "start",
      );
    }
    const strength = Math.sqrt(tokens / max);
    const color = colors[Math.ceil(strength * 5)];
    const z = 3 + strength * 71;
    let cell = `<g data-day="${i}" fill="${color}">`;
    if (depth) {
      cell += `<path d="M${x} ${y - z}l11 10h18l-11 -10Z"/>
        <path d="M${x + 11} ${y - z + 10}h18v${z}h-18Z" style="filter:brightness(.74)"/>
        <path d="M${x} ${y - z}l11 10v${z}l-11 -10Z" style="filter:brightness(.53)"/>`;
    } else cell += `<rect x="${x}" y="${y}" width="17" height="17" rx="3"/>`;
    cells.push({ y, cell: cell + "</g>" });
  });
  // Draw the front rows last so a back row never paints over a nearer tower.
  if (depth) cells.sort((a, b) => a.y - b.y);
  svg += cells.map((item) => item.cell).join("");
  el.innerHTML = `<svg viewBox="0 0 ${width} ${height}">${svg}</svg>`;
  const summary = () => {
    info.textContent =
      "活跃 " + active.length + " 天 · " + exact(sum(rows)) + " Tokens";
  };
  let index = rows.length - 1;
  function select(i, scroll = false) {
    index = Math.min(rows.length - 1, Math.max(0, i));
    el.querySelector(".active")?.classList.remove("active");
    const node = el.querySelector('[data-day="' + index + '"]');
    node.classList.add("active");
    if (scroll) node.scrollIntoView({ block: "nearest", inline: "nearest" });
    info.textContent =
      rows[index].from + " · " + exact(rows[index].tokens) + " Tokens";
  }
  el.onpointerover = el.onclick = (e) => {
    const cell = e.target.closest("[data-day]");
    if (cell) select(Number(cell.dataset.day));
  };
  el.onpointerleave = el.onblur = () => {
    el.querySelector(".active")?.classList.remove("active");
    summary();
  };
  el.onkeydown = (e) => {
    const delta = {
      ArrowLeft: -7,
      ArrowRight: 7,
      ArrowDown: 1,
      ArrowUp: -1,
      Home: -400,
      End: 400,
    }[e.key];
    if (delta) {
      e.preventDefault();
      select(index + delta, true);
    }
  };
  summary();
  el.parentElement.scrollLeft = Math.max(
    0,
    (el.clientWidth * columns) / 53 - el.parentElement.clientWidth,
  );
}
