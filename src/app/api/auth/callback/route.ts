import { NextResponse } from "next/server";
import { getSafeRedirectPath } from "@/lib/api-helpers";
import { setSessionCookie } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { syncExternalAuthUser } from "@/services/devspace-store";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const rawTarget = searchParams.get("next") ?? searchParams.get("redirect");
  const nextPath = getSafeRedirectPath(rawTarget, "/dashboard");

  const errorParam = searchParams.get("error");
  const errorDescription = searchParams.get("error_description")?.toLowerCase() || "";

  if (errorParam) {
    if (
      errorParam === "unsupported_provider" ||
      errorDescription.includes("not enabled") ||
      errorDescription.includes("unsupported provider")
    ) {
      return NextResponse.redirect(
        new URL("/login?error=oauth-provider-disabled", origin),
      );
    }
    if (
      errorParam === "access_denied" ||
      errorDescription.includes("cancelled") ||
      errorDescription.includes("denied")
    ) {
      return NextResponse.redirect(new URL("/login?error=oauth-access-denied", origin));
    }
    return NextResponse.redirect(new URL("/login?error=oauth-failed", origin));
  }

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=oauth-missing-code", origin));
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(new URL("/login?error=oauth-not-configured", origin));
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user || !data.user.email) {
    const errorMsg = error?.message?.toLowerCase() || "";
    if (errorMsg.includes("not enabled") || errorMsg.includes("unsupported provider")) {
      return NextResponse.redirect(
        new URL("/login?error=oauth-provider-disabled", origin),
      );
    }
    return NextResponse.redirect(new URL("/login?error=oauth-failed", origin));
  }

  const displayName =
    (typeof data.user.user_metadata?.full_name === "string" &&
      data.user.user_metadata.full_name) ||
    (typeof data.user.user_metadata?.name === "string" && data.user.user_metadata.name) ||
    data.user.email.split("@")[0] ||
    "Developer";

  // Strict provider-verified email check: only trust provider-controlled email_confirmed_at.
  // Never trust user_metadata.email_verified which could be set by arbitrary OAuth payload or user metadata.
  const isEmailVerified =
    typeof data.user.email_confirmed_at === "string" &&
    data.user.email_confirmed_at.trim().length > 0;

  try {
    const sessionUser = await syncExternalAuthUser({
      email: data.user.email,
      name: displayName,
      supabaseId: data.user.id,
      isEmailVerified,
    });

    await setSessionCookie(sessionUser);

    return NextResponse.redirect(new URL(nextPath, origin));
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "UNVERIFIED_EMAIL_LINK_PREVENTED") {
      return NextResponse.redirect(new URL("/login?error=unverified-email", origin));
    }
    return NextResponse.redirect(new URL("/login?error=oauth-failed", origin));
  }
}
