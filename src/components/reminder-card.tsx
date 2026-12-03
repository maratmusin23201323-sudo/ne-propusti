"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { cardPace, clockLabel, dayLabel, deriveState, relativePhrase, speechLine } from "@/lib/format"
import { speakRussian, stopSpeaking } from "@/lib/speech"
import type { ReminderDto } from "@/lib/types"
import { cn } from "@/lib/utils"

export function ReminderCard({
  reminder,
  now,
  highlighted,
  busy,
  onDone,
  onSnooze,
  onEdit,
}: {
  reminder: ReminderDto
  now: Date
  highlighted: boolean
  busy: boolean
  onDone: () => void
  onSnooze: () => void
  onEdit: () => void
}) {
  const [speaking, setSpeaking] = useState(false)
  const state = deriveState(reminder, now.getTime())
  const overdue = state === "overdue"
  const when = reminder.occurrenceAt ? `${dayLabel(reminder.occurrenceAt, reminder.timezone, now)} · ${relativePhrase(reminder.occurrenceAt, now)}` : ""
  const snooze =
    state === "snoozed" && reminder.snoozeUntil
      ? `Отложено до ${clockLabel(reminder.snoozeUntil, reminder.timezone)}`
      : null

  function speak() {
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    const started = speakRussian(speechLine(reminder, now))
    setSpeaking(started)
    window.setTimeout(() => setSpeaking(false), 8000)
  }

  return (
    <article
      id={`reminder-${reminder.id}`}
      className={cn(
        "rounded-[28px] p-4 pb-5",
        overdue ? "bg-[#FF3B30] text-white" : "bg-card text-card-foreground ring-1 ring-foreground/10",
        highlighted && "outline outline-4 outline-offset-2 outline-[#007AFF]",
      )}
    >
      {overdue && (
        <p className="mb-2 inline-flex rounded-full bg-white px-3 py-1 text-lg font-bold text-[#FF3B30]">Пора</p>
      )}
      {snooze && <p className="mb-2 text-xl font-semibold text-[#FF9500]">{snooze}</p>}
      <p className={cn("text-5xl font-bold tracking-tight", overdue && "text-white")}>
        {reminder.occurrenceAt ? clockLabel(reminder.occurrenceAt, reminder.timezone) : reminder.localTime}
      </p>
      <h2 className="mt-1 text-[28px] leading-tight font-bold">{reminder.title}</h2>
      {reminder.note && <p className={cn("mt-1 text-xl leading-snug", overdue ? "text-white/90" : "text-muted-foreground")}>{reminder.note}</p>}
      <p className={cn("mt-1 text-lg", overdue ? "text-white/90" : "text-muted-foreground")}>{when}</p>
      {reminder.status !== "done" && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Button
            type="button"
            size="xl"
            className={cn("bg-[var(--ok)] text-white hover:bg-[var(--ok)]", overdue && "bg-white text-[#FF3B30]")}
            disabled={busy}
            onClick={onDone}
          >
            Сделано
          </Button>
          <Button
            type="button"
            size="xl"
            variant="secondary"
            className={cn(overdue && "bg-white/20 text-white")}
            disabled={busy}
            onClick={onSnooze}
          >
            Отложить
          </Button>
        </div>
      )}
      <Button
        type="button"
        variant={overdue ? "secondary" : "outline"}
        className={cn("mt-3 h-14 w-full rounded-2xl text-xl font-semibold", overdue && "bg-white/15 text-white")}
        onClick={speak}
      >
        {speaking ? "Стоп" : "Сказать вслух"}
      </Button>
      <p className={cn("mt-2 text-lg", overdue ? "text-white/80" : "text-muted-foreground")}>{cardPace(reminder)}</p>
      <button
        type="button"
        className={cn("mt-3 min-h-11 w-full text-xl font-semibold", overdue ? "text-white" : "text-primary")}
        onClick={onEdit}
      >
        Изменить
      </button>
    </article>
  )
}
