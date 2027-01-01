# ParquetGrid — Local Apache Parquet (.parquet) Viewer & Converter

Inspect, profile, filter, and convert Apache Parquet (`.parquet`) files directly inside **VS Code**, **Cursor**, and **Windsurf** — **100% locally** in pure JavaScript, with **zero Python, zero DuckDB, and zero native binaries** to install.

![ParquetGrid Pure-JS Apache Parquet Viewer in VS Code](media/preview-main.png)

## Why ParquetGrid?

Inspecting a `.parquet` file normally forces you to open a Python notebook, spin up DuckDB/Spark, or upload sensitive datasets to a browser tool. ParquetGrid opens `.parquet` files natively inside your editor with full schema & row-group metadata, nested JSON cell inspection, column profiling, and one-click code and format conversion.

## Key Features

- **100% Pure-JS Local Engine**: Powered by `hyparquet` and `hyparquet-compressors` — supports **Uncompressed**, **Snappy**, **GZIP**, **ZSTD**, **LZ4**, and **Brotli** codecs out of the box with zero external dependencies. Strict Webview CSP (`default-src 'none'`, nonce-locked scripts, zero remote assets).
- **Schema & Row Groups Inspector**:
  - Hierarchical schema tree with physical types, logical/converted types (`INT64`, `DECIMAL(p,s)`, `TIMESTAMP`, `DATE`, `UUID`, `STRUCT`, `LIST`, `MAP`), and repetition (`REQUIRED` / `OPTIONAL` / `REPEATED`)
  - Per-row-group row counts, compressed vs. uncompressed byte sizes, compression ratio, and codecs
  - File footer info (`version`, `created_by`) and embedded Key-Value metadata (`pandas`, `ARROW:schema`, custom tags)
- **Nested Cell JSON Inspector**: Click or double-click any `STRUCT`, `LIST`, `MAP`, JSON, binary, or long text cell to inspect formatted JSON or raw contents and copy in one click. Safe handling of 64-bit `BigInt`, `Date`, `Uint8Array`, and nested values.
- **Column Profiler & Instant Querying**:
  - Real-time global search, quick column filtering, and numeric-aware sorting (nulls pushed to bottom)
  - Column statistics drawer: Parquet type, filled count, null count & percentage, distinct values, and `min` / `max` / `avg` for numeric columns
- **One-Click Code & Format Converters**:
  - **SQL `CREATE TABLE` DDL** mapped directly from Parquet physical/logical types
  - **CSV** (RFC 4180 + UTF-8 BOM) and **JSONL** export of filtered views
  - **Native Excel (`.xlsx`)** export *(Pro)*
  - **TypeScript `interface`** generator *(Pro)*
  - **Python Pydantic v2 `BaseModel`** generator with automatic field aliases *(Pro)*
  - **Python Polars & DuckDB** read + schema snippet generator *(Pro)*

## Free vs Pro

| Feature | Free (No Account) | Pro (Lifetime License) |
| --- | :---: | :---: |
| 100% local `.parquet` viewer (Snappy, GZIP, ZSTD, LZ4, Brotli) | Included | Included |
| Schema tree, row groups, compression & KV metadata drawer | Included | Included |
| Nested cell JSON & binary inspector (`STRUCT` / `LIST` / `MAP`) | Included | Included |
| Instant search, quick column filter, sorting & column profiler | Included | Included |
| **SQL `CREATE TABLE` DDL** generator | Included | Included |
| Export filtered view to **CSV** (UTF-8 BOM) or **JSONL** | Included | Included |
| Row preview limit | Up to 500 rows | **Unlimited** |
| Native **Excel (`.xlsx`)** export | — | **Included** |
| **TypeScript `interface`** generator | — | **Included** |
| **Python Pydantic v2 `BaseModel`** generator | — | **Included** |
| **Python Polars & DuckDB** snippet generator | — | **Included** |
| **Advanced Multi-Column Filter Builder** (AND / OR, `>`, `<`, `=`, empty checks) | — | **Included** |

[Get ParquetGrid Pro ($19 Lifetime)](https://diogovcrespi.gumroad.com/l/parquetgrid-vscode-pro) · [Get the All-3 DataGrid Suite Bundle ($39 — Save $18)](https://diogovcrespi.gumroad.com/l/datagrid-suite-vscode-pro)

## DataGrid Suite — Complete Local Data Toolkit for VS Code

| Extension | Formats | Install |
| --- | --- | --- |
| **ParquetGrid** *(this extension)* | Apache Parquet `.parquet` (pure JS, zero Python/DuckDB) | `ext install diogocrespi.parquetgrid` |
| **SheetGrid** | `.csv`, `.tsv`, `.jsonl`, multi-sheet `.xlsx` | [Install SheetGrid](https://marketplace.visualstudio.com/items?itemName=diogocrespi.sheetgrid) |
| **SQLiteGrid** | SQLite `.sqlite`, `.db` (pure WASM, inline edit, SQL, Mermaid ER) | [Install SQLiteGrid](https://marketplace.visualstudio.com/items?itemName=diogocrespi.sqlitegrid) |

**Using Cursor, Windsurf, or VSCodium?** Download the latest `.vsix` directly from [GitHub Releases](https://github.com/DiogoCrespi/vscode-parquetgrid-ext/releases) and install via *Extensions → Install from VSIX...*

## Getting Started

1. **Click any `.parquet` file** in the VS Code Explorer — ParquetGrid opens it automatically as the default viewer.
2. **Or open from Command Palette** (`Ctrl+Shift+P` / `Cmd+Shift+P`): run `ParquetGrid: Open Apache Parquet (.parquet) File...`.
3. **Activate Pro (optional)**: run `ParquetGrid: Activate Pro License Key` and paste your Gumroad license key.

## Commands

- `ParquetGrid: Open Parquet File in ParquetGrid` (`parquetgrid.openActiveFile`)
- `ParquetGrid: Open Apache Parquet (.parquet) File...` (`parquetgrid.openFile`)
- `ParquetGrid: Activate Pro License Key` (`parquetgrid.activateLicense`)
- `ParquetGrid: Check License Status` (`parquetgrid.licenseStatus`)
- `ParquetGrid: Deactivate Pro License` (`parquetgrid.deactivateLicense`)

## Privacy & Offline Support

- **Your data never leaves your machine.** ParquetGrid never transmits file contents, schemas, filenames, or telemetry anywhere.
- **License verification (Pro only)**: Only your Gumroad license key is verified against `https://api.gumroad.com/v2/licenses/verify`. Verified licenses are cached locally for 24 hours and include a **7-day offline grace period** so you can work uninterrupted offline.

## License

MIT
