"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, ExternalLink, Plus, RefreshCw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useQuiz } from "@/lib/store/quiz-store"
import { getBackend } from "@/lib/services"
import type {
  ArchiveChoiceId,
  ArchiveFieldId,
  ArchiveFixedDifficulty,
  ArchiveReference,
  ArchiveSaveNoticeInput,
  ArchiveSubmission,
  ArchiveSubmissionList,
  ArchiveSubmissionStatus,
} from "@/lib/services/gas-contract"
import { ARCHIVE_CHOICES, ARCHIVE_DIFFICULTY_LABEL, ARCHIVE_FIELD_LABEL, ARCHIVE_FIELDS, ARCHIVE_SUBMISSION_STATUS_LABEL, errorMessage, formatJst } from "@/lib/archive"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SimpleSelect } from "@/components/shared/simple-select"
import { EmptyState } from "@/components/shared/states"
import { ArchiveQuestionEditor } from "./question-editor"
import { cn } from "@/lib/utils"

type Filter = ArchiveSubmissionStatus | "all"
const FIXED: ArchiveFixedDifficulty[] = ["beginner", "intermediate", "advanced", "expert"]

interface Form {
  text: string
  choices: Record<ArchiveChoiceId, string>
  correct: ArchiveChoiceId
  explanation: string
  references: ArchiveReference[]
  fieldId: ArchiveFieldId
  prior: ArchiveFixedDifficulty | ""
  timeSensitive: boolean
  note: string
}

const formOf = (s: ArchiveSubmission): Form => ({
  text: s.text,
  choices: { ...s.choices },
  correct: s.correct,
  explanation: s.explanation,
  references: s.references.map((url) => ({ title: "", url, publisher: "" })),
  fieldId: s.fieldId,
  prior: s.difficulty,
  timeSensitive: false,
  note: "",
})

/** 公募：サイトの「問題を投稿」から届いた問題を審査する。投稿した人は出さない（Archive の GAS が返さない） */
export function ArchiveSubmissionsTab({ canEdit, onDraftNotice }: { canEdit: boolean; onDraftNotice: (draft: ArchiveSaveNoticeInput) => void }) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [filter, setFilter] = useState<Filter>("received")
  const [data, setData] = useState<ArchiveSubmissionList | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [reviewing, setReviewing] = useState<ArchiveSubmission | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setError("")
    backend
      .archiveListSubmissions(filter)
      .then(setData)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [backend, filter])
  useEffect(() => load(), [load])

  const decided = (s: ArchiveSubmission, status: ArchiveSubmissionStatus, questionId: string) =>
    setData((d) => {
      if (!d) return d
      const counts = { ...d.counts, [s.status]: Math.max(0, d.counts[s.status] - 1), [status]: d.counts[status] + 1 }
      const submissions =
        filter === "all" ? d.submissions.map((x) => (x.submissionId === s.submissionId ? { ...x, status, questionId } : x)) : d.submissions.filter((x) => x.submissionId !== s.submissionId)
      return { counts, submissions }
    })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          サイトの「問題を投稿」から届いた問題です。似た既存の問題と見比べ、内容を直してから採用すると、C-0001 形式の新しい問題としてすぐサイトに出ます。投稿した人の名前は分からず、審査の結果も知らせません。
          {data && <span className="ml-1 text-foreground">{`未審査 ${data.counts.received} 件・採用 ${data.counts.accepted} 件・不採用 ${data.counts.rejected} 件`}</span>}
        </p>
        <SimpleSelect<Filter>
          aria-label="状態で絞り込む"
          className="w-36"
          value={filter}
          onChange={setFilter}
          options={[...(Object.keys(ARCHIVE_SUBMISSION_STATUS_LABEL) as ArchiveSubmissionStatus[]).map((s) => ({ value: s, label: ARCHIVE_SUBMISSION_STATUS_LABEL[s] })), { value: "all", label: "すべて" }]}
        />
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
          読み込み直す
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {data === null ? (
        !error && <p className="text-sm text-muted-foreground">読み込んでいます…</p>
      ) : data.submissions.length === 0 ? (
        <EmptyState title={filter === "received" ? "未審査の投稿はありません" : "投稿はありません"} />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.submissions.map((s) => (
            <li key={s.submissionId} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{formatJst(s.createdAt)}</span>
                <Badge variant="outline">{ARCHIVE_FIELD_LABEL[s.fieldId] ?? s.fieldId}</Badge>
                <span>想定：{s.difficulty ? ARCHIVE_DIFFICULTY_LABEL[s.difficulty] : "わからない"}</span>
                <Badge variant={s.status === "received" ? "default" : s.status === "accepted" ? "secondary" : "outline"}>{ARCHIVE_SUBMISSION_STATUS_LABEL[s.status]}</Badge>
                {s.questionId && (
                  <button type="button" className="font-mono text-sm text-primary underline-offset-4 hover:underline" onClick={() => setOpenId(s.questionId)}>
                    {s.questionId}
                  </button>
                )}
                {s.decidedBy && <span>{`${s.decidedBy}・${formatJst(s.decidedAt)}`}</span>}
              </div>
              <SubmissionBody s={s} />
              {s.note && <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs">メモ：{s.note}</p>}

              {s.similar && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium">似た既存の問題</p>
                  {s.similar.length === 0 ? (
                    <p className="text-xs text-muted-foreground">近い問題は見つかりませんでした。</p>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {s.similar.map((q) => (
                        <li key={q.questionId} className="flex flex-wrap items-start gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                          <button type="button" className="font-mono text-sm text-primary underline-offset-4 hover:underline" onClick={() => setOpenId(q.questionId)}>
                            {q.questionId}
                          </button>
                          <span className={cn("tabular-nums", q.score >= 0.5 ? "font-bold text-destructive" : "text-muted-foreground")}>{`近さ ${Math.round(q.score * 100)}%`}</span>
                          {q.status === "stopped" && <Badge variant="destructive">停止中</Badge>}
                          <span className="min-w-0 basis-full">{q.text}</span>
                          <span className="text-muted-foreground">正解：{q.correctText}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {canEdit && s.status === "received" && (
                <Button size="sm" className="self-start" onClick={() => setReviewing(s)}>
                  審査する
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ReviewDialog
        submission={reviewing}
        onClose={() => setReviewing(null)}
        onDecided={(s, status, questionId) => {
          decided(s, status, questionId)
          setReviewing(null)
        }}
      />
      <ArchiveQuestionEditor
        questionId={openId}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onSaved={() => {}}
        onDraftNotice={(draft) => {
          setOpenId(null)
          onDraftNotice(draft)
        }}
      />
    </div>
  )
}

/** 投稿の内容（選択肢は正解に印、参考文献はリンク） */
function SubmissionBody({ s }: { s: ArchiveSubmission }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="whitespace-pre-wrap font-medium">{s.text}</p>
      <ol className="flex flex-col gap-0.5" aria-label="選択肢">
        {ARCHIVE_CHOICES.map((k) => {
          const ok = k === s.correct
          return (
            <li key={k} className={cn("flex items-start gap-1.5 text-xs", ok ? "font-medium text-foreground" : "text-muted-foreground")}>
              <span className="w-4 shrink-0 font-mono">{k}.</span>
              <span className="min-w-0 flex-1">{s.choices[k]}</span>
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
      <p className="whitespace-pre-wrap text-xs text-muted-foreground">{s.explanation}</p>
      <ul className="flex flex-col gap-0.5 text-xs">
        {s.references.map((url) => (
          <li key={url} className="min-w-0">
            <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 break-all text-primary underline-offset-4 hover:underline">
              {url}
              <ExternalLink aria-hidden className="size-3 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 審査：内容を直して「採用して公開」か「不採用」 */
function ReviewDialog({
  submission,
  onClose,
  onDecided,
}: {
  submission: ArchiveSubmission | null
  onClose: () => void
  onDecided: (s: ArchiveSubmission, status: ArchiveSubmissionStatus, questionId: string) => void
}) {
  const { state } = useQuiz()
  const backend = getBackend(state.settings.dataMode)
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    setForm(submission ? formOf(submission) : null)
    setError("")
  }, [submission])
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  const missing = form
    ? [
        !form.text.trim() && "問題文",
        (!form.choices.A.trim() || !form.choices.B.trim()) && "選択肢 A・B",
        !form.choices[form.correct].trim() && "正解の選択肢",
        !form.explanation.trim() && "解説",
        !form.prior && "難易度の見積もり",
      ].filter(Boolean)
    : []

  const decide = (decision: "accept" | "reject") => {
    if (!submission || !form || busy) return
    if (decision === "accept" && missing.length) {
      setError(`${missing.join("・")}を入れてください。`)
      return
    }
    setBusy(true)
    setError("")
    const input =
      decision === "reject"
        ? { submissionId: submission.submissionId, decision, note: form.note.trim() }
        : {
            submissionId: submission.submissionId,
            decision,
            note: form.note.trim(),
            text: form.text.trim(),
            choices: { A: form.choices.A.trim(), B: form.choices.B.trim(), C: form.choices.C.trim() },
            correct: form.correct,
            explanation: form.explanation.trim(),
            references: form.references.filter((r) => r.title.trim() || r.url.trim()),
            fieldId: form.fieldId,
            difficultyPrior: form.prior as ArchiveFixedDifficulty,
            timeSensitive: form.timeSensitive,
          }
    backend
      .archiveDecideSubmission(input)
      .then((r) => {
        toast.success(r.status === "accepted" ? `${r.questionId} として公開しました` : "不採用にしました", r.status === "accepted" ? { description: "サイトにすぐ出ます" } : undefined)
        onDecided(submission, r.status, r.questionId)
      })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog open={submission !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>公募の審査</DialogTitle>
          <DialogDescription>表現や誤りを直してから採用します。採用すると新しい問題としてすぐサイトに出ます（あとから「問題」のタブで直せます）。</DialogDescription>
        </DialogHeader>
        {form && (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-field">分野</Label>
                <SimpleSelect id="sub-field" disabled={busy} value={form.fieldId} onChange={(v) => set("fieldId", v)} options={ARCHIVE_FIELDS.map((f) => ({ value: f, label: ARCHIVE_FIELD_LABEL[f] }))} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-prior">難易度の見積もり（採用に必須）</Label>
                <SimpleSelect<Form["prior"]>
                  id="sub-prior"
                  disabled={busy}
                  value={form.prior}
                  onChange={(v) => set("prior", v)}
                  options={[{ value: "", label: "選んでください" }, ...FIXED.map((d) => ({ value: d, label: ARCHIVE_DIFFICULTY_LABEL[d] }))]}
                />
              </div>
            </div>
            <p className="-mt-3 text-xs text-muted-foreground">SNS の回答がないため、サイトの難易度はこの見積もりから始まり、回答が集まると判定し直します。投稿した人の想定を初めに入れています。</p>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" disabled={busy} checked={form.timeSensitive} onCheckedChange={(c) => set("timeSensitive", Boolean(c))} />
              <span>
                時事問題
                <span className="block text-xs text-muted-foreground">サイトに「採用した日の時点の内容です」と出します</span>
              </span>
            </label>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-text">問題文</Label>
              <Textarea id="sub-text" disabled={busy} rows={3} value={form.text} onChange={(e) => set("text", e.target.value)} />
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">選択肢と正解（C は空でもかまいません）</legend>
              {ARCHIVE_CHOICES.map((k) => (
                <div key={k} className="flex items-center gap-2">
                  <label className="flex w-16 shrink-0 items-center gap-1.5 text-sm">
                    <input type="radio" name="sub-correct" disabled={busy || !form.choices[k].trim()} checked={form.correct === k} onChange={() => set("correct", k)} className="accent-primary" />
                    {k}
                  </label>
                  <Input aria-label={`選択肢 ${k}`} disabled={busy} value={form.choices[k]} onChange={(e) => set("choices", { ...form.choices, [k]: e.target.value })} />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">丸を付けた選択肢が正解です。サイトでは並びを入れ替えて出すので、解説では選択肢を記号で指さないでください。</p>
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-exp">解説</Label>
              <Textarea id="sub-exp" disabled={busy} rows={5} value={form.explanation} onChange={(e) => set("explanation", e.target.value)} />
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">参考文献</legend>
              {form.references.map((r, i) => (
                <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_1fr_8rem_auto]">
                  <Input aria-label="文献名" placeholder="文献名" disabled={busy} value={r.title} onChange={(e) => set("references", form.references.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <Input aria-label="URL" placeholder="https://…" disabled={busy} value={r.url} onChange={(e) => set("references", form.references.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  <Input aria-label="発行元" placeholder="発行元" disabled={busy} value={r.publisher} onChange={(e) => set("references", form.references.map((x, j) => (j === i ? { ...x, publisher: e.target.value } : x)))} />
                  <Button variant="ghost" size="icon" aria-label="この参考文献を消す" disabled={busy} onClick={() => set("references", form.references.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => set("references", [...form.references, { title: "", url: "", publisher: "" }])}>
                <Plus data-icon="inline-start" />
                参考文献を足す
              </Button>
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-note">メモ（運営用。投稿した人には知らせません）</Label>
              <Input id="sub-note" disabled={busy} placeholder="例：Q-0002 と重複のため不採用" value={form.note} onChange={(e) => set("note", e.target.value)} />
            </div>

            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" disabled={busy} onClick={() => decide("reject")}>
            不採用
          </Button>
          <Button disabled={busy} onClick={() => decide("accept")}>
            採用して公開
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
