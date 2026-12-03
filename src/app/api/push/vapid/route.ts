import { requireSession } from "@/lib/guard"
import { bindRequest } from "@/lib/http"
import { getVapidKeys } from "@/lib/push"

export async function GET(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const keys = await getVapidKeys(db)
  return Response.json({ publicKey: keys.publicKey })
}
