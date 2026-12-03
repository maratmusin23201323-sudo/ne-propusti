import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { listModes } from "@/lib/store"
import { getTimetable, saveTimetable } from "@/lib/timetable"

export async function GET(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  return Response.json({ ...(await getTimetable(db, userId())), modes: await listModes(db, userId()) })
}

/** Replaces the whole timetable with the list the person confirmed. */
export async function PUT(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const saved = await saveTimetable(db, userId(), {
    lessons: body.lessons,
    timezone: typeof body.timezone === "string" ? body.timezone : undefined,
  })
  if (!saved.ok) return jsonError(saved.error, 400)
  return Response.json(saved.timetable)
}
