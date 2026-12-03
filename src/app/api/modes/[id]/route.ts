import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { parseModeWrite } from "@/lib/parse"
import { deleteMode, updateMode } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const updated = await updateMode(db, userId(), id, parseModeWrite(body))
  if (!updated.ok) return jsonError(updated.error, updated.status)
  return Response.json({ mode: updated.mode })
}

export async function DELETE(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const removed = await deleteMode(db, userId(), id)
  if (!removed.ok) return jsonError(removed.error, removed.status)
  return Response.json({ ok: true })
}
