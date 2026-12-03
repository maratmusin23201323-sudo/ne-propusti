"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { whenLabel } from "@/lib/format"
import { modeExplanation } from "@/lib/modes"
import { firstOccurrence } from "@/lib/schedule"
import type { ModeDto, ReminderDto, ReminderWrite, RepeatRule } from "@/lib/types"
import { cn } from "@/lib/utils"

const REPEATS: { id: RepeatRule; label: string }[] = [
  { id: "none", label: "Не повторять" },
  { id: "daily", label: "Каждый день" },
  { id: "weekly", label: "Каждую неделю" },
  { id: "monthly", label: "Каждый месяц" },
  { id: "custom", label: "По дням недели" },
]

const WEEKDAYS = [
  { day: 1, label: "Пн" },
  { day: 2, label: "Вт" },
  { day: 3, label: "Ср" },
  { day: 4, label: "Чт" },
  { day: 5, label: "Пт" },
  { day: 6, label: "Сб" },
  { day: 7, label: "Вс" },
]

const TIMES = ["09:00", "13:00", "19:00", "21:00"]
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]

function russianDate(value: string) {
  const [year, month, day] = value.split("-")
  const index = Number(month) - 1
  if (!year || !day || index < 0 || index > 11) return "Выберите дату"
  return `${Number(day)} ${MONTHS[index]} ${year}`
}

function ymd(offset: number) {
  const date = new Date()
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() + offset)
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

function nextHour() {
  const date = new Date()
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  const localDate = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
  const localTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)
  return { localDate, localTime }
}

export function ReminderForm({
  reminder,
  modes,
  now,
  onBack,
  onSave,
  onDelete,
}: {
  reminder: ReminderDto | null
  modes: ModeDto[]
  now: Date
  onBack: () => void
  onSave: (value: ReminderWrite) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const fallback = nextHour()
  const [title, setTitle] = useState(reminder?.title ?? "")
  const [note, setNote] = useState(reminder?.note ?? "")
  const [localDate, setLocalDate] = useState(reminder?.localDate ?? fallback.localDate)
  const [localTime, setLocalTime] = useState(reminder?.localTime ?? fallback.localTime)
  const [repeatRule, setRepeatRule] = useState<RepeatRule>(reminder?.repeatRule ?? "none")
  const [repeatDays, setRepeatDays] = useState<number[]>(reminder?.repeatDays ?? [])
  const [modeId, setModeId] = useState(reminder?.mode.id ?? modes.find((mode) => mode.isDefault)?.id ?? modes[0]?.id ?? "")
  const [more, setMore] = useState(Boolean(reminder?.note) || (reminder?.repeatRule && reminder.repeatRule !== "none"))
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  const timezone = reminder?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow"

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  const selected = modes.find((mode) => mode.id === modeId) ?? modes[0]

  const preview = useMemo(() => {
    const occurrence = firstOccurrence({
      localDate,
      localTime,
      timezone,
      repeatRule,
      repeatDays,
      status: "active",
      completedOccurrence: null,
    })
    if (!occurrence.isValid) return null
    const iso = occurrence.toUTC().toISO()
    if (!iso) return null
    return whenLabel(iso, timezone, now)
  }, [localDate, localTime, timezone, repeatRule, repeatDays, now])

  const past = useMemo(() => {
    if (!localDate || !localTime) return false
    const occurrence = firstOccurrence({
      localDate,
      localTime,
      timezone,
      repeatRule: "none",
      repeatDays: [],
      status: "active",
      completedOccurrence: null,
    })
    return occurrence.isValid && occurrence.toMillis() < now.getTime()
  }, [localDate, localTime, timezone, now])

  async function save() {
    setPending(true)
    setError(null)
    try {
      await onSave({
        title,
        note: note.trim() || null,
        localDate,
        localTime,
        timezone,
        repeatRule,
        repeatDays,
        modeId,
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось сохранить")
      setPending(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <header className="px-3 pt-[max(env(safe-area-inset-top),12px)]">
        <Button variant="ghost" className="h-12 px-3 text-xl font-semibold text-primary" onClick={onBack}>
          ← Назад
        </Button>
        <h1 className="px-2 text-[32px] leading-tight font-bold">{reminder ? "Изменить" : "Новое напоминание"}</h1>
      </header>
      <div className="flex-1 space-y-6 px-4 py-4">
        <div className="space-y-2">
          <Label htmlFor="title">Что сделать</Label>
          <Input
            id="title"
            value={title}
            onValueChange={setTitle}
            placeholder="Например: выпить лекарство"
            autoComplete="off"
            enterKeyHint="done"
          />
        </div>
        <div className="space-y-3">
          <Label htmlFor="when-date">Когда</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant={localDate === ymd(0) ? "default" : "outline"} className="h-14 rounded-2xl text-xl" onClick={() => setLocalDate(ymd(0))}>
              Сегодня
            </Button>
            <Button type="button" variant={localDate === ymd(1) ? "default" : "outline"} className="h-14 rounded-2xl text-xl" onClick={() => setLocalDate(ymd(1))}>
              Завтра
            </Button>
          </div>
          <label className="relative block">
            <input
              id="when-date"
              type="date"
              value={localDate}
              onChange={(event) => setLocalDate(event.target.value)}
              className="h-20 w-full rounded-2xl bg-card text-transparent"
            />
            <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-3xl font-bold">
              {localDate ? russianDate(localDate) : "Выберите дату"}
            </span>
          </label>
          <Label htmlFor="when-time">Время</Label>
          <label className="relative block">
            <input
              id="when-time"
              type="time"
              value={localTime}
              onChange={(event) => setLocalTime(event.target.value)}
              className="h-28 w-full rounded-[28px] bg-card text-transparent"
            />
            <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-6xl font-bold tabular-nums">
              {localTime || "--:--"}
            </span>
          </label>
          <div className="grid grid-cols-4 gap-2">
            {TIMES.map((time) => (
              <Button key={time} type="button" variant={localTime === time ? "default" : "outline"} className="h-12 rounded-2xl px-0 text-lg" onClick={() => setLocalTime(time)}>
                {time}
              </Button>
            ))}
          </div>
          {past && repeatRule === "none" && (
            <p className="text-lg leading-snug text-destructive">Это время уже прошло. Напомним сразу и будем повторять, пока не нажмёте «Сделано».</p>
          )}
          {preview && <p className="text-xl">Первый раз: {preview}</p>}
        </div>
        <div className="space-y-3">
          <Label>Как напоминать</Label>
          <div role="radiogroup" aria-label="Режим" className="space-y-2">
            {modes.map((mode) => {
              const on = mode.id === selected?.id
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setModeId(mode.id)}
                  className={cn(
                    "w-full rounded-3xl px-4 py-4 text-left",
                    on ? "bg-primary text-primary-foreground" : "bg-card ring-1 ring-foreground/10",
                  )}
                >
                  <span className="block text-2xl font-bold">{mode.name}</span>
                  <span className={cn("mt-1 block text-lg", on ? "text-white/85" : "text-muted-foreground")}>
                    {modeExplanation(mode)[0]}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <Button type="button" variant="secondary" className="h-14 w-full rounded-2xl text-xl" onClick={() => setMore((value) => !value)}>
          {more ? "Скрыть подробности" : "Дополнительно"}
        </Button>
        {more && (
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="note">Заметка</Label>
              <Textarea id="note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Если нужно уточнение" />
            </div>
            <div className="space-y-2">
              <Label>Повторять задачу</Label>
              {REPEATS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  variant={repeatRule === item.id ? "default" : "outline"}
                  className="h-14 w-full rounded-2xl text-xl"
                  onClick={() => {
                    setRepeatRule(item.id)
                    if (item.id === "custom" && repeatDays.length === 0) {
                      const weekday = new Date(`${localDate}T12:00:00`).getDay()
                      setRepeatDays([weekday === 0 ? 7 : weekday])
                    }
                  }}
                >
                  {item.label}
                </Button>
              ))}
              {repeatRule === "custom" && (
                <div className="grid grid-cols-7 gap-1 pt-2">
                  {WEEKDAYS.map((item) => {
                    const on = repeatDays.includes(item.day)
                    return (
                      <button
                        key={item.day}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setRepeatDays((current) =>
                            current.includes(item.day) ? current.filter((day) => day !== item.day) : [...current, item.day].sort(),
                          )
                        }
                        className={cn(
                          "flex h-12 items-center justify-center rounded-full text-lg font-bold",
                          on ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
                        )}
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>
              )}
              {repeatRule === "weekly" && (
                <p className="text-lg text-muted-foreground">Каждую неделю в тот же день, что и выбранная дата.</p>
              )}
            </div>
            {reminder && (
              <a
                href={`/api/reminders/${reminder.id}/ics`}
                className="flex h-14 items-center justify-center rounded-2xl bg-secondary text-xl font-semibold"
              >
                В календарь iPhone
              </a>
            )}
            {reminder && <p className="text-lg leading-snug text-muted-foreground">Запасной способ: файл откроется в Календаре, со своими будильниками.</p>}
            {reminder && onDelete && (
              <Button type="button" variant="destructive" className="h-14 w-full rounded-2xl text-xl" onClick={() => setAskDelete(true)}>
                Удалить
              </Button>
            )}
          </div>
        )}
        {error && <p className="text-xl text-destructive">{error}</p>}
      </div>
      <div className="sticky bottom-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
        <Button size="xl" className="w-full" disabled={pending} onClick={() => void save()}>
          {pending ? "Сохраняю…" : "Сохранить"}
        </Button>
      </div>
      <Dialog open={askDelete} onOpenChange={setAskDelete}>
        <DialogContent showCloseButton={false} className="max-w-[420px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-2xl">Удалить напоминание?</DialogTitle>
            <DialogDescription className="text-lg">Это нельзя отменить.</DialogDescription>
          </DialogHeader>
          <Button size="xl" variant="destructive" className="bg-destructive text-white" onClick={() => void onDelete?.()}>
            Удалить
          </Button>
          <Button size="xl" variant="secondary" onClick={() => setAskDelete(false)}>
            Оставить
          </Button>
        </DialogContent>
      </Dialog>
    </main>
  )
}
