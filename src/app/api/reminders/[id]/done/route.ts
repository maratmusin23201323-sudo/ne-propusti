import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { completeReminder } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const body = (await readJson(request)) ?? {}
  const occurrenceKey = typeof body.occurrenceKey === "string" ? body.occurrenceKey : null
  const result = await completeReminder(db, userId(), id, occurrenceKey)
  if (!result.ok) return jsonError(result.error, result.status)
  return Response.json({
    ok: true,
    already: result.already,
    followup: result.followup,
    reminder: result.reminder,
  })
}
