import { describe, expect, it } from "vitest";
import {
  generatePolarsDuckDbSnippet,
  generatePydanticModel,
  generateSqlDdl,
  generateTypeScriptInterface
} from "../src/core/generators";
import { CellValue, ParquetColumnMeta } from "../src/core/types";

const HEADERS = [
  "user_id",
  "full name",
  "class",
  "balance",
  "is_active",
  "created_at",
  "tags",
  "profile",
  "avatar_bin"
];

const COLUMNS: ParquetColumnMeta[] = [
  {
    name: "user_id",
    physicalType: "INT64",
    logicalType: "INT64",
    displayType: "INT64",
    repetitionType: "REQUIRED",
    isNested: false,
    isBinary: false,
    nullable: false
  },
  {
    name: "full name",
    physicalType: "BYTE_ARRAY",
    logicalType: "STRING",
    displayType: "STRING",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "class",
    physicalType: "BYTE_ARRAY",
    logicalType: "STRING",
    displayType: "STRING",
    repetitionType: "REQUIRED",
    isNested: false,
    isBinary: false,
    nullable: false
  },
  {
    name: "balance",
    physicalType: "DOUBLE",
    logicalType: "",
    displayType: "DOUBLE",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "is_active",
    physicalType: "BOOLEAN",
    logicalType: "",
    displayType: "BOOLEAN",
    repetitionType: "REQUIRED",
    isNested: false,
    isBinary: false,
    nullable: false
  },
  {
    name: "created_at",
    physicalType: "INT64",
    logicalType: "TIMESTAMP(MILLIS, UTC)",
    displayType: "TIMESTAMP(MILLIS, UTC)",
    repetitionType: "REQUIRED",
    isNested: false,
    isBinary: false,
    nullable: false
  },
  {
    name: "tags",
    physicalType: "LIST",
    logicalType: "LIST",
    displayType: "LIST",
    repetitionType: "OPTIONAL",
    isNested: true,
    nestedKind: "list",
    isBinary: false,
    nullable: true
  },
  {
    name: "profile",
    physicalType: "STRUCT",
    logicalType: "STRUCT",
    displayType: "STRUCT",
    repetitionType: "OPTIONAL",
    isNested: true,
    nestedKind: "struct",
    isBinary: false,
    nullable: true
  },
  {
    name: "avatar_bin",
    physicalType: "BYTE_ARRAY",
    logicalType: "",
    displayType: "BINARY",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: true,
    nullable: true
  }
];

const ROWS: CellValue[][] = [
  [
    1001,
    "Alice",
    "gold",
    250.75,
    true,
    "2026-01-01T10:00:00.000Z",
    '["vip"]',
    '{"country":"BR"}',
    "0xdeadbeef"
  ],
  [1002, null, "silver", null, false, "2026-01-02T11:00:00.000Z", null, null, null]
];

describe("code generators (SQL DDL, TS Interface, Pydantic v2, Polars/DuckDB)", () => {
  const input = {
    fileName: "customer_events.parquet",
    headers: HEADERS,
    columns: COLUMNS,
    rows: ROWS
  };

  it("generates SQL CREATE TABLE DDL with accurate Parquet types and NOT NULL constraints", () => {
    const ddl = generateSqlDdl(input);
    expect(ddl).toContain('CREATE TABLE "customer_events" (');
    expect(ddl).toContain('"user_id" BIGINT NOT NULL');
    expect(ddl).toContain('"full_name" TEXT');
    expect(ddl).toContain('"balance" DOUBLE PRECISION');
    expect(ddl).toContain('"is_active" BOOLEAN NOT NULL');
    expect(ddl).toContain('"created_at" TIMESTAMPTZ NOT NULL');
    expect(ddl).toContain('"tags" JSONB');
    expect(ddl).toContain('"profile" JSONB');
    expect(ddl).toContain('"avatar_bin" BYTEA');
  });

  it("generates TypeScript interface with quoted keys, nested types, and nullability", () => {
    const ts = generateTypeScriptInterface(input);
    expect(ts).toContain("export interface CustomerEvents {");
    expect(ts).toContain("  user_id: number;");
    expect(ts).toContain('  "full name": string | null;');
    expect(ts).toContain("  balance: number | null;");
    expect(ts).toContain("  is_active: boolean;");
    expect(ts).toContain("  tags: unknown[] | null;");
    expect(ts).toContain("  profile: Record<string, unknown> | null;");
  });

  it("generates Python Pydantic v2 BaseModel with safe aliases for invalid identifiers and keywords", () => {
    const py = generatePydanticModel(input);
    expect(py).toContain("from __future__ import annotations");
    expect(py).toContain("from datetime import datetime");
    expect(py).toContain("from typing import Any");
    expect(py).toContain("from pydantic import BaseModel, ConfigDict, Field");
    expect(py).toContain("class CustomerEvents(BaseModel):");
    expect(py).toContain("model_config = ConfigDict(populate_by_name=True)");
    expect(py).toContain("    user_id: int");
    expect(py).toContain('    full_name: str | None = Field(default=None, alias="full name")');
    expect(py).toContain('    class_: str = Field(alias="class")');
    expect(py).toContain("    created_at: datetime");
    expect(py).toContain("    tags: list[Any] | None = None");
    expect(py).toContain("    profile: dict[str, Any] | None = None");
    expect(py).toContain("    avatar_bin: bytes | None = None");
  });

  it("generates Polars & DuckDB read+schema snippet", () => {
    const snippet = generatePolarsDuckDbSnippet(input);
    expect(snippet).toContain("import polars as pl");
    expect(snippet).toContain('PARQUET_PATH = "customer_events.parquet"');
    expect(snippet).toContain('"user_id": pl.Int64,');
    expect(snippet).toContain('"created_at": pl.Datetime("ms", time_zone="UTC"),');
    expect(snippet).toContain("pl.scan_parquet(PARQUET_PATH)");
    expect(snippet).toContain("import duckdb");
    expect(snippet).toContain("FROM read_parquet('customer_events.parquet')");
  });
});
