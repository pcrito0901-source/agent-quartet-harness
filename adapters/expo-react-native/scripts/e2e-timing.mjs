#!/usr/bin/env node
/**
 * 全件の時間の上位 —— Playwright の json reporter の結果から、ファイル別 ・ 本別の時間の上位を出す台本。
 *
 *   node scripts/e2e-timing.mjs <結果.json> [<結果.json> …] [--top 10] [--over 60]
 *
 * なぜ:
 *   実運用（2026-12-09）の合格の前の全件は 4時間13分かかり、重いファイルの上位12個が時間の52%を使っていた。
 *   3つ並べて落ちた9本は、どれも5分の時間切れだった。どこが重いかを毎回数で見ないと、テストは黙って重くなる。
 *
 * 入力:
 *   Playwright を `--reporter=json`（または `--reporter=line,json`）で走らせた結果の JSON。
 *   並べる組と1本ずつの組を別々に走らせたなら、両方のファイルを並べて渡す（合わせて数える）。
 *   書き出し先は環境変数 PLAYWRIGHT_JSON_OUTPUT_NAME で決める。
 *
 * 出すもの（Markdown。評価の文書にそのまま写す）:
 *   - 走行の時間（各 JSON の stats.duration の合計）・ 本数と状態 ・ 本の時間の合計
 *   - 60秒（--over）を超えた本の数 ・ 時間切れの本の数
 *   - ファイル別の上位（本の時間の合計と、その割合 ・ 累計）
 *   - 本別の上位（1回の試行のいちばん長い時間）
 *   - 時間切れの本の一覧（1本ずつの組の名簿に入れる候補）
 *
 * 数え方:
 *   「本の時間」は、その本のすべての試行（取り直しを含む）の duration の合計。
 *   並べて走らせると、本の時間の合計は走行の時間より長くなる。割合は本の時間の合計に対する割合。
 *   「60秒を超えた本」は、1回の試行の duration がいちばん長いものが --over を超えた本。
 *
 * 読むだけ。ファイルは書かない。
 */
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = Number(argv[i + 1]);
  if (!Number.isFinite(v) || v <= 0) {
    console.error(`--${name} には正の数を渡してください`);
    process.exit(2);
  }
  return v;
};
const top = opt("top", 10);
const overSec = opt("over", 60);
const files = argv.filter((a, i) => !a.startsWith("--") && !["--top", "--over"].includes(argv[i - 1]));

if (files.length === 0) {
  console.error("使い方: node scripts/e2e-timing.mjs <結果.json> [<結果.json> …] [--top 10] [--over 60]");
  process.exit(2);
}

/** ミリ秒を「1時間02分」「3分20秒」「45秒」の形にする */
const fmt = (ms) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}時間${String(m).padStart(2, "0")}分`;
  if (m > 0) return `${m}分${String(r).padStart(2, "0")}秒`;
  return `${r}秒`;
};
const pct = (part, whole) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "-");
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

const tests = [];
let wallMs = 0;

/** suite を下へたどり、spec ごとの test を集める。titles は describe の題名の並び */
const walk = (suite, titles, fileHint) => {
  const file = suite.file || fileHint;
  for (const spec of suite.specs || []) {
    for (const t of spec.tests || []) {
      const results = t.results || [];
      const total = results.reduce((a, r) => a + (r.duration || 0), 0);
      const max = results.reduce((a, r) => Math.max(a, r.duration || 0), 0);
      tests.push({
        file: spec.file || file || "(不明)",
        line: spec.line,
        title: [...titles, spec.title].filter(Boolean).join(" › "),
        project: t.projectName || "",
        total,
        max,
        status: t.status || "unknown",
        timedOut: results.some((r) => r.status === "timedOut"),
        tries: results.length,
      });
    }
  }
  for (const child of suite.suites || []) {
    // ファイルの段の suite（題名がファイル名）は題名に入れない
    const isFileLevel = !titles.length && child.title === (child.file || file);
    walk(child, isFileLevel ? titles : [...titles, child.title], file);
  }
};

for (const f of files) {
  let report;
  try {
    report = JSON.parse(fs.readFileSync(f, "utf8"));
  } catch (e) {
    console.error(`${f} を JSON として読めません: ${e.message}`);
    process.exit(2);
  }
  wallMs += report.stats?.duration || 0;
  for (const s of report.suites || []) walk(s, [], s.file);
}

if (tests.length === 0) {
  console.error("本が1本も見つかりません（Playwright の json reporter の出力か確かめてください）");
  process.exit(1);
}

const sumMs = tests.reduce((a, t) => a + t.total, 0);
const count = (st) => tests.filter((t) => t.status === st).length;
const over = tests.filter((t) => t.max > overSec * 1000);
const timedOut = tests.filter((t) => t.timedOut);

const byFile = new Map();
for (const t of tests) {
  const e = byFile.get(t.file) || { file: t.file, n: 0, ms: 0 };
  e.n += 1;
  e.ms += t.total;
  byFile.set(t.file, e);
}
const fileRows = [...byFile.values()].sort((a, b) => b.ms - a.ms).slice(0, top);
const testRows = [...tests].sort((a, b) => b.max - a.max).slice(0, top);

const out = [];
out.push(`## 全件の時間（${files.map((f) => path.basename(f)).join(" ・ ")}）`);
out.push("");
out.push(`- 走行の時間: ${fmt(wallMs)}（各 JSON の stats.duration の合計）`);
out.push(
  `- 本数: ${tests.length}（通過 ${count("expected")} ・ 落ち ${count("unexpected")} ・ 不安定 ${count("flaky")} ・ 飛ばし ${count("skipped")}）・ 本の時間の合計: ${fmt(sumMs)}`,
);
out.push(`- ${overSec}秒を超えた本: ${over.length} ／ 時間切れの本: ${timedOut.length}`);
out.push(`- 走行の時間が2時間を超えたか: ${wallMs > 2 * 3600 * 1000 ? "**はい（テストを軽くする回を立てる）**" : "いいえ"}`);
out.push("");
out.push(`### ファイル別の上位${top}（本の時間の合計に占める割合）`);
out.push("");
out.push("| # | ファイル | 本数 | 時間 | 割合 | 累計 |");
out.push("|---|---|---|---|---|---|");
let acc = 0;
fileRows.forEach((r, i) => {
  acc += r.ms;
  out.push(`| ${i + 1} | ${cell(r.file)} | ${r.n} | ${fmt(r.ms)} | ${pct(r.ms, sumMs)} | ${pct(acc, sumMs)} |`);
});
out.push("");
out.push(`### 本別の上位${top}（1回の試行のいちばん長い時間）`);
out.push("");
out.push("| # | 本（ファイル:行 題名） | 組 | 時間 | 状態 |");
out.push("|---|---|---|---|---|");
testRows.forEach((t, i) => {
  const state = t.timedOut ? "時間切れ" : t.status;
  const tries = t.tries > 1 ? `（試行 ${t.tries}）` : "";
  out.push(`| ${i + 1} | ${cell(`${t.file}:${t.line ?? "?"} ${t.title}`)} | ${cell(t.project || "-")} | ${fmt(t.max)}${tries} | ${state} |`);
});
out.push("");
out.push("### 時間切れの本（1本ずつの組の名簿に入れる候補）");
out.push("");
if (timedOut.length === 0) {
  out.push("なし");
} else {
  for (const t of timedOut) {
    // 1本ずつでも時間切れなら、組を変えても足りない。本を分けるか縮める
    const note = t.project === "solo" ? " —— すでに1本ずつの組。本を約束ごとに分けるか、くり返しを縮める" : "";
    out.push(`- ${cell(`${t.file}:${t.line ?? "?"} ${t.title}`)}（${cell(t.project || "-")}）${note}`);
  }
}
console.log(out.join("\n"));
