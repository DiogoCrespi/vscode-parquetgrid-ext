import {
  FileMetaData,
  LogicalType,
  SchemaElement,
  SchemaTree,
  parquetMetadata,
  parquetReadObjects,
  parquetSchema
} from "hyparquet";
import { compressors } from "hyparquet-compressors";
import {
  CellValue,
  ParquetColumnMeta,
  ParquetDataset,
  ParquetFileMetadata,
  ParquetSchemaNode,
  RowGroupSummary
} from "./types";

const MAX_HEX_PREVIEW_BYTES = 512;

export function toArrayBuffer(input: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (input instanceof ArrayBuffer) {
    return input;
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy.buffer;
}

function toSafeNumber(val: bigint | number | undefined): number {
  if (val === undefined) {
    return 0;
  }
  if (typeof val === "number") {
    return val;
  }
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

function formatLogicalTypeObject(lt: LogicalType): string {
  switch (lt.type) {
    case "DECIMAL":
      return `DECIMAL(${lt.precision}, ${lt.scale})`;
    case "TIMESTAMP":
      return `TIMESTAMP(${lt.unit}${lt.isAdjustedToUTC ? ", UTC" : ""})`;
    case "TIME":
      return `TIME(${lt.unit}${lt.isAdjustedToUTC ? ", UTC" : ""})`;
    case "INTEGER":
      return `${lt.isSigned ? "INT" : "UINT"}${lt.bitWidth}`;
    case "GEOMETRY":
      return lt.crs ? `GEOMETRY(${lt.crs})` : "GEOMETRY";
    case "GEOGRAPHY":
      return lt.crs ? `GEOGRAPHY(${lt.crs})` : "GEOGRAPHY";
    default:
      return lt.type;
  }
}

function describeElementLogicalType(el: SchemaElement): string {
  if (el.logical_type) {
    return formatLogicalTypeObject(el.logical_type);
  }
  if (el.converted_type) {
    if (
      el.converted_type === "DECIMAL" &&
      el.precision !== undefined
    ) {
      return `DECIMAL(${el.precision}, ${el.scale ?? 0})`;
    }
    return el.converted_type;
  }
  if (el.num_children && el.num_children > 0) {
    return "STRUCT";
  }
  return "";
}

function detectNestedKind(
  node: SchemaTree
): "struct" | "list" | "map" | undefined {
  const el = node.element;
  const lt = el.logical_type?.type;
  const ct = el.converted_type;
  if (lt === "LIST" || ct === "LIST" || el.repetition_type === "REPEATED") {
    return "list";
  }
  if (lt === "MAP" || ct === "MAP" || ct === "MAP_KEY_VALUE") {
    return "map";
  }
  if (node.children.length > 0 || (el.num_children && el.num_children > 0)) {
    return "struct";
  }
  return undefined;
}

function buildSchemaNodes(nodes: SchemaTree[]): ParquetSchemaNode[] {
  return nodes.map((tree) => {
    const el = tree.element;
    const logicalType = describeElementLogicalType(el);
    const out: ParquetSchemaNode = {
      name: el.name,
      path: tree.path.join("."),
      physicalType: el.type,
      logicalType: logicalType || undefined,
      convertedType: el.converted_type,
      repetitionType: el.repetition_type,
      numChildren: el.num_children,
      scale: el.scale,
      precision: el.precision,
      typeLength: el.type_length
    };
    if (tree.children.length > 0) {
      out.children = buildSchemaNodes(tree.children);
    }
    return out;
  });
}

function buildColumnMeta(node: SchemaTree): ParquetColumnMeta {
  const el = node.element;
  const nestedKind = detectNestedKind(node);
  const isNested = nestedKind !== undefined;
  const logicalType = describeElementLogicalType(el);
  const physicalType = el.type ?? (isNested ? nestedKind.toUpperCase() : "UNKNOWN");

  const upperLogical = logicalType.toUpperCase();
  const isBinary =
    !isNested &&
    (physicalType === "BYTE_ARRAY" || physicalType === "FIXED_LEN_BYTE_ARRAY") &&
    upperLogical !== "STRING" &&
    upperLogical !== "UTF8" &&
    upperLogical !== "JSON" &&
    upperLogical !== "UUID" &&
    upperLogical !== "ENUM" &&
    !upperLogical.startsWith("DECIMAL");

  let displayType = logicalType || physicalType;
  if (isNested) {
    displayType = nestedKind.toUpperCase();
  } else if (upperLogical === "STRING" || upperLogical === "UTF8") {
    displayType = "STRING";
  } else if (!logicalType && isBinary) {
    displayType =
      physicalType === "FIXED_LEN_BYTE_ARRAY" && el.type_length
        ? `FIXED_BINARY(${el.type_length})`
        : "BINARY";
  }

  const precision =
    el.logical_type?.type === "DECIMAL"
      ? el.logical_type.precision
      : el.precision;
  const scale =
    el.logical_type?.type === "DECIMAL" ? el.logical_type.scale : el.scale;

  return {
    name: el.name,
    physicalType,
    logicalType,
    displayType,
    repetitionType: el.repetition_type ?? "OPTIONAL",
    isNested,
    nestedKind,
    isBinary,
    nullable: el.repetition_type !== "REQUIRED",
    precision,
    scale
  };
}

function bytesToHex(bytes: Uint8Array): string {
  const limit = Math.min(bytes.length, MAX_HEX_PREVIEW_BYTES);
  let hex = "0x";
  for (let i = 0; i < limit; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  if (bytes.length > MAX_HEX_PREVIEW_BYTES) {
    hex += `... (${bytes.length} bytes)`;
  }
  return hex;
}

function normalizeForJson(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "bigint") {
    if (
      value >= BigInt(Number.MIN_SAFE_INTEGER) &&
      value <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      return Number(value);
    }
    return value.toString();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "boolean" || typeof value === "string") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (value instanceof Uint8Array) {
    return bytesToHex(value);
  }
  if (value instanceof ArrayBuffer) {
    return bytesToHex(new Uint8Array(value));
  }
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView;
    return bytesToHex(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item) => normalizeForJson(item, seen));
      }
      if (value instanceof Set) {
        return Array.from(value, (item) => normalizeForJson(item, seen));
      }
      if (value instanceof Map) {
        const obj: Record<string, unknown> = {};
        for (const [k, v] of value.entries()) {
          obj[String(k)] = normalizeForJson(v, seen);
        }
        return obj;
      }
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = normalizeForJson(v, seen);
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }
  return String(value);
}

export function safeJsonStringify(value: unknown, space?: number): string {
  const normalized = normalizeForJson(value, new WeakSet<object>());
  return JSON.stringify(normalized, null, space);
}

export function serializeCellValue(
  value: unknown,
  colMeta?: ParquetColumnMeta
): CellValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "bigint") {
    if (
      value >= BigInt(Number.MIN_SAFE_INTEGER) &&
      value <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      return Number(value);
    }
    return value.toString();
  }
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (value instanceof Uint8Array) {
    if (
      !colMeta?.isBinary &&
      (colMeta?.displayType === "STRING" ||
        colMeta?.logicalType.toUpperCase() === "UTF8" ||
        colMeta?.logicalType.toUpperCase() === "STRING")
    ) {
      return new TextDecoder("utf-8", { fatal: false }).decode(value);
    }
    return bytesToHex(value);
  }
  if (value instanceof ArrayBuffer) {
    return bytesToHex(new Uint8Array(value));
  }
  if (ArrayBuffer.isView(value)) {
    // TypedArrays like Int32Array/Float64Array inside nested LIST columns
    if (
      !(value instanceof DataView) &&
      colMeta?.isNested &&
      typeof (value as unknown as Iterable<unknown>)[Symbol.iterator] === "function"
    ) {
      return safeJsonStringify(Array.from(value as unknown as Iterable<unknown>));
    }
    const view = value as ArrayBufferView;
    return bytesToHex(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  }
  if (typeof value === "object") {
    return safeJsonStringify(value);
  }
  return String(value);
}

function extractFileMetadata(
  fileName: string,
  fileSizeBytes: number,
  meta: FileMetaData,
  schemaRoot: SchemaTree
): ParquetFileMetadata {
  const codecSet = new Set<string>();
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;

  const rowGroups: RowGroupSummary[] = meta.row_groups.map((rg, index) => {
    const rgCodecs = new Set<string>();
    let rgCompressed = 0;
    let rgUncompressed = 0;

    for (const col of rg.columns) {
      const md = col.meta_data;
      if (md) {
        if (md.codec) {
          rgCodecs.add(md.codec);
          codecSet.add(md.codec);
        }
        rgCompressed += toSafeNumber(md.total_compressed_size);
        rgUncompressed += toSafeNumber(md.total_uncompressed_size);
      }
    }

    const fallbackTotalByteSize = toSafeNumber(rg.total_byte_size);
    const uncompressed = rgUncompressed > 0 ? rgUncompressed : fallbackTotalByteSize;
    const compressed =
      rgCompressed > 0
        ? rgCompressed
        : toSafeNumber(rg.total_compressed_size) || uncompressed;

    totalCompressedBytes += compressed;
    totalUncompressedBytes += uncompressed;

    return {
      index,
      numRows: toSafeNumber(rg.num_rows),
      totalByteSize: uncompressed,
      compressedSize: compressed,
      codecs: Array.from(rgCodecs),
      numColumns: rg.columns.length
    };
  });

  const compressionRatio =
    totalCompressedBytes > 0 && totalUncompressedBytes > 0
      ? Number((totalUncompressedBytes / totalCompressedBytes).toFixed(2))
      : null;

  const keyValueMetadata = (meta.key_value_metadata ?? []).map((kv) => ({
    key: kv.key,
    value: kv.value ?? ""
  }));

  return {
    fileName,
    fileSizeBytes,
    version: meta.version,
    createdBy: meta.created_by,
    numRows: toSafeNumber(meta.num_rows),
    numRowGroups: meta.row_groups.length,
    totalCompressedBytes,
    totalUncompressedBytes,
    compressionRatio,
    codecs: Array.from(codecSet),
    keyValueMetadata,
    schemaTree: buildSchemaNodes(schemaRoot.children),
    rowGroups
  };
}

/**
 * Pure-JS Apache Parquet loader using hyparquet + hyparquet-compressors.
 * Reads metadata, schema tree, row groups, and up to `maxRows` rows (null = unlimited).
 */
export async function loadParquetFromBytes(
  fileName: string,
  bytes: Uint8Array | ArrayBuffer,
  maxRows: number | null
): Promise<ParquetDataset> {
  const arrayBuffer = toArrayBuffer(bytes);
  if (arrayBuffer.byteLength < 12) {
    throw new Error(
      "File is too small to be a valid Apache Parquet file (missing PAR1 header/footer)."
    );
  }

  const meta = parquetMetadata(arrayBuffer);
  const schemaRoot = parquetSchema(meta);
  const topLevelNodes = schemaRoot.children;

  const columns = topLevelNodes.map(buildColumnMeta);
  const headers = columns.map((c) => c.name);
  const metadata = extractFileMetadata(
    fileName,
    arrayBuffer.byteLength,
    meta,
    schemaRoot
  );

  const totalRowCount = metadata.numRows;
  const rowsToRead =
    maxRows !== null ? Math.min(totalRowCount, Math.max(0, maxRows)) : totalRowCount;
  const truncated = maxRows !== null && totalRowCount > maxRows;

  let rows: CellValue[][] = [];
  if (rowsToRead > 0 && headers.length > 0) {
    const rawObjects = await parquetReadObjects({
      file: arrayBuffer,
      metadata: meta,
      compressors,
      utf8: false,
      rowStart: 0,
      rowEnd: rowsToRead
    });

    rows = rawObjects.map((obj) =>
      headers.map((header, colIdx) =>
        serializeCellValue(obj[header], columns[colIdx])
      )
    );
  }

  return {
    fileName,
    metadata,
    headers,
    columns,
    rows,
    totalRowCount,
    truncated
  };
}
