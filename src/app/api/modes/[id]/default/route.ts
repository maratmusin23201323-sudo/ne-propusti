import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, userId } from "@/lib/http"
import { setDefaultMode } from "@/lib/store"

type Context = { params: Promise<{ id: string }> }

export async function POST(request: Request, context: Context) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const { id } = await context.params
  const mode = await setDefaultMode(db, userId(), id)
  if (!mode) return jsonError("Режим не найден", 404)
  return Response.json({ mode })
}
