import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { parseReminderWrite } from "@/lib/parse"
import { deleteReminder, getReminder, updateReminder } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function GET(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const reminder = await getReminder(db, userId(), id)
  if (!reminder) return jsonError("Напоминание не найдено", 404)
  return Response.json({ reminder })
}

export async function PATCH(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const updated = await updateReminder(db, userId(), id, parseReminderWrite(body))
  if (!updated.ok) return jsonError(updated.error, updated.status)
  return Response.json({ reminder: updated.reminder })
}

export async function DELETE(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const removed = await deleteReminder(db, userId(), id)
  if (!removed) return jsonError("Напоминание не найдено", 404)
  return Response.json({ ok: true })
}
