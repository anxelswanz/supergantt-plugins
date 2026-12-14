/**
 * 宿主交给插件的 api。onload 时设一次，其余模块从这里取 ——
 * 模块顶层不要用它（那时还没设上），只在函数里用。
 */

import type { PluginApi } from "../../../sdk/types";

let current: PluginApi | null = null;

export function setApi(api: PluginApi | null): void {
  current = api;
}

export function host(): PluginApi {
  if (!current) throw new Error("AI 复盘插件还没加载");
  return current;
}
