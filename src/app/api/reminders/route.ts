import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { parseReminderWrite } from "@/lib/parse"
import { createReminder, listModes, listReminders } from "@/lib/store"

export async function GET(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const now = new Date()
  return Response.json({
    serverNow: now.toISOString(),
    reminders: await listReminders(db, userId(), now),
    modes: await listModes(db, userId()),
  })
}

export async function POST(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const created = await createReminder(db, userId(), parseReminderWrite(body))
  if (!created.ok) return jsonError(created.error, 400)
  return Response.json({ reminder: created.reminder }, { status: 201 })
}
