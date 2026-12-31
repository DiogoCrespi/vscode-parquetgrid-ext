import { applyFilterAndSort } from "../core/filters";
import { computeColumnStats } from "../core/stats";
import {
  CellValue,
  FilterOperator,
  FilterQuery,
  LicenseStatus,
  ParquetDataset,
  ParquetSchemaNode,
  cellToDisplayString,
  formatBytes,
  isCellEmpty
} from "../core/types";

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

type CodeKind = "sql" | "ts" | "pydantic" | "polars";
type DrawerMode = "none" | "stats" | "schema";
type SchemaTab = "tree" | "rowGroups" | "fileInfo";

interface CodeModalState {
  kind: CodeKind;
  title: string;
  code: string;
  identifier: string;
  suggestedFileName: string;
}

interface CellModalState {
  rowNum: number;
  columnName: string;
  parquetType: string;
  rawValue: string;
  prettyJson: string | null;
  jsonSummary: string | null;
}

interface AppState {
  dataset: ParquetDataset | null;
  license: LicenseStatus;
  freeRowLimit: number;
  checkoutUrl: string;
  query: FilterQuery;
  page: number;
  pageSize: number;
  drawer: DrawerMode;
  schemaTab: SchemaTab;
  showAdvancedFilters: boolean;
  selectedCell: { rowIdx: number; colIdx: number; value: string } | null;
  cellModal: CellModalState | null;
  codeModal: CodeModalState | null;
  proModalFeature: string | null;
  errorMessage: string | null;
}

const state: AppState = {
  dataset: null,
  license: { tier: "free", active: false },
  freeRowLimit: 500,
  checkoutUrl: "",
  query: {
    search: "",
    quickColumnIndex: null,
    quickValue: "",
    advancedMode: "AND",
    rules: [],
    sortColumn: null,
    sortDirection: null
  },
  page: 1,
  pageSize: 100,
  drawer: "none",
  schemaTab: "tree",
  showAdvancedFilters: false,
  selectedCell: null,
  cellModal: null,
  codeModal: null,
  proModalFeature: null,
  errorMessage: null
};

const OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "not equals" },
  { value: "gt", label: ">" },
  { value: "gte", label: ">=" },
  { value: "lt", label: "<" },
  { value: "lte", label: "<=" },
  { value: "is_empty", label: "is empty" },
  { value: "not_empty", label: "is not empty" }
];

const ICONS = {
  filter: `<svg class="icon" viewBox="0 0 24 24"><path d="M3 5h18l-7 8v6l-4-2v-4L3 5z"/></svg>`,
  stats: `<svg class="icon" viewBox="0 0 24 24"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>`,
  schema: `<svg class="icon" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="6" rx="1"/><rect x="14" y="3" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/><path d="M6.5 9v9h7.5"/><path d="M10 6h4"/></svg>`,
  code: `<svg class="icon" viewBox="0 0 24 24"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>`,
  download: `<svg class="icon" viewBox="0 0 24 24"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/></svg>`,
  refresh: `<svg class="icon" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`,
  sortAsc: `<svg class="icon" viewBox="0 0 24 24"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>`,
  sortDesc: `<svg class="icon" viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M18 13l-6 6-6-6"/></svg>`,
  close: `<svg class="icon" viewBox="0 0 24 24"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>`,
  copy: `<svg class="icon" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  key: `<svg class="icon" viewBox="0 0 24 24"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5L19 11"/></svg>`,
  inspect: `<svg class="icon" viewBox="0 0 24 24"><path d="M8 4H6a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2"/></svg>`
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isPro(): boolean {
  return state.license.active && state.license.tier === "pro";
}

function getFilteredRows(dataset: ParquetDataset): CellValue[][] {
  return applyFilterAndSort(dataset.rows, state.query, isPro());
}

function tryFormatJson(raw: string): { pretty: string; summary: string } | null {
  const trimmed = raw.trim();
  if (
    !(trimmed.startsWith("{") && trimmed.endsWith("}")) &&
    !(trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const pretty = JSON.stringify(parsed, null, 2);
    if (Array.isArray(parsed)) {
      return { pretty, summary: `JSON Array (${parsed.length} items)` };
    }
    if (parsed && typeof parsed === "object") {
      const keys = Object.keys(parsed as Record<string, unknown>);
      return { pretty, summary: `JSON Object (${keys.length} keys)` };
    }
    return { pretty, summary: "JSON Value" };
  } catch {
    return null;
  }
}

function openCellInspector(
  dataset: ParquetDataset,
  rowNum: number,
  colIdx: number,
  rawValue: string
): void {
  const colName = dataset.headers[colIdx] ?? `col_${colIdx + 1}`;
  const parquetType = dataset.columns[colIdx]?.displayType || "UNKNOWN";
  const parsed = tryFormatJson(rawValue);
  state.cellModal = {
    rowNum,
    columnName: colName,
    parquetType,
    rawValue,
    prettyJson: parsed?.pretty ?? null,
    jsonSummary: parsed?.summary ?? null
  };
  render();
}

function triggerGenerate(kind: CodeKind, customIdentifier?: string): void {
  const dataset = state.dataset;
  if (!dataset) return;
  if ((kind === "ts" || kind === "pydantic" || kind === "polars") && !isPro()) {
    state.proModalFeature =
      kind === "ts"
        ? "TypeScript Interface Generator"
        : kind === "pydantic"
          ? "Python Pydantic v2 Model Generator"
          : "Python Polars & DuckDB Snippet Generator";
    render();
    return;
  }
  const filteredRows = getFilteredRows(dataset);
  vscode.postMessage({
    type: "generateCode",
    kind,
    identifier: customIdentifier,
    headers: dataset.headers,
    rows: filteredRows
  });
}

function triggerExport(format: "csv" | "jsonl" | "xlsx"): void {
  const dataset = state.dataset;
  if (!dataset) return;
  if (format === "xlsx" && !isPro()) {
    state.proModalFeature = "Excel (.xlsx) Export";
    render();
    return;
  }
  const filteredRows = getFilteredRows(dataset);
  vscode.postMessage({
    type: "exportFile",
    format,
    headers: dataset.headers,
    rows: filteredRows
  });
}

function renderSchemaTree(nodes: ParquetSchemaNode[]): string {
  if (nodes.length === 0) {
    return `<div class="meta-text">No schema fields found.</div>`;
  }
  return nodes
    .map((node) => {
      const typeLabel = node.logicalType || node.physicalType || "GROUP";
      const physicalExtra =
        node.logicalType && node.physicalType && node.logicalType !== node.physicalType
          ? `<span class="meta-text" title="Physical type">${escapeHtml(node.physicalType)}</span>`
          : "";
      const repLabel = node.repetitionType ? node.repetitionType.toLowerCase() : "";
      const childrenHtml =
        node.children && node.children.length > 0
          ? `<div class="schema-children">${renderSchemaTree(node.children)}</div>`
          : "";
      return `
        <div class="schema-node">
          <div class="schema-node-row">
            <span class="schema-node-name" title="${escapeHtml(node.path)}">${escapeHtml(node.name)}</span>
            <span class="schema-node-meta">
              ${physicalExtra}
              <span class="type-chip">${escapeHtml(typeLabel)}</span>
              ${repLabel ? `<span class="meta-text">${escapeHtml(repLabel)}</span>` : ""}
            </span>
          </div>
          ${childrenHtml}
        </div>
      `;
    })
    .join("");
}

function renderSideDrawer(dataset: ParquetDataset, stats: ReturnType<typeof computeColumnStats>): string {
  if (state.drawer === "none") {
    return "";
  }

  if (state.drawer === "stats") {
    return `
      <aside class="side-drawer" aria-label="Column Profiler">
        <div class="drawer-header">
          <span>Column Profiler (${stats.length})</span>
          <button class="btn btn-sm" id="btn-close-drawer" title="Close panel">${ICONS.close}</button>
        </div>
        <div class="drawer-body">
          ${stats
            .map((col) => {
              const total = col.nonNullCount + col.nullCount;
              const nullPct =
                total > 0 ? ((col.nullCount / total) * 100).toFixed(1) : "0.0";
              const numericRows =
                col.min !== undefined &&
                col.max !== undefined &&
                col.avg !== undefined
                  ? `<div>Min: <strong>${col.min}</strong></div>
                     <div>Max: <strong>${col.max}</strong></div>
                     <div>Avg: <strong>${col.avg}</strong></div>`
                  : "";
              return `
                <div class="stat-item">
                  <div class="stat-item-head">
                    <span class="stat-col-name" title="${escapeHtml(col.name)}">${escapeHtml(col.name)}</span>
                    <span class="type-chip" title="${escapeHtml(col.physicalType || col.parquetType)}">${escapeHtml(col.parquetType)}</span>
                  </div>
                  <div class="stat-metrics">
                    <div>Filled: <strong>${col.nonNullCount.toLocaleString()}</strong></div>
                    <div>Nulls: <strong>${col.nullCount.toLocaleString()} (${nullPct}%)</strong></div>
                    <div>Distinct: <strong>${col.distinctCount.toLocaleString()}</strong></div>
                    ${numericRows}
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      </aside>
    `;
  }

  const meta = dataset.metadata;
  let tabContent = "";

  if (state.schemaTab === "tree") {
    tabContent = renderSchemaTree(meta.schemaTree);
  } else if (state.schemaTab === "rowGroups") {
    tabContent =
      meta.rowGroups.length === 0
        ? `<div class="meta-text">No row groups present in this Parquet file.</div>`
        : meta.rowGroups
            .map((rg) => {
              const ratio =
                rg.compressedSize > 0 && rg.totalByteSize > 0
                  ? `${(rg.totalByteSize / rg.compressedSize).toFixed(2)}x`
                  : "—";
              return `
                <div class="stat-item">
                  <div class="stat-item-head">
                    <span class="stat-col-name">Row Group #${rg.index}</span>
                    <span class="type-chip">${escapeHtml(rg.codecs.join(", ") || "UNCOMPRESSED")}</span>
                  </div>
                  <div class="stat-metrics">
                    <div>Rows: <strong>${rg.numRows.toLocaleString()}</strong></div>
                    <div>Columns: <strong>${rg.numColumns}</strong></div>
                    <div>Compressed: <strong>${formatBytes(rg.compressedSize)}</strong></div>
                    <div>Uncompressed: <strong>${formatBytes(rg.totalByteSize)}</strong></div>
                    <div>Ratio: <strong>${ratio}</strong></div>
                  </div>
                </div>
              `;
            })
            .join("");
  } else {
    const kvHtml =
      meta.keyValueMetadata.length === 0
        ? `<div class="meta-text">No key-value metadata embedded in file footer.</div>`
        : meta.keyValueMetadata
            .map(
              (kv) => `
              <div class="kv-item">
                <span class="kv-key">${escapeHtml(kv.key)}</span>
                <pre class="kv-val">${escapeHtml(kv.value || "(empty)")}</pre>
              </div>
            `
            )
            .join("");

    tabContent = `
      <dl class="info-dl">
        <dt>Format Version</dt><dd>Parquet v${meta.version}</dd>
        <dt>File Size</dt><dd>${formatBytes(meta.fileSizeBytes)}</dd>
        <dt>Total Rows</dt><dd>${meta.numRows.toLocaleString()}</dd>
        <dt>Row Groups</dt><dd>${meta.numRowGroups.toLocaleString()}</dd>
        <dt>Compressed</dt><dd>${formatBytes(meta.totalCompressedBytes)}</dd>
        <dt>Uncompressed</dt><dd>${formatBytes(meta.totalUncompressedBytes)}</dd>
        <dt>Compression Ratio</dt><dd>${meta.compressionRatio ? `${meta.compressionRatio}x` : "—"}</dd>
        <dt>Codecs</dt><dd>${escapeHtml(meta.codecs.join(", ") || "UNCOMPRESSED")}</dd>
        <dt>Created By</dt><dd>${escapeHtml(meta.createdBy || "—")}</dd>
      </dl>
      <div style="margin-top:6px; font-weight:600; font-size:12px;">Key-Value Metadata (${meta.keyValueMetadata.length})</div>
      ${kvHtml}
    `;
  }

  return `
    <aside class="side-drawer" aria-label="Schema and Row Groups">
      <div class="drawer-header">
        <span>Schema &amp; Metadata</span>
        <button class="btn btn-sm" id="btn-close-drawer" title="Close panel">${ICONS.close}</button>
      </div>
      <div class="drawer-tabs" role="tablist">
        <button class="drawer-tab ${state.schemaTab === "tree" ? "active" : ""}" data-schema-tab="tree">Schema (${dataset.columns.length})</button>
        <button class="drawer-tab ${state.schemaTab === "rowGroups" ? "active" : ""}" data-schema-tab="rowGroups">Row Groups (${meta.numRowGroups})</button>
        <button class="drawer-tab ${state.schemaTab === "fileInfo" ? "active" : ""}" data-schema-tab="fileInfo">File Info</button>
      </div>
      <div class="drawer-body">${tabContent}</div>
    </aside>
  `;
}

function render(): void {
  const app = document.getElementById("app");
  if (!app) return;

  if (state.errorMessage) {
    app.innerHTML = `
      <div class="empty-state">
        <strong>Unable to open Parquet file in ParquetGrid</strong>
        <span>${escapeHtml(state.errorMessage)}</span>
        <button class="btn" id="btn-retry">${ICONS.refresh} Retry</button>
      </div>
    `;
    document.getElementById("btn-retry")?.addEventListener("click", () => {
      state.errorMessage = null;
      vscode.postMessage({ type: "reload" });
    });
    return;
  }

  const dataset = state.dataset;
  if (!dataset) {
    app.innerHTML = `<div class="empty-state">Reading Apache Parquet file...</div>`;
    return;
  }

  const filteredRows = getFilteredRows(dataset);
  const stats = computeColumnStats(dataset.headers, filteredRows, dataset.columns);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / state.pageSize));
  if (state.page > totalPages) {
    state.page = totalPages;
  }
  const startIdx = (state.page - 1) * state.pageSize;
  const pageRows = filteredRows.slice(startIdx, startIdx + state.pageSize);

  const meta = dataset.metadata;
  const codecsLabel = meta.codecs.length > 0 ? meta.codecs.join(" / ") : "UNCOMPRESSED";
  const tierLabel = isPro()
    ? state.license.offlineGrace
      ? "Pro (Offline)"
      : "Pro"
    : "Free";
  const proTag = isPro() ? "" : `<span class="pro-tag">PRO</span>`;

  const rowSummary =
    filteredRows.length === dataset.rows.length
      ? `${dataset.rows.length.toLocaleString()} rows${dataset.truncated ? ` of ${dataset.totalRowCount.toLocaleString()}` : ""}`
      : `${filteredRows.length.toLocaleString()} / ${dataset.rows.length.toLocaleString()} rows`;

  const sizeSummary = `${formatBytes(meta.fileSizeBytes)}${meta.compressionRatio ? ` (${meta.compressionRatio}x)` : ""}`;

  const limitBannerHtml = dataset.truncated
    ? `<div class="limit-banner">
        <span>Showing the first <strong>${state.freeRowLimit.toLocaleString()}</strong> of <strong>${dataset.totalRowCount.toLocaleString()}</strong> rows in the Free tier. Unlock unlimited rows, Excel (.xlsx) export, TypeScript / Pydantic v2 / Polars / DuckDB generators, and multi-column filters with ParquetGrid Pro.</span>
        <div class="limit-banner-actions">
          <button class="btn btn-sm" id="btn-banner-activate">${ICONS.key} Activate Key</button>
          <button class="btn btn-sm btn-primary" id="btn-banner-buy">Get ParquetGrid Pro</button>
        </div>
      </div>`
    : "";

  const advancedPanelHtml = state.showAdvancedFilters
    ? `<div class="advanced-panel">
        <div class="advanced-header">
          <div class="toolbar-group">
            <strong>Multi-Column Filter</strong>
            <select id="select-adv-mode" class="select">
              <option value="AND" ${state.query.advancedMode === "AND" ? "selected" : ""}>Match ALL rules (AND)</option>
              <option value="OR" ${state.query.advancedMode === "OR" ? "selected" : ""}>Match ANY rule (OR)</option>
            </select>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-sm" id="btn-add-rule">+ Add Rule</button>
            ${
              state.query.rules.length > 0
                ? `<button class="btn btn-sm" id="btn-clear-rules">Clear Rules</button>`
                : ""
            }
          </div>
        </div>
        ${
          state.query.rules.length === 0
            ? `<div class="meta-text">No rules yet. Click "+ Add Rule" to combine conditions across columns.</div>`
            : state.query.rules
                .map(
                  (rule, idx) => `
                  <div class="rule-row" data-rule-idx="${idx}">
                    <select class="select rule-col" data-rule-idx="${idx}">
                      ${dataset.headers
                        .map(
                          (h, cIdx) =>
                            `<option value="${cIdx}" ${rule.columnIndex === cIdx ? "selected" : ""}>${escapeHtml(h)}</option>`
                        )
                        .join("")}
                    </select>
                    <select class="select rule-op" data-rule-idx="${idx}">
                      ${OPERATORS.map(
                        (op) =>
                          `<option value="${op.value}" ${rule.operator === op.value ? "selected" : ""}>${escapeHtml(op.label)}</option>`
                      ).join("")}
                    </select>
                    ${
                      rule.operator === "is_empty" || rule.operator === "not_empty"
                        ? ""
                        : `<input class="input rule-val" data-rule-idx="${idx}" type="text" placeholder="Value..." value="${escapeHtml(rule.value)}" />`
                    }
                    <button class="btn btn-sm rule-remove" data-rule-idx="${idx}" title="Remove rule">${ICONS.close}</button>
                  </div>`
                )
                .join("")
        }
      </div>`
    : "";

  const tableHtml =
    dataset.headers.length === 0
      ? `<div class="empty-state">No columns found in this Parquet file.</div>`
      : pageRows.length === 0
        ? `<div class="empty-state">No rows match the current filter criteria.</div>`
        : `<table class="grid">
            <thead>
              <tr>
                <th class="row-num-col">#</th>
                ${dataset.headers
                  .map((header, colIdx) => {
                    const colMeta = dataset.columns[colIdx];
                    const isSorted = state.query.sortColumn === colIdx;
                    const sortIcon =
                      isSorted && state.query.sortDirection === "asc"
                        ? ICONS.sortAsc
                        : isSorted && state.query.sortDirection === "desc"
                          ? ICONS.sortDesc
                          : "";
                    const badge = colMeta?.displayType || stats[colIdx]?.parquetType || "ANY";
                    return `<th data-sort-col="${colIdx}" title="Click to sort by ${escapeHtml(header)} (${escapeHtml(badge)})">
                      <span class="th-inner">
                        <span>${escapeHtml(header)}</span>
                        <span class="type-chip">${escapeHtml(badge)}</span>
                        ${sortIcon}
                      </span>
                    </th>`;
                  })
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${pageRows
                .map((row, rOffset) => {
                  const rowNum = startIdx + rOffset + 1;
                  return `<tr>
                    <td class="row-num-cell">${rowNum}</td>
                    ${dataset.headers
                      .map((_, colIdx) => {
                        const val = row[colIdx];
                        const empty = isCellEmpty(val);
                        const display = empty ? "null" : cellToDisplayString(val);
                        const colMeta = dataset.columns[colIdx];
                        const colType = stats[colIdx]?.inferredType;
                        const isNum =
                          !empty &&
                          !colMeta?.isNested &&
                          (colType === "integer" || colType === "float");
                        const isNestedOrJson =
                          !empty && (Boolean(colMeta?.isNested) || colType === "json");
                        const selected =
                          state.selectedCell &&
                          state.selectedCell.rowIdx === rowNum &&
                          state.selectedCell.colIdx === colIdx;
                        const classes = [
                          empty ? "cell-null" : "",
                          isNum ? "cell-num" : "",
                          isNestedOrJson ? "cell-json" : "",
                          selected ? "cell-selected" : ""
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return `<td class="${classes}" data-row="${rowNum}" data-col="${colIdx}" title="${escapeHtml(empty ? "" : display)}">${escapeHtml(display)}</td>`;
                      })
                      .join("")}
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>`;

  const codeIdentLabel =
    state.codeModal?.kind === "sql"
      ? "Table name:"
      : state.codeModal?.kind === "polars"
        ? "Parquet path:"
        : "Type / Model name:";

  const codeModalHtml = state.codeModal
    ? `<div class="modal-backdrop" id="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-header">
            <span>${escapeHtml(state.codeModal.title)}</span>
            <button class="btn btn-sm" id="btn-close-modal">${ICONS.close}</button>
          </div>
          <div class="modal-body">
            <div class="toolbar-group">
              <label for="input-code-ident" class="meta-text">${codeIdentLabel}</label>
              <input id="input-code-ident" class="input" type="text" value="${escapeHtml(state.codeModal.identifier)}" />
              <button class="btn btn-sm" id="btn-regen-code">Update</button>
            </div>
            <pre class="code-preview"><code>${escapeHtml(state.codeModal.code)}</code></pre>
          </div>
          <div class="modal-footer">
            <button class="btn" id="btn-save-code">${ICONS.download} Save File</button>
            <button class="btn btn-primary" id="btn-copy-code">${ICONS.copy} Copy to Clipboard</button>
          </div>
        </div>
      </div>`
    : "";

  const cellModalHtml = state.cellModal
    ? `<div class="modal-backdrop" id="cell-modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-header">
            <span>Cell Inspector — R${state.cellModal.rowNum} · ${escapeHtml(state.cellModal.columnName)} <span class="type-chip">${escapeHtml(state.cellModal.parquetType)}</span></span>
            <button class="btn btn-sm" id="btn-close-cell-modal">${ICONS.close}</button>
          </div>
          <div class="modal-body">
            <div class="meta-text">${escapeHtml(state.cellModal.jsonSummary || `Raw text (${state.cellModal.rawValue.length.toLocaleString()} chars)`)}</div>
            <pre class="code-preview ${state.cellModal.prettyJson ? "" : "code-preview-wrap"}"><code>${escapeHtml(state.cellModal.prettyJson ?? (state.cellModal.rawValue || "(empty)"))}</code></pre>
          </div>
          <div class="modal-footer">
            <button class="btn" id="btn-copy-cell-raw">${ICONS.copy} Copy Raw</button>
            ${
              state.cellModal.prettyJson
                ? `<button class="btn btn-primary" id="btn-copy-cell-pretty">${ICONS.copy} Copy Formatted JSON</button>`
                : ""
            }
          </div>
        </div>
      </div>`
    : "";

  const proModalHtml = state.proModalFeature
    ? `<div class="modal-backdrop" id="pro-modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" style="max-width: 500px;">
          <div class="modal-header">
            <span>Unlock ${escapeHtml(state.proModalFeature)}</span>
            <button class="btn btn-sm" id="btn-close-pro-modal">${ICONS.close}</button>
          </div>
          <div class="modal-body">
            <p style="margin:0;">
              <strong>ParquetGrid Pro</strong> is a one-time lifetime license — 100% local pure-JS Parquet engine with zero Python/DuckDB setup and zero cloud uploads.
            </p>
            <ul class="pro-list">
              <li>Unlimited rows (Free tier previews up to ${state.freeRowLimit.toLocaleString()} rows)</li>
              <li>Native Excel (<code>.xlsx</code>) export of filtered views</li>
              <li>TypeScript <code>interface</code> generator</li>
              <li>Python <strong>Pydantic v2</strong> <code>BaseModel</code> generator</li>
              <li>Python <strong>Polars &amp; DuckDB</strong> read + schema snippet generator</li>
              <li>Advanced multi-column AND / OR filter builder</li>
            </ul>
          </div>
          <div class="modal-footer">
            <button class="btn" id="btn-pro-activate">${ICONS.key} Activate License Key</button>
            <button class="btn btn-primary" id="btn-pro-buy">Get ParquetGrid Pro</button>
          </div>
        </div>
      </div>`
    : "";

  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-left">
        <span class="file-title" title="${escapeHtml(dataset.fileName)}">${escapeHtml(dataset.fileName)}</span>
        <span class="meta-pill meta-pill-brand">PARQUET</span>
        <span class="meta-pill">${escapeHtml(codecsLabel)}</span>
        <span class="meta-text">${rowSummary} · ${dataset.headers.length} cols · ${meta.numRowGroups} rg · ${sizeSummary}</span>
      </div>
      <div class="topbar-right">
        <span class="meta-pill">${escapeHtml(tierLabel)}</span>
        ${
          isPro()
            ? ""
            : `<button class="btn btn-sm" id="btn-top-activate">${ICONS.key} Activate Pro</button>`
        }
        <button class="btn btn-sm" id="btn-reload" title="Reload from disk">${ICONS.refresh} Reload</button>
      </div>
    </header>
    ${limitBannerHtml}
    <section class="toolbar">
      <div class="toolbar-group">
        <input id="input-search" class="input search-input" type="search" placeholder="Search all columns..." value="${escapeHtml(state.query.search)}" />
        <select id="select-quick-col" class="select" title="Quick column filter">
          <option value="">Column filter...</option>
          ${dataset.headers
            .map(
              (h, idx) =>
                `<option value="${idx}" ${state.query.quickColumnIndex === idx ? "selected" : ""}>${escapeHtml(h)}</option>`
            )
            .join("")}
        </select>
        <input id="input-quick-val" class="input quick-input" type="text" placeholder="Contains..." value="${escapeHtml(state.query.quickValue)}" ${state.query.quickColumnIndex === null ? "disabled" : ""} />
        <button class="btn btn-sm ${state.showAdvancedFilters ? "btn-active" : ""}" id="btn-toggle-adv">
          ${ICONS.filter} Multi-Filter ${proTag}
        </button>
        <button class="btn btn-sm ${state.drawer === "stats" ? "btn-active" : ""}" id="btn-toggle-stats">
          ${ICONS.stats} Profiler
        </button>
        <button class="btn btn-sm ${state.drawer === "schema" ? "btn-active" : ""}" id="btn-toggle-schema">
          ${ICONS.schema} Schema &amp; Row Groups
        </button>
      </div>
      <div class="toolbar-group">
        <button class="btn btn-sm" id="btn-gen-sql" title="Generate SQL CREATE TABLE DDL">${ICONS.code} SQL DDL</button>
        <button class="btn btn-sm" id="btn-gen-ts" title="Generate TypeScript interface (Pro)">${ICONS.code} TS ${proTag}</button>
        <button class="btn btn-sm" id="btn-gen-pydantic" title="Generate Python Pydantic v2 BaseModel (Pro)">${ICONS.code} Pydantic ${proTag}</button>
        <button class="btn btn-sm" id="btn-gen-polars" title="Generate Polars & DuckDB snippet (Pro)">${ICONS.code} Polars/DuckDB ${proTag}</button>
        <button class="btn btn-sm" id="btn-exp-csv">${ICONS.download} CSV</button>
        <button class="btn btn-sm" id="btn-exp-jsonl">${ICONS.download} JSONL</button>
        <button class="btn btn-sm" id="btn-exp-xlsx">${ICONS.download} XLSX ${proTag}</button>
      </div>
    </section>
    ${advancedPanelHtml}
    <main class="workspace">
      <div class="table-container">${tableHtml}</div>
      ${renderSideDrawer(dataset, stats)}
    </main>
    <footer class="statusbar">
      <div class="cell-inspector">
        ${
          state.selectedCell
            ? `<span>R${state.selectedCell.rowIdx} · ${escapeHtml(dataset.headers[state.selectedCell.colIdx] ?? "")}:</span>
               <span class="cell-inspector-val" title="${escapeHtml(state.selectedCell.value)}">${escapeHtml(state.selectedCell.value || "(empty)")}</span>
               <button class="btn btn-sm" id="btn-inspect-cell">${ICONS.inspect} Inspect</button>
               <button class="btn btn-sm" id="btn-copy-cell">${ICONS.copy} Copy</button>`
            : `<span>Click any cell to preview, or double-click to open the JSON / Value Inspector.</span>`
        }
      </div>
      <div class="pagination">
        <select id="select-page-size" class="select" title="Rows per page">
          ${[50, 100, 250, 500]
            .map(
              (sz) =>
                `<option value="${sz}" ${state.pageSize === sz ? "selected" : ""}>${sz} / page</option>`
            )
            .join("")}
        </select>
        <button class="btn btn-sm" id="btn-page-prev" ${state.page <= 1 ? "disabled" : ""}>Prev</button>
        <span>Page ${state.page} / ${totalPages}</span>
        <button class="btn btn-sm" id="btn-page-next" ${state.page >= totalPages ? "disabled" : ""}>Next</button>
      </div>
    </footer>
    ${codeModalHtml}
    ${cellModalHtml}
    ${proModalHtml}
  `;

  bindEvents(dataset, pageRows, startIdx, totalPages);
}

function bindEvents(
  dataset: ParquetDataset,
  pageRows: CellValue[][],
  startIdx: number,
  totalPages: number
): void {
  document.getElementById("btn-reload")?.addEventListener("click", () => {
    vscode.postMessage({ type: "reload" });
  });

  document.getElementById("btn-top-activate")?.addEventListener("click", () => {
    vscode.postMessage({ type: "activateLicense" });
  });

  document.getElementById("btn-banner-activate")?.addEventListener("click", () => {
    vscode.postMessage({ type: "activateLicense" });
  });

  document.getElementById("btn-banner-buy")?.addEventListener("click", () => {
    vscode.postMessage({ type: "openCheckout" });
  });

  const searchInput = document.getElementById("input-search") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    const cursor = searchInput.selectionStart ?? searchInput.value.length;
    state.query.search = searchInput.value;
    state.page = 1;
    render();
    const nextEl = document.getElementById("input-search") as HTMLInputElement | null;
    nextEl?.focus();
    nextEl?.setSelectionRange(cursor, cursor);
  });

  const quickCol = document.getElementById("select-quick-col") as HTMLSelectElement | null;
  quickCol?.addEventListener("change", () => {
    state.query.quickColumnIndex = quickCol.value === "" ? null : Number(quickCol.value);
    if (state.query.quickColumnIndex === null) {
      state.query.quickValue = "";
    }
    state.page = 1;
    render();
  });

  const quickVal = document.getElementById("input-quick-val") as HTMLInputElement | null;
  quickVal?.addEventListener("input", () => {
    const cursor = quickVal.selectionStart ?? quickVal.value.length;
    state.query.quickValue = quickVal.value;
    state.page = 1;
    render();
    const nextEl = document.getElementById("input-quick-val") as HTMLInputElement | null;
    nextEl?.focus();
    nextEl?.setSelectionRange(cursor, cursor);
  });

  document.getElementById("btn-toggle-adv")?.addEventListener("click", () => {
    if (!isPro()) {
      state.proModalFeature = "Advanced Multi-Column Filter";
      render();
      return;
    }
    state.showAdvancedFilters = !state.showAdvancedFilters;
    if (
      state.showAdvancedFilters &&
      state.query.rules.length === 0 &&
      dataset.headers.length > 0
    ) {
      state.query.rules.push({ columnIndex: 0, operator: "contains", value: "" });
    }
    render();
  });

  document.getElementById("select-adv-mode")?.addEventListener("change", (ev) => {
    const el = ev.target as HTMLSelectElement;
    state.query.advancedMode = el.value === "OR" ? "OR" : "AND";
    state.page = 1;
    render();
  });

  document.getElementById("btn-add-rule")?.addEventListener("click", () => {
    state.query.rules.push({ columnIndex: 0, operator: "contains", value: "" });
    render();
  });

  document.getElementById("btn-clear-rules")?.addEventListener("click", () => {
    state.query.rules = [];
    state.page = 1;
    render();
  });

  document.querySelectorAll<HTMLSelectElement>(".rule-col").forEach((el) => {
    el.addEventListener("change", () => {
      const idx = Number(el.dataset.ruleIdx);
      if (state.query.rules[idx]) {
        state.query.rules[idx].columnIndex = Number(el.value);
        state.page = 1;
        render();
      }
    });
  });

  document.querySelectorAll<HTMLSelectElement>(".rule-op").forEach((el) => {
    el.addEventListener("change", () => {
      const idx = Number(el.dataset.ruleIdx);
      if (state.query.rules[idx]) {
        state.query.rules[idx].operator = el.value as FilterOperator;
        state.page = 1;
        render();
      }
    });
  });

  document.querySelectorAll<HTMLInputElement>(".rule-val").forEach((el) => {
    el.addEventListener("input", () => {
      const idx = Number(el.dataset.ruleIdx);
      const cursor = el.selectionStart ?? el.value.length;
      if (state.query.rules[idx]) {
        state.query.rules[idx].value = el.value;
        state.page = 1;
        render();
        const nextInput = document.querySelector<HTMLInputElement>(
          `.rule-val[data-rule-idx="${idx}"]`
        );
        nextInput?.focus();
        nextInput?.setSelectionRange(cursor, cursor);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".rule-remove").forEach((el) => {
    el.addEventListener("click", () => {
      const idx = Number(el.dataset.ruleIdx);
      state.query.rules.splice(idx, 1);
      state.page = 1;
      render();
    });
  });

  document.getElementById("btn-toggle-stats")?.addEventListener("click", () => {
    state.drawer = state.drawer === "stats" ? "none" : "stats";
    render();
  });

  document.getElementById("btn-toggle-schema")?.addEventListener("click", () => {
    state.drawer = state.drawer === "schema" ? "none" : "schema";
    render();
  });

  document.getElementById("btn-close-drawer")?.addEventListener("click", () => {
    state.drawer = "none";
    render();
  });

  document.querySelectorAll<HTMLButtonElement>(".drawer-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.schemaTab as SchemaTab | undefined;
      if (tab && tab !== state.schemaTab) {
        state.schemaTab = tab;
        render();
      }
    });
  });

  document.getElementById("btn-gen-sql")?.addEventListener("click", () => triggerGenerate("sql"));
  document.getElementById("btn-gen-ts")?.addEventListener("click", () => triggerGenerate("ts"));
  document.getElementById("btn-gen-pydantic")?.addEventListener("click", () => triggerGenerate("pydantic"));
  document.getElementById("btn-gen-polars")?.addEventListener("click", () => triggerGenerate("polars"));
  document.getElementById("btn-exp-csv")?.addEventListener("click", () => triggerExport("csv"));
  document.getElementById("btn-exp-jsonl")?.addEventListener("click", () => triggerExport("jsonl"));
  document.getElementById("btn-exp-xlsx")?.addEventListener("click", () => triggerExport("xlsx"));

  document.querySelectorAll<HTMLTableCellElement>("th[data-sort-col]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = Number(th.dataset.sortCol);
      if (state.query.sortColumn !== col) {
        state.query.sortColumn = col;
        state.query.sortDirection = "asc";
      } else if (state.query.sortDirection === "asc") {
        state.query.sortDirection = "desc";
      } else {
        state.query.sortColumn = null;
        state.query.sortDirection = null;
      }
      state.page = 1;
      render();
    });
  });

  document.querySelectorAll<HTMLTableCellElement>("td[data-row]").forEach((td) => {
    td.addEventListener("click", () => {
      const rowNum = Number(td.dataset.row);
      const colIdx = Number(td.dataset.col);
      const row = pageRows[rowNum - startIdx - 1];
      const val = row ? cellToDisplayString(row[colIdx]) : "";
      state.selectedCell = { rowIdx: rowNum, colIdx, value: val };
      render();
    });

    td.addEventListener("dblclick", () => {
      const rowNum = Number(td.dataset.row);
      const colIdx = Number(td.dataset.col);
      const row = pageRows[rowNum - startIdx - 1];
      const val = row ? cellToDisplayString(row[colIdx]) : "";
      openCellInspector(dataset, rowNum, colIdx, val);
    });
  });

  document.getElementById("btn-inspect-cell")?.addEventListener("click", () => {
    if (state.selectedCell) {
      openCellInspector(
        dataset,
        state.selectedCell.rowIdx,
        state.selectedCell.colIdx,
        state.selectedCell.value
      );
    }
  });

  document.getElementById("btn-copy-cell")?.addEventListener("click", () => {
    if (state.selectedCell) {
      vscode.postMessage({
        type: "copyText",
        text: state.selectedCell.value,
        label: "Cell value copied"
      });
    }
  });

  document.getElementById("select-page-size")?.addEventListener("change", (ev) => {
    state.pageSize = Number((ev.target as HTMLSelectElement).value) || 100;
    state.page = 1;
    render();
  });

  document.getElementById("btn-page-prev")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page--;
      render();
    }
  });

  document.getElementById("btn-page-next")?.addEventListener("click", () => {
    if (state.page < totalPages) {
      state.page++;
      render();
    }
  });

  // Code modal bindings
  document.getElementById("btn-close-modal")?.addEventListener("click", () => {
    state.codeModal = null;
    render();
  });

  document.getElementById("modal-backdrop")?.addEventListener("click", (ev) => {
    if (ev.target === ev.currentTarget) {
      state.codeModal = null;
      render();
    }
  });

  document.getElementById("btn-regen-code")?.addEventListener("click", () => {
    if (!state.codeModal) return;
    const input = document.getElementById("input-code-ident") as HTMLInputElement | null;
    const ident = input?.value.trim() || state.codeModal.identifier;
    triggerGenerate(state.codeModal.kind, ident);
  });

  document.getElementById("btn-copy-code")?.addEventListener("click", () => {
    if (!state.codeModal) return;
    vscode.postMessage({
      type: "copyText",
      text: state.codeModal.code,
      label: `${state.codeModal.title} copied`
    });
  });

  document.getElementById("btn-save-code")?.addEventListener("click", () => {
    if (!state.codeModal) return;
    vscode.postMessage({
      type: "exportFile",
      format: state.codeModal.kind,
      headers: dataset.headers,
      rows: [],
      content: state.codeModal.code,
      identifier: state.codeModal.identifier
    });
  });

  // Cell JSON Inspector modal bindings
  document.getElementById("btn-close-cell-modal")?.addEventListener("click", () => {
    state.cellModal = null;
    render();
  });

  document.getElementById("cell-modal-backdrop")?.addEventListener("click", (ev) => {
    if (ev.target === ev.currentTarget) {
      state.cellModal = null;
      render();
    }
  });

  document.getElementById("btn-copy-cell-raw")?.addEventListener("click", () => {
    if (!state.cellModal) return;
    vscode.postMessage({
      type: "copyText",
      text: state.cellModal.rawValue,
      label: "Raw cell value copied"
    });
  });

  document.getElementById("btn-copy-cell-pretty")?.addEventListener("click", () => {
    if (!state.cellModal?.prettyJson) return;
    vscode.postMessage({
      type: "copyText",
      text: state.cellModal.prettyJson,
      label: "Formatted JSON copied"
    });
  });

  // Pro modal bindings
  document.getElementById("btn-close-pro-modal")?.addEventListener("click", () => {
    state.proModalFeature = null;
    render();
  });

  document.getElementById("pro-modal-backdrop")?.addEventListener("click", (ev) => {
    if (ev.target === ev.currentTarget) {
      state.proModalFeature = null;
      render();
    }
  });

  document.getElementById("btn-pro-activate")?.addEventListener("click", () => {
    state.proModalFeature = null;
    render();
    vscode.postMessage({ type: "activateLicense" });
  });

  document.getElementById("btn-pro-buy")?.addEventListener("click", () => {
    vscode.postMessage({ type: "openCheckout" });
  });
}

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  switch (msg.type) {
    case "init":
      state.dataset = msg.dataset as ParquetDataset;
      state.license = msg.license as LicenseStatus;
      state.freeRowLimit =
        typeof msg.freeRowLimit === "number" ? msg.freeRowLimit : 500;
      state.checkoutUrl =
        typeof msg.checkoutUrl === "string" ? msg.checkoutUrl : "";
      state.errorMessage = null;
      render();
      break;

    case "error":
      state.errorMessage = String(msg.message || "Unknown error");
      render();
      break;

    case "codeGenerated":
      state.codeModal = {
        kind: msg.kind,
        title: msg.title,
        code: msg.code,
        identifier: msg.identifier,
        suggestedFileName: msg.suggestedFileName
      };
      render();
      break;

    case "proRequired":
      state.proModalFeature = String(msg.feature || "ParquetGrid Pro");
      render();
      break;
  }
});

vscode.postMessage({ type: "ready" });
