import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { HtsEngine, parseRate } from "../src/engine.js";
import { dispatch } from "../src/tools.js";

let e: HtsEngine;
before(() => { e = new HtsEngine(); });
after(() => e.close());

test("exact 10-digit lookup with dots and bare digits give the same record", () => {
  const a: any = e.lookupHtsCode({ code: "0101.30.00.00" });
  const b: any = e.lookupHtsCode({ code: "0101300000" });
  assert.equal(a.match_type, "exact");
  assert.deepEqual(a.result.full_description, b.result.full_description);
  assert.equal(a.result.hts_code, "0101.30.00.00");
  assert.equal(a.result.general_rate, "6.8%");
  assert.equal(a.result.column2_rate, "15%");
  assert.equal(a.result.special_programs.S, "Free");
  assert.equal(a.result.special_programs.KR, "Free");
  assert.ok(a.result.units_of_quantity.includes("No."));
});

test("10-digit statistical line inherits parent rates and hierarchical description", () => {
  const a: any = e.lookupHtsCode({ code: "0101.29.00.90" });
  assert.equal(a.match_type, "exact");
  assert.equal(a.result.description, "Other");
  assert.match(a.result.full_description, /Live horses, asses, mules and hinnies/);
  assert.match(a.result.full_description, /Horses/);
  assert.equal(a.result.general_rate, "Free");
  assert.ok(a.result.rates_inherited_from);
});

test("4-digit and 6-digit prefix lookups return child lines", () => {
  const four: any = e.lookupHtsCode({ code: "0101" });
  assert.equal(four.match_type, "prefix");
  assert.ok((four.child_lines ?? four.matches).length > 0);
  const six: any = e.lookupHtsCode({ code: "0101.21" });
  assert.equal(six.match_type, "prefix");
  const dotted: any = e.lookupHtsCode({ code: "01.01" });
  assert.equal(dotted.query.normalized_digits, "0101");
});

test("keyword search: bicycle, coffee, horses", () => {
  const bike: any = e.searchHts({ query: "bicycle", limit: 10 });
  assert.ok(bike.results.length > 0);
  assert.ok(bike.results.some((r: any) => String(r.hts_code).startsWith("8712")));
  const coffee: any = e.searchHts({ query: "coffee roasted", chapter: 9, limit: 10 });
  assert.ok(coffee.results.some((r: any) => String(r.hts_code).startsWith("0901")));
  const ten: any = e.searchHts({ query: "bicycle", only_10_digit: true, limit: 10 });
  assert.ok(ten.results.every((r: any) => String(r.hts_code).replace(/\D/g, "").length === 10));
});

test("duty estimation: ad valorem, Free, USMCA, Column 2, MPF/HMF", () => {
  const cn: any = e.estimateUsDuty({ hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "China" });
  assert.equal(cn.rate_applied.column, "Column 1 General (MFN)");
  assert.equal(cn.rate_applied.estimated_duty_usd, 68);

  const mx: any = e.estimateUsDuty({ hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "MX" });
  assert.equal(mx.rate_applied.spi, "S");
  assert.equal(mx.rate_applied.rate, "Free");
  assert.equal(mx.rate_applied.estimated_duty_usd, 0);

  const ru: any = e.estimateUsDuty({ hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "Russia" });
  assert.equal(ru.rate_applied.column, "Column 2");
  assert.equal(ru.rate_applied.estimated_duty_usd, 150);

  const free: any = e.estimateUsDuty({ hts_code: "0901.21.00", customs_value_usd: 250, origin_country: "Vietnam" });
  assert.equal(free.matched.general_rate, "Free");
  assert.equal(free.rate_applied.estimated_duty_usd, 0);

  const fees: any = e.estimateUsDuty({
    hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "China",
    include_mpf: true, include_hmf: true,
  });
  assert.equal(fees.mpf_usd, 34.58);
  assert.equal(fees.hmf_usd, 1.25);
  assert.equal(fees.total_estimated_landed_cost_usd, 1103.83);

  const extra: any = e.estimateUsDuty({
    hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "CN", additional_tariff_pct: 25,
  });
  assert.equal(extra.additional_tariff_usd, 250);
  assert.ok(extra.notes.some((n: string) => /Chapter 99/.test(n)));
});

test("specific and compound rates calculate when quantity or weight is given", () => {
  const specNoQty: any = e.estimateUsDuty({ hts_code: "0102.29.40", customs_value_usd: 1000 });
  assert.equal(specNoQty.matched.general_rate, "1¢/kg");
  assert.equal(specNoQty.rate_applied.estimated_duty_usd, null);

  const spec: any = e.estimateUsDuty({ hts_code: "0102.29.40", customs_value_usd: 1000, weight_kg: 200 });
  assert.equal(spec.rate_applied.estimated_duty_usd, 2);

  const compound: any = e.estimateUsDuty({
    hts_code: "0402.29.50.00", customs_value_usd: 1000, weight_kg: 10,
  });
  assert.match(String(compound.matched.general_rate), /\$1\.104\/kg \+ 14\.9%/);
  assert.equal(compound.rate_applied.estimated_duty_usd, 160.04);
});

test("batch manifest: per-line errors and aggregate totals", () => {
  const batch: any = e.batchEstimateUsDuty({
    default_origin_country: "China",
    include_mpf: true,
    items: [
      { hts_code: "0101.30.00.00", customs_value_usd: 1000 },
      { hts_code: "not-a-code", customs_value_usd: 10 },
    ],
  });
  assert.equal(batch.summary.succeeded_count, 1);
  assert.equal(batch.summary.failed_count, 1);
  assert.equal(batch.summary.total_base_duty_usd, 68);
  assert.equal(batch.items[1].ok, false);
});

test("list_us_trade_programs returns SPI codes and country eligibility", () => {
  const all: any = e.listUsTradePrograms();
  const s = all.programs.find((p: any) => p.spi === "S");
  assert.ok(s);
  assert.match(s.name, /USMCA/);
  assert.ok(s.eligible_countries.includes("MX"));
  const mx: any = e.listUsTradePrograms({ country: "Mexico" });
  assert.equal(mx.country.code, "MX");
  assert.ok(mx.country.eligible_programs.some((p: any) => p.spi === "S"));
  const ru: any = e.listUsTradePrograms({ country: "RU" });
  assert.equal(ru.country.column, "Column 2");
});

test("errors are structured", () => {
  assert.equal(dispatch(e, "lookup_hts_code", { code: "abc" }).error?.code, "INVALID_CODE");
  assert.equal(dispatch(e, "lookup_hts_code", { code: "9999.99.99.99" }).error?.code, "NOT_FOUND");
  assert.equal(dispatch(e, "estimate_us_duty", { hts_code: "0101", customs_value_usd: 10 }).error?.code, "AMBIGUOUS_CODE");
  assert.equal(dispatch(e, "estimate_us_duty", { hts_code: "0101.30.00.00", customs_value_usd: 10, origin_country: "Atlantis" }).error?.code, "UNKNOWN_COUNTRY");
});

test("rate parser", () => {
  assert.equal(parseRate("Free").kind, "free");
  assert.equal(parseRate("6.8%").ad_valorem_percent, 6.8);
  assert.equal(parseRate("1¢/kg").kind, "specific");
  assert.equal(parseRate("$1.104/kg + 14.9%").kind, "compound");
});
