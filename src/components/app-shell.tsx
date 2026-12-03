"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { CalendarDays, Settings } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AlarmOverlay } from "@/components/alarm-overlay"
import { ModeEditor } from "@/components/mode-editor"
import { Onboarding } from "@/components/onboarding"
import { ReminderCard } from "@/components/reminder-card"
import { ReminderForm } from "@/components/reminder-form"
import { SettingsScreen } from "@/components/settings-screen"
import { TimetableScreen } from "@/components/timetable-screen"
import { PinLock } from "@/components/pin-lock"
import { api, AuthError, closeNotifications, enablePush, pushAvailability, registerServiceWorker, type PushAvailability } from "@/lib/client"
import { deriveState, speechLine, todayHeading } from "@/lib/format"
import { nextCustomName } from "@/lib/modes"
import type { AlarmDto } from "@/lib/alarms"
import { unlockAudio } from "@/lib/siren"
import { speakRussian, stopSpeaking } from "@/lib/speech"
import type { TimetableDto } from "@/lib/timetable"
import { lessonLine } from "@/lib/timetable-parse"
import type { ModeDto, ModeWrite, ReminderDto, ReminderWrite } from "@/lib/types"
import { cn } from "@/lib/utils"

type Filter = "soon" | "due" | "done"
type Theme = "system" | "light" | "dark"
type Screen =
  | { name: "onboarding" }
  | { name: "list" }
  | { name: "form"; id: string | null }
  | { name: "settings" }
  | { name: "mode"; id: string | null }
  | { name: "pin" }
  | { name: "timetable" }

type Gate = "loading" | "setup" | "enter" | "open"

const FILTERS: { id: Filter; label: string }[] = [
  { id: "soon", label: "Скоро" },
  { id: "due", label: "Пора" },
  { id: "done", label: "Сделано" },
]

const SNOOZE = [
  { minutes: 10, label: "Через 10 минут" },
  { minutes: 30, label: "Через 30 минут" },
  { minutes: 60, label: "Через 1 час" },
  { minutes: 180, label: "Через 3 часа" },
]

function deviceZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow"
}

export function AppShell() {
  const [ready, setReady] = useState(false)
  const [screen, setScreen] = useState<Screen>({ name: "list" })
  const [reminders, setReminders] = useState<ReminderDto[]>([])
  const [modes, setModes] = useState<ModeDto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("soon")
  const [pickedFilter, setPickedFilter] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [banner, setBanner] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [speakNonce, setSpeakNonce] = useState<string | null>(null)
  const [snoozeFor, setSnoozeFor] = useState<ReminderDto | null>(null)
  const [theme, setTheme] = useState<Theme>("system")
  const [pushStatus, setPushStatus] = useState<PushAvailability | null>(null)
  const [pushMessage, setPushMessage] = useState<string | null>(null)
  const [gate, setGate] = useState<Gate>("loading")
  const skipThemeWrite = useRef(true)
  const [alarms, setAlarms] = useState<AlarmDto[]>([])
  const [testAlarm, setTestAlarm] = useState(false)
  const [alarmBusy, setAlarmBusy] = useState(false)
  const [lessonHighlight, setLessonHighlight] = useState<string | null>(null)
  const checkedHighlight = useRef<string | null>(null)

  const loadAlarms = useCallback(async () => {
    const data = await api<{ alarms: AlarmDto[] }>("/api/alarms")
    setAlarms(data.alarms)
  }, [])

  // Browsers allow sound only after a tap. Every tap (the PIN screen too) keeps audio unlocked for the siren.
  useEffect(() => {
    const unlock = () => unlockAudio()
    document.addEventListener("pointerdown", unlock, { passive: true })
    document.addEventListener("touchend", unlock, { passive: true })
    document.addEventListener("keydown", unlock)
    return () => {
      document.removeEventListener("pointerdown", unlock)
      document.removeEventListener("touchend", unlock)
      document.removeEventListener("keydown", unlock)
    }
  }, [])

  const load = useCallback(async () => {
    const data = await api<{ reminders: ReminderDto[]; modes: ModeDto[] }>("/api/reminders")
    setReminders(data.reminders)
    setModes(data.modes)
    setError(null)
  }, [])

  useLayoutEffect(() => {
    const saved = localStorage.getItem("np-theme")
    if (saved === "light" || saved === "dark" || saved === "system") setTheme(saved)
    if (localStorage.getItem("np-onboarded") !== "1") setScreen({ name: "onboarding" })
    const params = new URLSearchParams(window.location.search)
    const id = params.get("reminder")
    if (id) setHighlight(id)
    if (params.get("speak") === "1" && id) setSpeakNonce(params.get("n") || id)
    setReady(true)
  }, [])

  useEffect(() => {
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
      document.documentElement.classList.toggle("dark", dark)
      document.documentElement.style.colorScheme = dark ? "dark" : "light"
      document.documentElement.style.background = dark ? "#000000" : "#F2F2F7"
      const color = dark ? "#000000" : "#F2F2F7"
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", color))
    }
    apply()
    if (!skipThemeWrite.current) localStorage.setItem("np-theme", theme)
    skipThemeWrite.current = false
    const query = window.matchMedia("(prefers-color-scheme: dark)")
    query.addEventListener("change", apply)
    return () => query.removeEventListener("change", apply)
  }, [theme])

  useEffect(() => {
    registerServiceWorker()
    void fetch("/api/auth/status", { credentials: "same-origin" })
      .then((response) => response.json())
      .then((data: { pinSet?: boolean; unlocked?: boolean }) => {
        if (!data.pinSet) setGate("setup")
        else if (!data.unlocked) setGate("enter")
        else setGate("open")
      })
      .catch(() => setGate("enter"))
  }, [])

  useEffect(() => {
    if (gate !== "open") return
    void load()
      .catch((caught: unknown) => {
        if (caught instanceof AuthError) {
          setGate("enter")
          return
        }
        setError(caught instanceof Error ? caught.message : "Нет связи")
      })
      .finally(() => setLoading(false))
    const refresh = () => {
      void load().catch((caught: unknown) => {
        if (caught instanceof AuthError) setGate("enter")
      })
      void loadAlarms().catch(() => {})
    }
    void loadAlarms().catch(() => {})
    // Siren modes: check often so the alarm starts while the app is open, without a push tap.
    const alarmPoll = window.setInterval(() => void loadAlarms().catch(() => {}), 15000)
    const clock = window.setInterval(() => setNow(new Date()), 30000)
    const poll = window.setInterval(refresh, 20000)
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; reminderId?: string; speak?: boolean; nonce?: string } | null
      if (!data || typeof data !== "object") return
      if (data.type === "refresh") refresh()
      if (data.type === "open-reminder" && data.reminderId) {
        void loadAlarms().catch(() => {})
        checkedHighlight.current = null
        setHighlight(data.reminderId)
        if (data.speak) setSpeakNonce(data.nonce || `${data.reminderId}-${Date.now()}`)
        setScreen({ name: "list" })
      }
    }
    navigator.serviceWorker?.addEventListener("message", onMessage)
    return () => {
      window.clearInterval(clock)
      window.clearInterval(poll)
      window.clearInterval(alarmPoll)
      document.removeEventListener("visibilitychange", onVisible)
      navigator.serviceWorker?.removeEventListener("message", onMessage)
    }
  }, [load, loadAlarms, gate])

  useEffect(() => {
    void pushAvailability().then(setPushStatus).catch(() => setPushStatus("unsupported"))
  }, [screen])

  useEffect(() => {
    if (!speakNonce || !highlight) return
    const reminder = reminders.find((item) => item.id === highlight)
    if (!reminder?.mode.autoSpeak) return
    const key = `np-spoke-${speakNonce}`
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, "1")
    speakRussian(speechLine(reminder, new Date()))
    document.getElementById(`reminder-${reminder.id}`)?.scrollIntoView({ block: "center" })
  }, [speakNonce, highlight, reminders])

  useEffect(() => {
    if (!highlight || loading || gate !== "open") return
    if (reminders.some((item) => item.id === highlight)) return
    if (checkedHighlight.current === highlight) return
    checkedHighlight.current = highlight
    void api<TimetableDto & { modes: ModeDto[] }>("/api/timetable")
      .then((data) => {
        const lesson = data.lessons.find((item) => item.reminderId === highlight)
        if (!lesson) return
        setLessonHighlight(highlight)
        setScreen({ name: "timetable" })
        const modeId = data.settings.modeId ?? data.modes.find((mode) => mode.isDefault)?.id
        const mode = data.modes.find((item) => item.id === modeId)
        if (!speakNonce || !mode?.autoSpeak || mode.siren) return
        const key = `np-spoke-${speakNonce}`
        if (sessionStorage.getItem(key)) return
        sessionStorage.setItem(key, "1")
        speakRussian(`Урок: ${lessonLine(lesson)}. Начало в ${lesson.effectiveStart ?? ""}.`)
      })
      .catch(() => {})
  }, [highlight, loading, gate, reminders, speakNonce])

  useEffect(() => {
    if (pickedFilter || reminders.length === 0) return
    if (reminders.some((item) => deriveState(item, Date.now()) === "overdue")) setFilter("due")
    setPickedFilter(true)
  }, [reminders, pickedFilter])

  useEffect(() => {
    if (!highlight) return
    const reminder = reminders.find((item) => item.id === highlight)
    if (!reminder) return
    const state = deriveState(reminder, Date.now())
    setFilter(state === "overdue" ? "due" : state === "done" ? "done" : "soon")
    setPickedFilter(true)
    document.getElementById(`reminder-${reminder.id}`)?.scrollIntoView({ block: "center" })
  }, [highlight, reminders])

  const visible = useMemo(() => {
    const nowMs = now.getTime()
    return reminders
      .filter((item) => {
        const state = deriveState(item, nowMs)
        if (filter === "done") return state === "done"
        if (filter === "due") return state === "overdue"
        return state === "upcoming" || state === "snoozed"
      })
      .sort((a, b) => {
        if (filter === "done") return Date.parse(b.completedAt || b.updatedAt) - Date.parse(a.completedAt || a.updatedAt)
        const aTime = a.snoozeUntil && Date.parse(a.snoozeUntil) > nowMs ? Date.parse(a.snoozeUntil) : Date.parse(a.occurrenceAt || a.updatedAt)
        const bTime = b.snoozeUntil && Date.parse(b.snoozeUntil) > nowMs ? Date.parse(b.snoozeUntil) : Date.parse(b.occurrenceAt || b.updatedAt)
        return aTime - bTime
      })
  }, [reminders, filter, now])

  const counts = useMemo(() => {
    const nowMs = now.getTime()
    return {
      soon: reminders.filter((item) => ["upcoming", "snoozed"].includes(deriveState(item, nowMs))).length,
      due: reminders.filter((item) => deriveState(item, nowMs) === "overdue").length,
      done: reminders.filter((item) => deriveState(item, nowMs) === "done").length,
    }
  }, [reminders, now])

  async function finishOnboarding() {
    localStorage.setItem("np-onboarded", "1")
    setScreen({ name: "list" })
    setPushStatus(await pushAvailability())
  }

  async function saveReminder(value: ReminderWrite, id: string | null) {
    if (id) {
      await api(`/api/reminders/${id}`, { method: "PATCH", body: JSON.stringify(value) })
    } else {
      await api("/api/reminders", { method: "POST", body: JSON.stringify(value) })
    }
    await load()
    setBanner(id ? "Сохранено" : "Напоминание создано")
    setScreen({ name: "list" })
  }

  async function removeReminder(id: string) {
    await api(`/api/reminders/${id}`, { method: "DELETE" })
    await closeNotifications(id)
    await load()
    setBanner("Удалено")
    setScreen({ name: "list" })
  }

  async function markDone(reminder: ReminderDto) {
    setBusyId(reminder.id)
    try {
      const result = await api<{ followup: string | null }>(`/api/reminders/${reminder.id}/done`, {
        method: "POST",
        body: JSON.stringify({ occurrenceKey: reminder.occurrenceKey }),
      })
      await closeNotifications(reminder.id)
      setBanner(result.followup ? `Сделано. Следующий раз: ${result.followup}` : "Сделано. Больше не напомню.")
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось")
    } finally {
      setBusyId(null)
    }
  }

  async function snooze(reminder: ReminderDto, minutes: number) {
    setBusyId(reminder.id)
    setSnoozeFor(null)
    try {
      const result = await api<{ reminder: ReminderDto }>(`/api/reminders/${reminder.id}/snooze`, {
        method: "POST",
        body: JSON.stringify({ minutes }),
      })
      await closeNotifications(reminder.id)
      const until = result.reminder.snoozeUntil
      setBanner(until ? `Отложено до ${new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(until))}` : "Отложено")
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось")
    } finally {
      setBusyId(null)
    }
  }

  const activeAlarm = alarms[0] ?? null

  async function answerAlarm(kind: "done" | "snooze") {
    if (testAlarm) {
      setTestAlarm(false)
      return
    }
    if (!activeAlarm) return
    setAlarmBusy(true)
    try {
      await api(`/api/reminders/${activeAlarm.reminderId}/${kind}`, {
        method: "POST",
        body: JSON.stringify({ occurrenceKey: activeAlarm.occurrenceKey, minutes: activeAlarm.snoozeMinutes }),
      })
      await closeNotifications(activeAlarm.reminderId)
      setAlarms((current) => current.filter((item) => item.reminderId !== activeAlarm.reminderId))
      setBanner(kind === "done" ? "Сделано" : `Отложено на ${activeAlarm.snoozeMinutes} минут`)
      await Promise.all([load(), loadAlarms()])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось")
    } finally {
      setAlarmBusy(false)
    }
  }

  const alarmOn = gate === "open" && (testAlarm || Boolean(activeAlarm))
  const overlay = alarmOn ? (
      <AlarmOverlay
        key={testAlarm ? "test" : `${activeAlarm?.reminderId}:${activeAlarm?.occurrenceKey}`}
        alarm={
          testAlarm
            ? { title: "Так звучит сирена", body: "Она включается, когда приложение открыто и пришло время.", snoozeMinutes: 10, test: true }
            : { title: activeAlarm!.title, body: activeAlarm!.body, snoozeMinutes: activeAlarm!.snoozeMinutes }
        }
        busy={alarmBusy}
        onDone={() => void answerAlarm("done")}
        onSnooze={() => void answerAlarm("snooze")}
      />
    ) : null

  async function saveMode(value: ModeWrite, id: string | null) {
    if (id) await api(`/api/modes/${id}`, { method: "PATCH", body: JSON.stringify(value) })
    else await api("/api/modes", { method: "POST", body: JSON.stringify(value) })
    await load()
    setBanner("Режим сохранён")
    setScreen({ name: "settings" })
  }

  async function removeMode(id: string) {
    await api(`/api/modes/${id}`, { method: "DELETE" })
    await load()
    setBanner("Режим удалён")
    setScreen({ name: "settings" })
  }

  async function makeDefault(id: string) {
    await api(`/api/modes/${id}/default`, { method: "POST" })
    await load()
  }

  useEffect(() => {
    if (alarmOn) stopSpeaking()
  }, [alarmOn])

  return (
    <>
      {renderScreen()}
      {overlay}
    </>
  )

  function renderScreen() {
  if (!ready || gate === "loading") {
    return <main className="grid min-h-dvh place-items-center text-2xl">Загрузка…</main>
  }

  if (gate === "setup" || gate === "enter") {
    return <PinLock mode={gate} onDone={() => setGate("open")} />
  }

  if (screen.name === "pin") {
    return <PinLock mode="change" onDone={() => setScreen({ name: "settings" })} onCancel={() => setScreen({ name: "settings" })} />
  }

  if (screen.name === "onboarding") return <Onboarding onFinish={() => void finishOnboarding()} />

  if (screen.name === "form") {
    const reminder = reminders.find((item) => item.id === screen.id) ?? null
    return (
      <ReminderForm
        reminder={reminder}
        modes={modes}
        now={now}
        onBack={() => setScreen({ name: "list" })}
        onSave={(value) => saveReminder(value, screen.id)}
        onDelete={reminder ? () => removeReminder(reminder.id) : undefined}
      />
    )
  }

  if (screen.name === "mode") {
    const mode = modes.find((item) => item.id === screen.id) ?? null
    return (
      <ModeEditor
        mode={mode}
        suggestedName={nextCustomName(modes.map((item) => item.name))}
        onBack={() => setScreen({ name: "settings" })}
        onSave={(value) => saveMode(value, screen.id)}
        onDelete={mode && !mode.presetKey ? () => removeMode(mode.id) : undefined}
      />
    )
  }

  if (screen.name === "timetable") {
    return (
      <TimetableScreen
        now={now}
        highlightReminderId={lessonHighlight}
        onBack={() => {
          setLessonHighlight(null)
          setScreen({ name: "list" })
        }}
        onChanged={() => void loadAlarms().catch(() => {})}
      />
    )
  }

  if (screen.name === "settings") {
    return (
      <SettingsScreen
        modes={modes}
        theme={theme}
        pushStatus={pushStatus}
        pushMessage={pushMessage}
        onBack={() => setScreen({ name: "list" })}
        onTheme={setTheme}
        onEnablePush={async () => {
          const result = await enablePush()
          setPushMessage(result.ok ? "Уведомления включены." : result.reason)
          setPushStatus(await pushAvailability())
        }}
        onTestPush={async () => {
          try {
            await api("/api/push/test", { method: "POST" })
            setPushMessage("Проверка отправлена. Посмотрите уведомления.")
          } catch (caught) {
            setPushMessage(caught instanceof Error ? caught.message : "Не отправилось")
          }
        }}
        onEditMode={(id) => setScreen({ name: "mode", id })}
        onCreateMode={() => setScreen({ name: "mode", id: null })}
        onMakeDefault={makeDefault}
        onChangePin={() => setScreen({ name: "pin" })}
        onTestSiren={() => setTestAlarm(true)}
      />
    )
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <header className="shrink-0 px-5 pt-[max(env(safe-area-inset-top),16px)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[34px] leading-none font-bold tracking-tight">Не пропусти</h1>
            <p className="mt-2 text-lg text-muted-foreground">{todayHeading(now, deviceZone())}</p>
          </div>
          <Button variant="ghost" size="icon" className="size-14" aria-label="Настройки" onClick={() => setScreen({ name: "settings" })}>
            <Settings className="size-7" />
          </Button>
        </div>
        <Button
          size="xl"
          variant="secondary"
          className="mt-3 w-full justify-start gap-3"
          onClick={() => setScreen({ name: "timetable" })}
        >
          <CalendarDays className="size-7" />
          Расписание уроков
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
      {pushStatus && pushStatus !== "subscribed" && (
        <button
          type="button"
          className="mx-4 mt-3 block w-[calc(100%-2rem)] rounded-3xl bg-[#FF9500] px-4 py-3 text-left text-lg leading-snug font-semibold text-white"
          onClick={() => setScreen({ name: "settings" })}
        >
          {pushStatus === "needs-install"
            ? "Откройте значок с экрана «Домой», чтобы включить уведомления."
            : "Уведомления выключены. Нажмите здесь."}
        </button>
      )}

      {banner && (
        <p role="status" className="mx-4 mt-4 rounded-3xl bg-primary px-4 py-4 text-xl font-semibold text-primary-foreground">
          {banner}
        </p>
      )}
      {error && (
        <div className="mx-4 mt-4 rounded-3xl bg-destructive px-4 py-4 text-white">
          <p className="text-xl">{error}</p>
          <button type="button" className="mt-2 text-lg font-semibold underline" onClick={() => void load().finally(() => setError(null))}>
            Повторить
          </button>
        </div>
      )}

      <div role="tablist" aria-label="Список" className="mx-4 mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={cn(
              "min-h-12 rounded-xl text-lg font-semibold",
              filter === item.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
            )}
            onClick={() => {
              setFilter(item.id)
              setPickedFilter(true)
            }}
          >
            {item.label}
            {counts[item.id] > 0 ? ` ${counts[item.id]}` : ""}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3 px-4">
        {loading && <p className="py-16 text-center text-2xl">Загрузка…</p>}
        {!loading && visible.length === 0 && (
          <div className="rounded-[28px] bg-card px-5 py-10 text-center ring-1 ring-foreground/10">
            <p className="text-2xl font-bold">
              {filter === "due" ? "Нет просроченных" : filter === "done" ? "Пока ничего не отмечено" : "Пока пусто"}
            </p>
            <p className="mt-3 text-xl leading-snug text-muted-foreground">
              {filter === "soon" ? "Нажмите кнопку внизу и выберите, о чём напомнить." : "Можно посмотреть другие вкладки."}
            </p>
          </div>
        )}
        {visible.map((reminder) => (
          <ReminderCard
            key={reminder.id}
            reminder={reminder}
            now={now}
            highlighted={highlight === reminder.id}
            busy={busyId === reminder.id}
            onDone={() => void markDone(reminder)}
            onSnooze={() => setSnoozeFor(reminder)}
            onEdit={() => setScreen({ name: "form", id: reminder.id })}
          />
        ))}
      </div>
      </div>

      <div className="shrink-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
        <Button size="xl" className="w-full" onClick={() => setScreen({ name: "form", id: null })}>
          Новое напоминание
        </Button>
      </div>

      <Dialog open={Boolean(snoozeFor)} onOpenChange={(open) => !open && setSnoozeFor(null)}>
        <DialogContent showCloseButton={false} className="max-w-[420px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-2xl">Когда напомнить снова?</DialogTitle>
            <DialogDescription className="text-lg">Потом снова будет повторять, пока не нажмёте «Сделано».</DialogDescription>
          </DialogHeader>
          {SNOOZE.map((item) => (
            <Button
              key={item.minutes}
              size="xl"
              variant="secondary"
              onClick={() => snoozeFor && void snooze(snoozeFor, item.minutes)}
            >
              {item.label}
            </Button>
          ))}
          <Button size="xl" variant="outline" onClick={() => setSnoozeFor(null)}>
            Отмена
          </Button>
        </DialogContent>
      </Dialog>
    </main>
  )
  }
}
