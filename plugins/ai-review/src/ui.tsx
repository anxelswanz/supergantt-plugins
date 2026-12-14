/**
 * 宿主里那几个小部件（Popover、ExportButton）插件拿不到，这里各写一个够用的。
 * 样式类名和宿主一致，由插件自己的 Tailwind 编译进 styles.css。
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { host } from "./host";

/** 跟着锚点、贴在它下方的浮层。点外面、按 Esc 关 */
export function Popover({
  anchor,
  open,
  onClose,
  width,
  children,
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  width: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    setPos({ left, top: r.bottom + 6 });
  }, [open, anchor, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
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
  return (
    <div
      ref={ref}
      role="dialog"
      className="fixed z-50 rounded-xl border border-[var(--rule)] bg-[var(--surface)] py-1 shadow-xl"
      style={{ left: pos.left, top: pos.top, width }}
    >
      {children}
    </div>
  );
}

export interface ExportFormat {
  label: string;
  hint?: string;
  run: () => Promise<{ path: string | null }>;
}

/** 「下载 ▾」：点开选格式，导完在按钮旁说一句存到哪了 */
export function ExportButton({ label, title, formats }: { label: string; title?: string; formats: ExportFormat[] }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const run = async (f: ExportFormat) => {
    setOpen(false);
    setMsg(null);
    try {
      const { path } = await f.run();
      if (path) setMsg({ text: `已存到 ${path}`, error: false });
    } catch (e) {
      setMsg({ text: `导出失败：${(e as Error)?.message ?? e}`, error: true });
    }
  };

  return (
    <span className="flex items-center gap-2">
      {msg && (
        <span
          className={`max-w-[18rem] truncate text-[10px] ${msg.error ? "text-[var(--danger)]" : "text-[var(--text-dim)]"}`}
          title={msg.text}
        >
          {msg.text}
        </span>
      )}
      <button
        ref={setAnchor}
        title={title}
        onClick={() => setOpen((v) => !v)}
        className="rounded-lg border border-[var(--rule)] px-3 py-1.5 text-xs text-[var(--text-dim)] transition-colors hover:text-[var(--text)]"
      >
        {label} ▾
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={220}>
        {formats.map((f) => (
          <button
            key={f.label}
            onClick={() => void run(f)}
            className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-[var(--row-hover)]"
          >
            <span className="block text-xs text-[var(--text)]">{f.label}</span>
            {f.hint && <span className="block text-[10px] text-[var(--text-dim)]">{f.hint}</span>}
          </button>
        ))}
      </Popover>
    </span>
  );
}

/**
 * 当前项目和任务数。宿主每次任务变化都会通知（换项目也是），
 * 快照按「项目 id + 任务数」拼，没变就不重渲染
 */
export function useProject(): { id: number; name: string; taskCount: number } | null {
  const key = useSyncExternalStore(
    (fn) => host().data.tasks.subscribe(fn),
    () => {
      const p = host().data.project();
      return p ? `${p.id}\u0000${p.name}\u0000${host().data.tasks.list().length}` : "";
    },
  );
  // 同一个 key 返回同一个对象：调用方会把它放进 useEffect 的依赖里
  return useMemo(() => {
    if (!key) return null;
    const [id, name, count] = key.split("\u0000");
    return { id: Number(id), name, taskCount: Number(count) };
  }, [key]);
}
