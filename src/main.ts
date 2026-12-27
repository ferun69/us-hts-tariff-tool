/**
 * US HTS Tariff & Duty Lookup - Apify Actor (Pay-Per-Event ready).
 *
 * PPE events: hts-lookup, hts-search, us-duty-estimate, trade-programs-list.
 * batch_estimate_us_duty charges us-duty-estimate once per successfully estimated line.
 */
import { Actor, log } from "apify";
import { HtsEngine } from "./engine.js";
import { TOOL_NAMES, ToolName, dispatch, validateArgs } from "./tools.js";

const MODE_TO_TOOL: Record<string, ToolName> = {
  lookup: "lookup_hts_code",
  search: "search_hts",
  estimate: "estimate_us_duty",
  batch_estimate: "batch_estimate_us_duty",
  batch_estimate_us_duty: "batch_estimate_us_duty",
  programs: "list_us_trade_programs",
  agreements: "list_us_trade_programs",
  lookup_hts_code: "lookup_hts_code",
  search_hts: "search_hts",
  estimate_us_duty: "estimate_us_duty",
  list_us_trade_programs: "list_us_trade_programs",
};

const TOOL_TO_EVENT: Record<ToolName, string> = {
  lookup_hts_code: "hts-lookup",
  search_hts: "hts-search",
  estimate_us_duty: "us-duty-estimate",
  batch_estimate_us_duty: "us-duty-estimate",
  list_us_trade_programs: "trade-programs-list",
};

function toEngineArgs(tool: ToolName, raw: Record<string, any>): Record<string, any> {
  const pick = (...keys: string[]) => { for (const k of keys) if (raw[k] !== undefined && raw[k] !== null && raw[k] !== "") return raw[k]; return undefined; };
  const out: Record<string, any> = {};
  const set = (k: string, v: any) => { if (v !== undefined) out[k] = v; };
  const num = (v: any) => (typeof v === "string" ? Number(String(v).replace(/[$,\s]/g, "")) : v);
  if (tool === "lookup_hts_code") {
    set("code", pick("code", "htsCode", "hts_code", "hsCode"));
    set("limit", pick("limit", "maxResults"));
    set("offset", pick("offset"));
  } else if (tool === "search_hts") {
    set("query", pick("query", "keywords", "search"));
    set("chapter", pick("chapter"));
    set("only_10_digit", pick("only10Digit", "only_10_digit"));
    set("limit", pick("limit", "maxResults"));
    set("offset", pick("offset"));
  } else if (tool === "estimate_us_duty") {
    set("hts_code", pick("hts_code", "htsCode", "code", "hsCode"));
    set("customs_value_usd", num(pick("customsValueUsd", "customs_value_usd", "value", "customsValue")));
    set("origin_country", pick("originCountry", "origin_country", "country", "origin"));
    set("quantity", num(pick("quantity")));
    set("weight_kg", num(pick("weightKg", "weight_kg")));
    set("include_mpf", pick("includeMpf", "include_mpf"));
    set("include_hmf", pick("includeHmf", "include_hmf"));
    set("additional_tariff_pct", num(pick("additionalTariffPct", "additional_tariff_pct")));
  } else if (tool === "batch_estimate_us_duty") {
    const items = Array.isArray(raw.items) ? raw.items.map((it: any) => {
      const item = it && typeof it === "object" ? it : {};
      const mapped: Record<string, any> = {};
      const code = item.hts_code ?? item.htsCode ?? item.code ?? item.hsCode;
      if (code !== undefined) mapped.hts_code = code;
      const cv = item.customs_value_usd ?? item.customsValueUsd ?? item.customsValue ?? item.value;
      if (cv !== undefined) mapped.customs_value_usd = num(cv);
      const origin = item.origin_country ?? item.originCountry ?? item.country ?? item.origin;
      if (origin !== undefined && origin !== null && origin !== "") mapped.origin_country = origin;
      if (item.quantity !== undefined) mapped.quantity = num(item.quantity);
      const wt = item.weight_kg ?? item.weightKg;
      if (wt !== undefined) mapped.weight_kg = num(wt);
      const extra = item.additional_tariff_pct ?? item.additionalTariffPct;
      if (extra !== undefined) mapped.additional_tariff_pct = num(extra);
      if (item.description !== undefined) mapped.description = item.description;
      return mapped;
    }) : raw.items;
    set("items", items);
    set("default_origin_country", pick("defaultOriginCountry", "default_origin_country", "originCountry", "origin_country"));
    set("include_mpf", pick("includeMpf", "include_mpf"));
    set("include_hmf", pick("includeHmf", "include_hmf"));
    set("additional_tariff_pct", num(pick("additionalTariffPct", "additional_tariff_pct")));
  } else if (tool === "list_us_trade_programs") {
    set("country", pick("originCountry", "country", "origin_country"));
  }
  return out;
}

function flattenForTable(tool: ToolName, data: any): Record<string, any> {
  if (tool === "lookup_hts_code" && data.match_type === "exact") {
    const r = data.result;
    return {
      code: r.hts_code, full_description: r.full_description, general_rate: r.general_rate,
      special_rate: r.special_rate, column2_rate: r.column2_rate,
    };
  }
  if (tool === "estimate_us_duty") {
    return {
      code: data.matched.hts_code, full_description: data.matched.full_description,
      rate: data.rate_applied.rate, customs_value_usd: data.input.customs_value_usd,
      estimated_duty_usd: data.rate_applied.estimated_duty_usd,
      total_landed_cost_usd: data.total_estimated_landed_cost_usd,
    };
  }
  if (tool === "batch_estimate_us_duty") {
    const s = data.summary ?? {};
    return {
      item_count: s.item_count, succeeded_count: s.succeeded_count, failed_count: s.failed_count,
      total_customs_value: s.total_customs_value_usd, total_duty: s.total_base_duty_usd,
      total_landed_cost: s.total_estimated_landed_cost_usd,
    };
  }
  return {};
}

async function chargeSafe(eventName: string): Promise<{ charged: boolean; chargedCount: number; limitReached: boolean }> {
  try {
    const res = await Actor.charge({ eventName });
    const chargedCount = res?.chargedCount ?? 0;
    return { charged: chargedCount > 0, chargedCount, limitReached: Boolean(res?.eventChargeLimitReached) };
  } catch (e: any) {
    log.debug("charge skipped: " + (e?.message ?? e));
    return { charged: false, chargedCount: 0, limitReached: false };
  }
}

await Actor.init();
try {
  const input = ((await Actor.getInput()) ?? {}) as Record<string, any>;
  const engine = new HtsEngine();
  const ops: Record<string, any>[] = Array.isArray(input.batch) && input.batch.length ? input.batch : [input];
  const summary = { operations: ops.length, succeeded: 0, failed: 0, charged_events: 0, source: engine.meta.source_edition };
  let limitReached = false;

  for (let i = 0; i < ops.length; i++) {
    const raw = { ...ops[i] };
    const mode = String(raw.mode ?? input.mode ?? "lookup").trim();
    const tool = MODE_TO_TOOL[mode];
    let record: Record<string, any>;
    if (!tool) {
      record = { ok: false, mode, error: { code: "INVALID_MODE", message: "Unknown mode '" + mode + "'. Use lookup, search, estimate, batch_estimate_us_duty or programs." } };
    } else {
      const args = toEngineArgs(tool, raw);
      const v = validateArgs(tool, args);
      if (!v.ok) {
        record = { ok: false, mode, tool, error: { code: "INVALID_INPUT", message: v.message } };
      } else {
        const r = dispatch(engine, tool, v.data);
        if (r.ok) {
          const chargeCount = tool === "batch_estimate_us_duty" ? Number(r.data?.summary?.succeeded_count ?? 0) : 1;
          for (let k = 0; k < chargeCount; k++) {
            const c = await chargeSafe(TOOL_TO_EVENT[tool]);
            summary.charged_events += c.chargedCount;
            if (c.limitReached) { limitReached = true; break; }
          }
          record = { ok: true, mode, tool, ...flattenForTable(tool, r.data), result: r.data };
        } else {
          record = { ok: false, mode, tool, error: r.error };
        }
      }
    }
    record.index = i;
    if (record.ok) summary.succeeded++; else summary.failed++;
    await Actor.pushData(record);
    if (limitReached) {
      log.info("User's maximum charge limit reached; stopping.");
      break;
    }
  }
  await Actor.setValue("SUMMARY", summary);
  log.info("Done: " + JSON.stringify(summary));
  engine.close();
  if (summary.succeeded === 0 && summary.failed > 0) {
    await Actor.fail("All operations failed; see dataset for error details.");
  }
} catch (e) {
  await Actor.fail("Actor failed: " + String((e as any)?.message ?? e));
}
await Actor.exit();
