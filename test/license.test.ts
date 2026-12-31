import { describe, expect, it } from "vitest";
import {
  FetchLike,
  GUMROAD_CHECKOUT_URL,
  GUMROAD_PRODUCT_ID,
  GUMROAD_VERIFY_URL,
  LicenseManager,
  LicenseStorage,
  OFFLINE_GRACE_MS,
  REFRESH_INTERVAL_MS
} from "../src/core/license";

class MemoryStorage implements LicenseStorage {
  private map = new Map<string, unknown>();
  get<T>(key: string): T | undefined {
    return this.map.get(key) as T | undefined;
  }
  update(key: string, value: unknown): void {
    if (value === undefined) {
      this.map.delete(key);
    } else {
      this.map.set(key, value);
    }
  }
}

interface RecordedCall {
  url: string;
  method?: string;
  contentType?: string;
  params: URLSearchParams;
}

describe("ParquetGrid Gumroad LicenseManager", () => {
  it("exports live ParquetGrid Gumroad product constants", () => {
    expect(GUMROAD_PRODUCT_ID).toBe("7LMsTonlL95S3D7m7ECzQQ==");
    expect(GUMROAD_CHECKOUT_URL).toBe(
      "https://diogovcrespi.gumroad.com/l/parquetgrid-vscode-pro"
    );
  });

  it("activates a valid key with increment_uses_count=true and caches for 24h", async () => {
    const storage = new MemoryStorage();
    const calls: RecordedCall[] = [];
    let now = 1_700_000_000_000;

    const fetchMock: FetchLike = async (url, init) => {
      calls.push({
        url,
        method: init?.method,
        contentType: init?.headers?.["Content-Type"],
        params: new URLSearchParams(init?.body ?? "")
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: {
            email: "engineer@example.com",
            refunded: false,
            chargebacked: false,
            disputed: false
          }
        })
      };
    };

    const manager = new LicenseManager({
      storage,
      fetchImpl: fetchMock,
      nowImpl: () => now
    });

    const activation = await manager.activate("PG-KEY-1234-5678");
    expect(activation.ok).toBe(true);
    expect(activation.status.tier).toBe("pro");
    expect(activation.status.active).toBe(true);
    expect(activation.status.email).toBe("engineer@example.com");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(GUMROAD_VERIFY_URL);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].contentType).toBe("application/x-www-form-urlencoded");
    expect(calls[0].params.get("product_id")).toBe(GUMROAD_PRODUCT_ID);
    expect(calls[0].params.get("license_key")).toBe("PG-KEY-1234-5678");
    expect(calls[0].params.get("increment_uses_count")).toBe("true");

    // Within 24h -> served from cache without calling Gumroad
    now += REFRESH_INTERVAL_MS - 60_000;
    const cached = await manager.getStatus();
    expect(cached.active).toBe(true);
    expect(cached.cached).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("rejects 404 invalid license keys", async () => {
    const storage = new MemoryStorage();
    const fetchMock: FetchLike = async () => ({
      ok: false,
      status: 404,
      json: async () => ({
        success: false,
        message: "That license does not exist for the provided product."
      })
    });

    const manager = new LicenseManager({ storage, fetchImpl: fetchMock });
    const result = await manager.activate("INVALID-KEY-0000");

    expect(result.ok).toBe(false);
    expect(result.status.tier).toBe("free");
    expect(result.status.active).toBe(false);
    expect(result.error).toContain("does not exist");
  });

  it("revokes license immediately on refunded, chargebacked, or disputed purchases", async () => {
    for (const flag of ["refunded", "chargebacked", "disputed"] as const) {
      const storage = new MemoryStorage();
      let now = 1_700_000_000_000;
      let isFlagged = false;

      const fetchMock: FetchLike = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: {
            email: "user@example.com",
            refunded: flag === "refunded" && isFlagged,
            chargebacked: flag === "chargebacked" && isFlagged,
            disputed: flag === "disputed" && isFlagged
          }
        })
      });

      const manager = new LicenseManager({
        storage,
        fetchImpl: fetchMock,
        nowImpl: () => now
      });

      const activated = await manager.activate("VALID-KEY-9999");
      expect(activated.ok).toBe(true);

      now += REFRESH_INTERVAL_MS + 1000;
      isFlagged = true;

      const status = await manager.getStatus();
      expect(status.active).toBe(false);
      expect(status.tier).toBe("free");
      expect(status.revoked).toBe(true);
    }
  });

  it("refreshes after 24h with increment_uses_count=false", async () => {
    const storage = new MemoryStorage();
    const calls: RecordedCall[] = [];
    let now = 1_700_000_000_000;

    const fetchMock: FetchLike = async (url, init) => {
      calls.push({
        url,
        method: init?.method,
        contentType: init?.headers?.["Content-Type"],
        params: new URLSearchParams(init?.body ?? "")
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: { email: "pro@example.com" }
        })
      };
    };

    const manager = new LicenseManager({
      storage,
      fetchImpl: fetchMock,
      nowImpl: () => now
    });

    await manager.activate("PRO-KEY-REFRESH-01");
    expect(calls[0].params.get("increment_uses_count")).toBe("true");

    now += REFRESH_INTERVAL_MS + 5_000;
    const refreshed = await manager.getStatus();
    expect(refreshed.active).toBe(true);
    expect(refreshed.cached).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].params.get("increment_uses_count")).toBe("false");
  });

  it("honors 7-day offline grace on network errors and expires after 7 days", async () => {
    const storage = new MemoryStorage();
    let now = 1_700_000_000_000;
    let offline = false;

    const fetchMock: FetchLike = async () => {
      if (offline) {
        throw new Error("ENOTFOUND api.gumroad.com");
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: { email: "traveler@example.com" }
        })
      };
    };

    const manager = new LicenseManager({
      storage,
      fetchImpl: fetchMock,
      nowImpl: () => now
    });

    const activated = await manager.activate("OFFLINE-GRACE-KEY-1");
    expect(activated.ok).toBe(true);

    offline = true;
    now += 3 * 24 * 60 * 60 * 1000;
    const duringGrace = await manager.getStatus();
    expect(duringGrace.active).toBe(true);
    expect(duringGrace.tier).toBe("pro");
    expect(duringGrace.offlineGrace).toBe(true);

    now = 1_700_000_000_000 + OFFLINE_GRACE_MS + 1000;
    const afterGrace = await manager.getStatus();
    expect(afterGrace.active).toBe(false);
    expect(afterGrace.tier).toBe("free");
    expect(afterGrace.expiredOfflineGrace).toBe(true);
  });

  it("deactivates cleanly back to Free tier", async () => {
    const storage = new MemoryStorage();
    const fetchMock: FetchLike = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        uses: 1,
        purchase: { email: "pro@example.com" }
      })
    });

    const manager = new LicenseManager({ storage, fetchImpl: fetchMock });
    await manager.activate("DEACTIVATE-ME-1234");
    const after = await manager.deactivate();

    expect(after.active).toBe(false);
    expect(after.tier).toBe("free");
    expect((await manager.getStatus()).active).toBe(false);
  });

  it("revokes cached license on 404 refresh and preserves grace on HTTP 503", async () => {
    const storage = new MemoryStorage();
    let now = 1_700_000_000_000;
    let mode: "ok" | "503" | "404" = "ok";

    const fetchMock: FetchLike = async () => {
      if (mode === "503") {
        return {
          ok: false,
          status: 503,
          json: async () => ({ success: false })
        };
      }
      if (mode === "404") {
        return {
          ok: false,
          status: 404,
          json: async () => ({ success: false, message: "Not found" })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          uses: 1,
          purchase: { email: "user@example.com" }
        })
      };
    };

    const manager = new LicenseManager({
      storage,
      fetchImpl: fetchMock,
      nowImpl: () => now
    });

    await manager.activate("KEY-503-AND-404-TEST");

    now += REFRESH_INTERVAL_MS + 10_000;
    mode = "503";
    const graceStatus = await manager.getStatus();
    expect(graceStatus.active).toBe(true);
    expect(graceStatus.offlineGrace).toBe(true);

    mode = "404";
    const revokedStatus = await manager.getStatus({ forceRefresh: true });
    expect(revokedStatus.active).toBe(false);
    expect(revokedStatus.revoked).toBe(true);
  });
});
