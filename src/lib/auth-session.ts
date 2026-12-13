// Keep this module usable by both Edge middleware and the Node auth handler.
export const sessionMaxAge = 30 * 24 * 60 * 60;

// Cookies are shared across localhost ports. Leave deployed cookie names intact.
function localCookies() {
  if (process.env.NODE_ENV !== "development" || !process.env.NEXTAUTH_URL) return;
  const url = new URL(process.env.NEXTAUTH_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return;

  const secure = url.protocol === "https:";
  const port = url.port || (secure ? "443" : "80");
  const prefix = `${secure ? "__Secure-" : ""}any-documentation.${port}`;
  const options = { httpOnly: true, sameSite: "lax" as const, path: "/", secure };
  return {
    sessionToken: { name: `${prefix}.session-token`, options },
    csrfToken: { name: `${prefix}.csrf-token`, options },
    callbackUrl: { name: `${prefix}.callback-url`, options },
  };
}

export const authCookies = localCookies();
