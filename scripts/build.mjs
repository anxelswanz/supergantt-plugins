// 打包要编译的插件：plugins/<id>/src/index.ts(x) → plugins/<id>/main.js；
// 有 src/styles.css 的再用 Tailwind 编译成 plugins/<id>/styles.css。
//
//   npm run build            全部
//   npm run build ai-review  只打一个
//   npm run build -- --watch 改了就重打（开发者模式下配合宿主的「重新加载」）
//
// 没有 src/ 的插件（单文件手写的）不动。
//
// - React 不打进包：插件必须用宿主那一份（两份 React 的 hooks 互不相认），
//   `react` 和 `react/jsx-runtime` 都指到 sdk/ 里的转发层，入口先 bindReact(api.react)
// - 产物不含 import：宿主从 Blob URL 加载入口，没有模块解析
// - 产物是确定的：同样的源码打出同样的字节，发布时的 sha256 才有意义
// - Tailwind 只出工具类，主题值内联成具体数，不往 :root 写变量 —— 否则会把宿主的字体等设置盖掉

import { existsSync, readFileSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as esbuild from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { PLUGINS_DIR, pluginIds } from "./lib.mjs";

const SDK = new URL("../sdk/", import.meta.url).pathname;
const args = process.argv.slice(2);
const watch = args.includes("--watch");
const only = args.filter((a) => !a.startsWith("--"));

const entryOf = (id) =>
  ["index.tsx", "index.ts"].map((f) => join(PLUGINS_DIR, id, "src", f)).find((f) => existsSync(f)) ?? null;

const ids = (only.length ? only : pluginIds()).filter((id) => entryOf(id));
if (ids.length === 0) {
  console.log("没有要打包的插件（插件目录下有 src/index.ts(x) 的才打）");
  process.exit(0);
}

async function buildCss(id) {
  const srcDir = join(PLUGINS_DIR, id, "src");
  const input = join(srcDir, "styles.css");
  if (!existsSync(input)) return;
  const css = readFileSync(input, "utf8");
  const compiler = await compile(css, { base: srcDir, onDependency() {} });
  const scanner = new Scanner({ sources: [{ base: srcDir, pattern: "**/*", negated: false }] });
  const out = compiler.build(scanner.scan());
  writeFileSync(join(PLUGINS_DIR, id, "styles.css"), out);
}

const optionsOf = (id) => ({
  entryPoints: [entryOf(id)],
  outfile: join(PLUGINS_DIR, id, "main.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: { react: join(SDK, "react-shim.ts"), "react/jsx-runtime": join(SDK, "jsx-shim.ts") },
  legalComments: "none",
  charset: "utf8",
  banner: { js: "// 由 scripts/build.mjs 从 src/ 打包生成，不要手改" },
  logLevel: "warning",
  plugins: [
    {
      // 改了样式类名也要重出 CSS
      name: "tailwind",
      setup(b) {
        b.onEnd(async (r) => {
          if (r.errors.length === 0) await buildCss(id);
        });
      },
    },
  ],
});

for (const id of ids) {
  if (watch) {
    const ctx = await esbuild.context(optionsOf(id));
    await ctx.watch();
    console.log(`${id}：监听中`);
  } else {
    await esbuild.build(optionsOf(id));
    const out = join(PLUGINS_DIR, id, "main.js");
    console.log(`${id}/main.js  ${(statSync(out).size / 1024).toFixed(1)} KB`);
  }
}
