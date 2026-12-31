import * as zlib from "zlib";
import { parquetWriteBuffer } from "hyparquet-writer";
import { describe, expect, it } from "vitest";
import { FREE_ROW_LIMIT } from "../src/core/license";
import {
  loadParquetFromBytes,
  safeJsonStringify,
  serializeCellValue
} from "../src/core/parquetLoader";

function createSampleParquetBuffer(): ArrayBuffer {
  return parquetWriteBuffer({
    columnData: [
      { name: "id", data: [1n, 2n, 9007199254740993n], type: "INT64" },
      { name: "name", data: ["Alice", "Bob", null], type: "STRING" },
      { name: "score", data: [98.5, 81.25, 75.0], type: "DOUBLE" },
      { name: "active", data: [true, false, true], type: "BOOLEAN" },
      {
        name: "created_at",
        data: [
          new Date("2026-01-10T12:00:00.000Z"),
          new Date("2026-02-15T08:30:00.000Z"),
          null
        ],
        type: "TIMESTAMP"
      },
      {
        name: "payload",
        data: [
          { city: "Curitiba", tags: ["data", "parquet"] },
          { city: "Sao Paulo", tags: [] },
          null
        ],
        type: "JSON"
      },
      {
        name: "raw_bytes",
        data: [new Uint8Array([0xde, 0xad, 0xbe, 0xef]), null, new Uint8Array([1, 2])],
        type: "BYTE_ARRAY"
      }
    ],
    codec: "SNAPPY",
    kvMetadata: [
      { key: "dataset_owner", value: "analytics-team" },
      { key: "schema_version", value: "2" }
    ],
    createdBy: "parquetgrid-test-suite"
  });
}

function createLargeParquetBuffer(rowCount: number): ArrayBuffer {
  const ids: bigint[] = [];
  const labels: string[] = [];
  const amounts: number[] = [];

  for (let i = 0; i < rowCount; i++) {
    ids.push(BigInt(i + 1));
    labels.push(`row_${i + 1}`);
    amounts.push(Number((i * 1.5).toFixed(2)));
  }

  return parquetWriteBuffer({
    columnData: [
      { name: "id", data: ids, type: "INT64" },
      { name: "label", data: labels, type: "STRING" },
      { name: "amount", data: amounts, type: "DOUBLE" }
    ],
    codec: "SNAPPY",
    rowGroupSize: 300
  });
}

function createNestedStructAndListParquet(): ArrayBuffer {
  return parquetWriteBuffer({
    schema: [
      { name: "root", num_children: 3 },
      { name: "event_id", type: "INT32", repetition_type: "REQUIRED" },
      { name: "meta", repetition_type: "OPTIONAL", num_children: 2 },
      { name: "env", type: "BYTE_ARRAY", converted_type: "UTF8", repetition_type: "OPTIONAL" },
      { name: "retries", type: "INT32", repetition_type: "OPTIONAL" },
      { name: "tags", repetition_type: "OPTIONAL", converted_type: "LIST", num_children: 1 },
      { name: "list", repetition_type: "REPEATED", num_children: 1 },
      { name: "element", type: "BYTE_ARRAY", converted_type: "UTF8", repetition_type: "OPTIONAL" }
    ],
    columnData: [
      { name: "event_id", data: [101, 102] },
      {
        name: "meta",
        data: [
          { env: "prod", retries: 2 },
          { env: "staging", retries: 0 }
        ]
      },
      {
        name: "tags",
        data: [
          ["etl", "gold"],
          ["raw"]
        ]
      }
    ],
    codec: "UNCOMPRESSED"
  });
}

describe("parquetLoader (pure JS hyparquet)", () => {
  it("reads real binary Parquet metadata, codecs, KV metadata, BigInt, Dates, JSON and binary", async () => {
    const buf = createSampleParquetBuffer();
    const dataset = await loadParquetFromBytes("events.parquet", buf, null);

    expect(dataset.fileName).toBe("events.parquet");
    expect(dataset.totalRowCount).toBe(3);
    expect(dataset.truncated).toBe(false);
    expect(dataset.headers).toEqual([
      "id",
      "name",
      "score",
      "active",
      "created_at",
      "payload",
      "raw_bytes"
    ]);

    // Metadata inspection
    expect(dataset.metadata.numRows).toBe(3);
    expect(dataset.metadata.numRowGroups).toBe(1);
    expect(dataset.metadata.codecs).toContain("SNAPPY");
    expect(dataset.metadata.createdBy).toBe("parquetgrid-test-suite");
    expect(dataset.metadata.keyValueMetadata).toEqual([
      { key: "dataset_owner", value: "analytics-team" },
      { key: "schema_version", value: "2" }
    ]);
    expect(dataset.metadata.schemaTree.length).toBe(7);

    // Row values: safe BigInt -> number, unsafe BigInt -> exact string
    expect(dataset.rows[0][0]).toBe(1);
    expect(dataset.rows[2][0]).toBe("9007199254740993");
    expect(dataset.rows[0][1]).toBe("Alice");
    expect(dataset.rows[2][1]).toBeNull();
    expect(dataset.rows[0][2]).toBe(98.5);
    expect(dataset.rows[0][3]).toBe(true);
    expect(dataset.rows[0][4]).toBe("2026-01-10T12:00:00.000Z");

    // JSON payload serialized without throwing
    expect(typeof dataset.rows[0][5]).toBe("string");
    expect(JSON.parse(dataset.rows[0][5] as string)).toEqual({
      city: "Curitiba",
      tags: ["data", "parquet"]
    });

    // Binary column formatted as hex
    expect(dataset.rows[0][6]).toBe("0xdeadbeef");
    expect(dataset.rows[1][6]).toBeNull();
  });

  it("handles real Parquet STRUCT and LIST nested schemas cleanly", async () => {
    const buf = createNestedStructAndListParquet();
    const dataset = await loadParquetFromBytes("nested.parquet", new Uint8Array(buf), null);

    expect(dataset.headers).toEqual(["event_id", "meta", "tags"]);
    expect(dataset.columns[1].isNested).toBe(true);
    expect(dataset.columns[1].nestedKind).toBe("struct");
    expect(dataset.columns[2].isNested).toBe(true);
    expect(dataset.columns[2].nestedKind).toBe("list");

    expect(JSON.parse(dataset.rows[0][1] as string)).toEqual({
      env: "prod",
      retries: 2
    });
    expect(JSON.parse(dataset.rows[0][2] as string)).toEqual(["etl", "gold"]);

    // Schema tree includes child nodes for nested columns
    const metaSchema = dataset.metadata.schemaTree.find((n) => n.name === "meta");
    expect(metaSchema?.children?.length).toBeGreaterThan(0);
  });

  it("enforces 500-row Free cap and reads all rows in Pro unlimited mode across multiple row groups", async () => {
    const buf = createLargeParquetBuffer(750);

    const freeDataset = await loadParquetFromBytes("large.parquet", buf, FREE_ROW_LIMIT);
    expect(freeDataset.totalRowCount).toBe(750);
    expect(freeDataset.rows).toHaveLength(500);
    expect(freeDataset.truncated).toBe(true);
    expect(freeDataset.metadata.numRowGroups).toBe(3); // 300 + 300 + 150
    expect(freeDataset.rows[499][0]).toBe(500);

    const proDataset = await loadParquetFromBytes("large.parquet", buf, null);
    expect(proDataset.totalRowCount).toBe(750);
    expect(proDataset.rows).toHaveLength(750);
    expect(proDataset.truncated).toBe(false);
    expect(proDataset.rows[749][0]).toBe(750);
  });

  it("handles sliced Uint8Array views with non-zero byteOffset", async () => {
    const buf = createSampleParquetBuffer();
    const padded = new Uint8Array(buf.byteLength + 32);
    padded.set(new Uint8Array(buf), 16);
    const sliceView = padded.subarray(16, 16 + buf.byteLength);

    const dataset = await loadParquetFromBytes("sliced.parquet", sliceView, null);
    expect(dataset.totalRowCount).toBe(3);
    expect(dataset.rows[0][1]).toBe("Alice");
  });

  it("rejects invalid / non-Parquet buffers with clear error", async () => {
    await expect(
      loadParquetFromBytes("broken.parquet", new Uint8Array([1, 2, 3]), null)
    ).rejects.toThrow(/valid Apache Parquet/i);

    const fake = new TextEncoder().encode("NOT_A_PARQUET_FILE_AT_ALL");
    await expect(
      loadParquetFromBytes("fake.parquet", fake, null)
    ).rejects.toThrow();
  });

  it("safely serializes BigInt, Date, Uint8Array, Map, Set and circular objects without throwing", () => {
    const circular: Record<string, unknown> = {
      big: 99999999999999999999n,
      when: new Date("2026-03-01T00:00:00.000Z"),
      bin: new Uint8Array([0x0a, 0xff]),
      map: new Map([["k", 42n]]),
      set: new Set(["a", "b"])
    };
    circular.self = circular;

    const json = safeJsonStringify(circular);
    const parsed = JSON.parse(json);
    expect(parsed.big).toBe("99999999999999999999");
    expect(parsed.when).toBe("2026-03-01T00:00:00.000Z");
    expect(parsed.bin).toBe("0x0aff");
    expect(parsed.map).toEqual({ k: 42 });
    expect(parsed.set).toEqual(["a", "b"]);
    expect(parsed.self).toBe("[Circular]");

    expect(serializeCellValue(42n)).toBe(42);
    expect(serializeCellValue(9007199254740995n)).toBe("9007199254740995");
    expect(serializeCellValue(undefined)).toBeNull();
  });

  it("decompresses GZIP-compressed Parquet files via hyparquet-compressors", async () => {
    const buf = parquetWriteBuffer({
      columnData: [
        { name: "k", data: ["alpha", "beta", "gamma"], type: "STRING" },
        { name: "v", data: [10, 20, 30], type: "INT32" }
      ],
      codec: "GZIP",
      compressors: {
        GZIP: (input: Uint8Array) => new Uint8Array(zlib.gzipSync(input))
      }
    });

    const dataset = await loadParquetFromBytes("gzipped.parquet", buf, null);
    expect(dataset.metadata.codecs).toContain("GZIP");
    expect(dataset.rows).toEqual([
      ["alpha", 10],
      ["beta", 20],
      ["gamma", 30]
    ]);
  });

  it("handles 0-row valid Parquet files without crashing", async () => {
    const buf = parquetWriteBuffer({
      columnData: [
        { name: "id", data: [], type: "INT64" },
        { name: "label", data: [], type: "STRING" }
      ],
      codec: "UNCOMPRESSED"
    });

    const dataset = await loadParquetFromBytes("empty.parquet", buf, null);
    expect(dataset.totalRowCount).toBe(0);
    expect(dataset.rows).toEqual([]);
    expect(dataset.headers).toEqual(["id", "label"]);
    expect(dataset.truncated).toBe(false);
  });
});
