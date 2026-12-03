import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { parseModeWrite } from "@/lib/parse"
import { createMode, listModes } from "@/lib/store"

export async function GET(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  return Response.json({ modes: await listModes(db, userId()) })
}

export async function POST(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  if (!body) return jsonError("Проверьте поля", 400)
  const created = await createMode(db, userId(), parseModeWrite(body))
  if (!created.ok) return jsonError(created.error, 400)
  return Response.json({ mode: created.mode }, { status: 201 })
}
