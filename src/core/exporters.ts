import * as XLSX from "xlsx";
import { CellValue, ParquetColumnMeta } from "./types";

const EXCEL_MAX_CELL_CHARS = 32767;

function escapeCsvField(value: CellValue | undefined, delimiter: string): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  const needsQuotes =
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r");

  if (!needsQuotes) {
    return str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Serializes headers + rows to RFC 4180 CSV with UTF-8 BOM by default.
 */
export function exportCsv(
  headers: string[],
  rows: CellValue[][],
  delimiter = ",",
  includeBom = true
): string {
  const lines: string[] = [];
  if (headers.length > 0) {
    lines.push(headers.map((h) => escapeCsvField(h, delimiter)).join(delimiter));
  }
  for (const row of rows) {
    const line = headers
      .map((_, colIdx) => escapeCsvField(row[colIdx], delimiter))
      .join(delimiter);
    lines.push(line);
  }
  const body = lines.join("\r\n") + (lines.length > 0 ? "\r\n" : "");
  return includeBom ? `\uFEFF${body}` : body;
}

function restoreNestedValueForJson(
  value: CellValue | undefined,
  colMeta?: ParquetColumnMeta
): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (colMeta?.isNested && typeof value === "string") {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
  }
  return value;
}

/**
 * Serializes rows to newline-delimited JSON (.jsonl).
 * Nested STRUCT / LIST / MAP columns are parsed back to native JSON objects/arrays.
 */
export function exportJsonl(
  headers: string[],
  rows: CellValue[][],
  columns?: ParquetColumnMeta[]
): string {
  if (rows.length === 0) {
    return "";
  }
  const lines = rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = restoreNestedValueForJson(row[i], columns?.[i]);
    }
    return JSON.stringify(obj);
  });
  return `${lines.join("\n")}\n`;
}

function sanitizeSheetName(name: string): string {
  let cleaned = name
    .replace(/\.parquet$/i, "")
    .replace(/[:\\/?*[\]]/g, "_")
    .trim();
  if (!cleaned) {
    cleaned = "ParquetData";
  }
  if (cleaned.length > 31) {
    cleaned = cleaned.slice(0, 31);
  }
  return cleaned;
}

function clampExcelCell(value: CellValue | undefined): string | number | boolean | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" && value.length > EXCEL_MAX_CELL_CHARS) {
    return value.slice(0, EXCEL_MAX_CELL_CHARS - 3) + "...";
  }
  return value;
}

/**
 * Exports rows into a native Excel (.xlsx) workbook binary via SheetJS.
 */
export function exportXlsx(
  sheetName: string,
  headers: string[],
  rows: CellValue[][]
): Uint8Array {
  const workbook = XLSX.utils.book_new();
  const safeName = sanitizeSheetName(sheetName);

  const aoa: unknown[][] = [];
  if (headers.length > 0) {
    aoa.push(headers);
    for (const row of rows) {
      aoa.push(headers.map((_, colIdx) => clampExcelCell(row[colIdx])));
    }
  }

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(workbook, worksheet, safeName);

  const out = XLSX.write(workbook, {
    type: "array",
    bookType: "xlsx"
  }) as number[] | Uint8Array;

  return out instanceof Uint8Array ? out : new Uint8Array(out);
}
