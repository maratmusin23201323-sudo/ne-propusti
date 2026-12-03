import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, userId } from "@/lib/http"
import { buildIcs } from "@/lib/ics"
import { getReminder } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function GET(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const reminder = await getReminder(db, userId(), id)
  if (!reminder) return jsonError("Напоминание не найдено", 404)
  const body = buildIcs(reminder)
  const filename = encodeURIComponent(`${reminder.title.slice(0, 40) || "napominanie"}.ics`)
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="napominanie.ics"; filename*=UTF-8''${filename}`,
    },
  })
}
