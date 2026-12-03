const CACHE = "nepropusti-v3"

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(["/", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && url.pathname.startsWith("/icons/")) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {})
        }
        return response
      })
      .catch(async () => {
        const cached = await caches.match(request)
        if (cached) return cached
        if (request.mode === "navigate") {
          const home = await caches.match("/")
          if (home) return home
        }
        return new Response("Нет сети", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      }),
  )
})

self.addEventListener("push", (event) => {
  let data = {
    title: "Не пропусти",
    body: "Есть напоминание",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
  }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    /* keep the fallback text */
  }
  const tag = data.tag || `push-${Date.now()}`
  // Siren modes: web push cannot play a custom sound, so mark it and vibrate longer.
  // Opening the notification shows the full-screen siren inside the app.
  const siren = data.siren === true
  event.waitUntil(
    self.registration.showNotification(siren ? `🚨 ${data.title}` : data.title, {
      body: data.body,
      icon: data.icon,
      badge: data.badge,
      // Unique tag plus renotify: each nag is a new alert with the default sound.
      tag,
      renotify: true,
      silent: false,
      lang: "ru",
      requireInteraction: true,
      vibrate: siren ? [1000, 300, 1000, 300, 1000, 300, 1000, 300, 2000] : [400, 200, 400, 200, 800],
      timestamp: Date.now(),
      data,
      actions: Array.isArray(data.actions) ? data.actions : [],
    }),
  )
})

async function closeReminder(reminderId) {
  const notes = await self.registration.getNotifications()
  for (const note of notes) {
    if (note.data && note.data.reminderId === reminderId) note.close()
  }
}

async function tellClients(message) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  for (const client of windows) client.postMessage(message)
}

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {}
  const action = event.action
  event.notification.close()
  event.waitUntil(
    (async () => {
      if ((action === "done" || action === "snooze") && data.reminderId && data.reminderId !== "test") {
        const path =
          action === "done"
            ? `/api/reminders/${encodeURIComponent(data.reminderId)}/done`
            : `/api/reminders/${encodeURIComponent(data.reminderId)}/snooze`
        try {
          await fetch(path, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              occurrenceKey: data.occurrenceKey,
              minutes: data.snoozeMinutes || 10,
            }),
          })
        } catch {
          /* the in-app buttons still work */
        }
        await closeReminder(data.reminderId)
        await tellClients({ type: "refresh" })
        return
      }
      const target = new URL(data.url || "/", self.location.origin).href
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus()
          client.postMessage({
            type: "open-reminder",
            reminderId: data.reminderId,
            speak: true,
            siren: data.siren === true,
            nonce: data.tag || String(Date.now()),
          })
          return
        }
      }
      await self.clients.openWindow(target)
    })(),
  )
})
