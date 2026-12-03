export class AuthError extends Error {
  constructor() {
    super("Введите код")
    this.name = "AuthError"
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (response.status === 401) throw new AuthError()
  if (!response.ok) {
    throw new Error(data.error || "Не получилось. Попробуйте ещё раз.")
  }
  return data as T
}

export function isIos(): boolean {
  const ua = navigator.userAgent
  if (/iPad|iPhone|iPod/i.test(ua)) return true
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1
}

export function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent)
}

export type PhonePlatform = "ios" | "android" | "other"

export function phonePlatform(): PhonePlatform {
  if (isIos()) return "ios"
  if (isAndroid()) return "android"
  return "other"
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  )
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return
  void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
  const raw = window.atob(base64)
  const output = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index++) output[index] = raw.charCodeAt(index)
  return output
}

export type PushAvailability = "unsupported" | "needs-install" | "denied" | "prompt" | "subscribed"

export async function pushAvailability(): Promise<PushAvailability> {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "unsupported"
  }
  if (isIos() && !isStandalone()) return "needs-install"
  if (Notification.permission === "denied") return "denied"
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  if (subscription && Notification.permission === "granted") return "subscribed"
  return "prompt"
}

export async function enablePush(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const availability = await pushAvailability()
  if (availability === "unsupported") {
    return { ok: false, reason: "Этот браузер не умеет присылать уведомления." }
  }
  if (availability === "needs-install") {
    return { ok: false, reason: "Сначала добавьте значок на экран «Домой» и откройте его." }
  }
  const permission = await Notification.requestPermission()
  if (permission !== "granted") {
    return {
      ok: false,
      reason: isAndroid()
        ? "Уведомления запрещены. На Android: Настройки → Приложения → Не пропусти → Уведомления."
        : "Уведомления запрещены. На iPhone: Настройки → Уведомления → Не пропусти.",
    }
  }
  const registration = await navigator.serviceWorker.ready
  const keyResponse = await fetch("/api/push/vapid")
  const keyJson = (await keyResponse.json()) as { publicKey?: string }
  if (!keyJson.publicKey) return { ok: false, reason: "Сервер ещё не готов отправлять уведомления." }
  let subscription: PushSubscription | null = null
  try {
    subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey),
      })
    }
  } catch {
    return { ok: false, reason: "Браузер не дал включить уведомления. На iPhone откройте значок с экрана «Домой»." }
  }
  const saved = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription),
  })
  if (!saved.ok) return { ok: false, reason: "Не удалось сохранить разрешение." }
  return { ok: true }
}

export async function closeNotifications(reminderId: string) {
  if (!("serviceWorker" in navigator)) return
  try {
    const registration = await navigator.serviceWorker.ready
    const notes = await registration.getNotifications()
    for (const note of notes) {
      const data = note.data as { reminderId?: string } | undefined
      if (data?.reminderId === reminderId) note.close()
    }
  } catch {
    /* notifications may be unavailable */
  }
}
