"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { enablePush, isAndroid, isIos, isStandalone, type PhonePlatform } from "@/lib/client"

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" className="mx-1 inline size-8 align-[-6px]" aria-hidden>
      <path d="M12 3v9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M8.5 6.5 12 3l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 10H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

const iosSteps = [
  "Откройте этот сайт в Safari.",
  "Нажмите «Поделиться».",
  "Пролистайте вниз и нажмите «На экран Домой».",
  "Нажмите «Добавить».",
  "Откройте значок «Не пропусти».",
]

const androidSteps = [
  "Откройте этот сайт в Chrome.",
  "Нажмите три точки справа вверху.",
  "Нажмите «Добавить на главный экран» или «Установить приложение».",
  "Подтвердите «Добавить» или «Установить».",
  "Откройте значок «Не пропусти».",
]

export function Onboarding({ onFinish }: { onFinish: () => void }) {
  const [step, setStep] = useState(0)
  const [platform, setPlatform] = useState<PhonePlatform>("other")
  const [installed, setInstalled] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    setPlatform(isIos() ? "ios" : isAndroid() ? "android" : "other")
    setInstalled(isStandalone())
  }, [])

  async function allow() {
    setPending(true)
    setMessage(null)
    const result = await enablePush()
    setPending(false)
    if (!result.ok) {
      setMessage(result.reason)
      return
    }
    onFinish()
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col px-5 pt-[max(env(safe-area-inset-top),28px)] pb-[max(env(safe-area-inset-bottom),20px)]">
      <p className="text-lg font-semibold text-primary">Шаг {step + 1} из 3</p>
      {step === 0 && (
        <div className="mt-6 flex flex-1 flex-col">
          <h1 className="text-[40px] leading-tight font-bold">Не пропусти</h1>
          <p className="mt-6 text-2xl leading-snug">Напомнит в нужное время.</p>
          <p className="mt-4 text-2xl leading-snug">Если не нажать «Сделано», напомнит ещё раз. И ещё. Пока не отметите.</p>
        </div>
      )}
      {step === 1 && (
        <div className="mt-6 flex flex-1 flex-col">
          <h1 className="text-[34px] leading-tight font-bold">
            {platform === "android" ? "На главный экран" : "На экран «Домой»"}
          </h1>
          <p className="mt-4 text-2xl leading-snug">
            {platform === "android"
              ? "На Android это делается в Chrome: меню → на главный экран."
              : platform === "ios"
                ? "На iPhone приложение ставится только так, через Safari."
                : "На телефон ставьте значок: iPhone через Safari, Android через Chrome."}
          </p>
          {installed ? (
            <p className="mt-6 rounded-3xl bg-card p-5 text-2xl leading-snug">Значок уже на экране. Можно идти дальше.</p>
          ) : (
            <ol className="mt-6 space-y-4 pb-4">
              {(platform === "android" ? androidSteps : iosSteps).map((item, index) => (
                <li key={item} className="flex gap-4 text-xl leading-snug">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                  <span className="pt-1">
                    {platform !== "android" && index === 1 ? (
                      <>
                        Нажмите «Поделиться» <ShareIcon />
                      </>
                    ) : (
                      item
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {platform === "other" && !installed && (
            <p className="mt-2 text-lg leading-snug text-muted-foreground">
              С компьютера можно проверить напоминания. На Android в Chrome будет звук и вибрация.
            </p>
          )}
        </div>
      )}
      {step === 2 && (
        <div className="mt-6 flex flex-1 flex-col">
          <h1 className="text-[34px] leading-tight font-bold">Уведомления</h1>
          <p className="mt-4 text-2xl leading-snug">Тогда напоминание придёт, даже если приложение закрыто.</p>
          {platform === "ios" && !installed ? (
            <p className="mt-6 rounded-3xl bg-card p-5 text-2xl leading-snug">
              iPhone разрешает уведомления только после того, как вы откроете значок с экрана «Домой».
            </p>
          ) : platform === "android" && !installed ? (
            <>
              <p className="mt-6 rounded-3xl bg-card p-5 text-2xl leading-snug">
                В Chrome можно включить уведомления сразу. Они будут со звуком и вибрацией, пока не нажмёте «Сделано».
              </p>
              <Button size="xl" className="mt-4" disabled={pending} onClick={() => void allow()}>
                {pending ? "Секунду…" : "Разрешить уведомления"}
              </Button>
            </>
          ) : (
            <Button size="xl" className="mt-8" disabled={pending} onClick={() => void allow()}>
              {pending ? "Секунду…" : "Разрешить уведомления"}
            </Button>
          )}
          {message && <p className="mt-4 text-xl leading-snug text-destructive">{message}</p>}
        </div>
      )}
      <div className="sticky bottom-0 mt-6 grid gap-3 bg-background pt-3">
        {step < 2 ? (
          <Button size="xl" onClick={() => setStep((value) => value + 1)}>
            Дальше
          </Button>
        ) : (
          <Button size="xl" variant="secondary" onClick={onFinish}>
            {platform === "ios" && !installed ? "Понятно" : "Начать"}
          </Button>
        )}
      </div>
    </main>
  )
}
