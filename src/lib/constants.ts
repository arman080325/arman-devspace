export const SESSION_COOKIE_NAME = "arman_devspace_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  "oauth-failed": "Social authentication could not be completed. Please try again.",
  "oauth-not-configured":
    "Social sign-in is temporarily unavailable. Please sign in with email and password.",
  "oauth-provider-disabled":
    "This social sign-in option is temporarily disabled or not configured. Please sign in with email and password.",
  "oauth-access-denied":
    "Authentication was cancelled or access was denied. Please try again.",
  "oauth-missing-code": "Missing authorization code from authentication provider.",
  "session-expired": "Your session has expired. Please sign in again.",
  "unverified-email":
    "Email address verification is required by the authentication provider. Please verify your email with Google or GitHub before signing in.",
};
