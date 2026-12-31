import * as crypto from "crypto";
import * as vscode from "vscode";

export function createNonce(): string {
  return crypto.randomBytes(16).toString("base64url");
}

export function buildWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri
): string {
  const nonce = createNonce();
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, "dist", "webview.js")
  );

  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data:`,
    `style-src ${webview.cspSource} 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    `font-src ${webview.cspSource}`
  ].join("; ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ParquetGrid</title>
  <style nonce="${nonce}">
    :root {
      --pg-bg: var(--vscode-editor-background, #ffffff);
      --pg-fg: var(--vscode-editor-foreground, #1c1917);
      --pg-muted: var(--vscode-descriptionForeground, #57534e);
      --pg-surface: var(--vscode-sideBar-background, #f5f5f4);
      --pg-surface-alt: var(--vscode-editorWidget-background, #fafaf9);
      --pg-border: var(--vscode-panel-border, #d6d3d1);
      --pg-border-subtle: var(--vscode-editorGroup-border, rgba(120, 113, 108, 0.22));
      --pg-hover: var(--vscode-list-hoverBackground, rgba(28, 25, 23, 0.05));
      --pg-accent: var(--vscode-button-background, #b45309);
      --pg-accent-fg: var(--vscode-button-foreground, #ffffff);
      --pg-accent-hover: var(--vscode-button-hoverBackground, #92400e);
      --pg-input-bg: var(--vscode-input-background, #ffffff);
      --pg-input-fg: var(--vscode-input-foreground, #1c1917);
      --pg-input-border: var(--vscode-input-border, #a8a29e);
      --pg-badge-bg: var(--vscode-badge-background, #e7e5e4);
      --pg-badge-fg: var(--vscode-badge-foreground, #292524);
      --pg-warn-bg: var(--vscode-inputValidation-warningBackground, rgba(180, 83, 9, 0.12));
      --pg-warn-border: var(--vscode-inputValidation-warningBorder, #b45309);
      --pg-font-sans: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      --pg-font-mono: var(--vscode-editor-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
      --pg-radius: 4px;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      width: 100%;
      overflow: hidden;
      background: var(--pg-bg);
      color: var(--pg-fg);
      font-family: var(--pg-font-sans);
      font-size: 13px;
      line-height: 1.45;
    }

    #app {
      display: flex;
      flex-direction: column;
      height: 100vh;
      width: 100vw;
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 14px;
      background: var(--pg-surface);
      border-bottom: 1px solid var(--pg-border);
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    .topbar-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }

    .file-title {
      font-weight: 600;
      font-size: 13px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 300px;
    }

    .meta-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 600;
      background: var(--pg-badge-bg);
      color: var(--pg-badge-fg);
      white-space: nowrap;
    }

    .meta-pill-brand {
      background: #b45309;
      color: #fffbeb;
    }

    .meta-text {
      color: var(--pg-muted);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .topbar-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border-radius: var(--pg-radius);
      border: 1px solid var(--pg-border);
      background: var(--pg-bg);
      color: var(--pg-fg);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 0.1s ease, border-color 0.1s ease;
    }

    .btn:hover {
      background: var(--pg-hover);
    }

    .btn:focus-visible {
      outline: 2px solid var(--pg-accent);
      outline-offset: 1px;
    }

    .btn-primary {
      background: var(--pg-accent);
      color: var(--pg-accent-fg);
      border-color: transparent;
    }

    .btn-primary:hover {
      background: var(--pg-accent-hover);
    }

    .btn-active {
      border-color: var(--pg-accent);
      background: var(--pg-hover);
      font-weight: 600;
    }

    .btn-sm {
      padding: 3px 7px;
      font-size: 11.5px;
    }

    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .pro-tag {
      display: inline-block;
      padding: 0 4px;
      border-radius: 2px;
      font-size: 10px;
      font-weight: 700;
      background: var(--pg-badge-bg);
      color: var(--pg-badge-fg);
      border: 1px solid var(--pg-border);
    }

    .limit-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 7px 14px;
      background: var(--pg-warn-bg);
      border-bottom: 1px solid var(--pg-warn-border);
      font-size: 12px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    .limit-banner-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 14px;
      background: var(--pg-bg);
      border-bottom: 1px solid var(--pg-border);
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    .toolbar-group {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .input, .select {
      height: 27px;
      padding: 0 8px;
      border-radius: var(--pg-radius);
      border: 1px solid var(--pg-input-border);
      background: var(--pg-input-bg);
      color: var(--pg-input-fg);
      font-family: inherit;
      font-size: 12px;
    }

    .input:focus, .select:focus {
      outline: 2px solid var(--pg-accent);
      outline-offset: -1px;
    }

    .search-input {
      width: 200px;
    }

    .quick-input {
      width: 135px;
    }

    .advanced-panel {
      padding: 8px 14px;
      background: var(--pg-surface-alt);
      border-bottom: 1px solid var(--pg-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex-shrink: 0;
    }

    .advanced-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }

    .rule-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .workspace {
      display: flex;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }

    .table-container {
      flex: 1;
      overflow: auto;
      min-width: 0;
      background: var(--pg-bg);
    }

    table.grid {
      width: max-content;
      min-width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 12.5px;
    }

    table.grid thead th {
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--pg-surface);
      color: var(--pg-fg);
      border-bottom: 1px solid var(--pg-border);
      border-right: 1px solid var(--pg-border-subtle);
      padding: 6px 10px;
      text-align: left;
      font-weight: 600;
      user-select: none;
      white-space: nowrap;
      cursor: pointer;
    }

    table.grid thead th:hover {
      background: var(--pg-hover);
    }

    table.grid thead th.row-num-col {
      position: sticky;
      left: 0;
      z-index: 3;
      width: 52px;
      min-width: 52px;
      text-align: right;
      color: var(--pg-muted);
      cursor: default;
    }

    .th-inner {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .type-chip {
      font-family: var(--pg-font-mono);
      font-size: 10px;
      font-weight: 500;
      padding: 1px 5px;
      border-radius: 2px;
      background: var(--pg-badge-bg);
      color: var(--pg-badge-fg);
      opacity: 0.92;
    }

    table.grid tbody td {
      padding: 5px 10px;
      border-bottom: 1px solid var(--pg-border-subtle);
      border-right: 1px solid var(--pg-border-subtle);
      max-width: 340px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      vertical-align: middle;
    }

    table.grid tbody tr:hover td {
      background: var(--pg-hover);
    }

    table.grid tbody td.row-num-cell {
      position: sticky;
      left: 0;
      z-index: 1;
      background: var(--pg-surface);
      color: var(--pg-muted);
      text-align: right;
      font-family: var(--pg-font-mono);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      user-select: none;
    }

    table.grid tbody td.cell-num {
      text-align: right;
      font-family: var(--pg-font-mono);
      font-variant-numeric: tabular-nums;
    }

    table.grid tbody td.cell-json {
      font-family: var(--pg-font-mono);
      font-size: 11.5px;
      cursor: pointer;
    }

    table.grid tbody td.cell-null {
      color: var(--pg-muted);
      font-style: italic;
    }

    table.grid tbody td.cell-selected {
      outline: 2px solid var(--pg-accent);
      outline-offset: -2px;
    }

    .side-drawer {
      width: 350px;
      flex-shrink: 0;
      border-left: 1px solid var(--pg-border);
      background: var(--pg-surface);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .drawer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 12px;
      border-bottom: 1px solid var(--pg-border);
      font-weight: 600;
      font-size: 12.5px;
    }

    .drawer-tabs {
      display: flex;
      border-bottom: 1px solid var(--pg-border);
      background: var(--pg-surface-alt);
      flex-shrink: 0;
    }

    .drawer-tab {
      flex: 1;
      padding: 6px 8px;
      border: none;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: var(--pg-muted);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .drawer-tab:hover {
      color: var(--pg-fg);
      background: var(--pg-hover);
    }

    .drawer-tab.active {
      color: var(--pg-fg);
      border-bottom-color: var(--pg-accent);
      background: var(--pg-surface);
    }

    .drawer-body {
      overflow-y: auto;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex: 1;
    }

    .stat-item {
      padding-bottom: 10px;
      border-bottom: 1px solid var(--pg-border-subtle);
    }

    .stat-item:last-child {
      border-bottom: none;
    }

    .stat-item-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 4px;
    }

    .stat-col-name {
      font-weight: 600;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .stat-metrics {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 3px 10px;
      font-size: 11.5px;
      color: var(--pg-muted);
      font-variant-numeric: tabular-nums;
    }

    .stat-metrics strong {
      color: var(--pg-fg);
      font-weight: 600;
    }

    .schema-node {
      font-size: 12px;
      padding: 4px 0;
      border-bottom: 1px solid var(--pg-border-subtle);
    }

    .schema-node:last-child {
      border-bottom: none;
    }

    .schema-node-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .schema-node-name {
      font-family: var(--pg-font-mono);
      font-weight: 600;
      font-size: 11.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .schema-node-meta {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .schema-children {
      margin-left: 14px;
      padding-left: 8px;
      border-left: 1px solid var(--pg-border);
      margin-top: 4px;
    }

    .kv-item {
      padding-bottom: 8px;
      border-bottom: 1px solid var(--pg-border-subtle);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .kv-key {
      font-family: var(--pg-font-mono);
      font-size: 11.5px;
      font-weight: 600;
      word-break: break-all;
    }

    .kv-val {
      font-family: var(--pg-font-mono);
      font-size: 11px;
      color: var(--pg-muted);
      background: var(--pg-bg);
      border: 1px solid var(--pg-border-subtle);
      border-radius: 3px;
      padding: 5px 7px;
      max-height: 110px;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
      margin: 0;
    }

    .info-dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 5px 12px;
      font-size: 12px;
      margin: 0;
    }

    .info-dl dt {
      color: var(--pg-muted);
      font-weight: 500;
    }

    .info-dl dd {
      margin: 0;
      font-family: var(--pg-font-mono);
      font-size: 11.5px;
      word-break: break-word;
      text-align: right;
    }

    .statusbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 5px 14px;
      background: var(--pg-surface);
      border-top: 1px solid var(--pg-border);
      font-size: 12px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    .cell-inspector {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
      color: var(--pg-muted);
    }

    .cell-inspector-val {
      font-family: var(--pg-font-mono);
      font-size: 11.5px;
      color: var(--pg-fg);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .pagination {
      display: flex;
      align-items: center;
      gap: 6px;
      font-variant-numeric: tabular-nums;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100%;
      padding: 32px;
      color: var(--pg-muted);
      text-align: center;
      gap: 8px;
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.48);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 20;
      padding: 20px;
    }

    .modal {
      width: min(780px, 100%);
      max-height: 85vh;
      background: var(--pg-bg);
      border: 1px solid var(--pg-border);
      border-radius: 6px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      background: var(--pg-surface);
      border-bottom: 1px solid var(--pg-border);
      font-weight: 600;
    }

    .modal-body {
      padding: 14px;
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 10px 14px;
      background: var(--pg-surface);
      border-top: 1px solid var(--pg-border);
    }

    pre.code-preview {
      margin: 0;
      padding: 12px;
      border-radius: var(--pg-radius);
      border: 1px solid var(--pg-border);
      background: var(--pg-surface-alt);
      font-family: var(--pg-font-mono);
      font-size: 12px;
      line-height: 1.5;
      overflow: auto;
      max-height: 52vh;
      white-space: pre;
    }

    pre.code-preview-wrap {
      white-space: pre-wrap;
      word-break: break-word;
    }

    .pro-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .icon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  </style>
</head>
<body>
  <div id="app">
    <div class="empty-state">Reading Apache Parquet file...</div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
