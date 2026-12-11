"use client"

import { useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { useQuiz } from "@/lib/store/quiz-store"
import { getBackend } from "@/lib/services"
import type { ArchiveQuestionSummary, ArchiveSaveNoticeInput, ArchiveSimilarCandidates, ArchiveSimilarCard } from "@/lib/services/gas-contract"
import { errorMessage } from "@/lib/archive"
import { ArchiveQuestionCard } from "./question-card"
import { ArchiveQuestionEditor } from "./question-editor"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/states"

const PAGE = 100

type Candidate = ArchiveSimilarCandidates["candidates"][number]
const keyOf = (c: Candidate) => `${c.a.id}|${c.b.id}`

/** 似た問題の候補：運営が見て「まとめる（1回に1問まで）」か「違う（候補から外す）」を選ぶ */
export function ArchiveSimilarTab({ canEdit, onDraftNotice }: { canEdit: boolean; onDraftNotice: (draft: ArchiveSaveNoticeInput) => void }) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [data, setData] = useState<ArchiveSimilarCandidates | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  // 問題IDを押したら、このタブのまま問題の画面をポップアップで開く
  const [openId, setOpenId] = useState<string | null>(null)
  // 選択肢すべてを出すため、問題の一覧（選択肢・正解入り）も読む。読めなければ正解の文字だけを出す
  const [byId, setById] = useState<Record<string, ArchiveQuestionSummary>>({})
  useEffect(() => {
    backend
      .archiveListQuestions()
      .then((r) => setById(Object.fromEntries(r.questions.map((q) => [q.id, q]))))
      .catch(() => setById({}))
  }, [backend])
  const card = (q: ArchiveSimilarCard) => {
    const full = byId[q.id]
    return <ArchiveQuestionCard q={full ? { ...q, choices: full.choices, correct: full.correct } : q} onOpen={setOpenId} />
  }

  const load = useCallback(() => {
    setLoading(true)
    setError("")
    backend
      .archiveSimilarCandidates(limit)
      .then(setData)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [backend, limit])
  useEffect(() => load(), [load])

  const done = (c: Candidate) =>
    setData((d) => (d ? { total: Math.max(0, d.total - 1), candidates: d.candidates.filter((x) => keyOf(x) !== keyOf(c)) } : d))

  const merge = (c: Candidate) => {
    setBusy(keyOf(c))
    backend
      .archiveSimilarMerge(c.a.id, c.b.id)
      .then((r) => {
        done(c)
        toast.success(`${c.a.id} と ${c.b.id} をまとまり ${r.group} にしました`, { description: "1回の練習・テストに1問までになります" })
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null))
  }
  const dismiss = (c: Candidate) => {
    setBusy(keyOf(c))
    backend
      .archiveSimilarDismiss(c.a.id, c.b.id)
      .then(() => {
        done(c)
        toast.success("候補から外しました")
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          問題文と正解が近い組み合わせを、近い順に並べています。同じ内容を別の媒体・別の日に出したものなら「まとめる」（1回の練習・テストに1問まで）、違えば「違う」（候補から外す）を選びます。
          {data && <span className="ml-1 text-foreground">残り {data.total} 組</span>}
        </p>
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
          読み込み直す
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {data === null ? (
        !error && <p className="text-sm text-muted-foreground">読み込んでいます…（はじめは数十秒かかることがあります）</p>
      ) : data.candidates.length === 0 ? (
        <EmptyState title="候補はありません" description="近い組み合わせは、すべてまとめたか外しました。" />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.candidates.map((c) => (
            <li key={keyOf(c)} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>近さ {Math.round(c.score * 100)}%</span>
                {c.hint && <Badge variant="outline">答えが出る組（すでに同じ回には出しません）</Badge>}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {card(c.a)}
                {card(c.b)}
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy !== null} onClick={() => merge(c)}>
                    まとめる
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => dismiss(c)}>
                    違う
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.candidates.length && (
        <Button variant="outline" className="self-center" disabled={loading} onClick={() => setLimit((l) => l + PAGE)}>
          もっと見る
        </Button>
      )}
      <ArchiveQuestionEditor
        questionId={openId}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onSaved={(sum) => {
          // 一覧の選択肢と、候補のカードを新しい内容にする。同じまとまりになった組は候補から外す
          setById((prev) => (prev[sum.id] ? { ...prev, [sum.id]: { ...prev[sum.id], ...sum } } : prev))
          const patch = (c: ArchiveSimilarCard): ArchiveSimilarCard =>
            c.id === sum.id ? { ...c, text: sum.text ?? c.text, status: sum.status ?? c.status, similarGroup: sum.similarGroup ?? c.similarGroup } : c
          setData((d) => {
            if (!d) return d
            const next = d.candidates.map((x) => ({ ...x, a: patch(x.a), b: patch(x.b) }))
            const kept = next.filter((x) => (x.a.similarGroup || x.a.id) !== (x.b.similarGroup || x.b.id))
            return { total: Math.max(0, d.total - (next.length - kept.length)), candidates: kept }
          })
        }}
        onDraftNotice={(draft) => {
          setOpenId(null)
          onDraftNotice(draft)
        }}
      />
    </div>
  )
}
