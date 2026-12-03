import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"

export default function Page() {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-2xl">Загрузка…</main>}>
      <AppShell />
    </Suspense>
  )
}
