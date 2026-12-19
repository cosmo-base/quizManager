// Excel・CSV の表 → 登録する問題。見出しの行と列の割り当ては画面で調整できる（初期値は見出しの名前から推測する）。
// 媒体が「両方」の行は、X 用と Discord 用の 2 問として登録する（それぞれ別の ID・別の出題日になる）。
import { strToU8, zipSync } from "fflate"
import type { ImportQuestionInput } from "@/lib/services/gas-contract"
import type { Category, ChoiceLabel, Difficulty, Platform } from "@/lib/types"
import { CARD_SUMMARY_MAX, CHOICE_LABELS, LEAD_MAX, normalizeQuestionText, questionError, TOPIC_MAX, URL_PATTERN } from "@/lib/question-validate"
import { findSimilar, SIMILAR_WARN } from "@/lib/similarity"
import { overlongXText, X_TEXT_MAX } from "@/lib/x-poll"

export type ImportPlatform = Exclude<Platform, "instagram"> | "both"

export const FIELDS = [
  { key: "lead", label: "前振り", required: false, aliases: ["前振り", "前置き", "導入", "リード", "lead", "intro"] },
  { key: "text", label: "問題文", required: true, aliases: ["問題文", "問題", "設問", "クイズ", "question", "q"] },
  { key: "choiceA", label: "選択肢A", required: true, aliases: ["選択肢a", "選択肢1", "選択肢①", "選択肢ア", "答え1", "答え①", "回答1", "回答①", "a", "1", "①", "ア", "選択肢", "choicea", "choice1", "option1"] },
  { key: "choiceB", label: "選択肢B", required: true, aliases: ["選択肢b", "選択肢2", "選択肢②", "選択肢イ", "答え2", "答え②", "回答2", "回答②", "b", "2", "②", "イ", "choiceb", "choice2", "option2"] },
  { key: "choiceC", label: "選択肢C", required: true, aliases: ["選択肢c", "選択肢3", "選択肢③", "選択肢ウ", "答え3", "答え③", "回答3", "回答③", "c", "3", "③", "ウ", "choicec", "choice3", "option3"] },
  { key: "answer", label: "正解", required: true, aliases: ["正解", "答え", "解答", "正答", "answer", "correct"] },
  { key: "explanation", label: "解説", required: true, aliases: ["解説", "説明", "解説文", "explanation"] },
  { key: "cardSummary", label: "画像用の短い解説", required: false, aliases: ["画像用の短い解説", "画像用解説", "短い解説", "カード用解説", "cardsummary", "summary"] },
  { key: "platform", label: "媒体", required: false, aliases: ["媒体", "投稿先", "platform", "sns"] },
  { key: "difficulty", label: "難易度", required: false, aliases: ["難易度", "難しさ", "レベル", "difficulty", "level"] },
  { key: "category", label: "分類", required: false, aliases: ["分類", "カテゴリ", "カテゴリー", "ジャンル", "category", "genre"] },
  { key: "topic", label: "題材", required: false, aliases: ["題材", "トピック", "テーマ", "対象", "topic", "subject"] },
  { key: "plannedDate", label: "出題日", required: false, aliases: ["出題日", "投稿日", "日付", "予定日", "出題予定日", "投稿予定日", "配信日", "date"] },
  { key: "note", label: "メモ", required: false, aliases: ["メモ", "備考", "note", "memo", "出典", "テーマ"] },
] as const

export type FieldKey = (typeof FIELDS)[number]["key"]
/** 項目 → 列番号（0 始まり）。null はその項目を使わない */
export type ColumnMap = Record<FieldKey, number | null>

const norm = (s: string) => s.normalize("NFKC").replace(/[\s:：・_\-()（）【】\[\]]/g, "").toLowerCase()

/** 見出しの名前から列の割り当てを推測する（同じ列を 2 つの項目に使わない） */
export function guessColumns(header: string[]): ColumnMap {
  const map = Object.fromEntries(FIELDS.map((f) => [f.key, null])) as ColumnMap
  const used = new Set<number>()
  const cells = header.map(norm)
  // 完全一致 → 前方一致（「問題文（120字以内）」など）→ 部分一致（「11月の投稿日」など）の順に当てる
  const matchers: ((c: string, a: string) => boolean)[] = [(c, a) => c === a, (c, a) => a.length > 1 && c.startsWith(a), (c, a) => a.length > 1 && c.includes(a)]
  for (const match of matchers) {
    for (const f of FIELDS) {
      if (map[f.key] !== null) continue
      const i = cells.findIndex((c, idx) => !used.has(idx) && c !== "" && f.aliases.some((a) => match(c, norm(a))))
      if (i >= 0) {
        map[f.key] = i
        used.add(i)
      }
    }
  }
  return map
}

/** 見出しの行（1 始まり）を推測する：最初の 10 行で見出しの名前に一番多く当たる行。当たらなければ最初の空でない行 */
export function guessHeaderRow(rows: string[][]): number {
  let best = 0
  let bestScore = 0
  rows.slice(0, 10).forEach((r, i) => {
    const score = Object.values(guessColumns(r)).filter((v) => v !== null).length
    if (score > bestScore) {
      best = i + 1
      bestScore = score
    }
  })
  if (bestScore >= 2) return best
  const first = rows.findIndex((r) => r.some((c) => c.trim()))
  return first >= 0 ? first + 1 : 1
}

/** 列の割り当てに見出しがないとき（見出し行なし）の初期値：A 列から順に */
export function sequentialColumns(): ColumnMap {
  return Object.fromEntries(FIELDS.map((f, i) => [f.key, f.required ? i : null])) as ColumnMap
}

// ---------------------------------------------------------------------------
// 値の読み替え
// ---------------------------------------------------------------------------

/** 正解の列：A/B/C、1/2/3、①②③、「選択肢B」、または正解の選択肢そのものの文字 */
export function parseAnswer(raw: string, choices: string[]): ChoiceLabel | null {
  const v = norm(raw).replace(/^選択肢/, "")
  const byKey: Record<string, ChoiceLabel> = { a: "A", b: "B", c: "C", "1": "A", "2": "B", "3": "C", "①": "A", "②": "B", "③": "C", "1️⃣": "A", "2️⃣": "B", "3️⃣": "C" }
  if (byKey[v]) return byKey[v]
  const i = choices.findIndex((c) => c.trim() && norm(c) === norm(raw))
  return i >= 0 ? CHOICE_LABELS[i] : null
}

/** 媒体の列：空なら既定の媒体 */
export function parsePlatform(raw: string, fallback: ImportPlatform): ImportPlatform | null {
  const v = norm(raw)
  if (!v) return fallback
  if (["両方", "both", "all", "全部", "すべて", "xdiscord", "discordx", "x&discord", "x/discord", "x,discord", "x、discord"].includes(v)) return "both"
  if (["x", "twitter", "ツイッター", "エックス"].includes(v)) return "x"
  if (["discord", "ディスコード", "dc"].includes(v)) return "discord"
  return null
}

type SetDifficulty = Exclude<Difficulty, "auto">

/** 難易度の列：初級・中級・上級・専門家（1〜4、やさしい・ふつう・難しい、beginner など）。空なら未設定 */
export function parseDifficulty(raw: string): { value: SetDifficulty | null; error?: string } {
  const v = norm(raw)
  if (!v) return { value: null }
  const map: Record<string, SetDifficulty> = {
    初級: "beginner", 初: "beginner", 易: "beginner", やさしい: "beginner", かんたん: "beginner", 簡単: "beginner", "1": "beginner", "★": "beginner", beginner: "beginner", easy: "beginner",
    中級: "intermediate", 中: "intermediate", ふつう: "intermediate", 普通: "intermediate", "2": "intermediate", "★★": "intermediate", intermediate: "intermediate", normal: "intermediate", medium: "intermediate",
    上級: "advanced", 上: "advanced", 難: "advanced", 難しい: "advanced", むずかしい: "advanced", "3": "advanced", "★★★": "advanced", advanced: "advanced", hard: "advanced",
    専門家: "expert", 専門: "expert", "4": "expert", "★★★★": "expert", expert: "expert",
  }
  return map[v] ? { value: map[v] } : { value: null, error: `難易度「${raw}」が読めません（初級・中級・上級・専門家のどれか）` }
}

/** 分類の列：画面の分類の名前か ID。空なら未設定 */
export function parseCategory(raw: string, categories: Category[]): { value: string | null; error?: string } {
  const v = norm(raw)
  if (!v) return { value: null }
  const hit = categories.find((c) => norm(c.name) === v || norm(c.id) === v)
  return hit ? { value: hit.id } : { value: null, error: `分類「${raw}」が読めません（${categories.map((c) => c.name).join("・")} のどれか）` }
}

const pad = (n: number) => String(n).padStart(2, "0")

/** 出題日の列：Excel の日付（シリアル値）、2026/10/29・2026-10-29・2026年10月29日 など → yyyy-MM-dd */
export function parseDate(raw: string): { value: string | null; error?: string } {
  const v = raw.normalize("NFKC").trim()
  if (!v) return { value: null }
  // Excel の日付は 1899-12-30 からの日数（時刻は小数部）
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86400000)
    return { value: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` }
  }
  const m = v.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(\s.*)?$/)
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    const dt = new Date(Date.UTC(y, mo - 1, d))
    if (dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) return { value: `${y}-${pad(mo)}-${pad(d)}` }
  }
  return { value: null, error: `出題日「${raw}」を日付として読めません（2026/11/01 の形にしてください）` }
}

// ---------------------------------------------------------------------------
// 取り込む行
// ---------------------------------------------------------------------------

export interface ImportRow {
  /** Excel の行番号（1 始まり） */
  rowNo: number
  text: string
  choices: string[]
  /** 読み替えられなかったときは null（画面で選び直す） */
  answer: ChoiceLabel | null
  answerRaw: string
  explanation: string
  platform: ImportPlatform | null
  platformRaw: string
  plannedDate: string
  dateError?: string
  difficulty: SetDifficulty | null
  difficultyError?: string
  /** 分類の ID */
  category: string | null
  categoryError?: string
  topic: string
  lead: string
  cardSummary: string
  note: string
  /** 画面で外した行は登録しない */
  include: boolean
}

export function buildRows(rows: string[][], headerRow: number, columns: ColumnMap, fallbackPlatform: ImportPlatform, categories: Category[]): ImportRow[] {
  const cell = (r: string[], key: FieldKey) => {
    const i = columns[key]
    return i === null ? "" : String(r[i] ?? "").trim()
  }
  const out: ImportRow[] = []
  rows.forEach((r, idx) => {
    const rowNo = idx + 1
    if (rowNo <= headerRow) return
    if (!r.some((c) => String(c).trim())) return
    const choices = [cell(r, "choiceA"), cell(r, "choiceB"), cell(r, "choiceC")]
    const answerRaw = cell(r, "answer")
    const platformRaw = cell(r, "platform")
    const date = parseDate(cell(r, "plannedDate"))
    const difficulty = parseDifficulty(cell(r, "difficulty"))
    const category = parseCategory(cell(r, "category"), categories)
    out.push({
      rowNo,
      text: cell(r, "text"),
      choices,
      answer: parseAnswer(answerRaw, choices),
      answerRaw,
      explanation: cell(r, "explanation"),
      platform: parsePlatform(platformRaw, fallbackPlatform),
      platformRaw,
      plannedDate: date.value ?? "",
      dateError: date.error,
      difficulty: difficulty.value,
      difficultyError: difficulty.error,
      category: category.value,
      categoryError: category.error,
      topic: cell(r, "topic"),
      lead: cell(r, "lead"),
      cardSummary: cell(r, "cardSummary"),
      note: cell(r, "note"),
      include: true,
    })
  })
  return out
}

export const targetPlatforms = (p: ImportPlatform): Exclude<Platform, "instagram">[] => (p === "both" ? ["x", "discord"] : [p])

/** 行の問題（なければ null）。重複は existing（媒体:正規化した問題文）と、ファイル内のほかの行を見る */
export function rowError(row: ImportRow, existing: Set<string>, others: ImportRow[]): string | null {
  if (row.platform === null) return `媒体「${row.platformRaw}」が読めません（X・Discord・両方のどれか）`
  if (row.answer === null) return row.answerRaw ? `正解「${row.answerRaw}」が読めません（A・B・C のどれか）` : "正解がありません"
  if (row.dateError) return row.dateError
  if (row.difficultyError) return row.difficultyError
  if (row.categoryError) return row.categoryError
  if (row.topic.length > TOPIC_MAX) return `題材は ${TOPIC_MAX} 文字までにしてください`
  if (URL_PATTERN.test(row.topic)) return "題材に URL は入れられません"
  for (const p of targetPlatforms(row.platform)) {
    const e = questionError({ text: row.text, choices: row.choices, answer: row.answer, explanation: row.explanation, lead: row.lead, cardSummary: row.cardSummary }, p)
    if (e) return (row.platform === "both" ? `${p === "x" ? "X" : "Discord"} 用：` : "") + e
    const key = `${p}:${normalizeQuestionText(row.text)}`
    if (existing.has(key)) return `${p === "x" ? "X" : "Discord"} に同じ問題文の問題がすでにあります`
    const dup = others.find((o) => o !== row && o.include && o.platform && targetPlatforms(o.platform).includes(p) && `${p}:${normalizeQuestionText(o.text)}` === key)
    if (dup && dup.rowNo < row.rowNo) return `${dup.rowNo} 行目と同じ問題文です`
  }
  return null
}

/** 登録は止めない注意：正本によく似た問題がある（同じ問題文は rowError で止める）。existing は問題ライブラリの問題と過去問（label・answerText 付き） */
export function rowWarning(row: ImportRow, existing: { id: string; label: string; text: string; answerText: string }[]): string | null {
  // X は本文が長いと投票が付かない（下書きでは登録できる。承認の前に短くする）
  const over = row.platform && targetPlatforms(row.platform).includes("x") ? overlongXText({ text: row.text.trim(), lead: row.lead.trim() }) : null
  if (over) return `X の本文が長すぎます（${over} / ${X_TEXT_MAX}）。承認の前に前振りか問題文を短くしてください`
  const hits = findSimilar(row.text, existing, { min: SIMILAR_WARN, limit: 3 })
  if (!hits.length) return null
  const answerText = row.answer ? normalizeQuestionText(row.choices[CHOICE_LABELS.indexOf(row.answer)] ?? "") : ""
  const same = hits.find((h) => answerText && normalizeQuestionText(h.item.answerText) === answerText)
  return same
    ? `同じ問題の可能性があります：${same.item.label}（近さ ${Math.round(same.score * 100)}%・正解も同じ）`
    : `問題文が近い問題があります：${hits[0].item.label}（近さ ${Math.round(hits[0].score * 100)}%）`
}

/** 登録する問題（「両方」は X 用・Discord 用の 2 つ） */
export function toImportInputs(row: ImportRow, fileName: string): ImportQuestionInput[] {
  if (!row.platform || !row.answer) return []
  const answer = row.answer
  return targetPlatforms(row.platform).map((p) => ({
    ref: `${row.rowNo}:${p}`,
    text: row.text,
    choices: CHOICE_LABELS.map((label, i) => ({ label, text: row.choices[i] })),
    answer,
    explanation: row.explanation,
    platform: p,
    plannedDate: row.plannedDate || null,
    difficulty: row.difficulty,
    category: row.category,
    topic: row.topic.trim() || null,
    lead: row.lead.trim(),
    cardSummary: row.cardSummary.trim(),
    note: [`Excel から登録（${fileName} ${row.rowNo} 行目）`, row.note].filter(Boolean).join(" / "),
  }))
}

// ---------------------------------------------------------------------------
// テンプレート（.xlsx）
// ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** 媒体（A 列）・難易度（J 列）・分類（K 列）のプルダウン */
function validations(categories: Category[]): string {
  const list = (ref: string, items: string[]) =>
    `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${ref}"><formula1>"${esc(items.join(","))}"</formula1></dataValidation>`
  const items = [
    list("A2:A1000", ["X", "Discord", "両方"]),
    list("J2:J1000", ["初級", "中級", "上級", "専門家"]),
    ...(categories.length ? [list("K2:K1000", categories.map((c) => c.name))] : []),
  ]
  return `<dataValidations count="${items.length}">${items.join("")}</dataValidations>`
}

const TEMPLATE_ROWS = [
  ["媒体", "前振り", "問題文", "選択肢A", "選択肢B", "選択肢C", "正解", "解説", "画像用の短い解説", "難易度", "分類", "題材", "出題日", "メモ"],
  ["X", "太陽系には大きさのまったく違う 8 つの惑星があります。", "太陽系で一番大きな惑星はどれでしょう？", "土星", "木星", "海王星", "B", "木星の直径は地球の約11倍で、太陽系最大の惑星です。", "", "初級", "天文", "木星", "", "例：X 用"],
  ["両方", "", "月の表面で、暗く見える平らな部分を何と呼ぶでしょう？", "海", "陸", "谷", "A", "月の「海」は、玄武岩の溶岩が広がってできた平らな低地です。", "月の「海」は、溶岩が広がって固まった平らな低地です。", "初級", "宇宙基礎", "月", "", "例：X と Discord の両方に登録（画像用の短い解説は Discord の正解カードだけで使う）"],
]

/** 取り込み用のテンプレートを .xlsx で作る（文字はすべてインライン文字列）。媒体・難易度・分類は Excel のプルダウンで選べる */
export function buildTemplateXlsx(categories: Category[]): Uint8Array {
  const col = (i: number) => String.fromCharCode(65 + i)
  const rowsXml = TEMPLATE_ROWS.map(
    (r, ri) =>
      `<row r="${ri + 1}">${r.map((v, ci) => (v ? `<c r="${col(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ""}><is><t>${esc(v)}</t></is></c>` : "")).join("")}</row>`,
  ).join("")
  const widths = [8, 40, 50, 16, 16, 16, 6, 50, 30, 8, 12, 14, 12, 24]
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rowsXml}</sheetData>${validations(categories)}</worksheet>`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="問題" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
    "xl/styles.xml": strToU8(styles),
  })
}
