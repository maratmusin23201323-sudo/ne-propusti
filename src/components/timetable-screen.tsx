"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/client"
import { recognizeTimetable, type OcrProgress } from "@/lib/ocr"
import { speakRussian, stopSpeaking } from "@/lib/speech"
import type { LessonDto, TimetableDto } from "@/lib/timetable"
import {
  applyBells,
  DEFAULT_BELLS,
  lessonLine,
  parseTimetableText,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  type BellTime,
} from "@/lib/timetable-parse"
import type { ModeDto } from "@/lib/types"
import { cn } from "@/lib/utils"

type Data = TimetableDto & { modes: ModeDto[] }
type View = "main" | "edit" | "bells"

type Draft = {
  key: string
  id?: string
  weekday: number
  number: number
  start: string
  end: string
  subject: string
  room: string
  teacher: string
}

const SCHOOL_DAYS = [1, 2, 3, 4, 5, 6]

function deviceZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow"
}

function localNow(now: Date, timeZone: string): { weekday: number; minutes: number; date: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ""
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1
  return {
    weekday,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    date: `${get("year")}-${get("month")}-${get("day")}`,
  }
}

function toMinutes(time: string | null): number | null {
  if (!time) return null
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

function timeRange(lesson: LessonDto): string {
  if (!lesson.effectiveStart) return "Время не указано"
  return lesson.effectiveEnd ? `${lesson.effectiveStart}–${lesson.effectiveEnd}` : lesson.effectiveStart
}

function spokenTime(time: string): string {
  const [h, m] = time.split(":").map(Number)
  return m === 0 ? `${h} часов` : `${h}:${String(m).padStart(2, "0")}`
}

function newKey() {
  return Math.random().toString(36).slice(2, 10)
}

function toDraft(lesson: Pick<LessonDto, "weekday" | "number" | "start" | "end" | "subject" | "room" | "teacher"> & { id?: string }): Draft {
  return {
    key: newKey(),
    id: lesson.id,
    weekday: lesson.weekday,
    number: lesson.number,
    start: lesson.start ?? "",
    end: lesson.end ?? "",
    subject: lesson.subject,
    room: lesson.room ?? "",
    teacher: lesson.teacher ?? "",
  }
}

function formatDate(value: string): string {
  const [y, m, d] = value.split("-").map(Number)
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)))
}

export function TimetableScreen({
  now,
  highlightReminderId,
  onBack,
  onChanged,
}: {
  now: Date
  highlightReminderId: string | null
  onBack: () => void
  onChanged: () => void
}) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [view, setView] = useState<View>("main")
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [fromPhoto, setFromPhoto] = useState<{ skipped: string[]; raw: string } | null>(null)
  const [ocr, setOcr] = useState<OcrProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [bells, setBells] = useState<BellTime[]>([])
  const [pauseDate, setPauseDate] = useState("")
  const [speaking, setSpeaking] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const next = await api<Data>("/api/timetable")
    setData(next)
    setError(null)
    return next
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
    void load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Нет связи"))
    const poll = window.setInterval(() => void load().catch(() => {}), 30000)
    return () => {
      window.clearInterval(poll)
      stopSpeaking()
    }
  }, [load])

  const zone = data?.settings.timezone || deviceZone()
  const local = localNow(now, zone)

  const byDay = useMemo(() => {
    const map = new Map<number, LessonDto[]>()
    for (const lesson of data?.lessons ?? []) {
      const list = map.get(lesson.weekday) ?? []
      list.push(lesson)
      map.set(lesson.weekday, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.number - b.number || (toMinutes(a.effectiveStart) ?? 9999) - (toMinutes(b.effectiveStart) ?? 9999))
    }
    return map
  }, [data])

  const today = byDay.get(local.weekday) ?? []
  // The current lesson (still running) or the next one today.
  const nextToday = today.find((lesson) => {
    const end = toMinutes(lesson.effectiveEnd) ?? (toMinutes(lesson.effectiveStart) ?? -1) + 45
    return end > local.minutes
  })
  let upcomingDay: { day: number; lessons: LessonDto[]; offset: number } | null = null
  for (let offset = 1; offset <= 7 && !upcomingDay; offset++) {
    const day = ((local.weekday - 1 + offset) % 7) + 1
    const list = byDay.get(day)
    if (list && list.length > 0) upcomingDay = { day, lessons: list, offset }
  }
  const highlightLesson = data?.lessons.find((lesson) => lesson.reminderId && lesson.reminderId === highlightReminderId)
  const focus = highlightLesson ?? nextToday ?? null

  const paused = Boolean(data?.settings.pauseUntil && data.settings.pauseUntil >= local.date)
  const activeModeId = data ? data.settings.modeId ?? data.modes.find((mode) => mode.isDefault)?.id ?? null : null

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось")
    } finally {
      setBusy(false)
    }
  }

  async function patchSettings(patch: Record<string, unknown>, message: string) {
    await run(async () => {
      const next = await api<TimetableDto>("/api/timetable/settings", {
        method: "PATCH",
        body: JSON.stringify(patch),
      })
      setData((current) => (current ? { ...current, ...next } : current))
      setNotice(message)
      onChanged()
    })
  }

  function speakLesson(lesson: LessonDto | null | undefined) {
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    let text = "Сегодня больше нет уроков."
    if (lesson) {
      const started = lesson.effectiveStart && (toMinutes(lesson.effectiveStart) ?? 0) <= local.minutes && lesson.weekday === local.weekday
      const head = started ? "Сейчас урок" : "Следующий урок"
      text = `${head}: ${lessonLine(lesson)}.`
      if (lesson.effectiveStart && !started) text += ` Начало в ${spokenTime(lesson.effectiveStart)}.`
    } else if (upcomingDay) {
      const first = upcomingDay.lessons[0]
      text = `Сегодня больше нет уроков. ${upcomingDay.offset === 1 ? "Завтра" : WEEKDAY_NAMES[upcomingDay.day]} первый урок: ${lessonLine(first)}.`
    }
    const ok = speakRussian(text)
    setSpeaking(ok)
    window.setTimeout(() => setSpeaking(false), 9000)
  }

  async function lessonAction(lesson: LessonDto, kind: "done" | "snooze") {
    if (!lesson.reminderId) return
    await run(async () => {
      await api(`/api/reminders/${lesson.reminderId}/${kind}`, {
        method: "POST",
        body: JSON.stringify({ occurrenceKey: lesson.occurrenceKey, minutes: 5 }),
      })
      setNotice(kind === "done" ? "Отмечено. Следующий раз через неделю." : "Напомню через 5 минут.")
      await load()
      onChanged()
    })
  }

  function startEdit(source: Draft[] | null) {
    setDrafts(source ?? (data?.lessons ?? []).map(toDraft))
    setView("edit")
    setNotice(null)
    window.scrollTo(0, 0)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setError(null)
    setNotice(null)
    setOcr({ stage: "Готовлю фото", percent: 0 })
    try {
      const text = await recognizeTimetable(file, setOcr)
      const parsed = parseTimetableText(text)
      const filled = applyBells(parsed.lessons, data?.settings.bells ?? [])
      setFromPhoto({ skipped: parsed.skipped, raw: text })
      if (filled.length === 0) {
        setError("Не получилось разобрать фото. Снимите расписание ровно, при хорошем свете, или введите уроки вручную.")
        startEdit((data?.lessons ?? []).map(toDraft))
        return
      }
      startEdit(filled.map((lesson) => toDraft(lesson)))
    } catch {
      setError("Не удалось распознать фото. Проверьте интернет (первый раз скачивается словарь) или введите уроки вручную.")
    } finally {
      setOcr(null)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  function updateDraft(key: string, patch: Partial<Draft>) {
    setDrafts((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  function addLesson(weekday: number) {
    setDrafts((current) => {
      const numbers = current.filter((item) => item.weekday === weekday).map((item) => item.number)
      const number = numbers.length ? Math.max(...numbers) + 1 : 1
      const bell = data?.settings.bells.find((item) => item.number === number)
      return [
        ...current,
        { key: newKey(), weekday, number, start: bell?.start ?? "", end: bell?.end ?? "", subject: "", room: "", teacher: "" },
      ]
    })
  }

  async function saveDrafts() {
    await run(async () => {
      const lessons = drafts
        .filter((item) => item.subject.trim())
        .map((item) => ({
          id: item.id,
          weekday: item.weekday,
          number: item.number,
          start: item.start || null,
          end: item.end || null,
          subject: item.subject,
          room: item.room || null,
          teacher: item.teacher || null,
        }))
      const next = await api<TimetableDto>("/api/timetable", {
        method: "PUT",
        body: JSON.stringify({ lessons, timezone: deviceZone() }),
      })
      setData((current) => (current ? { ...current, ...next } : current))
      setFromPhoto(null)
      setView("main")
      const missing = next.lessons.filter((lesson) => !lesson.effectiveStart).length
      setNotice(
        missing > 0
          ? `Сохранено. У ${missing} ${missing === 1 ? "урока" : "уроков"} нет времени — задайте звонки, иначе о них не напомню.`
          : "Расписание сохранено. Напомню за 5 минут до каждого урока.",
      )
      onChanged()
      window.scrollTo(0, 0)
    })
  }

  // ───────────────────────── Bells editor ─────────────────────────
  if (view === "bells") {
    return (
      <main className="mx-auto min-h-dvh w-full max-w-[480px] px-4 pt-[max(env(safe-area-inset-top),12px)] pb-32">
        <Button variant="ghost" className="h-12 px-2 text-xl font-semibold text-primary" onClick={() => setView("main")}>
          ← Назад
        </Button>
        <h1 className="px-1 text-[34px] font-bold">Звонки</h1>
        <p className="mt-2 text-xl leading-snug text-muted-foreground">
          Когда начинается и кончается каждый урок. Подставится туда, где на фото нет времени.
        </p>
        <Button size="xl" variant="secondary" className="mt-4 w-full" onClick={() => setBells(DEFAULT_BELLS)}>
          Заполнить как в большинстве школ
        </Button>
        <div className="mt-4 space-y-3">
          {bells.map((bell, index) => (
            <div key={bell.number} className="rounded-3xl bg-card p-4 ring-1 ring-foreground/10">
              <p className="text-2xl font-bold">{bell.number}-й урок</p>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <label className="text-lg">
                  Начало
                  <input
                    type="time"
                    value={bell.start}
                    className="relative mt-1 h-14 w-full rounded-2xl border border-input bg-transparent px-3 text-2xl"
                    onChange={(event) =>
                      setBells((current) => current.map((item, i) => (i === index ? { ...item, start: event.target.value } : item)))
                    }
                  />
                </label>
                <label className="text-lg">
                  Конец
                  <input
                    type="time"
                    value={bell.end}
                    className="relative mt-1 h-14 w-full rounded-2xl border border-input bg-transparent px-3 text-2xl"
                    onChange={(event) =>
                      setBells((current) => current.map((item, i) => (i === index ? { ...item, end: event.target.value } : item)))
                    }
                  />
                </label>
              </div>
              <button
                type="button"
                className="mt-2 min-h-11 text-lg font-semibold text-destructive"
                onClick={() => setBells((current) => current.filter((_, i) => i !== index))}
              >
                Убрать
              </button>
            </div>
          ))}
          <Button
            size="xl"
            variant="outline"
            className="w-full"
            onClick={() =>
              setBells((current) => [...current, { number: (current.at(-1)?.number ?? 0) + 1, start: "", end: "" }])
            }
          >
            Добавить урок
          </Button>
        </div>
        {error && <p className="mt-4 text-xl text-destructive">{error}</p>}
        <div className="fixed inset-x-0 bottom-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className="mx-auto max-w-[448px]">
            <Button
              size="xl"
              className="w-full"
              disabled={busy}
              onClick={() =>
                void patchSettings({ bells: bells.filter((bell) => bell.start) }, "Звонки сохранены").then(() => setView("main"))
              }
            >
              Сохранить звонки
            </Button>
          </div>
        </div>
      </main>
    )
  }

  // ───────────────────────── Lessons editor ─────────────────────────
  if (view === "edit") {
    const days = [...new Set([...SCHOOL_DAYS, ...drafts.map((item) => item.weekday)])].sort((a, b) => a - b)
    return (
      <main className="mx-auto min-h-dvh w-full max-w-[480px] px-4 pt-[max(env(safe-area-inset-top),12px)] pb-32">
        <Button variant="ghost" className="h-12 px-2 text-xl font-semibold text-primary" onClick={() => setView("main")}>
          ← Отмена
        </Button>
        <h1 className="px-1 text-[34px] font-bold">Проверьте уроки</h1>
        {fromPhoto ? (
          <p className="mt-2 rounded-3xl bg-[#FF9500] px-4 py-3 text-xl leading-snug font-semibold text-white">
            Это распознано с фото. Фото читается не идеально — проверьте каждый урок и исправьте ошибки.
          </p>
        ) : (
          <p className="mt-2 text-xl leading-snug text-muted-foreground">Можно изменить, удалить или добавить урок.</p>
        )}
        {fromPhoto && fromPhoto.skipped.length > 0 && (
          <details className="mt-3 rounded-3xl bg-card p-4 text-lg ring-1 ring-foreground/10">
            <summary className="min-h-11 font-semibold">Не понял {fromPhoto.skipped.length} строк — посмотреть</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {fromPhoto.skipped.map((line, index) => (
                <li key={`${index}-${line}`}>{line}</li>
              ))}
            </ul>
          </details>
        )}
        {error && <p className="mt-3 rounded-3xl bg-destructive px-4 py-3 text-xl text-white">{error}</p>}

        {days.map((day) => {
          const list = drafts
            .filter((item) => item.weekday === day)
            .sort((a, b) => a.number - b.number)
          return (
            <section key={day} className="mt-6">
              <h2 className="text-2xl font-bold">{WEEKDAY_NAMES[day]}</h2>
              <div className="mt-2 space-y-3">
                {list.length === 0 && <p className="text-lg text-muted-foreground">Уроков нет</p>}
                {list.map((item) => (
                  <div key={item.key} className="rounded-3xl bg-card p-4 ring-1 ring-foreground/10">
                    <div className="grid grid-cols-[88px_1fr_1fr] gap-2">
                      <label className="text-base font-semibold">
                        Урок №
                        <input
                          inputMode="numeric"
                          value={String(item.number)}
                          className="mt-1 h-14 w-full rounded-2xl border border-input bg-transparent px-3 text-2xl"
                          onChange={(event) => {
                            const value = Number(event.target.value.replace(/\D/g, "").slice(0, 2) || "0")
                            updateDraft(item.key, { number: Math.min(12, value) })
                          }}
                        />
                      </label>
                      <label className="text-base font-semibold">
                        Начало
                        <input
                          type="time"
                          value={item.start}
                          className="relative mt-1 h-14 w-full rounded-2xl border border-input bg-transparent px-2 text-xl"
                          onChange={(event) => updateDraft(item.key, { start: event.target.value })}
                        />
                      </label>
                      <label className="text-base font-semibold">
                        Конец
                        <input
                          type="time"
                          value={item.end}
                          className="relative mt-1 h-14 w-full rounded-2xl border border-input bg-transparent px-2 text-xl"
                          onChange={(event) => updateDraft(item.key, { end: event.target.value })}
                        />
                      </label>
                    </div>
                    <label className="mt-3 block text-base font-semibold">
                      Предмет
                      <Input
                        className="mt-1"
                        value={item.subject}
                        maxLength={80}
                        placeholder="Например, Алгебра"
                        onValueChange={(value) => updateDraft(item.key, { subject: value })}
                      />
                    </label>
                    <div className="mt-3 grid grid-cols-[110px_1fr] gap-2">
                      <label className="text-base font-semibold">
                        Кабинет
                        <Input
                          className="mt-1"
                          value={item.room}
                          maxLength={30}
                          placeholder="214"
                          onValueChange={(value) => updateDraft(item.key, { room: value })}
                        />
                      </label>
                      <label className="text-base font-semibold">
                        Учитель
                        <Input
                          className="mt-1"
                          value={item.teacher}
                          maxLength={60}
                          placeholder="Иванова М. П."
                          onValueChange={(value) => updateDraft(item.key, { teacher: value })}
                        />
                      </label>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <select
                        aria-label="День недели"
                        value={item.weekday}
                        className="h-12 rounded-2xl border border-input bg-transparent px-3 text-lg"
                        onChange={(event) => updateDraft(item.key, { weekday: Number(event.target.value) })}
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((value) => (
                          <option key={value} value={value}>
                            {WEEKDAY_NAMES[value]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="min-h-12 px-2 text-lg font-semibold text-destructive"
                        onClick={() => setDrafts((current) => current.filter((draft) => draft.key !== item.key))}
                      >
                        Удалить урок
                      </button>
                    </div>
                  </div>
                ))}
                <Button size="xl" variant="outline" className="h-14 w-full text-xl" onClick={() => addLesson(day)}>
                  + Урок в {WEEKDAY_SHORT[day].toLowerCase()}
                </Button>
              </div>
            </section>
          )
        })}

        <div className="fixed inset-x-0 bottom-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
          <div className="mx-auto max-w-[448px]">
            <Button size="xl" className="w-full" disabled={busy} onClick={() => void saveDrafts()}>
              {busy ? "Сохраняю…" : "Всё верно, сохранить"}
            </Button>
          </div>
        </div>
      </main>
    )
  }

  // ───────────────────────── Main view ─────────────────────────
  const hasLessons = (data?.lessons.length ?? 0) > 0
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[480px] px-4 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),24px)]">
      <Button variant="ghost" className="h-12 px-2 text-xl font-semibold text-primary" onClick={onBack}>
        ← Назад
      </Button>
      <h1 className="px-1 text-[34px] font-bold">Расписание</h1>
      <p className="px-1 text-lg text-muted-foreground">Сегодня {WEEKDAY_NAMES[local.weekday]?.toLowerCase()}</p>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => void onPhoto(event.target.files?.[0])}
      />

      {ocr && (
        <div role="status" className="mt-4 rounded-3xl bg-primary px-4 py-4 text-primary-foreground">
          <p className="text-xl font-semibold">{ocr.stage}… {ocr.percent}%</p>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-white/30">
            <div className="h-full bg-white transition-all" style={{ width: `${ocr.percent}%` }} />
          </div>
          <p className="mt-2 text-lg">Первый раз может занять минуту.</p>
        </div>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-3xl bg-primary px-4 py-4 text-xl font-semibold text-primary-foreground">
          {notice}
        </p>
      )}
      {error && <p className="mt-4 rounded-3xl bg-destructive px-4 py-4 text-xl text-white">{error}</p>}
      {!data && !error && <p className="py-16 text-center text-2xl">Загрузка…</p>}

      {data && !hasLessons && (
        <div className="mt-4 rounded-[28px] bg-card px-5 py-8 text-center ring-1 ring-foreground/10">
          <p className="text-2xl font-bold">Пока нет расписания</p>
          <p className="mt-3 text-xl leading-snug text-muted-foreground">
            Сфотографируйте школьное расписание — я сама его прочитаю. Потом проверите и сохраните.
          </p>
        </div>
      )}

      {data && hasLessons && (
        <>
          {!data.settings.enabled && (
            <p className="mt-4 rounded-3xl bg-[#FF9500] px-4 py-3 text-xl font-semibold text-white">Напоминания об уроках выключены.</p>
          )}
          {data.settings.enabled && paused && data.settings.pauseUntil && (
            <p className="mt-4 rounded-3xl bg-[#FF9500] px-4 py-3 text-xl font-semibold text-white">
              Каникулы: не напоминаю до {formatDate(data.settings.pauseUntil)} включительно.
            </p>
          )}

          <section className="mt-4">
            {focus ? (
              <article
                className={cn(
                  "rounded-[28px] p-5",
                  focus.ringing ? "bg-[#FF3B30] text-white" : "bg-primary text-primary-foreground",
                )}
              >
                <p className="text-xl font-semibold opacity-90">
                  {focus.weekday !== local.weekday
                    ? WEEKDAY_NAMES[focus.weekday]
                    : focus.effectiveStart && (toMinutes(focus.effectiveStart) ?? 0) <= local.minutes
                      ? "Сейчас идёт"
                      : "Следующий урок"}
                  {" · "}
                  {focus.number}-й
                </p>
                <p className="mt-1 text-5xl font-bold tracking-tight">{timeRange(focus)}</p>
                <h2 className="mt-2 text-[34px] leading-tight font-bold">{focus.subject}</h2>
                {focus.room && <p className="mt-1 text-2xl">{/^\d/.test(focus.room) ? `Кабинет ${focus.room}` : focus.room}</p>}
                {focus.teacher && <p className="mt-1 text-2xl">Ведёт {focus.teacher}</p>}
                {focus.ringing && (
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <Button size="xl" className="bg-white text-[#FF3B30] hover:bg-white" disabled={busy} onClick={() => void lessonAction(focus, "done")}>
                      Сделано
                    </Button>
                    <Button size="xl" variant="secondary" className="bg-white/20 text-white" disabled={busy} onClick={() => void lessonAction(focus, "snooze")}>
                      Отложить
                    </Button>
                  </div>
                )}
                <Button
                  size="xl"
                  variant="secondary"
                  className="mt-4 w-full bg-white/20 text-white hover:bg-white/30"
                  onClick={() => speakLesson(focus)}
                >
                  {speaking ? "Стоп" : "🔊 Прочитать вслух"}
                </Button>
              </article>
            ) : (
              <article className="rounded-[28px] bg-card p-5 ring-1 ring-foreground/10">
                <p className="text-2xl font-bold">Сегодня уроков больше нет</p>
                {upcomingDay && (
                  <p className="mt-2 text-xl leading-snug text-muted-foreground">
                    {upcomingDay.offset === 1 ? "Завтра" : WEEKDAY_NAMES[upcomingDay.day]}: {upcomingDay.lessons[0].subject}
                    {upcomingDay.lessons[0].effectiveStart ? ` в ${upcomingDay.lessons[0].effectiveStart}` : ""}
                  </p>
                )}
                <Button size="xl" variant="outline" className="mt-4 w-full" onClick={() => speakLesson(null)}>
                  {speaking ? "Стоп" : "🔊 Прочитать вслух"}
                </Button>
              </article>
            )}
          </section>

          {today.length > 0 && (
            <section className="mt-6">
              <h2 className="text-2xl font-bold">Сегодня</h2>
              <LessonList lessons={today} focusId={focus?.id ?? null} />
            </section>
          )}

          <section className="mt-6">
            <h2 className="text-2xl font-bold">Вся неделя</h2>
            {[1, 2, 3, 4, 5, 6, 7]
              .filter((day) => (byDay.get(day)?.length ?? 0) > 0)
              .map((day) => (
                <div key={day} className="mt-4">
                  <h3 className={cn("text-xl font-bold", day === local.weekday && "text-primary")}>
                    {WEEKDAY_NAMES[day]}
                    {day === local.weekday ? " · сегодня" : ""}
                  </h3>
                  <LessonList lessons={byDay.get(day) ?? []} focusId={focus?.id ?? null} />
                </div>
              ))}
          </section>
        </>
      )}

      <section className="mt-6 space-y-3">
        <Button size="xl" className="w-full" disabled={Boolean(ocr)} onClick={() => fileRef.current?.click()}>
          {hasLessons ? "Загрузить новое фото" : "Загрузить фото расписания"}
        </Button>
        <Button size="xl" variant="secondary" className="w-full" onClick={() => startEdit(null)}>
          {hasLessons ? "Изменить уроки" : "Ввести вручную"}
        </Button>
        <Button
          size="xl"
          variant="outline"
          className="w-full"
          onClick={() => {
            setBells(data?.settings.bells.length ? data.settings.bells : DEFAULT_BELLS)
            setView("bells")
          }}
        >
          Звонки (время уроков)
        </Button>
      </section>

      {data && (
        <section className="mt-8 space-y-3">
          <h2 className="text-2xl font-bold">Напоминания об уроках</h2>
          <p className="text-xl leading-snug text-muted-foreground">
            За 5 минут до начала. Повторяет, пока не нажмёте «Сделано» или «Отложить», но не дольше конца урока.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="xl"
              variant={data.settings.enabled ? "default" : "outline"}
              disabled={busy}
              onClick={() => void patchSettings({ enabled: true }, "Напоминания об уроках включены")}
            >
              Включены
            </Button>
            <Button
              size="xl"
              variant={!data.settings.enabled ? "default" : "outline"}
              disabled={busy}
              onClick={() => void patchSettings({ enabled: false }, "Напоминания об уроках выключены")}
            >
              Выключены
            </Button>
          </div>

          <h3 className="pt-2 text-xl font-bold">Режим для уроков</h3>
          {data.modes.map((mode) => (
            <Button
              key={mode.id}
              size="xl"
              variant={activeModeId === mode.id ? "default" : "outline"}
              className="h-auto min-h-16 w-full flex-col items-start py-3 text-left whitespace-normal"
              disabled={busy}
              onClick={() => void patchSettings({ modeId: mode.id }, `Для уроков: ${mode.name}`)}
            >
              <span>{mode.name}</span>
              <span className="text-lg font-normal opacity-80">
                Повтор каждые {mode.nagIntervalMinutes} мин{mode.siren ? " · сирена" : ""}
              </span>
            </Button>
          ))}

          <h3 className="pt-2 text-xl font-bold">Каникулы</h3>
          {paused && data.settings.pauseUntil ? (
            <>
              <p className="text-xl">Пауза до {formatDate(data.settings.pauseUntil)} включительно.</p>
              <Button size="xl" variant="secondary" className="w-full" disabled={busy} onClick={() => void patchSettings({ pauseUntil: null }, "Пауза снята")}>
                Снять паузу
              </Button>
            </>
          ) : (
            <>
              <p className="text-xl leading-snug text-muted-foreground">Не напоминать об уроках до этой даты (включительно):</p>
              <input
                type="date"
                value={pauseDate}
                min={local.date}
                aria-label="Пауза до"
                className="relative h-16 w-full rounded-2xl border border-input bg-card px-4 text-2xl"
                onChange={(event) => setPauseDate(event.target.value)}
              />
              <Button
                size="xl"
                variant="secondary"
                className="w-full"
                disabled={busy || !pauseDate}
                onClick={() => void patchSettings({ pauseUntil: pauseDate }, `Каникулы: пауза до ${formatDate(pauseDate)}`)}
              >
                Поставить паузу
              </Button>
            </>
          )}
        </section>
      )}
    </main>
  )
}

function LessonList({ lessons, focusId }: { lessons: LessonDto[]; focusId: string | null }) {
  return (
    <ol className="mt-2 space-y-2">
      {lessons.map((lesson) => (
        <li
          key={lesson.id}
          className={cn(
            "rounded-3xl bg-card px-4 py-3 ring-1 ring-foreground/10",
            lesson.id === focusId && "outline outline-4 outline-offset-1 outline-[#007AFF]",
          )}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-2xl font-bold">
              {lesson.number}. {lesson.subject}
            </span>
            <span className="shrink-0 text-lg tabular-nums text-muted-foreground">{timeRange(lesson)}</span>
          </div>
          {(lesson.room || lesson.teacher) && (
            <p className="mt-1 text-lg text-muted-foreground">
              {[lesson.room ? (/^\d/.test(lesson.room) ? `каб. ${lesson.room}` : lesson.room) : null, lesson.teacher]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}
