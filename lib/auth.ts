import { cookies } from "next/headers";
import { SignJWT } from "jose";
import { db } from "@/lib/db";
import { sessionSecret, verifySession } from "@/lib/session-token";

export async function createSession(user: { id: string; role: "USER" | "ADMIN" }) {
  const token = await new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(sessionSecret());
  (await cookies()).set("sorteio_session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSession() {
  (await cookies()).delete("sorteio_session");
}

export async function getCurrentUser() {
  const token = (await cookies()).get("sorteio_session")?.value;
  if (!token) return null;
  const session = await verifySession(token);
  if (!session) return null;
  return db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, name: true, email: true, role: true, instagramHandle: true, xHandle: true, profileCompleted: true, avatarUrl: true, avatarImageId: true },
  });
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new Error("FORBIDDEN");
  return user;
}
