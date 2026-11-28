import { NextRequest, NextResponse } from "next/server";

const NONCE_COOKIE = "vixt-google-nonce";

/** Inicia o fluxo OAuth com Google (implicit flow, response_type=id_token). */
export async function GET(req: NextRequest) {
  // Fonte canônica: GOOGLE_CLIENT_ID (servidor). NEXT_PUBLIC_ é apenas fallback.
  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId) {
    return NextResponse.redirect(new URL("/login?error=google_not_configured", req.url));
  }

  const baseUrl = process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const redirectUri = `${baseUrl.replace(/\/$/, "")}/auth/google/callback`;
  const nonce = crypto.randomUUID();

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "id_token",
    scope: "openid email profile",
    nonce,
    prompt: "select_account",
  });

  const res = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  // Cookie curto (5 min), httpOnly e sameSite=lax para validar o nonce no callback.
  res.cookies.set(NONCE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 300,
    path: "/",
  });
  return res;
}
