/**
 * 故障树分析插件：事项作顶事件，一层层往下拆原因，按「任一即可 / 需同时发生」推出因果链与可能的原因组合。
 * 数据里的 gate（or / and）就是这个逻辑；界面上不出现「或门 / 与门」这类术语和符号。
 * 数据在 data/trees.json（按项目分开，卸载不删）；停用前未落盘的改动在 onunload 写入。
 * 树引用事项用 noteId，改分拣类型后仍认得。单文件无 import，React 用 api.react。
 */

/* ---------------- 数据 ---------------- */

export const STORE_FILE = "trees.json";

export const KIND_LABELS = {
  top: "顶事件",
  intermediate: "中间事件",
  basic: "末端事件",
  undeveloped: "暂不细查",
};
/** 下层原因怎样导致上层：or 任一个就够，and 要全部一起 */
export const GATE_LABELS = { or: "任一即可", and: "需同时发生" };
export const STATUS_LABELS = { open: "待验证", confirmed: "已确认", ruled: "已排除" };
export const ROLE_LABELS = { phenomenon: "现象", cause: "原因", action: "对策" };
export const ACTION_LABELS = { todo: "待做", doing: "进行中", done: "已完成", ineffective: "无效" };

/** 角色。老数据没有 role：顶事件当现象，其余当原因 */
export const roleOf = (n) => n.role ?? (n.kind === "top" ? "phenomenon" : "cause");
export const isAction = (n) => roleOf(n) === "action";
/** 结构上的叶子（基本 / 未展开）。对策不算 */
export const isLeaf = (n) => !isAction(n) && (n.kind === "basic" || n.kind === "undeveloped");
/** 参与推导的子事件 —— 去掉对策 */
export const causeKids = (tree, n) => n.children.filter((c) => tree.nodes[c] && !isAction(tree.nodes[c]));

export function emptyStore() {
  return { version: 1, trees: [] };
}

export function parseStore(text) {
  if (!text) return emptyStore();
  try {
    const s = JSON.parse(text);
    if (s && Array.isArray(s.trees)) return s;
  } catch {
    /* 坏文件当空的，别让页面打不开 */
  }
  return emptyStore();
}

/** 认一条事项：有 noteId 用 note:<id>，分拣改类型也认得出来 */
export const itemRef = (item) => (item.noteId != null ? `note:${item.noteId}` : item.key);

const node = (id, over = {}) => ({
  id,
  label: "",
  kind: "basic",
  gate: "or",
  status: "open",
  note: "",
  children: [],
  itemRef: null,
  /** 事件日期 YYYY-MM-DD：从事项来的取记录日，手写的取加入那天 */
  at: null,
  ...over,
});

/** 本地时区的 YYYY-MM-DD（日期框、筛选都按它） */
export function localDay(d = new Date()) {
  if (Number.isNaN(d.getTime())) return "";
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 老数据没有 at，退回到建树那天 */
export const nodeDay = (tree, n) => n.at || localDay(new Date(tree.createdAt));

export function newTree({ id, projectId, label = "", ref = null, at = null, now }) {
  return {
    id,
    projectId,
    createdAt: now,
    updatedAt: now,
    seq: 1,
    root: "n1",
    nodes: { n1: node("n1", { label, kind: "top", itemRef: ref, at }) },
  };
}

export const treeTitle = (tree) => tree.nodes[tree.root]?.label || "未命名的顶事件";

export function parentOf(tree, id) {
  for (const n of Object.values(tree.nodes)) if (n.children.includes(id)) return n;
  return null;
}

const withNodes = (tree, nodes, extra = {}) => ({ ...tree, ...extra, nodes });

/** 加子事件，返回 { tree, id }。叶子被加子事件后变中间事件 */
export function addChild(tree, parentId, init = {}, index = null) {
  const parent = tree.nodes[parentId];
  // 对策下面不再挂东西
  if (!parent || isAction(parent)) return { tree, id: null };
  const action = init.role === "action";
  const seq = tree.seq + 1;
  const id = `n${seq}`;
  const children = [...parent.children];
  children.splice(index ?? children.length, 0, id);
  const nextParent = {
    ...parent,
    children,
    // 挂对策不改变结构：一个基本事件有了对策，仍然是拆到底的那个基本事件
    ...(isLeaf(parent) && !action ? { kind: "intermediate", status: "open" } : {}),
  };
  return {
    tree: withNodes(
      tree,
      {
        ...tree.nodes,
        [parentId]: nextParent,
        [id]: node(id, action ? { actionStatus: "todo", due: null, ...init } : init),
      },
      { seq },
    ),
    id,
  };
}

/** 在 id 后面加一个同级事件。顶事件没有同级，退化成加子事件 */
export function addSibling(tree, id, init = {}) {
  const parent = parentOf(tree, id);
  if (!parent) return addChild(tree, id, init);
  const like = isAction(tree.nodes[id]) ? { role: "action", ...init } : init;
  return addChild(tree, parent.id, like, parent.children.indexOf(id) + 1);
}

export function updateNode(tree, id, patch) {
  const n = tree.nodes[id];
  if (!n) return tree;
  const next = { ...n, ...patch };
  const causes = causeKids(tree, n).length;
  // 有子事件的不能改成叶子；顶事件永远是顶事件
  if (n.kind === "top") next.kind = "top";
  else if (causes > 0) next.kind = "intermediate";
  else if (next.kind === "intermediate" || next.kind === "top") next.kind = "basic";

  // 角色：顶事件、下面有原因的、下面挂着对策的都不能变成对策
  if (patch.role === "action" && !isAction(n)) {
    if (id === tree.root || n.children.length > 0) return tree;
    next.actionStatus = n.actionStatus ?? "todo";
    next.due = n.due ?? null;
    next.kind = "basic";
  }
  if (patch.role && patch.role !== "action" && isAction(n)) {
    delete next.actionStatus;
    delete next.due;
  }
  return withNodes(tree, { ...tree.nodes, [id]: next });
}

/** 这个事件和它下面的全部 id */
export function subtreeIds(tree, id) {
  const out = [];
  const walk = (x) => {
    const n = tree.nodes[x];
    if (!n) return;
    out.push(x);
    n.children.forEach(walk);
  };
  walk(id);
  return out;
}

/** 删掉整枝；删空的中间事件变回基本事件 */
export function removeNode(tree, id) {
  if (id === tree.root || !tree.nodes[id]) return tree;
  const parent = parentOf(tree, id);
  const nodes = { ...tree.nodes };
  for (const x of subtreeIds(tree, id)) delete nodes[x];
  if (parent) {
    const children = parent.children.filter((c) => c !== id);
    const causes = children.filter((c) => !isAction(nodes[c]));
    nodes[parent.id] = {
      ...parent,
      children,
      ...(causes.length === 0 && parent.kind === "intermediate" ? { kind: "basic" } : {}),
    };
  }
  return withNodes(tree, nodes);
}

/** 同级之间挪一位。delta = -1 往左，+1 往右 */
export function moveNode(tree, id, delta) {
  const parent = parentOf(tree, id);
  if (!parent) return tree;
  const i = parent.children.indexOf(id);
  const j = i + delta;
  if (j < 0 || j >= parent.children.length) return tree;
  const children = [...parent.children];
  [children[i], children[j]] = [children[j], children[i]];
  const nodes = { ...tree.nodes, [parent.id]: { ...parent, children } };
  // 位置手动摆过的树：光换顺序画面上看不出来，两枝的横向位置也对调
  const a = tree.nodes[id];
  const b = tree.nodes[parent.children[j]];
  if (isPlaced(a) && isPlaced(b)) {
    const shift = (from, dx) => {
      for (const x of subtreeIds(tree, from)) if (isPlaced(nodes[x])) nodes[x] = { ...nodes[x], x: nodes[x].x + dx };
    };
    shift(a.id, b.x - a.x);
    shift(b.id, a.x - b.x);
  }
  return withNodes(tree, nodes);
}

/**
 * 在 id 上面加一层「上层事件」，返回 { tree, id }。
 * 中间的事件：新事件插在它和原上层之间；顶事件：新事件成为新的顶事件。对策没有上层事件
 */
export function addParent(tree, id, init = {}) {
  const n = tree.nodes[id];
  if (!n || isAction(n)) return { tree, id: null };
  const seq = tree.seq + 1;
  const upperId = `n${seq}`;
  const parent = parentOf(tree, id);
  const upper = node(upperId, { ...init, kind: parent ? "intermediate" : "top", children: [id] });
  const nodes = { ...tree.nodes, [upperId]: upper };
  if (parent) {
    nodes[parent.id] = { ...parent, children: parent.children.map((c) => (c === id ? upperId : c)) };
  } else {
    nodes[id] = { ...n, kind: causeKids(tree, n).length ? "intermediate" : "basic" };
  }
  // 手动摆过位置：新事件占原来的位置，原事件连同下面整枝往下挪一层
  if (isPlaced(n)) {
    upper.x = n.x;
    upper.y = n.y;
    for (const x of subtreeIds(tree, id)) if (isPlaced(nodes[x])) nodes[x] = { ...nodes[x], y: nodes[x].y + LEVEL_H };
  }
  const next = { ...tree, seq, nodes, root: parent ? tree.root : upperId };
  // 顶事件关联的事项还挂在原节点上，记下来，「打开故障树」和关闭事项才找得到它
  if (!parent && n.itemRef && !tree.nodes[tree.source]?.itemRef) next.source = id;
  return { tree: next, id: upperId };
}

/** 这棵树是从哪个事件建起的（事项挂在它上面）。没在顶上加过层时就是顶事件 */
export function sourceNode(tree) {
  const s = tree.source ? tree.nodes[tree.source] : null;
  return s?.itemRef ? s : tree.nodes[tree.root];
}

/**
 * 能不能只去掉这一层（下面的接上去）。
 * 顶事件要恰好只有一个下层事件，而且自己没关联事项 —— 否则树的来源就丢了
 */
export function canRemoveLayer(tree, id) {
  const n = tree.nodes[id];
  if (!n || isAction(n)) return false;
  const causes = causeKids(tree, n).length;
  return id === tree.root ? causes === 1 && !n.itemRef : causes > 0;
}

/** 「加上层事件」的反操作：只删这一个，它下面挂的接到上一层 */
export function removeLayer(tree, id) {
  if (!canRemoveLayer(tree, id)) return tree;
  const n = tree.nodes[id];
  const nodes = { ...tree.nodes };
  delete nodes[id];
  const parent = parentOf(tree, id);
  let root = tree.root;
  if (parent) {
    nodes[parent.id] = {
      ...parent,
      children: parent.children.flatMap((c) => (c === id ? n.children : [c])),
      // 上层只有它这一个原因时，连「任一 / 同时」一起接过去，逻辑不变
      ...(causeKids(tree, parent).length === 1 ? { gate: n.gate } : {}),
    };
  } else {
    root = causeKids(tree, n)[0];
    const top = nodes[root];
    nodes[root] = { ...top, kind: "top", children: [...top.children, ...n.children.filter((c) => c !== root)] };
  }
  return { ...tree, root, nodes };
}

/**
 * 按门的逻辑把叶子状态往上推，返回 { [id]: "confirmed" | "ruled" | "open" }。
 * 或门：任一成立即成立，全部排除才排除；与门：全部成立才成立，任一排除即排除。
 * 没拆的门（无子事件）算待验证 —— 没拆不等于没问题。
 */
export function evaluate(tree) {
  const out = {};
  const walk = (id) => {
    const n = tree.nodes[id];
    if (!n) return "open";
    let s;
    const causes = causeKids(tree, n);
    if (isLeaf(n) || causes.length === 0) {
      s = isLeaf(n) ? n.status : "open";
    } else {
      const kids = causes.map(walk);
      const all = (v) => kids.every((k) => k === v);
      const any = (v) => kids.some((k) => k === v);
      s =
        n.gate === "and"
          ? all("confirmed") ? "confirmed" : any("ruled") ? "ruled" : "open"
          : any("confirmed") ? "confirmed" : all("ruled") ? "ruled" : "open";
    }
    out[id] = s;
    return s;
  };
  walk(tree.root);
  return out;
}

/**
 * 最小割集：能单独导致顶事件、不可再少的叶子组合（MOCUS：或门并、与门两两拼）。
 * 树里每个事件只出现一次，互不包含；末尾去包含是防御（以后允许同一事件挂多处）。
 * 与门多会组合爆炸，超 limit 截断并置 truncated。按阶数升序，返回 { sets, truncated }。
 */
export function minimalCutSets(tree, limit = 200) {
  let truncated = false;
  const cap = (sets) => {
    if (sets.length > limit * 4) {
      truncated = true;
      return sets.slice(0, limit * 4);
    }
    return sets;
  };
  const walk = (id) => {
    const n = tree.nodes[id];
    if (!n) return [];
    const causes = causeKids(tree, n);
    if (isLeaf(n) || causes.length === 0) return [[id]];
    const kids = causes.map(walk);
    if (n.gate === "and") {
      return kids.reduce(
        (acc, sets) => cap(acc.flatMap((a) => sets.map((b) => [...new Set([...a, ...b])]))),
        [[]],
      );
    }
    return cap(kids.flat());
  };

  // 顶事件自己还没拆，就没有割集可言
  const root = tree.nodes[tree.root];
  if (!root || causeKids(tree, root).length === 0) return { sets: [], truncated: false };

  const order = Object.fromEntries(Object.keys(tree.nodes).map((id, i) => [id, i]));
  const raw = walk(tree.root).map((s) => [...s].sort((a, b) => order[a] - order[b]));
  const uniq = [...new Map(raw.map((s) => [s.join(","), s])).values()].sort(
    (a, b) => a.length - b.length || order[a[0]] - order[b[0]],
  );
  const minimal = uniq.filter(
    (s, i) => !uniq.some((o, j) => j !== i && o.length < s.length && o.every((x) => s.includes(x))),
  );
  if (minimal.length > limit) truncated = true;
  return { sets: minimal.slice(0, limit), truncated };
}

/** 含已排除的叶子即排除；全部已确认即成立 */
export function cutSetStatus(tree, set) {
  const st = set.map((id) => tree.nodes[id]?.status ?? "open");
  if (st.includes("ruled")) return "ruled";
  if (st.every((s) => s === "confirmed")) return "confirmed";
  return "open";
}

/**
 * 根因：角色是「原因」、在成立的因果链上（从它到顶事件一路都成立），
 * 而且它下面没有更深的、同样成立的原因 —— 拆了三层都是原因时，只有最底下那个是根因，
 * 上面两层是因果链。标成「现象」的永远不是根因；现象下面成立的原因会接着往下找。
 * 排除掉了角标自然消失。
 */
export function rootCauses(tree, ev = evaluate(tree)) {
  const out = new Set();
  /** 返回这棵子树里有没有成立的原因 */
  const walk = (id) => {
    const n = tree.nodes[id];
    if (!n || ev[id] !== "confirmed") return false;
    const below = causeKids(tree, n).map(walk).some(Boolean);
    if (below) return true;
    if (id !== tree.root && roleOf(n) === "cause") {
      out.add(id);
      return true;
    }
    return false;
  };
  walk(tree.root);
  return out;
}

/* ---------------- 根因 → 确认解决方案 ---------------- */

/** 从顶事件到这个节点的标签链，第一项是顶事件 */
export function causeChain(tree, id) {
  const path = [];
  for (let n = tree.nodes[id]; n; n = parentOf(tree, n.id)) path.unshift(n.label || "（未填写）");
  return path;
}

/** 挂在这个节点下的对策（按顺序） */
export const actionsUnder = (tree, id) =>
  (tree.nodes[id]?.children ?? []).map((c) => tree.nodes[c]).filter((c) => c && isAction(c));

/** 「无效」的对策做了没用，不算方案 */
const counts = (a) => a.actionStatus !== "ineffective";

/**
 * 解决步骤：整棵树的事件按层级写成大纲，每行带验证结果和日期 —— 完整的排查过程，
 * 排除掉的也在。对策不在这里（它们是解决方案）。顶事件是标题，不占一行
 */
export function stepsOutline(tree, ev = evaluate(tree), roots = rootCauses(tree, ev)) {
  const lines = [];
  const walk = (id, prefix, depth) => {
    causeKids(tree, tree.nodes[id]).forEach((c, i) => {
      const n = tree.nodes[c];
      const no = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
      const st = STATUS_LABELS[ev[c]] + (roots.has(c) ? "（根因）" : "");
      // 第一层写「1.」，往下写「1.1」「1.1.2」
      const shown = depth === 0 ? `${no}.` : no;
      lines.push(`${"   ".repeat(depth)}${shown} ${n.label || "（未填写）"} — ${st} · ${nodeDay(tree, n)}`);
      walk(c, no, depth + 1);
    });
  };
  walk(tree.root, "", 0);
  return lines;
}

/** 交给事项结论和飞书的那一份。根因各自带因果链和对策；方案 = 全部根因下的有效对策 */
export function buildAnalysis(tree) {
  const ev = evaluate(tree);
  const roots = [...rootCauses(tree, ev)];
  const rootCauseList = roots.map((id) => ({
    label: tree.nodes[id].label || "（未填写）",
    chain: causeChain(tree, id),
    actions: actionsUnder(tree, id).filter(counts).map((a) => a.label).filter(Boolean),
  }));
  return {
    source: "fault-tree",
    problem: treeTitle(tree),
    rootCauses: rootCauseList,
    steps: stepsOutline(tree, ev, new Set(roots)),
    solution: rootCauseList.flatMap((r) => r.actions),
  };
}

/** 写进事项「结论」的那段文字。事项页、日报、复盘读的都是它 */
export function resolutionText(a) {
  const lines = [];
  lines.push(a.solution.length ? `解决方案：${a.solution.join("；")}` : "解决方案：未制定");
  if (a.rootCauses.length) lines.push(`根因：${a.rootCauses.map((r) => r.label).join("；")}`);
  for (const r of a.rootCauses) lines.push(`因果链：${r.chain.join(" → ")}`);
  if (a.steps.length) lines.push("解决步骤：", ...a.steps);
  return lines.join("\n");
}

/** 判断「确认后树又改过」用：只看会进结论的内容，节点位置、备注之类的改动不算 */
export const analysisKey = (a) => JSON.stringify([a.rootCauses, a.steps, a.solution]);

/**
 * 确认：根因下待做 / 进行中的对策标成已完成，记下确认前的样子（撤回用）。
 * item 是确认那一刻的事项（ItemView），没关联事项时为 null
 */
export function confirmSolution(tree, { item, feishu, now }) {
  const roots = [...rootCauses(tree)];
  const actionPrev = {};
  let t = tree;
  for (const id of roots) {
    for (const a of actionsUnder(t, id)) {
      const st = a.actionStatus ?? "todo";
      if (st !== "todo" && st !== "doing") continue;
      actionPrev[a.id] = st;
      t = updateNode(t, a.id, { actionStatus: "done" });
    }
  }
  const analysis = buildAnalysis(t);
  return {
    tree: {
      ...t,
      confirmation: {
        at: now,
        key: analysisKey(analysis),
        item: item ? { key: item.key, closed: item.closed, resolution: item.resolution ?? null } : null,
        actionPrev,
        feishu: !!feishu,
      },
    },
    analysis,
  };
}

/** 撤回：对策状态改回确认前（期间被删的对策跳过），拿掉确认记录 */
export function withdrawSolution(tree) {
  const c = tree.confirmation;
  if (!c) return tree;
  let t = tree;
  for (const [id, st] of Object.entries(c.actionPrev ?? {})) {
    if (t.nodes[id]) t = updateNode(t, id, { actionStatus: st });
  }
  const { confirmation: _drop, ...rest } = t;
  return rest;
}

/** 确认过、之后树又改得让结论不一样了 */
export const isStale = (tree) => !!tree.confirmation && tree.confirmation.key !== analysisKey(buildAnalysis(tree));

/** 对策统计：共几条、完成几条、过了截止日还没做完的几条。today 是 YYYY-MM-DD */
export function actionStats(tree, today) {
  const acts = Object.values(tree.nodes).filter(isAction);
  const finished = (a) => a.actionStatus === "done" || a.actionStatus === "ineffective";
  return {
    total: acts.length,
    done: acts.filter((a) => a.actionStatus === "done").length,
    overdue: acts.filter((a) => !finished(a) && a.due && a.due < today).length,
  };
}

/** 顺着各事件挂的事项找任务；byRef 是 itemRef → 事项 */
export function treeTasks(tree, byRef) {
  const out = new Set();
  for (const n of Object.values(tree.nodes)) {
    const it = n.itemRef && byRef.get(n.itemRef);
    if (it && it.taskId != null) out.add(it.taskId);
  }
  return out;
}

/** from/to 按建树日期（含两端）；task 为 "" 全部、"none" 没挂任务、或 taskId。新建在前 */
export function filterTrees(trees, { from = "", to = "", task = "" }, byRef) {
  return trees
    .filter((t) => {
      const day = localDay(new Date(t.createdAt));
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (task === "") return true;
      const tasks = treeTasks(t, byRef);
      return task === "none" ? tasks.size === 0 : tasks.has(Number(task));
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** 树 → 缩进大纲，复制出去贴进周报、邮件 */
export function outline(tree) {
  const lines = [];
  const walk = (id, prefix, last, depth) => {
    const n = tree.nodes[id];
    if (!n) return;
    const head = depth === 0 ? "" : `${prefix}${last ? "└─ " : "├─ "}`;
    if (isAction(n)) {
      const due = n.due ? `，截止 ${n.due}` : "";
      lines.push(`${head}→ 对策：${n.label || "（未填写）"}（${ACTION_LABELS[n.actionStatus ?? "todo"]}${due}）`);
      return;
    }
    const marks = [];
    if (causeKids(tree, n).length > 1) marks.push(GATE_LABELS[n.gate]);
    if (isLeaf(n) && n.kind === "undeveloped") marks.push(KIND_LABELS.undeveloped);
    if (isLeaf(n) && n.status !== "open") marks.push(STATUS_LABELS[n.status]);
    const label = `${n.label || "（未填写）"}${marks.length ? `（${marks.join("，")}）` : ""}`;
    lines.push(depth === 0 ? `${KIND_LABELS.top}：${label}` : `${head}${label}`);
    if (n.note) lines.push(`${prefix}${depth === 0 ? "" : last ? "   " : "│  "}  备注：${n.note}`);
    const next = depth === 0 ? "" : prefix + (last ? "   " : "│  ");
    n.children.forEach((c, i) => walk(c, next, i === n.children.length - 1, depth + 1));
  };
  walk(tree.root, "", true, 0);
  return lines.join("\n");
}

/* ---------------- 布局 ---------------- */

/** 事件框默认宽、拖大拖小的范围、最小高（字多了自己往下长） */
export const NODE_W = 200;
export const MIN_W = 150;
export const MAX_W = 560;
export const BOX_H = 66;
/** 上下两层之间的空档：放连线和「任一即可 / 需同时发生」 */
const V_GAP = 72;
export const LEVEL_H = BOX_H + V_GAP;
const H_GAP = 28;
const PAD = 48;

const widthOf = (n) => n.w ?? NODE_W;
/** sizes 是画布上量出来的实际高度 */
const heightOf = (n, sizes) => Math.max(sizes[n.id] ?? 0, n.h ?? BOX_H);
/** 位置被固定过（拖过之后整棵树都固定） */
export const isPlaced = (n) => Number.isFinite(n?.x) && Number.isFinite(n?.y);
export const isManual = (tree) => Object.values(tree.nodes).some(isPlaced);

/** 自动排：每个子树占一段横向空间，父节点居中于首尾子节点上方；同一层顶边对齐 */
function autoLayout(tree, sizes) {
  const kidsOf = (n) => n.children.filter((c) => tree.nodes[c]);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0) + H_GAP * Math.max(0, xs.length - 1);
  const span = {};
  const rowH = [];
  const measure = (id, depth) => {
    const n = tree.nodes[id];
    rowH[depth] = Math.max(rowH[depth] ?? 0, heightOf(n, sizes));
    const kids = kidsOf(n).map((c) => measure(c, depth + 1));
    return (span[id] = Math.max(widthOf(n), sum(kids)));
  };
  measure(tree.root, 0);
  const rowY = [PAD];
  for (let d = 1; d < rowH.length; d++) rowY[d] = rowY[d - 1] + rowH[d - 1] + V_GAP;

  const pos = {};
  const place = (id, depth, left) => {
    const n = tree.nodes[id];
    const kids = kidsOf(n);
    const w = widthOf(n);
    let x = left + span[id] / 2;
    if (kids.length) {
      let cursor = left + (span[id] - sum(kids.map((c) => span[c]))) / 2;
      const xs = kids.map((c) => {
        const cx = place(c, depth + 1, cursor);
        cursor += span[c] + H_GAP;
        return cx;
      });
      const mid = (xs[0] + xs[xs.length - 1]) / 2;
      x = Math.min(left + span[id] - w / 2, Math.max(left + w / 2, mid));
    }
    pos[id] = { x, y: rowY[depth], w, h: heightOf(n, sizes) };
    return x;
  };
  place(tree.root, 0, PAD);
  return pos;
}

/** 两个框是否挨上了。mx / my 是要求留出的空隙 */
const hits = (a, b, mx = H_GAP / 2, my = 8) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + mx && a.y < b.y + b.h + my && a.y + a.h + my > b.y;

/** 固定过位置的照摆；还没有位置的挨着上层放，避开已有的框 */
function manualLayout(tree, sizes) {
  const pos = {};
  const box = (n, x, y) => ({ x, y, w: widthOf(n), h: heightOf(n, sizes) });
  for (const n of Object.values(tree.nodes)) if (isPlaced(n)) pos[n.id] = box(n, n.x, n.y);
  const walk = (id) => {
    const n = tree.nodes[id];
    for (const c of n.children) {
      const kid = tree.nodes[c];
      if (!kid) continue;
      if (!pos[c]) {
        const p = pos[id];
        const sibs = n.children.map((s) => pos[s]).filter(Boolean);
        const spot = box(kid, p.x, p.y + p.h + V_GAP);
        if (sibs.length) spot.x = Math.max(...sibs.map((s) => s.x + s.w / 2)) + H_GAP + spot.w / 2;
        for (let hit; (hit = Object.values(pos).find((b) => hits(spot, b))); ) spot.x = hit.x + hit.w / 2 + H_GAP + spot.w / 2;
        pos[c] = spot;
      }
      walk(c);
    }
  };
  const root = tree.nodes[tree.root];
  pos[tree.root] ??= box(root, PAD + widthOf(root) / 2, PAD);
  walk(tree.root);
  return pos;
}

/** 返回 { pos: {id: {x 中线, y 顶边, w, h}}, left, top, width, height }，后四个是带边距的外框 */
export function layoutTree(tree, sizes = {}) {
  if (!tree.nodes[tree.root]) return { pos: {}, left: 0, top: 0, width: NODE_W, height: BOX_H };
  const pos = isManual(tree) ? manualLayout(tree, sizes) : autoLayout(tree, sizes);
  const all = Object.values(pos);
  const left = Math.min(...all.map((b) => b.x - b.w / 2)) - PAD;
  const top = Math.min(...all.map((b) => b.y)) - PAD;
  return {
    pos,
    left,
    top,
    width: Math.max(...all.map((b) => b.x + b.w / 2)) + PAD - left,
    height: Math.max(...all.map((b) => b.y + b.h)) + PAD - top,
  };
}

/**
 * 把画面上现在的位置写进树里，之后哪个框都不会自己跑；ids 里的再挪 (dx, dy)。
 * pos 是 layoutTree 的结果
 */
export function placeNodes(tree, pos, ids = [], dx = 0, dy = 0) {
  const moved = new Set(ids);
  const nodes = {};
  for (const [id, n] of Object.entries(tree.nodes)) {
    const p = pos[id];
    const m = moved.has(id);
    nodes[id] = p ? { ...n, x: Math.round(p.x + (m ? dx : 0)), y: Math.round(p.y + (m ? dy : 0)) } : n;
  }
  return { ...tree, nodes };
}

/** 丢掉手动摆的位置，回到自动排列（拖大过的尺寸保留） */
export function autoArrange(tree) {
  if (!isManual(tree)) return tree;
  const nodes = {};
  for (const [id, { x: _x, y: _y, ...n }] of Object.entries(tree.nodes)) nodes[id] = n;
  return { ...tree, nodes };
}

/**
 * 框变大后把被它盖住的框推开：原来整个在它下面的往下推，其余往右推，推出去又压到别人就接着推。
 * 每个框最多挪一次；本来就叠在一起的（人自己摆的）不管。返回要挪的 {id: {x, y}}
 */
function pushAside(pos, id, grown) {
  const old = pos[id];
  const rest = Object.entries(pos)
    .filter(([k, b]) => k !== id && !hits(b, old, 0, 0))
    .sort(([, a], [, b]) => a.y - b.y || a.x - b.x);
  const fixed = [grown];
  const moves = {};
  for (;;) {
    const i = rest.findIndex(([, b]) => fixed.some((f) => hits(b, f)));
    if (i < 0) return moves;
    const [[key, from]] = rest.splice(i, 1);
    const spot = { ...from };
    const below = from.y >= old.y + old.h;
    for (let hit; (hit = fixed.find((f) => hits(spot, f))); ) {
      if (below) spot.y = hit.y + hit.h + 16;
      else spot.x = hit.x + hit.w / 2 + H_GAP + spot.w / 2;
    }
    fixed.push(spot);
    moves[key] = { x: Math.round(spot.x), y: Math.round(spot.y) };
  }
}

/** 拖右下角：改宽和高。手动摆过的树左边不动，只往右、往下长，挡路的框让开。pos 是 layoutTree 的结果 */
export function resizeNode(tree, id, pos, dw, dh) {
  const n = tree.nodes[id];
  const box = pos[id];
  if (!n || !box) return tree;
  const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, box.w + dw)));
  const patch = { w };
  // 只是横着拖就别把高度钉死：变宽后字的行数变少，框该跟着变矮
  if (Math.abs(dh) > 8) patch.h = Math.round(Math.max(BOX_H, box.h + dh));
  if (isPlaced(n)) patch.x = Math.round(box.x - box.w / 2 + w / 2);
  const nodes = { ...tree.nodes, [id]: { ...n, ...patch } };
  // 自动排列的树布局自己会让位，只有固定过位置的要推
  if (isPlaced(n)) {
    const grown = { x: patch.x, y: box.y, w, h: patch.h ?? box.h };
    for (const [other, spot] of Object.entries(pushAside(pos, id, grown))) nodes[other] = { ...nodes[other], ...spot };
  }
  return { ...tree, nodes };
}

/* ---------------- 视图 ---------------- */

/** 今年的省掉年份 —— 事件框很窄 */
const shortDay = (iso) => (iso && iso.slice(0, 4) === String(new Date().getFullYear()) ? iso.slice(5) : iso);

const uid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function onload(api) {
  const React = api.react;
  const h = React.createElement;
  const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React;

  /* ---------------- 共享状态 ---------------- */

  const state = { store: emptyStore(), activeTree: null, loaded: false, version: 0 };
  /** 画布上量到的框高，按树分开。给手动摆过的树放新框时用，免得压住长高的框 */
  const measured = {};
  const subs = new Set();
  const notify = () => {
    state.version += 1;
    for (const fn of subs) fn();
    api.itemBadges.refresh();
  };
  const subscribe = (fn) => {
    subs.add(fn);
    return () => subs.delete(fn);
  };
  const useShared = () => useSyncExternalStore(subscribe, () => state.version);

  /** 内存为准，落盘防抖：每字都写没必要，等写完再刷新又会让输入发涩 */
  let saveTimer = null;
  let saving = Promise.resolve();
  const writeNow = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    const text = JSON.stringify(state.store, null, 2);
    saving = saving
      .then(() => api.storage.write(STORE_FILE, text))
      .catch((e) => api.log("写入故障树失败", e));
    return saving;
  };
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeNow, 300);
  };
  // 停用、卸载、热重载都会先调 onunload：防抖中的改动不能丢
  flushPending = () => (saveTimer != null ? writeNow() : saving);

  /** 撤销 / 重做只管本次会话（最多 100 步） */
  const undo = [];
  const redo = [];
  const setStore = (next, { record = true } = {}) => {
    if (next === state.store) return;
    if (record) {
      undo.push(state.store);
      if (undo.length > 100) undo.shift();
      redo.length = 0;
    }
    state.store = next;
    notify();
    save();
  };
  const step = (from, to) => {
    const prev = from.pop();
    if (!prev) return false;
    to.push(state.store);
    state.store = prev;
    if (state.activeTree && !prev.trees.some((t) => t.id === state.activeTree)) {
      state.activeTree = prev.trees[0]?.id ?? null;
    }
    notify();
    save();
    return true;
  };

  const mutateTree = (treeId, fn) => {
    const now = new Date().toISOString();
    let changed = false;
    const trees = state.store.trees.map((t) => {
      if (t.id !== treeId) return t;
      const next = fn(t);
      if (next === t) return t;
      changed = true;
      return { ...next, updatedAt: now };
    });
    if (changed) setStore({ ...state.store, trees });
  };

  const treesOf = (projectId) => state.store.trees.filter((t) => t.projectId === projectId);
  const treeWithTop = (ref, projectId) =>
    treesOf(projectId).find((t) => sourceNode(t)?.itemRef === ref || t.nodes[t.root]?.itemRef === ref) ?? null;

  const createTree = (label, ref, at = localDay()) => {
    const project = api.data.project();
    if (!project) return null;
    const tree = newTree({ id: uid(), projectId: project.id, label, ref, at, now: new Date().toISOString() });
    state.activeTree = tree.id;
    setStore({ ...state.store, trees: [...state.store.trees, tree] });
    return tree;
  };

  /** 真的删。确认在调用方（ConfirmDialog）做 */
  const deleteTree = (tree) => {
    setStore({ ...state.store, trees: state.store.trees.filter((t) => t.id !== tree.id) });
    if (state.activeTree === tree.id) state.activeTree = null;
    notify();
  };

  /**
   * 标签上的 × 只是把这棵树从标签栏收起来，树还在，「列表」里点一下就回来。
   * 记在树上（tabClosed），下次打开应用还是收着的；不进撤销栈 —— 关个标签不该占一步撤销
   */
  const setTabOpen = (treeId, open) => {
    const trees = state.store.trees.map((t) => (t.id === treeId ? { ...t, tabClosed: !open || undefined } : t));
    setStore({ ...state.store, trees }, { record: false });
  };

  void api.storage
    .read(STORE_FILE)
    .then((text) => {
      state.store = parseStore(text);
      state.loaded = true;
      notify();
    })
    .catch((e) => {
      api.log("读取故障树失败", e);
      state.loaded = true;
      notify();
    });

  /* ---------------- 事项页：分拣菜单 + 徽标 ---------------- */

  api.itemActions.register({
    id: "fault-tree.open",
    hint: "以这条事项为顶事件，在「故障树」页一层层拆到基本原因",
    label: (item) => {
      const project = api.data.project();
      return treeWithTop(itemRef(item), project?.id) ? "打开故障树分析" : "建故障树分析";
    },
    run: (item) => {
      const project = api.data.project();
      const existing = treeWithTop(itemRef(item), project?.id);
      if (existing) {
        state.activeTree = existing.id;
        if (existing.tabClosed) setTabOpen(existing.id, true);
        else notify();
      } else {
        createTree(item.title, itemRef(item), item.day);
      }
      api.act.setActiveView("fault-tree.view");
    },
  });

  api.itemBadges.register({
    id: "fault-tree.badge",
    render: (item) => {
      const project = api.data.project();
      if (!project) return null;
      const ref = itemRef(item);
      for (const t of treesOf(project.id)) {
        const hit = Object.values(t.nodes).find((n) => n.itemRef === ref);
        if (!hit) continue;
        const top = hit.id === t.root;
        const source = !top && hit.id === sourceNode(t).id;
        return {
          text: top || source ? "故障树" : "故障树·原因",
          title: top
            ? `「${treeTitle(t)}」的顶事件`
            : source
              ? `「${treeTitle(t)}」这棵树是从这条事项建起的`
              : `是「${treeTitle(t)}」里的一个事件`,
          color: "#d97706",
        };
      }
      return null;
    },
  });

  /* ---------------- 小部件 ---------------- */

  function Seg({ options, value, onChange, disabled }) {
    return h(
      "div",
      { className: "ft-seg", role: "radiogroup" },
      options.map((o) =>
        h(
          "button",
          {
            key: o.value,
            role: "radio",
            "aria-checked": value === o.value,
            disabled: disabled || o.disabled,
            title: o.title,
            className: `ft-seg-btn${value === o.value ? " ft-on" : ""}`,
            style: value === o.value && o.color ? { color: o.color } : undefined,
            onClick: () => onChange(o.value),
          },
          o.label,
        ),
      ),
    );
  }

  /**
   * 失焦才提交：打字过程中不写盘、不进撤销栈。
   *
   * 「失焦」不可靠：点空白处、拖右下角放大框、点别的框，都会让父级把编辑态收掉，输入框
   * 直接卸载 —— React 卸载一个还有焦点的元素不会触发 onBlur，没提交的字就丢了。
   * 所以卸载时也要补一次提交。提交、取消、卸载读的都是 live（最新值），不读渲染时的闭包。
   */
  function DraftText({ value, onCommit, placeholder, rows = 2, className = "ft-input", autoFocus, grow }) {
    const [draft, setDraft] = useState(value);
    const ref = useRef(null);
    /** draft：输入框里现在的字；value：已经提交（或外面给的）那份；onCommit：最新的提交函数 */
    const live = useRef({ draft: value, value, onCommit });
    live.current.onCommit = onCommit;
    useEffect(() => {
      live.current.value = value;
      live.current.draft = value;
      setDraft(value);
    }, [value]);
    /** 有没提交的字就提交。提交过就把 value 记成它，免得失焦 + 卸载提交两次、多出一步撤销 */
    const flush = () => {
      const l = live.current;
      if (l.draft === l.value) return;
      l.value = l.draft;
      l.onCommit(l.draft);
    };
    useEffect(() => flush, []);
    // grow：高度跟着字走
    useLayoutEffect(() => {
      const el = ref.current;
      if (!grow || !el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 2}px`;
    }, [grow, draft]);
    return h("textarea", {
      ref,
      className,
      rows,
      value: draft,
      placeholder,
      autoFocus,
      spellCheck: false,
      onChange: (e) => {
        live.current.draft = e.target.value;
        setDraft(e.target.value);
      },
      onBlur: flush,
      onKeyDown: (e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          // 放弃这次输入：先把 live 改回去，随后的失焦 / 卸载就没有东西可提交
          live.current.draft = live.current.value;
          setDraft(live.current.value);
          e.currentTarget.blur();
        }
      },
    });
  }

  /* ---------------- 画布 ---------------- */

  function Canvas({ tree, selected, onSelect, editing, setEditing, highlight, ops, candidates }) {
    const box = useRef(null);
    const [view, setView] = useState({ x: 0, y: 0, k: 1 });
    /** 拖空白处平移 */
    const pan = useRef(null);
    const [sizes, setSizes] = useState({});
    /** 正在拖框 / 改大小：tree => tree，松手才真的写进去 */
    const [preview, setPreview] = useState(null);
    const gesture = useRef(null);
    /** 刚拖完：浏览器随后补的那一下 click 不算 */
    const dragged = useRef(false);

    const shown = useMemo(() => (preview ? preview(tree) : tree), [tree, preview]);
    const layout = useMemo(() => layoutTree(shown, sizes), [shown, sizes]);
    const ev = useMemo(() => evaluate(shown), [shown]);
    const manual = isManual(tree);

    const reportSize = useCallback((id, height) => {
      if (!height) return;
      (measured[tree.id] ??= {})[id] = height;
      setSizes((all) => (all[id] === height ? all : { ...all, [id]: height }));
    }, []);

    /** 按下 → 拖过几个像素才算拖动。make(dx, dy) 给出这一步要对树做的改动（画布坐标） */
    const startGesture = (e, id, make) => {
      const x0 = e.clientX;
      const y0 = e.clientY;
      const k = view.k;
      let apply = null;
      const move = (m) => {
        const dx = m.clientX - x0;
        const dy = m.clientY - y0;
        if (!apply) {
          if (Math.abs(dx) + Math.abs(dy) <= 4) return;
          dragged.current = true;
          // 拖的正是选中的框（比如边写边拖右下角放大）：别动选中，否则会把它的编辑态收掉
          if (id !== selected) onSelect(id);
        }
        apply = make(dx / k, dy / k);
        const next = apply;
        setPreview(() => next);
      };
      const stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        gesture.current = null;
        setPreview(null);
        setTimeout(() => (dragged.current = false), 0);
      };
      const up = () => {
        if (apply) ops.apply(apply);
        stop();
      };
      const cancel = () => stop();
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      gesture.current = stop;
    };
    useEffect(() => () => gesture.current?.(), []);

    /** 拖框：默认只动这一个；按住 Shift 连下面整枝一起 */
    const startMove = (e, id) => {
      const base = layout.pos;
      const ids = e.shiftKey ? subtreeIds(tree, id) : [id];
      startGesture(e, id, (dx, dy) => (t) => placeNodes(t, base, ids, dx, dy));
    };
    const startResize = (e, id) => {
      const base = layout.pos;
      startGesture(e, id, (dw, dh) => (t) => resizeNode(t, id, base, dw, dh));
    };

    const fit = () => {
      const el = box.current;
      if (!el) return;
      const w = el.clientWidth || 800;
      const hgt = el.clientHeight || 600;
      const { left, top, width, height } = layout;
      const k = Math.min(1, Math.max(0.3, Math.min(w / width, hgt / height)));
      setView({ k, x: (w - width * k) / 2 - left * k, y: Math.max(0, (hgt - height * k) / 2) * 0.4 - top * k });
    };
    // 换树才重新摆到中间；同树内加减节点不动视角，免得编辑就跳
    useLayoutEffect(fit, [tree.id]);
    /** 「自动排列」之后等新布局出来再适应视野 */
    const refit = useRef(false);
    useLayoutEffect(() => {
      if (!refit.current) return;
      refit.current = false;
      fit();
    }, [layout]);

    // 选中节点跑出可视区就拉回来（键盘导航、新建子事件时）。拖框时不跟，不然画面会跟着手跑
    useEffect(() => {
      const el = box.current;
      const p = selected && layout.pos[selected];
      if (!el || !p || gesture.current) return;
      setView((v) => {
        const sx = v.x + p.x * v.k;
        const sy = v.y + p.y * v.k;
        const half = (p.w / 2) * v.k;
        const tall = (p.h + 40) * v.k;
        const m = 24;
        let { x, y } = v;
        if (sx - half < m) x += m - (sx - half);
        if (sx + half > el.clientWidth - m) x -= sx + half - (el.clientWidth - m);
        if (sy < m) y += m - sy;
        else if (sy + tall > el.clientHeight - m) y -= Math.min(sy - m, sy + tall - (el.clientHeight - m));
        return x === v.x && y === v.y ? v : { ...v, x, y };
      });
    }, [selected, Object.keys(tree.nodes).length]);

    const zoomAt = (factor, cx, cy) =>
      setView((v) => {
        const k = Math.min(2, Math.max(0.25, v.k * factor));
        const f = k / v.k;
        return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
      });

    useEffect(() => {
      const el = box.current;
      if (!el) return;
      // React 的 onWheel 是 passive 的，要 preventDefault 只能自己挂
      const onWheel = (e) => {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          const r = el.getBoundingClientRect();
          zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
        } else {
          setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        }
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => el.removeEventListener("wheel", onWheel);
    }, []);

    const onPointerDown = (e) => {
      if (e.button !== 0 || e.target.closest?.(".ft-node, .ft-tools, .ft-zoom, .ft-logic")) return;
      pan.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e) => {
      const d = pan.current;
      if (!d) return;
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
      setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
    };
    const onPointerUp = () => {
      const d = pan.current;
      pan.current = null;
      // 点空白处（没拖动）= 取消选中
      if (d && !d.moved) onSelect(null);
    };

    const onKeyDown = (e) => {
      if (editing || e.target.closest?.("textarea, input, select")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? ops.redo() : ops.undo();
        return;
      }
      if (!selected) {
        if (e.key === "Enter" || e.key === "ArrowDown") {
          e.preventDefault();
          onSelect(tree.root);
        }
        return;
      }
      const n = tree.nodes[selected];
      const parent = parentOf(tree, selected);
      const sib = (d) => {
        if (!parent) return;
        const i = parent.children.indexOf(selected) + d;
        if (parent.children[i]) onSelect(parent.children[i]);
      };
      const keys = {
        Tab: () => (e.shiftKey ? ops.addParent(selected) : ops.addChild(selected)),
        Enter: () => ops.addSibling(selected),
        Backspace: () => ops.remove(selected),
        Delete: () => ops.remove(selected),
        F2: () => setEditing(selected),
        " ": () => setEditing(selected),
        Escape: () => onSelect(null),
        ArrowUp: () => parent && onSelect(parent.id),
        ArrowDown: () => n.children[0] && onSelect(n.children[0]),
        ArrowLeft: () => (e.altKey ? ops.move(selected, -1) : sib(-1)),
        ArrowRight: () => (e.altKey ? ops.move(selected, 1) : sib(1)),
      };
      if (keys[e.key]) {
        e.preventDefault();
        keys[e.key]();
      }
    };

    const color = (s) => (s === "confirmed" ? "var(--ft-hot)" : s === "ruled" ? "var(--ft-dim)" : "var(--ft-line)");
    const hl = highlight ? new Set(highlight) : null;

    // 连线：上层框底 → 汇流横线 → 下层框顶。成立的几条后画，压在别的上面
    const edges = [];
    for (const n of Object.values(shown.nodes)) {
      const p = layout.pos[n.id];
      if (!p) continue;
      const bottom = p.y + p.h;
      for (const c of n.children) {
        const q = layout.pos[c];
        if (!q) continue;
        const action = isAction(shown.nodes[c]);
        // 对策：从框底偏右单独拉一根绿色虚线，不接原因那条汇流线
        const from = action ? p.x + p.w / 2 - 18 : p.x;
        let d;
        if (q.y >= bottom + 16) {
          const bus = bottom + Math.min(action ? 30 : 40, (q.y - bottom) / 2);
          d = `M${from},${bottom} V${bus} H${q.x} V${q.y}`;
        } else {
          // 下层框被拖到旁边或上面去了：绕一下，仍然从底下出、从顶上进
          const side = q.x >= p.x ? (p.x + p.w / 2 + q.x - q.w / 2) / 2 : (p.x - p.w / 2 + q.x + q.w / 2) / 2;
          d = `M${from},${bottom} V${bottom + 14} H${side} V${q.y - 14} H${q.x} V${q.y}`;
        }
        edges.push({
          key: `${n.id}-${c}`,
          d,
          s: action ? "action" : ev[c],
          dim: hl && (action ? !hl.has(c) : !subtreeIds(shown, c).some((x) => hl.has(x))),
        });
      }
    }
    const rank = { action: -1, ruled: 0, open: 1, confirmed: 2 };
    edges.sort((a, b) => rank[a.s] - rank[b.s]);

    const nodes = Object.values(shown.nodes).filter((n) => layout.pos[n.id]);
    const r = box.current?.getBoundingClientRect();
    const roots = rootCauses(shown, ev);
    const source = sourceNode(shown).id;
    const today = localDay();

    return h(
      "div",
      {
        ref: box,
        className: `ft-canvas${preview ? " ft-dragging" : ""}`,
        tabIndex: 0,
        "aria-label": "故障树画布",
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onKeyDown,
      },
      h(
        "div",
        {
          className: "ft-stage",
          style: {
            width: layout.width,
            height: layout.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          },
        },
        h(
          "svg",
          { className: "ft-svg", width: layout.width, height: layout.height, "aria-hidden": true },
          edges.map((e) =>
            h("path", {
              key: e.key,
              d: e.d,
              fill: "none",
              stroke: e.s === "action" ? "var(--ft-act)" : color(e.s),
              strokeWidth: e.s === "confirmed" ? 2 : 1.25,
              strokeDasharray: e.s === "ruled" ? "4 3" : e.s === "action" ? "5 3" : undefined,
              opacity: e.dim ? 0.25 : 1,
            }),
          ),
        ),
        nodes.map((n) => {
          const parent = isAction(n) ? parentOf(shown, n.id)?.id : null;
          return h(NodeCard, {
            key: n.id,
            tree: shown,
            n,
            pos: layout.pos[n.id],
            status: ev[n.id],
            rootCause: roots.has(n.id),
            temporary: !!parent && (parent === shown.root || parent === source),
            today,
            selected: selected === n.id,
            editing: editing === n.id,
            dim: hl && !hl.has(n.id),
            dragged,
            onSelect,
            setEditing,
            onMoveStart: startMove,
            onResizeStart: startResize,
            onSize: reportSize,
            ops,
            candidates,
          });
        }),
        // 下面有两个以上原因时才需要说清楚是「任一」还是「同时」；点一下切换
        nodes
          .filter((n) => !isAction(n) && causeKids(shown, n).length > 1)
          .map((n) => {
            const p = layout.pos[n.id];
            const and = n.gate === "and";
            return h(
              "button",
              {
                key: `logic-${n.id}`,
                className: `ft-logic${and ? " ft-logic-and" : ""}${hl && !hl.has(n.id) ? " ft-faded" : ""}`,
                style: { left: p.x, top: p.y + p.h + 8 },
                "data-logic": n.id,
                title: and
                  ? "下面的原因全部同时出现，上面这件事才会发生。点一下改成「任一即可」"
                  : "下面任何一个原因出现，上面这件事就会发生。点一下改成「需同时发生」",
                onClick: () => ops.update(n.id, { gate: and ? "or" : "and" }),
                onKeyDown: (e) => (e.key === "Enter" || e.key === " ") && e.stopPropagation(),
              },
              GATE_LABELS[n.gate],
            );
          }),
      ),
      h(
        "div",
        { className: "ft-zoom" },
        h("button", { title: "缩小", onClick: () => zoomAt(1 / 1.2, (r?.width ?? 800) / 2, (r?.height ?? 600) / 2) }, "−"),
        h("span", { className: "ft-zoom-k" }, `${Math.round(view.k * 100)}%`),
        h("button", { title: "放大", onClick: () => zoomAt(1.2, (r?.width ?? 800) / 2, (r?.height ?? 600) / 2) }, "+"),
        h("button", { title: "整棵树放进视野", onClick: fit }, "适应"),
        manual &&
          h(
            "button",
            {
              title: "丢掉手动摆的位置，重新自动排整齐（可以撤销）",
              onClick: () => {
                refit.current = true;
                ops.apply(autoArrange);
              },
            },
            "自动排列",
          ),
      ),
      h(
        "div",
        { className: "ft-keys" },
        "拖框移动（⇧ 连下层一起）· 拖右下角放大 · Tab 子事件 · ⇧Tab 上层事件 · ↵ 同级 · 空格 改名 · ⌫ 删除 · ⌘Z 撤销 · ⌘ + 滚轮缩放",
      ),
    );
  }

  function NodeCard({
    tree,
    n,
    pos,
    status,
    rootCause,
    temporary,
    today,
    selected,
    editing,
    dim,
    dragged,
    onSelect,
    setEditing,
    onMoveStart,
    onResizeStart,
    onSize,
    ops,
    candidates,
  }) {
    const el = useRef(null);
    // 框高跟着字走，量出来交给布局
    useLayoutEffect(() => onSize(n.id, el.current?.offsetHeight));
    useEffect(() => {
      if (typeof ResizeObserver === "undefined") return;
      // 打字时只有输入框自己重渲染，靠它发现框长高了
      const ro = new ResizeObserver(() => onSize(n.id, el.current?.offsetHeight));
      ro.observe(el.current);
      return () => ro.disconnect();
    }, []);

    const top = n.kind === "top";
    const action = isAction(n);
    const role = roleOf(n);
    const act = n.actionStatus ?? "todo";
    const late = action && n.due && n.due < today && act !== "done" && act !== "ineffective";
    const cls = [
      "ft-node",
      top && "ft-node-top",
      action && `ft-node-action ft-act-${act}`,
      role === "phenomenon" && !top && "ft-node-phen",
      selected && "ft-sel",
      !action && status === "confirmed" && "ft-hot",
      !action && status === "ruled" && "ft-ruled",
      dim && "ft-faded",
    ]
      .filter(Boolean)
      .join(" ");
    const tag = action ? (temporary ? "临时措施" : "根本对策") : ROLE_LABELS[role];
    return h(
      "div",
      {
        ref: el,
        className: cls,
        style: { left: pos.x - pos.w / 2, top: pos.y, width: pos.w, minHeight: n.h ?? BOX_H },
        onPointerDown: (e) => {
          e.stopPropagation();
          if (e.button !== 0 || e.target.closest("textarea, button, select, .ft-tools")) return;
          onMoveStart(e, n.id);
        },
        onClick: (e) => {
          e.stopPropagation();
          if (!dragged.current) onSelect(n.id);
        },
        onDoubleClick: (e) => {
          e.stopPropagation();
          onSelect(n.id);
          setEditing(n.id);
        },
        "data-node": n.id,
      },
      h(
        "div",
        { className: "ft-node-head" },
        h("span", { className: "ft-node-kind" }, tag),
        rootCause &&
          h(
            "span",
            {
              className: `ft-node-root${tree.confirmation ? " ft-node-root-done" : ""}`,
              title: tree.confirmation ? "根因，解决方案已确认" : "已确认的原因，下面没有更深的成立原因",
            },
            tree.confirmation ? "根因 ✓" : "根因",
          ),
        n.itemRef && h("span", { className: "ft-node-link", title: "关联了一条事项" }, "事项"),
        h("span", { className: "ft-grow" }),
        action
          ? h("span", { className: `ft-node-st ft-act-st-${act}` }, ACTION_LABELS[act])
          : status !== "open" &&
              !rootCause &&
              h("span", { className: `ft-node-st ft-st-${status}` }, STATUS_LABELS[status]),
        !action && isLeaf(n) && n.kind === "undeveloped" && h("span", { className: "ft-node-later" }, KIND_LABELS.undeveloped),
        action
          ? n.due &&
              h(
                "span",
                { className: `ft-node-at${late ? " ft-late" : ""}`, title: late ? "过了截止日还没做完" : "截止日期" },
                `截止 ${shortDay(n.due)}`,
              )
          : h("span", { className: "ft-node-at" }, shortDay(nodeDay(tree, n))),
      ),
      editing
        ? h(DraftText, {
            value: n.label,
            className: "ft-node-edit",
            autoFocus: true,
            grow: true,
            placeholder: action ? "要做什么？" : top ? "不希望发生的那件事" : "这个事件是什么？",
            onCommit: (label) => ops.update(n.id, { label }),
            rows: 2,
          })
        : h(
            "div",
            { className: `ft-node-label${n.label ? "" : " ft-empty"}` },
            n.label || (action ? "双击写下要做什么…" : top ? "写下顶事件…" : "双击写下这个事件…"),
          ),
      editing && h(EditCloser, { onDone: () => setEditing(null) }),
      h("span", {
        className: "ft-resize",
        title: "拖动放大缩小 · 双击恢复默认大小",
        onPointerDown: (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (e.button === 0) onResizeStart(e, n.id);
        },
        onDoubleClick: (e) => {
          e.stopPropagation();
          ops.update(n.id, { w: undefined, h: undefined });
        },
      }),
      selected &&
        !editing &&
        h(
          "div",
          { className: "ft-tools", onClick: (e) => e.stopPropagation(), onDoubleClick: (e) => e.stopPropagation() },
          rootCause &&
            h(
              "button",
              { className: "ft-tool-resolve", title: "看一眼根因、排查过程和对策，确认后关闭事项", onClick: () => ops.resolve() },
              tree.confirmation ? "解决方案…" : "确认解决方案…",
            ),
          !action && h("button", { title: "在它上面加一层事件（⇧Tab）", onClick: () => ops.addParent(n.id) }, "＋ 上层事件"),
          !action && h("button", { title: "往下拆一层：下一个要排查的事件（Tab）", onClick: () => ops.addChild(n.id) }, "＋ 子事件"),
          !top && h("button", { title: action ? "再加一条对策（↵）" : "加一个并列的事件（↵）", onClick: () => ops.addSibling(n.id) }, "＋ 同级"),
          !action &&
            h(
              "button",
              { className: "ft-tool-act", title: top ? "先止血的临时措施" : "针对这个原因的对策", onClick: () => ops.addAction(n.id) },
              "＋ 对策",
            ),
          !action &&
            h(ItemPicker, {
              items: candidates,
              className: "ft-tool-pick",
              placeholder: "＋ 从事项",
              title: "挑一条事项，作为这个事件的子事件",
              onPick: (it) => ops.addChild(n.id, { label: it.title, itemRef: itemRef(it), at: it.day }),
            }),
          canRemoveLayer(tree, n.id) &&
            h(
              "button",
              { className: "ft-danger", title: "只删这一个，它下面的事件接到上一层", onClick: () => ops.removeLayer(n.id) },
              "只删本层",
            ),
          !top && h("button", { className: "ft-danger", title: "删掉这个事件和它下面的整枝（⌫）", onClick: () => ops.remove(n.id) }, "删除"),
        ),
    );
  }

  /** 编辑框失焦（提交或取消）后退出编辑态 */
  function EditCloser({ onDone }) {
    useEffect(() => {
      const onFocusOut = (e) => {
        if (e.target?.classList?.contains("ft-node-edit")) setTimeout(onDone, 0);
      };
      document.addEventListener("focusout", onFocusOut);
      return () => document.removeEventListener("focusout", onFocusOut);
    }, [onDone]);
    return null;
  }

  /* ---------------- 右栏 ---------------- */

  const kindOf = (n) => (n.kind === "top" ? "top" : isLeaf(n) ? n.kind : "intermediate");

  function Inspector({ tree, selected, items, candidates, onSelect, setHighlight, ops }) {
    const n = selected ? tree.nodes[selected] : null;
    const ev = useMemo(() => evaluate(tree), [tree]);
    const roots = useMemo(() => rootCauses(tree, ev), [tree, ev]);
    const cuts = useMemo(() => minimalCutSets(tree), [tree]);
    const byRef = useMemo(() => new Map(items.map((it) => [itemRef(it), it])), [items]);

    const leaves = Object.values(tree.nodes).filter(isLeaf);
    const acts = actionStats(tree, localDay());
    const counts = { open: 0, confirmed: 0, ruled: 0 };
    for (const l of leaves) counts[l.status] += 1;
    const topState = ev[tree.root];
    const verdict =
      causeKids(tree, tree.nodes[tree.root]).length === 0
        ? { text: "还没开始拆", tone: "open" }
        : topState === "confirmed"
          ? { text: "因果链成立", tone: "confirmed" }
          : topState === "ruled"
            ? { text: "全部排除 · 原因不在树上", tone: "ruled" }
            : { text: `还有 ${counts.open} 个待验证`, tone: "open" };

    const linked = n?.itemRef ? byRef.get(n.itemRef) : null;

    return h(
      "aside",
      { className: "ft-side" },
      n &&
        h(
          "section",
          { className: "ft-sec", key: n.id },
          h(
            "div",
            { className: "ft-sec-head" },
            h(KindChip, { n }),
            isAction(n)
              ? h("span", { className: `ft-pill ft-act-st-${n.actionStatus ?? "todo"}` }, ACTION_LABELS[n.actionStatus ?? "todo"])
              : h("span", { className: `ft-pill ft-st-${ev[n.id]}` }, STATUS_LABELS[ev[n.id]]),
          ),
          h(DraftText, {
            key: n.id,
            value: n.label,
            rows: 1,
            grow: true,
            className: "ft-title-input",
            placeholder: isAction(n) ? "要做什么？" : n.kind === "top" ? "不希望发生的那件事" : "这个事件是什么？",
            onCommit: (label) => ops.update(n.id, { label }),
          }),
          h(
            "div",
            { className: "ft-props" },
            h(
              Prop,
              { label: "角色" },
              h(Seg, {
                value: roleOf(n),
                onChange: (role) => ops.update(n.id, { role }),
                options: [
                  { value: "phenomenon", label: "现象", title: "看得见的结果" },
                  { value: "cause", label: "原因", title: "导致上层发生的原因" },
                  {
                    value: "action",
                    label: "对策",
                    title:
                      n.kind === "top"
                        ? "顶事件不能是对策"
                        : n.children.length > 0
                          ? "下面还挂着东西，不能改成对策"
                          : "处理措施，不参与推导",
                    disabled: n.kind === "top" || (!isAction(n) && n.children.length > 0),
                  },
                ],
              }),
            ),
            isAction(n) &&
              h(
                Prop,
                { label: "状态" },
                h(Seg, {
                  value: n.actionStatus ?? "todo",
                  onChange: (actionStatus) => ops.update(n.id, { actionStatus }),
                  options: [
                    { value: "todo", label: "待做" },
                    { value: "doing", label: "进行中" },
                    { value: "done", label: "已完成", color: "var(--ft-act)" },
                    { value: "ineffective", label: "无效", title: "做了，问题还在 —— 回头重查原因" },
                  ],
                }),
              ),
            isAction(n) &&
              h(
                Prop,
                { label: "截止" },
                h(
                  "div",
                  { className: "ft-date-row" },
                  h("input", {
                    type: "date",
                    className: "ft-date",
                    value: n.due ?? "",
                    onChange: (e) => ops.update(n.id, { due: e.target.value || null }),
                  }),
                  n.due && h("button", { className: "ft-x", title: "清除截止日期", onClick: () => ops.update(n.id, { due: null }) }, "×"),
                ),
              ),
            causeKids(tree, n).length > 1 &&
              h(
                Prop,
                { label: "下层原因" },
                h(Seg, {
                  value: n.gate,
                  onChange: (gate) => ops.update(n.id, { gate }),
                  options: [
                    { value: "or", label: GATE_LABELS.or, title: "下面任何一个原因出现，这件事就会发生" },
                    { value: "and", label: GATE_LABELS.and, title: "下面的原因全部同时出现，这件事才会发生" },
                  ],
                }),
              ),
            isLeaf(n) &&
              h(
                Prop,
                { label: "类型" },
                h(Seg, {
                  value: n.kind,
                  onChange: (kind) => ops.update(n.id, { kind }),
                  options: [
                    { value: "basic", label: "拆到底了", title: "可以直接验证" },
                    { value: "undeveloped", label: KIND_LABELS.undeveloped, title: "暂时不往下拆：信息不够，或不值得拆" },
                  ],
                }),
              ),
            isLeaf(n) &&
              h(
                Prop,
                { label: "验证" },
                h(Seg, {
                  value: n.status,
                  onChange: (status) => ops.update(n.id, { status }),
                  options: [
                    { value: "open", label: "待验证" },
                    { value: "confirmed", label: "已确认", color: "var(--ft-hot)" },
                    { value: "ruled", label: "已排除" },
                  ],
                }),
              ),

            h(
              Prop,
              { label: "时间" },
              h("input", {
                type: "date",
                className: "ft-date",
                value: nodeDay(tree, n),
                onChange: (e) => e.target.value && ops.update(n.id, { at: e.target.value }),
              }),
            ),
            h(
              Prop,
              { label: "事项" },
              n.itemRef
                ? h(
                    "div",
                    { className: "ft-linked" },
                    h(
                      "span",
                      { className: "ft-linked-text", title: linked?.title },
                      linked
                        ? h(React.Fragment, null, h("b", null, linked.kindLabel), " ", linked.title)
                        : "那条事项已经不在了",
                    ),
                    h(
                      "button",
                      { className: "ft-x", title: "解除关联", onClick: () => ops.update(n.id, { itemRef: null }) },
                      "×",
                    ),
                  )
                : h(ItemPicker, {
                    items: candidates,
                    placeholder: "关联一条事项…",
                    onPick: (it) => ops.update(n.id, { itemRef: itemRef(it), label: n.label || it.title }),
                  }),
            ),
            h(
              Prop,
              { label: "备注", top: true },
              h(DraftText, {
                key: n.id,
                value: n.note,
                rows: 2,
                placeholder: "证据、验证方法…",
                onCommit: (note) => ops.update(n.id, { note }),
              }),
            ),
          ),
        ),

      h(
        "section",
        { className: "ft-sec" },
        h("div", { className: "ft-sec-head" }, h("span", { className: "ft-sec-title" }, "分析")),
        h(
          "div",
          { className: `ft-verdict ft-verdict-${verdict.tone}` },
          h("span", { className: "ft-verdict-mark" }),
          verdict.text,
        ),
        leaves.length > 0 &&
          h(
            "div",
            { className: "ft-meter", "aria-hidden": true },
            ["confirmed", "ruled", "open"].map((k) =>
              counts[k] > 0 && h("span", { key: k, className: `ft-meter-${k}`, style: { flexGrow: counts[k] } }),
            ),
          ),
        leaves.length > 0 &&
          h(
            "div",
            { className: "ft-tally" },
            h("span", { className: "ft-st-confirmed" }, `确认 ${counts.confirmed}`),
            h("span", null, `排除 ${counts.ruled}`),
            h("span", null, `待验证 ${counts.open}`),
          ),
        roots.size > 0 && h(SolutionCard, { tree, roots, ops }),
        acts.total > 0 &&
          h(
            "div",
            { className: "ft-acts" },
            h("span", { className: "ft-acts-mark" }),
            "对策 ",
            h("b", null, `${acts.done}/${acts.total}`),
            " 完成",
            acts.overdue > 0 && h("span", { className: "ft-late" }, ` · ${acts.overdue} 条逾期`),
          ),
        cuts.sets.length > 0 &&
          h(
            React.Fragment,
            null,
            h(
              "div",
              { className: "ft-sub", title: "每一行凑齐了，顶事件就会发生；项数越少越该先查" },
              "可能的原因组合",
              h("span", { className: "ft-sub-n" }, cuts.truncated ? `前 ${cuts.sets.length}` : cuts.sets.length),
            ),
            h(
              "ol",
              { className: "ft-cuts", onPointerLeave: () => setHighlight(null) },
              cuts.sets.map((set) => {
                const st = cutSetStatus(tree, set);
                return h(
                  "li",
                  {
                    key: set.join(","),
                    className: `ft-cut ft-cut-${st}`,
                    onPointerEnter: () => setHighlight(set),
                    onClick: () => onSelect(set[0]),
                  },
                  h("span", { className: "ft-cut-order" }, set.length === 1 ? "单独" : `${set.length} 项`),
                  h(
                    "span",
                    { className: "ft-cut-body" },
                    set.map((id, j) =>
                      h(
                        React.Fragment,
                        { key: id },
                        j > 0 && h("span", { className: "ft-cut-and" }, " + "),
                        h("span", { className: `ft-cut-ev ft-st-${tree.nodes[id].status}` }, tree.nodes[id].label || "（未填写）"),
                      ),
                    ),
                  ),
                  h("span", { className: "ft-cut-st" }, st === "confirmed" ? "成立" : st === "ruled" ? "排除" : "待查"),
                );
              }),
            ),
          ),
      ),
    );
  }

  /**
   * 右栏「分析」里的解决方案卡：有根因就出现。
   * 没确认 → 「确认解决方案…」；确认过 → 日期、对策、撤回；之后树又改过 → 「重新确认…」
   */
  function SolutionCard({ tree, roots, ops }) {
    const c = tree.confirmation;
    const stale = isStale(tree);
    const actions = [...roots].flatMap((id) => actionsUnder(tree, id).filter((a) => a.actionStatus !== "ineffective"));
    return h(
      "div",
      { className: `ft-solution${c ? " ft-solution-done" : ""}` },
      h(
        "div",
        { className: "ft-solution-k" },
        c ? `解决方案已确认 · ${shortDay(localDay(new Date(c.at)))}` : `${roots.size} 个根因 · ${actions.length} 条对策`,
      ),
      actions.length > 0
        ? h(
            "ol",
            { className: "ft-solution-list" },
            actions.map((a) => h("li", { key: a.id }, a.label || "（未填写）")),
          )
        : h("div", { className: "ft-dim" }, "根因下还没有对策：确认时方案写「未制定」"),
      stale && h("div", { className: "ft-solution-stale" }, "确认后树又改过，事项里的结论还是旧的"),
      h(
        "div",
        { className: "ft-solution-btns" },
        (!c || stale) &&
          h("button", { className: "ft-btn ft-primary", onClick: () => ops.resolve() }, c ? "重新确认…" : "确认解决方案…"),
        c && !stale && h("button", { className: "ft-btn", onClick: () => ops.resolve() }, "查看"),
        c && h("button", { className: "ft-btn", onClick: () => ops.withdraw() }, "撤回"),
      ),
    );
  }

  function KindChip({ n }) {
    const k = isAction(n) ? "action" : kindOf(n);
    return h("span", { className: `ft-kind ft-kind-${k}` }, isAction(n) ? ROLE_LABELS.action : KIND_LABELS[k]);
  }

  function Prop({ label, top, children }) {
    return h(
      "div",
      { className: `ft-prop${top ? " ft-prop-top" : ""}` },
      h("span", { className: "ft-prop-label" }, label),
      h("div", { className: "ft-prop-value" }, children),
    );
  }

  function ItemPicker({ items, onPick, placeholder, className = "ft-picker", title }) {
    return h(
      "select",
      {
        className,
        value: "",
        disabled: items.length === 0,
        title: items.length === 0 ? "没有还没用上的事项" : title,
        onChange: (e) => {
          const it = items.find((x) => x.key === e.target.value);
          if (it) onPick(it);
        },
      },
      h("option", { value: "" }, placeholder),
      items.map((it) =>
        h("option", { key: it.key, value: it.key }, `[${it.kindLabel}] ${it.title}${it.closed ? "（已关闭）" : ""}`),
      ),
    );
  }

  /* ---------------- 整页 ---------------- */

  /** Esc 关掉弹窗（忙的时候不关） */
  function useEscape(onClose, busy) {
    useEffect(() => {
      const onKey = (e) => {
        if (e.key !== "Escape" || busy) return;
        e.stopPropagation();
        onClose();
      };
      window.addEventListener("keydown", onKey, true);
      return () => window.removeEventListener("keydown", onKey, true);
    }, [busy]);
  }

  /**
   * 确认解决方案。**不让人输入任何东西**：根因、因果链、排查步骤、对策都已经在树上了，
   * 这里只是摆出来看一眼，然后关闭事项、（可选）同步飞书。
   *
   * 事项结论由 resolutionText 合成；飞书拿到的是结构化的 buildAnalysis，
   * 由那边的 Agent 对着表格字段决定拆进哪几列。确认前事项的样子记在 tree.confirmation，撤回时恢复
   */
  function ResolveDialog({ tree, topItem, onClose, onDone }) {
    const canClose = !!topItem;
    const hasFeishu = api.commands.has("feishu-sync.push");
    const [closeIt, setCloseIt] = useState(canClose);
    const [toFeishu, setToFeishu] = useState(canClose && hasFeishu);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEscape(onClose, busy);

    // 摆出来的是「确认之后」的样子：待做 / 进行中的对策会被标成已完成
    const preview = useMemo(
      () => confirmSolution(withdrawSolution(tree), { item: null, feishu: false, now: "" }),
      [tree],
    );
    const a = preview.analysis;
    const flips = Object.keys(preview.tree.confirmation.actionPrev).length;
    const again = !!tree.confirmation;

    const submit = async () => {
      if (busy) return;
      setBusy(true);
      setError(null);
      const report = [];
      try {
        // 重新确认：先回到确认前（对策状态、事项快照都以第一次确认前为准）
        const base = withdrawSolution(state.store.trees.find((t) => t.id === tree.id) ?? tree);
        const firstItem = tree.confirmation?.item ?? (topItem ? { key: topItem.key, closed: topItem.closed, resolution: topItem.resolution } : null);
        const { tree: next, analysis } = confirmSolution(base, {
          item: closeIt ? firstItem : null,
          feishu: toFeishu,
          now: new Date().toISOString(),
        });
        mutateTree(tree.id, () => next);
        if (flips) report.push(`${flips} 条对策标为已完成`);
        if (closeIt && topItem) {
          await api.data.items.close(topItem.key, resolutionText(analysis));
          report.push(topItem.closed ? "事项结论已更新" : "事项已关闭");
        }
        if (toFeishu && topItem) {
          const r = await api.commands.run("feishu-sync.push", { key: topItem.key, analysis, sync: true });
          report.push(r?.syncing ? "正在后台同步到飞书" : `已加入飞书同步队列${r?.reason ? `（${r.reason}）` : ""}`);
        }
        onDone(report.join(" · ") || "解决方案已确认");
      } catch (e) {
        // 树上的确认已经落下，事项或飞书那一步失败：留在弹窗里让人看见，可以再点一次
        setError(e?.message ?? String(e));
        setBusy(false);
      }
    };

    const Block = ({ label, children }) =>
      h("section", { className: "ft-sum" }, h("div", { className: "ft-sum-k" }, label), children);

    return h(
      "div",
      { className: "ft-modal-mask", onPointerDown: () => !busy && onClose() },
      h(
        "div",
        {
          className: "ft-modal ft-resolve",
          role: "dialog",
          "aria-label": "确认解决方案",
          onPointerDown: (e) => e.stopPropagation(),
          onKeyDown: (e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          },
        },
        h("header", { className: "ft-resolve-head" }, h("h3", null, a.problem)),
        h("p", { className: "ft-resolve-note" }, again ? "按现在的树重新确认，事项结论会换成新的。" : "以下内容都来自树上，确认后写进事项结论。"),

        h(
          Block,
          { label: "根因" },
          h(
            "div",
            { className: "ft-sum-roots" },
            a.rootCauses.map((r, i) => h("span", { key: i, className: "ft-node-root ft-sum-root" }, r.label)),
          ),
        ),
        h(
          Block,
          { label: "因果链" },
          a.rootCauses.map((r, i) =>
            h(
              "ol",
              { key: i, className: "ft-chain", "aria-label": "因果链" },
              r.chain.map((label, j) =>
                h(
                  "li",
                  { key: j, className: j === 0 ? "ft-chain-top" : j === r.chain.length - 1 ? "ft-chain-root" : "" },
                  label,
                ),
              ),
            ),
          ),
        ),
        h(
          Block,
          { label: "解决方案" },
          a.solution.length
            ? h(
                "ol",
                { className: "ft-sum-sol" },
                a.solution.map((x, i) => h("li", { key: i }, x)),
              )
            : h("div", { className: "ft-dim" }, "未制定 —— 根因下还没有对策。可以先确认，之后加了对策再「重新确认」"),
          flips > 0 && h("div", { className: "ft-dim ft-sum-flip" }, `确认后，其中 ${flips} 条待做 / 进行中的对策标为已完成`),
        ),
        h(
          Block,
          { label: "解决步骤（排查过程）" },
          h("pre", { className: "ft-sum-steps" }, a.steps.join("\n") || "（树上还没有事件）"),
        ),

        h(
          "div",
          { className: "ft-resolve-opts" },
          h(
            "label",
            { className: canClose ? "" : "ft-off" },
            h("input", { type: "checkbox", checked: closeIt, disabled: !canClose, onChange: (e) => setCloseIt(e.target.checked) }),
            canClose
              ? h(React.Fragment, null, topItem.closed ? "更新事项「" : "关闭事项「", h("b", null, topItem.title), topItem.closed ? "」的结论" : "」，标为已完成")
              : "这棵树没有关联事项，只在故障树里记为已确认",
          ),
          hasFeishu &&
            h(
              "label",
              { className: canClose ? "" : "ft-off" },
              h("input", { type: "checkbox", checked: toFeishu, disabled: !canClose, onChange: (e) => setToFeishu(e.target.checked) }),
              "同步到飞书：问题、根因、因果链、解决步骤和方案",
            ),
        ),
        error && h("div", { className: "ft-resolve-err" }, error),
        h(
          "footer",
          { className: "ft-resolve-foot" },
          h("span", { className: "ft-dim" }, "⌘↵ 确认 · 之后可以在右栏撤回"),
          h("button", { className: "ft-btn", onClick: onClose, disabled: busy }, "取消"),
          h(
            "button",
            { className: "ft-btn ft-primary", onClick: () => void submit(), disabled: busy, autoFocus: true },
            busy ? "处理中…" : again ? "重新确认" : "确认",
          ),
        ),
      ),
    );
  }

  /** 插件自己的确认框：桌面应用的 WebView 里 window.confirm 不一定弹得出来 */
  function ConfirmDialog({ title, body, okLabel, danger, onOk, onCancel }) {
    useEscape(onCancel, false);
    return h(
      "div",
      { className: "ft-modal-mask", onPointerDown: onCancel },
      h(
        "div",
        { className: "ft-modal ft-confirm", role: "alertdialog", "aria-label": title, onPointerDown: (e) => e.stopPropagation() },
        h("h3", null, title),
        body && h("p", null, body),
        h(
          "footer",
          { className: "ft-resolve-foot" },
          h("span", { className: "ft-dim" }),
          h("button", { className: "ft-btn", onClick: onCancel }, "取消"),
          h("button", { className: `ft-btn ${danger ? "ft-danger-solid" : "ft-primary"}`, onClick: onOk, autoFocus: true }, okLabel),
        ),
      ),
    );
  }

  function FaultTreeView() {
    useShared();
    const [itemsVersion, setItemsVersion] = useState(0);
    useEffect(() => api.data.items.subscribe(() => setItemsVersion((v) => v + 1)), []);
    const items = useMemo(() => api.data.items.list(), [itemsVersion]);

    const [selected, setSelected] = useState(null);
    const [editing, setEditing] = useState(null);
    const [highlight, setHighlight] = useState(null);
    const [copied, setCopied] = useState(false);
    const [listOpen, setListOpen] = useState(false);
    /** 「确认解决方案」弹窗开着 */
    const [resolving, setResolving] = useState(false);
    const [doneMsg, setDoneMsg] = useState(null);
    /** 要确认的危险动作：{ kind: "delete", tree } | { kind: "withdraw" } */
    const [ask, setAsk] = useState(null);

    const project = api.data.project();
    const trees = project ? treesOf(project.id) : [];
    const tabs = trees.filter((t) => !t.tabClosed);
    const tree = tabs.find((t) => t.id === state.activeTree) ?? tabs[0] ?? null;

    // 换树时清掉选中
    useEffect(() => {
      setSelected(tree ? tree.root : null);
      setEditing(null);
      setHighlight(null);
      setResolving(false);
      setDoneMsg(null);
    }, [tree?.id]);
    // 选中的节点被删 / 被撤销掉了
    useEffect(() => {
      if (tree && selected && !tree.nodes[selected]) setSelected(tree.root);
    }, [tree, selected]);

    const canvasFocus = () =>
      setTimeout(() => document.querySelector('[data-plugin="fault-tree"] .ft-canvas, .ft-canvas')?.focus(), 0);

    const ops = useMemo(() => {
      if (!tree) return null;
      const id = tree.id;
      const current = () => state.store.trees.find((t) => t.id === id);
      const addWith = (fn) => {
        const t = current();
        if (!t) return;
        const r = fn(t);
        if (!r.id) return;
        // 手动摆过位置的树：新框落位后就钉住，之后不会因为别的改动挪窝
        const next = isManual(r.tree) ? placeNodes(r.tree, layoutTree(r.tree, measured[id]).pos) : r.tree;
        mutateTree(id, () => next);
        setSelected(r.id);
        if (!r.tree.nodes[r.id].label) setEditing(r.id);
      };
      return {
        addChild: (nid, init) => addWith((t) => addChild(t, nid, { at: localDay(), ...init })),
        addSibling: (nid, init) => addWith((t) => addSibling(t, nid, { at: localDay(), ...init })),
        addAction: (nid) => addWith((t) => addChild(t, nid, { at: localDay(), role: "action" })),
        addParent: (nid) => addWith((t) => addParent(t, nid, { at: localDay() })),
        removeLayer: (nid) => {
          const t = current();
          if (!t || !canRemoveLayer(t, nid)) return;
          const next = parentOf(t, nid)?.id ?? causeKids(t, t.nodes[nid])[0];
          mutateTree(id, (x) => removeLayer(x, nid));
          setSelected(next);
          canvasFocus();
        },
        /** 拖动、改大小、自动排列：一次手势一步撤销 */
        apply: (fn) => mutateTree(id, fn),
        update: (nid, patch) => mutateTree(id, (t) => updateNode(t, nid, patch)),
        resolve: () => setResolving(true),
        withdraw: () => setAsk({ kind: "withdraw" }),
        move: (nid, d) => mutateTree(id, (t) => moveNode(t, nid, d)),
        remove: (nid) => {
          const t = current();
          if (!t || nid === t.root) return;
          const parent = parentOf(t, nid);
          const sibs = parent?.children ?? [];
          const i = sibs.indexOf(nid);
          mutateTree(id, (x) => removeNode(x, nid));
          setSelected(sibs[i + 1] ?? sibs[i - 1] ?? parent?.id ?? t.root);
          canvasFocus();
        },
        undo: () => step(undo, redo),
        redo: () => step(redo, undo),
      };
    }, [tree?.id]);

    if (!project) {
      return h("div", { className: "ft-root ft-center" }, "先打开一个项目。");
    }
    if (!state.loaded) {
      return h("div", { className: "ft-root ft-center" }, "正在读取…");
    }

    const open = (id) => {
      state.activeTree = id;
      if (trees.find((t) => t.id === id)?.tabClosed) setTabOpen(id, true);
      else notify();
    };
    const closeTab = (t) => {
      if (state.activeTree === t.id || tree?.id === t.id) {
        const i = tabs.findIndex((x) => x.id === t.id);
        state.activeTree = (tabs[i + 1] ?? tabs[i - 1])?.id ?? null;
      }
      setTabOpen(t.id, false);
    };

    /**
     * 撤回：树上的对策状态改回去；事项恢复成确认前（原来没关 → 重开；原来就关着 → 结论改回原样）；
     * 飞书不动，队列里那条会因为事项变了而显示「有变更」，要不要同步由人决定
     */
    const withdraw = async () => {
      const t = tree;
      const c = t?.confirmation;
      setAsk(null);
      if (!c) return;
      mutateTree(t.id, withdrawSolution);
      const report = ["解决方案已撤回"];
      try {
        if (c.item) {
          if (c.item.closed) await api.data.items.close(c.item.key, c.item.resolution ?? "");
          else await api.data.items.reopen(c.item.key);
          report.push(c.item.closed ? "事项结论已改回原样" : "事项已重新打开");
        }
        if (c.feishu && api.commands.has("feishu-sync.push")) {
          await api.commands.run("feishu-sync.push", { key: c.item?.key, analysis: null, sync: false });
          report.push("飞书队列里标为有变更，没有自动同步");
        }
      } catch (e) {
        report.push(`事项没能恢复：${e?.message ?? e}`);
      }
      setDoneMsg(report.join(" · "));
    };

    const header = h(
      "header",
      { className: "ft-bar" },
      h("span", { className: "ft-h1" }, "故障树"),
      h(
        "button",
        {
          className: `ft-btn ft-list-btn${listOpen ? " ft-on" : ""}`,
          title: "查看这个项目的全部故障树，按时间或任务筛选",
          "aria-expanded": listOpen,
          onClick: () => setListOpen((v) => !v),
        },
        h("span", { className: "ft-list-icon", "aria-hidden": true }),
        "列表",
        h("span", { className: "ft-count" }, trees.length),
      ),
      h(
        "div",
        { className: "ft-tabs", role: "tablist" },
        tabs.map((t) => {
          const ev = evaluate(t)[t.root];
          const on = tree?.id === t.id;
          return h(
            "div",
            {
              key: t.id,
              role: "tab",
              tabIndex: 0,
              "aria-selected": on,
              className: `ft-tab${on ? " ft-on" : ""}`,
              title: treeTitle(t),
              onClick: () => open(t.id),
              onKeyDown: (e) => e.key === "Enter" && open(t.id),
            },
            h("span", { className: `ft-tab-dot ft-dot-${ev}` }),
            h("span", { className: "ft-tab-text" }, treeTitle(t)),
            h(
              "button",
              {
                className: "ft-tab-x",
                title: "关闭这个标签（树还在，「列表」里能再打开）",
                "aria-label": `关闭「${treeTitle(t)}」标签`,
                onClick: (e) => {
                  e.stopPropagation();
                  closeTab(t);
                },
              },
              "×",
            ),
          );
        }),
        h(
          "button",
          {
            className: "ft-tab ft-tab-new",
            title: "不从事项出发，直接写一个顶事件",
            onClick: () => createTree("", null),
          },
          "＋ 新建",
        ),
      ),
      tree &&
        h(
          "div",
          { className: "ft-bar-right" },
          h(
            "button",
            {
              className: "ft-btn",
              title: "把整棵树复制成缩进大纲，贴进周报或邮件",
              onClick: async () => {
                try {
                  await navigator.clipboard.writeText(outline(tree));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch (e) {
                  api.log("复制失败", e);
                }
              },
            },
            copied ? "✓ 已复制" : "复制大纲",
          ),
        ),
      listOpen &&
        h(TreeList, {
          trees,
          items,
          activeId: tree?.id,
          onOpen: (id) => {
            open(id);
            setListOpen(false);
          },
          onDelete: (t) => setAsk({ kind: "delete", tree: t }),
          onClose: () => setListOpen(false),
        }),
    );

    const askDialog =
      ask?.kind === "delete"
        ? h(ConfirmDialog, {
            title: `删除故障树「${treeTitle(ask.tree)}」？`,
            body: "整棵树和它上面的对策都会删掉，不能撤销。关联的事项不受影响。只是想收起来的话，点标签上的 ×。",
            okLabel: "删除",
            danger: true,
            onOk: () => {
              deleteTree(ask.tree);
              setAsk(null);
            },
            onCancel: () => setAsk(null),
          })
        : ask?.kind === "withdraw"
          ? h(ConfirmDialog, {
              title: "撤回解决方案？",
              body: tree?.confirmation?.item
                ? tree.confirmation.item.closed
                  ? "对策状态改回确认前；事项的结论改回确认前的那句。飞书上的记录不动。"
                  : `对策状态改回确认前；事项重新打开、清掉结论${tree.confirmation.item.key.startsWith("blocker:") ? "（阻碍不会重新打开，只清结论）" : ""}。飞书上的记录不动。`
                : "对策状态改回确认前。",
              okLabel: "撤回",
              onOk: () => void withdraw(),
              onCancel: () => setAsk(null),
            })
          : null;

    if (!tree) {
      if (trees.length > 0) {
        // 有树，只是标签都关了
        return h(
          "div",
          { className: "ft-root" },
          header,
          h(
            "div",
            { className: "ft-empty-state" },
            h("h2", null, "标签都关掉了"),
            h("p", null, `这个项目有 ${trees.length} 棵故障树，从「列表」里打开一棵接着看。`),
            h("button", { className: "ft-btn ft-primary", onClick: () => setListOpen(true) }, "打开列表"),
          ),
          askDialog,
        );
      }
      return h(
        "div",
        { className: "ft-root" },
        header,
        h(
          "div",
          { className: "ft-empty-state" },
          h(EmptyArt),
          h("h2", null, "从一个问题出发，往下问「为什么」"),
          h(
            "p",
            null,
            "在「事项」页对一条问题或阻碍点 ⋯ →「建故障树分析」，它就成为顶事件。",
            h("br"),
            "然后一层层往下问原因，逐个确认或排除。",
          ),
          h("button", { className: "ft-btn ft-primary", onClick: () => createTree("", null) }, "直接新建一棵"),
        ),
      );
    }

    const usedRefs = new Set(Object.values(tree.nodes).map((x) => x.itemRef).filter(Boolean));
    const candidates = items.filter((it) => !usedRefs.has(itemRef(it)));
    const source = sourceNode(tree);
    const topRef = source.itemRef;
    const topItem = topRef ? items.find((it) => itemRef(it) === topRef) : null;

    return h(
      "div",
      { className: "ft-root" },
      header,
      topItem &&
        h(
          "div",
          { className: "ft-source" },
          source.id === tree.root ? "顶事件来自事项 " : "这棵树从事项建起 ",
          h("b", null, topItem.kindLabel),
          ` · ${topItem.day}`,
          topItem.taskName ? ` · 任务：${topItem.taskName}` : "",
          topItem.personName ? ` · ${topItem.personName}` : "",
          topItem.closed ? " · 已关闭" : "",
        ),
      h(
        "div",
        { className: "ft-body" },
        h(Canvas, {
          key: tree.id,
          tree,
          selected,
          onSelect: (id) => {
            setSelected(id);
            setEditing(null);
          },
          editing,
          setEditing: (id) => {
            setEditing(id);
            if (id == null) canvasFocus();
          },
          highlight,
          ops,
          candidates,
        }),
        h(Inspector, {
          tree,
          selected,
          items,
          candidates,
          onSelect: setSelected,
          setHighlight,
          ops,
        }),
      ),
      doneMsg &&
        h(
          "div",
          { className: "ft-toast", role: "status" },
          h("span", null, "✓ ", doneMsg),
          h("button", { className: "ft-x", "aria-label": "关闭提示", onClick: () => setDoneMsg(null) }, "×"),
        ),
      resolving &&
        rootCauses(tree).size > 0 &&
        h(ResolveDialog, {
          tree,
          topItem,
          onClose: () => setResolving(false),
          onDone: (msg) => {
            setResolving(false);
            setDoneMsg(msg);
          },
        }),
      askDialog,
    );
  }

  /** 按建树日期、关联任务筛 */
  function TreeList({ trees, items, activeId, onOpen, onDelete, onClose }) {
    const [f, setF] = useState({ from: "", to: "", task: "" });
    const byRef = useMemo(() => new Map(items.map((it) => [itemRef(it), it])), [items]);
    const tasks = useMemo(() => {
      const names = new Map(items.filter((it) => it.taskId != null).map((it) => [it.taskId, it.taskName]));
      const used = new Set(trees.flatMap((t) => [...treeTasks(t, byRef)]));
      return [...used].map((id) => ({ id, name: names.get(id) || `任务 ${id}` }));
    }, [trees, items, byRef]);
    const rows = filterTrees(trees, f, byRef);
    const filtered = f.from || f.to || f.task;
    const set = (patch) => setF((x) => ({ ...x, ...patch }));

    useEffect(() => {
      const onKey = (e) => e.key === "Escape" && onClose();
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }, [onClose]);

    return h(
      React.Fragment,
      null,
      h("div", { className: "ft-scrim", onClick: onClose }),
      h(
        "div",
        { className: "ft-list", role: "dialog", "aria-label": "故障树列表" },
        h(
          "div",
          { className: "ft-list-filters" },
          h(
            "label",
            { className: "ft-filter" },
            h("span", null, "加入时间"),
            h("input", { type: "date", className: "ft-date", value: f.from, max: f.to || undefined, onChange: (e) => set({ from: e.target.value }), "aria-label": "起始日期" }),
            h("span", { className: "ft-filter-dash" }, "–"),
            h("input", { type: "date", className: "ft-date", value: f.to, min: f.from || undefined, onChange: (e) => set({ to: e.target.value }), "aria-label": "结束日期" }),
          ),
          h(
            "label",
            { className: "ft-filter" },
            h("span", null, "任务"),
            h(
              "select",
              { className: "ft-picker", value: f.task, onChange: (e) => set({ task: e.target.value }), "aria-label": "按任务筛选" },
              h("option", { value: "" }, "全部任务"),
              tasks.map((t) => h("option", { key: t.id, value: String(t.id) }, t.name)),
              h("option", { value: "none" }, "没关联任务的"),
            ),
          ),
          filtered && h("button", { className: "ft-clear", onClick: () => setF({ from: "", to: "", task: "" }) }, "清除"),
        ),
        rows.length === 0
          ? h("p", { className: "ft-list-empty" }, trees.length === 0 ? "还没有故障树" : "没有符合条件的故障树")
          : h(
              "ul",
              { className: "ft-list-rows" },
              rows.map((t) => {
                const st = evaluate(t)[t.root];
                const taskNames = [...treeTasks(t, byRef)].map((id) => tasks.find((x) => x.id === id)?.name).filter(Boolean);
                const count = Object.keys(t.nodes).length;
                return h(
                  "li",
                  {
                    key: t.id,
                    className: `ft-list-row${t.id === activeId ? " ft-on" : ""}`,
                    onClick: () => onOpen(t.id),
                  },
                  h("span", { className: `ft-tab-dot ft-dot-${st}` }),
                  h(
                    "span",
                    { className: "ft-list-main" },
                    h("span", { className: "ft-list-title" }, treeTitle(t)),
                    h(
                      "span",
                      { className: "ft-list-meta" },
                      h("span", { className: "ft-mono" }, localDay(new Date(t.createdAt))),
                      taskNames.length > 0 && h("span", null, taskNames.join("、")),
                      h("span", null, `${count} 个事件`),
                    ),
                  ),
                  h("span", { className: `ft-list-st ft-st-${st}` }, st === "confirmed" ? "已成立" : st === "ruled" ? "已排除" : "分析中"),
                  h(
                    "button",
                    {
                      className: "ft-tab-x ft-list-x",
                      title: "删除这棵树",
                      "aria-label": `删除「${treeTitle(t)}」`,
                      onClick: (e) => {
                        e.stopPropagation();
                        onDelete(t);
                      },
                    },
                    "×",
                  ),
                );
              }),
            ),
      ),
    );
  }

  function EmptyArt() {
    // 顶事件 → 两个原因
    const rect = (x, y, w, extra) => h("rect", { x, y, width: w, height: 20, rx: 4, fill: "none", stroke: "currentColor", ...extra });
    return h(
      "svg",
      { width: 120, height: 92, viewBox: "0 0 120 92", className: "ft-empty-art", "aria-hidden": true },
      rect(30, 2, 60),
      h("path", { d: "M60,22 V46 H28 V68 M60,46 H92 V68", fill: "none", stroke: "currentColor" }),
      rect(6, 68, 44),
      rect(70, 68, 44, { fill: "var(--ft-hot)", stroke: "var(--ft-hot)" }),
    );
  }

  api.views.register(
    {
      type: "fault-tree.view",
      label: "故障树",
      hint: "这个问题到底是怎么发生的 —— 从顶事件拆到基本原因，逐个验证、排除",
    },
    FaultTreeView,
  );
}

/** onload 里接上；没加载过就什么都不做 */
let flushPending = () => Promise.resolve();

export function onunload() {
  void flushPending();
  flushPending = () => Promise.resolve();
}
