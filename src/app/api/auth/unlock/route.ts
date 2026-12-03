import { unlockPin } from "@/lib/auth"
import { currentUserId } from "@/lib/db"
import { sessionCookie } from "@/lib/guard"
import { bindRequest, readJson } from "@/lib/http"

export async function POST(request: Request) {
  const db = await bindRequest()
  const body = await readJson(request)
  const pin = typeof body?.pin === "string" ? body.pin : ""
  const result = await unlockPin(db, currentUserId(), pin)
  if (!result.ok) {
    return Response.json({ error: result.error, retryAfter: result.retryAfter }, {
      status: result.status,
      headers: result.retryAfter ? { "Retry-After": String(result.retryAfter) } : undefined,
    })
  }
  const response = Response.json({ ok: true })
  response.headers.set("Set-Cookie", sessionCookie(result.token, request))
  return response
}
