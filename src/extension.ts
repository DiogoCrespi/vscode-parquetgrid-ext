import * as path from "path";
import * as vscode from "vscode";
import { GUMROAD_CHECKOUT_URL, LicenseManager } from "./core/license";
import { ParquetGridEditorProvider } from "./editor/parquetGridEditor";

const SUPPORTED_EXTS = new Set([".parquet"]);

export function activate(context: vscode.ExtensionContext): void {
  const licenseManager = new LicenseManager({
    storage: context.globalState
  });

  const provider = new ParquetGridEditorProvider(context, licenseManager);

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider("parquetgrid.viewer", provider, {
      webviewOptions: {
        retainContextWhenHidden: true
      },
      supportsMultipleEditorsPerDocument: false
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "parquetgrid.openActiveFile",
      async (resource?: vscode.Uri) => {
        const uri = resource ?? vscode.window.activeTextEditor?.document.uri;
        if (!uri) {
          vscode.window.showWarningMessage(
            "ParquetGrid: No active Apache Parquet (.parquet) file selected."
          );
          return;
        }
        const ext = path.extname(uri.fsPath || uri.path).toLowerCase();
        if (!SUPPORTED_EXTS.has(ext)) {
          vscode.window.showWarningMessage(
            `ParquetGrid: Unsupported file extension "${ext}". Supported: .parquet.`
          );
          return;
        }
        await vscode.commands.executeCommand(
          "vscode.openWith",
          uri,
          "parquetgrid.viewer"
        );
      }
    ),

    vscode.commands.registerCommand("parquetgrid.openFile", async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: {
          "Apache Parquet": ["parquet"]
        }
      });
      if (!picked || picked.length === 0) {
        return;
      }
      await vscode.commands.executeCommand(
        "vscode.openWith",
        picked[0],
        "parquetgrid.viewer"
      );
    }),

    vscode.commands.registerCommand("parquetgrid.activateLicense", async () => {
      const key = await vscode.window.showInputBox({
        title: "ParquetGrid Pro — Activate License Key",
        prompt: "Enter your Gumroad license key to unlock ParquetGrid Pro",
        placeHolder: "XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX",
        ignoreFocusOut: true
      });
      if (!key) {
        return;
      }

      const result = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "ParquetGrid: Verifying license with Gumroad..."
        },
        () => licenseManager.activate(key)
      );

      if (result.ok) {
        await provider.refreshAllPanels();
        vscode.window.showInformationMessage(
          `ParquetGrid Pro activated${result.status.email ? ` for ${result.status.email}` : ""}. Unlimited rows, Excel export, TypeScript/Pydantic/Polars/DuckDB generators, and multi-column filters are now unlocked.`
        );
      } else {
        const action = await vscode.window.showErrorMessage(
          `ParquetGrid License Activation Failed: ${result.error || "Invalid key."}`,
          "Get ParquetGrid Pro"
        );
        if (action === "Get ParquetGrid Pro") {
          await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_CHECKOUT_URL));
        }
      }
    }),

    vscode.commands.registerCommand("parquetgrid.licenseStatus", async () => {
      const status = await licenseManager.getStatus({ forceRefresh: false });
      if (status.active && status.tier === "pro") {
        const mode = status.offlineGrace
          ? "Active (Offline Grace)"
          : "Active";
        const detail = [
          `Tier: Pro (${mode})`,
          status.licenseKeyMasked ? `Key: ${status.licenseKeyMasked}` : "",
          status.email ? `Email: ${status.email}` : ""
        ]
          .filter(Boolean)
          .join(" | ");
        vscode.window.showInformationMessage(`ParquetGrid License — ${detail}`);
      } else {
        const action = await vscode.window.showInformationMessage(
          `ParquetGrid License — Free tier (up to 500 rows, schema & row-group inspector, SQL DDL, CSV/JSONL export).${status.reason ? ` ${status.reason}` : ""}`,
          "Activate Key",
          "Get ParquetGrid Pro"
        );
        if (action === "Activate Key") {
          await vscode.commands.executeCommand("parquetgrid.activateLicense");
        } else if (action === "Get ParquetGrid Pro") {
          await vscode.env.openExternal(vscode.Uri.parse(GUMROAD_CHECKOUT_URL));
        }
      }
    }),

    vscode.commands.registerCommand(
      "parquetgrid.deactivateLicense",
      async () => {
        const confirm = await vscode.window.showWarningMessage(
          "Deactivate ParquetGrid Pro license on this machine?",
          { modal: true },
          "Deactivate"
        );
        if (confirm !== "Deactivate") {
          return;
        }
        await licenseManager.deactivate();
        await provider.refreshAllPanels();
        vscode.window.showInformationMessage(
          "ParquetGrid: Pro license deactivated. Switched to Free tier."
        );
      }
    )
  );
}

export function deactivate(): void {
  // Nothing to clean up
}
