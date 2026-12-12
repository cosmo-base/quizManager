"use client"

import { useState } from "react"
import { toast } from "sonner"
import { useQuiz } from "@/lib/store/quiz-store"
import { getBackend } from "@/lib/services"
import type { ArchivePairDecision, ArchivePairRow, ArchiveQuestionDetail } from "@/lib/services/gas-contract"
import { errorMessage, formatJst } from "@/lib/archive"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const DECISION_DONE: Record<ArchivePairDecision, string> = {
  block: "一緒に出さないにしました",
  allow: "一緒に出してよいにしました",
  clear: "取り消しました（自動の判定に戻しました）",
}

function Row({
  r,
  busy,
  canEdit,
  actions,
  onDecide,
}: {
  r: ArchivePairRow
  busy: boolean
  canEdit: boolean
  actions: { label: string; decision: ArchivePairDecision; variant?: "outline" | "ghost" }[]
  onDecide: (id: string, decision: ArchivePairDecision) => void
}) {
  return (
    <li className="flex flex-col gap-1 rounded-md bg-muted/40 p-2 sm:flex-row sm:items-start sm:gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="font-mono text-sm text-foreground">{r.id}</span>
          {r.source === "auto" ? (
            <span>自動：答えの文字「{r.word}」</span>
          ) : r.source === "review" ? (
            <span>未確認（まとまりをやめたときに一緒に出るようになった組。確認するまでは一緒に出ます）</span>
          ) : (
            <span>運営が決めた{r.by ? `（${r.by}${r.at ? `・${formatJst(r.at)}` : ""}）` : ""}</span>
          )}
          {r.source === "manual" && r.word && <span>（自動でも「{r.word}」で見つかる組）</span>}
          {r.status === "stopped" && <span>・停止中</span>}
        </div>
        <p className="line-clamp-2 text-sm">{r.text}</p>
        <p className="text-xs text-muted-foreground">正解：{r.correctText}</p>
      </div>
      {canEdit && (
        <div className="flex shrink-0 flex-wrap gap-1.5">
          {actions.map((a) => (
            <Button key={a.decision} size="sm" variant={a.variant ?? "outline"} disabled={busy} onClick={() => onDecide(r.id, a.decision)}>
              {a.label}
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}

/**
 * 一緒に出さない問題（自動：答えの文字が相手の問題文にある／運営が決めた）と、一緒に出してよいにした問題。
 * 2問ずつ「一緒に出さない／一緒に出してよい／取り消し（自動の判定に戻す）」を決める。版は増えない
 */
export function ArchivePairsSection({
  detail,
  canEdit,
  onChanged,
}: {
  detail: ArchiveQuestionDetail
  canEdit: boolean
  /** 決めたあとの最新の内容（pairs が新しくなる） */
  onChanged: (d: ArchiveQuestionDetail) => void
}) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [busy, setBusy] = useState(false)
  const [addId, setAddId] = useState("")
  if (!detail.pairs) return null
  const id = detail.question.id
  const blocked = detail.pairs.filter((r) => r.decision === "block")
  const reviews = detail.pairs.filter((r) => r.source === "review")
  const allowed = detail.pairs.filter((r) => r.decision === "allow" && r.source !== "review")

  const decide = (other: string, decision: ArchivePairDecision) => {
    const target = other.normalize("NFKC").trim().toUpperCase()
    if (!target || busy) return
    setBusy(true)
    backend
      .archivePairSet(id, target, decision)
      .then(() => backend.archiveGetQuestion(id))
      .then((d) => {
        onChanged(d)
        setAddId("")
        toast.success(`${target}：${DECISION_DONE[decision]}`, { description: "出題にすぐ反映されます" })
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(false))
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <h3 className="font-medium">一緒に出さない問題（{blocked.length}）</h3>
      <p className="text-xs text-muted-foreground">
        この問題と同じ回の練習・テストには出しません。答えの文字が相手の問題文にある組は自動で入ります。文字は違うのに答えが分かる組は下で足し、答えが分からない組は「一緒に出してよい」にします。
      </p>
      {blocked.length > 0 && (
        <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
          {blocked.map((r) => (
            <Row
              key={r.id}
              r={r}
              busy={busy}
              canEdit={canEdit}
              onDecide={decide}
              actions={r.source === "manual" ? [{ label: "一緒に出してよい", decision: "allow" }, { label: "取り消す", decision: "clear", variant: "ghost" }] : [{ label: "一緒に出してよい", decision: "allow" }]}
            />
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="一緒に出さない問題の問題ID" placeholder="問題ID（例：Q-0123）" className="w-48" value={addId} disabled={busy} onChange={(e) => setAddId(e.target.value)} onKeyDown={(e) => e.key === "Enter" && decide(addId, "block")} />
          <Button size="sm" disabled={busy || !addId.trim()} onClick={() => decide(addId, "block")}>
            一緒に出さない問題を足す
          </Button>
        </div>
      )}
      {reviews.length > 0 && (
        <details className="mt-1" open>
          <summary className="cursor-pointer text-xs font-medium">未確認の問題（{reviews.length}）</summary>
          <ul className="mt-1.5 flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            {reviews.map((r) => (
              <Row key={r.id} r={r} busy={busy} canEdit={canEdit} onDecide={decide} actions={[{ label: "一緒に出さない", decision: "block" }, { label: "一緒に出してよい", decision: "allow" }]} />
            ))}
          </ul>
        </details>
      )}
      {allowed.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-muted-foreground">一緒に出してよいにした問題（{allowed.length}）</summary>
          <ul className="mt-1.5 flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            {allowed.map((r) => (
              <Row key={r.id} r={r} busy={busy} canEdit={canEdit} onDecide={decide} actions={[{ label: "一緒に出さない", decision: "block" }, { label: "取り消す", decision: "clear", variant: "ghost" }]} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
