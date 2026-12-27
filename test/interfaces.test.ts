import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXPECTED_TOOLS = ["batch_estimate_us_duty", "estimate_us_duty", "list_us_trade_programs", "lookup_hts_code", "search_hts"];

function parse(res: any) { return JSON.parse(res.content[0].text); }

async function exercise(client: Client) {
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((t) => t.name).sort(), EXPECTED_TOOLS);

  const a = parse(await client.callTool({ name: "lookup_hts_code", arguments: { code: "0101.30.00.00" } }));
  assert.equal(a.result.general_rate, "6.8%");

  const s = parse(await client.callTool({ name: "search_hts", arguments: { query: "bicycle", limit: 5 } }));
  assert.ok(s.results.some((r: any) => String(r.hts_code).startsWith("8712")));

  const d = parse(await client.callTool({ name: "estimate_us_duty", arguments: { hts_code: "0101.30.00.00", customs_value_usd: 1000, origin_country: "China" } }));
  assert.equal(d.rate_applied.estimated_duty_usd, 68);

  const batch = parse(await client.callTool({ name: "batch_estimate_us_duty", arguments: {
    default_origin_country: "MX",
    items: [
      { hts_code: "0101.30.00.00", customs_value_usd: 1000 },
      { hts_code: "bad", customs_value_usd: 10 },
    ],
  } }));
  assert.equal(batch.summary.succeeded_count, 1);
  assert.equal(batch.summary.failed_count, 1);
  assert.equal(batch.summary.total_base_duty_usd, 0);

  const g = parse(await client.callTool({ name: "list_us_trade_programs", arguments: { country: "KR" } }));
  assert.ok(g.country.eligible_programs.some((t: any) => t.spi === "KR"));

  const bad: any = await client.callTool({ name: "lookup_hts_code", arguments: { code: "not-a-code" } });
  assert.equal(bad.isError, true);
  assert.equal(parse(bad).code, "INVALID_CODE");
}

test("MCP server over stdio (official MCP client)", async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, "dist/src/mcp-server.js")], cwd: ROOT });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(transport);
  await exercise(client);
  await client.close();
});

test("MCP server over Streamable HTTP (official MCP client) + raw JSON-RPC + health", async () => {
  const port = 39000 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, [join(ROOT, "dist/src/mcp-server.js"), "--http"], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  try {
    const base = "http://127.0.0.1:" + port;
    let up = false;
    for (let i = 0; i < 50 && !up; i++) {
      try { up = (await fetch(base + "/health")).ok; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.ok(up, "HTTP server started");
    const health: any = await (await fetch(base + "/health")).json();
    assert.equal(health.status, "ok");
    assert.ok(health.hts_revision);
    assert.ok(health.row_count > 1000);
    assert.ok(health.ten_digit_count > 1000);

    const client = new Client({ name: "test-http-client", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp")));
    await exercise(client);
    await client.close();

    const rpc = async (body: any) => {
      const r = await fetch(base + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() as any };
    };
    const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } } });
    assert.equal(init.status, 200);
    assert.equal(init.body.result.serverInfo.name, "us-hts-tariff");
    const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    assert.equal(list.body.result.tools.length, 5);
    const call = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "lookup_hts_code", arguments: { code: "8712" } } });
    const data = JSON.parse(call.body.result.content[0].text);
    assert.equal(data.match_type, "prefix");
    assert.ok(call.body.result.structuredContent, "structuredContent returned");
  } finally {
    proc.kill();
  }
});

test("Apify Actor local runs: all modes, batch, and error handling", () => {
  const run = (input: any) => {
    const dir = mkdtempSync(join(tmpdir(), "hts-actor-"));
    const kv = join(dir, "key_value_stores", "default");
    execFileSync("mkdir", ["-p", kv]);
    writeFileSync(join(kv, "INPUT.json"), JSON.stringify(input));
    let status = 0;
    try {
      execFileSync(process.execPath, [join(ROOT, "dist/src/main.js")], { cwd: ROOT, env: { ...process.env, CRAWLEE_STORAGE_DIR: dir, APIFY_LOCAL_STORAGE_DIR: dir }, stdio: "pipe" });
    } catch (e: any) { status = e.status ?? 1; }
    const dsDir = join(dir, "datasets", "default");
    const items = readdirSync(dsDir).filter((f) => f.endsWith(".json") && f !== "__metadata__.json").sort()
      .map((f) => JSON.parse(readFileSync(join(dsDir, f), "utf8")));
    rmSync(dir, { recursive: true, force: true });
    return { status, items };
  };

  const look = run({ mode: "lookup", code: "0101.30.00.00" });
  assert.equal(look.status, 0);
  assert.equal(look.items[0].ok, true);
  assert.equal(look.items[0].general_rate, "6.8%");

  const search = run({ mode: "search", query: "coffee", limit: 5 });
  assert.equal(search.items[0].ok, true);
  assert.ok(search.items[0].result.results.length > 0);

  const est = run({ mode: "estimate", htsCode: "0101300000", customsValueUsd: 1000, originCountry: "China" });
  assert.equal(est.items[0].estimated_duty_usd, 68);

  const manifest = run({
    mode: "batch_estimate_us_duty", defaultOriginCountry: "China",
    items: [
      { htsCode: "0101.30.00.00", customsValueUsd: 1000 },
      { htsCode: "nope", customsValueUsd: 5 },
    ],
  });
  assert.equal(manifest.status, 0);
  assert.equal(manifest.items[0].ok, true);
  assert.equal(manifest.items[0].succeeded_count, 1);
  assert.equal(manifest.items[0].failed_count, 1);

  const agr = run({ mode: "programs", originCountry: "Australia" });
  assert.ok(agr.items[0].result.programs.length > 10);
  assert.equal(agr.items[0].result.country.code, "AU");

  const batch = run({ mode: "lookup", batch: [
    { mode: "lookup", code: "8712.00.15.10" },
    { mode: "search", query: "steel", limit: 3 },
    { mode: "estimate", code: "0901.21.00", customsValueUsd: 1000, originCountry: "Vietnam" },
    { mode: "programs" },
  ] });
  assert.equal(batch.items.length, 4);
  assert.ok(batch.items.every((i: any) => i.ok));

  const bad = run({ mode: "lookup", code: "abc" });
  assert.notEqual(bad.status, 0, "all-failed run exits as failed");
  assert.equal(bad.items[0].ok, false);
  assert.equal(bad.items[0].error.code, "INVALID_CODE");
});
