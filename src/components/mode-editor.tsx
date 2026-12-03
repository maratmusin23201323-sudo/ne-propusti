"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ADVANCE_CHOICES, INTERVAL_CHIPS, minutesWord, modeExplanation, normalizeAdvances } from "@/lib/modes"
import type { ModeDto, ModeWrite } from "@/lib/types"
import { cn } from "@/lib/utils"

export function ModeEditor({
  mode,
  suggestedName,
  onBack,
  onSave,
  onDelete,
}: {
  mode: ModeDto | null
  suggestedName: string
  onBack: () => void
  onSave: (value: ModeWrite) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [name, setName] = useState(mode?.name ?? suggestedName)
  const [interval, setIntervalMinutes] = useState(mode?.nagIntervalMinutes ?? 5)
  const [advances, setAdvances] = useState<number[]>(mode?.advanceMinutes ?? [])
  const [autoSpeak, setAutoSpeak] = useState(mode?.autoSpeak ?? false)
  const [siren, setSiren] = useState(mode?.siren ?? false)
  const [makeDefault, setMakeDefault] = useState(mode?.isDefault ?? false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [askDelete, setAskDelete] = useState(false)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  function toggleAdvance(minutes: number) {
    setAdvances((current) =>
      current.includes(minutes) ? current.filter((item) => item !== minutes) : normalizeAdvances([...current, minutes]),
    )
  }

  async function save() {
    setPending(true)
    setError(null)
    try {
      await onSave({
        name,
        nagIntervalMinutes: interval,
        advanceMinutes: advances,
        autoSpeak,
        siren,
        makeDefault,
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не получилось сохранить")
      setPending(false)
    }
  }

  const lines = modeExplanation({ nagIntervalMinutes: interval, advanceMinutes: advances, autoSpeak, siren })

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <header className="px-3 pt-[max(env(safe-area-inset-top),12px)]">
        <Button variant="ghost" className="h-12 px-3 text-xl font-semibold text-primary" onClick={onBack}>
          ← Назад
        </Button>
        <h1 className="px-2 text-[32px] leading-tight font-bold">{mode ? "Режим" : "Свой режим"}</h1>
      </header>
      <div className="flex-1 space-y-6 px-4 py-4">
        <div className="space-y-2 rounded-3xl bg-muted p-4">
          {lines.map((line) => (
            <p key={line} className="text-xl leading-snug">
              {line}
            </p>
          ))}
        </div>
        <div className="space-y-2">
          <Label htmlFor="mode-name">Название</Label>
          <Input id="mode-name" value={name} onValueChange={setName} maxLength={40} />
        </div>
        <div className="space-y-3">
          <Label>Как часто повторять</Label>
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              className="size-20 rounded-3xl text-4xl"
              aria-label="Реже"
              onClick={() => setIntervalMinutes((value) => Math.max(1, value - 1))}
            >
              −
            </Button>
            <div className="text-center">
              <div className="text-6xl font-bold tabular-nums">{interval}</div>
              <div className="text-xl">{minutesWord(interval)}</div>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="size-20 rounded-3xl text-4xl"
              aria-label="Чаще"
              onClick={() => setIntervalMinutes((value) => Math.min(60, value + 1))}
            >
              +
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {INTERVAL_CHIPS.map((chip) => (
              <Button
                key={chip}
                type="button"
                variant={interval === chip ? "default" : "outline"}
                className="h-14 rounded-2xl text-xl"
                onClick={() => setIntervalMinutes(chip)}
              >
                {chip}
              </Button>
            ))}
          </div>
          <p className="text-lg leading-snug text-muted-foreground">От 1 до 60 минут. Без ограничения по числу раз.</p>
        </div>
        <div className="space-y-3">
          <Label>Предупредить заранее</Label>
          <Button
            type="button"
            variant={advances.length === 0 ? "default" : "outline"}
            className="h-14 w-full rounded-2xl text-xl"
            onClick={() => setAdvances([])}
          >
            Без предупреждения
          </Button>
          {ADVANCE_CHOICES.map((choice) => {
            const on = advances.includes(choice.minutes)
            return (
              <Button
                key={choice.minutes}
                type="button"
                variant={on ? "default" : "outline"}
                className="h-14 w-full rounded-2xl text-xl"
                aria-pressed={on}
                onClick={() => toggleAdvance(choice.minutes)}
              >
                {choice.label}
              </Button>
            )
          })}
        </div>
        <div className="space-y-3">
          <Label>Голос</Label>
          <div className="grid grid-cols-1 gap-2">
            <Button
              type="button"
              variant={autoSpeak ? "default" : "outline"}
              className="h-16 rounded-2xl text-xl"
              onClick={() => setAutoSpeak(true)}
            >
              Читать вслух из уведомления
            </Button>
            <Button
              type="button"
              variant={!autoSpeak ? "default" : "outline"}
              className="h-16 rounded-2xl text-xl"
              onClick={() => setAutoSpeak(false)}
            >
              Не читать само
            </Button>
          </div>
        </div>
        <div className="space-y-3">
          <Label>Сирена</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={siren ? "default" : "outline"}
              className="h-16 rounded-2xl text-xl"
              aria-pressed={siren}
              onClick={() => setSiren(true)}
            >
              Сирена: вкл
            </Button>
            <Button
              type="button"
              variant={!siren ? "default" : "outline"}
              className="h-16 rounded-2xl text-xl"
              aria-pressed={!siren}
              onClick={() => setSiren(false)}
            >
              Выкл
            </Button>
          </div>
          <p className="text-lg leading-snug text-muted-foreground">
            Громко воет на весь экран, когда приложение открыто или открыто из уведомления. Проверить можно в Настройках.
          </p>
        </div>
        <Button
          type="button"
          variant={makeDefault ? "default" : "outline"}
          className={cn("h-16 w-full rounded-2xl text-xl", mode?.isDefault && "pointer-events-none")}
          onClick={() => setMakeDefault(true)}
        >
          {mode?.isDefault || makeDefault ? "Это режим по умолчанию" : "Сделать режимом по умолчанию"}
        </Button>
        {error && <p className="text-xl text-destructive">{error}</p>}
        {mode && !mode.presetKey && onDelete && (
          <Button type="button" variant="destructive" className="h-14 w-full rounded-2xl text-xl" onClick={() => setAskDelete(true)}>
            Удалить режим
          </Button>
        )}
        {mode?.presetKey && (
          <p className="text-lg leading-snug text-muted-foreground">Этот режим из набора. Его можно изменить, но не удалить.</p>
        )}
      </div>
      <div className="sticky bottom-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
        <Button size="xl" className="w-full" disabled={pending} onClick={() => void save()}>
          {pending ? "Сохраняю…" : "Сохранить"}
        </Button>
      </div>
      <Dialog open={askDelete} onOpenChange={setAskDelete}>
        <DialogContent showCloseButton={false} className="max-w-[420px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-2xl">Удалить режим?</DialogTitle>
            <DialogDescription className="text-lg">Напоминания с этим режимом нужно сначала перевести на другой.</DialogDescription>
          </DialogHeader>
          <Button
            size="xl"
            variant="destructive"
            className="bg-destructive text-white"
            onClick={() => void onDelete?.().catch((caught: unknown) => {
              setAskDelete(false)
              setError(caught instanceof Error ? caught.message : "Не удалось удалить")
            })}
          >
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
