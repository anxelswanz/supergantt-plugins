// 由 scripts/build.mjs 从 src/ 打包生成，不要手改

// sdk/react-shim.ts
var R = null;
function bindReact(react) {
  R = react;
}
var r = () => {
  if (!R) throw new Error("React 还没绑上：插件入口要先调用 bindReact(api.react)");
  return R;
};
var proxy = new Proxy({}, { get: (_t2, key) => r()[key] });
var react_shim_default = proxy;
var Fragment = /* @__PURE__ */ Symbol.for("react.fragment");
var useState = ((...a3) => r().useState(...a3));
var useEffect = (...a3) => r().useEffect(...a3);
var useLayoutEffect = (...a3) => r().useLayoutEffect(...a3);
var useMemo = (...a3) => r().useMemo(...a3);
var useRef = ((...a3) => r().useRef(...a3));
var useSyncExternalStore = (...a3) => r().useSyncExternalStore(...a3);

// plugins/ai-review/src/host.ts
var current = null;
function setApi(api) {
  current = api;
}
function host() {
  if (!current) throw new Error("AI 复盘插件还没加载");
  return current;
}

// node_modules/zustand/esm/vanilla.mjs
var createStoreImpl = (createState) => {
  let state;
  const listeners = /* @__PURE__ */ new Set();
  const setState = (partial, replace) => {
    const nextState = typeof partial === "function" ? partial(state) : partial;
    if (!Object.is(nextState, state)) {
      const previousState = state;
      state = (replace != null ? replace : typeof nextState !== "object" || nextState === null) ? nextState : Object.assign({}, state, nextState);
      listeners.forEach((listener) => listener(state, previousState));
    }
  };
  const getState = () => state;
  const getInitialState = () => initialState;
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const api = { setState, getState, getInitialState, subscribe };
  const initialState = state = createState(setState, getState, api);
  return api;
};
var createStore = ((createState) => createState ? createStoreImpl(createState) : createStoreImpl);

// node_modules/zustand/esm/react.mjs
var identity = (arg) => arg;
function useStore(api, selector = identity) {
  const slice = react_shim_default.useSyncExternalStore(
    api.subscribe,
    react_shim_default.useCallback(() => selector(api.getState()), [api, selector]),
    () => selector(api.getInitialState())
  );
  react_shim_default.useDebugValue(slice);
  return slice;
}
var createImpl = (createState) => {
  const api = createStore(createState);
  const useBoundStore = (selector) => useStore(api, selector);
  Object.assign(useBoundStore, api);
  return useBoundStore;
};
var create = ((createState) => createState ? createImpl(createState) : createImpl);

// plugins/ai-review/src/db.ts
var FILE = "reviews.json";
var emptyStore = () => ({ version: 1, nextId: 1, rows: [], migrated: [] });
function parseStore(text) {
  if (!text) return emptyStore();
  try {
    const v2 = JSON.parse(text);
    if (v2 && Array.isArray(v2.rows)) {
      return {
        version: 1,
        nextId: Number.isInteger(v2.nextId) ? v2.nextId : 1,
        rows: v2.rows,
        migrated: Array.isArray(v2.migrated) ? v2.migrated : []
      };
    }
  } catch {
  }
  return emptyStore();
}
var now = () => Math.floor(Date.now() / 1e3);
function mergeLegacy(store, projectId, legacy) {
  if (store.migrated.includes(projectId)) return store;
  let nextId = Math.max(store.nextId, ...store.rows.map((r2) => r2.id + 1));
  const moved = legacy.filter((r2) => r2.projectId === projectId).map((r2) => ({ ...r2, id: nextId++ }));
  return { ...store, nextId, rows: [...store.rows, ...moved], migrated: [...store.migrated, projectId] };
}
var chain = Promise.resolve();
function mutate(fn) {
  const next = chain.then(async () => {
    const api = host();
    const before = parseStore(await api.storage.read(FILE));
    const { store, result } = fn(before);
    if (store !== before) await api.storage.write(FILE, JSON.stringify(store, null, 2));
    return result;
  });
  chain = next.catch(() => {
  });
  return next;
}
async function listReviews(projectId) {
  const api = host();
  const current2 = parseStore(await api.storage.read(FILE));
  if (!current2.migrated.includes(projectId) && api.data.project()?.id === projectId) {
    const legacy = await api.data.legacyAiReviews().catch(() => []);
    await mutate((s) => ({ store: mergeLegacy(s, projectId, legacy), result: null }));
  }
  const store = parseStore(await api.storage.read(FILE));
  return store.rows.filter((r2) => r2.projectId === projectId).sort((a3, b) => b.updatedAt - a3.updatedAt);
}
function createReview(projectId, title, background, snapshot) {
  return mutate((s) => {
    const t = now();
    const row = {
      id: s.nextId,
      projectId,
      title,
      stage: "ask1",
      background,
      snapshot,
      questions: "[]",
      document: "",
      createdAt: t,
      updatedAt: t
    };
    return { store: { ...s, nextId: s.nextId + 1, rows: [...s.rows, row] }, result: row };
  });
}
function saveReview(id, title, stage, questions, document) {
  return mutate((s) => {
    const t = now();
    if (!s.rows.some((r2) => r2.id === id)) throw new Error("这份复盘已经不在了");
    return {
      store: { ...s, rows: s.rows.map((r2) => r2.id === id ? { ...r2, title, stage, questions, document, updatedAt: t } : r2) },
      result: t
    };
  });
}
function deleteReview(id) {
  return mutate((s) => ({ store: { ...s, rows: s.rows.filter((r2) => r2.id !== id) }, result: void 0 }));
}

// sdk/snapshot.ts
var emptySnapshot = () => ({
  version: 1,
  takenOn: "",
  projectName: "",
  summary: {
    leafCount: 0,
    doneCount: 0,
    runningCount: 0,
    untouchedCount: 0,
    lateCount: 0,
    progress: 0,
    plan: null,
    actual: null,
    endDelta: 0,
    blockedDays: 0,
    openRisks: 0,
    closedRisks: 0
  },
  attribution: [],
  milestones: [],
  tasks: [],
  blockers: [],
  risks: [],
  items: [],
  notes: [],
  omitted: { tasks: 0, blockers: 0, risks: 0, items: 0, notes: 0 }
});
function omittedNote(s) {
  const parts = [
    s.omitted.tasks > 0 && `任务 ${s.omitted.tasks} 条`,
    s.omitted.blockers > 0 && `阻碍 ${s.omitted.blockers} 段`,
    s.omitted.risks > 0 && `风险 ${s.omitted.risks} 条`,
    s.omitted.items > 0 && `事项 ${s.omitted.items} 条`,
    s.omitted.notes > 0 && `逐日记录 ${s.omitted.notes} 条`
  ].filter(Boolean);
  return parts.length ? parts.join("、") : null;
}

// plugins/ai-review/src/types.ts
var REVIEW_KIND_LABEL = {
  stage: "阶段复盘",
  final: "结项复盘"
};
var EMPTY_BACKGROUND = { kind: "final", goal: "", outcome: "", extra: "" };
var STAGES = ["ask1", "answer1", "ask2", "answer2", "write", "done"];
var TOPICS = ["目标与结果", "过程回顾", "根因分析", "经验沉淀"];
var ROUND1_COUNT = 7;
var ROUND2_COUNT = 3;
var OPTION_COUNT = 4;
function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
var isRecord = (v2) => typeof v2 === "object" && v2 !== null && !Array.isArray(v2);
var str = (v2) => typeof v2 === "string" ? v2 : "";
function parseAnswer(v2) {
  if (!isRecord(v2)) return null;
  return {
    picked: Array.isArray(v2.picked) ? v2.picked.filter((n) => Number.isInteger(n)) : [],
    text: str(v2.text),
    skipped: v2.skipped === true
  };
}
function parseQuestions(raw) {
  const v2 = parseJson(raw);
  if (!Array.isArray(v2)) return [];
  return v2.filter(isRecord).map((q2, i) => ({
    id: str(q2.id) || `q-${i}`,
    round: q2.round === 2 ? 2 : 1,
    topic: TOPICS.includes(str(q2.topic)) ? q2.topic : "过程回顾",
    title: str(q2.title),
    why: str(q2.why),
    multi: q2.multi === true,
    options: Array.isArray(q2.options) ? q2.options.map(str).filter(Boolean) : [],
    answer: parseAnswer(q2.answer)
  }));
}
function parseBackground(raw) {
  const v2 = parseJson(raw);
  if (!isRecord(v2)) return { ...EMPTY_BACKGROUND };
  return {
    kind: v2.kind === "stage" ? "stage" : "final",
    goal: str(v2.goal),
    outcome: str(v2.outcome),
    extra: str(v2.extra)
  };
}
function parseSnapshot(raw) {
  const v2 = parseJson(raw);
  const base = emptySnapshot();
  if (!isRecord(v2)) return base;
  const arr = (x) => Array.isArray(x) ? x : [];
  return {
    ...base,
    ...v2,
    summary: { ...base.summary, ...isRecord(v2.summary) ? v2.summary : {} },
    attribution: arr(v2.attribution),
    milestones: arr(v2.milestones),
    tasks: arr(v2.tasks),
    blockers: arr(v2.blockers),
    risks: arr(v2.risks),
    items: arr(v2.items),
    notes: arr(v2.notes),
    omitted: { ...base.omitted, ...isRecord(v2.omitted) ? v2.omitted : {} }
  };
}
function parseReview(row) {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    stage: STAGES.includes(row.stage) ? row.stage : "ask1",
    background: parseBackground(row.background),
    snapshot: parseSnapshot(row.snapshot),
    questions: parseQuestions(row.questions),
    document: row.document,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
function isAnswered(q2) {
  const a3 = q2.answer;
  return !!a3 && (a3.skipped || a3.picked.length > 0 || a3.text.trim() !== "");
}
var questionsOf = (qs, round) => qs.filter((q2) => q2.round === round);
function answerText(q2) {
  const a3 = q2.answer;
  if (!a3 || a3.skipped) return "（未回答）";
  const picked = a3.picked.map((i) => q2.options[i]).filter(Boolean);
  const text = a3.text.trim();
  if (picked.length === 0 && !text) return "（未回答）";
  return [picked.join("；"), text && (picked.length ? `补充：${text}` : text)].filter(Boolean).join("。");
}

// plugins/ai-review/src/facts.ts
var FACTS_PLACEHOLDER = "{{数据概览}}";
var TOP_TASKS = 8;
var cell = (s) => String(s ?? "—").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim() || "—";
var table = (head, rows) => [
  `| ${head.map(cell).join(" | ")} |`,
  `| ${head.map(() => "---").join(" | ")} |`,
  ...rows.map((r2) => `| ${r2.map(cell).join(" | ")} |`)
].join("\n");
var deltaText = (days) => days === 0 ? "—" : `${days > 0 ? "+" : ""}${days} 天`;
var spanText = (s) => s ? `${s.start} → ${s.end}` : "—";
function endDeltaText(s) {
  if (!s.actual) return "还没有实施记录";
  if (s.endDelta > 0) return `比计划晚 ${s.endDelta} 天`;
  if (s.endDelta < 0) return `比计划早 ${-s.endDelta} 天`;
  return "与计划持平";
}
function factsMarkdown(snap) {
  const s = snap.summary;
  const parts = [
    "### 数据概览",
    `> 以下表格由程序根据 ${snap.takenOn} 的项目数据直接生成，与「复盘」视图是同一份计算。`,
    table(
      ["指标", "数值"],
      [
        ["计划周期", spanText(s.plan)],
        ["实际周期", spanText(s.actual)],
        ["收尾偏差", endDeltaText(s)],
        ["总进度", `${s.progress}%（按工期加权）`],
        ["任务", `共 ${s.leafCount} 条：完成 ${s.doneCount} · 在做 ${s.runningCount} · 还没动过 ${s.untouchedCount}`],
        ["超期任务", `${s.lateCount} 条`],
        ["累计受阻", `${s.blockedDays} 天`],
        ["风险", `未关闭 ${s.openRisks} 条 · 已关闭 ${s.closedRisks} 条`]
      ]
    )
  ];
  if (snap.attribution.length > 0) {
    parts.push(
      "**时间丢在哪**",
      table(
        ["受阻原因", "天数", "涉及任务"],
        snap.attribution.map((a3) => [a3.reason, `${a3.days} 天`, `${a3.taskCount} 条`])
      )
    );
  }
  if (snap.milestones.length > 0) {
    parts.push(
      "**里程碑**",
      table(
        ["节点", "计划", "实际", "偏差"],
        snap.milestones.map((m2) => [m2.name, m2.plan, m2.actual, m2.actual ? deltaText(m2.delta) : "—"])
      )
    );
  }
  const top = snap.tasks.filter((t) => t.endDelta !== 0 || t.blockedDays > 0).slice(0, TOP_TASKS);
  if (top.length > 0) {
    parts.push(
      "**偏差最大的任务**",
      table(
        ["任务", "负责人", "计划", "实际", "收尾偏差", "受阻"],
        top.map((t) => [
          t.name,
          t.owner,
          spanText(t.plan),
          t.actual ? spanText(t.actual) : "还没动过",
          deltaText(t.endDelta),
          t.blockedDays > 0 ? `${t.blockedDays} 天` : "—"
        ])
      )
    );
  }
  return parts.join("\n\n");
}
function headerMarkdown(review, generatedOn) {
  const omitted = omittedNote(review.snapshot);
  const lines = [
    `> ${review.snapshot.projectName} · ${REVIEW_KIND_LABEL[review.background.kind]} · 数据截至 ${review.snapshot.takenOn} · 生成于 ${generatedOn}`
  ];
  if (omitted) {
    lines.push(`> 项目记录较多，分析时只带入了最重要的部分；未带入：${omitted}。汇总数字仍按全量计算。`);
  }
  return lines.join("\n>\n");
}
function appendixMarkdown(questions) {
  if (questions.length === 0) return "";
  const oneLine = (t) => t.replace(/\s*\n\s*/g, " ");
  const lines = questions.map((q2, i) => {
    const mark = `${i + 1}. `;
    return `${mark}**${oneLine(q2.title)}**
${" ".repeat(mark.length)}- ${oneLine(answerText(q2))}`;
  });
  return ["## 附录：问答记录", lines.join("\n")].join("\n\n");
}
function insertFacts(body, facts) {
  if (body.includes(FACTS_PLACEHOLDER)) {
    const [head, ...rest] = body.split(FACTS_PLACEHOLDER);
    return `${head.trimEnd()}

${facts}

${rest.join("").trimStart()}`.trimEnd();
  }
  const headings = [...body.matchAll(/^## .*$/gm)];
  if (headings.length >= 2) {
    const at2 = headings[1].index;
    return `${body.slice(0, at2).trimEnd()}

${facts}

${body.slice(at2)}`;
  }
  return `${facts}

${body}`;
}
function assembleDocument(review, body, generatedOn) {
  let text = body.trim();
  const fenced = text.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/);
  if (fenced) text = fenced[1].trim();
  text = text.replace(/^# .*\n+/, "");
  return [
    `# ${review.title}`,
    headerMarkdown(review, generatedOn),
    insertFacts(text, factsMarkdown(review.snapshot)),
    appendixMarkdown(review.questions)
  ].filter(Boolean).join("\n\n").concat("\n");
}

// plugins/ai-review/src/prompts.ts
var QUESTION_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string", enum: [...TOPICS] },
          title: { type: "string" },
          why: { type: "string" },
          multi: { type: "boolean" },
          options: { type: "array", items: { type: "string" } }
        },
        required: ["topic", "title", "why", "multi", "options"]
      }
    }
  },
  required: ["questions"]
});
function normalizeQuestions(raw, round) {
  const list = typeof raw === "object" && raw !== null && Array.isArray(raw.questions) ? raw.questions : [];
  const limit = round === 1 ? ROUND1_COUNT : ROUND2_COUNT;
  const out = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const q2 = item;
    const title = typeof q2.title === "string" ? q2.title.trim() : "";
    const options = [
      ...new Set(
        (Array.isArray(q2.options) ? q2.options : []).filter((o) => typeof o === "string").map((o) => o.trim()).filter(Boolean)
      )
    ].slice(0, OPTION_COUNT);
    if (!title || options.length < 2) continue;
    out.push({
      id: `r${round}-${out.length}`,
      round,
      topic: TOPICS.includes(q2.topic) ? q2.topic : "过程回顾",
      title,
      why: typeof q2.why === "string" ? q2.why.trim() : "",
      multi: q2.multi === true,
      options,
      answer: null
    });
    if (out.length >= limit) break;
  }
  return out;
}
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  const body = fenced ? fenced[1] : text;
  const from = body.indexOf("{");
  const to = body.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  try {
    return JSON.parse(body.slice(from, to + 1));
  } catch {
    return null;
  }
}
var orNone = (s) => s.trim() || "（未填写）";
function contextBlock(review) {
  const { background: bg, snapshot } = review;
  const omitted = omittedNote(snapshot);
  return [
    "# 项目背景（用户填写）",
    `- 项目：${snapshot.projectName}`,
    `- 复盘类型：${REVIEW_KIND_LABEL[bg.kind]}${bg.kind === "stage" ? "（项目还在进行中。没做完的任务不等于失败；重点是到目前为止学到了什么、下一阶段怎么调整）" : "（项目已经结束。重点是目标达成了多少、哪些经验可以带到下一个项目）"}`,
    `- 项目目标与成功标准：${orNone(bg.goal)}`,
    `- 实际结果：${orNone(bg.outcome)}`,
    `- 补充说明：${orNone(bg.extra)}`,
    "",
    "# 项目数据（程序从排期工具里导出的事实，截至 " + snapshot.takenOn + "）",
    "字段说明：偏差单位是天，正数 = 比计划晚，负数 = 比计划早；progress 是 0–100 的完成百分比；",
    "blockers 是任务受阻的时段（reason 是归类，note 是当时写的说明，open = 现在还卡着）；",
    "risks 是登记过的风险及其处置；items 是过程中随手记下的问题和待办；notes 是逐日记录。",
    omitted ? `注意：项目记录较多，下面只带入了最重要的部分（未带入：${omitted}）。summary 和 attribution 里的汇总数字是按全量算的。` : "",
    "```json",
    JSON.stringify(snapshot),
    "```"
  ].filter((l) => l !== "").join("\n");
}
function qaBlock(questions) {
  if (questions.length === 0) return "";
  const lines = questions.map(
    (q2, i) => `${i + 1}. 【${q2.topic}】${q2.title}
   回答：${answerText(q2)}`
  );
  return ["# 已经问过的问题和用户的回答", ...lines].join("\n");
}
var QUESTION_RULES = [
  "## 每道题的要求",
  `- 给出恰好 ${OPTION_COUNT} 个选项。选项要具体、彼此有实质区别，是这个项目里真实可能的情况，不要写成「很好 / 一般 / 较差」这种程度词。`,
  "- 不要给「其他」「以上都不是」这类选项：界面上始终有一个输入框，用户可以自己写。",
  "- multi：这道题是否允许多选。原因、因素类的问题通常应该多选（一件事很少只有一个原因）；评估达成程度、二选一的判断用单选。",
  "- title：直接问，一句话，点名具体的任务、时段或数字（用数据里的原名和原数）。不要问「项目进展顺利吗」这种不看数据也能问的问题。",
  "- why：一句话说明这道题是由哪条数据或哪句回答引出来的，让用户知道你为什么问。",
  `- topic：只能是 ${TOPICS.map((t) => `「${t}」`).join("、")} 之一。`,
  "- 只问用户才知道的事（原因、决策过程、当时的考虑）。数据里已经写明的事实不要再问一遍。",
  "- 不要臆造数据里没有的任务、人名或数字。",
  "- 用户看不到这份 JSON：title、why 和选项里不要出现英文字段名（如 endDelta、durationDelta），用中文把意思说出来。"
].join("\n");
function buildAskPrompt(review, round) {
  const first = round === 1;
  const task = first ? [
    `# 你的任务：出首轮的 ${ROUND1_COUNT} 道选择题`,
    "你要为这个项目主持一次复盘。先仔细读上面的背景和数据，找出最值得追问的地方：",
    "延期最多的任务、受阻时间最长的原因、反复出现的问题、提前完成的任务、高等级风险最后怎么收场的。",
    "",
    `然后出 ${ROUND1_COUNT} 道题，覆盖复盘的四个部分：`,
    "- 「目标与结果」1–2 题：对照用户写的目标，达成了多少，差距在哪。",
    "- 「过程回顾」2 题：最主要的卡点、阻塞点、重大问题是怎么发生和处理的。",
    "- 「根因分析」2–3 题：做得好的和没做好的，深层原因分别是什么。失败的根源是规划不足、技术评估失误、沟通脱节，还是执行力欠缺？哪些做法或决策是关键突破口？",
    "- 「经验沉淀」1 题：哪些做法值得固定下来，哪些坑要提醒后来的人。",
    "",
    "题目按上面的顺序排列。"
  ] : [
    `# 你的任务：出 ${ROUND2_COUNT} 道追问`,
    "用户已经答完了首轮。现在读他的回答，找出最值得深挖的地方，再问一层「为什么」：",
    "- 回答停在表面的地方（比如只说了「沟通不畅」，没说是谁和谁之间、在哪个环节、为什么当时没发现）。",
    "- 回答和数据对不上的地方（比如用户说进展顺利，但数据显示某条任务受阻了 12 天）。",
    "- 用户提到的做得好的做法：它具体是怎么做的，换个项目还成立吗，能不能写成固定流程。",
    "- 用户提到的问题：下次要靠什么信号提前发现它。",
    "",
    "用户跳过或没回答的题不要重复问。不要重复首轮已经问清楚的事。",
    `追问要建立在他的回答之上：title 里直接引用他选的或写的内容。topic 优先用「根因分析」和「经验沉淀」。`
  ];
  return [contextBlock(review), first ? "" : qaBlock(review.questions), task.join("\n"), QUESTION_RULES].filter(Boolean).join("\n\n");
}
function buildWritePrompt(review, instruction = "") {
  const stage = review.background.kind === "stage";
  const task = [
    "# 你的任务：写这份复盘文档",
    "根据上面的背景、数据和全部问答，写一份详细、具体、可以直接发给团队的复盘文档。",
    "",
    "## 结构（严格使用下面这些二级标题，按这个顺序）",
    "",
    "## 一、目标与结果",
    "对照用户写的目标与成功标准，逐项说明达成情况和差距。先给出一段总体结论。",
    `这一章的**最后单独一行**写 \`${FACTS_PLACEHOLDER}\` —— 程序会把它替换成数据表。不要自己画数据表、不要罗列汇总数字。`,
    "",
    "## 二、过程回顾",
    "按时间或按主题，讲清楚项目过程中的主要卡点、阻塞点和重大问题：发生了什么、影响了什么（哪条任务、多少天）、当时是怎么处理的。",
    "",
    "## 三、根因分析",
    "分两个三级标题：",
    "- `### 做得好的：成功归因` —— 哪些做法或决策是关键突破口，为什么起了作用。",
    "- `### 没做好的：失败归因` —— 每个主要问题的深层原因。一层一层往下问为什么，不要停在现象上。每个问题最后明确归到一类根源：**规划不足**、**技术评估失误**、**沟通脱节**、**执行力欠缺**（确实不属于这四类时如实另写）。",
    "",
    "## 四、经验沉淀",
    "分两个三级标题：",
    "- `### 可以标准化的做法（SOP 草案）` —— 每条写成一个四级标题（`#### 做法名称`），下面用列表写四项：**适用场景**、**具体做法**（可执行的步骤）、**触发信号**（什么情况下该启动它）、**产出物**（SOP、技术文档还是可复用的组件/模板）。",
    "- `### 避坑指南与风险 Checklist` —— 先用一两句话说明每个坑是什么、怎么踩到的，然后给出一份可以直接并入团队风险检查表的清单，每项用 `- [ ]` 开头，写成一个可以打勾确认的检查动作，并注明在项目的哪个阶段检查。",
    "",
    stage ? "## 五、下一阶段的调整" : "## 五、后续行动",
    stage ? "针对上面的问题，下一阶段具体要改什么。用列表，每项写清楚做什么。" : "这次复盘之后具体要做的事。用列表，每项写清楚做什么。",
    "",
    "## 写作要求",
    "- **事实只有两个来源**：项目数据和用户的回答。引用数据时写「数据显示…」，引用回答时写「据复盘时的说明…」，两者不要混。不要臆造任何数据里没有的任务、人名、日期或数字。",
    "- 引用数字时使用数据里的原数，点名具体的任务名。",
    "- 用户标了「未回答」的题不要替他编答案。相关的分析如果因此缺少依据，在对应位置写一句「（这一点复盘时没有给出说明，待补充）」。",
    "- 推断和事实要分开：你自己的推断用「可能」「推测」这样的词标明。",
    "- 对事不对人：分析流程、决策和机制，不评价具体某个人。",
    "- 具体。「加强沟通」「提前规划」这种放在任何项目里都成立的话不要写；写这个项目里具体该改哪个环节、怎么改。",
    "- 不要写一级标题（程序会加标题），不要写开场白和结束语，不要把全文包在代码块里。直接从 `## 一、目标与结果` 开始。",
    "- 只用标准 Markdown：标题、段落、列表、任务列表、加粗、表格、引用。",
    "- 读者看不到那份 JSON：正文里不要出现英文字段名（如 endDelta、blockedDays），用中文把意思说出来。"
  ];
  const extra = instruction.trim();
  return [
    contextBlock(review),
    qaBlock(review.questions),
    task.join("\n"),
    extra ? `## 用户对这一版的额外要求
${extra}` : ""
  ].filter(Boolean).join("\n\n");
}
var maskPlaceholder = (text) => text.replace(FACTS_PLACEHOLDER, "*（数据概览表将插入在这里）*");

// plugins/ai-review/src/store.ts
var SYSTEM_PROMPT = "你是一位资深的项目复盘顾问，帮助团队把一个项目的经过变成下次可以直接用的经验。严格按用户消息里给出的要求和格式输出，只用中文。";
var handles = /* @__PURE__ */ new Map();
var removed = /* @__PURE__ */ new Set();
var todayIso = () => {
  const d = /* @__PURE__ */ new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
var without = (map, id) => {
  const next = { ...map };
  delete next[id];
  return next;
};
var useAiReviewStore = create((set, get) => {
  const find = (id) => get().reviews.find((r2) => r2.id === id);
  const patch = async (id, change) => {
    const before = find(id);
    if (!before) return;
    const next = { ...before, ...change };
    set({ reviews: get().reviews.map((r2) => r2.id === id ? next : r2) });
    await persist(next);
  };
  const persist = async (review) => {
    try {
      const updatedAt = await saveReview(
        review.id,
        review.title,
        review.stage,
        JSON.stringify(review.questions),
        review.document
      );
      set({ reviews: get().reviews.map((r2) => r2.id === review.id ? { ...r2, updatedAt } : r2) });
    } catch (e) {
      set({ errors: { ...get().errors, [review.id]: `保存失败：${e?.message ?? e}` } });
    }
  };
  const call = async (id, label, prompt, schema) => {
    if (handles.has(id) || get().running[id]) return null;
    set({
      running: { ...get().running, [id]: { label, text: "" } },
      errors: without(get().errors, id)
    });
    let outcome;
    try {
      const run = await host().ai.ask(prompt, {
        schema,
        system: SYSTEM_PROMPT,
        onText: (text) => {
          if (get().running[id]) set({ running: { ...get().running, [id]: { label, text } } });
        }
      });
      handles.set(id, run);
      outcome = await run.done;
    } catch (e) {
      outcome = { ok: false, error: String(e?.message ?? e), cancelled: false };
    }
    handles.delete(id);
    set({ running: without(get().running, id) });
    if (outcome.ok) return outcome;
    if (!outcome.cancelled) set({ errors: { ...get().errors, [id]: outcome.error } });
    return null;
  };
  const ask = async (review, round) => {
    const got = await call(
      review.id,
      round === 1 ? "正在阅读项目数据并准备问题…" : "正在阅读你的回答并准备追问…",
      buildAskPrompt(review, round),
      QUESTION_SCHEMA
    );
    if (!got) return;
    const fresh = normalizeQuestions(got.structured ?? extractJson(got.text), round);
    const current2 = find(review.id) ?? review;
    const kept = current2.questions.filter((q2) => q2.round < round);
    if (fresh.length === 0) {
      if (round === 1) {
        set({ errors: { ...get().errors, [review.id]: "Claude 没有给出可用的问题，请重试" } });
        return;
      }
      await save(current2, { stage: "write", questions: kept });
      return get().advance(review.id);
    }
    await save(current2, {
      stage: round === 1 ? "answer1" : "answer2",
      questions: [...kept, ...fresh]
    });
  };
  const write = async (review, instruction) => {
    const got = await call(review.id, "正在撰写复盘文档…", buildWritePrompt(review, instruction));
    if (!got) return;
    if (!got.text.trim()) {
      set({ errors: { ...get().errors, [review.id]: "Claude 返回了空的文档，请重试" } });
      return;
    }
    const current2 = find(review.id) ?? review;
    await save(current2, {
      stage: "done",
      document: assembleDocument(current2, got.text, todayIso())
    });
  };
  const save = (review, change) => {
    if (removed.has(review.id)) return Promise.resolve();
    return find(review.id) ? patch(review.id, change) : persist({ ...review, ...change });
  };
  return {
    projectId: null,
    reviews: [],
    loading: false,
    available: null,
    selected: null,
    running: {},
    errors: {},
    async load(projectId) {
      const switched = get().projectId !== projectId;
      set({
        projectId,
        loading: true,
        // 换了项目就立刻清掉旧列表，不让它在新项目下闪一下
        ...switched ? { reviews: [], selected: null } : {}
      });
      const [rows, available] = await Promise.all([
        listReviews(projectId).catch(() => []),
        host().ai.available().catch(() => false)
      ]);
      if (get().projectId !== projectId) return;
      const reviews = rows.map(parseReview);
      const selected = get().selected;
      const stillThere = typeof selected === "number" && reviews.some((r2) => r2.id === selected);
      set({
        reviews,
        available,
        loading: false,
        // 默认打开最近动过的那份；一份都没有就直接给背景表单
        selected: stillThere || selected === "new" ? selected : reviews[0]?.id ?? "new"
      });
    },
    select(target) {
      set({ selected: target });
    },
    async start(projectId, title, background, snapshot) {
      const row = await createReview(
        projectId,
        title,
        JSON.stringify(background),
        JSON.stringify(snapshot)
      );
      const review = parseReview(row);
      if (get().projectId === projectId) {
        set({ reviews: [review, ...get().reviews], selected: review.id });
      }
      await get().advance(review.id);
    },
    async advance(id) {
      const review = find(id);
      if (!review) return;
      const step = {
        ask1: () => ask(review, 1),
        ask2: () => ask(review, 2),
        write: () => write(review, "")
      };
      await step[review.stage]?.();
    },
    cancel(id) {
      handles.get(id)?.cancel();
    },
    setAnswer(id, questionId, answer) {
      const review = find(id);
      if (!review) return;
      void patch(id, {
        questions: review.questions.map((q2) => q2.id === questionId ? { ...q2, answer } : q2)
      });
    },
    async submitRound(id) {
      const review = find(id);
      if (!review) return;
      const round = review.stage === "answer1" ? 1 : review.stage === "answer2" ? 2 : null;
      if (!round) return;
      const questions = review.questions.map(
        (q2) => q2.round === round && !isAnswered(q2) ? { ...q2, answer: { picked: [], text: "", skipped: true } } : q2
      );
      await patch(id, { stage: round === 1 ? "ask2" : "write", questions });
      await get().advance(id);
    },
    async regenerate(id, instruction) {
      const review = find(id);
      if (!review || review.stage !== "done") return;
      await write(review, instruction);
    },
    async saveDocument(id, document) {
      if (find(id)?.document === document) return;
      await patch(id, { document });
    },
    async rename(id, title) {
      const next = title.trim();
      if (!next || find(id)?.title === next) return;
      await patch(id, { title: next });
    },
    async remove(id) {
      removed.add(id);
      handles.get(id)?.cancel();
      await deleteReview(id);
      const reviews = get().reviews.filter((r2) => r2.id !== id);
      set({
        reviews,
        running: without(get().running, id),
        errors: without(get().errors, id),
        selected: get().selected === id ? reviews[0]?.id ?? "new" : get().selected
      });
    }
  };
});
function progressOf(review, expectedFollowUps) {
  const r1 = questionsOf(review.questions, 1).length;
  const r2 = questionsOf(review.questions, 2).length;
  return review.stage === "answer2" || r2 > 0 ? { round: 2, total: r1 + r2, offset: r1 } : { round: 1, total: r1 + expectedFollowUps, offset: 0 };
}

// node_modules/marked/lib/marked.esm.js
function v() {
  return { async: false, breaks: false, extensions: null, gfm: true, hooks: null, pedantic: false, renderer: null, silent: false, tokenizer: null, walkTokens: null };
}
var y = v();
function ee(a3) {
  y = a3;
}
var B = { exec: () => null };
function I(a3) {
  let e = [];
  return (t) => {
    let n = Math.max(0, Math.min(3, t - 1)), s = e[n];
    return s || (s = a3(n), e[n] = s), s;
  };
}
function c(a3, e = "") {
  let t = typeof a3 == "string" ? a3 : a3.source, n = { replace: (s, r2) => {
    let o = typeof r2 == "string" ? r2 : r2.source;
    return o = o.replace(T.caret, "$1"), t = t.replace(s, o), n;
  }, getRegex: () => new RegExp(t, e) };
  return n;
}
var Me = ((a3 = "") => {
  try {
    return !!new RegExp("(?<=1)(?<!1)" + a3);
  } catch {
    return false;
  }
})();
var T = { codeRemoveIndent: /^(?: {0,3}\t| {1,4})/gm, outputLinkReplace: /\\([\[\]])/g, indentCodeCompensation: /^(\s+)(?:```)/, beginningSpace: /^\s+/, endingHash: /#$/, startingSpaceChar: /^ /, endingSpaceChar: / $/, endingSpaceTabChar: /[ \t]$/, nonSpaceChar: /[^ ]/, newLineCharGlobal: /\n/g, tabCharGlobal: /\t/g, leadingSpaceTab: /^[ \t]+/, multipleSpaceGlobal: /\s+/g, blankLine: /^[ \t]*$/, doubleBlankLine: /\n[ \t]*\n[ \t]*$/, blockquoteStart: /^ {0,3}>/, blockquoteSetextReplace: /\n {0,3}((?:=+|-+) *)(?=\n|$)/g, blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm, blockquoteMarkerWhitespace: /^( {0,3}>)([ \t]+)/gm, listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g, listIsTask: /^\[[ xX]\] +\S/, listReplaceTask: /^\[[ xX]\] +/, listTaskCheckbox: /\[[ xX]\]/, anyLine: /\n.*\n/, hrefBrackets: /^<(.*)>$/, tableDelimiter: /[:|]/, tableAlignChars: /^\||\| *$/g, tableRowBlankLine: /\n[ \t]*$/, tableAlignRight: /^ *-+: *$/, tableAlignCenter: /^ *:-+: *$/, tableAlignLeft: /^ *:-+ *$/, startATag: /^<a /i, endATag: /^<\/a>/i, startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i, endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i, startAngleBracket: /^</, endAngleBracket: />$/, pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/, unicodeAlphaNumeric: /[\p{L}\p{N}]/u, numericCharacterReference: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/, numericCharacterReferenceOrAmpersand: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, escapeTest: /[&<>"']/, escapeReplace: /[&<>"']/g, escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/, escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, caret: /(^|[^\[])\^/g, percentDecode: /%25/g, findPipe: /\|/g, splitPipe: / \|/, slashPipe: /\\\|/g, carriageReturn: /\r\n|\r/g, spaceLine: /^ +$/gm, notSpaceStart: /^\S*/, endingNewline: /\n$/, listItemRegex: (a3) => new RegExp(`^( {0,3}${a3})((?:[	 ][^\\n]*)?(?:\\n|$))`), nextBulletRegex: I((a3) => new RegExp(`^ {0,${a3}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`)), hrRegex: I((a3) => new RegExp(`^ {0,${a3}}((?:-[ 	]*){3,}|(?:_[ 	]*){3,}|(?:\\*[ 	]*){3,})(?:\\n+|$)`)), fencesBeginRegex: I((a3) => new RegExp(`^ {0,${a3}}(?:\`\`\`|~~~)`)), headingBeginRegex: I((a3) => new RegExp(`^ {0,${a3}}#{1,6}(?:\\s|$)`)), pedanticHeadingBeginRegex: I((a3) => new RegExp(`^ {0,${a3}}#`)), htmlBeginRegex: I((a3) => new RegExp(`^ {0,${a3}}(?:</?(?:${K})(?: +|$|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)`, "i")), blockquoteBeginRegex: I((a3) => new RegExp(`^ {0,${a3}}>`)) };
var Ce = /^(?:[ \t]*(?:\n|$))+/;
var Ee = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
var Ie = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}\1[~`]* *(?=\n|$)|$)/;
var U = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
var Be = /^ {0,3}(#{1,6})(?=\s|$)(.*)(?:\n+|$)/;
var ne = / {0,3}(?:[*+-]|\d{1,9}[.)])/;
var me = /^(?!bull |blockCode|fences|blockquote|heading|html|table)((?:.|\n(?!\s*?\n|bull |fences|blockquote|heading|hr|html|table))+?)\n {0,3}(=+|-+) *(?:\n+|$)/;
var xe = c(me).replace(/bull/g, ne).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}(?:\s|$)/).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/\|table/g, "").getRegex();
var De = c(me).replace(/bull/g, ne).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}(?:\s|$)/).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/table/g, / {0,3}\|?(?:[:\- ]*\|)+[\:\- ]*\n/).getRegex();
var re = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table|[ \t]+\n)[^\n]+)*)/;
var qe = /^[^\n]+/;
var se = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\])+/;
var Ze = c(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<.*?>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", se).replace("title", /(?:"(?:\\"?|[^"\\])*"|'[^'\n]*(?:\n[^'\n]+)*\n?'|\([^()]*\))/).getRegex();
var ve = c(/^(bull)([ \t][^\n]*?)?(?:\n|$)/).replace(/bull/g, ne).getRegex();
var K = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
var ie = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
var He = c("^ {0,3}(?:<(script|pre|style|textarea)[\\s>][\\s\\S]*?(?:</\\1>[^\\n]*\\n*|$)|comment[^\\n]*(\\n+|$)|<\\?[\\s\\S]*?(?:\\?>[^\\n]*\\n*|$)|<![A-Z][\\s\\S]*?(?:>[^\\n]*\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>[^\\n]*\\n*|$)|</?(tag)(?:[ \\t]+|\\n|/?>|$)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!(?:script|pre|style|textarea)(?![a-z0-9-]))([a-z][a-z0-9-]*)(?:attribute)*? */?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</[a-z][a-z0-9-]*\\s*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))", "i").replace("comment", ie).replace("tag", K).replace("attribute", / +[a-zA-Z:_][\w.:-]*(?: *= *"[^"\n]*"| *= *'[^'\n]*'| *= *[^\s"'=<>`]+)?/).getRegex();
var be = (a3) => c(re).replace("hr", U).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("|table", "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", a3).replace("html", " {0,3}(?:</?(?:tag)(?: +|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", K).getRegex();
var Ge = be(/ {0,3}(?:[*+-]|1[.)])[ \t]+[^ \t\n]/);
var Ne = be(/ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|\n|$)/);
var Qe = c(/^( {0,3}> ?(?:(?![ \t]*(?:\n|$))(paragraph)|[^\n]*)(?:\n|$))+/).replace("paragraph", Ne).getRegex();
var oe = { blockquote: Qe, code: Ee, def: Ze, fences: Ie, heading: Be, hr: U, html: He, lheading: xe, list: ve, newline: Ce, paragraph: Ge, table: B, text: qe };
var ke = c("^ *([^\\n ].*)\\n {0,3}((?:\\| *)?:?-+:? *(?:\\| *:?-+:? *)*(?:\\| *)?)(?:\\n((?:(?! *\\n|hr|heading|blockquote|code|fences|list|html).*(?:\\n|$))*)\\n*|$)").replace("hr", U).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", " {0,3}(?:[*+-]|1[.)])[ \\t]").replace("html", " {0,3}(?:</?(?:tag)(?: +|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", K).getRegex();
var je = { ...oe, lheading: De, table: ke, paragraph: c(re).replace("hr", U).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("table", ke).replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", " {0,3}(?:[*+-]|1[.)])[ \\t]+[^ \\t\\n]").replace("html", " {0,3}(?:</?(?:tag)(?: +|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", K).getRegex() };
var Fe = { ...oe, html: c(`^ *(?:comment *(?:\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1> *(?:\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?> *(?:\\n{2,}|\\s*$))`).replace("comment", ie).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(), def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/, heading: /^(#{1,6})(.*)(?:\n+|$)/, fences: B, lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/, paragraph: c(re).replace("hr", U).replace("heading", ` *#{1,6} *[^
]`).replace("lheading", xe).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("|tag", "").getRegex() };
var Ue = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
var Ke = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
var Re = /^( {2,}|\\)\n(?!\s*$)[ \t]*/;
var We = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
var $ = /[\p{P}\p{S}]/u;
var H = /[\s\p{P}\p{S}]/u;
var W = /[^\s\p{P}\p{S}]/u;
var Xe = c(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, H).getRegex();
var Ve = /[\p{Pi}\p{Ps}"']/u;
var Te = /(?!~)[\p{P}\p{S}]/u;
var Je = /(?!~)[\s\p{P}\p{S}]/u;
var Ye = /(?:[^\s\p{P}\p{S}]|~)/u;
var et = c(/link|precode-code|html/, "g").replace("link", /\[(?:[^\[\]`]|(?<a>`+)[^`]+\k<a>(?!`))*?\]\((?:\\[\s\S]|[^\\\(\)]|\((?:\\[\s\S]|[^\\\(\)])*\))*\)/).replace("precode-", Me ? "(?<!`)()" : "(^^|[^`])").replace("code", /(?<b>`+)[^`]+\k<b>(?!`)/).replace("html", /<(?! )[^<>]*?>/).getRegex();
var Oe = /^(?:\*+(?:((?!\*)punct)|([^\s*]))?)|^_+(?:((?!_)punct)|([^\s_]))?/;
var tt = c(Oe, "u").replace(/punct/g, $).getRegex();
var nt = c(Oe, "u").replace(/punct/g, Te).getRegex();
var rt = /^(?:\*+(?:((?!\*)(?!openQuote)punct)|([^\s*]))?)|^_+(?:((?!_)(?!openQuote)punct)|([^\s_]))?/;
var st = c(rt, "u").replace(/openQuote/g, Ve).replace(/punct/g, $).getRegex();
var we = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
var it = c(we, "gu").replace(/notPunctSpace/g, W).replace(/punctSpace/g, H).replace(/punct/g, $).getRegex();
var ot = c(we, "gu").replace(/notPunctSpace/g, Ye).replace(/punctSpace/g, Je).replace(/punct/g, Te).getRegex();
var at = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)[\\s](\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|(?:(?!\\*)punct|notPunctSpace)(\\*+)(?!\\*)(?=notPunctSpace)";
var lt = c(at, "gu").replace(/notPunctSpace/g, W).replace(/punctSpace/g, H).replace(/punct/g, $).getRegex();
var ut = c("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)", "gu").replace(/notPunctSpace/g, W).replace(/punctSpace/g, H).replace(/punct/g, $).getRegex();
var pt = "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)[\\s](_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)|(?:(?!_)punct|notPunctSpace)(_+)(?!_)(?=notPunctSpace)";
var ct = c(pt, "gu").replace(/notPunctSpace/g, W).replace(/punctSpace/g, H).replace(/punct/g, $).getRegex();
var ht = c(/^~~?(?:((?!~)punct)|[^\s~])/, "u").replace(/punct/g, $).getRegex();
var dt = "^[^~]+(?=[^~])|(?!~)punct(~~?)(?=[\\s]|$)|notPunctSpace(~~?)(?!~)(?=punctSpace|$)|(?!~)punctSpace(~~?)(?=notPunctSpace)|[\\s](~~?)(?!~)(?=punct)|(?!~)punct(~~?)(?!~)(?=punct)|notPunctSpace(~~?)(?=notPunctSpace)";
var kt = c(dt, "gu").replace(/notPunctSpace/g, W).replace(/punctSpace/g, H).replace(/punct/g, $).getRegex();
var gt = c(/\\(punct)/, "gu").replace(/punct/g, $).getRegex();
var ft = c(/(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\(punct)/, "gu").replace(/punct/g, $).getRegex();
var mt = c(/^<(scheme:[^\s\x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
var xt = c(ie).replace("(?:-->|$)", "-->").getRegex();
var bt = c("^comment|^</[a-zA-Z][a-zA-Z0-9-]*\\s*>|^<[a-zA-Z][a-zA-Z0-9-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>").replace("comment", xt).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
var Pe = /\[(?:\\[\s\S]|[^\[\]\\])*\]/;
var Y = c(/(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\])|[^\[\]\\`])*?/).replace("brackets", Pe).getRegex();
var Rt = c(/^!?\[(label)\]\([ \t\n]*(href)(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)(title))?[ \t\n]*\)/).replace("label", Y).replace("href", /<(?:\\.|[^\n<>\\])+>|[^ \t\n\x00-\x1f]+|(?=\))/).replace("title", /"(?:\\"?|[^"\\])*"|'(?:\\'?|[^'\\])*'|\((?:\\\)?|[^)\\])*\)/).getRegex();
var Tt = c(/^!?\[(label)\]\[(ref)\]/).replace("label", Y).replace("ref", se).getRegex();
var Ot = c(/^!?\[(ref)\](?:\[\])?/).replace("ref", se).getRegex();
var ge = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\]){1,999}/;
var wt = c(/(?:[^\[\]\\`]*(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\]))){0,999}?[^\[\]\\`]*?/).replace("brackets", Pe).getRegex();
var Pt = c("reflink|nolink(?!\\()", "g").replace("reflink", c(/^!?\[(label)\]\[(ref)\]/).replace("label", wt).replace("ref", ge).getRegex()).replace("nolink", c(/^!?\[(ref)\](?:\[\])?/).replace("ref", ge).getRegex()).getRegex();
var fe = /[hH][tT][tT][pP][sS]?|[fF][tT][pP]/;
var yt = /[A-Za-z0-9._+-]+@[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/;
var St = c(/(?:mailto:email|xmpp:email(?:\/[A-Za-z0-9@.]+)?)/).replace(/email/g, yt).getRegex();
var ae = { _backpedal: B, anyPunctuation: gt, anyPunctuationOutsideCode: ft, autolink: mt, blockSkip: et, br: Re, code: Ke, del: B, delLDelim: B, delRDelim: B, emStrongLDelim: tt, emStrongRDelimAst: it, emStrongRDelimUnd: ut, escape: Ue, link: Rt, nolink: Ot, punctuation: Xe, reflink: Tt, reflinkSearch: Pt, tag: bt, text: We, url: B };
var _t = { ...ae, emStrongLDelim: st, emStrongRDelimAst: lt, emStrongRDelimUnd: ct, link: c(/^!?\[(label)\]\((.*?)\)/).replace("label", Y).getRegex(), reflink: c(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", Y).getRegex() };
var te = { ...ae, emStrongRDelimAst: ot, emStrongLDelim: nt, delLDelim: ht, delRDelim: kt, url: c(/^emailProtocol|^((?:protocol):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/).replace("emailProtocol", St).replace("protocol", fe).replace("email", /[A-Za-z0-9._+-]+(@)[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/).getRegex(), _backpedal: /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/, del: /^(~~?)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/, text: c(/^(?:[^a-zA-Z0-9](?=emailProtocol)|(`+|~+|[^`~])(?:(?=[`~])|(?= {2,}\n)|(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|protocol:\/\/|www\.|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9](?=emailProtocol)|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@))))/).replace("protocol", fe).replace(/emailProtocol/g, /(?:mailto|xmpp):/).getRegex() };
var $t = { ...te, br: c(Re).replace("{2,}", "*").getRegex(), text: c(te.text).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex() };
var X = { normal: oe, gfm: je, pedantic: Fe };
var G = { normal: ae, gfm: te, breaks: $t, pedantic: _t };
var Lt = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
var ye = (a3) => Lt[a3];
function P(a3, e) {
  if (e) {
    if (T.escapeTest.test(a3)) return a3.replace(T.escapeReplace, ye);
  } else if (T.escapeTestNoEncode.test(a3)) return a3.replace(T.escapeReplaceNoEncode, ye);
  return a3;
}
function Se(a3) {
  return T.numericCharacterReference.test(a3) ? a3.replace(T.numericCharacterReferenceOrAmpersand, (e, t, n) => {
    if (t === void 0 && n === void 0) return "&amp;";
    let s = t === void 0 ? Number.parseInt(n, 16) : Number.parseInt(t, 10);
    return s === 0 || s > 1114111 || s >= 55296 && s <= 57343 ? "�" : s === 38 ? "&amp;" : String.fromCodePoint(s);
  }) : a3;
}
function le(a3) {
  try {
    a3 = encodeURI(a3).replace(T.percentDecode, "%");
  } catch {
    return null;
  }
  return a3;
}
function ue(a3, e) {
  let t = a3.replace(T.findPipe, (r2, o, i) => {
    let l = false, u = o;
    for (; --u >= 0 && i[u] === "\\"; ) l = !l;
    return l ? "|" : " |";
  }), n = t.split(T.splitPipe), s = 0;
  if (n[0].trim() || n.shift(), n.length > 0 && !n.at(-1)?.trim() && n.pop(), e) if (n.length > e) n.splice(e);
  else for (; n.length < e; ) n.push("");
  for (; s < n.length; s++) n[s] = n[s].trim().replace(T.slashPipe, "|");
  return n;
}
function z(a3, e, t) {
  let n = a3.length;
  if (n === 0) return "";
  let s = 0;
  for (; s < n; ) {
    let r2 = a3.charAt(n - s - 1);
    if (r2 === e && !t) s++;
    else if (r2 !== e && t) s++;
    else break;
  }
  return a3.slice(0, n - s);
}
function pe(a3) {
  let e = a3.split(`
`), t = e.length - 1;
  for (; t >= 0 && T.blankLine.test(e[t]); ) t--;
  return e.length - t <= 2 ? a3 : e.slice(0, t + 1).join(`
`);
}
function N(a3) {
  return a3.trim().toLowerCase().toUpperCase().toLowerCase();
}
function ce(a3, e) {
  if (a3.indexOf(e[0]) === -1 && a3.indexOf(e[1]) === -1) return -1;
  let t = 0;
  for (let n = 0; n < a3.length; n++) if (a3[n] === "\\") n++;
  else if (a3[n] === e[0]) t++;
  else if (a3[n] === e[1] && (t--, t < 0)) return n;
  return t > 0 ? -2 : -1;
}
function V(a3, e = 0) {
  let t = e, n = "";
  for (let s of a3) if (s === "	") {
    let r2 = 4 - t % 4;
    n += " ".repeat(r2), t += r2;
  } else n += s, t++;
  return n;
}
function _e(a3, e, t, n, s) {
  let r2 = e.href, o = e.title || null, i = a3[1].replace(s.other.outputLinkReplace, "$1"), l = a3[0].charAt(0) === "!", u = n.state.inLink, h = n.state.linkEmitted, p = n.state.inRawBlock;
  n.state.inLink = true, n.state.linkEmitted = false;
  let d = n.inlineTokens(i), g = n.state.linkEmitted;
  if (n.state.linkEmitted = h, n.state.inLink = u, !l) {
    if (g) {
      n.state.inRawBlock = p;
      return;
    }
    n.state.linkEmitted = true;
  }
  return { type: l ? "image" : "link", raw: t, href: r2, title: o, text: i, tokens: d };
}
function At(a3, e, t) {
  let n = a3.match(t.other.indentCodeCompensation);
  if (n === null) return e;
  let s = n[1];
  return e.split(`
`).map((r2) => {
    let o = r2.match(t.other.beginningSpace);
    if (o === null) return r2;
    let [i] = o;
    return r2.slice(Math.min(i.length, s.length));
  }).join(`
`);
}
function $e(a3, e, t, n) {
  if (!e.includes("<")) return false;
  for (let s = 0; s < e.length; s++) {
    if (e[s] === "\\") {
      s++;
      continue;
    }
    if (e[s] === "`") {
      let i = n.inline.code.exec(e.slice(s));
      if (i) {
        s += i[0].length - 1;
        continue;
      }
    }
    if (e[s] !== "<") continue;
    let r2 = a3.slice(t + s), o = n.inline.tag.exec(r2) || n.inline.autolink.exec(r2);
    if (o) {
      if (o[0].length > e.length - s) return true;
      s += o[0].length - 1;
    }
  }
  return false;
}
var _ = class {
  options;
  rules;
  lexer;
  constructor(e) {
    this.options = e || y;
  }
  space(e) {
    let t = this.rules.block.newline.exec(e);
    if (t && t[0].length > 0) return { type: "space", raw: t[0] };
  }
  code(e) {
    let t = this.rules.block.code.exec(e);
    if (t) {
      let n = this.options.pedantic ? t[0] : pe(t[0]), s = n.replace(this.rules.other.codeRemoveIndent, "");
      return { type: "code", raw: n, codeBlockStyle: "indented", text: s };
    }
  }
  fences(e) {
    let t = this.rules.block.fences.exec(e);
    if (t) {
      let n = t[0], s = At(n, t[3] || "", this.rules);
      return { type: "code", raw: n, lang: t[2] ? t[2].trim().replace(this.rules.inline.anyPunctuation, "$1") : t[2], text: s };
    }
  }
  heading(e) {
    let t = this.rules.block.heading.exec(e);
    if (t) {
      let n = t[2].trim();
      if (this.rules.other.endingHash.test(n)) {
        let s = z(n, "#");
        (this.options.pedantic || !s || this.rules.other.endingSpaceTabChar.test(s)) && (n = s.trim());
      }
      return { type: "heading", raw: z(t[0], `
`), depth: t[1].length, text: n, tokens: this.lexer.inline(n) };
    }
  }
  hr(e) {
    let t = this.rules.block.hr.exec(e);
    if (t) return { type: "hr", raw: z(t[0], `
`) };
  }
  blockquote(e) {
    let t = this.rules.block.blockquote.exec(e);
    if (t) {
      let n = z(t[0], `
`).split(`
`), s = "", r2 = "", o = [];
      for (; n.length > 0; ) {
        let i = false, l = [], u;
        for (u = 0; u < n.length; u++) if (this.rules.other.blockquoteStart.test(n[u])) l.push(n[u]), i = true;
        else if (!i) l.push(n[u]);
        else break;
        n = n.slice(u);
        let h = l.join(`
`), p = h.replace(this.rules.other.blockquoteMarkerWhitespace, (k, b, x) => b + V(x, b.length)).replace(this.rules.other.blockquoteSetextReplace, `
    $1`).replace(this.rules.other.blockquoteSetextReplace2, "");
        s = s ? `${s}
${h}` : h, r2 = r2 ? `${r2}
${p}` : p;
        let d = this.lexer.state.top;
        if (this.lexer.state.top = true, this.lexer.blockTokens(p, o, true), this.lexer.state.top = d, n.length === 0) break;
        let g = o.at(-1);
        if (g?.type === "code" || g?.type === "heading" || g?.type === "hr" || g?.type === "html") break;
        if (g?.type === "blockquote") {
          let k = g, b = n.join(`
`), x = k.raw + `
` + b.replace(this.rules.other.blockquoteSetextReplace2, ""), f = this.blockquote(x);
          o[o.length - 1] = f;
          let S = x.substring(f.raw.length).replace(/^\n/, ""), R2 = S ? S.split(`
`).length : 0, C = R2 ? n.slice(0, -R2) : n;
          C.length > 0 && (s = `${s}
${C.join(`
`)}`), r2 = r2.substring(0, r2.length - k.text.length) + f.text;
          break;
        } else if (g?.type === "list") {
          let k = g, b = k.raw + `
` + n.join(`
`), x = this.list(b);
          o[o.length - 1] = x;
          let f = x.raw.length > k.raw.length ? b.slice(k.raw.length + 1, x.raw.length).split(`
`).length : 0;
          if (f > 0) {
            let S = n.slice(0, f).join(`
`);
            s = `${s}
${S}`, r2 = `${r2}
${S}`;
          }
          n = n.slice(f);
          continue;
        }
      }
      return { type: "blockquote", raw: s, tokens: o, text: r2 };
    }
  }
  list(e) {
    let t = this.rules.block.list.exec(e);
    if (t) {
      let n = e, s = () => n.length - e.length, r2 = t[1].trim(), o = r2.length > 1, i = { type: "list", raw: "", ordered: o, start: o ? +r2.slice(0, -1) : "", loose: false, items: [] };
      r2 = o ? `\\d{1,9}\\${r2.slice(-1)}` : `\\${r2}`, this.options.pedantic && (r2 = o ? r2 : "[*+-]");
      let l = this.rules.other.listItemRegex(r2), u = false;
      for (; e; ) {
        let p = false, d = "";
        if (!(t = l.exec(e)) || this.rules.block.hr.test(e)) break;
        let g = s();
        e = e.substring(t[0].length);
        let k = t[2].split(`
`, 1)[0], b = t[1].length, x = this.options.pedantic ? V(k, b) : k.replace(this.rules.other.leadingSpaceTab, (Q) => V(Q, b)), f = e.split(`
`, 1)[0], S = !x.trim(), R2 = 0;
        if (this.options.pedantic ? (R2 = 2, d = x.trimStart()) : S ? R2 = b + 1 : (R2 = x.search(this.rules.other.nonSpaceChar), R2 = R2 > 4 ? 1 : R2, d = x.slice(R2), R2 += b), S && this.rules.other.blankLine.test(f) && (e = e.substring(f.length + 1), p = true), !p) {
          let Q = this.rules.other.nextBulletRegex(R2), E = this.rules.other.hrRegex(R2), j = this.rules.other.fencesBeginRegex(R2), F = this.options.pedantic ? this.rules.other.pedanticHeadingBeginRegex(R2) : this.rules.other.headingBeginRegex(R2), Le = this.rules.other.htmlBeginRegex(R2), Ae = this.rules.other.blockquoteBeginRegex(R2);
          for (; e; ) {
            let he = e.split(`
`, 1)[0], Z;
            if (f = he, this.options.pedantic ? (f = f.replace(this.rules.other.listReplaceNesting, "  "), Z = f) : Z = f.replace(this.rules.other.leadingSpaceTab, (de) => V(de)), j.test(f) || F.test(f) || Le.test(f) || Ae.test(f) || Q.test(f) || E.test(f)) break;
            if (Z.search(this.rules.other.nonSpaceChar) >= R2 || !f.trim()) d += `
` + Z.slice(R2);
            else {
              if (S || x.replace(this.rules.other.tabCharGlobal, "    ").search(this.rules.other.nonSpaceChar) >= 4 || j.test(x) || F.test(x) || E.test(x)) break;
              let ze = !this.options.pedantic && /^ {0,3}(?:=+|-+) *$/.test(f) && this.rules.block.lheading.test(`${x}
${f}`) ? `    ${Z.replace(/^ {0,3}/, "")}` : f;
              d += `
` + ze;
            }
            S = !f.trim(), e = e.substring(he.length + 1), x = Z.slice(R2);
          }
        }
        let C = n.slice(g, s());
        i.loose || (u ? i.loose = true : this.rules.other.doubleBlankLine.test(C) && (u = true)), i.items.push({ type: "list_item", raw: C, task: !!this.options.gfm && this.rules.other.listIsTask.test(d), loose: false, text: d, tokens: [] });
      }
      let h = i.items.at(-1);
      if (h) h.raw = h.raw.trimEnd(), h.text = h.text.trimEnd();
      else return;
      i.raw = n.slice(0, s()).trimEnd();
      for (let p of i.items) if (this.lexer.state.top = false, p.tokens = this.lexer.blockTokens(p.text, []), !i.loose) {
        let d = p.tokens.filter((k) => k.type === "space"), g = d.length > 0 && d.some((k) => this.rules.other.anyLine.test(k.raw));
        i.loose = g;
      }
      for (let p of i.items) {
        let d = p.tokens[0];
        if (p.task && (d?.type === "text" || d?.type === "paragraph")) {
          p.text = p.text.replace(this.rules.other.listReplaceTask, ""), d.raw = d.raw.replace(this.rules.other.listReplaceTask, ""), d.text = d.text.replace(this.rules.other.listReplaceTask, "");
          for (let k = this.lexer.inlineQueue.length - 1; k >= 0; k--) if (this.rules.other.listIsTask.test(this.lexer.inlineQueue[k].src)) {
            this.lexer.inlineQueue[k].src = this.lexer.inlineQueue[k].src.replace(this.rules.other.listReplaceTask, "");
            break;
          }
          let g = this.rules.other.listTaskCheckbox.exec(p.raw);
          if (g) {
            let k = { type: "checkbox", raw: g[0] + " ", checked: g[0] !== "[ ]" };
            p.checked = k.checked, i.loose ? p.tokens[0] && ["paragraph", "text"].includes(p.tokens[0].type) && "tokens" in p.tokens[0] && p.tokens[0].tokens ? (p.tokens[0].raw = k.raw + p.tokens[0].raw, p.tokens[0].text = k.raw + p.tokens[0].text, p.tokens[0].tokens.unshift(k)) : p.tokens.unshift({ type: "paragraph", raw: k.raw, text: k.raw, tokens: [k] }) : p.tokens.unshift(k);
          }
        } else p.task && (p.task = false);
      }
      if (i.loose) for (let p of i.items) {
        p.loose = true;
        for (let d of p.tokens) d.type === "text" && (d.type = "paragraph");
      }
      return i;
    }
  }
  html(e) {
    let t = this.rules.block.html.exec(e);
    if (t) {
      let n = pe(t[0]);
      return { type: "html", block: true, raw: n, pre: t[1] === "pre" || t[1] === "script" || t[1] === "style", text: n };
    }
  }
  def(e) {
    let t = this.rules.block.def.exec(e);
    if (t) {
      if (!this.rules.other.startAngleBracket.test(t[2]) && ce(t[2], "()") !== -1) return;
      let n = N(t[1]).replace(this.rules.other.multipleSpaceGlobal, " "), s = t[2] ? t[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "", r2 = t[3] ? t[3].substring(1, t[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : t[3];
      return { type: "def", tag: n, raw: z(t[0], `
`), href: s, title: r2 };
    }
  }
  table(e) {
    let t = this.rules.block.table.exec(e);
    if (!t || !this.rules.other.tableDelimiter.test(t[2])) return;
    let n = ue(t[1]), s = t[2].replace(this.rules.other.tableAlignChars, "").split("|"), r2 = t[3]?.trim() ? t[3].replace(this.rules.other.tableRowBlankLine, "").split(`
`) : [], o = { type: "table", raw: z(t[0], `
`), header: [], align: [], rows: [] };
    if (n.length === s.length) {
      for (let i of s) this.rules.other.tableAlignRight.test(i) ? o.align.push("right") : this.rules.other.tableAlignCenter.test(i) ? o.align.push("center") : this.rules.other.tableAlignLeft.test(i) ? o.align.push("left") : o.align.push(null);
      for (let i = 0; i < n.length; i++) o.header.push({ text: n[i], tokens: this.lexer.inline(n[i]), header: true, align: o.align[i] });
      for (let i of r2) o.rows.push(ue(i, o.header.length).map((l, u) => ({ text: l, tokens: this.lexer.inline(l), header: false, align: o.align[u] })));
      return o;
    }
  }
  lheading(e) {
    let t = this.rules.block.lheading.exec(e);
    if (t) {
      let n = t[1].trim();
      return { type: "heading", raw: z(t[0], `
`), depth: t[2].charAt(0) === "=" ? 1 : 2, text: n, tokens: this.lexer.inline(n) };
    }
  }
  paragraph(e) {
    let t = this.rules.block.paragraph.exec(e);
    if (t) {
      let n = t[1].charAt(t[1].length - 1) === `
` ? t[1].slice(0, -1) : t[1];
      return { type: "paragraph", raw: t[0], text: n, tokens: this.lexer.inline(n) };
    }
  }
  text(e) {
    let t = this.rules.block.text.exec(e);
    if (t) return { type: "text", raw: t[0], text: t[0], tokens: this.lexer.inline(t[0]) };
  }
  escape(e) {
    let t = this.rules.inline.escape.exec(e);
    if (t) return { type: "escape", raw: t[0], text: t[1] };
  }
  tag(e) {
    let t = this.rules.inline.tag.exec(e);
    if (t) return !this.lexer.state.inLink && this.rules.other.startATag.test(t[0]) ? this.lexer.state.inLink = true : this.lexer.state.inLink && this.rules.other.endATag.test(t[0]) && (this.lexer.state.inLink = false), !this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(t[0]) ? this.lexer.state.inRawBlock = true : this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(t[0]) && (this.lexer.state.inRawBlock = false), { type: "html", raw: t[0], inLink: this.lexer.state.inLink, inRawBlock: this.lexer.state.inRawBlock, block: false, text: t[0] };
  }
  link(e) {
    if (this.lexer.state.linkParenPossible === false) return;
    let t = this.rules.inline.link.exec(e);
    if (t) {
      let n = t[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && $e(e, t[1], n, this.rules)) return;
      let s = t[2].trim();
      if (!this.options.pedantic && this.rules.other.startAngleBracket.test(s)) {
        if (!this.rules.other.endAngleBracket.test(s)) return;
        let i = z(s.slice(0, -1), "\\");
        if ((s.length - i.length) % 2 === 0) return;
      } else {
        let i = ce(t[2], "()");
        if (i === -2) return;
        if (i > -1) {
          let u = (t[0].indexOf("!") === 0 ? 5 : 4) + t[1].length + i;
          t[2] = t[2].substring(0, i), t[0] = t[0].substring(0, u).trim(), t[3] = "";
        }
      }
      let r2 = t[2], o = "";
      if (this.options.pedantic) {
        let i = this.rules.other.pedanticHrefTitle.exec(r2);
        i && (r2 = i[1], o = i[3]);
      } else o = t[3] ? t[3].slice(1, -1) : "";
      return r2 = r2.trim(), this.rules.other.startAngleBracket.test(r2) && (this.options.pedantic && !this.rules.other.endAngleBracket.test(s) ? r2 = r2.slice(1) : r2 = r2.slice(1, -1)), _e(t, { href: r2 && r2.replace(this.rules.inline.anyPunctuation, "$1"), title: o && o.replace(this.rules.inline.anyPunctuation, "$1") }, t[0], this.lexer, this.rules);
    }
  }
  reflink(e, t) {
    let n;
    if ((n = this.rules.inline.reflink.exec(e)) || (n = this.rules.inline.nolink.exec(e))) {
      let s = n[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && $e(e, n[1], s, this.rules)) return;
      let r2 = (n[2] || n[1]).replace(this.rules.other.multipleSpaceGlobal, " "), o = t[N(r2)];
      if (!o) {
        let i = n[0].charAt(0);
        return { type: "text", raw: i, text: i };
      }
      return _e(n, o, n[0], this.lexer, this.rules);
    }
  }
  emStrong(e, t, n = "") {
    let s = this.rules.inline.emStrongLDelim.exec(e);
    if (!s || !s[1] && !s[2] && !s[3] && !s[4]) return;
    let r2 = s[0][0], o = n === r2, i = t.length - e.length, l = i;
    for (; !this.options.pedantic && l > 0 && t[l - 1] === r2; ) l--;
    let u = [...t.slice(Math.max(0, l - 2), l)].at(-1) ?? "", h = u === "*" || u === "_" || !!this.rules.inline.punctuation.exec(u);
    l < i && (n = u);
    let p = l < i ? h : !!this.rules.inline.punctuation.exec(n);
    if (s[4] && n.match(this.rules.other.unicodeAlphaNumeric)) return;
    let d = s[1] || s[3] || "";
    if (!d || !n || p) {
      let g = [...s[0]].length - 1, k, b, x = g, f = 0, S = i - l + g, R2 = !this.options.pedantic && !!u.trim() && (!!d || r2 === "*" && !h), C = r2 === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd;
      for (C.lastIndex = 0, t = t.slice(-1 * e.length + g); (s = C.exec(t)) !== null; ) {
        if (k = s[1] || s[2] || s[3] || s[4] || s[5] || s[6], !k) continue;
        if (b = [...k].length, s[3] || s[4]) {
          x += b;
          continue;
        } else if (s[5] || s[6] || R2) {
          if (o && (s[5] || s[6])) break;
          if (S % 3 && !((S + b) % 3)) {
            f += b;
            continue;
          }
        }
        if (x -= b, x > 0) continue;
        b = Math.min(b, b + x + f);
        let Q = [...s[0]][0].length, E = e.slice(0, g + s.index + Q + b);
        if (Math.min(g, b) % 2) {
          let F = E.slice(1, -1);
          return { type: "em", raw: E, text: F, tokens: this.lexer.inlineTokens(F) };
        }
        let j = E.slice(2, -2);
        return { type: "strong", raw: E, text: j, tokens: this.lexer.inlineTokens(j) };
      }
    }
  }
  codespan(e) {
    let t = this.rules.inline.code.exec(e);
    if (t) {
      let n = t[2].replace(this.rules.other.newLineCharGlobal, " "), s = this.rules.other.nonSpaceChar.test(n), r2 = this.rules.other.startingSpaceChar.test(n) && this.rules.other.endingSpaceChar.test(n);
      return s && r2 && (n = n.substring(1, n.length - 1)), { type: "codespan", raw: t[0], text: n };
    }
  }
  br(e) {
    let t = this.rules.inline.br.exec(e);
    if (t) return { type: "br", raw: t[0] };
  }
  del(e, t, n = "") {
    let s = this.rules.inline.delLDelim.exec(e);
    if (!s) return;
    if (!(s[1] || "") || !n || this.rules.inline.punctuation.exec(n)) {
      let o = [...s[0]].length - 1, i, l, u = o, h = this.rules.inline.delRDelim;
      for (h.lastIndex = 0, t = t.slice(-1 * e.length + o); (s = h.exec(t)) !== null; ) {
        if (i = s[1] || s[2] || s[3] || s[4] || s[5] || s[6], !i || (l = [...i].length, l !== o)) continue;
        if (s[3] || s[4]) {
          u += l;
          continue;
        }
        if (u -= l, u > 0) continue;
        l = Math.min(l, l + u);
        let p = [...s[0]][0].length, d = e.slice(0, o + s.index + p + l), g = d.slice(o, -o);
        return { type: "del", raw: d, text: g, tokens: this.lexer.inlineTokens(g) };
      }
    }
  }
  autolink(e) {
    let t = this.rules.inline.autolink.exec(e);
    if (t) {
      let n, s;
      return t[2] === "@" ? (n = t[1], s = "mailto:" + n) : (n = t[1], s = n), { type: "link", raw: t[0], text: n, href: s, autolink: true, tokens: [{ type: "text", raw: n, text: n }] };
    }
  }
  url(e) {
    let t;
    if (t = this.rules.inline.url.exec(e)) {
      let n, s;
      if (t[2] === "@") n = t[0], s = "mailto:" + n;
      else {
        let r2;
        do
          r2 = t[0], t[0] = this.rules.inline._backpedal.exec(t[0])?.[0] ?? "";
        while (r2 !== t[0]);
        n = t[0], t[1] === "www." ? s = "http://" + t[0] : s = t[0];
      }
      return { type: "link", raw: t[0], text: n, href: s, autolink: true, tokens: [{ type: "text", raw: n, text: n }] };
    }
  }
  inlineText(e) {
    let t = this.rules.inline.text.exec(e);
    if (t) {
      let n = this.lexer.state.inRawBlock;
      return { type: "text", raw: t[0], text: n ? t[0] : Se(t[0]), escaped: n };
    }
  }
};
var O = class a {
  tokens;
  options;
  state;
  inlineQueue;
  tokenizer;
  constructor(e) {
    this.tokens = [], this.tokens.links = /* @__PURE__ */ Object.create(null), this.options = e || y, this.options.tokenizer = this.options.tokenizer || new _(), this.tokenizer = this.options.tokenizer, this.tokenizer.options = this.options, this.tokenizer.lexer = this, this.inlineQueue = [], this.state = { inLink: false, inRawBlock: false, linkEmitted: false, linkParenPossible: true, top: true };
    let t = { other: T, block: X.normal, inline: G.normal };
    this.options.pedantic ? (t.block = X.pedantic, t.inline = G.pedantic) : this.options.gfm && (t.block = X.gfm, this.options.breaks ? t.inline = G.breaks : t.inline = G.gfm), this.tokenizer.rules = t;
  }
  static get rules() {
    return { block: X, inline: G };
  }
  static lex(e, t) {
    return new a(t).lex(e);
  }
  static lexInline(e, t) {
    return new a(t).inlineTokens(e);
  }
  lex(e) {
    e = e.replace(T.carriageReturn, `
`), this.blockTokens(e, this.tokens);
    for (let t = 0; t < this.inlineQueue.length; t++) {
      let n = this.inlineQueue[t];
      this.state.inRawBlock = false, this.inlineTokens(n.src, n.tokens);
    }
    return this.inlineQueue = [], this.tokens;
  }
  blockTokens(e, t = [], n = false) {
    this.tokenizer.lexer = this, this.options.pedantic && (e = e.replace(T.tabCharGlobal, "    ").replace(T.spaceLine, ""));
    let s = 1 / 0;
    for (; e; ) {
      if (e.length < s) s = e.length;
      else {
        this.infiniteLoopError(e.charCodeAt(0));
        break;
      }
      let r2;
      if (this.options.extensions?.block?.some((i) => (r2 = i.call({ lexer: this }, e, t)) ? (e = e.substring(r2.raw.length), t.push(r2), true) : false)) continue;
      if (r2 = this.tokenizer.space(e)) {
        e = e.substring(r2.raw.length);
        let i = t.at(-1);
        r2.raw.length === 1 && i !== void 0 ? i.raw += `
` : t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.code(e)) {
        e = e.substring(r2.raw.length);
        let i = t.at(-1);
        i?.type === "paragraph" || i?.type === "text" ? (i.raw += (i.raw.endsWith(`
`) ? "" : `
`) + r2.raw, i.text += `
` + r2.text, this.inlineQueue.at(-1).src = i.text) : t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.fences(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.heading(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.hr(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.blockquote(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.list(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.html(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.def(e)) {
        e = e.substring(r2.raw.length);
        let i = t.at(-1);
        i?.type === "paragraph" || i?.type === "text" ? (i.raw += (i.raw.endsWith(`
`) ? "" : `
`) + r2.raw, i.text += `
` + r2.raw, this.inlineQueue.at(-1).src = i.text) : (this.tokens.links[r2.tag] || (this.tokens.links[r2.tag] = { href: r2.href, title: r2.title }), t.push(r2));
        continue;
      }
      if (r2 = this.tokenizer.table(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      if (r2 = this.tokenizer.lheading(e)) {
        e = e.substring(r2.raw.length), t.push(r2);
        continue;
      }
      let o = e;
      if (this.options.extensions?.startBlock) {
        let i = 1 / 0, l = e.slice(1), u;
        this.options.extensions.startBlock.forEach((h) => {
          u = h.call({ lexer: this }, l), typeof u == "number" && u >= 0 && (i = Math.min(i, u));
        }), i < 1 / 0 && i >= 0 && (o = e.substring(0, i + 1));
      }
      if (this.state.top && (r2 = this.tokenizer.paragraph(o))) {
        let i = t.at(-1);
        n && i?.type === "paragraph" ? (i.raw += (i.raw.endsWith(`
`) ? "" : `
`) + r2.raw, i.text += `
` + r2.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = i.text) : t.push(r2), n = o.length !== e.length, e = e.substring(r2.raw.length);
        continue;
      }
      if (r2 = this.tokenizer.text(e)) {
        e = e.substring(r2.raw.length);
        let i = t.at(-1);
        i?.type === "text" ? (i.raw += (i.raw.endsWith(`
`) ? "" : `
`) + r2.raw, i.text += `
` + r2.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = i.text) : t.push(r2);
        continue;
      }
      if (e) {
        this.infiniteLoopError(e.charCodeAt(0));
        break;
      }
    }
    return this.state.top = true, t;
  }
  inline(e, t = []) {
    return this.inlineQueue.push({ src: e, tokens: t }), t;
  }
  linkInText(e) {
    if (!e.includes("[")) return false;
    let t = this.tokenizer.rules.inline.link;
    for (let n of e.matchAll(this.tokenizer.rules.inline.blockSkip)) if (t.test(n[0]) && e.charAt(n.index - 1) !== "!") return true;
    for (let n of e.matchAll(this.tokenizer.rules.inline.reflinkSearch)) {
      let s = n[0], r2 = s.lastIndexOf("[");
      if (!(s.charAt(0) === "!" || !Object.hasOwn(this.tokens.links, N(s.slice(r2 + 1, -1)))) && !(r2 > 1 && this.linkInText(s.slice(1, r2 - 1)))) return true;
    }
    return false;
  }
  inlineTokens(e, t = []) {
    this.tokenizer.lexer = this;
    let n = this.state.linkParenPossible;
    this.state.linkParenPossible = n && e.includes(")");
    try {
      return this.#e(e, t);
    } finally {
      this.state.linkParenPossible = n;
    }
  }
  #e(e, t) {
    let n = e.includes("*") || e.includes("_") || e.includes("~") || this.options.hooks?.emStrongMask || this.tokenizer.emStrong !== _.prototype.emStrong || this.tokenizer.del !== _.prototype.del ? this.#t(e) : e, s = false, r2 = "", o = 1 / 0;
    for (; e; ) {
      if (e.length < o) o = e.length;
      else {
        this.infiniteLoopError(e.charCodeAt(0));
        break;
      }
      s || (r2 = ""), s = false;
      let i;
      if (this.options.extensions?.inline?.some((u) => (i = u.call({ lexer: this }, e, t)) ? (e = e.substring(i.raw.length), t.push(i), true) : false)) continue;
      if (i = this.tokenizer.escape(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.tag(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.link(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.reflink(e, this.tokens.links)) {
        e = e.substring(i.raw.length);
        let u = t.at(-1);
        i.type === "text" && u?.type === "text" ? (u.raw += i.raw, u.text += i.text) : t.push(i);
        continue;
      }
      if (i = this.tokenizer.emStrong(e, n, r2)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.codespan(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.br(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.del(e, n, r2)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (i = this.tokenizer.autolink(e)) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      if (!this.state.inLink && (i = this.tokenizer.url(e))) {
        e = e.substring(i.raw.length), t.push(i);
        continue;
      }
      let l = e;
      if (this.options.extensions?.startInline) {
        let u = 1 / 0, h = e.slice(1), p;
        this.options.extensions.startInline.forEach((d) => {
          p = d.call({ lexer: this }, h), typeof p == "number" && p >= 0 && (u = Math.min(u, p));
        }), u < 1 / 0 && u >= 0 && (l = e.substring(0, u + 1));
      }
      if (i = this.tokenizer.inlineText(l)) {
        e = e.substring(i.raw.length), i.raw.slice(-1) !== "_" && (r2 = i.raw.slice(-1)), s = true;
        let u = t.at(-1);
        u?.type === "text" ? (u.raw += i.raw, u.text += i.text) : t.push(i);
        continue;
      }
      if (e) {
        this.infiniteLoopError(e.charCodeAt(0));
        break;
      }
    }
    return t;
  }
  #t(e) {
    let t = e;
    if (this.tokens.links && e.includes("[")) {
      let n = this.tokenizer.rules.inline.reflinkSearch, s = (r2) => {
        let o = r2.lastIndexOf("[");
        if (!Object.hasOwn(this.tokens.links, N(r2.slice(o + 1, -1)))) return r2;
        if (o > 1 && r2.charAt(0) !== "!") {
          let i = r2.slice(1, o - 1);
          if (this.linkInText(i)) return "[" + i.replace(n, s) + "][" + "a".repeat(r2.length - o - 2) + "]";
        }
        return "[" + "a".repeat(r2.length - 2) + "]";
      };
      t = t.replace(n, s);
    }
    return t = t.replace(this.tokenizer.rules.inline.anyPunctuationOutsideCode, (n, s, r2) => r2 ? "+".repeat(n.length) : s ? s + n.slice(s.length, -s.length).replace(/`/g, "+") + s : n), t = t.replace(this.tokenizer.rules.inline.blockSkip, (n, s, r2) => {
      let o = r2 ? r2.length : 0;
      return n.slice(0, o) + "[" + "a".repeat(n.length - o - 2) + "]";
    }), t = this.options.hooks?.emStrongMask?.call({ lexer: this }, t) ?? t, t;
  }
  infiniteLoopError(e) {
    let t = "Infinite loop on byte: " + e;
    if (this.options.silent) console.error(t);
    else throw new Error(t);
  }
};
var L = class {
  options;
  parser;
  constructor(e) {
    this.options = e || y;
  }
  space(e) {
    return "";
  }
  code({ text: e, lang: t, escaped: n }) {
    let s = (t || "").match(T.notSpaceStart)?.[0], r2 = e ? e.replace(T.endingNewline, "") + `
` : "";
    return s ? '<pre><code class="language-' + P(s) + '">' + (n ? r2 : P(r2, true)) + `</code></pre>
` : "<pre><code>" + (n ? r2 : P(r2, true)) + `</code></pre>
`;
  }
  blockquote({ tokens: e }) {
    return `<blockquote>
${this.parser.parse(e)}</blockquote>
`;
  }
  html({ text: e }) {
    return e;
  }
  def(e) {
    return "";
  }
  heading({ tokens: e, depth: t }) {
    return `<h${t}>${this.parser.parseInline(e)}</h${t}>
`;
  }
  hr(e) {
    return `<hr>
`;
  }
  list(e) {
    let t = e.ordered, n = e.start, s = "";
    for (let i = 0; i < e.items.length; i++) {
      let l = e.items[i];
      s += this.listitem(l);
    }
    let r2 = t ? "ol" : "ul", o = t && n !== 1 ? ' start="' + n + '"' : "";
    return "<" + r2 + o + `>
` + s + "</" + r2 + `>
`;
  }
  listitem(e) {
    return `<li>${this.parser.parse(e.tokens)}</li>
`;
  }
  checkbox({ checked: e }) {
    return "<input " + (e ? 'checked="" ' : "") + 'disabled="" type="checkbox"> ';
  }
  paragraph({ tokens: e }) {
    return `<p>${this.parser.parseInline(e)}</p>
`;
  }
  table(e) {
    let t = "", n = "";
    for (let r2 = 0; r2 < e.header.length; r2++) n += this.tablecell(e.header[r2]);
    t += this.tablerow({ text: n });
    let s = "";
    for (let r2 = 0; r2 < e.rows.length; r2++) {
      let o = e.rows[r2];
      n = "";
      for (let i = 0; i < o.length; i++) n += this.tablecell(o[i]);
      s += this.tablerow({ text: n });
    }
    return s && (s = `<tbody>${s}</tbody>`), `<table>
<thead>
` + t + `</thead>
` + s + `</table>
`;
  }
  tablerow({ text: e }) {
    return `<tr>
${e}</tr>
`;
  }
  tablecell(e) {
    let t = this.parser.parseInline(e.tokens), n = e.header ? "th" : "td";
    return (e.align ? `<${n} align="${e.align}">` : `<${n}>`) + t + `</${n}>
`;
  }
  strong({ tokens: e }) {
    return `<strong>${this.parser.parseInline(e)}</strong>`;
  }
  em({ tokens: e }) {
    return `<em>${this.parser.parseInline(e)}</em>`;
  }
  codespan({ text: e }) {
    return `<code>${P(e, true)}</code>`;
  }
  br(e) {
    return "<br>";
  }
  del({ tokens: e }) {
    return `<del>${this.parser.parseInline(e)}</del>`;
  }
  link({ href: e, title: t, text: n, tokens: s, autolink: r2 }) {
    let o = r2 ? P(n, true) : this.parser.parseInline(s), i = le(e);
    if (i === null) return o;
    e = P(i, r2);
    let l = '<a href="' + e + '"';
    return t && (l += ' title="' + P(t) + '"'), l += ">" + o + "</a>", l;
  }
  image({ href: e, title: t, text: n, tokens: s }) {
    s && (n = this.parser.parseInline(s, this.parser.textRenderer));
    let r2 = le(e);
    if (r2 === null) return P(n);
    e = r2;
    let o = `<img src="${P(e)}" alt="${P(n)}"`;
    return t && (o += ` title="${P(t)}"`), o += ">", o;
  }
  text(e) {
    return "tokens" in e && e.tokens ? this.parser.parseInline(e.tokens) : "escaped" in e && e.escaped ? e.text : P(e.text);
  }
};
var M = class {
  parser;
  strong({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  em({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  codespan({ text: e }) {
    return e;
  }
  del({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  html({ text: e }) {
    return e;
  }
  text({ text: e }) {
    return e;
  }
  link({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  image({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  br() {
    return "";
  }
  checkbox({ raw: e }) {
    return e;
  }
};
var w = class a2 {
  options;
  renderer;
  textRenderer;
  constructor(e) {
    this.options = e || y, this.options.renderer = this.options.renderer || new L(), this.renderer = this.options.renderer, this.renderer.options = this.options, this.renderer.parser = this, this.textRenderer = new M(), this.textRenderer.parser = this;
  }
  static parse(e, t) {
    return new a2(t).parse(e);
  }
  static parseInline(e, t) {
    return new a2(t).parseInline(e);
  }
  parse(e) {
    this.renderer.parser = this;
    let t = "";
    for (let n = 0; n < e.length; n++) {
      let s = e[n];
      if (this.options.extensions?.renderers?.[s.type]) {
        let o = s, i = this.options.extensions.renderers[o.type].call({ parser: this }, o);
        if (i !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "checkbox", "html", "def", "paragraph", "text"].includes(o.type)) {
          t += i || "";
          continue;
        }
      }
      let r2 = s;
      switch (r2.type) {
        case "space": {
          t += this.renderer.space(r2);
          break;
        }
        case "hr": {
          t += this.renderer.hr(r2);
          break;
        }
        case "heading": {
          t += this.renderer.heading(r2);
          break;
        }
        case "code": {
          t += this.renderer.code(r2);
          break;
        }
        case "table": {
          t += this.renderer.table(r2);
          break;
        }
        case "blockquote": {
          t += this.renderer.blockquote(r2);
          break;
        }
        case "list": {
          t += this.renderer.list(r2);
          break;
        }
        case "checkbox": {
          t += this.renderer.checkbox(r2);
          break;
        }
        case "html": {
          t += this.renderer.html(r2);
          break;
        }
        case "def": {
          t += this.renderer.def(r2);
          break;
        }
        case "paragraph": {
          t += this.renderer.paragraph(r2);
          break;
        }
        case "text": {
          t += this.renderer.text(r2);
          break;
        }
        default: {
          let o = 'Token with "' + r2.type + '" type was not found.';
          if (this.options.silent) return console.error(o), "";
          throw new Error(o);
        }
      }
    }
    return t;
  }
  parseInline(e, t = this.renderer) {
    this.renderer.parser = this;
    let n = "";
    for (let s = 0; s < e.length; s++) {
      let r2 = e[s];
      if (this.options.extensions?.renderers?.[r2.type]) {
        let i = this.options.extensions.renderers[r2.type].call({ parser: this }, r2);
        if (i !== false || !["escape", "html", "link", "image", "checkbox", "strong", "em", "codespan", "br", "del", "text"].includes(r2.type)) {
          n += i || "";
          continue;
        }
      }
      let o = r2;
      switch (o.type) {
        case "escape": {
          n += t.text(o);
          break;
        }
        case "html": {
          n += t.html(o);
          break;
        }
        case "link": {
          n += t.link(o);
          break;
        }
        case "image": {
          n += t.image(o);
          break;
        }
        case "checkbox": {
          n += t.checkbox(o);
          break;
        }
        case "strong": {
          n += t.strong(o);
          break;
        }
        case "em": {
          n += t.em(o);
          break;
        }
        case "codespan": {
          n += t.codespan(o);
          break;
        }
        case "br": {
          n += t.br(o);
          break;
        }
        case "del": {
          n += t.del(o);
          break;
        }
        case "text": {
          n += t.text(o);
          break;
        }
        default: {
          let i = 'Token with "' + o.type + '" type was not found.';
          if (this.options.silent) return console.error(i), "";
          throw new Error(i);
        }
      }
    }
    return n;
  }
};
var A = class {
  options;
  block;
  constructor(e) {
    this.options = e || y;
  }
  static passThroughHooks = /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens", "emStrongMask"]);
  static passThroughHooksRespectAsync = /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens"]);
  preprocess(e) {
    return e;
  }
  postprocess(e) {
    return e;
  }
  processAllTokens(e) {
    return e;
  }
  emStrongMask(e) {
    return e;
  }
  provideLexer(e = this.block) {
    return e ? O.lex : O.lexInline;
  }
  provideParser(e = this.block) {
    return e ? w.parse : w.parseInline;
  }
};
function D(a3, e) {
  if (Array.isArray(e)) for (let t = 0; t < e.length; t++) a3.push(e[t]);
  else a3.push(e);
}
var J = class {
  defaults = v();
  options = this.setOptions;
  parse = this.parseMarkdown(true);
  parseInline = this.parseMarkdown(false);
  Parser = w;
  Renderer = L;
  TextRenderer = M;
  Lexer = O;
  Tokenizer = _;
  Hooks = A;
  constructor(...e) {
    this.use(...e);
  }
  walkTokens(e, t) {
    let n = [];
    for (let s of e) switch (D(n, t.call(this, s)), s.type) {
      case "table": {
        let r2 = s;
        for (let o of r2.header) D(n, this.walkTokens(o.tokens, t));
        for (let o of r2.rows) for (let i of o) D(n, this.walkTokens(i.tokens, t));
        break;
      }
      case "list": {
        let r2 = s;
        D(n, this.walkTokens(r2.items, t));
        break;
      }
      default: {
        let r2 = s;
        this.defaults.extensions?.childTokens?.[r2.type] ? this.defaults.extensions.childTokens[r2.type].forEach((o) => {
          let i = r2[o].flat(1 / 0);
          D(n, this.walkTokens(i, t));
        }) : r2.tokens && D(n, this.walkTokens(r2.tokens, t));
      }
    }
    return n;
  }
  use(...e) {
    let t = this.defaults.extensions || { renderers: {}, childTokens: {} };
    return e.forEach((n) => {
      let s = { ...n };
      if (s.async = this.defaults.async || s.async || false, n.extensions && (n.extensions.forEach((r2) => {
        if (!r2.name) throw new Error("extension name required");
        if ("renderer" in r2) {
          let o = t.renderers[r2.name];
          o ? t.renderers[r2.name] = function(...i) {
            let l = r2.renderer.apply(this, i);
            return l === false && (l = o.apply(this, i)), l;
          } : t.renderers[r2.name] = r2.renderer;
        }
        if ("tokenizer" in r2) {
          if (!r2.level || r2.level !== "block" && r2.level !== "inline") throw new Error("extension level must be 'block' or 'inline'");
          let o = t[r2.level];
          o ? o.unshift(r2.tokenizer) : t[r2.level] = [r2.tokenizer], r2.start && (r2.level === "block" ? t.startBlock ? t.startBlock.push(r2.start) : t.startBlock = [r2.start] : r2.level === "inline" && (t.startInline ? t.startInline.push(r2.start) : t.startInline = [r2.start]));
        }
        "childTokens" in r2 && r2.childTokens && (t.childTokens[r2.name] = r2.childTokens);
      }), s.extensions = t), n.renderer) {
        let r2 = this.defaults.renderer || new L(this.defaults);
        for (let o in n.renderer) {
          if (!(o in r2)) throw new Error(`renderer '${o}' does not exist`);
          if (["options", "parser"].includes(o)) continue;
          let i = o, l = n.renderer[i], u = r2[i];
          r2[i] = (...h) => {
            let p = l.apply(r2, h);
            return p === false && (p = u.apply(r2, h)), p || "";
          };
        }
        s.renderer = r2;
      }
      if (n.tokenizer) {
        let r2 = this.defaults.tokenizer || new _(this.defaults);
        for (let o in n.tokenizer) {
          if (!(o in r2)) throw new Error(`tokenizer '${o}' does not exist`);
          if (["options", "rules", "lexer"].includes(o)) continue;
          let i = o, l = n.tokenizer[i], u = r2[i];
          r2[i] = (...h) => {
            let p = l.apply(r2, h);
            return p === false && (p = u.apply(r2, h)), p;
          };
        }
        s.tokenizer = r2;
      }
      if (n.hooks) {
        let r2 = this.defaults.hooks || new A();
        for (let o in n.hooks) {
          if (!(o in r2)) throw new Error(`hook '${o}' does not exist`);
          if (["options", "block"].includes(o)) continue;
          let i = o, l = n.hooks[i], u = r2[i];
          A.passThroughHooks.has(o) ? r2[i] = (h) => {
            if (r2.options.async && A.passThroughHooksRespectAsync.has(o)) return (async () => {
              let d = await l.call(r2, h);
              return u.call(r2, d);
            })();
            let p = l.call(r2, h);
            return u.call(r2, p);
          } : r2[i] = (...h) => {
            if (r2.options.async) return (async () => {
              let d = await l.apply(r2, h);
              return d === false && (d = await u.apply(r2, h)), d;
            })();
            let p = l.apply(r2, h);
            return p === false && (p = u.apply(r2, h)), p;
          };
        }
        s.hooks = r2;
      }
      if (n.walkTokens) {
        let r2 = this.defaults.walkTokens, o = n.walkTokens;
        s.walkTokens = function(i) {
          let l = [];
          return l.push(o.call(this, i)), r2 && D(l, r2.call(this, i)), l;
        };
      }
      this.defaults = { ...this.defaults, ...s };
    }), this;
  }
  setOptions(e) {
    return this.defaults = { ...this.defaults, ...e }, this;
  }
  lexer(e, t) {
    return O.lex(e, t ?? this.defaults);
  }
  parser(e, t) {
    return w.parse(e, t ?? this.defaults);
  }
  parseMarkdown(e) {
    return (n, s) => {
      let r2 = { ...s }, o = { ...this.defaults, ...r2 }, i = this.onError(!!o.silent, !!o.async);
      if (this.defaults.async === true && r2.async === false) return i(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
      if (typeof n > "u" || n === null) return i(new Error("marked(): input parameter is undefined or null"));
      if (typeof n != "string") return i(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(n) + ", string expected"));
      if (o.hooks && (o.hooks.options = o, o.hooks.block = e), o.async) return (async () => {
        let l = o.hooks ? await o.hooks.preprocess(n) : n, h = await (o.hooks ? await o.hooks.provideLexer(e) : e ? O.lex : O.lexInline)(l, o), p = o.hooks ? await o.hooks.processAllTokens(h) : h;
        o.walkTokens && await Promise.all(this.walkTokens(p, o.walkTokens));
        let g = await (o.hooks ? await o.hooks.provideParser(e) : e ? w.parse : w.parseInline)(p, o);
        return o.hooks ? await o.hooks.postprocess(g) : g;
      })().catch(i);
      try {
        o.hooks && (n = o.hooks.preprocess(n));
        let u = (o.hooks ? o.hooks.provideLexer(e) : e ? O.lex : O.lexInline)(n, o);
        o.hooks && (u = o.hooks.processAllTokens(u)), o.walkTokens && this.walkTokens(u, o.walkTokens);
        let p = (o.hooks ? o.hooks.provideParser(e) : e ? w.parse : w.parseInline)(u, o);
        return o.hooks && (p = o.hooks.postprocess(p)), p;
      } catch (l) {
        return i(l);
      }
    };
  }
  onError(e, t) {
    return (n) => {
      if (n.message += `
Please report this to https://github.com/markedjs/marked.`, e) {
        let s = "<p>An error occurred:</p><pre>" + P(n.message + "", true) + "</pre>";
        return t ? Promise.resolve(s) : s;
      }
      if (t) return Promise.reject(n);
      throw n;
    };
  }
};
var q = new J();
function m(a3, e) {
  return q.parse(a3, e);
}
m.options = m.setOptions = function(a3) {
  return q.setOptions(a3), m.defaults = q.defaults, ee(m.defaults), m;
};
m.getDefaults = v;
m.defaults = y;
function zt(...a3) {
  return q.use(...a3), m.defaults = q.defaults, ee(m.defaults), m;
}
m.use = zt;
m.walkTokens = function(a3, e) {
  return q.walkTokens(a3, e);
};
m.parseInline = q.parseInline;
m.Parser = w;
m.parser = w.parse;
m.Renderer = L;
m.TextRenderer = M;
m.Lexer = O;
m.lexer = O.lex;
m.Tokenizer = _;
m.Hooks = A;
m.parse = m;
var Tn = m.options;
var On = m.setOptions;
var wn = m.walkTokens;
var Pn = m.parseInline;
var Sn = w.parse;
var _n = O.lex;

// plugins/ai-review/src/markdown.ts
var ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " "
};
var unescape = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (m2) => ENTITIES[m2] ?? m2);
function inlines(tokens, style = {}) {
  const out = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case "strong":
        out.push(...inlines(t.tokens, { ...style, bold: true }));
        break;
      case "em":
        out.push(...inlines(t.tokens, { ...style, italic: true }));
        break;
      case "del":
        out.push(...inlines(t.tokens, { ...style, strike: true }));
        break;
      case "link":
        out.push(...inlines(t.tokens, { ...style, href: t.href }));
        break;
      case "codespan":
        out.push({ ...style, code: true, text: unescape(t.text) });
        break;
      case "br":
        out.push({ text: "", br: true });
        break;
      case "checkbox":
        break;
      case "image":
        out.push({ ...style, text: t.text });
        break;
      default: {
        const sub = t.tokens;
        if (sub?.length) out.push(...inlines(sub, style));
        else {
          const text = unescape(t.text ?? t.raw ?? "");
          if (text) out.push({ ...style, text });
        }
      }
    }
  }
  return out;
}
function blocks(tokens) {
  const out = [];
  for (const t of tokens) {
    switch (t.type) {
      case "space":
      // 紧凑写法的任务列表里勾选框是列表项下的块级 token（松散写法时在段落行内），
      // 两处都不出，勾没勾记在 ListItem.checked 上
      case "checkbox":
        break;
      case "heading": {
        const h = t;
        out.push({ type: "heading", level: h.depth, inlines: inlines(h.tokens) });
        break;
      }
      case "paragraph":
      case "text":
        out.push({ type: "paragraph", inlines: inlines(t.tokens ?? [t]) });
        break;
      case "list": {
        const l = t;
        out.push({
          type: "list",
          ordered: l.ordered,
          start: typeof l.start === "number" ? l.start : 1,
          items: l.items.map((item) => ({
            checked: item.task ? item.checked === true : null,
            blocks: blocks(item.tokens)
          }))
        });
        break;
      }
      case "table": {
        const tb = t;
        out.push({
          type: "table",
          head: tb.header.map((c2) => inlines(c2.tokens)),
          rows: tb.rows.map((r2) => r2.map((c2) => inlines(c2.tokens)))
        });
        break;
      }
      case "blockquote":
        out.push({ type: "quote", blocks: blocks(t.tokens) });
        break;
      case "code":
        out.push({ type: "code", text: t.text });
        break;
      case "hr":
        out.push({ type: "rule" });
        break;
      default: {
        const raw = (t.raw ?? "").trim();
        if (raw) out.push({ type: "paragraph", inlines: [{ text: raw }] });
      }
    }
  }
  return out;
}
function parseMarkdown(md) {
  return blocks(m.lexer(md, { gfm: true }));
}

// sdk/jsx-shim.ts
function jsx(type, props, key) {
  const p = key === void 0 ? props : { ...props, key };
  return react_shim_default.createElement(type, p);
}
var jsxs = jsx;
var Fragment2 = /* @__PURE__ */ Symbol.for("react.fragment");

// plugins/ai-review/src/MarkdownView.tsx
function Inlines({ list }) {
  return /* @__PURE__ */ jsx(Fragment2, { children: list.map((i, k) => {
    if (i.br) return /* @__PURE__ */ jsx("br", {}, k);
    let node = i.text;
    if (i.code) {
      node = /* @__PURE__ */ jsx("code", { className: "rounded bg-[var(--surface-alt)] px-1 py-px font-mono text-[0.92em]", children: node });
    }
    if (i.bold) node = /* @__PURE__ */ jsx("strong", { className: "font-semibold text-[var(--text)]", children: node });
    if (i.italic) node = /* @__PURE__ */ jsx("em", { children: node });
    if (i.strike) node = /* @__PURE__ */ jsx("del", { children: node });
    if (i.href) node = /* @__PURE__ */ jsx("span", { className: "underline decoration-dotted", title: i.href, children: node });
    return /* @__PURE__ */ jsx(Fragment, { children: node }, k);
  }) });
}
var HEADING = {
  1: "mt-0 mb-3 text-xl font-semibold text-[var(--text)]",
  2: "mt-8 mb-3 border-b border-[var(--rule)] pb-1.5 text-base font-semibold text-[var(--text)]",
  3: "mt-6 mb-2 text-sm font-semibold text-[var(--text)]",
  4: "mt-4 mb-1.5 text-[13px] font-semibold text-[var(--text)]"
};
function Blocks({ list }) {
  return /* @__PURE__ */ jsx(Fragment2, { children: list.map((b, k) => {
    switch (b.type) {
      case "heading": {
        const Tag = `h${Math.min(b.level, 6)}`;
        return /* @__PURE__ */ jsx(Tag, { className: HEADING[b.level] ?? HEADING[4], children: /* @__PURE__ */ jsx(Inlines, { list: b.inlines }) }, k);
      }
      case "paragraph":
        return /* @__PURE__ */ jsx("p", { className: "my-2 leading-relaxed", children: /* @__PURE__ */ jsx(Inlines, { list: b.inlines }) }, k);
      case "list": {
        const Tag = b.ordered ? "ol" : "ul";
        const plain = b.items.every((i) => i.checked === null);
        return /* @__PURE__ */ jsx(
          Tag,
          {
            start: b.ordered ? b.start : void 0,
            className: `my-2 space-y-1 ${plain ? `pl-5 ${b.ordered ? "list-decimal" : "list-disc"}` : "list-none pl-0"}`,
            children: b.items.map((item, i) => /* @__PURE__ */ jsxs("li", { className: `leading-relaxed ${item.checked === null ? "" : "flex gap-2"}`, children: [
              item.checked !== null && /* @__PURE__ */ jsx(
                "span",
                {
                  "aria-hidden": true,
                  className: "mt-[3px] grid size-3.5 shrink-0 place-items-center rounded-[3px] border border-[var(--text-dim)] text-[9px] leading-none",
                  children: item.checked ? "✓" : ""
                }
              ),
              /* @__PURE__ */ jsx("div", { className: "min-w-0 flex-1 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0", children: /* @__PURE__ */ jsx(Blocks, { list: item.blocks }) })
            ] }, i))
          },
          k
        );
      }
      case "table":
        return /* @__PURE__ */ jsx("div", { className: "my-3 overflow-x-auto", children: /* @__PURE__ */ jsxs("table", { className: "w-full border-collapse text-xs", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsx("tr", { children: b.head.map((c2, i) => /* @__PURE__ */ jsx(
            "th",
            {
              className: "border border-[var(--rule)] bg-[var(--surface-alt)] px-2 py-1.5 text-left font-medium text-[var(--text)]",
              children: /* @__PURE__ */ jsx(Inlines, { list: c2 })
            },
            i
          )) }) }),
          /* @__PURE__ */ jsx("tbody", { children: b.rows.map((r2, i) => /* @__PURE__ */ jsx("tr", { children: r2.map((c2, j) => /* @__PURE__ */ jsx("td", { className: "border border-[var(--rule)] px-2 py-1.5 align-top", children: /* @__PURE__ */ jsx(Inlines, { list: c2 }) }, j)) }, i)) })
        ] }) }, k);
      case "quote":
        return /* @__PURE__ */ jsx(
          "blockquote",
          {
            className: "my-3 border-l-2 border-[var(--rule)] pl-3 text-xs text-[var(--text-dim)]",
            children: /* @__PURE__ */ jsx(Blocks, { list: b.blocks })
          },
          k
        );
      case "code":
        return /* @__PURE__ */ jsx(
          "pre",
          {
            className: "my-3 overflow-x-auto rounded-lg bg-[var(--surface-alt)] p-3 font-mono text-xs leading-relaxed",
            children: b.text
          },
          k
        );
      case "rule":
        return /* @__PURE__ */ jsx("hr", { className: "my-6 border-[var(--rule)]" }, k);
    }
  }) });
}
function Markdown({ source }) {
  const tree = useMemo(() => parseMarkdown(source), [source]);
  return (
    // 全局样式在 `*` 上关掉了选中，不继承；但文档要能被复制，所以逐个元素打开
    /* @__PURE__ */ jsx("div", { className: "text-[13px] text-[var(--text)] select-text [&_*]:select-text", children: /* @__PURE__ */ jsx(Blocks, { list: tree }) })
  );
}

// plugins/ai-review/src/ui.tsx
function Popover({
  anchor,
  open,
  onClose,
  width,
  children
}) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r2 = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r2.right - width, window.innerWidth - width - 8));
    setPos({ left, top: r2.bottom + 6 });
  }, [open, anchor, width]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      const t = e.target;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, anchor, onClose]);
  if (!open || !pos) return null;
  return /* @__PURE__ */ jsx(
    "div",
    {
      ref,
      role: "dialog",
      className: "fixed z-50 rounded-xl border border-[var(--rule)] bg-[var(--surface)] py-1 shadow-xl",
      style: { left: pos.left, top: pos.top, width },
      children
    }
  );
}
function ExportButton({ label, title, formats }) {
  const [anchor, setAnchor] = useState(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState(null);
  const run = async (f) => {
    setOpen(false);
    setMsg(null);
    try {
      const { path } = await f.run();
      if (path) setMsg({ text: `已存到 ${path}`, error: false });
    } catch (e) {
      setMsg({ text: `导出失败：${e?.message ?? e}`, error: true });
    }
  };
  return /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
    msg && /* @__PURE__ */ jsx(
      "span",
      {
        className: `max-w-[18rem] truncate text-[10px] ${msg.error ? "text-[var(--danger)]" : "text-[var(--text-dim)]"}`,
        title: msg.text,
        children: msg.text
      }
    ),
    /* @__PURE__ */ jsxs(
      "button",
      {
        ref: setAnchor,
        title,
        onClick: () => setOpen((v2) => !v2),
        className: "rounded-lg border border-[var(--rule)] px-3 py-1.5 text-xs text-[var(--text-dim)] transition-colors hover:text-[var(--text)]",
        children: [
          label,
          " ▾"
        ]
      }
    ),
    /* @__PURE__ */ jsx(Popover, { anchor, open, onClose: () => setOpen(false), width: 220, children: formats.map((f) => /* @__PURE__ */ jsxs(
      "button",
      {
        onClick: () => void run(f),
        className: "block w-full px-3 py-1.5 text-left transition-colors hover:bg-[var(--row-hover)]",
        children: [
          /* @__PURE__ */ jsx("span", { className: "block text-xs text-[var(--text)]", children: f.label }),
          f.hint && /* @__PURE__ */ jsx("span", { className: "block text-[10px] text-[var(--text-dim)]", children: f.hint })
        ]
      },
      f.label
    )) })
  ] });
}
function useProject() {
  const key = useSyncExternalStore(
    (fn) => host().data.tasks.subscribe(fn),
    () => {
      const p = host().data.project();
      return p ? `${p.id}\0${p.name}\0${host().data.tasks.list().length}` : "";
    }
  );
  return useMemo(() => {
    if (!key) return null;
    const [id, name, count] = key.split("\0");
    return { id: Number(id), name, taskCount: Number(count) };
  }, [key]);
}

// plugins/ai-review/src/View.tsx
var STAGE_LABEL = {
  ask1: "待出题",
  answer1: "答题中",
  ask2: "待追问",
  answer2: "答题中",
  write: "待生成",
  done: "已完成"
};
var dateOf = (unix) => {
  const d = new Date(unix * 1e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
var PRIMARY = "rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-40";
var GHOST = "rounded-lg border border-[var(--rule)] px-3 py-1.5 text-xs text-[var(--text-dim)] transition-colors hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-40";
var FIELD = "w-full rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]";
function AiReviewView() {
  const project = useProject();
  const reviews = useAiReviewStore((s) => s.reviews);
  const selected = useAiReviewStore((s) => s.selected);
  const loading = useAiReviewStore((s) => s.loading);
  const running = useAiReviewStore((s) => s.running);
  const load = useAiReviewStore((s) => s.load);
  const select = useAiReviewStore((s) => s.select);
  const projectId = project?.id ?? null;
  useEffect(() => {
    if (projectId != null) void load(projectId);
  }, [projectId, load]);
  if (!project) return null;
  const current2 = typeof selected === "number" ? reviews.find((r2) => r2.id === selected) : void 0;
  return /* @__PURE__ */ jsxs("div", { className: "flex min-h-0 flex-1", children: [
    /* @__PURE__ */ jsxs("aside", { className: "flex w-56 shrink-0 flex-col border-r border-[var(--rule)]", children: [
      /* @__PURE__ */ jsx("div", { className: "p-3", children: /* @__PURE__ */ jsx(
        "button",
        {
          onClick: () => select("new"),
          className: `w-full rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${selected === "new" ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--rule)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"}`,
          children: "+ 新的复盘"
        }
      ) }),
      /* @__PURE__ */ jsxs("div", { className: "min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3", children: [
        reviews.map((r2) => /* @__PURE__ */ jsxs(
          "button",
          {
            onClick: () => select(r2.id),
            className: `block w-full rounded-lg px-2.5 py-2 text-left transition-colors ${selected === r2.id ? "bg-[var(--surface-alt)]" : "hover:bg-[var(--row-hover)]"}`,
            children: [
              /* @__PURE__ */ jsx("div", { className: "truncate text-xs font-medium text-[var(--text)]", children: r2.title }),
              /* @__PURE__ */ jsxs("div", { className: "mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-dim)]", children: [
                /* @__PURE__ */ jsx("span", { children: dateOf(r2.createdAt) }),
                /* @__PURE__ */ jsx("span", { children: "·" }),
                /* @__PURE__ */ jsx("span", { style: r2.stage === "done" ? void 0 : { color: "var(--accent)" }, children: running[r2.id] ? "生成中…" : STAGE_LABEL[r2.stage] })
              ] })
            ]
          },
          r2.id
        )),
        !loading && reviews.length === 0 && /* @__PURE__ */ jsx("div", { className: "px-2.5 py-2 text-[10px] leading-relaxed text-[var(--text-dim)]", children: "还没有复盘。阶段复盘和结项复盘可以各做一份，互不覆盖。" })
      ] })
    ] }),
    /* @__PURE__ */ jsx("main", { className: "min-h-0 min-w-0 flex-1 overflow-y-auto", children: /* @__PURE__ */ jsx("div", { className: "mx-auto max-w-[820px] p-6", children: current2 ? (
      // key：换一份复盘时把答到第几题、编辑框里的草稿这些本地状态一起换掉
      /* @__PURE__ */ jsx(ReviewPane, { review: current2, projectName: project.name }, current2.id)
    ) : selected === "new" ? /* @__PURE__ */ jsx(BackgroundForm, { projectId: project.id, projectName: project.name }) : null }) })
  ] });
}
function BackgroundForm({ projectId, projectName }) {
  const reviews = useAiReviewStore((s) => s.reviews);
  const available = useAiReviewStore((s) => s.available);
  const start = useAiReviewStore((s) => s.start);
  const taskCount = useProject()?.taskCount ?? 0;
  const [bg, setBg] = useState(() => ({
    ...EMPTY_BACKGROUND,
    goal: reviews[0]?.background.goal ?? ""
  }));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const defaultTitle = `${REVIEW_KIND_LABEL[bg.kind]} ${dateOf(Date.now() / 1e3)}`;
  const set = (change) => setBg((b) => ({ ...b, ...change }));
  if (taskCount === 0) {
    return /* @__PURE__ */ jsx("div", { className: "grid place-items-center py-24 text-sm text-[var(--text-dim)]", children: "还没有任务，复盘无从谈起" });
  }
  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const snapshot = await host().data.projectSnapshot();
      if (!snapshot) throw new Error("没有打开项目");
      await start(projectId, title.trim() || defaultTitle, bg, snapshot);
    } catch (e) {
      setError(String(e?.message ?? e));
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs("div", { className: "space-y-5", children: [
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("h2", { className: "text-lg font-semibold text-[var(--text)]", children: "AI 复盘" }),
      /* @__PURE__ */ jsx("p", { className: "mt-1 text-xs leading-relaxed text-[var(--text-dim)]", children: "Claude 读完项目的排期、受阻、风险和记录后问你 10 道题，再写成一份复盘文档。" })
    ] }),
    available === false && /* @__PURE__ */ jsxs(Notice, { tone: "warn", children: [
      "没有找到 ",
      /* @__PURE__ */ jsx("code", { children: "claude" }),
      "。安装并登录 Claude Code 后重新打开这个视图。已有的复盘仍可查看和导出。"
    ] }),
    /* @__PURE__ */ jsxs(Field, { label: "复盘类型", children: [
      /* @__PURE__ */ jsx("div", { className: "inline-flex gap-1 rounded-full bg-[var(--surface-alt)] p-1", children: ["final", "stage"].map((k) => /* @__PURE__ */ jsx(
        "button",
        {
          onClick: () => set({ kind: k }),
          className: `rounded-[var(--r-m)] px-3 py-1 text-xs transition-colors ${bg.kind === k ? "bg-[var(--surface)] font-medium text-[var(--text)] shadow-sm" : "text-[var(--text-dim)] hover:text-[var(--text)]"}`,
          children: REVIEW_KIND_LABEL[k]
        },
        k
      )) }),
      /* @__PURE__ */ jsx(Hint, { children: bg.kind === "stage" ? "项目还在进行：没做完的任务不算失败，文档会侧重下一阶段怎么调整。" : "项目已经结束：文档会侧重目标达成了多少、哪些经验能带到下一个项目。" })
    ] }),
    /* @__PURE__ */ jsxs(Field, { label: "项目目标与成功标准", required: true, children: [
      /* @__PURE__ */ jsx(
        "textarea",
        {
          value: bg.goal,
          onChange: (e) => set({ goal: e.target.value }),
          rows: 3,
          placeholder: "这个项目原本要达成什么？怎样算成功？例：9 月底前新产线投产，良率不低于 95%，预算不超 300 万。",
          className: FIELD
        }
      ),
      /* @__PURE__ */ jsx(Hint, { children: "排期数据里没有「目标」，这一项只有你知道。复盘的第一章就是拿结果对照它。" })
    ] }),
    /* @__PURE__ */ jsx(Field, { label: "实际结果", children: /* @__PURE__ */ jsx(
      "textarea",
      {
        value: bg.outcome,
        onChange: (e) => set({ outcome: e.target.value }),
        rows: 3,
        placeholder: "到现在为止实际达成了什么？例：10 月 12 日投产，晚了两周；良率 93%；预算持平。",
        className: FIELD
      }
    ) }),
    /* @__PURE__ */ jsx(Field, { label: "补充说明", children: /* @__PURE__ */ jsx(
      "textarea",
      {
        value: bg.extra,
        onChange: (e) => set({ extra: e.target.value }),
        rows: 2,
        placeholder: "可选。想重点聊哪一段、有什么背景是数据里看不出来的。",
        className: FIELD
      }
    ) }),
    /* @__PURE__ */ jsx(Field, { label: "标题", children: /* @__PURE__ */ jsx(
      "input",
      {
        value: title,
        onChange: (e) => setTitle(e.target.value),
        placeholder: defaultTitle,
        className: FIELD
      }
    ) }),
    error && /* @__PURE__ */ jsx(Notice, { tone: "error", children: error }),
    /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3", children: [
      /* @__PURE__ */ jsx(
        "button",
        {
          onClick: () => void begin(),
          disabled: busy || available === false || bg.goal.trim() === "",
          className: PRIMARY,
          children: busy ? "正在准备…" : "开始复盘"
        }
      ),
      /* @__PURE__ */ jsx("span", { className: "text-[10px] leading-relaxed text-[var(--text-dim)]", children: "项目数据（任务名、负责人、记录内容）会经由本机登录的 Claude Code 发送给 Anthropic， 用于出题和撰写文档。" })
    ] })
  ] });
}
function ReviewPane({ review, projectName }) {
  const run = useAiReviewStore((s) => s.running[review.id]);
  const error = useAiReviewStore((s) => s.errors[review.id]);
  const advance = useAiReviewStore((s) => s.advance);
  const available = useAiReviewStore((s) => s.available);
  const omitted = omittedNote(review.snapshot);
  const waiting = review.stage === "ask1" || review.stage === "ask2" || review.stage === "write";
  return /* @__PURE__ */ jsxs("div", { className: "space-y-5", children: [
    /* @__PURE__ */ jsx(PaneHeader, { review }),
    omitted && review.stage !== "done" && /* @__PURE__ */ jsxs(Notice, { tone: "info", children: [
      "这个项目的记录比较多，分析时只带入了最重要的部分（未带入：",
      omitted,
      "）。 汇总数字仍按全量计算。"
    ] }),
    error && /* @__PURE__ */ jsx(Notice, { tone: "error", children: error }),
    run ? /* @__PURE__ */ jsx(RunningPane, { id: review.id, run }) : waiting ? (
      // 调用失败、被取消，或者上次关应用时正跑到一半：都停在这里，原地再来一次
      /* @__PURE__ */ jsxs("div", { className: "rounded-xl border border-dashed border-[var(--rule)] px-4 py-8 text-center", children: [
        /* @__PURE__ */ jsxs("div", { className: "text-xs text-[var(--text-dim)]", children: [
          review.stage === "write" ? "题目已经答完，文档还没生成。" : "这一步还没完成。",
          "已经填写和回答的内容都保存着。"
        ] }),
        /* @__PURE__ */ jsx(
          "button",
          {
            onClick: () => void advance(review.id),
            disabled: available === false,
            className: `${PRIMARY} mt-3`,
            children: review.stage === "write" ? "生成文档" : review.stage === "ask2" ? "继续：准备追问" : "继续：准备问题"
          }
        )
      ] })
    ) : review.stage === "done" ? /* @__PURE__ */ jsx(DocumentPane, { review, projectName }) : /* @__PURE__ */ jsx(QuestionPane, { review })
  ] });
}
function PaneHeader({ review }) {
  const rename = useAiReviewStore((s) => s.rename);
  const remove = useAiReviewStore((s) => s.remove);
  const [title, setTitle] = useState(review.title);
  const [confirming, setConfirming] = useState(false);
  return /* @__PURE__ */ jsxs("div", { className: "flex items-start gap-3", children: [
    /* @__PURE__ */ jsxs("div", { className: "min-w-0 flex-1", children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          value: title,
          onChange: (e) => setTitle(e.target.value),
          onBlur: () => {
            if (title.trim()) void rename(review.id, title);
            else setTitle(review.title);
          },
          onKeyDown: (e) => e.key === "Enter" && e.currentTarget.blur(),
          className: "w-full truncate bg-transparent text-lg font-semibold text-[var(--text)] outline-none"
        }
      ),
      /* @__PURE__ */ jsxs("div", { className: "mt-0.5 text-[10px] text-[var(--text-dim)]", children: [
        REVIEW_KIND_LABEL[review.background.kind],
        "，数据截至 ",
        review.snapshot.takenOn,
        "，共",
        " ",
        review.snapshot.summary.leafCount,
        " 条任务"
      ] })
    ] }),
    confirming ? /* @__PURE__ */ jsxs("div", { className: "flex shrink-0 items-center gap-1.5", children: [
      /* @__PURE__ */ jsx("span", { className: "text-[10px] text-[var(--text-dim)]", children: "问答和文档都会删掉" }),
      /* @__PURE__ */ jsx(
        "button",
        {
          onClick: () => void remove(review.id),
          className: "rounded-lg bg-[var(--danger)] px-2.5 py-1 text-[11px] font-medium text-white",
          children: "确认删除"
        }
      ),
      /* @__PURE__ */ jsx("button", { onClick: () => setConfirming(false), className: GHOST, children: "取消" })
    ] }) : /* @__PURE__ */ jsx("button", { onClick: () => setConfirming(true), className: `${GHOST} shrink-0`, children: "删除" })
  ] });
}
function RunningPane({ id, run }) {
  const cancel = useAiReviewStore((s) => s.cancel);
  const bottom = useRef(null);
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: "end" });
  }, [run.text]);
  return /* @__PURE__ */ jsxs("div", { children: [
    /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface-alt)] px-4 py-3", children: [
      /* @__PURE__ */ jsx("span", { className: "size-2 shrink-0 animate-pulse rounded-full bg-[var(--accent)]" }),
      /* @__PURE__ */ jsx("span", { className: "flex-1 text-xs text-[var(--text)]", children: run.label }),
      /* @__PURE__ */ jsx("span", { className: "text-[10px] text-[var(--text-dim)]", children: "可以先去别的视图，这里会继续" }),
      /* @__PURE__ */ jsx("button", { onClick: () => cancel(id), className: GHOST, children: "取消" })
    ] }),
    run.text && /* @__PURE__ */ jsxs("div", { className: "mt-5 opacity-80", children: [
      /* @__PURE__ */ jsx(Markdown, { source: maskPlaceholder(run.text) }),
      /* @__PURE__ */ jsx("div", { ref: bottom })
    ] })
  ] });
}
var EMPTY_ANSWER = { picked: [], text: "", skipped: false };
function QuestionPane({ review }) {
  const setAnswer = useAiReviewStore((s) => s.setAnswer);
  const submitRound = useAiReviewStore((s) => s.submitRound);
  const { round, total, offset } = progressOf(review, ROUND2_COUNT);
  const list = useMemo(() => questionsOf(review.questions, round), [review.questions, round]);
  const [index, setIndex] = useState(() => {
    const first = list.findIndex((q3) => !isAnswered(q3));
    return first < 0 ? Math.max(0, list.length - 1) : first;
  });
  const q2 = list[Math.min(index, list.length - 1)];
  const [draft, setDraft] = useState(q2?.answer?.text ?? "");
  useEffect(() => {
    setDraft(q2?.answer?.text ?? "");
  }, [q2?.id]);
  if (!q2) return null;
  const answer = q2.answer ?? EMPTY_ANSWER;
  const last = index >= list.length - 1;
  const number = offset + index + 1;
  const commit = (change) => setAnswer(review.id, q2.id, { ...answer, text: draft, skipped: false, ...change });
  const toggle = (i) => {
    const has = answer.picked.includes(i);
    const picked = q2.multi ? has ? answer.picked.filter((p) => p !== i) : [...answer.picked, i].sort((a3, b) => a3 - b) : has ? [] : [i];
    commit({ picked });
  };
  const saveDraft = () => {
    if (draft !== answer.text) commit({});
  };
  const go = (to) => {
    saveDraft();
    setIndex(Math.max(0, Math.min(list.length - 1, to)));
  };
  const next = () => {
    saveDraft();
    if (last) void submitRound(review.id);
    else setIndex(index + 1);
  };
  const skip = () => {
    setAnswer(review.id, q2.id, { picked: [], text: "", skipped: true });
    setDraft("");
    if (last) void submitRound(review.id);
    else setIndex(index + 1);
  };
  const hasContent = answer.picked.length > 0 || draft.trim() !== "";
  return /* @__PURE__ */ jsxs("div", { children: [
    /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3", children: [
      /* @__PURE__ */ jsxs("span", { className: "text-xs font-medium tabular-nums text-[var(--text)]", children: [
        number,
        " / ",
        total
      ] }),
      /* @__PURE__ */ jsx("div", { className: "h-1 flex-1 overflow-hidden rounded-[var(--r-m)] bg-[var(--surface-alt)]", children: /* @__PURE__ */ jsx(
        "div",
        {
          className: "h-full rounded-full bg-[var(--accent)] transition-[width] duration-300",
          style: { width: `${number / total * 100}%` }
        }
      ) }),
      /* @__PURE__ */ jsxs("span", { className: "text-[10px] text-[var(--text-dim)]", children: [
        round === 1 ? "首轮" : "追问",
        "：",
        q2.topic
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "mt-6", children: [
      /* @__PURE__ */ jsx("h3", { className: "text-base leading-snug font-semibold text-[var(--text)] select-text", children: q2.title }),
      q2.why && /* @__PURE__ */ jsx("p", { className: "mt-1.5 text-xs leading-relaxed text-[var(--text-dim)] select-text", children: q2.why }),
      /* @__PURE__ */ jsxs("div", { className: "mt-1 text-[10px] text-[var(--text-dim)]", children: [
        q2.multi ? "可多选" : "单选",
        "，也可以不选、直接在下面写"
      ] })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "mt-4 space-y-2", children: q2.options.map((opt, i) => {
      const on = answer.picked.includes(i);
      return /* @__PURE__ */ jsxs(
        "button",
        {
          onClick: () => toggle(i),
          "aria-pressed": on,
          className: "flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
          style: on ? {
            borderColor: "var(--accent)",
            background: "color-mix(in srgb, var(--accent) 8%, transparent)"
          } : { borderColor: "var(--rule)" },
          children: [
            /* @__PURE__ */ jsx(
              "span",
              {
                className: `mt-[3px] grid size-3.5 shrink-0 place-items-center border text-[9px] leading-none text-white ${q2.multi ? "rounded-[3px]" : "rounded-full"}`,
                style: on ? { borderColor: "var(--accent)", background: "var(--accent)" } : { borderColor: "var(--text-dim)" },
                children: on ? "✓" : ""
              }
            ),
            /* @__PURE__ */ jsx("span", { className: "text-[13px] leading-relaxed text-[var(--text)]", children: opt })
          ]
        },
        i
      );
    }) }),
    /* @__PURE__ */ jsx(
      "textarea",
      {
        value: draft,
        onChange: (e) => setDraft(e.target.value),
        onBlur: saveDraft,
        rows: 3,
        placeholder: answer.picked.length > 0 ? "补充一句：具体是什么情况、有什么前提（可选）" : "都不准确？直接写你的答案",
        className: `${FIELD} mt-3`
      }
    ),
    /* @__PURE__ */ jsxs("div", { className: "mt-4 flex items-center gap-2", children: [
      /* @__PURE__ */ jsx("button", { onClick: () => go(index - 1), disabled: index === 0, className: GHOST, children: "上一题" }),
      /* @__PURE__ */ jsx("button", { onClick: skip, className: GHOST, title: "文档里会如实写成「未回答」，不会替你编", children: "跳过" }),
      /* @__PURE__ */ jsx("span", { className: "flex-1" }),
      answer.skipped && !hasContent && /* @__PURE__ */ jsx("span", { className: "text-[10px] text-[var(--text-dim)]", children: "这题已跳过" }),
      /* @__PURE__ */ jsx("button", { onClick: next, disabled: !hasContent && !answer.skipped, className: PRIMARY, children: !last ? "下一题" : round === 1 ? "提交，看追问" : "提交，生成文档" })
    ] })
  ] });
}
function DocumentPane({ review, projectName }) {
  const saveDocument = useAiReviewStore((s) => s.saveDocument);
  const regenerate = useAiReviewStore((s) => s.regenerate);
  const available = useAiReviewStore((s) => s.available);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(review.document);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenAnchor, setRegenAnchor] = useState(null);
  const [instruction, setInstruction] = useState("");
  useEffect(() => {
    setDraft(review.document);
  }, [review.document]);
  const dirty = draft !== review.document;
  const finishEdit = () => {
    void saveDocument(review.id, draft);
    setEditing(false);
  };
  const exportAs = (format) => () => host().export.document({ format, title: review.title, markdown: editing ? draft : review.document });
  return /* @__PURE__ */ jsxs("div", { children: [
    /* @__PURE__ */ jsxs("div", { className: "sticky top-0 z-10 -mx-6 flex items-center gap-2 border-b border-[var(--rule)] bg-[var(--surface)] px-6 py-2", children: [
      editing ? /* @__PURE__ */ jsxs(Fragment2, { children: [
        /* @__PURE__ */ jsx("button", { onClick: finishEdit, className: PRIMARY, children: "完成编辑" }),
        /* @__PURE__ */ jsx("span", { className: "text-[10px] text-[var(--text-dim)]", children: dirty ? "有未保存的修改，离开输入框或点「完成编辑」时保存" : "Markdown 源码，改完即存" })
      ] }) : /* @__PURE__ */ jsxs(Fragment2, { children: [
        /* @__PURE__ */ jsx("button", { onClick: () => setEditing(true), className: GHOST, children: "编辑" }),
        /* @__PURE__ */ jsx(
          "button",
          {
            ref: setRegenAnchor,
            onClick: () => setRegenOpen((v2) => !v2),
            disabled: available === false,
            className: GHOST,
            children: "重新生成"
          }
        )
      ] }),
      /* @__PURE__ */ jsx("span", { className: "flex-1" }),
      /* @__PURE__ */ jsx(
        ExportButton,
        {
          label: "下载",
          title: "把这份复盘文档存到本地",
          formats: [
            { label: "Word 文档 (.docx)", hint: "发给别人、打印", run: exportAs("docx") },
            { label: "Markdown (.md)", hint: "放进知识库、继续编辑", run: exportAs("md") }
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsx(Popover, { anchor: regenAnchor, open: regenOpen, onClose: () => setRegenOpen(false), width: 320, children: /* @__PURE__ */ jsxs("div", { className: "space-y-2 p-3", children: [
      /* @__PURE__ */ jsx("div", { className: "text-xs font-medium text-[var(--text)]", children: "用同一批回答重写整份文档" }),
      /* @__PURE__ */ jsx(
        "textarea",
        {
          value: instruction,
          onChange: (e) => setInstruction(e.target.value),
          rows: 3,
          autoFocus: true,
          placeholder: "可选：对这一版有什么要求？例：失败归因写短一点；SOP 部分再具体些。",
          className: FIELD
        }
      ),
      /* @__PURE__ */ jsx("div", { className: "text-[10px] leading-relaxed text-[var(--danger)]", children: "会覆盖现在这份文档，包括你手动改过的地方。要留底请先下载。" }),
      /* @__PURE__ */ jsxs("div", { className: "flex justify-end gap-2", children: [
        /* @__PURE__ */ jsx("button", { onClick: () => setRegenOpen(false), className: GHOST, children: "取消" }),
        /* @__PURE__ */ jsx(
          "button",
          {
            onClick: () => {
              setRegenOpen(false);
              void regenerate(review.id, instruction);
              setInstruction("");
            },
            className: PRIMARY,
            children: "重新生成"
          }
        )
      ] })
    ] }) }),
    /* @__PURE__ */ jsx("div", { className: "pt-5", children: editing ? /* @__PURE__ */ jsx(
      "textarea",
      {
        value: draft,
        onChange: (e) => setDraft(e.target.value),
        onBlur: () => void saveDocument(review.id, draft),
        spellCheck: false,
        className: `${FIELD} min-h-[60vh] resize-y font-mono text-xs`
      }
    ) : /* @__PURE__ */ jsx(Markdown, { source: review.document }) })
  ] });
}
function Field({ label, required, children }) {
  return /* @__PURE__ */ jsxs("div", { children: [
    /* @__PURE__ */ jsxs("div", { className: "mb-1.5 text-xs font-medium text-[var(--text)]", children: [
      label,
      required && /* @__PURE__ */ jsx("span", { className: "ml-1 text-[var(--danger)]", children: "*" })
    ] }),
    children
  ] });
}
var Hint = ({ children }) => /* @__PURE__ */ jsx("div", { className: "mt-1.5 text-[10px] leading-relaxed text-[var(--text-dim)]", children });
function Notice({ tone, children }) {
  const color = tone === "error" ? "var(--danger)" : tone === "warn" ? "#f59e0b" : "var(--text-dim)";
  return /* @__PURE__ */ jsx(
    "div",
    {
      className: "rounded-lg border px-3 py-2 text-xs leading-relaxed select-text",
      style: {
        borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
        background: `color-mix(in srgb, ${color} 7%, transparent)`,
        color: tone === "info" ? "var(--text-dim)" : color
      },
      children
    }
  );
}

// plugins/ai-review/src/index.tsx
function onload(api) {
  bindReact(api.react);
  setApi(api);
  api.views.register(
    {
      type: "ai-review.view",
      label: "AI 复盘",
      hint: "Claude 问十道题，写出根因分析和可沉淀的 SOP、避坑清单"
    },
    AiReviewView
  );
}
function onunload() {
  useAiReviewStore.setState({ projectId: null, reviews: [], running: {}, errors: {}, selected: null });
  setApi(null);
}
export {
  onload,
  onunload
};
