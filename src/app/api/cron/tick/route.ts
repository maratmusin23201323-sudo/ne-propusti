import { bindRequest, jsonError } from "@/lib/http"
import { runTick } from "@/lib/tick"

// The scheduler sends pushes itself and does not ask for the PIN.
// This HTTP hook is only for an external cron, and it uses CRON_SECRET.
export async function POST(request: Request) {
  const db = await bindRequest()
  const secret = process.env.CRON_SECRET
  const header = request.headers.get("authorization")
  if (!secret || header !== `Bearer ${secret}`) return jsonError("Нет доступа", 401)
  const result = await runTick(db, { now: new Date() })
  return Response.json(result)
}
