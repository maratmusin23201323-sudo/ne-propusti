import { setPin, unlockPin } from "@/lib/auth"
import { currentUserId } from "@/lib/db"
import { sessionCookie } from "@/lib/guard"
import { bindRequest, jsonError, readJson } from "@/lib/http"

export async function POST(request: Request) {
  const db = await bindRequest()
  const body = await readJson(request)
  const pin = typeof body?.pin === "string" ? body.pin : ""
  const again = typeof body?.again === "string" ? body.again : ""
  if (pin !== again) return jsonError("Коды не совпали", 400)
  const created = await setPin(db, currentUserId(), pin)
  if (!created.ok) return jsonError(created.error, 400)
  const session = await unlockPin(db, currentUserId(), pin)
  if (!session.ok) return jsonError(session.error, session.status)
  const response = Response.json({ ok: true })
  response.headers.set("Set-Cookie", sessionCookie(session.token, request))
  return response
}
