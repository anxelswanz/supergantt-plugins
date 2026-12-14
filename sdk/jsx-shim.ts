/**
 * `jsx: "automatic"` 编译出来的 `react/jsx-runtime` 指到这里，转给宿主的 React（见 react-shim.ts）。
 * 不是 sdk 同步出来的文件，是插件仓库自己的。
 */

import React from "./react-shim";

type Props = Record<string, unknown> & { children?: unknown };

export function jsx(type: unknown, props: Props, key?: unknown) {
  const p = key === undefined ? props : { ...props, key };
  return (React.createElement as (t: unknown, p: unknown) => unknown)(type, p);
}
export const jsxs = jsx;
export const Fragment = Symbol.for("react.fragment");
