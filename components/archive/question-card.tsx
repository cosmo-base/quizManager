"use client"

import { Check } from "lucide-react"
import type { ArchiveQuestionStatus } from "@/lib/services/gas-contract"
import { ARCHIVE_PLATFORM_LABEL } from "@/lib/archive-filter"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export interface ArchiveCardData {
  id: string
  text: string
  postedOn: string
  platforms: string[]
  status: ArchiveQuestionStatus
  similarGroup?: string
  /** 選択肢すべて（無ければ correctText だけを出す） */
  choices?: { id: string; text: string }[]
  correct?: string
  correctText?: string
}

/** 問題1問のカード：ID・出題日・媒体・状態・まとまり・問題文・選択肢（正解に印） */
export function ArchiveQuestionCard({ q, onOpen, showGroup = true }: { q: ArchiveCardData; onOpen: (id: string) => void; showGroup?: boolean }) {
  const choices = (q.choices ?? []).filter((c) => c.text.trim())
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <button type="button" className="font-mono text-sm text-primary underline-offset-4 hover:underline" onClick={() => onOpen(q.id)}>
          {q.id}
        </button>
        <span>{q.postedOn}</span>
        <span>{q.platforms.map((p) => ARCHIVE_PLATFORM_LABEL[p] ?? p).join("・")}</span>
        {q.status === "stopped" && <Badge variant="destructive">停止中</Badge>}
        {showGroup && q.similarGroup && <span className="rounded border border-border px-1 font-mono">似：{q.similarGroup}</span>}
      </div>
      <p className="whitespace-pre-wrap">{q.text}</p>
      {choices.length > 0 ? (
        <ol className="flex flex-col gap-0.5" aria-label="選択肢">
          {choices.map((c) => {
            const ok = c.id === q.correct
            return (
              <li key={c.id} className={cn("flex items-start gap-1.5 text-xs", ok ? "font-medium text-foreground" : "text-muted-foreground")}>
                <span className="w-4 shrink-0 font-mono">{c.id}.</span>
                <span className="min-w-0 flex-1">{c.text}</span>
                {ok && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-primary">
                    <Check aria-hidden className="size-3.5" />
                    正解
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">正解：{q.correctText || "—"}</p>
      )}
    </div>
  )
}
