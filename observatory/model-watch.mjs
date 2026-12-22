import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/models";
export const LITELLM_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

export const VENDOR_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  deepseek: "DeepSeek",
  zhipu: "智谱 GLM",
  moonshot: "月之暗面 Kimi",
  xai: "xAI Grok",
  qwen: "通义 Qwen",
  meta: "Meta Llama",
  mistral: "Mistral",
  other: "其他",
};

export const MAJOR_VENDORS = new Set(
  Object.keys(VENDOR_LABELS).filter((k) => k !== "other"),
);

const NON_CHAT_MODES = new Set([
  "embedding",
  "image_generation",
  "audio_transcription",
  "audio_speech",
  "moderation",
  "rerank",
  "tts",
  "stt",
]);

const SKIP_LITELLM_PREFIXES = [
  "sample_spec",
  "bedrock/",
  "bedrock_converse/",
  "azure/",
  "azure_ai/",
  "vertex_ai/",
  "vertex_ai_beta/",
  "openrouter/",
  "together_ai/",
  "fireworks_ai/",
  "replicate/",
  "sagemaker/",
  "groq/",
  "deepinfra/",
  "perplexity/",
  "novita/",
  "siliconflow/",
  "nebius/",
  "cerebras/",
  "sambanova/",
  "huggingface/",
  "cloudflare/",
  "nvidia_nim/",
  "snowflake/",
  "databricks/",
];

const DEFAULT_REFRESH_MS = 6 * 3600 * 1000;
const ERROR_RETRY_MS = 30 * 60 * 1000;
const DEFAULT_DAYS = 30;
const MAX_STORED_RELEASES = 400;
const MAX_PRICE_CHANGES = 100;

export function defaultStatePath() {
  if (process.env.PARADOX_STATE_DIR) {
    return join(process.env.PARADOX_STATE_DIR, "models-catalog.json");
  }
  const base =
    process.platform === "win32"
      ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
      : process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(base, "ParadoxHaze", "state", "models-catalog.json");
}

export function canonicalModelId(id) {
  const raw = String(id || "").trim().toLowerCase();
  if (!raw) return "";
  const noVariant = raw.replace(/:(free|extended|thinking|beta)$/, "");
  const slash = noVariant.indexOf("/");
  return slash >= 0 ? noVariant.slice(slash + 1) : noVariant;
}

export function detectVendor(id = "", name = "", provider = "") {
  const s = `${provider} ${id} ${name}`.toLowerCase();
  if (/(^|[\s/:_-])(openai|gpt-|chatgpt-|o1|o3|o4|codex)/.test(s))
    return "openai";
  if (/(^|[\s/:_-])(anthropic|claude)/.test(s)) return "anthropic";
  if (/(^|[\s/:_-])(google|gemini|gemma|palm)/.test(s)) return "google";
  if (/(^|[\s/:_-])deepseek/.test(s)) return "deepseek";
  if (/(^|[\s/:_-])(zhipu|z-ai|zai|glm)/.test(s)) return "zhipu";
  if (/(^|[\s/:_-])(moonshot|kimi)/.test(s)) return "moonshot";
  if (/(^|[\s/:_-])(x-ai|xai|grok)/.test(s)) return "xai";
  if (/(^|[\s/:_-])(qwen|qwq|qvq|alibaba)/.test(s)) return "qwen";
  if (/(^|[\s/:_-])(meta-llama|meta\/|llama-?[2345])/.test(s)) return "meta";
  if (/(^|[\s/:_-])(mistral|mixtral|codestral|pixtral|ministral|devstral)/.test(s))
    return "mistral";
  return "other";
}

function toPerMillion(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Number((n * 1e6).toFixed(4));
}

function normalizePrice(pricing) {
  if (!pricing || typeof pricing !== "object") return null;
  const input = pricing.input ?? null;
  const output = pricing.output ?? null;
  const cacheRead = pricing.cacheRead ?? null;
  const cacheWrite = pricing.cacheWrite ?? null;
  if (input == null && output == null && cacheRead == null && cacheWrite == null)
    return null;
  return { input, output, cacheRead, cacheWrite };
}

function sameNumber(a, b) {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= 1e-6;
}

export function priceChanged(prev, next) {
  if (!prev || !next) return false;
  return (
    !sameNumber(prev.input, next.input) ||
    !sameNumber(prev.output, next.output)
  );
}

export function parseOpenRouterModels(payload, nowIso = new Date().toISOString()) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const models = [];
  for (const row of rows) {
    const id = typeof row?.id === "string" ? row.id.trim() : "";
    if (!id) continue;
    const canonicalId = canonicalModelId(id);
    if (!canonicalId) continue;
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : id;
    const vendor = detectVendor(id, name);
    const createdMs =
      typeof row.created === "number" && Number.isFinite(row.created) && row.created > 0
        ? row.created < 1e12
          ? row.created * 1000
          : row.created
        : null;
    const pricing = normalizePrice({
      input: toPerMillion(row.pricing?.prompt),
      output: toPerMillion(row.pricing?.completion),
      cacheRead: toPerMillion(row.pricing?.input_cache_read),
      cacheWrite: toPerMillion(row.pricing?.input_cache_write),
    });
    const contextLength =
      typeof row.context_length === "number" &&
      Number.isFinite(row.context_length) &&
      row.context_length > 0
        ? Math.round(row.context_length)
        : null;
    models.push({
      id,
      canonicalId,
      name,
      vendor,
      vendorLabel: VENDOR_LABELS[vendor],
      source: "openrouter",
      createdAt: createdMs ? new Date(createdMs).toISOString() : null,
      firstSeenAt: nowIso,
      contextLength,
      pricingUsdPer1M: pricing,
    });
  }
  return models;
}

export function parseLiteLLMModels(payload, nowIso = new Date().toISOString()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const models = [];
  for (const [id, info] of Object.entries(payload)) {
    if (!info || typeof info !== "object") continue;
    const lower = id.toLowerCase();
    if (SKIP_LITELLM_PREFIXES.some((p) => lower.startsWith(p))) continue;
    if (info.mode && NON_CHAT_MODES.has(String(info.mode).toLowerCase())) continue;
    if (
      /(embedding|embed-|whisper|tts|dall-e|imagen|moderation|rerank)/.test(lower)
    )
      continue;
    const vendor = detectVendor(id, "", info.litellm_provider || "");
    const canonicalId = canonicalModelId(id);
    if (!canonicalId) continue;
    const pricing = normalizePrice({
      input: toPerMillion(info.input_cost_per_token),
      output: toPerMillion(info.output_cost_per_token),
      cacheRead: toPerMillion(info.cache_read_input_token_cost),
      cacheWrite: toPerMillion(info.cache_creation_input_token_cost),
    });
    const rawCtx = info.max_input_tokens ?? info.max_tokens;
    const contextLength =
      typeof rawCtx === "number" && Number.isFinite(rawCtx) && rawCtx > 0
        ? Math.round(rawCtx)
        : null;
    models.push({
      id,
      canonicalId,
      name: id,
      vendor,
      vendorLabel: VENDOR_LABELS[vendor],
      source: "litellm",
      createdAt: null,
      firstSeenAt: nowIso,
      contextLength,
      pricingUsdPer1M: pricing,
    });
  }
  return models;
}

function mergeModelRecords(models) {
  const byKey = new Map();
  for (const m of models) {
    const key = m.canonicalId;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        ...m,
        sources: [m.source],
      });
      continue;
    }
    const sources = prev.sources.includes(m.source)
      ? prev.sources
      : [...prev.sources, m.source];
    // Prefer OpenRouter for createdAt/display name, keep non-null pricing/context.
    const preferNext = prev.source !== "openrouter" && m.source === "openrouter";
    const mergedPricing =
      (preferNext ? m.pricingUsdPer1M : prev.pricingUsdPer1M) ||
      m.pricingUsdPer1M ||
      prev.pricingUsdPer1M;
    byKey.set(key, {
      ...prev,
      ...(preferNext ? { id: m.id, name: m.name, source: m.source } : {}),
      createdAt: prev.createdAt || m.createdAt || null,
      contextLength: prev.contextLength || m.contextLength || null,
      pricingUsdPer1M: mergedPricing,
      sources,
    });
  }
  return byKey;
}

export function diffCatalog(prevState, fetchedModels, options = {}) {
  const nowIso = options.nowIso || new Date().toISOString();
  const isInitial = !prevState || !prevState.knownModels || Object.keys(prevState.knownModels).length === 0;
  const prevKnown = isInitial ? {} : prevState.knownModels;
  const merged = mergeModelRecords(fetchedModels);
  const nextKnown = { ...prevKnown };
  const newlyDiscovered = [];
  const priceChanges = [];

  for (const [key, item] of merged.entries()) {
    const old = prevKnown[key];
    if (!old) {
      const record = {
        ...item,
        firstSeenAt: nowIso,
        isNew: !isInitial,
      };
      nextKnown[key] = record;
      if (!isInitial) newlyDiscovered.push(record);
    } else {
      if (priceChanged(old.pricingUsdPer1M, item.pricingUsdPer1M)) {
        priceChanges.push({
          canonicalId: key,
          name: item.name || old.name,
          vendor: item.vendor || old.vendor,
          vendorLabel: item.vendorLabel || old.vendorLabel,
          changedAt: nowIso,
          before: old.pricingUsdPer1M,
          after: item.pricingUsdPer1M,
        });
      }
      nextKnown[key] = {
        ...old,
        ...item,
        firstSeenAt: old.firstSeenAt || nowIso,
        isNew: Boolean(old.isNew && nowIso.slice(0, 10) === (old.firstSeenAt || "").slice(0, 10)),
        sources: [...new Set([...(old.sources || [old.source]), ...(item.sources || [item.source])])],
      };
    }
  }

  const allModels = Object.values(nextKnown).sort((a, b) => {
    const ta = a.createdAt || a.firstSeenAt || "";
    const tb = b.createdAt || b.firstSeenAt || "";
    return tb.localeCompare(ta);
  });

  const mergedPriceChanges = [
    ...priceChanges,
    ...(prevState?.priceChanges || []),
  ].slice(0, MAX_PRICE_CHANGES);

  return {
    state: {
      version: 1,
      baselineAt: prevState?.baselineAt || nowIso,
      lastCheckedAt: nowIso,
      lastNewCount: newlyDiscovered.length,
      totalTracked: allModels.length,
      knownModels: nextKnown,
      newlyDiscovered: newlyDiscovered
        .sort((a, b) => (b.createdAt || b.firstSeenAt).localeCompare(a.createdAt || a.firstSeenAt))
        .slice(0, MAX_STORED_RELEASES),
      priceChanges: mergedPriceChanges,
      sources: options.sources || [],
    },
    newlyDiscovered,
    priceChanges,
    isInitial,
  };
}

export async function loadCatalogState(filePath = defaultStatePath()) {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.knownModels) return parsed;
  } catch {
    /* Missing or unreadable cache starts fresh. */
  }
  return null;
}

export async function saveCatalogState(filePath, state) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(state), "utf8");
}

function selectSummary(state, options = {}) {
  const days = Number(options.days) > 0 ? Number(options.days) : DEFAULT_DAYS;
  const nowMs = options.now ? options.now.getTime() : Date.now();
  const cutoffIso = new Date(nowMs - days * 86400000).toISOString();
  const vendorFilter = options.vendors?.length
    ? new Set(options.vendors.map((v) => v.toLowerCase()))
    : null;
  const onlyMajor = options.onlyMajor !== false;

  const all = Object.values(state?.knownModels || {});
  const matchesFilter = (m) => {
    if (vendorFilter && !vendorFilter.has(m.vendor)) return false;
    if (!vendorFilter && onlyMajor && !MAJOR_VENDORS.has(m.vendor)) return false;
    return true;
  };

  const recentReleases = all
    .filter((m) => {
      if (!matchesFilter(m)) return false;
      const stamp = m.createdAt || (m.isNew ? m.firstSeenAt : null);
      return Boolean(stamp && stamp >= cutoffIso);
    })
    .sort((a, b) => (b.createdAt || b.firstSeenAt || "").localeCompare(a.createdAt || a.firstSeenAt || ""))
    .slice(0, 120);

  const newlyDiscovered = (state?.newlyDiscovered || [])
    .filter(matchesFilter)
    .slice(0, 80);

  const vendorCounts = {};
  for (const m of recentReleases) {
    vendorCounts[m.vendor] = (vendorCounts[m.vendor] || 0) + 1;
  }

  return {
    version: 1,
    baselineAt: state?.baselineAt || null,
    lastCheckedAt: state?.lastCheckedAt || null,
    totalTracked: state?.totalTracked || all.length,
    days,
    stale: Boolean(options.stale),
    offline: Boolean(options.offline),
    sources: state?.sources || [],
    newlyDiscovered,
    recentReleases,
    priceChanges: (state?.priceChanges || []).filter(matchesFilter).slice(0, 40),
    vendorLabels: VENDOR_LABELS,
    vendorCounts,
    catalogPricing: buildPricingLookup(all),
  };
}

function buildPricingLookup(models) {
  const map = {};
  for (const m of models) {
    if (!m.pricingUsdPer1M) continue;
    if (m.pricingUsdPer1M.input == null && m.pricingUsdPer1M.output == null) continue;
    map[m.canonicalId] = {
      name: m.name,
      vendor: m.vendorLabel,
      source: m.source,
      ...m.pricingUsdPer1M,
    };
  }
  return map;
}

let memoryState = null;
let nextAutoCheck = 0;
let inflight = null;

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": "ParadoxHaze-ModelWatch/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return res.json();
}

export async function checkNewModels(options = {}) {
  const statePath = options.statePath || defaultStatePath();
  const force = Boolean(options.force);
  const offline = Boolean(options.offline ?? process.env.PARADOX_OFFLINE === "1");
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || new Date();
  const nowIso = now.toISOString();
  const useGlobalCache = !options.statePath && !options.fetchImpl && !options.now;

  if (useGlobalCache && inflight) {
    await inflight;
    return selectSummary(memoryState, options);
  }

  let prevState = useGlobalCache ? memoryState : null;
  if (!prevState) {
    prevState = await loadCatalogState(statePath);
    if (useGlobalCache) memoryState = prevState;
  }

  const cacheFresh = useGlobalCache && !force && Date.now() < nextAutoCheck && prevState;
  if (offline || cacheFresh) {
    return selectSummary(prevState, {
      ...options,
      offline,
      stale: offline && !prevState,
    });
  }

  const run = async () => {
    const [orResult, llResult] = await Promise.allSettled([
      fetchJson(OPENROUTER_URL, fetchImpl),
      fetchJson(LITELLM_URL, fetchImpl),
    ]);
    const collected = [];
    const sources = [];

    if (orResult.status === "fulfilled") {
      const parsed = parseOpenRouterModels(orResult.value, nowIso);
      collected.push(...parsed);
      sources.push({ name: "OpenRouter", ok: true, count: parsed.length });
    } else {
      sources.push({
        name: "OpenRouter",
        ok: false,
        count: 0,
        error: orResult.reason?.message || "Unavailable",
      });
    }

    if (llResult.status === "fulfilled") {
      const parsed = parseLiteLLMModels(llResult.value, nowIso);
      collected.push(...parsed);
      sources.push({ name: "LiteLLM", ok: true, count: parsed.length });
    } else {
      sources.push({
        name: "LiteLLM",
        ok: false,
        count: 0,
        error: llResult.reason?.message || "Unavailable",
      });
    }

    if (!collected.length) {
      if (useGlobalCache) nextAutoCheck = Date.now() + ERROR_RETRY_MS;
      return selectSummary(prevState || { knownModels: {}, sources }, {
        ...options,
        stale: true,
      });
    }

    const diffed = diffCatalog(prevState, collected, { nowIso, sources });
    try {
      await saveCatalogState(statePath, diffed.state);
    } catch (err) {
      console.warn("Unable to save model watch cache:", err.message);
    }
    if (useGlobalCache) {
      memoryState = diffed.state;
      nextAutoCheck = Date.now() + (sources.every((s) => s.ok) ? DEFAULT_REFRESH_MS : ERROR_RETRY_MS);
    }
    return selectSummary(diffed.state, options);
  };

  if (useGlobalCache) {
    inflight = run().finally(() => {
      inflight = undefined;
    });
    return inflight;
  }
  return run();
}

export function formatPriceUsd(pricing) {
  if (!pricing) return "未知";
  const fmt = (v) => (v == null ? "—" : `$${v < 0.01 && v > 0 ? v.toFixed(4) : v.toFixed(2)}`);
  return `入 ${fmt(pricing.input)} / 出 ${fmt(pricing.output)} (每百万)`;
}

export function formatReport(summary) {
  const lines = [
    `Paradox Haze — 新模型自动发现报告`,
    `检查时间: ${summary.lastCheckedAt || "尚未检查"}  |  已追踪模型: ${summary.totalTracked}  |  统计窗口: 近 ${summary.days} 天`,
    `数据源: ${summary.sources.map((s) => `${s.name}(${s.ok ? `✓ ${s.count}` : `✗ ${s.error}`})`).join("  ") || "无"}`,
    "",
  ];

  if (summary.newlyDiscovered.length) {
    lines.push(`【较上次扫描新增】(${summary.newlyDiscovered.length} 个)`);
    for (const m of summary.newlyDiscovered.slice(0, 20)) {
      lines.push(
        `  + [${m.vendorLabel}] ${m.name} (${m.canonicalId})  ${formatPriceUsd(m.pricingUsdPer1M)}`,
      );
    }
    lines.push("");
  }

  if (summary.recentReleases.length) {
    lines.push(`【近 ${summary.days} 天主流厂商上新】(${summary.recentReleases.length} 个)`);
    for (const m of summary.recentReleases.slice(0, 30)) {
      const date = (m.createdAt || m.firstSeenAt || "").slice(0, 10);
      const ctx = m.contextLength ? `${Math.round(m.contextLength / 1024)}K` : "—";
      lines.push(
        `  · ${date}  [${m.vendorLabel}] ${m.name}  ctx:${ctx}  ${formatPriceUsd(m.pricingUsdPer1M)}`,
      );
    }
    lines.push("");
  } else {
    lines.push(`近 ${summary.days} 天内暂无主流厂商新模型记录。`);
  }

  if (summary.priceChanges.length) {
    lines.push(`【近期价格变动】(${summary.priceChanges.length} 条)`);
    for (const c of summary.priceChanges.slice(0, 10)) {
      lines.push(
        `  Δ [${c.vendorLabel}] ${c.name}: ${formatPriceUsd(c.before)} -> ${formatPriceUsd(c.after)}`,
      );
    }
  }
  return lines.join("\n");
}

function parseCliArgs(argv) {
  const opts = { force: false, json: false, days: DEFAULT_DAYS, vendors: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check" || arg === "--refresh") opts.force = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--all") opts.onlyMajor = false;
    else if (arg === "--days" && argv[i + 1]) opts.days = Number(argv[++i]);
    else if (arg === "--vendor" && argv[i + 1])
      opts.vendors = argv[++i].split(",").map((v) => v.trim()).filter(Boolean);
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCliArgs(process.argv.slice(2));
  const summary = await checkNewModels(opts);
  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(formatReport(summary));
  }
}
