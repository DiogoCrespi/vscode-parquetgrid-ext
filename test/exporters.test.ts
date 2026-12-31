import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { exportCsv, exportJsonl, exportXlsx } from "../src/core/exporters";
import { CellValue, ParquetColumnMeta } from "../src/core/types";

const HEADERS = ["id", "note", "amount", "meta"];
const COLUMNS: ParquetColumnMeta[] = [
  {
    name: "id",
    physicalType: "INT64",
    logicalType: "INT64",
    displayType: "INT64",
    repetitionType: "REQUIRED",
    isNested: false,
    isBinary: false,
    nullable: false
  },
  {
    name: "note",
    physicalType: "BYTE_ARRAY",
    logicalType: "STRING",
    displayType: "STRING",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "amount",
    physicalType: "DOUBLE",
    logicalType: "",
    displayType: "DOUBLE",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "meta",
    physicalType: "STRUCT",
    logicalType: "STRUCT",
    displayType: "STRUCT",
    repetitionType: "OPTIONAL",
    isNested: true,
    nestedKind: "struct",
    isBinary: false,
    nullable: true
  }
];

const ROWS: CellValue[][] = [
  [1, 'Hello, "Parquet"\nLine 2', 19.99, '{"region":"us","tier":1}'],
  [2, null, 0, null]
];

describe("exporters (CSV, JSONL, XLSX)", () => {
  it("exports RFC 4180 CSV with UTF-8 BOM and proper quote/newline escaping", () => {
    const csv = exportCsv(HEADERS, ROWS);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const withoutBom = csv.slice(1);
    expect(withoutBom).toContain('id,note,amount,meta\r\n');
    expect(withoutBom).toContain('1,"Hello, ""Parquet""\nLine 2",19.99,"{""region"":""us"",""tier"":1}"\r\n');
    expect(withoutBom).toContain("2,,0,\r\n");
  });

  it("exports JSONL preserving native JSON objects for nested Parquet STRUCT/LIST columns", () => {
    const jsonl = exportJsonl(HEADERS, ROWS, COLUMNS);
    const lines = jsonl.trim().split("\n");
    expect(lines).toHaveLength(2);

    const first = JSON.parse(lines[0]);
    expect(first).toEqual({
      id: 1,
      note: 'Hello, "Parquet"\nLine 2',
      amount: 19.99,
      meta: { region: "us", tier: 1 }
    });

    const second = JSON.parse(lines[1]);
    expect(second).toEqual({
      id: 2,
      note: null,
      amount: 0,
      meta: null
    });
  });

  it("exports valid native Excel (.xlsx) workbook readable by SheetJS", () => {
    const bytes = exportXlsx("sales_2026:raw?.parquet", HEADERS, ROWS);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.byteLength).toBeGreaterThan(100);

    const wb = XLSX.read(bytes, { type: "buffer" });
    expect(wb.SheetNames).toHaveLength(1);
    expect(wb.SheetNames[0]).toBe("sales_2026_raw_");

    const sheet = wb.Sheets[wb.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
    expect(matrix[0]).toEqual(HEADERS);
    expect(matrix[1][0]).toBe(1);
    expect(matrix[1][2]).toBe(19.99);
    expect(matrix[2][0]).toBe(2);
  });
});
