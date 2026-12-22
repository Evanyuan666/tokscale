import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import {
  canonicalModelId,
  detectVendor,
  parseOpenRouterModels,
  parseLiteLLMModels,
  diffCatalog,
  checkNewModels,
  formatReport,
} from "../model-watch.mjs";
import { dashboard } from "../server.mjs";

test("detectVendor and canonicalModelId normalize major providers", () => {
  assert.equal(canonicalModelId("openai/gpt-6.2-sol:free"), "gpt-6.2-sol");
  assert.equal(detectVendor("anthropic/claude-opus-5-5"), "anthropic");
  assert.equal(detectVendor("google/gemini-4-neon"), "google");
  assert.equal(detectVendor("deepseek/deepseek-v4-pro"), "deepseek");
  assert.equal(detectVendor("z-ai/glm-5.2"), "zhipu");
  assert.equal(detectVendor("moonshotai/kimi-k3"), "moonshot");
  assert.equal(detectVendor("x-ai/grok-4"), "xai");
  assert.equal(detectVendor("qwen/qwen3-coder"), "qwen");
  assert.equal(detectVendor("custom/unknown-model"), "other");
});

test("parseOpenRouterModels and parseLiteLLMModels convert prices and filter noise", () => {
  const nowIso = "2026-12-22T14:00:00.000Z";
  const orModels = parseOpenRouterModels(
    {
      data: [
        {
          id: "openai/gpt-6.3-astra",
          name: "OpenAI: GPT-6.3 Astra",
          created: 1797600000,
          context_length: 262144,
          pricing: {
            prompt: "0.000008",
            completion: "0.00004",
            input_cache_read: "0.0000004",
          },
        },
      ],
    },
    nowIso,
  );
  assert.equal(orModels.length, 1);
  assert.equal(orModels[0].vendor, "openai");
  assert.equal(orModels[0].pricingUsdPer1M.input, 8);
  assert.equal(orModels[0].pricingUsdPer1M.output, 40);
  assert.equal(orModels[0].pricingUsdPer1M.cacheRead, 0.4);
  assert.ok(orModels[0].createdAt.startsWith("2026-"));

  const llModels = parseLiteLLMModels(
    {
      sample_spec: { mode: "chat" },
      "bedrock/anthropic.claude-3": { mode: "chat" },
      "text-embedding-3-large": { mode: "embedding" },
      "claude-sonnet-5": {
        mode: "chat",
        litellm_provider: "anthropic",
        max_input_tokens: 200000,
        input_cost_per_token: 0.000003,
        output_cost_per_token: 0.000015,
      },
    },
    nowIso,
  );
  assert.equal(llModels.length, 1);
  assert.equal(llModels[0].canonicalId, "claude-sonnet-5");
  assert.equal(llModels[0].pricingUsdPer1M.input, 3);
  assert.equal(llModels[0].pricingUsdPer1M.output, 15);
});

test("diffCatalog sets baseline first, then reports new models and price changes", () => {
  const firstModels = [
    {
      id: "openai/gpt-6.2-sol",
      canonicalId: "gpt-6.2-sol",
      name: "GPT-6.2 Sol",
      vendor: "openai",
      vendorLabel: "OpenAI",
      source: "openrouter",
      createdAt: "2026-12-10T00:00:00.000Z",
      contextLength: 200000,
      pricingUsdPer1M: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    },
  ];
  const initial = diffCatalog(null, firstModels, {
    nowIso: "2026-12-20T00:00:00.000Z",
  });
  assert.equal(initial.isInitial, true);
  assert.equal(initial.newlyDiscovered.length, 0);

  const secondModels = [
    {
      ...firstModels[0],
      pricingUsdPer1M: { input: 1.5, output: 8, cacheRead: 0.1, cacheWrite: 2 },
    },
    {
      id: "deepseek/deepseek-v4.2-flash",
      canonicalId: "deepseek-v4.2-flash",
      name: "DeepSeek V4.2 Flash",
      vendor: "deepseek",
      vendorLabel: "DeepSeek",
      source: "openrouter",
      createdAt: "2026-12-22T00:00:00.000Z",
      contextLength: 131072,
      pricingUsdPer1M: { input: 0.08, output: 0.32, cacheRead: 0.01, cacheWrite: 0 },
    },
  ];
  const next = diffCatalog(initial.state, secondModels, {
    nowIso: "2026-12-22T12:00:00.000Z",
  });
  assert.equal(next.isInitial, false);
  assert.equal(next.newlyDiscovered.length, 1);
  assert.equal(next.newlyDiscovered[0].canonicalId, "deepseek-v4.2-flash");
  assert.equal(next.priceChanges.length, 1);
  assert.equal(next.priceChanges[0].canonicalId, "gpt-6.2-sol");
});

test("checkNewModels persists state and degrades gracefully offline or on error", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ph-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const statePath = join(dir, "models-catalog.json");

  const fakeFetch = async (url) => {
    if (url.includes("openrouter")) {
      return {
        ok: true,
        async json() {
          return {
            data: [
              {
                id: "google/gemini-4-hydrogen",
                name: "Gemini 4 Hydrogen",
                created: Math.floor(Date.parse("2026-12-20T00:00:00Z") / 1000),
                context_length: 1000000,
                pricing: { prompt: "0.0000015", completion: "0.0000075" },
              },
            ],
          };
        },
      };
    }
    throw new Error("network down");
  };

  const summary = await checkNewModels({
    statePath,
    fetchImpl: fakeFetch,
    now: new Date("2026-12-22T12:00:00Z"),
    offline: false,
  });
  assert.equal(summary.totalTracked, 1);
  assert.equal(summary.recentReleases.length, 1);
  assert.equal(summary.sources[0].ok, true);
  assert.equal(summary.sources[1].ok, false);
  assert.ok(formatReport(summary).includes("Gemini 4 Hydrogen"));

  const cached = await checkNewModels({
    statePath,
    offline: true,
    now: new Date("2026-12-22T13:00:00Z"),
  });
  assert.equal(cached.offline, true);
  assert.equal(cached.totalTracked, 1);
  assert.equal(cached.catalogPricing["gemini-4-hydrogen"].input, 1.5);
});

test("/api/models enforces local header, host and method checks", async (t) => {
  const server = dashboard(
    async () => ({ days: [], undated: 0, projects: [], today: "2026-12-22" }),
    async () => ({
      version: 1,
      totalTracked: 1,
      newlyDiscovered: [],
      recentReleases: [],
      priceChanges: [],
      sources: [],
    }),
  );
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());

  const query = (path, headers = {}, method = "GET") =>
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
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => ok({ status: res.statusCode, body }));
        },
      );
      req.on("error", fail);
      req.end();
    });

  assert.equal((await query("/api/models")).status, 403);
  assert.equal((await query("/api/models", { "x-observatory": "local" }, "POST")).status, 405);
  const ok = await query("/api/models?refresh=1&days=14", { "x-observatory": "local" });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).totalTracked, 1);
  assert.equal((await query("/model-watch.mjs")).status, 404);
});
