import { chromium } from "playwright"

const base = "http://127.0.0.1:3457"
const context = await chromium.launchPersistentContext("/tmp/nepropusti-chrome", {
  headless: false,
  permissions: ["notifications"],
  locale: "ru-RU",
  viewport: { width: 390, height: 844 },
})
await context.addInitScript(() => localStorage.setItem("np-onboarded", "1"))
const page = await context.newPage()
page.on("console", (msg) => {
  const text = msg.text()
  if (text.includes("PUSH") || text.includes("error") || text.includes("Error")) console.log("console", text.slice(0, 200))
})
await page.goto(base, { waitUntil: "domcontentloaded" })
await page.getByRole("button", { name: "Настройки" }).click()
await page.getByRole("button", { name: "Разрешить уведомления" }).click()
await page.waitForTimeout(4000)
const body = await page.locator("body").innerText()
const at = body.indexOf("Уведомления")
console.log(body.slice(at, at + 280))
await page.getByText("Уведомления включены").waitFor({ timeout: 3000 })
const health = await page.evaluate(async () => {
  const response = await fetch("/api/health")
  return response.json()
})
console.log("subscriptions", health.subscriptions)
if (!health.subscriptions) throw new Error("subscription was not stored")

const created = await page.evaluate(async () => {
  const modes = await fetch("/api/modes").then((response) => response.json())
  const mode = modes.modes.find((item) => item.presetKey === "persistent")
  const response = await fetch("/api/reminders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Проверка пуша",
      localDate: "2026-12-03",
      localTime: "09:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: mode.id,
    }),
  })
  return response.json()
})
console.log("created", created.reminder?.id || created.error)
const tick = await page.evaluate(async () => {
  const response = await fetch("/api/cron/tick", {
    method: "POST",
    headers: { Authorization: "Bearer local-cron-secret" },
  })
  return response.json()
})
console.log("tick", JSON.stringify(tick))
await context.close()
if (!tick.sent) {
  console.log("PUSH_ACCEPTED false")
  process.exitCode = 2
} else {
  console.log("PUSH_ACCEPTED true")
}
