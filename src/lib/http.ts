import { connection } from "next/server"
import { currentUserId, getDb, type AppDb } from "./db"

export async function bindRequest(): Promise<AppDb> {
  await connection()
  return getDb()
}

export function userId(): string {
  return currentUserId()
}

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = (await request.json()) as unknown
    if (!value || typeof value !== "object" || Array.isArray(value)) return null
    return value as Record<string, unknown>
  } catch {
    return null
  }
}
