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
import { ArchiveQuestionCard } from "./question-card"
import { ArchiveQuestionEditor } from "./question-editor"

const PAGE = 30

interface Group {
  id: string
  members: ArchiveQuestionSummary[]
}

/** 似た問題のまとまりごとに、入っている問題を並べる（まとまりを直すときは、問題を開いて「似た問題のまとまり」を変える） */
export function ArchiveGroupsTab({ canEdit, onDraftNotice }: { canEdit: boolean; onDraftNotice: (draft: ArchiveSaveNoticeInput) => void }) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [list, setList] = useState<ArchiveQuestionSummary[] | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState(PAGE)
  // 問題IDを押したら、このタブのまま問題の画面をポップアップで開く
  const [openId, setOpenId] = useState<string | null>(null)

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

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, ArchiveQuestionSummary[]>()
    for (const q of list ?? []) {
      if (!q.similarGroup) continue
      const arr = map.get(q.similarGroup) ?? []
      arr.push(q)
      map.set(q.similarGroup, arr)
    }
    return [...map.entries()]
      .map(([id, members]) => ({ id, members: members.sort((a, b) => (a.postedOn || "").localeCompare(b.postedOn || "") || a.id.localeCompare(b.id)) }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }, [list])

  const filtered = useMemo(() => {
    const q = query.normalize("NFKC").trim().toLowerCase()
    if (!q) return groups
    return groups.filter(
      (g) =>
        g.id.toLowerCase().includes(q) ||
        g.members.some((m) => m.id.toLowerCase().includes(q) || m.text.toLowerCase().includes(q) || m.choices.some((c) => c.text.toLowerCase().includes(q))),
    )
  }, [groups, query])
  useEffect(() => setShown(PAGE), [query])

  const memberCount = groups.reduce((n, g) => n + g.members.length, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          似た問題のまとまりごとに、入っている問題を並べています。同じまとまりの問題は、1回の練習・テストに1問までしか出ません。まとまりを変えたり外したりするときは、問題IDを押すとこの画面のまま問題が開くので、「似た問題のまとまり」を直します。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 basis-60">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="まとまりを探す" placeholder="問題ID・問題文・選択肢で探す" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {list && (
            <span className="text-sm text-muted-foreground">
              まとまり {groups.length} 件・問題 {memberCount} 問{query && `（該当 ${filtered.length} 件）`}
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
        <EmptyState title={query ? "該当するまとまりはありません" : "まとまりはまだありません"} />
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.slice(0, shown).map((g) => (
            <li key={g.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-mono text-sm font-medium">まとまり {g.id}</h3>
                <span className="text-xs text-muted-foreground">{g.members.length} 問</span>
                {g.members.length === 1 && <span className="text-xs text-muted-foreground">（ほかの問題は外れています。1問だけなら、まとまりを外してもかまいません）</span>}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {g.members.map((m) => (
                  <ArchiveQuestionCard key={m.id} q={m} onOpen={setOpenId} showGroup={false} />
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {filtered.length > shown && (
        <Button variant="outline" className="self-center" onClick={() => setShown((n) => n + PAGE)}>
          もっと見る（残り {filtered.length - shown} 件）
        </Button>
      )}
      <ArchiveQuestionEditor
        questionId={openId}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onSaved={(sum) => setList((prev) => (prev ? prev.map((x) => (x.id === sum.id ? { ...x, ...sum } : x)) : prev))}
        onDraftNotice={(draft) => {
          setOpenId(null)
          onDraftNotice(draft)
        }}
      />
    </div>
  )
}
