import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchPlatformVercelDeployments,
  fetchProjectVercelDeployments,
  fetchVercelDeployments,
  isVercelConfigured,
} from "@/services/vercel";

describe("Vercel Platform Service", () => {
  const originalEnv = process.env;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("reports unconfigured when VERCEL_TOKEN is absent", async () => {
    delete process.env.VERCEL_TOKEN;

    expect(isVercelConfigured()).toBe(false);

    const result = await fetchVercelDeployments();
    expect(result.configured).toBe(false);
    expect(result.deployments).toEqual([]);
    expect(result.error).toContain("VERCEL_TOKEN missing");
  });

  it("retrieves and parses deployment items accurately on 200 OK", async () => {
    process.env.VERCEL_TOKEN = "test-vercel-token-12345";
    process.env.VERCEL_PROJECT_ID = "prj_test123";

    const mockDeploymentsData = {
      deployments: [
        {
          uid: "dpl_abc123",
          name: "arman-devspace",
          url: "arman-devspace-git-main.vercel.app",
          readyState: "READY",
          created: 1700000000000,
          ready: 1700000045000,
          target: "production",
          inspectorUrl: "https://vercel.com/inspect/dpl_abc123",
          creator: { username: "arman" },
          meta: {
            githubCommitSha: "c1d2e3f4",
            githubCommitMessage: "feat: production deployment",
            githubCommitRef: "main",
            githubCommitAuthorName: "Arman",
          },
        },
      ],
    };

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockDeploymentsData), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await fetchVercelDeployments();

    expect(result.configured).toBe(true);
    expect(result.deployments.length).toBe(1);
    const first = result.deployments[0];
    expect(first.uid).toBe("dpl_abc123");
    expect(first.url).toBe("https://arman-devspace-git-main.vercel.app");
    expect(first.state).toBe("READY");
    expect(first.target).toBe("production");
    expect(first.meta?.githubCommitSha).toBe("c1d2e3f4");
    expect(first.creator?.username).toBe("arman");
  });

  it("handles 401/403 authorization failures without leaking secrets", async () => {
    process.env.VERCEL_TOKEN = "invalid-token";

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Invalid token" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await fetchVercelDeployments();

    expect(result.configured).toBe(true);
    expect(result.deployments).toEqual([]);
    expect(result.error).toContain("Vercel API authentication failed");
    expect(result.error).not.toContain("invalid-token");
  });

  it("handles 429 rate limits gracefully", async () => {
    process.env.VERCEL_TOKEN = "valid-token";

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Too many requests" } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await fetchVercelDeployments();

    expect(result.configured).toBe(true);
    expect(result.deployments).toEqual([]);
    expect(result.error).toContain("rate limit exceeded");
  });

  it("handles timeouts gracefully", async () => {
    process.env.VERCEL_TOKEN = "valid-token";

    globalThis.fetch = vi.fn().mockImplementation(() => {
      const abortError = new Error("The operation was aborted");
      abortError.name = "AbortError";
      return Promise.reject(abortError);
    });

    const result = await fetchVercelDeployments({ timeoutMs: 50 });

    expect(result.configured).toBe(true);
    expect(result.deployments).toEqual([]);
    expect(result.error).toContain("timed out");
  });

  it("fetchProjectVercelDeployments never falls back to global VERCEL_PROJECT_ID when unmapped", async () => {
    process.env.VERCEL_TOKEN = "valid-token";
    process.env.VERCEL_PROJECT_ID = "prj_central_devspace";

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;

    const unmapped = await fetchProjectVercelDeployments({ vercelProjectId: null });
    expect(unmapped).toEqual({ configured: false, deployments: [] });
    expect(fetchSpy).not.toHaveBeenCalled();

    const emptyStr = await fetchProjectVercelDeployments({ vercelProjectId: "   " });
    expect(emptyStr).toEqual({ configured: false, deployments: [] });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fetchProjectVercelDeployments queries strictly the project-specific ID and fetchPlatformVercelDeployments uses global ID", async () => {
    process.env.VERCEL_TOKEN = "valid-token";
    process.env.VERCEL_PROJECT_ID = "prj_central_devspace";

    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            deployments: [
              {
                uid: "dpl_proj_1",
                projectId: "prj_custom_app",
                name: "custom-app",
                url: "custom-app.vercel.app",
                readyState: "READY",
                created: 1700000000000,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    globalThis.fetch = fetchMock;

    const projRes = await fetchProjectVercelDeployments({
      vercelProjectId: "prj_custom_app",
      limit: 5,
    });
    expect(projRes.configured).toBe(true);
    expect(projRes.deployments[0]?.projectId).toBe("prj_custom_app");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("projectId=prj_custom_app"),
      expect.any(Object),
    );

    await fetchPlatformVercelDeployments({ limit: 3 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining("projectId=prj_central_devspace"),
      expect.any(Object),
    );
  });
});
