import { changePin } from "@/lib/auth"
import { currentUserId } from "@/lib/db"
import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson } from "@/lib/http"

export async function POST(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  const pin = typeof body?.pin === "string" ? body.pin : ""
  const again = typeof body?.again === "string" ? body.again : ""
  if (pin !== again) return jsonError("Коды не совпали", 400)
  const changed = await changePin(db, currentUserId(), pin)
  if (!changed.ok) return jsonError(changed.error, 400)
  return Response.json({ ok: true })
}
