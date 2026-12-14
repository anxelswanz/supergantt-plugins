// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptySnapshot, type Snapshot } from "../../../sdk/snapshot";

/**
 * AI 复盘插件的整条路：填背景 → 首轮题 → 追问 → 文档。宿主用替身：
 * 快照、零工具的 Claude 调用、插件存储都在内存里。
 *
 * 要证明的是流程里那几件会静默出错的事：
 *   1. 每一步都存下来，而且存储里**没有「在跑」这种阶段**
 *   2. 调用失败时答过的题一道不丢，原地重试能接上
 *   3. 文档里的数据表来自快照，不来自模型
 *   4. 以前内置版本存在数据库里的复盘，第一次打开时搬进来
 */

const questions = (n: number, prefix: string) => ({
  questions: Array.from({ length: n }, (_, i) => ({
    topic: "根因分析",
    title: `${prefix}第 ${i + 1} 题`,
    why: "数据显示电机安装受阻",
    multi: i === 0,
    options: ["选项甲", "选项乙", "选项丙", "选项丁"],
  })),
});

const BODY = "## 一、目标与结果\n模型写的结论。\n\n{{数据概览}}\n\n## 二、过程回顾\n模型写的经过。";

const SNAPSHOT = (): Snapshot => ({
  ...emptySnapshot(),
  takenOn: "2026-10-12",
  projectName: "产线改造",
  summary: { ...emptySnapshot().summary, leafCount: 1, doneCount: 1, blockedDays: 3, endDelta: 6 },
  tasks: [
    {
      name: "电机安装",
      path: "电机安装",
      person: null,
      plan: { start: "2026-09-01", end: "2026-09-10" },
      actual: { start: "2026-09-01", end: "2026-09-16" },
      progress: 100,
      endDelta: 6,
      durationDelta: 6,
      blockedDays: 3,
      milestone: false,
      priority: "P1",
    } as never,
  ],
});

let files: Map<string, string>;
let prompts: { prompt: string; schema?: string; system?: string }[];
let nextCall: "ok" | "fail";
let legacy: object[];

function fakeApi() {
  let View: React.ComponentType = () => null;
  const api = {
    react: React,
    data: {
      project: () => ({ id: 7, name: "产线改造" }),
      tasks: { list: () => [{ id: 12 }], subscribe: () => () => {} },
      projectSnapshot: vi.fn(async () => SNAPSHOT()),
      legacyAiReviews: vi.fn(async () => legacy),
    },
    views: { register: (_: unknown, c: React.ComponentType) => ((View = c), { dispose() {} }) },
    storage: {
      read: async (n: string) => files.get(n) ?? null,
      write: async (n: string, c: string) => void files.set(n, c),
    },
    ai: {
      available: async () => true,
      ask: vi.fn(async (prompt: string, opts: { schema?: string; system?: string; onText?: (s: string) => void }) => {
        prompts.push({ prompt, schema: opts.schema, system: opts.system });
        const done = new Promise((resolve) =>
          setTimeout(() => {
            if (nextCall === "fail") {
              nextCall = "ok";
              return resolve({ ok: false, error: "Claude Code 还没登录，或者登录已经过期。", cancelled: false });
            }
            if (opts.schema) {
              const round2 = prompt.includes("道追问");
              return resolve({ ok: true, text: "", structured: round2 ? questions(3, "追问") : questions(7, "首轮") });
            }
            opts.onText?.(BODY);
            resolve({ ok: true, text: BODY, structured: null });
          }, 0),
        );
        return { done, cancel() {} };
      }),
    },
    export: { document: vi.fn(async () => ({ path: "/tmp/复盘.docx" })) },
  };
  return { api, View: () => React.createElement(View) };
}

const stored = () => JSON.parse(files.get("reviews.json") ?? '{"rows":[]}');

beforeEach(() => {
  vi.resetModules();
  files = new Map();
  prompts = [];
  nextCall = "ok";
  legacy = [];
});
afterEach(cleanup);

async function open() {
  const mod = await import("./index");
  const { api, View } = fakeApi();
  mod.onload(api as never);
  render(<View />);
  await screen.findByText("项目目标与成功标准");
  return api;
}

const fill = (placeholder: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("AI 复盘插件", () => {
  it("没填目标不能开始", async () => {
    await open();
    expect((screen.getByRole("button", { name: "开始复盘" }) as HTMLButtonElement).disabled).toBe(true);
    fill(/原本要达成什么/, "9 月底投产");
    expect((screen.getByRole("button", { name: "开始复盘" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("填背景 → 答 7 题 → 答 3 道追问 → 得到文档；快照来自宿主，每一步都存下来", async () => {
    const api = await open();
    fill(/原本要达成什么/, "9 月底投产");
    fill(/实际达成了什么/, "10 月中投产");
    click("开始复盘");

    expect(await screen.findByText("首轮第 1 题")).toBeTruthy();
    expect(api.data.projectSnapshot).toHaveBeenCalledTimes(1);
    // 快照在开始那一刻冻结进存储
    expect(JSON.parse(stored().rows[0].snapshot).tasks[0]).toMatchObject({ name: "电机安装", blockedDays: 3 });
    // 零工具调用：带上复盘用的系统提示词
    expect(prompts[0].schema).toBeTruthy();
    expect(prompts[0].system).toMatch(/复盘顾问/);
    expect(prompts[0].prompt).toContain("9 月底投产");

    click("选项甲");
    click("选项丙");
    fill(/补充一句/, "合同签晚了");
    click("下一题");
    for (let i = 2; i <= 7; i++) {
      await screen.findByText(`首轮第 ${i} 题`);
      click("跳过");
    }

    expect(await screen.findByText("追问第 1 题")).toBeTruthy();
    expect(JSON.parse(stored().rows[0].questions)[0].answer).toEqual({ picked: [0, 2], text: "合同签晚了", skipped: false });
    // 追问是全新的一次调用：提示词自带首轮的回答
    expect(prompts[1].prompt).toContain("选项甲；选项丙。补充：合同签晚了");

    for (let i = 1; i <= 3; i++) {
      await screen.findByText(`追问第 ${i} 题`);
      click("选项丁");
      click(i < 3 ? "下一题" : "提交，生成文档");
    }

    expect(await screen.findByText("模型写的经过。")).toBeTruthy();
    const doc = stored().rows[0].document as string;
    expect(doc).toContain("模型写的结论。");
    // 数据表是程序按快照写的，占位行被换掉了
    expect(doc).not.toContain("{{数据概览}}");
    expect(doc).toContain("| 累计受阻 | 3 天 |");
    expect(doc).toContain("| 电机安装 |");
    expect(stored().rows[0].stage).toBe("done");

    // 下载走宿主的导出
    click(/下载/);
    await act(async () => fireEvent.click(screen.getByText("Word 文档 (.docx)")));
    expect(api.export.document).toHaveBeenCalledWith(expect.objectContaining({ format: "docx", markdown: doc }));
    expect(await screen.findByText(/已存到/)).toBeTruthy();
  });

  it("调用失败：说人话，原地重试能接上", async () => {
    nextCall = "fail";
    await open();
    fill(/原本要达成什么/, "9 月底投产");
    click("开始复盘");
    expect(await screen.findByText(/还没登录/)).toBeTruthy();
    expect(stored().rows[0].stage).toBe("ask1");
    click("继续：准备问题");
    expect(await screen.findByText("首轮第 1 题")).toBeTruthy();
  });

  it("以前内置版本的复盘：第一次打开这个项目时搬进来，只搬一次", async () => {
    legacy = [
      {
        id: 41,
        projectId: 7,
        title: "去年的结项复盘",
        stage: "done",
        background: JSON.stringify({ kind: "final", goal: "上线", outcome: "延期上线", extra: "" }),
        snapshot: JSON.stringify(SNAPSHOT()),
        questions: "[]",
        document: "## 一、目标与结果\n旧文档的正文。",
        createdAt: 1_700_000_000,
        updatedAt: 1_700_000_000,
      },
    ];
    const api = await open().catch(async () => {
      // 有旧记录时不进背景表单，直接打开最近那份
      return null;
    });
    expect(await screen.findByText("旧文档的正文。")).toBeTruthy();
    const s = stored();
    expect(s.migrated).toEqual([7]);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({ title: "去年的结项复盘", createdAt: 1_700_000_000 });
    void api;

    // 再开一次：不再去读旧表
    cleanup();
    vi.resetModules();
    const mod = await import("./index");
    const again = fakeApi();
    mod.onload(again.api as never);
    render(<again.View />);
    expect(await screen.findByText("旧文档的正文。")).toBeTruthy();
    expect(again.api.data.legacyAiReviews).not.toHaveBeenCalled();
    await waitFor(() => expect(stored().rows).toHaveLength(1));
  });
});
