import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  ADMIN_COOKIE_NAME,
  createSessionToken,
  isAdminLoginConfigured,
  verifyAdminCredentials,
} from "@/lib/auth";
import { TOO_MANY_REQUESTS, clientIp, rateLimit } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  try {
    // Brute-force guard: 8 attempts per 15 minutes from one address
    if (!rateLimit(`login:${clientIp(request)}`, 8, 15 * 60 * 1000)) {
      return NextResponse.json({ error: TOO_MANY_REQUESTS }, { status: 429 });
    }

    if (!isAdminLoginConfigured()) {
      console.error("Admin login is not configured: set ADMIN_PASSWORD and ADMIN_SESSION_SECRET");
      return NextResponse.json(
        { error: "O acesso dos anfitriões ainda não foi configurado." },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username.trim() || !password) {
      return NextResponse.json({ error: "Informe o usuário e a senha." }, { status: 400 });
    }

    const user = verifyAdminCredentials(username, password);
    if (!user) {
      return NextResponse.json({ error: "Usuário ou senha incorretos." }, { status: 401 });
    }

    const cookieStore = await cookies();
    cookieStore.set(ADMIN_COOKIE_NAME, createSessionToken(user), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60, // 30 days
      path: "/",
    });

    return NextResponse.json({
      success: true,
      username: user.charAt(0).toUpperCase() + user.slice(1),
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "Erro interno no servidor." }, { status: 500 });
  }
}
