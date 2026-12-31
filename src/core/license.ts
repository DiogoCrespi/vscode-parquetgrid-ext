import { LicenseStatus } from "./types";

export const GUMROAD_PRODUCT_ID = "7LMsTonlL95S3D7m7ECzQQ==";
export const GUMROAD_CHECKOUT_URL =
  "https://diogovcrespi.gumroad.com/l/parquetgrid-vscode-pro";
export const GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";

export const FREE_ROW_LIMIT = 500;
export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const LICENSE_STORAGE_KEY = "parquetgrid.pro.license.v1";

export interface StoredLicenseRecord {
  licenseKey: string;
  productId: string;
  email?: string;
  activatedAt: number;
  lastVerifiedAt: number;
  uses?: number;
}

export interface LicenseStorage {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void> | void;
}

export interface GumroadPurchase {
  email?: string;
  refunded?: boolean;
  chargebacked?: boolean;
  disputed?: boolean;
  subscription_ended_at?: string | null;
  subscription_cancelled_at?: string | null;
}

export interface GumroadVerifyResponse {
  success: boolean;
  uses?: number;
  purchase?: GumroadPurchase;
  message?: string;
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface LicenseManagerOptions {
  storage: LicenseStorage;
  productId?: string;
  verifyUrl?: string;
  fetchImpl?: FetchLike;
  nowImpl?: () => number;
}

export interface ActivationResult {
  ok: boolean;
  status: LicenseStatus;
  error?: string;
}

export function maskLicenseKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) {
    return "****";
  }
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

function getRevocationReason(purchase?: GumroadPurchase): string | null {
  if (!purchase) {
    return null;
  }
  if (purchase.refunded) {
    return "License was refunded.";
  }
  if (purchase.chargebacked) {
    return "License was chargebacked.";
  }
  if (purchase.disputed) {
    return "License is under dispute.";
  }
  return null;
}

export class LicenseManager {
  private readonly storage: LicenseStorage;
  private readonly productId: string;
  private readonly verifyUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly nowImpl: () => number;

  constructor(options: LicenseManagerOptions) {
    this.storage = options.storage;
    this.productId = options.productId ?? GUMROAD_PRODUCT_ID;
    this.verifyUrl = options.verifyUrl ?? GUMROAD_VERIFY_URL;
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    this.nowImpl = options.nowImpl ?? (() => Date.now());
  }

  private async verifyWithGumroad(
    licenseKey: string,
    incrementUsesCount: boolean
  ): Promise<
    | { kind: "valid"; payload: GumroadVerifyResponse }
    | { kind: "invalid"; reason: string; status: number }
    | { kind: "revoked"; reason: string }
    | { kind: "network_error"; reason: string }
  > {
    const body = new URLSearchParams({
      product_id: this.productId,
      license_key: licenseKey.trim(),
      increment_uses_count: incrementUsesCount ? "true" : "false"
    }).toString();

    let response: { ok: boolean; status: number; json(): Promise<unknown> };
    try {
      response = await this.fetchImpl(this.verifyUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body
      });
    } catch (err) {
      return {
        kind: "network_error",
        reason: err instanceof Error ? err.message : "Network request failed."
      };
    }

    if (response.status >= 500) {
      return {
        kind: "network_error",
        reason: `Gumroad service temporarily unavailable (HTTP ${response.status}).`
      };
    }

    let data: GumroadVerifyResponse;
    try {
      data = (await response.json()) as GumroadVerifyResponse;
    } catch {
      if (response.status === 404) {
        return { kind: "invalid", reason: "License key not found.", status: 404 };
      }
      return {
        kind: "network_error",
        reason: `Unexpected response from Gumroad (HTTP ${response.status}).`
      };
    }

    if (response.status === 404 || !response.ok || !data.success) {
      return {
        kind: "invalid",
        reason: data.message || "Invalid license key.",
        status: response.status
      };
    }

    const revocationReason = getRevocationReason(data.purchase);
    if (revocationReason) {
      return { kind: "revoked", reason: revocationReason };
    }

    return { kind: "valid", payload: data };
  }

  /**
   * Activates a Gumroad license key (increment_uses_count=true).
   */
  async activate(rawLicenseKey: string): Promise<ActivationResult> {
    const licenseKey = rawLicenseKey.trim();
    if (!licenseKey) {
      return {
        ok: false,
        status: { tier: "free", active: false },
        error: "License key cannot be empty."
      };
    }

    const result = await this.verifyWithGumroad(licenseKey, true);
    const now = this.nowImpl();

    if (result.kind === "valid") {
      const record: StoredLicenseRecord = {
        licenseKey,
        productId: this.productId,
        email: result.payload.purchase?.email,
        activatedAt: now,
        lastVerifiedAt: now,
        uses: result.payload.uses
      };
      await this.storage.update(LICENSE_STORAGE_KEY, record);

      return {
        ok: true,
        status: {
          tier: "pro",
          active: true,
          email: record.email,
          licenseKeyMasked: maskLicenseKey(licenseKey),
          activatedAt: record.activatedAt,
          lastVerifiedAt: record.lastVerifiedAt,
          cached: false
        }
      };
    }

    if (result.kind === "revoked") {
      await this.storage.update(LICENSE_STORAGE_KEY, undefined);
      return {
        ok: false,
        status: {
          tier: "free",
          active: false,
          revoked: true,
          reason: result.reason
        },
        error: result.reason
      };
    }

    return {
      ok: false,
      status: {
        tier: "free",
        active: false,
        reason: result.reason
      },
      error: result.reason
    };
  }

  /**
   * Checks current license status.
   * - Uses cached status for 24h without hitting Gumroad.
   * - After 24h (or forceRefresh=true), refreshes with increment_uses_count=false.
   * - Revokes immediately on refunded/chargebacked/disputed/404.
   * - Allows up to 7 days of offline grace on transient network/5xx failures.
   */
  async getStatus(options?: { forceRefresh?: boolean }): Promise<LicenseStatus> {
    const stored = this.storage.get<StoredLicenseRecord>(LICENSE_STORAGE_KEY);
    if (!stored || !stored.licenseKey) {
      return { tier: "free", active: false };
    }

    const now = this.nowImpl();
    const elapsed = now - stored.lastVerifiedAt;

    if (!options?.forceRefresh && elapsed < REFRESH_INTERVAL_MS && elapsed >= 0) {
      return {
        tier: "pro",
        active: true,
        email: stored.email,
        licenseKeyMasked: maskLicenseKey(stored.licenseKey),
        activatedAt: stored.activatedAt,
        lastVerifiedAt: stored.lastVerifiedAt,
        cached: true
      };
    }

    const verification = await this.verifyWithGumroad(stored.licenseKey, false);

    if (verification.kind === "valid") {
      const updated: StoredLicenseRecord = {
        ...stored,
        email: verification.payload.purchase?.email ?? stored.email,
        lastVerifiedAt: now,
        uses: verification.payload.uses ?? stored.uses
      };
      await this.storage.update(LICENSE_STORAGE_KEY, updated);

      return {
        tier: "pro",
        active: true,
        email: updated.email,
        licenseKeyMasked: maskLicenseKey(updated.licenseKey),
        activatedAt: updated.activatedAt,
        lastVerifiedAt: updated.lastVerifiedAt,
        cached: false
      };
    }

    if (verification.kind === "revoked" || verification.kind === "invalid") {
      await this.storage.update(LICENSE_STORAGE_KEY, undefined);
      return {
        tier: "free",
        active: false,
        revoked: true,
        reason: verification.reason
      };
    }

    // Network error or Gumroad 5xx -> check 7-day offline grace window
    const graceExpiresAt = stored.lastVerifiedAt + OFFLINE_GRACE_MS;
    if (now <= graceExpiresAt) {
      return {
        tier: "pro",
        active: true,
        email: stored.email,
        licenseKeyMasked: maskLicenseKey(stored.licenseKey),
        activatedAt: stored.activatedAt,
        lastVerifiedAt: stored.lastVerifiedAt,
        offlineGrace: true,
        graceExpiresAt,
        reason: verification.reason
      };
    }

    return {
      tier: "free",
      active: false,
      expiredOfflineGrace: true,
      lastVerifiedAt: stored.lastVerifiedAt,
      reason:
        "Offline grace period (7 days) expired. Please reconnect to re-verify your license."
    };
  }

  async deactivate(): Promise<LicenseStatus> {
    await this.storage.update(LICENSE_STORAGE_KEY, undefined);
    return { tier: "free", active: false };
  }
}
