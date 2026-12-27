# US HTS Tariff & Duty Lookup (USITC)

Look up United States Harmonized Tariff Schedule (HTS) codes, search tariff lines by keyword, estimate US import duty and landed cost, and list Special Program Indicator (SPI) trade programs. Built from the **official USITC Harmonized Tariff Schedule of the United States** JSON export.

One core engine, three packages:
- **Apify Actor** (Pay-Per-Event ready): modes `lookup`, `search`, `estimate`, `batch_estimate_us_duty`, `programs`.
- **MCP server** for AI agents, deployable on MCPize: tools `lookup_hts_code`, `search_hts`, `estimate_us_duty`, `batch_estimate_us_duty`, `list_us_trade_programs`, over **stdio** or **Streamable HTTP** (`/mcp`, plus `/health`).
- **CLI** for local checks.

## What makes the results useful
- **Full hierarchical descriptions.** Statistical lines often say only "Other". Every result carries the parent path, e.g. `0101.29.00.90` includes *Live horses, asses, mules and hinnies* and *Horses*.
- **Rates copied from USITC, with inheritance.** 10-digit statistical reporting numbers inherit General / Special / Column 2 rates from the nearest parent line that publishes them.
- **Special rates parsed by SPI.** `Free (A+,AU,...,S,SG)` becomes a map of program codes such as `S` (USMCA), `KR`, `AU`.
- **Origin-aware estimates.** ISO-2 or country name maps to FTA eligibility (USMCA `S`/`S+`, KORUS `KR`, Australia `AU`, and others) or Column 2 (`CU`, `KP`, `RU`, `BY`).
- **Specific and compound rates.** `1¢/kg` and `$1.104/kg + 14.9%` calculate when you pass `weight_kg` or `quantity`.
- **Optional MPF / HMF.** Formal-entry MPF is 0.3464% with FY2027 min $34.58 / max $670.86. HMF is 0.125% for ocean shipments. USMCA `S`/`S+` claims are treated as MPF-exempt.

## Chapter 99 disclaimer
Chapter 99 additional duties, Section 301, Section 232, IEEPA measures, and AD/CVD orders may apply **separately**. Pass `additional_tariff_pct` only when you already know the extra rate. This tool does not look up those measures automatically.

## Input examples (Apify)

| Mode | Input |
|---|---|
| lookup | `{"mode": "lookup", "code": "0101.30.00.00"}` |
| prefix lookup | `{"mode": "lookup", "code": "8712"}` |
| search | `{"mode": "search", "query": "bicycle", "chapter": 87, "limit": 10}` |
| estimate | `{"mode": "estimate", "code": "0101.30.00.00", "customsValueUsd": 1000, "originCountry": "China"}` |
| USMCA estimate | `{"mode": "estimate", "code": "0101.30.00.00", "customsValueUsd": 1000, "originCountry": "MX"}` |
| estimate + fees | `{"mode": "estimate", "code": "0101.30.00.00", "customsValueUsd": 1000, "originCountry": "China", "includeMpf": true, "includeHmf": true}` |
| batch manifest | `{"mode": "batch_estimate_us_duty", "defaultOriginCountry": "China", "items": [{"htsCode": "0101.30.00.00", "customsValueUsd": 1000}]}` |
| programs | `{"mode": "programs", "originCountry": "KR"}` |

Each operation produces one dataset item: `ok`, `mode`, compact columns, and the full structured `result`. Failed operations return `ok: false` and a structured `error`.

## MCP tools

| Tool | Key inputs | Returns |
|---|---|---|
| `lookup_hts_code` | `code` (4/6/8/10 digits, dots optional), `limit`, `offset` | hierarchical description, General / Special / Column 2 rates, units, footnotes, child lines |
| `search_hts` | `query`, `chapter`, `only_10_digit`, `limit`, `offset` | ranked matches with full descriptions and rates |
| `estimate_us_duty` | `hts_code`, `customs_value_usd`, optional `origin_country`, `quantity`, `weight_kg`, `include_mpf`, `include_hmf`, `additional_tariff_pct` | applied rate, estimated duty, optional fees and landed cost |
| `batch_estimate_us_duty` | `items` (1–100), `default_origin_country`, fee flags | per-line estimates and aggregate totals |
| `list_us_trade_programs` | `country` (optional) | SPI codes, program names, eligible countries |

## Pay-Per-Event pricing (suggested)
Charge once per **successful** operation. `batch_estimate_us_duty` charges `us-duty-estimate` once per successfully estimated line:

| Event | Suggested price |
|---|---|
| `hts-lookup` | $0.004 |
| `hts-search` | $0.005 |
| `us-duty-estimate` | $0.005 |
| `trade-programs-list` | $0.002 |

Charging uses `Actor.charge()`. Local runs skip charging safely.

## Run locally

```bash
npm ci
npm run build:data        # downloads USITC HTS JSON and builds data/hts.sqlite
npm run build
npm test

node dist/src/cli.js lookup 0101.30.00.00
node dist/src/cli.js search bicycle --chapter 87 --limit 5
node dist/src/cli.js estimate 0101.30.00.00 1000 --origin China --mpf --hmf
node dist/src/cli.js programs --country MX

node dist/src/mcp-server.js                   # stdio
PORT=8080 node dist/src/mcp-server.js --http  # Streamable HTTP at /mcp
```

## Updating the data
```bash
scripts/refresh-data.sh --download
```
The download script uses a browser-like User-Agent, retries with exponential backoff, discovers the latest revision from the USITC archive when possible, and falls back to the last known JSON URL, the HTS export API, or CSV.

## Data & disclaimer
Source: U.S. International Trade Commission, Harmonized Tariff Schedule of the United States. Official HTS files: [https://www.usitc.gov/harmonized_tariff_information](https://www.usitc.gov/harmonized_tariff_information). Informational only; not a CBP classification or duty ruling. Preferential rates apply only to originating goods claimed with the correct SPI. GSP (SPI A / A+ / A*) expired on December 31, 2020 and is listed for reference; estimates do not apply GSP rates while the program is expired.
