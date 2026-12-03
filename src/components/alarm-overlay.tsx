"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { audioReady, startSiren, stopSiren, unlockAudio } from "@/lib/siren"

export type AlarmView = {
  title: string
  body: string
  snoozeMinutes: number
  test?: boolean
}

/** Full-screen alarm with a looping siren until «Сделано» or «Отложить». */
export function AlarmOverlay({
  alarm,
  busy,
  onDone,
  onSnooze,
}: {
  alarm: AlarmView
  busy: boolean
  onDone: () => void
  onSnooze: () => void
}) {
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    startSiren()
    // Sound stays locked until a tap when the app was opened without one.
    const check = window.setTimeout(() => setLocked(!audioReady()), 400)
    return () => {
      window.clearTimeout(check)
      stopSiren()
    }
  }, [])

  function wake() {
    unlockAudio()
    stopSiren()
    startSiren()
    window.setTimeout(() => setLocked(!audioReady()), 300)
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={alarm.title}
      className="fixed inset-0 z-[100] flex flex-col bg-[#FF3B30] px-5 pt-[max(env(safe-area-inset-top),24px)] pb-[max(env(safe-area-inset-bottom),20px)] text-white"
      onPointerDown={() => {
        if (locked) wake()
      }}
    >
      <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col">
        <p className="animate-pulse text-center text-7xl" aria-hidden>
          🚨
        </p>
        <p className="mt-4 text-center text-2xl font-bold tracking-wide uppercase">{alarm.test ? "Проверка сирены" : "Не пропусти!"}</p>
        <h1 className="mt-6 text-center text-[40px] leading-tight font-bold">{alarm.title}</h1>
        <p className="mt-4 text-center text-[26px] leading-snug">{alarm.body}</p>
        {locked && (
          <button
            type="button"
            className="mt-6 rounded-3xl bg-white px-4 py-5 text-2xl font-bold text-[#FF3B30]"
            onClick={wake}
          >
            Нажмите, чтобы включить звук
          </button>
        )}
        <div className="mt-auto grid gap-3 pt-6">
          <Button
            type="button"
            size="xl"
            className="h-20 bg-white text-[28px] text-[#FF3B30] hover:bg-white"
            disabled={busy}
            onClick={onDone}
          >
            {alarm.test ? "Выключить" : "Сделано"}
          </Button>
          <Button
            type="button"
            size="xl"
            variant="secondary"
            className="h-20 bg-white/20 text-[26px] text-white hover:bg-white/30"
            disabled={busy}
            onClick={onSnooze}
          >
            {alarm.test ? "Тоже выключить" : `Отложить на ${alarm.snoozeMinutes} мин`}
          </Button>
        </div>
      </div>
    </div>
  )
}
