/**
 * 复盘的存储：插件自己的 data/reviews.json。接口和旧版内置时的数据库命令一样
 * （list / create / save / delete），store.ts 不用关心存在哪。
 *
 * ## 旧记录
 *
 * AI 复盘以前是内置功能，记录在数据库 ai_reviews 表里。某个项目第一次在插件里打开时，
 * 用 api.data.legacyAiReviews() 把那个项目的旧记录拷进来，记下「这个项目搬过了」。
 * 旧表不删 —— 万一这里写坏了，删掉 reviews.json 重新打开就会再搬一次。
 *
 * ## 并发
 *
 * 写操作串成一条链：读最新文件 → 改 → 写回。宿主的存储写入是原子的（临时文件 + rename）。
 */

import { host } from "./host";
import type { AiReviewRow } from "./types";

export const FILE = "reviews.json";

export interface Store {
  version: 1;
  nextId: number;
  rows: AiReviewRow[];
  /** 已经把旧记录搬过来的项目 */
  migrated: number[];
}

export const emptyStore = (): Store => ({ version: 1, nextId: 1, rows: [], migrated: [] });

export function parseStore(text: string | null): Store {
  if (!text) return emptyStore();
  try {
    const v = JSON.parse(text);
    if (v && Array.isArray(v.rows)) {
      return {
        version: 1,
        nextId: Number.isInteger(v.nextId) ? v.nextId : 1,
        rows: v.rows,
        migrated: Array.isArray(v.migrated) ? v.migrated : [],
      };
    }
  } catch {
    /* 坏文件当空的，别让页面打不开 */
  }
  return emptyStore();
}

const now = () => Math.floor(Date.now() / 1000);

/**
 * 把一个项目的旧记录并进来。旧记录换新 id（和插件里新建的不撞），
 * 其余字段原样保留 —— 创建、修改时间都是当年的
 */
export function mergeLegacy(store: Store, projectId: number, legacy: AiReviewRow[]): Store {
  if (store.migrated.includes(projectId)) return store;
  let nextId = Math.max(store.nextId, ...store.rows.map((r) => r.id + 1));
  const moved = legacy
    .filter((r) => r.projectId === projectId)
    .map((r) => ({ ...r, id: nextId++ }));
  return { ...store, nextId, rows: [...store.rows, ...moved], migrated: [...store.migrated, projectId] };
}

let chain: Promise<unknown> = Promise.resolve();

/** 读 → 改 → 写，串行 */
function mutate<T>(fn: (s: Store) => { store: Store; result: T }): Promise<T> {
  const next = chain.then(async () => {
    const api = host();
    const before = parseStore(await api.storage.read(FILE));
    const { store, result } = fn(before);
    if (store !== before) await api.storage.write(FILE, JSON.stringify(store, null, 2));
    return result;
  });
  chain = next.catch(() => {});
  return next;
}

/** 最近动过的在前 */
export async function listReviews(projectId: number): Promise<AiReviewRow[]> {
  const api = host();
  const current = parseStore(await api.storage.read(FILE));
  if (!current.migrated.includes(projectId) && api.data.project()?.id === projectId) {
    const legacy = await api.data.legacyAiReviews().catch(() => []);
    await mutate((s) => ({ store: mergeLegacy(s, projectId, legacy), result: null }));
  }
  const store = parseStore(await api.storage.read(FILE));
  return store.rows.filter((r) => r.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function createReview(projectId: number, title: string, background: string, snapshot: string): Promise<AiReviewRow> {
  return mutate((s) => {
    const t = now();
    const row: AiReviewRow = {
      id: s.nextId,
      projectId,
      title,
      stage: "ask1",
      background,
      snapshot,
      questions: "[]",
      document: "",
      createdAt: t,
      updatedAt: t,
    };
    return { store: { ...s, nextId: s.nextId + 1, rows: [...s.rows, row] }, result: row };
  });
}

/** 存进度。**不碰背景和快照。** 返回新的 updatedAt */
export function saveReview(id: number, title: string, stage: string, questions: string, document: string): Promise<number> {
  return mutate((s) => {
    const t = now();
    if (!s.rows.some((r) => r.id === id)) throw new Error("这份复盘已经不在了");
    return {
      store: { ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, title, stage, questions, document, updatedAt: t } : r)) },
      result: t,
    };
  });
}

export function deleteReview(id: number): Promise<void> {
  return mutate((s) => ({ store: { ...s, rows: s.rows.filter((r) => r.id !== id) }, result: undefined }));
}
