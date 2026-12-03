"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "empty", "0", "back"] as const

export function PinLock({
  mode,
  onDone,
  onCancel,
}: {
  mode: "setup" | "enter" | "change"
  onDone: () => void
  onCancel?: () => void
}) {
  const [step, setStep] = useState<"first" | "again">(mode === "enter" ? "again" : "first")
  const [first, setFirst] = useState("")
  const [digits, setDigits] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const title =
    mode === "enter" ? "Введите код" : step === "first" ? "Придумайте код" : "Повторите код"
  const hint =
    mode === "enter"
      ? "Телефон запомнит код надолго. Потом вводить почти не придётся."
      : step === "first"
        ? "4, 5 или 6 цифр. Так чужие не откроют напоминания."
        : "Наберите тот же код ещё раз."

  function press(key: (typeof KEYS)[number]) {
    if (pending) return
    setError(null)
    if (key === "empty") return
    if (key === "back") {
      setDigits((value) => value.slice(0, -1))
      return
    }
    setDigits((value) => (value.length >= 6 ? value : value + key))
  }

  async function submit() {
    if (digits.length < 4) {
      setError("Нужно хотя бы 4 цифры")
      return
    }
    if (mode !== "enter" && step === "first") {
      setFirst(digits)
      setDigits("")
      setStep("again")
      return
    }
    if (mode !== "enter" && digits !== first) {
      setError("Коды не совпали. Начните ещё раз.")
      setFirst("")
      setDigits("")
      setStep("first")
      return
    }
    setPending(true)
    const path = mode === "enter" ? "/api/auth/unlock" : mode === "change" ? "/api/auth/change" : "/api/auth/setup"
    const body = mode === "enter" ? { pin: digits } : { pin: digits, again: digits }
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    setPending(false)
    if (!response.ok) {
      setError(data.error || "Не получилось")
      setDigits("")
      return
    }
    onDone()
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col px-5 pt-[max(env(safe-area-inset-top),28px)] pb-[max(env(safe-area-inset-bottom),16px)]">
      {onCancel && (
        <Button variant="ghost" className="h-12 self-start px-2 text-xl font-semibold text-primary" onClick={onCancel}>
          ← Назад
        </Button>
      )}
      <h1 className="text-[34px] leading-tight font-bold">{title}</h1>
      <p className="mt-3 text-xl leading-snug text-muted-foreground">{hint}</p>
      <div className="mt-8 flex justify-center gap-3" aria-hidden>
        {Array.from({ length: Math.max(digits.length, 4) }).map((_, index) => (
          <span
            key={index}
            className={`size-4 rounded-full ${index < digits.length ? "bg-primary" : "bg-secondary"}`}
          />
        ))}
      </div>
      <p className="sr-only">Введено цифр: {digits.length}</p>
      {error && <p className="mt-4 text-center text-xl text-destructive">{error}</p>}
      <div className="mt-auto grid grid-cols-3 gap-3 pt-8">
        {KEYS.map((key) =>
          key === "empty" ? (
            <span key="empty" />
          ) : (
            <Button
              key={key}
              type="button"
              variant="secondary"
              className="h-20 rounded-3xl text-4xl font-semibold"
              aria-label={key === "back" ? "Стереть" : key}
              onClick={() => press(key)}
            >
              {key === "back" ? "⌫" : key}
            </Button>
          ),
        )}
      </div>
      <Button size="xl" className="mt-4 w-full" disabled={pending || digits.length < 4} onClick={() => void submit()}>
        {pending ? "Секунду…" : mode === "enter" ? "Открыть" : step === "first" ? "Дальше" : "Сохранить"}
      </Button>
    </main>
  )
}
