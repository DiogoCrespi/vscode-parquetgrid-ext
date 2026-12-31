import * as path from "path";
import * as vscode from "vscode";
import { exportCsv, exportJsonl, exportXlsx } from "../core/exporters";
import {
  generatePolarsDuckDbSnippet,
  generatePydanticModel,
  generateSqlDdl,
  generateTypeScriptInterface,
  toPascalCase,
  toSqlIdentifier
} from "../core/generators";
import {
  FREE_ROW_LIMIT,
  GUMROAD_CHECKOUT_URL,
  LicenseManager
} from "../core/license";
import { loadParquetFromBytes } from "../core/parquetLoader";
import { CellValue, LicenseStatus, ParquetDataset } from "../core/types";
import { buildWebviewHtml } from "./webviewHtml";

export class ParquetGridDocument implements vscode.CustomDocument {
  constructor(public readonly uri: vscode.Uri) {}
  dispose(): void {
    // No unmanaged resources
  }
}

interface ActivePanelEntry {
  document: ParquetGridDocument;
  webviewPanel: vscode.WebviewPanel;
  dataset?: ParquetDataset;
}

type CodeKind = "sql" | "ts" | "pydantic" | "polars";
type ExportFormat = "csv" | "jsonl" | "xlsx" | "sql" | "ts" | "pydantic" | "polars";

type WebviewInboundMessage =
  | { type: "ready" }
  | { type: "reload" }
  | { type: "openCheckout" }
  | { type: "activateLicense" }
  | { type: "copyText"; text: string; label?: string }
  | {
      type: "generateCode";
      kind: CodeKind;
      identifier?: string;
      headers: string[];
      rows: CellValue[][];
    }
  | {
      type: "exportFile";
      format: ExportFormat;
      headers: string[];
      rows: CellValue[][];
      content?: string;
      identifier?: string;
    };

export class ParquetGridEditorProvider
  implements vscode.CustomReadonlyEditorProvider<ParquetGridDocument>
{
  private readonly activePanels = new Set<ActivePanelEntry>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly licenseManager: LicenseManager
  ) {}

  async openCustomDocument(uri: vscode.Uri): Promise<ParquetGridDocument> {
    return new ParquetGridDocument(uri);
  }

  async resolveCustomEditor(
    document: ParquetGridDocument,
    webviewPanel: vscode.WebviewPanel
  ): Promise<void> {
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, "dist"),
        vscode.Uri.joinPath(this.context.extensionUri, "media")
      ]
    };

    webviewPanel.webview.html = buildWebviewHtml(
      webviewPanel.webview,
      this.context.extensionUri
    );

    const entry: ActivePanelEntry = { document, webviewPanel };
    this.activePanels.add(entry);

    const watcher =
      document.uri.scheme === "file"
        ? vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(
              vscode.Uri.file(path.dirname(document.uri.fsPath)),
              path.basename(document.uri.fsPath)
            )
          )
        : undefined;

    const onFileChange = watcher?.onDidChange(() => {
      void this.loadAndSend(entry);
    });

    const onMessage = webviewPanel.webview.onDidReceiveMessage(
      (msg: WebviewInboundMessage) => {
        void this.handleMessage(entry, msg);
      }
    );

    webviewPanel.onDidDispose(() => {
      this.activePanels.delete(entry);
      onMessage.dispose();
      onFileChange?.dispose();
      watcher?.dispose();
    });
  }

  async refreshAllPanels(): Promise<void> {
    for (const entry of this.activePanels) {
      await this.loadAndSend(entry);
    }
  }

  private async loadAndSend(entry: ActivePanelEntry): Promise<void> {
    try {
      const license = await this.licenseManager.getStatus();
      const bytes = await vscode.workspace.fs.readFile(entry.document.uri);
      const maxRows = license.active ? null : FREE_ROW_LIMIT;
      const fileName = path.basename(
        entry.document.uri.fsPath || entry.document.uri.path
      );
      const dataset = await loadParquetFromBytes(fileName, bytes, maxRows);
      entry.dataset = dataset;

      await entry.webviewPanel.webview.postMessage({
        type: "init",
        dataset,
        license,
        freeRowLimit: FREE_ROW_LIMIT,
        checkoutUrl: GUMROAD_CHECKOUT_URL
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await entry.webviewPanel.webview.postMessage({
        type: "error",
        message
      });
    }
  }

  private async requirePro(
    entry: ActivePanelEntry,
    featureLabel: string
  ): Promise<LicenseStatus | null> {
    const status = await this.licenseManager.getStatus();
    if (status.active && status.tier === "pro") {
      return status;
    }

    await entry.webviewPanel.webview.postMessage({
      type: "proRequired",
      feature: featureLabel,
      checkoutUrl: GUMROAD_CHECKOUT_URL
    });
    return null;
  }

  private async handleMessage(
    entry: ActivePanelEntry,
    msg: WebviewInboundMessage
  ): Promise<void> {
    switch (msg.type) {
      case "ready":
      case "reload":
        await this.loadAndSend(entry);
        return;

      case "openCheckout":
        await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_CHECKOUT_URL));
        return;

      case "activateLicense":
        await vscode.commands.executeCommand("parquetgrid.activateLicense");
        return;

      case "copyText":
        await vscode.env.clipboard.writeText(msg.text);
        vscode.window.showInformationMessage(
          `ParquetGrid: ${msg.label || "Copied"} to clipboard.`
        );
        return;

      case "generateCode": {
        if (msg.kind === "ts" || msg.kind === "pydantic" || msg.kind === "polars") {
          const featureLabel =
            msg.kind === "ts"
              ? "TypeScript Interface Generator"
              : msg.kind === "pydantic"
                ? "Python Pydantic v2 Model Generator"
                : "Polars & DuckDB Snippet Generator";
          const pro = await this.requirePro(entry, featureLabel);
          if (!pro) return;
        }

        const fileName =
          entry.dataset?.fileName ||
          path.basename(entry.document.uri.fsPath || entry.document.uri.path) ||
          "data.parquet";

        const input = {
          fileName,
          headers: msg.headers,
          columns: entry.dataset?.columns,
          rows: msg.rows
        };

        let code: string;
        let identifier: string;
        let suggestedFileName: string;
        let title: string;

        if (msg.kind === "sql") {
          identifier =
            msg.identifier?.trim() || toSqlIdentifier(fileName, "parquet_data", true);
          code = generateSqlDdl(input, identifier);
          suggestedFileName = `${toSqlIdentifier(identifier)}.sql`;
          title = "SQL CREATE TABLE DDL";
        } else if (msg.kind === "ts") {
          identifier = msg.identifier?.trim() || toPascalCase(fileName);
          code = generateTypeScriptInterface(input, identifier);
          suggestedFileName = `${toSqlIdentifier(identifier)}.types.ts`;
          title = "TypeScript Interface";
        } else if (msg.kind === "pydantic") {
          identifier = msg.identifier?.trim() || toPascalCase(fileName);
          code = generatePydanticModel(input, identifier);
          suggestedFileName = `${toSqlIdentifier(identifier)}_model.py`;
          title = "Python Pydantic v2 BaseModel";
        } else {
          identifier = msg.identifier?.trim() || fileName;
          code = generatePolarsDuckDbSnippet(input, identifier);
          suggestedFileName = `${toSqlIdentifier(fileName, "read_parquet", true)}_snippet.py`;
          title = "Python Polars & DuckDB Snippet";
        }

        await entry.webviewPanel.webview.postMessage({
          type: "codeGenerated",
          kind: msg.kind,
          title,
          code,
          identifier,
          suggestedFileName
        });
        return;
      }

      case "exportFile": {
        if (
          msg.format === "xlsx" ||
          msg.format === "ts" ||
          msg.format === "pydantic" ||
          msg.format === "polars"
        ) {
          const label =
            msg.format === "xlsx"
              ? "Excel (.xlsx) Export"
              : msg.format === "ts"
                ? "TypeScript Interface Export"
                : msg.format === "pydantic"
                  ? "Pydantic v2 Model Export"
                  : "Polars / DuckDB Snippet Export";
          const pro = await this.requirePro(entry, label);
          if (!pro) return;
        }

        const dir = path.dirname(entry.document.uri.fsPath);
        const fileStem = path.basename(
          entry.document.uri.fsPath || entry.document.uri.path,
          ".parquet"
        );
        const base =
          toSqlIdentifier(msg.identifier || fileStem || "export", "export", true) ||
          "export";

        const extMap: Record<ExportFormat, { ext: string; label: string }> = {
          csv: { ext: "csv", label: "CSV Files" },
          jsonl: { ext: "jsonl", label: "JSON Lines Files" },
          xlsx: { ext: "xlsx", label: "Excel Workbooks" },
          sql: { ext: "sql", label: "SQL Files" },
          ts: { ext: "ts", label: "TypeScript Files" },
          pydantic: { ext: "py", label: "Python Files" },
          polars: { ext: "py", label: "Python Files" }
        };

        const targetInfo = extMap[msg.format];
        const defaultUri = vscode.Uri.file(
          path.join(dir, `${base}.${targetInfo.ext}`)
        );

        const saveUri = await vscode.window.showSaveDialog({
          defaultUri,
          filters: { [targetInfo.label]: [targetInfo.ext] }
        });
        if (!saveUri) {
          return;
        }

        let payload: Uint8Array;
        const encoder = new TextEncoder();

        if (msg.format === "csv") {
          payload = encoder.encode(exportCsv(msg.headers, msg.rows, ",", true));
        } else if (msg.format === "jsonl") {
          payload = encoder.encode(
            exportJsonl(msg.headers, msg.rows, entry.dataset?.columns)
          );
        } else if (msg.format === "xlsx") {
          payload = exportXlsx(fileStem || "ParquetData", msg.headers, msg.rows);
        } else {
          payload = encoder.encode(msg.content ?? "");
        }

        await vscode.workspace.fs.writeFile(saveUri, payload);
        vscode.window.showInformationMessage(
          `ParquetGrid: Exported ${path.basename(saveUri.fsPath)}`
        );
        return;
      }
    }
  }
}
