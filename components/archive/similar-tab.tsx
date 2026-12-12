"use client"

import { useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { useQuiz } from "@/lib/store/quiz-store"
import { getBackend } from "@/lib/services"
import type { ArchiveQuestionSummary, ArchiveSaveNoticeInput, ArchiveSimilarCandidates, ArchiveSimilarCard, ArchiveSimilarOnly } from "@/lib/services/gas-contract"
import { errorMessage } from "@/lib/archive"
import { ArchiveQuestionCard } from "./question-card"
import { Badge } from "@/components/ui/badge"
import { SimpleSelect } from "@/components/shared/simple-select"
import { ArchiveQuestionEditor } from "./question-editor"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/shared/states"

const PAGE = 100

type Candidate = ArchiveSimilarCandidates["candidates"][number]
const keyOf = (c: Candidate) => `${c.a.id}|${c.b.id}`

/** 似た問題の候補：運営が見て「一緒に出さない」か「一緒に出してよい」を2問ずつ選ぶ（選んだ組は候補から消える） */
export function ArchiveSimilarTab({ canEdit, onDraftNotice }: { canEdit: boolean; onDraftNotice: (draft: ArchiveSaveNoticeInput) => void }) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [data, setData] = useState<ArchiveSimilarCandidates | null>(null)
  const [limit, setLimit] = useState(PAGE)
  // 絞り込み：未確認だけ／似た問題だけ／両方
  const [only, setOnly] = useState<ArchiveSimilarOnly>("")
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
      .archiveSimilarCandidates(limit, only)
      .then(setData)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [backend, limit, only])
  useEffect(() => load(), [load])

  const done = (c: Candidate) =>
    setData((d) =>
      d
        ? {
            ...d,
            total: Math.max(0, d.total - 1),
            reviewTotal: d.reviewTotal !== undefined && c.review ? Math.max(0, d.reviewTotal - 1) : d.reviewTotal,
            similarTotal: d.similarTotal !== undefined && !c.review ? Math.max(0, d.similarTotal - 1) : d.similarTotal,
            candidates: d.candidates.filter((x) => keyOf(x) !== keyOf(c)),
          }
        : d,
    )

  const decide = (c: Candidate, decision: "block" | "allow") => {
    setBusy(keyOf(c))
    backend
      .archivePairSet(c.a.id, c.b.id, decision)
      .then(() => {
        done(c)
        toast.success(decision === "block" ? `${c.a.id} と ${c.b.id} を一緒に出さないにしました` : `${c.a.id} と ${c.b.id} を一緒に出してよいにしました`, {
          description: "出題にすぐ反映されます",
        })
      })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(null))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          まだ決めていない組を並べています。先頭は「未確認」の組（まとまりをやめたときに一緒に出るようになった組など。確認するまでは一緒に出ます）、その後に問題文と正解が近い組を近い順に並べます。同じ回に出ると答えが分かってしまう組なら「一緒に出さない」、分からない組なら「一緒に出してよい」を選びます。答えの文字が相手の問題文にある組は、自動で一緒に出さないので、ここには出ません。
          {data && (
            <span className="ml-1 text-foreground">
              残り {data.total} 組{data.reviewTotal !== undefined && `（未確認 ${data.reviewTotal} 組・似た問題 ${data.similarTotal ?? 0} 組）`}
            </span>
          )}
        </p>
        <SimpleSelect<ArchiveSimilarOnly>
          aria-label="候補の絞り込み"
          className="w-44"
          value={only}
          onChange={(v) => {
            setOnly(v)
            setLimit(PAGE)
          }}
          options={[
            { value: "", label: "すべて" },
            { value: "review", label: "未確認だけ" },
            { value: "similar", label: "似た問題だけ" },
          ]}
        />
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
          読み込み直す
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {data === null ? (
        !error && <p className="text-sm text-muted-foreground">読み込んでいます…（はじめは数十秒かかることがあります）</p>
      ) : data.candidates.length === 0 ? (
        <EmptyState title="候補はありません" description="未確認の組と近い組は、すべて決めました。" />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.candidates.map((c) => (
            <li key={keyOf(c)} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {c.review && <Badge variant="outline">未確認</Badge>}
                {c.review && c.reviewNote && <span>{c.reviewNote}</span>}
                {c.score > 0 && <span>近さ {Math.round(c.score * 100)}%</span>}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {card(c.a)}
                {card(c.b)}
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy !== null} onClick={() => decide(c, "block")}>
                    一緒に出さない
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => decide(c, "allow")}>
                    一緒に出してよい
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
        onSaved={(sum) => setById((prev) => (prev[sum.id] ? { ...prev, [sum.id]: { ...prev[sum.id], ...sum } } : prev))}
        // ポップアップで一緒に出す・出さないを決めたら、決めた組が候補から消えるよう読み直す
        onPairsChanged={load}
        onDraftNotice={(draft) => {
          setOpenId(null)
          onDraftNotice(draft)
        }}
      />
    </div>
  )
}
