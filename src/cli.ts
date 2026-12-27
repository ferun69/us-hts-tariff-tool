#!/usr/bin/env node
//   node dist/src/cli.js lookup 0101.30.00.00
//   node dist/src/cli.js search bicycle --chapter 87 --limit 5
//   node dist/src/cli.js estimate 8712.00.15.10 1000 --origin China [--mpf] [--hmf] [--additional 25]
//   node dist/src/cli.js batch-estimate '[{"hts_code":"8712.00.15.10","customs_value_usd":1000}]' --origin MX
//   node dist/src/cli.js programs [--country MX]
import { HtsEngine } from "./engine.js";
import { dispatch } from "./tools.js";

const [cmd, ...rest] = process.argv.slice(2);
const positional = rest.filter((a, i) => !a.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--")));
const flag = (name: string) => { const i = rest.indexOf("--" + name); return i >= 0 ? rest[i + 1] : undefined; };
const engine = new HtsEngine();
let tool = ""; let args: any = {};
if (cmd === "lookup") { tool = "lookup_hts_code"; args = { code: positional[0], limit: flag("limit") ? Number(flag("limit")) : undefined }; }
else if (cmd === "search") {
  tool = "search_hts";
  args = {
    query: positional.join(" "), chapter: flag("chapter"),
    only_10_digit: rest.includes("--only-10-digit") || undefined,
    limit: flag("limit") ? Number(flag("limit")) : undefined,
  };
}
else if (cmd === "estimate") {
  tool = "estimate_us_duty";
  args = {
    hts_code: positional[0], customs_value_usd: Number(positional[1]), origin_country: flag("origin"),
    quantity: flag("quantity") !== undefined ? Number(flag("quantity")) : undefined,
    weight_kg: flag("weight") !== undefined ? Number(flag("weight")) : undefined,
    include_mpf: rest.includes("--mpf") || undefined,
    include_hmf: rest.includes("--hmf") || undefined,
    additional_tariff_pct: flag("additional") !== undefined ? Number(flag("additional")) : undefined,
  };
}
else if (cmd === "batch-estimate" || cmd === "batch_estimate_us_duty") {
  tool = "batch_estimate_us_duty";
  let items: any;
  try { items = JSON.parse(positional[0] ?? "[]"); } catch { console.error("batch-estimate expects a JSON array of items"); process.exit(2); }
  args = {
    items, default_origin_country: flag("origin"),
    include_mpf: rest.includes("--mpf") || undefined,
    include_hmf: rest.includes("--hmf") || undefined,
    additional_tariff_pct: flag("additional") !== undefined ? Number(flag("additional")) : undefined,
  };
}
else if (cmd === "programs" || cmd === "agreements") { tool = "list_us_trade_programs"; args = { country: flag("country") }; }
else { console.error("usage: cli.js lookup|search|estimate|batch-estimate|programs ..."); process.exit(2); }
const r = dispatch(engine, tool, args);
console.log(JSON.stringify(r.ok ? r.data : r.error, null, 2));
process.exit(r.ok ? 0 : 1);
