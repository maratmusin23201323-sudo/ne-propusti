"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { intervalPhrase, modeSummary } from "@/lib/modes"
import { speakRussian } from "@/lib/speech"
import type { ModeDto } from "@/lib/types"
import { isAndroid, isIos, type PushAvailability } from "@/lib/client"
import { cn } from "@/lib/utils"

const THEMES = [
  { id: "system", label: "Как в телефоне" },
  { id: "light", label: "Светлая" },
  { id: "dark", label: "Тёмная" },
] as const

export function SettingsScreen({
  modes,
  theme,
  pushStatus,
  pushMessage,
  onBack,
  onTheme,
  onEnablePush,
  onTestPush,
  onEditMode,
  onCreateMode,
  onMakeDefault,
  onChangePin,
  onTestSiren,
}: {
  modes: ModeDto[]
  theme: "system" | "light" | "dark"
  pushStatus: PushAvailability | null
  pushMessage: string | null
  onBack: () => void
  onTheme: (theme: "system" | "light" | "dark") => void
  onEnablePush: () => Promise<void>
  onTestPush: () => Promise<void>
  onEditMode: (id: string) => void
  onCreateMode: () => void
  onMakeDefault: (id: string) => Promise<void>
  onChangePin: () => void
  onTestSiren: () => void
}) {
  const [pending, setPending] = useState<string | null>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  async function run(key: string, action: () => Promise<void>) {
    setPending(key)
    try {
      await action()
    } finally {
      setPending(null)
    }
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[480px] px-4 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),24px)]">
      <Button variant="ghost" className="h-12 px-2 text-xl font-semibold text-primary" onClick={onBack}>
        ← Назад
      </Button>
      <h1 className="px-1 text-[34px] font-bold">Настройки</h1>

      <section className="mt-6 space-y-3">
        <h2 className="text-2xl font-bold">Уведомления</h2>
        <p className="text-xl leading-snug text-muted-foreground">
          {pushStatus === "subscribed" && "Включены. Напоминание придёт, даже если приложение закрыто."}
          {pushStatus === "needs-install" && "Сначала откройте значок с экрана «Домой». iPhone иначе не разрешит уведомления."}
          {pushStatus === "denied" && "Запрещены. На iPhone: Настройки → Уведомления → Не пропусти."}
          {pushStatus === "prompt" && "Пока выключены."}
          {pushStatus === "unsupported" && "Этот браузер не умеет присылать уведомления."}
          {!pushStatus && "Проверяю…"}
        </p>
        {pushStatus !== "subscribed" && pushStatus !== "unsupported" && pushStatus !== "needs-install" && (
          <Button size="xl" className="w-full" disabled={pending === "push"} onClick={() => void run("push", onEnablePush)}>
            Разрешить уведомления
          </Button>
        )}
        {pushStatus === "subscribed" && (
          <Button size="xl" variant="secondary" className="w-full" disabled={pending === "test"} onClick={() => void run("test", onTestPush)}>
            Проверить уведомление
          </Button>
        )}
        {pushMessage && <p className="text-xl leading-snug">{pushMessage}</p>}
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-2xl font-bold">Режимы</h2>
        <p className="text-xl leading-snug text-muted-foreground">Можно изменить готовые и добавить свой.</p>
        {modes.map((mode) => (
          <div key={mode.id} className="rounded-3xl bg-card p-4 ring-1 ring-foreground/10">
            <button type="button" className="w-full text-left" onClick={() => onEditMode(mode.id)}>
              <span className="block text-2xl font-bold">{mode.name}</span>
              <span className="mt-1 block text-lg text-muted-foreground">{modeSummary(mode).replace(`${mode.name} · `, "")}</span>
              <span className="mt-1 block text-lg">{intervalPhrase(mode.nagIntervalMinutes)}</span>
            </button>
            {mode.isDefault ? (
              <p className="mt-3 text-lg font-semibold text-primary">По умолчанию</p>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="mt-3 h-12 w-full rounded-2xl text-lg"
                onClick={() => void onMakeDefault(mode.id)}
              >
                Сделать основным
              </Button>
            )}
          </div>
        ))}
        <Button size="xl" className="w-full" onClick={onCreateMode}>
          Свой режим
        </Button>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-2xl font-bold">Голос</h2>
        <Button
          size="xl"
          variant="secondary"
          className="w-full"
          onClick={() => speakRussian("Проверка. Так я буду читать напоминания.")}
        >
          Проверить голос
        </Button>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-2xl font-bold">Сирена</h2>
        <p className="text-xl leading-snug text-muted-foreground">
          Громкий вой на весь экран, пока не нажмёте «Сделано» или «Отложить». Включается в режиме («Сирена»).
          Работает, когда приложение открыто или вы открыли его из уведомления. Сделайте звук телефона погромче.
        </p>
        <Button size="xl" variant="secondary" className="w-full" onClick={onTestSiren}>
          Проверить сирену
        </Button>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-2xl font-bold">Оформление</h2>
        {THEMES.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant={theme === item.id ? "default" : "outline"}
            className={cn("h-14 w-full rounded-2xl text-xl")}
            onClick={() => onTheme(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-2xl font-bold">{isAndroid() ? "Как поставить на Android" : "Как поставить на iPhone"}</h2>
        {isAndroid() ? (
          <ol className="list-decimal space-y-2 pl-6 text-xl leading-snug">
            <li>Откройте сайт в Chrome.</li>
            <li>Нажмите три точки.</li>
            <li>Нажмите «Добавить на главный экран» или «Установить приложение».</li>
            <li>Откройте значок «Не пропусти».</li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-2 pl-6 text-xl leading-snug">
            <li>Откройте сайт в Safari.</li>
            <li>Нажмите «Поделиться».</li>
            <li>Нажмите «На экран Домой».</li>
            <li>Откройте значок «Не пропусти».</li>
          </ol>
        )}
        {!isIos() && !isAndroid() && (
          <p className="text-lg text-muted-foreground">На компьютере это проверка. На телефон ставьте значок, как написано выше.</p>
        )}
      </section>
      <section className="mt-8">
        <Button size="xl" variant="secondary" className="w-full" onClick={onChangePin}>
          Сменить код
        </Button>
      </section>

      <button type="button" className="mt-8 text-lg text-primary" onClick={() => {
        localStorage.removeItem("np-onboarded")
        window.location.reload()
      }}>
        Показать подсказки снова
      </button>
    </main>
  )
}
