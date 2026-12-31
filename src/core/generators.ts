import { computeColumnStats } from "./stats";
import { CellValue, ColumnStats, ParquetColumnMeta } from "./types";

const VALID_JS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const VALID_PY_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FILE_EXT_REGEX = /\.parquet$/i;

const PYTHON_KEYWORDS = new Set([
  "False",
  "None",
  "True",
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "try",
  "while",
  "with",
  "yield"
]);

export interface GeneratorInput {
  fileName: string;
  headers: string[];
  columns?: ParquetColumnMeta[];
  rows: CellValue[][];
}

export function toPascalCase(input: string, fallback = "ParquetRecord"): string {
  const cleaned = input
    .replace(FILE_EXT_REGEX, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  if (!cleaned) {
    return fallback;
  }
  const pascal = cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return /^\d/.test(pascal) ? `T${pascal}` : pascal;
}

export function toSqlIdentifier(
  input: string,
  fallback = "parquet_data",
  stripExtension = false
): string {
  const source = stripExtension ? input.replace(FILE_EXT_REGEX, "") : input;
  const cleaned = source
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  if (!cleaned) {
    return fallback;
  }
  return /^\d/.test(cleaned) ? `t_${cleaned}` : cleaned;
}

function uniqueSqlColumnNames(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, idx) => {
    const base = toSqlIdentifier(header, `col_${idx + 1}`);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

function sqlTypeForColumn(col: ColumnStats, meta?: ParquetColumnMeta): string {
  if (meta) {
    if (meta.isNested) {
      return "JSONB";
    }
    const logical = meta.logicalType.toUpperCase();
    const physical = meta.physicalType.toUpperCase();

    if (logical.startsWith("DECIMAL")) {
      if (meta.precision !== undefined) {
        return `DECIMAL(${meta.precision}, ${meta.scale ?? 0})`;
      }
      return "NUMERIC";
    }
    if (logical.startsWith("TIMESTAMP")) {
      return logical.includes("UTC") ? "TIMESTAMPTZ" : "TIMESTAMP";
    }
    if (logical === "DATE") {
      return "DATE";
    }
    if (logical.startsWith("TIME")) {
      return "TIME";
    }
    if (logical === "UUID") {
      return "UUID";
    }
    if (logical === "JSON" || logical === "BSON") {
      return "JSONB";
    }
    if (logical === "STRING" || logical === "UTF8" || logical === "ENUM") {
      return "TEXT";
    }
    if (logical === "INT8" || logical === "INT16" || logical === "INT_8" || logical === "INT_16") {
      return "SMALLINT";
    }
    if (logical === "INT32" || logical === "INT_32" || physical === "INT32") {
      return "INTEGER";
    }
    if (
      logical === "INT64" ||
      logical === "INT_64" ||
      logical === "UINT64" ||
      logical === "UINT_64" ||
      physical === "INT64"
    ) {
      return "BIGINT";
    }
    if (physical === "FLOAT" || logical === "FLOAT16") {
      return "REAL";
    }
    if (physical === "DOUBLE") {
      return "DOUBLE PRECISION";
    }
    if (physical === "BOOLEAN") {
      return "BOOLEAN";
    }
    if (meta.isBinary) {
      return "BYTEA";
    }
  }

  switch (col.inferredType) {
    case "integer":
      return "BIGINT";
    case "float":
      return "DOUBLE PRECISION";
    case "boolean":
      return "BOOLEAN";
    case "date":
      return "TIMESTAMP";
    case "json":
      return "JSONB";
    case "binary":
      return "BYTEA";
    case "string":
    case "empty":
    default:
      return "TEXT";
  }
}

/**
 * Generates SQL CREATE TABLE DDL using Parquet schema metadata and observed nullability (Free).
 */
export function generateSqlDdl(
  input: GeneratorInput,
  tableName?: string
): string {
  const sqlTable = toSqlIdentifier(
    tableName || input.fileName || "parquet_data",
    "parquet_data",
    true
  );
  const stats = computeColumnStats(input.headers, input.rows, input.columns);

  if (stats.length === 0) {
    return `-- No columns detected for table "${sqlTable}"\n`;
  }

  const colNames = uniqueSqlColumnNames(input.headers);
  const colDefs = stats.map((col, idx) => {
    const meta = input.columns?.[idx];
    const sqlType = sqlTypeForColumn(col, meta);
    const notNull = !col.nullable && (col.nonNullCount > 0 || meta?.repetitionType === "REQUIRED")
      ? " NOT NULL"
      : "";
    return `  "${colNames[idx]}" ${sqlType}${notNull}`;
  });

  return `CREATE TABLE "${sqlTable}" (\n${colDefs.join(",\n")}\n);\n`;
}

function tsTypeForColumn(col: ColumnStats, meta?: ParquetColumnMeta): string {
  if (meta) {
    if (meta.nestedKind === "list") {
      return "unknown[]";
    }
    if (meta.nestedKind === "struct" || meta.nestedKind === "map") {
      return "Record<string, unknown>";
    }
    const logical = meta.logicalType.toUpperCase();
    const physical = meta.physicalType.toUpperCase();

    if (logical === "JSON" || logical === "BSON") {
      return "unknown";
    }
    if (
      logical.startsWith("TIMESTAMP") ||
      logical === "DATE" ||
      logical.startsWith("TIME") ||
      logical === "STRING" ||
      logical === "UTF8" ||
      logical === "UUID" ||
      logical === "ENUM" ||
      meta.isBinary
    ) {
      return "string";
    }
    if (physical === "BOOLEAN") {
      return "boolean";
    }
    if (
      physical === "INT32" ||
      physical === "INT64" ||
      physical === "FLOAT" ||
      physical === "DOUBLE" ||
      logical.startsWith("DECIMAL") ||
      logical.startsWith("INT") ||
      logical.startsWith("UINT")
    ) {
      return "number";
    }
  }

  switch (col.inferredType) {
    case "integer":
    case "float":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
    case "string":
    case "binary":
      return "string";
    case "json":
      return "Record<string, unknown>";
    case "empty":
    default:
      return "unknown";
  }
}

/**
 * Generates a TypeScript interface from Parquet metadata and column statistics (Pro).
 */
export function generateTypeScriptInterface(
  input: GeneratorInput,
  interfaceName?: string
): string {
  const name = toPascalCase(interfaceName || input.fileName || "ParquetRecord");
  const stats = computeColumnStats(input.headers, input.rows, input.columns);

  if (stats.length === 0) {
    return `export interface ${name} {\n  // No columns detected\n}\n`;
  }

  const lines = stats.map((col, idx) => {
    const meta = input.columns?.[idx];
    const key = VALID_JS_IDENT.test(col.name) ? col.name : JSON.stringify(col.name);
    const baseType = tsTypeForColumn(col, meta);
    const fullType =
      col.nullable && baseType !== "unknown" ? `${baseType} | null` : baseType;
    return `  ${key}: ${fullType};`;
  });

  return `export interface ${name} {\n${lines.join("\n")}\n}\n`;
}

interface PyTypeSpec {
  typeExpr: string;
  imports: Set<string>;
}

function pyTypeForColumn(col: ColumnStats, meta?: ParquetColumnMeta): PyTypeSpec {
  const imports = new Set<string>();

  if (meta) {
    if (meta.nestedKind === "list") {
      imports.add("typing.Any");
      return { typeExpr: "list[Any]", imports };
    }
    if (meta.nestedKind === "struct" || meta.nestedKind === "map") {
      imports.add("typing.Any");
      return { typeExpr: "dict[str, Any]", imports };
    }
    const logical = meta.logicalType.toUpperCase();
    const physical = meta.physicalType.toUpperCase();

    if (logical.startsWith("DECIMAL")) {
      imports.add("decimal.Decimal");
      return { typeExpr: "Decimal", imports };
    }
    if (logical.startsWith("TIMESTAMP")) {
      imports.add("datetime.datetime");
      return { typeExpr: "datetime", imports };
    }
    if (logical === "DATE") {
      imports.add("datetime.date");
      return { typeExpr: "date", imports };
    }
    if (logical.startsWith("TIME")) {
      imports.add("datetime.time");
      return { typeExpr: "time", imports };
    }
    if (logical === "UUID") {
      imports.add("uuid.UUID");
      return { typeExpr: "UUID", imports };
    }
    if (logical === "JSON" || logical === "BSON") {
      imports.add("typing.Any");
      return { typeExpr: "Any", imports };
    }
    if (logical === "STRING" || logical === "UTF8" || logical === "ENUM") {
      return { typeExpr: "str", imports };
    }
    if (physical === "BOOLEAN") {
      return { typeExpr: "bool", imports };
    }
    if (
      physical === "INT32" ||
      physical === "INT64" ||
      logical.startsWith("INT") ||
      logical.startsWith("UINT")
    ) {
      return { typeExpr: "int", imports };
    }
    if (physical === "FLOAT" || physical === "DOUBLE" || logical === "FLOAT16") {
      return { typeExpr: "float", imports };
    }
    if (meta.isBinary) {
      return { typeExpr: "bytes", imports };
    }
  }

  switch (col.inferredType) {
    case "integer":
      return { typeExpr: "int", imports };
    case "float":
      return { typeExpr: "float", imports };
    case "boolean":
      return { typeExpr: "bool", imports };
    case "date":
      imports.add("datetime.datetime");
      return { typeExpr: "datetime", imports };
    case "binary":
      return { typeExpr: "bytes", imports };
    case "json":
      imports.add("typing.Any");
      return { typeExpr: "dict[str, Any]", imports };
    case "string":
      return { typeExpr: "str", imports };
    case "empty":
    default:
      imports.add("typing.Any");
      return { typeExpr: "Any", imports };
  }
}

function toPythonFieldName(
  rawName: string,
  idx: number,
  used: Set<string>
): { fieldName: string; needsAlias: boolean } {
  const isAlreadyValid = VALID_PY_IDENT.test(rawName) && !PYTHON_KEYWORDS.has(rawName);
  let candidate = isAlreadyValid ? rawName : toSqlIdentifier(rawName, `field_${idx + 1}`);
  if (PYTHON_KEYWORDS.has(candidate)) {
    candidate = `${candidate}_`;
  }
  let finalName = candidate;
  let suffix = 2;
  while (used.has(finalName)) {
    finalName = `${candidate}_${suffix}`;
    suffix++;
  }
  used.add(finalName);
  return { fieldName: finalName, needsAlias: finalName !== rawName };
}

/**
 * Generates a Python Pydantic v2 BaseModel class from Parquet metadata (Pro).
 */
export function generatePydanticModel(
  input: GeneratorInput,
  className?: string
): string {
  const modelName = toPascalCase(className || input.fileName || "ParquetRecord");
  const stats = computeColumnStats(input.headers, input.rows, input.columns);

  if (stats.length === 0) {
    return [
      "from pydantic import BaseModel",
      "",
      "",
      `class ${modelName}(BaseModel):`,
      "    pass",
      ""
    ].join("\n");
  }

  const allImports = new Set<string>();
  const usedNames = new Set<string>();
  let usesAlias = false;

  const fieldLines = stats.map((col, idx) => {
    const meta = input.columns?.[idx];
    const spec = pyTypeForColumn(col, meta);
    for (const imp of spec.imports) {
      allImports.add(imp);
    }

    const { fieldName, needsAlias } = toPythonFieldName(col.name, idx, usedNames);
    if (needsAlias) {
      usesAlias = true;
    }

    const typeAnnotation =
      col.nullable && spec.typeExpr !== "Any"
        ? `${spec.typeExpr} | None`
        : spec.typeExpr;

    if (needsAlias && col.nullable) {
      return `    ${fieldName}: ${typeAnnotation} = Field(default=None, alias=${JSON.stringify(col.name)})`;
    }
    if (needsAlias) {
      return `    ${fieldName}: ${typeAnnotation} = Field(alias=${JSON.stringify(col.name)})`;
    }
    if (col.nullable) {
      return `    ${fieldName}: ${typeAnnotation} = None`;
    }
    return `    ${fieldName}: ${typeAnnotation}`;
  });

  const importLines: string[] = ["from __future__ import annotations", ""];

  const dtImports = ["date", "datetime", "time"].filter((t) =>
    allImports.has(`datetime.${t}`)
  );
  if (dtImports.length > 0) {
    importLines.push(`from datetime import ${dtImports.join(", ")}`);
  }
  if (allImports.has("decimal.Decimal")) {
    importLines.push("from decimal import Decimal");
  }
  if (allImports.has("typing.Any")) {
    importLines.push("from typing import Any");
  }
  if (allImports.has("uuid.UUID")) {
    importLines.push("from uuid import UUID");
  }

  const pydanticImports = usesAlias
    ? "BaseModel, ConfigDict, Field"
    : "BaseModel";
  importLines.push(`from pydantic import ${pydanticImports}`);
  importLines.push("", "");

  const classLines: string[] = [`class ${modelName}(BaseModel):`];
  if (usesAlias) {
    classLines.push("    model_config = ConfigDict(populate_by_name=True)", "");
  }
  classLines.push(...fieldLines, "");

  return [...importLines, ...classLines].join("\n");
}

function polarsDtypeForColumn(col: ColumnStats, meta?: ParquetColumnMeta): string {
  if (meta) {
    if (meta.nestedKind === "list") {
      return "pl.List(pl.Object)";
    }
    if (meta.nestedKind === "struct" || meta.nestedKind === "map") {
      return "pl.Struct";
    }
    const logical = meta.logicalType.toUpperCase();
    const physical = meta.physicalType.toUpperCase();

    if (logical.startsWith("DECIMAL")) {
      return `pl.Decimal(precision=${meta.precision ?? 38}, scale=${meta.scale ?? 2})`;
    }
    if (logical.startsWith("TIMESTAMP")) {
      const unit = logical.includes("NANOS")
        ? "ns"
        : logical.includes("MILLIS")
          ? "ms"
          : "us";
      return logical.includes("UTC")
        ? `pl.Datetime("${unit}", time_zone="UTC")`
        : `pl.Datetime("${unit}")`;
    }
    if (logical === "DATE") {
      return "pl.Date";
    }
    if (logical.startsWith("TIME")) {
      return "pl.Time";
    }
    if (logical === "STRING" || logical === "UTF8" || logical === "UUID" || logical === "ENUM") {
      return "pl.String";
    }
    if (physical === "BOOLEAN") {
      return "pl.Boolean";
    }
    if (logical === "INT8" || logical === "INT_8") return "pl.Int8";
    if (logical === "INT16" || logical === "INT_16") return "pl.Int16";
    if (logical === "UINT8" || logical === "UINT_8") return "pl.UInt8";
    if (logical === "UINT16" || logical === "UINT_16") return "pl.UInt16";
    if (logical === "UINT32" || logical === "UINT_32") return "pl.UInt32";
    if (logical === "UINT64" || logical === "UINT_64") return "pl.UInt64";
    if (physical === "INT32" || logical === "INT32" || logical === "INT_32") {
      return "pl.Int32";
    }
    if (physical === "INT64" || logical === "INT64" || logical === "INT_64") {
      return "pl.Int64";
    }
    if (physical === "FLOAT") return "pl.Float32";
    if (physical === "DOUBLE") return "pl.Float64";
    if (meta.isBinary) return "pl.Binary";
  }

  switch (col.inferredType) {
    case "integer":
      return "pl.Int64";
    case "float":
      return "pl.Float64";
    case "boolean":
      return "pl.Boolean";
    case "date":
      return "pl.Datetime";
    case "binary":
      return "pl.Binary";
    case "string":
    default:
      return "pl.String";
  }
}

/**
 * Generates a ready-to-run Python Polars & DuckDB read + schema snippet (Pro).
 */
export function generatePolarsDuckDbSnippet(
  input: GeneratorInput,
  customFileName?: string
): string {
  const filePath = customFileName || input.fileName || "data.parquet";
  const stats = computeColumnStats(input.headers, input.rows, input.columns);
  const safePathLiteral = JSON.stringify(filePath);
  const sqlPathLiteral = filePath.replace(/'/g, "''");

  const schemaEntries = stats.map((col, idx) => {
    const dtype = polarsDtypeForColumn(col, input.columns?.[idx]);
    return `    ${JSON.stringify(col.name)}: ${dtype},`;
  });

  const selectCols =
    stats.length > 0
      ? stats.slice(0, 8).map((c) => `"${c.name.replace(/"/g, '""')}"`).join(", ")
      : "*";

  return [
    "# --- Polars (lazy scan + explicit schema) ---",
    "import polars as pl",
    "",
    `PARQUET_PATH = ${safePathLiteral}`,
    "",
    "EXPECTED_SCHEMA = {",
    ...schemaEntries,
    "}",
    "",
    "df = (",
    "    pl.scan_parquet(PARQUET_PATH)",
    "    .collect()",
    ")",
    "print(df.schema)",
    "print(df.head(10))",
    "",
    "# --- DuckDB (zero-copy SQL over Parquet) ---",
    "import duckdb",
    "",
    `rel = duckdb.sql("""`,
    `    SELECT ${selectCols}`,
    `    FROM read_parquet('${sqlPathLiteral}')`,
    "    LIMIT 100",
    '""")',
    "rel.show()",
    ""
  ].join("\n");
}
