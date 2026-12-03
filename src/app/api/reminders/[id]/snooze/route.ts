import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { snoozeReminder } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const body = (await readJson(request)) ?? {}
  const minutes = typeof body.minutes === "number" ? body.minutes : 10
  const result = await snoozeReminder(db, userId(), id, minutes)
  if (!result.ok) return jsonError(result.error, result.status)
  return Response.json({ ok: true, reminder: result.reminder })
}
