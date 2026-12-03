export type PushKind = "advance" | "due" | "nag" | "snooze"

export type PushMessage = {
  title: string
  body: string
  icon: string
  badge: string
  tag: string
  renotify: true
  silent: false
  lang: "ru"
  requireInteraction: true
  reminderId: string
  occurrenceKey: string
  kind: PushKind
  advanceMinutes?: number
  snoozeMinutes: number
  /** The mode wants the in-app siren; the app shows a full-screen alarm when opened. */
  siren: boolean
  lesson: boolean
  url: string
  actions: { action: "done" | "snooze"; title: string }[]
}

export function buildPushPayload(input: {
  reminderId: string
  title: string
  body: string
  kind: PushKind
  occurrenceKey: string
  advanceMinutes?: number
  snoozeMinutes?: number
  siren?: boolean
  lesson?: boolean
}): PushMessage {
  const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  return {
    title: input.title,
    body: input.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    // A fresh tag on every send so phones play a sound instead of replacing quietly.
    tag: `${input.kind}:${input.reminderId}:${input.occurrenceKey}:${nonce}`,
    renotify: true,
    silent: false,
    lang: "ru",
    requireInteraction: true,
    reminderId: input.reminderId,
    occurrenceKey: input.occurrenceKey,
    kind: input.kind,
    advanceMinutes: input.advanceMinutes,
    snoozeMinutes: input.snoozeMinutes ?? 10,
    siren: Boolean(input.siren),
    lesson: Boolean(input.lesson),
    url: `/?reminder=${encodeURIComponent(input.reminderId)}&speak=1${input.siren ? "&siren=1" : ""}&n=${nonce}`,
    actions: [
      { action: "done", title: "Сделано" },
      { action: "snooze", title: "Отложить" },
    ],
  }
}

export function ttlSeconds(kind: PushKind, intervalMinutes: number): number {
  if (kind === "nag") return Math.max(intervalMinutes, 2) * 60
  return 12 * 60 * 60
}
