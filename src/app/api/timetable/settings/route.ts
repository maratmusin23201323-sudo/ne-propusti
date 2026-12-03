import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { updateTimetableSettings, type SettingsPatch } from "@/lib/timetable"

export async function PATCH(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const patch: SettingsPatch = {}
  if (typeof body.enabled === "boolean") patch.enabled = body.enabled
  if (typeof body.modeId === "string" || body.modeId === null) patch.modeId = body.modeId as string | null
  if (typeof body.pauseUntil === "string" || body.pauseUntil === null) patch.pauseUntil = body.pauseUntil as string | null
  if (Array.isArray(body.bells)) patch.bells = body.bells
  if (typeof body.timezone === "string") patch.timezone = body.timezone
  const updated = await updateTimetableSettings(db, userId(), patch)
  if (!updated.ok) return jsonError(updated.error, 400)
  return Response.json(updated.timetable)
}
