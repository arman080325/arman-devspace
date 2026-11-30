import React from "react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { GET as handleOAuthCallback } from "@/app/api/auth/callback/route";
import { AuthForm } from "@/components/auth/auth-form";
import * as authModule from "@/lib/auth";
import { AUTH_ERROR_MESSAGES } from "@/lib/constants";
import * as supabaseClientModule from "@/lib/supabase/client";
import * as supabaseServerModule from "@/lib/supabase/server";
import * as devspaceStoreModule from "@/services/devspace-store";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
  usePathname: () => "/login",
}));

describe("Milestone 11 — Social Authentication Integration & Redesign", () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockRefresh.mockClear();
    vi.restoreAllMocks();
    vi.spyOn(authModule, "setSessionCookie").mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Authentication UI Redesign & Vendor Disclosure Remediation", () => {
    it("renders Google and GitHub social auth buttons above the credentials form on login", () => {
      render(<AuthForm mode="login" />);

      const googleBtn = screen.getByRole("button", { name: /Continue with Google/i });
      const githubBtn = screen.getByRole("button", { name: /Continue with GitHub/i });
      const divider = screen.getByRole("separator", { name: /Or continue with email/i });
      const submitBtn = screen.getByRole("button", { name: /^Sign in$/i });

      expect(googleBtn).toBeInTheDocument();
      expect(githubBtn).toBeInTheDocument();
      expect(divider).toBeInTheDocument();
      expect(divider).toHaveTextContent("OR CONTINUE WITH EMAIL");
      expect(submitBtn).toBeInTheDocument();

      // Ensure social buttons are placed above the email/password form
      expect(
        googleBtn.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        divider.compareDocumentPosition(submitBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      // Audit: No vendor disclosure "Supabase" in user-facing rendered UI
      expect(document.body.textContent).not.toContain("Supabase");
      expect(document.body.textContent).not.toContain("Supabase OAuth");
    });

    it("renders Google and GitHub social auth buttons on register with consistent styling and no vendor disclosure", () => {
      render(<AuthForm mode="register" />);

      const googleBtn = screen.getByRole("button", { name: /Continue with Google/i });
      const githubBtn = screen.getByRole("button", { name: /Continue with GitHub/i });
      const divider = screen.getByRole("separator", { name: /Or continue with email/i });
      const createAccountBtn = screen.getByRole("button", {
        name: /Create workspace account/i,
      });

      expect(googleBtn).toBeInTheDocument();
      expect(githubBtn).toBeInTheDocument();
      expect(divider).toBeInTheDocument();
      expect(createAccountBtn).toBeInTheDocument();

      // Verify no vendor leaks
      expect(document.body.textContent).not.toContain("Supabase");
    });

    it("displays friendly error message when initialError is provided from route error query param", () => {
      render(
        <AuthForm
          mode="login"
          initialError={AUTH_ERROR_MESSAGES["oauth-provider-disabled"]}
        />,
      );

      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(
        "This social sign-in option is temporarily disabled or not configured. Please sign in with email and password.",
      );
    });
  });

  describe("Client-side OAuth Initiation & Provider Error Handling", () => {
    it("initiates Google OAuth with correct redirect URL and handles disabled provider error gracefully", async () => {
      const mockSignInWithOAuth = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Unsupported provider: provider is not enabled" },
      });

      vi.spyOn(supabaseClientModule, "createSupabaseBrowserClient").mockReturnValue({
        auth: {
          signInWithOAuth: mockSignInWithOAuth,
        },
      } as unknown as ReturnType<
        typeof supabaseClientModule.createSupabaseBrowserClient
      >);

      render(<AuthForm mode="login" redirectTo="/projects" hasExplicitRedirect={true} />);

      const googleBtn = screen.getByRole("button", { name: /Continue with Google/i });
      fireEvent.click(googleBtn);

      await waitFor(() => {
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: expect.stringContaining("/api/auth/callback?next=%2Fprojects"),
          },
        });
      });

      // Friendly, actionable error is shown without crashing or hanging
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "This social sign-in option is temporarily disabled or not configured. Please sign in with email and password.",
      );
    });

    it("initiates GitHub OAuth requesting email and user scopes and handles cancellation", async () => {
      const mockSignInWithOAuth = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "user cancelled access_denied" },
      });

      vi.spyOn(supabaseClientModule, "createSupabaseBrowserClient").mockReturnValue({
        auth: {
          signInWithOAuth: mockSignInWithOAuth,
        },
      } as unknown as ReturnType<
        typeof supabaseClientModule.createSupabaseBrowserClient
      >);

      render(<AuthForm mode="login" />);

      const githubBtn = screen.getByRole("button", { name: /Continue with GitHub/i });
      fireEvent.click(githubBtn);

      await waitFor(() => {
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "github",
          options: {
            redirectTo: expect.stringContaining("/api/auth/callback"),
            scopes: "read:user user:email",
          },
        });
      });

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "GitHub authentication was cancelled.",
      );
    });

    it("shows friendly notification if Supabase client is not configured", async () => {
      vi.spyOn(supabaseClientModule, "createSupabaseBrowserClient").mockReturnValue(null);

      render(<AuthForm mode="login" />);

      const googleBtn = screen.getByRole("button", { name: /Continue with Google/i });
      fireEvent.click(googleBtn);

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Google sign-in is temporarily unavailable. Please sign in with email and password.",
      );
    });
  });

  describe("Server OAuth Callback (/api/auth/callback)", () => {
    it("redirects to login with oauth-provider-disabled when error is unsupported_provider", async () => {
      const req = new NextRequest(
        "http://localhost:3000/api/auth/callback?error=unsupported_provider&error_description=Unsupported+provider%3A+provider+is+not+enabled",
      );
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "http://localhost:3000/login?error=oauth-provider-disabled",
      );
    });

    it("redirects to login with oauth-access-denied when user cancels OAuth", async () => {
      const req = new NextRequest(
        "http://localhost:3000/api/auth/callback?error=access_denied&error_description=The+user+has+denied+your+application+access",
      );
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "http://localhost:3000/login?error=oauth-access-denied",
      );
    });

    it("redirects to login with oauth-missing-code when code is omitted", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/callback");
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "http://localhost:3000/login?error=oauth-missing-code",
      );
    });

    it("exchanges valid code for session, syncs user, and redirects to safe next path", async () => {
      const mockExchangeCode = vi.fn().mockResolvedValue({
        data: {
          user: {
            id: "sb-user-123",
            email: "developer@example.com",
            email_confirmed_at: "2026-11-30T12:00:00Z",
            user_metadata: { full_name: "Arman Developer" },
          },
        },
        error: null,
      });

      vi.spyOn(supabaseServerModule, "createSupabaseServerClient").mockResolvedValue({
        auth: {
          exchangeCodeForSession: mockExchangeCode,
        },
      } as unknown as Awaited<
        ReturnType<typeof supabaseServerModule.createSupabaseServerClient>
      >);

      vi.spyOn(devspaceStoreModule, "syncExternalAuthUser").mockResolvedValue({
        id: "sb-user-123",
        email: "developer@example.com",
        name: "Arman Developer",
        role: "developer",
      });

      const req = new NextRequest(
        "http://localhost:3000/api/auth/callback?code=mock-auth-code&next=/settings%3Fsection%3Dintegrations",
      );
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "http://localhost:3000/settings?section=integrations",
      );
      expect(mockExchangeCode).toHaveBeenCalledWith("mock-auth-code");
    });

    it("prevents open redirect via next parameter in OAuth callback", async () => {
      const mockExchangeCode = vi.fn().mockResolvedValue({
        data: {
          user: {
            id: "sb-user-456",
            email: "dev@example.com",
            email_confirmed_at: "2026-11-30T12:00:00Z",
            user_metadata: {},
          },
        },
        error: null,
      });

      vi.spyOn(supabaseServerModule, "createSupabaseServerClient").mockResolvedValue({
        auth: {
          exchangeCodeForSession: mockExchangeCode,
        },
      } as unknown as Awaited<
        ReturnType<typeof supabaseServerModule.createSupabaseServerClient>
      >);

      vi.spyOn(devspaceStoreModule, "syncExternalAuthUser").mockResolvedValue({
        id: "sb-user-456",
        email: "dev@example.com",
        name: "dev",
        role: "developer",
      });

      const req = new NextRequest(
        "http://localhost:3000/api/auth/callback?code=mock-auth-code&next=https://attacker.com/steal",
      );
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      // Fallback to safe /dashboard path
      expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
    });

    it("redirects to login with unverified-email when account linking is prevented for unverified email", async () => {
      const mockExchangeCode = vi.fn().mockResolvedValue({
        data: {
          user: {
            id: "sb-unverified-789",
            email: "existing@example.com",
            email_confirmed_at: null, // Unverified by provider
            user_metadata: {},
          },
        },
        error: null,
      });

      vi.spyOn(supabaseServerModule, "createSupabaseServerClient").mockResolvedValue({
        auth: {
          exchangeCodeForSession: mockExchangeCode,
        },
      } as unknown as Awaited<
        ReturnType<typeof supabaseServerModule.createSupabaseServerClient>
      >);

      vi.spyOn(devspaceStoreModule, "syncExternalAuthUser").mockRejectedValue(
        new Error("UNVERIFIED_EMAIL_LINK_PREVENTED"),
      );

      const req = new NextRequest(
        "http://localhost:3000/api/auth/callback?code=mock-auth-code",
      );
      const res = await handleOAuthCallback(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "http://localhost:3000/login?error=unverified-email",
      );
    });
  });
});
