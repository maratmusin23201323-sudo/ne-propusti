import { connection } from "next/server"
import { pinStatus, SESSION_COOKIE, sessionUser } from "./auth"
import { currentUserId, getDb } from "./db"

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || ""
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key === name) return decodeURIComponent(rest.join("="))
  }
  return null
}

export function sessionCookie(token: string, request: Request): string {
  const forwarded = request.headers.get("x-forwarded-proto")
  const proto = forwarded || new URL(request.url).protocol.replace(":", "")
  const secure = proto === "https" ? "; Secure" : ""
  const maxAge = 400 * 24 * 60 * 60
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`
}

/** Data routes require the long-lived device session. Push sending does not use this. */
export async function requireSession(request: Request): Promise<Response | null> {
  await connection()
  const db = await getDb()
  const user = await sessionUser(db, readCookie(request, SESSION_COOKIE))
  if (user !== currentUserId()) {
    const status = await pinStatus(db, currentUserId())
    return Response.json(
      { error: status.pinSet ? "Введите код" : "Сначала задайте код", code: "auth" },
      { status: 401 },
    )
  }
  return null
}
