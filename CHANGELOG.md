# Changelog

## 1.0.0

- Initial release of **ParquetGrid** for VS Code, Cursor, Windsurf, and Open VSX.
- 100% pure-JavaScript Apache Parquet (`.parquet`) custom editor powered by `hyparquet` and `hyparquet-compressors` (Snappy, GZIP, ZSTD, LZ4, Brotli) — zero Python, DuckDB, or native binary dependencies.
- Full Parquet metadata inspector: schema tree (physical & logical types, repetition types, nested `STRUCT` / `LIST` / `MAP`), row groups breakdown, compression codecs, compression ratio, and key-value file metadata.
- Interactive data grid with pagination, numeric-aware sorting, instant global search, quick column filter, and column profiling drawer (`nulls`, `distinct`, `min`, `max`, `avg`, Parquet physical/logical type).
- Nested Cell JSON Inspector for `STRUCT`, `LIST`, `MAP`, binary, and long string values.
- Safe serialization of `BigInt`, `Date`, `Uint8Array`, and deeply nested values.
- One-click **SQL `CREATE TABLE` DDL** generator and **CSV** (RFC 4180 + UTF-8 BOM) / **JSONL** export (Free).
- Pro tier (via Gumroad): unlimited rows, **Excel (`.xlsx`)** export, **TypeScript Interface**, **Python Pydantic v2 `BaseModel`**, **Polars / DuckDB** read+schema code generators, and multi-column AND/OR filter builder.
