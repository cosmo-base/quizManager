import type { AIInsight, FactCheck, Integration, PostJob, Question, ResponseSnapshot } from "@/lib/types"
import type { ChoiceLabel, Role } from "@/lib/types"
import type { ArchiveNotice, ArchiveQuestionDetail, ArchiveQuestionSummary, ArchiveReport, ArchiveReportStatus, ArchiveSaveNoticeInput, ArchiveSaveQuestionInput, ArchiveSimilarCandidates, ArchivePairDecision, ArchiveSimilarOnly, ArchiveSubmissionStatus, ArchiveSubmissionList, ArchiveDecideSubmissionInput } from "./gas-contract"
import type { GasAutomationStatus, GasMe, GasPastQuestion, GasPostJob, GasQuestion, GasRoleRequest, GasStatus, GasUser, GenerateQuestionsInput, GenerateQuestionsResult, ImportQuestionInput, ImportQuestionsResult, SaveQuestionInput } from "./gas-contract"

export interface InsightRequest {
  scope: AIInsight["scope"]
  targetLabel: string
  questionIds: string[]
  model: string
}

/**
 * Backend contract used by the UI.
 * - demo: lib/services/mock-adapter.ts（擬似処理。外部へは一切送信しない）
 * - live: lib/services/live-adapter.ts（GAS Web アプリ）
 */
export interface QuizBackend {
  readonly mode: "demo" | "live"
  /** 事実確認・正解一意性・出典照合などを再実行 */
  verifyQuestion(question: Question): Promise<FactCheck>
  /** X / Discord へ投稿。Instagram は休止中のため呼ばない */
  publishPost(job: PostJob, question: Question): Promise<{ externalId: string; url: string; publishedAt: string; dryRun?: boolean; warning?: string | null }>
  /** 公開状況が不明な投稿を照会。見つからない場合 found=false */
  checkPostStatus(job: PostJob): Promise<{ found: boolean; url: string | null; externalId: string | null }>
  revealAnswer(job: PostJob, question: Question): Promise<void>
  fetchResponses(job: PostJob, question: Question): Promise<ResponseSnapshot>
  syncToSheets(jobs: PostJob[]): Promise<{ rows: number }>
  /** 実APIモードは記録済みの分析（id・作成日時などを含む）を返す */
  runInsight(req: InsightRequest): Promise<Pick<AIInsight, "facts" | "hypotheses" | "improvements" | "verification" | "cautions"> & Partial<AIInsight>>
  /** 手動で投稿したものを URL で記録する（実APIモードのみ） */
  recordManualPost(job: PostJob, url: string): Promise<{ externalId: string; url: string }>
  /** 結果を手入力して確定の結果として記録する */
  recordResponses(job: PostJob, counts: Record<ChoiceLabel, number>): Promise<{ responses: number; correct: number }>
  /** 過去の分析（新しい順）。実APIモードのみ */
  listInsights(): Promise<AIInsight[]>
  testConnection(key: Integration["key"]): Promise<Integration["status"]>
  // 以下は実APIモードのみ（正本の Sheets から読み書きする）
  getStatus(): Promise<GasStatus>
  listQuestions(): Promise<GasQuestion[]>
  saveQuestion(input: SaveQuestionInput): Promise<GasQuestion>
  listPostJobs(): Promise<GasPostJob[]>
  getAutomationStatus(): Promise<GasAutomationStatus>
  setAutomationEnabled(enabled: boolean): Promise<{ enabled: boolean }>
  /** Gemini で問題を作り、下書きで正本に保存する */
  generateQuestions(input: GenerateQuestionsInput): Promise<GenerateQuestionsResult>
  /** Excel・CSV から読み込んだ問題を下書きでまとめて登録する */
  importQuestions(rows: ImportQuestionInput[], fileName: string): Promise<ImportQuestionsResult>
  /** 1 問の全版（古い順） */
  getQuestionHistory(questionId: string): Promise<GasQuestion[]>
  /** 問題カード・正解カードの画像（data URL） */
  renderQuizCard(questionId: string, kind: "question" | "answer"): Promise<{ dataUrl: string }>
  /** 過去問の一覧（古い GAS では未対応で失敗する） */
  listPastQuestions(): Promise<GasPastQuestion[]>
  /** KPI シートの以前の行を過去問に取り込む（まだの行だけ） */
  importPastQuestions(): Promise<{ added: number }>
  /** ログインした人と、その権限 */
  getMe(): Promise<GasMe>
  requestRole(role: Role, note: string): Promise<{ pendingRequest: GasRoleRequest }>
  /** 以下は管理者のみ */
  listUsers(): Promise<GasUser[]>
  setUserRole(email: string, role: Role): Promise<{ email: string; role: Role }>
  rejectRoleRequest(email: string): Promise<{ email: string }>
  /** 以下は過去問サイト（Archive）の運営操作。実APIモードのみ。直す操作は承認の権限 */
  archiveListQuestions(): Promise<{ questions: ArchiveQuestionSummary[] }>
  archiveGetQuestion(questionId: string): Promise<ArchiveQuestionDetail>
  archiveSaveQuestion(input: ArchiveSaveQuestionInput): Promise<ArchiveQuestionDetail>
  archiveListReports(): Promise<{ reports: ArchiveReport[] }>
  archiveUpdateReport(reportId: string, status: ArchiveReportStatus): Promise<{ reportId: string; status: ArchiveReportStatus }>
  archiveListNotices(): Promise<{ notices: ArchiveNotice[] }>
  archiveSaveNotice(input: ArchiveSaveNoticeInput): Promise<{ noticeId: string }>
  archiveSimilarCandidates(limit: number, only?: ArchiveSimilarOnly): Promise<ArchiveSimilarCandidates>
  archiveSimilarMerge(questionA: string, questionB: string): Promise<{ group: string }>
  archiveSimilarDismiss(questionA: string, questionB: string): Promise<{ dismissed: boolean }>
  /** 2問について決める（一緒に出さない／一緒に出してよい／取り消し） */
  archivePairSet(questionA: string, questionB: string, decision: ArchivePairDecision): Promise<{ questionA: string; questionB: string; decision: ArchivePairDecision }>
  /** 公募の投稿の一覧（status：未審査が初期。all ですべて） */
  archiveListSubmissions(status: ArchiveSubmissionStatus | "all"): Promise<ArchiveSubmissionList>
  /** 公募の審査（採用すると C-0001 形式の問題として公開） */
  archiveDecideSubmission(input: ArchiveDecideSubmissionInput): Promise<{ submissionId: string; status: ArchiveSubmissionStatus; questionId: string }>
}

export class NotConnectedError extends Error {
  constructor(public readonly operation: string, public readonly hint: string) {
    super(`${operation}：実APIが未接続です`)
    this.name = "NotConnectedError"
  }
}
