"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Search } from "lucide-react"
import { useQuiz } from "@/lib/store/quiz-store"
import { getBackend } from "@/lib/services"
import type { ArchiveQuestionSummary, ArchiveSaveNoticeInput } from "@/lib/services/gas-contract"
import { errorMessage } from "@/lib/archive"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/shared/states"
import { SimpleSelect } from "@/components/shared/simple-select"
import { ArchiveQuestionCard } from "./question-card"
import { ArchiveQuestionEditor } from "./question-editor"

const PAGE = 30
const PARTNERS_SHOWN = 6
type Sort = "id" | "count"

/** 問題ごとに、一緒に出さない問題を並べる。直すときは問題IDを押して、ポップアップの「一緒に出さない問題」で直す */
export function ArchivePairsTab({ canEdit, onDraftNotice }: { canEdit: boolean; onDraftNotice: (draft: ArchiveSaveNoticeInput) => void }) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [list, setList] = useState<ArchiveQuestionSummary[] | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<Sort>("id")
  const [shown, setShown] = useState(PAGE)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  // 問題IDを押したら、このタブのまま問題の画面をポップアップで開く
  const [openId, setOpenId] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError("")
    backend
      .archiveListQuestions()
      .then((r) => setList(r.questions))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [backend])
  useEffect(() => load(), [load])

  const byId = useMemo(() => Object.fromEntries((list ?? []).map((q) => [q.id, q])), [list])
  const withPairs = useMemo(() => (list ?? []).filter((q) => (q.blocked?.length ?? 0) > 0), [list])
  const pairCount = withPairs.reduce((n, q) => n + (q.blocked?.length ?? 0), 0) / 2

  const filtered = useMemo(() => {
    const q = query.normalize("NFKC").trim().toLowerCase()
    const hit = (x: ArchiveQuestionSummary) => x.id.toLowerCase().includes(q) || x.text.toLowerCase().includes(q) || x.choices.some((c) => c.text.toLowerCase().includes(q))
    const out = q ? withPairs.filter((x) => hit(x) || (x.blocked ?? []).some((id) => byId[id] && hit(byId[id]))) : withPairs
    return [...out].sort((a, b) => (sort === "count" ? (b.blocked?.length ?? 0) - (a.blocked?.length ?? 0) : 0) || a.id.localeCompare(b.id))
  }, [withPairs, byId, query, sort])
  useEffect(() => setShown(PAGE), [query, sort])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          問題ごとに、同じ回の練習・テストには一緒に出さない問題を並べています。答えの文字が相手の問題文にある組は自動で入り、運営が決めた組も入ります。直すときは問題IDを押すと、この画面のまま問題が開くので、「一緒に出さない問題」で直します。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 basis-60">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="問題を探す" placeholder="問題ID・問題文・選択肢で探す" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <SimpleSelect<Sort>
            aria-label="並び替え"
            className="w-40"
            value={sort}
            onChange={setSort}
            options={[
              { value: "id", label: "問題ID順" },
              { value: "count", label: "組が多い順" },
            ]}
          />
          {list && (
            <span className="text-sm text-muted-foreground">
              {pairCount} 組・{withPairs.length} 問{query && `（該当 ${filtered.length} 問）`}
            </span>
          )}
          <Button variant="outline" className="ml-auto" onClick={load} disabled={loading}>
            <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
            読み込み直す
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {list === null ? (
        !error && <p className="text-sm text-muted-foreground">読み込んでいます…</p>
      ) : filtered.length === 0 ? (
        <EmptyState title={query ? "該当する問題はありません" : "一緒に出さない組はまだありません"} />
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.slice(0, shown).map((q) => {
            const partners = (q.blocked ?? []).map((id) => byId[id]).filter(Boolean)
            const open = expanded[q.id]
            return (
              <li key={q.id} className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2">
                <ArchiveQuestionCard q={q} onOpen={setOpenId} />
                <div className="flex min-w-0 flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">一緒に出さない問題（{partners.length}）</p>
                  <ul className="flex flex-col gap-1">
                    {(open ? partners : partners.slice(0, PARTNERS_SHOWN)).map((p) => (
                      <li key={p.id} className="flex min-w-0 items-baseline gap-2 text-sm">
                        <button type="button" className="shrink-0 font-mono text-xs text-primary underline-offset-4 hover:underline" onClick={() => setOpenId(p.id)}>
                          {p.id}
                        </button>
                        <span className="min-w-0 flex-1 truncate" title={p.text}>
                          {p.text}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{p.choices.find((c) => c.id === p.correct)?.text}</span>
                      </li>
                    ))}
                  </ul>
                  {partners.length > PARTNERS_SHOWN && (
                    <Button variant="ghost" size="sm" className="self-start" onClick={() => setExpanded((e) => ({ ...e, [q.id]: !open }))}>
                      {open ? "少なく表示" : `すべて表示（あと ${partners.length - PARTNERS_SHOWN} 問）`}
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {filtered.length > shown && (
        <Button variant="outline" className="self-center" onClick={() => setShown((n) => n + PAGE)}>
          もっと見る（残り {filtered.length - shown} 問）
        </Button>
      )}
      <ArchiveQuestionEditor
        questionId={openId}
        canEdit={canEdit}
        onClose={() => {
          setOpenId(null)
          // 一緒に出す・出さないを変えたら、相手の問題の行も変わるので読み直す
          if (dirty) {
            setDirty(false)
            load()
          }
        }}
        onSaved={(sum) => setList((prev) => (prev ? prev.map((x) => (x.id === sum.id ? { ...x, ...sum } : x)) : prev))}
        onPairsChanged={() => setDirty(true)}
        onDraftNotice={(draft) => {
          setOpenId(null)
          onDraftNotice(draft)
        }}
      />
    </div>
  )
}
