export type CellValue = string | number | boolean | null;

export type InferredType =
  | "integer"
  | "float"
  | "boolean"
  | "date"
  | "json"
  | "binary"
  | "string"
  | "empty";

export interface ParquetSchemaNode {
  name: string;
  path: string;
  physicalType?: string;
  logicalType?: string;
  convertedType?: string;
  repetitionType?: string;
  numChildren?: number;
  scale?: number;
  precision?: number;
  typeLength?: number;
  children?: ParquetSchemaNode[];
}

export interface RowGroupSummary {
  index: number;
  numRows: number;
  totalByteSize: number;
  compressedSize: number;
  codecs: string[];
  numColumns: number;
}

export interface ParquetColumnMeta {
  name: string;
  physicalType: string;
  logicalType: string;
  displayType: string;
  repetitionType: string;
  isNested: boolean;
  nestedKind?: "struct" | "list" | "map";
  isBinary: boolean;
  nullable: boolean;
  precision?: number;
  scale?: number;
}

export interface ParquetFileMetadata {
  fileName: string;
  fileSizeBytes: number;
  version: number;
  createdBy?: string;
  numRows: number;
  numRowGroups: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  compressionRatio: number | null;
  codecs: string[];
  keyValueMetadata: Array<{ key: string; value: string }>;
  schemaTree: ParquetSchemaNode[];
  rowGroups: RowGroupSummary[];
}

export interface ParquetDataset {
  fileName: string;
  metadata: ParquetFileMetadata;
  headers: string[];
  columns: ParquetColumnMeta[];
  rows: CellValue[][];
  totalRowCount: number;
  truncated: boolean;
}

export interface ColumnStats {
  name: string;
  index: number;
  inferredType: InferredType;
  parquetType: string;
  physicalType: string;
  isNested: boolean;
  nonNullCount: number;
  nullCount: number;
  nullable: boolean;
  distinctCount: number;
  min?: number;
  max?: number;
  avg?: number;
  sampleValues: string[];
}

export type FilterOperator =
  | "contains"
  | "not_contains"
  | "equals"
  | "not_equals"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "is_empty"
  | "not_empty";

export interface FilterRule {
  columnIndex: number;
  operator: FilterOperator;
  value: string;
}

export interface FilterQuery {
  search: string;
  quickColumnIndex: number | null;
  quickValue: string;
  advancedMode: "AND" | "OR";
  rules: FilterRule[];
  sortColumn: number | null;
  sortDirection: "asc" | "desc" | null;
}

export type LicenseTier = "free" | "pro";

export interface LicenseStatus {
  tier: LicenseTier;
  active: boolean;
  email?: string;
  licenseKeyMasked?: string;
  activatedAt?: number;
  lastVerifiedAt?: number;
  cached?: boolean;
  offlineGrace?: boolean;
  graceExpiresAt?: number;
  revoked?: boolean;
  expiredOfflineGrace?: boolean;
  reason?: string;
}

export function isCellEmpty(value: CellValue | undefined): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === "string") {
    return value.trim().length === 0;
  }
  return false;
}

export function cellToDisplayString(value: CellValue | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIdx]}`;
}
