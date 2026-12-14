/**
 * AI 复盘的数据形状。存储里三个 JSON 字段长什么样只由这个文件说了算；
 * 快照的形状来自宿主（sdk/snapshot.ts），复盘只是原样存着它。
 * 复盘长期留存，解析一律退回安全空值而不是抛错。
 */

import type { LegacyAiReview as AiReviewRow } from "../../../sdk/types";
import { emptySnapshot, type Omitted, type Snapshot } from "../../../sdk/snapshot";

export type { AiReviewRow };
export * from "../../../sdk/snapshot";

/** 阶段复盘：项目还在进行；结项复盘：项目已经结束 */
export type ReviewKind = "stage" | "final";

export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = {
  stage: "阶段复盘",
  final: "结项复盘",
};

/**
 * 开始前的小表单：项目表里没有「目标」，而「目标与结果」是复盘的第一章。
 * 必须在出题之前问，出的题才能围绕目标问。
 */
export interface Background {
  kind: ReviewKind;
  /** 项目目标与成功标准 */
  goal: string;
  /** 实际结果 */
  outcome: string;
  /** 补充说明：想重点聊什么、有什么背景是数据里看不出来的 */
  extra: string;
}

export const EMPTY_BACKGROUND: Background = { kind: "final", goal: "", outcome: "", extra: "" };

/**
 * 只记「下一步该做什么」，不记「有没有进程在跑」——
 * 理由见迁移文件里 stage 那一列的注释。
 */
export type Stage = "ask1" | "answer1" | "ask2" | "answer2" | "write" | "done";

export const STAGES: Stage[] = ["ask1", "answer1", "ask2", "answer2", "write", "done"];

/** 复盘的四个部分，也是题目的归类 */
export const TOPICS = ["目标与结果", "过程回顾", "根因分析", "经验沉淀"] as const;
export type Topic = (typeof TOPICS)[number];

export interface Answer {
  /** 选中的选项下标，单选题最多一个 */
  picked: number[];
  /** 输入框内容，可与选项共存 */
  text: string;
  /** 明确跳过。和「还没答」不同：文档里要如实写「未回答」 */
  skipped: boolean;
}

export interface Question {
  /** 回答按它存，不按下标 —— 下标会随轮次变 */
  id: string;
  /** 1 = 首轮，2 = 追问 */
  round: 1 | 2;
  topic: Topic;
  title: string;
  /** 为什么问这一题：它是由哪条数据或哪句回答引出来的 */
  why: string;
  multi: boolean;
  options: string[];
  /** null = 还没答 */
  answer: Answer | null;
}

/** 首轮题数 + 追问题数 = 进度条上的那个分母 */
export const ROUND1_COUNT = 7;
export const ROUND2_COUNT = 3;
export const OPTION_COUNT = 4;

/* ------------------------------------------------------------------ */
/* 一份复盘                                                            */
/* ------------------------------------------------------------------ */

export interface Review {
  id: number;
  projectId: number;
  title: string;
  stage: Stage;
  background: Background;
  snapshot: Snapshot;
  questions: Question[];
  document: string;
  /** Unix 秒 */
  createdAt: number;
  updatedAt: number;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function parseAnswer(v: unknown): Answer | null {
  if (!isRecord(v)) return null;
  return {
    picked: Array.isArray(v.picked) ? v.picked.filter((n): n is number => Number.isInteger(n)) : [],
    text: str(v.text),
    skipped: v.skipped === true,
  };
}

export function parseQuestions(raw: string): Question[] {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return [];
  return v.filter(isRecord).map((q, i) => ({
    id: str(q.id) || `q-${i}`,
    round: q.round === 2 ? 2 : 1,
    topic: (TOPICS as readonly string[]).includes(str(q.topic)) ? (q.topic as Topic) : "过程回顾",
    title: str(q.title),
    why: str(q.why),
    multi: q.multi === true,
    options: Array.isArray(q.options) ? q.options.map(str).filter(Boolean) : [],
    answer: parseAnswer(q.answer),
  }));
}

export function parseBackground(raw: string): Background {
  const v = parseJson(raw);
  if (!isRecord(v)) return { ...EMPTY_BACKGROUND };
  return {
    kind: v.kind === "stage" ? "stage" : "final",
    goal: str(v.goal),
    outcome: str(v.outcome),
    extra: str(v.extra),
  };
}

/**
 * 读快照。只补形状、不逐字段校验（数据是本程序自己写的）：
 * 旧记录里缺的数组读成空数组，免得渲染侧在 undefined.map 上炸掉。
 */
export function parseSnapshot(raw: string): Snapshot {
  const v = parseJson(raw);
  const base = emptySnapshot();
  if (!isRecord(v)) return base;
  const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  return {
    ...base,
    ...(v as Partial<Snapshot>),
    summary: { ...base.summary, ...(isRecord(v.summary) ? (v.summary as Partial<Snapshot["summary"]>) : {}) },
    attribution: arr(v.attribution),
    milestones: arr(v.milestones),
    tasks: arr(v.tasks),
    blockers: arr(v.blockers),
    risks: arr(v.risks),
    items: arr(v.items),
    notes: arr(v.notes),
    omitted: { ...base.omitted, ...(isRecord(v.omitted) ? (v.omitted as Partial<Omitted>) : {}) },
  };
}

export function parseReview(row: AiReviewRow): Review {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    stage: (STAGES as string[]).includes(row.stage) ? (row.stage as Stage) : "ask1",
    background: parseBackground(row.background),
    snapshot: parseSnapshot(row.snapshot),
    questions: parseQuestions(row.questions),
    document: row.document,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/* 回答                                                                */
/* ------------------------------------------------------------------ */

/** 这一题算不算答过了：选了、写了，或者明确跳过 */
export function isAnswered(q: Question): boolean {
  const a = q.answer;
  return !!a && (a.skipped || a.picked.length > 0 || a.text.trim() !== "");
}

export const questionsOf = (qs: Question[], round: 1 | 2): Question[] =>
  qs.filter((q) => q.round === round);

/**
 * 一题的回答写成一句话，提示词和文档附录共用，口径一致。
 * 没答和跳过都写成「未回答」：对读者来说都是没有信息。
 */
export function answerText(q: Question): string {
  const a = q.answer;
  if (!a || a.skipped) return "（未回答）";
  const picked = a.picked.map((i) => q.options[i]).filter(Boolean);
  const text = a.text.trim();
  if (picked.length === 0 && !text) return "（未回答）";
  return [picked.join("；"), text && (picked.length ? `补充：${text}` : text)].filter(Boolean).join("。");
}
