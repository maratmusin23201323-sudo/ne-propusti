import { mkdir } from "node:fs/promises"
import { chromium, devices } from "playwright"

const base = process.env.BASE_URL || "http://127.0.0.1:3457"
const out = "docs/screenshots"
await mkdir(out, { recursive: true })
await mkdir("/opt/cursor/artifacts", { recursive: true })

const iphone = devices["iPhone 14"]
const browser = await chromium.launch({ headless: true })

async function shot(page, name) {
  const path = `${out}/${name}.png`
  await page.screenshot({ path, fullPage: false })
  await page.screenshot({ path: `/opt/cursor/artifacts/${name}.png`, fullPage: false })
  console.log("saved", name)
}

const onboard = await browser.newContext({
  ...iphone,
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
})
const onboardPage = await onboard.newPage()
await onboardPage.goto(base, { waitUntil: "networkidle" })
await onboardPage.getByRole("button", { name: "Дальше" }).click()
await onboardPage.getByRole("heading", { name: "На экран «Домой»" }).waitFor()
await shot(onboardPage, "01-onboarding-install")
await onboard.close()

async function appContext(theme) {
  const context = await browser.newContext({
    ...iphone,
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
  })
  await context.addInitScript((value) => {
    localStorage.setItem("np-onboarded", "1")
    localStorage.setItem("np-theme", value)
  }, theme)
  const page = await context.newPage()
  return { context, page }
}

const light = await appContext("light")
await light.page.goto(base, { waitUntil: "networkidle" })
await light.page.getByRole("tab", { name: /Пора/ }).click()
await light.page.getByText("Выпить лекарство").waitFor()
await shot(light.page, "02-overdue")
await light.page.getByRole("tab", { name: /Скоро/ }).click()
await light.page.getByText("Позвонить маме").waitFor()
await shot(light.page, "03-upcoming")
await light.page.getByRole("button", { name: "Отложить" }).first().click()
await light.page.getByRole("heading", { name: "Когда напомнить снова?" }).waitFor()
await light.page.waitForTimeout(400)
await shot(light.page, "04-snooze")
await light.page.getByRole("button", { name: "Отмена" }).click()
await light.page.getByRole("button", { name: "Новое напоминание" }).click()
await light.page.locator("#when-time").waitFor()
await light.page.locator("#when-time").evaluate((element) => element.scrollIntoView({ block: "center" }))
await shot(light.page, "05-create")
await light.page.getByRole("button", { name: "Назад" }).click()
await light.page.getByRole("button", { name: "Настройки" }).click()
await light.page.getByRole("heading", { name: "Режимы" }).waitFor()
await shot(light.page, "06-settings-modes")
await light.page.getByRole("button", { name: "Свой режим", exact: true }).click()
await light.page.getByText("Как часто повторять").waitFor()
await light.page.getByText("Как часто повторять").evaluate((element) => element.scrollIntoView({ block: "center" }))
await shot(light.page, "07-mode-editor")
await light.context.close()

const dark = await appContext("dark")
await dark.page.goto(base, { waitUntil: "networkidle" })
await dark.page.getByRole("tab", { name: /Пора/ }).click()
await dark.page.getByText("Выпить лекарство").waitFor()
await shot(dark.page, "08-overdue-dark")
await dark.context.close()

await browser.close()
