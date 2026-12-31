import {
  CellValue,
  ColumnStats,
  InferredType,
  ParquetColumnMeta,
  cellToDisplayString,
  isCellEmpty
} from "./types";

const INT_REGEX = /^-?\d+$/;
const FLOAT_REGEX = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function parseNumericValue(value: CellValue | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (
    trimmed.length > 1 &&
    ((trimmed.startsWith("0") && !trimmed.startsWith("0.")) ||
      (trimmed.startsWith("-0") && !trimmed.startsWith("-0.")))
  ) {
    return null;
  }
  if (!FLOAT_REGEX.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function inferCellType(
  value: CellValue | undefined,
  colMeta?: ParquetColumnMeta
): Exclude<InferredType, "empty"> | null {
  if (isCellEmpty(value)) {
    return null;
  }

  if (colMeta?.isNested) {
    return "json";
  }
  if (colMeta?.isBinary) {
    return "binary";
  }

  if (typeof value === "boolean") {
    return "boolean";
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "string";
    }
    return Number.isInteger(value) ? "integer" : "float";
  }

  const trimmed = String(value).trim();
  const lower = trimmed.toLowerCase();

  if (lower === "true" || lower === "false") {
    return "boolean";
  }

  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      // fall through
    }
  }

  const hasLeadingZero =
    trimmed.length > 1 &&
    ((trimmed.startsWith("0") && !trimmed.startsWith("0.")) ||
      (trimmed.startsWith("-0") && !trimmed.startsWith("-0.")));

  if (!hasLeadingZero && INT_REGEX.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isSafeInteger(num)) {
      return "integer";
    }
  }

  if (!hasLeadingZero && FLOAT_REGEX.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      return "float";
    }
  }

  if (ISO_DATE_REGEX.test(trimmed) && !Number.isNaN(Date.parse(trimmed))) {
    return "date";
  }

  return "string";
}

function mergeInferredTypes(
  current: InferredType,
  next: Exclude<InferredType, "empty">
): InferredType {
  if (current === "empty") {
    return next;
  }
  if (current === next) {
    return current;
  }
  if (
    (current === "integer" && next === "float") ||
    (current === "float" && next === "integer")
  ) {
    return "float";
  }
  return "string";
}

function inferFromParquetMeta(colMeta?: ParquetColumnMeta): InferredType | null {
  if (!colMeta) {
    return null;
  }
  if (colMeta.isNested) {
    return "json";
  }
  if (colMeta.isBinary) {
    return "binary";
  }
  const logical = colMeta.logicalType.toUpperCase();
  const physical = colMeta.physicalType.toUpperCase();

  if (logical.includes("TIMESTAMP") || logical === "DATE" || logical.includes("TIME")) {
    return "date";
  }
  if (logical.includes("DECIMAL") || physical === "FLOAT" || physical === "DOUBLE") {
    return "float";
  }
  if (
    logical.startsWith("INT") ||
    logical.startsWith("UINT") ||
    physical === "INT32" ||
    physical === "INT64"
  ) {
    return "integer";
  }
  if (physical === "BOOLEAN") {
    return "boolean";
  }
  if (logical === "JSON" || logical === "BSON") {
    return "json";
  }
  return null;
}

export function computeColumnStats(
  headers: string[],
  rows: CellValue[][],
  columns?: ParquetColumnMeta[]
): ColumnStats[] {
  return headers.map((name, colIndex) => {
    const colMeta = columns?.[colIndex];
    let inferredType: InferredType = "empty";
    let nonNullCount = 0;
    let nullCount = 0;
    const distinct = new Set<string>();
    const samples: string[] = [];

    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let numericCount = 0;

    for (let r = 0; r < rows.length; r++) {
      const cell = rows[r]?.[colIndex];
      const cellType = inferCellType(cell, colMeta);

      if (cellType === null) {
        nullCount++;
        continue;
      }

      nonNullCount++;
      inferredType = mergeInferredTypes(inferredType, cellType);

      const strVal = cellToDisplayString(cell).trim();
      if (!distinct.has(strVal)) {
        distinct.add(strVal);
        if (samples.length < 3) {
          samples.push(strVal);
        }
      }

      if (!colMeta?.isNested && !colMeta?.isBinary) {
        const num = parseNumericValue(cell);
        if (num !== null) {
          numericCount++;
          if (num < min) {
            min = num;
          }
          if (num > max) {
            max = num;
          }
          sum += num;
        }
      }
    }

    if (inferredType === "empty") {
      const schemaFallback = inferFromParquetMeta(colMeta);
      if (schemaFallback) {
        inferredType = schemaFallback;
      }
    }

    const isNumericColumn =
      (inferredType === "integer" || inferredType === "float") &&
      numericCount > 0;

    const stats: ColumnStats = {
      name,
      index: colIndex,
      inferredType,
      parquetType: colMeta?.displayType || colMeta?.logicalType || colMeta?.physicalType || inferredType,
      physicalType: colMeta?.physicalType || "",
      isNested: Boolean(colMeta?.isNested),
      nonNullCount,
      nullCount,
      nullable: nullCount > 0 || (colMeta ? colMeta.nullable : false),
      distinctCount: distinct.size,
      sampleValues: samples
    };

    if (isNumericColumn) {
      stats.min = min;
      stats.max = max;
      stats.avg = Number((sum / numericCount).toFixed(4));
    }

    return stats;
  });
}
