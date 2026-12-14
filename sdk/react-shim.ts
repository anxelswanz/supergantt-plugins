/**
 * 打包插件（scripts/build.mjs）时，`import ... from "react"` 都指到这里。
 *
 * 插件不能自带一份 React：两份 React 的 hooks 互相不认，宿主渲染插件视图时会直接报错。
 * 所以这里只是一层转发，真正的 React 是宿主在 onload(api) 时给的 api.react —— 入口第一件事
 * 就是 bindReact(api.react)。模块顶层不要调用任何 React 函数（那时还没绑上）。
 *
 * 不是 sdk 同步出来的文件，是插件仓库自己的。
 */

import type * as ReactNS from "react";

type R = typeof ReactNS;
let R: R | null = null;

export function bindReact(react: R): void {
  R = react;
}

const r = (): R => {
  if (!R) throw new Error("React 还没绑上：插件入口要先调用 bindReact(api.react)");
  return R;
};

// 默认导出：一个转发对象。`React.createElement`、zustand 里的 `React.useSyncExternalStore` 都走它
const proxy = new Proxy({} as R, { get: (_t, key) => (r() as unknown as Record<PropertyKey, unknown>)[key] });
export default proxy;

export const createElement: R["createElement"] = (...a: Parameters<R["createElement"]>) =>
  (r().createElement as (...x: unknown[]) => ReturnType<R["createElement"]>)(...a);
export const Fragment = Symbol.for("react.fragment") as unknown as R["Fragment"];
export const useState: R["useState"] = ((...a: unknown[]) => (r().useState as (...x: unknown[]) => unknown)(...a)) as R["useState"];
export const useEffect: R["useEffect"] = (...a) => r().useEffect(...a);
export const useLayoutEffect: R["useLayoutEffect"] = (...a) => r().useLayoutEffect(...a);
export const useMemo: R["useMemo"] = (...a) => r().useMemo(...a);
export const useCallback: R["useCallback"] = (...a) => r().useCallback(...a);
export const useRef: R["useRef"] = ((...a: unknown[]) => (r().useRef as (...x: unknown[]) => unknown)(...a)) as R["useRef"];
export const useReducer: R["useReducer"] = ((...a: unknown[]) => (r().useReducer as (...x: unknown[]) => unknown)(...a)) as R["useReducer"];
export const useSyncExternalStore: R["useSyncExternalStore"] = (...a) => r().useSyncExternalStore(...a);
export const useDebugValue: R["useDebugValue"] = (...a) => r().useDebugValue(...a);
export const useId: R["useId"] = () => r().useId();
