import { NextRequest, NextResponse } from "next/server";
import { verifySession } from "@/lib/session-token";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const token = request.cookies.get("sorteio_session")?.value;
  const session = token ? await verifySession(token) : null;

  if (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login")) {
    if (!session || session.role !== "ADMIN") return NextResponse.redirect(new URL("/admin/login", request.url));
  } else if ((pathname.startsWith("/dashboard") || pathname.startsWith("/payment") || pathname.startsWith("/perfil")) && !session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/payment/:path*", "/perfil/:path*", "/admin/:path*"],
};
