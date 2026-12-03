// @vitest-environment node

import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getProjectDeployments } from "@/app/api/projects/[slug]/deployments/route";
import * as authModule from "@/lib/auth";
import { projectProgressUpdateSchema } from "@/lib/validations";
import * as devspaceStore from "@/services/devspace-store";
import * as githubService from "@/services/github";
import * as jsonStore from "@/services/json-store";
import * as vercelService from "@/services/vercel";

describe("Milestone 12.3C.1 — Project-Level Vercel Mapping & Isolation", () => {
  const storePath = path.join(process.cwd(), "data", "devspace-store.json");
  const originalEnv = process.env;

  beforeEach(async () => {
    process.env = { ...originalEnv };
    await fs.rm(storePath, { force: true }).catch(() => {});
  });

  afterEach(async () => {
    process.env = originalEnv;
    vi.restoreAllMocks();
    await fs.rm(storePath, { force: true }).catch(() => {});
  });

  describe("Validation Schema (projectProgressUpdateSchema)", () => {
    it("accepts and trims valid Vercel project IDs and allows clearing with empty string or null", () => {
      const valid = projectProgressUpdateSchema.safeParse({
        vercelProjectId: "  prj_abc123_XYZ-99  ",
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.vercelProjectId).toBe("prj_abc123_XYZ-99");
      }

      const clearedEmpty = projectProgressUpdateSchema.safeParse({
        vercelProjectId: "",
      });
      expect(clearedEmpty.success).toBe(true);

      const clearedNull = projectProgressUpdateSchema.safeParse({
        vercelProjectId: null,
      });
      expect(clearedNull.success).toBe(true);
    });

    it("rejects invalid Vercel project IDs containing URLs, spaces, or query injection characters", () => {
      for (const bad of [
        "https://vercel.com/arman/app",
        "prj_123&teamId=evil",
        "prj 123",
        "../other",
      ]) {
        const res = projectProgressUpdateSchema.safeParse({ vercelProjectId: bad });
        expect(res.success).toBe(false);
      }
    });
  });

  describe("User-Scoped Persistence & Backward Compatibility (JSON Store)", () => {
    it("isolates vercelProjectId per user, supports clearing, and preserves existing progress fields", async () => {
      await jsonStore.updateProjectProgress("user-a", "project-1", {
        status: "in-development",
        deploymentUrl: "https://bookstore-a.vercel.app",
        vercelProjectId: "prj_user_a_bookstore",
      });

      // Partial update without vercelProjectId preserves existing mapping
      const afterPartial = await jsonStore.updateProjectProgress("user-a", "project-1", {
        bookmarked: true,
      });
      expect(afterPartial.vercelProjectId).toBe("prj_user_a_bookstore");
      expect(afterPartial.deploymentUrl).toBe("https://bookstore-a.vercel.app");
      expect(afterPartial.bookmarked).toBe(true);

      // User B sees no leakage from User A's mapping
      const userBDetail = await jsonStore.getProjectDetail("online-bookstore", "user-b");
      expect(userBDetail?.progress?.vercelProjectId).toBeNull();
      expect(userBDetail?.project.vercelProjectId).toBeNull();

      // Clearing User A's mapping resets to null
      const cleared = await jsonStore.updateProjectProgress("user-a", "project-1", {
        vercelProjectId: null,
      });
      expect(cleared.vercelProjectId).toBeNull();
    });
  });

  describe("GET /api/projects/[slug]/deployments Route Isolation", () => {
    it("returns unconfigured Vercel state for unmapped project even when central VERCEL_PROJECT_ID is set", async () => {
      process.env.VERCEL_TOKEN = "token-secret";
      process.env.VERCEL_PROJECT_ID = "prj_central_devspace";

      vi.spyOn(authModule, "getSessionUser").mockResolvedValue({
        id: "user-1",
        email: "dev@example.com",
        name: "Dev",
        role: "developer",
      });
      vi.spyOn(devspaceStore, "getProjectDetail").mockResolvedValue({
        project: {
          id: "project-1",
          number: 1,
          slug: "online-bookstore",
          title: "Online Bookstore",
          description: "Desc",
          difficulty: "beginner",
          category: "E-Commerce",
          originalRepoUrl: "https://github.com/org/bookstore",
          verifiedRepoUrl: null,
          technologies: [],
          status: "awaiting",
          verificationStatus: "verified",
          isPlaceholder: false,
          learningObjectives: [],
          existingFeatures: [],
          missingFeatures: [],
          recommendedStack: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        progress: {
          projectId: "project-1",
          userId: "user-1",
          status: "awaiting",
          completionPercentage: 0,
          localClonePath: null,
          deploymentUrl: null,
          vercelProjectId: null,
          originalArchitecture: null,
          modernizationArchitecture: null,
          technicalDocumentation: null,
          testingSummary: null,
          startedAt: null,
          completedAt: null,
          lastAccessedAt: new Date().toISOString(),
          notes: [],
          tasks: [],
          roadmap: [],
          milestones: [],
          screenshots: [],
          deployments: [],
          activities: [],
          bookmarked: false,
        },
      });
      vi.spyOn(githubService, "fetchRepositoryWorkflowRuns").mockResolvedValue({
        available: false,
        totalCount: 0,
        runs: [],
      });

      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;

      const res = await getProjectDeployments(
        new Request("http://localhost:3000/api/projects/online-bookstore/deployments"),
        { params: Promise.resolve({ slug: "online-bookstore" }) },
      );

      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        vercel: { configured: boolean; deployments: unknown[] };
      };
      expect(json.vercel).toEqual({ configured: false, deployments: [] });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("retrieves deployments strictly for the project-specific vercelProjectId when mapped", async () => {
      process.env.VERCEL_TOKEN = "token-secret";
      process.env.VERCEL_PROJECT_ID = "prj_central_devspace";

      vi.spyOn(authModule, "getSessionUser").mockResolvedValue({
        id: "user-1",
        email: "dev@example.com",
        name: "Dev",
        role: "developer",
      });
      vi.spyOn(devspaceStore, "getProjectDetail").mockResolvedValue({
        project: {
          id: "project-1",
          number: 1,
          slug: "online-bookstore",
          title: "Online Bookstore",
          description: "Desc",
          difficulty: "beginner",
          category: "E-Commerce",
          originalRepoUrl: "https://github.com/org/bookstore",
          verifiedRepoUrl: null,
          technologies: [],
          status: "in-development",
          verificationStatus: "verified",
          isPlaceholder: false,
          learningObjectives: [],
          existingFeatures: [],
          missingFeatures: [],
          recommendedStack: [],
          vercelProjectId: "prj_bookstore_prod",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        progress: {
          projectId: "project-1",
          userId: "user-1",
          status: "in-development",
          completionPercentage: 25,
          localClonePath: null,
          deploymentUrl: null,
          vercelProjectId: "prj_bookstore_prod",
          originalArchitecture: null,
          modernizationArchitecture: null,
          technicalDocumentation: null,
          testingSummary: null,
          startedAt: null,
          completedAt: null,
          lastAccessedAt: new Date().toISOString(),
          notes: [],
          tasks: [],
          roadmap: [],
          milestones: [],
          screenshots: [],
          deployments: [],
          activities: [],
          bookmarked: false,
        },
      });
      vi.spyOn(githubService, "fetchRepositoryWorkflowRuns").mockResolvedValue({
        available: false,
        totalCount: 0,
        runs: [],
      });

      const projSpy = vi
        .spyOn(vercelService, "fetchProjectVercelDeployments")
        .mockResolvedValue({
          configured: true,
          deployments: [
            {
              uid: "dpl_bookstore_1",
              projectId: "prj_bookstore_prod",
              name: "my-bookstore",
              url: "https://my-bookstore.vercel.app",
              state: "READY",
              created: 1700000000000,
            },
          ],
        });

      const res = await getProjectDeployments(
        new Request("http://localhost:3000/api/projects/online-bookstore/deployments"),
        { params: Promise.resolve({ slug: "online-bookstore" }) },
      );

      expect(res.status).toBe(200);
      expect(projSpy).toHaveBeenCalledWith({
        vercelProjectId: "prj_bookstore_prod",
        limit: 5,
      });
      const json = (await res.json()) as {
        vercel: { configured: boolean; deployments: Array<{ uid: string }> };
      };
      expect(json.vercel.configured).toBe(true);
      expect(json.vercel.deployments[0]?.uid).toBe("dpl_bookstore_1");
    });
  });
});
