/**
 * AI 复盘插件入口。
 *
 * 「复盘」视图回答**差在哪**（算出来的），这里回答**为什么、下次怎么办**（问出来、写出来的）：
 * Claude 读项目快照，问十道题，把回答写成一份可以发给团队的复盘文档。
 *
 * 源码在 src/，scripts/build.mjs 打成 main.js（React 用宿主那一份，见 sdk/react-shim.ts）。
 */

import { bindReact } from "../../../sdk/react-shim";
import type { PluginApi } from "../../../sdk/types";
import { setApi } from "./host";
import { useAiReviewStore } from "./store";
import { AiReviewView } from "./View";

export function onload(api: PluginApi): void {
  bindReact(api.react);
  setApi(api);
  api.views.register(
    {
      type: "ai-review.view",
      label: "AI 复盘",
      hint: "Claude 问十道题，写出根因分析和可沉淀的 SOP、避坑清单",
    },
    AiReviewView,
  );
}

export function onunload(): void {
  // 宿主会回收视图和 ai.ask 起的进程；这里把列表清掉，重新启用时从存储读回
  useAiReviewStore.setState({ projectId: null, reviews: [], running: {}, errors: {}, selected: null });
  setApi(null);
}
