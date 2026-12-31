import { describe, expect, it } from "vitest";
import { applyFilterAndSort } from "../src/core/filters";
import { computeColumnStats } from "../src/core/stats";
import { CellValue, FilterQuery, ParquetColumnMeta } from "../src/core/types";

const HEADERS = ["id", "region", "revenue", "active", "tags"];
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
    name: "region",
    physicalType: "BYTE_ARRAY",
    logicalType: "STRING",
    displayType: "STRING",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "revenue",
    physicalType: "DOUBLE",
    logicalType: "",
    displayType: "DOUBLE",
    repetitionType: "OPTIONAL",
    isNested: false,
    isBinary: false,
    nullable: true
  },
  {
    name: "active",
    physicalType: "BOOLEAN",
    logicalType: "",
    displayType: "BOOLEAN",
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
  }
];

const ROWS: CellValue[][] = [
  [1, "US-East", 120.5, true, '["core","vip"]'],
  [2, "EU-West", 45.0, false, '["trial"]'],
  [3, "US-East", null, true, null],
  [4, "AP-South", 310.25, true, '["enterprise"]']
];

const BASE_QUERY: FilterQuery = {
  search: "",
  quickColumnIndex: null,
  quickValue: "",
  advancedMode: "AND",
  rules: [],
  sortColumn: null,
  sortDirection: null
};

describe("computeColumnStats", () => {
  it("computes null count, distinct count, numeric min/max/avg and carries Parquet types", () => {
    const stats = computeColumnStats(HEADERS, ROWS, COLUMNS);

    expect(stats[0]).toMatchObject({
      name: "id",
      parquetType: "INT64",
      nonNullCount: 4,
      nullCount: 0,
      distinctCount: 4,
      min: 1,
      max: 4,
      avg: 2.5
    });

    expect(stats[1]).toMatchObject({
      name: "region",
      parquetType: "STRING",
      nonNullCount: 4,
      nullCount: 0,
      distinctCount: 3
    });

    expect(stats[2]).toMatchObject({
      name: "revenue",
      parquetType: "DOUBLE",
      nonNullCount: 3,
      nullCount: 1,
      nullable: true,
      distinctCount: 3,
      min: 45,
      max: 310.25
    });
    expect(stats[2].avg).toBeCloseTo(158.5833, 3);

    expect(stats[4]).toMatchObject({
      name: "tags",
      parquetType: "LIST",
      isNested: true,
      inferredType: "json",
      nullCount: 1
    });
  });
});

describe("applyFilterAndSort", () => {
  it("supports instant global search and quick column filter", () => {
    const searched = applyFilterAndSort(
      ROWS,
      { ...BASE_QUERY, search: "us-east" },
      false
    );
    expect(searched.map((r) => r[0])).toEqual([1, 3]);

    const quick = applyFilterAndSort(
      ROWS,
      { ...BASE_QUERY, quickColumnIndex: 4, quickValue: "enterprise" },
      false
    );
    expect(quick.map((r) => r[0])).toEqual([4]);
  });

  it("sorts numerically with null values pushed to bottom in both directions", () => {
    const asc = applyFilterAndSort(
      ROWS,
      { ...BASE_QUERY, sortColumn: 2, sortDirection: "asc" },
      false
    );
    expect(asc.map((r) => r[2])).toEqual([45, 120.5, 310.25, null]);

    const desc = applyFilterAndSort(
      ROWS,
      { ...BASE_QUERY, sortColumn: 2, sortDirection: "desc" },
      false
    );
    expect(desc.map((r) => r[2])).toEqual([310.25, 120.5, 45, null]);
  });

  it("applies Pro multi-column AND/OR filter rules and ignores them when Free", () => {
    const andQuery: FilterQuery = {
      ...BASE_QUERY,
      advancedMode: "AND",
      rules: [
        { columnIndex: 3, operator: "equals", value: "true" },
        { columnIndex: 2, operator: "gt", value: "100" }
      ]
    };

    // Free ignores advanced rules
    expect(applyFilterAndSort(ROWS, andQuery, false)).toHaveLength(4);
    // Pro evaluates AND
    expect(applyFilterAndSort(ROWS, andQuery, true).map((r) => r[0])).toEqual([1, 4]);

    const orQuery: FilterQuery = {
      ...BASE_QUERY,
      advancedMode: "OR",
      rules: [
        { columnIndex: 2, operator: "is_empty", value: "" },
        { columnIndex: 1, operator: "equals", value: "EU-West" }
      ]
    };
    expect(applyFilterAndSort(ROWS, orQuery, true).map((r) => r[0])).toEqual([2, 3]);
  });
});
