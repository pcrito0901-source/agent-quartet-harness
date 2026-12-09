import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const AGENTS = ["planner", "generator", "designer", "evaluator"];

for (const role of AGENTS) {
  test(`${role} は役割境界ガードを配線している`, () => {
    const file = path.join(ROOT, ".claude", "agents", `${role}.md`);
    const content = readFileSync(file, "utf8");
    assert.match(content, /\n hooks:|\nhooks:/);
    assert.match(content, /matcher: "Write\|Edit\|NotebookEdit\|Bash\|PowerShell"/);
    assert.ok(content.includes(`node "${"${CLAUDE_PLUGIN_ROOT}"}/.claude/hooks/guard.mjs" ${role}`));
  });
}

test("Playwright MCP は検証済みバージョンに固定されている", () => {
  for (const role of ["designer", "evaluator"]) {
    const content = readFileSync(path.join(ROOT, ".claude", "agents", `${role}.md`), "utf8");
    assert.ok(content.includes("@playwright/mcp@0.0.82"));
    assert.ok(!content.includes("@playwright/mcp@latest"));
  }
});

test("plugin.json・marketplace.json・CHANGELOG の版が揃っている", () => {
  const plugin = JSON.parse(readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(readFileSync(path.join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));
  const changelog = readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  const latest = changelog.match(/^## (\d+\.\d+\.\d+)/m)?.[1];
  assert.ok(latest, "CHANGELOG に版の見出しが無い");
  assert.equal(plugin.version, latest);
  assert.equal(market.plugins.find((p) => p.name === plugin.name)?.version, latest);
});

test("plugin.json の agents は4つのファイルの名簿（フォルダの形は install の検査で落ちる）", () => {
  const plugin = JSON.parse(readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  assert.ok(Array.isArray(plugin.agents), "agents がフォルダの字になっている");
  assert.deepEqual(
    [...plugin.agents].sort(),
    AGENTS.map((role) => `./.claude/agents/${role}.md`).sort(),
  );
  for (const file of plugin.agents) assert.ok(existsSync(path.join(ROOT, file)), `${file} が無い`);
});

test("README のファイル構成が載せるコマンドは実在する", () => {
  const content = readFileSync(path.join(ROOT, "README.md"), "utf8");
  const listed = [...content.matchAll(/([a-z-]+)\.md\s+#\s*\//g)].map((m) => m[1]);
  assert.ok(listed.length >= 7, `README から拾えたコマンドが ${listed.length} 件（器が壊れている）`);
  for (const name of listed) {
    assert.ok(existsSync(path.join(ROOT, ".claude", "commands", `${name}.md`)), `README: ${name}.md が無い`);
  }
  for (const name of ["plan", "design", "sprint", "polish", "feedback", "release-check", "handoff-codex", "harness-init"]) {
    assert.ok(existsSync(path.join(ROOT, ".claude", "commands", `${name}.md`)), `${name}.md が無い`);
  }
});

// 見本の段（v2.7.0）: 画面の形を実装の前に見本で決める流れが、どこかの直しで外れないように見張る。
test("見本の段が計画と実装のあいだに配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  assert.ok(existsSync(path.join(ROOT, "docs", "design-references", "INDEX.md")), "目録の雛形 docs/design-references/INDEX.md が無い");
  assert.match(read(".claude/commands/plan.md"), /\/design/, "plan.md が承認の後に /design を案内していない");
  assert.match(read(".claude/commands/sprint.md"), /見本: 承認済み/, "sprint.md が見本の承認を事前確認していない");
  assert.match(read(".claude/commands/design.md"), /INDEX\.md/, "design.md が目録に触れていない");
  assert.match(read(".claude/agents/planner.md"), /^## 画面一覧/m, "planner.md の spec の雛形に「画面一覧」が無い");
  assert.match(read(".claude/agents/designer.md"), /^## 見本モード/m, "designer.md に「見本モード」の節が無い");
  assert.match(read(".claude/agents/evaluator.md"), /両方向/, "evaluator.md が見本との差を両方向で数えていない");
});

// 実運用の学び（v2.8.0）: 作る前の需要 ・ 課金と計測は「届いたか」まで ・ 数字は数え直す。
test("作る前と公開の前の学びが配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  assert.match(read(".claude/agents/planner.md"), /^## 需要の根拠/m, "planner.md の spec の雛形に「需要の根拠」が無い");
  assert.match(read(".claude/commands/plan.md"), /需要/, "plan.md が起動の前に需要を聞いていない");
  const checklist = read("docs/release-checklist.md");
  assert.match(checklist, /サーバーに購入の記録/, "release-checklist.md が購入をサーバーの記録まで見ていない");
  assert.match(checklist, /分析の画面/, "release-checklist.md が計測の届きを見ていない");
  assert.match(read(".claude/commands/release-check.md"), /^\| E11 /m, "release-check.md の early に計測の行（E11）が無い");
  assert.match(read("CLAUDE.md"), /別の数え方で確かめてから/, "CLAUDE.md に「数字は別の数え方で確かめる」が無い");
});

// 進め方: 1週間（v2.9.0）: 切り替え式で、`通常` に戻せることまで見張る。
test("1週間の進め方が配線され、通常に戻せる", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const pace = read("docs/pace-one-week.md");
  for (const id of ["W1", "W2", "W3", "W4", "W5", "W6", "W7"]) {
    assert.match(pace, new RegExp(`^\\| ${id} \\|`, "m"), `pace-one-week.md に ${id} の行が無い`);
  }
  assert.match(pace, /^## 戻し方/m, "pace-one-week.md に「戻し方」が無い");
  assert.match(pace, /v2\.8\.0/, "pace-one-week.md が戻す先の版（v2.8.0）を名指していない");
  assert.match(read("docs/sprints/status.md"), /^\| 進め方 \|.*通常/m, "status.md の雛形に「進め方」の行（無ければ通常）が無い");
  assert.match(read(".claude/commands/plan.md"), /進め方を選ぶ/, "plan.md が進め方を聞いていない");
  const sprint = read(".claude/commands/sprint.md");
  assert.match(sprint, /「進め方」を読む/, "sprint.md が進め方を読んでいない");
  assert.match(sprint, /進め方が `1週間` なら省いて Phase C/, "sprint.md が 1週間 のとき Phase C0 を省いていない");
  assert.match(read(".claude/agents/planner.md"), /^## 最初の版と翌週以降/m, "planner.md の spec の雛形に「最初の版と翌週以降」が無い");
  assert.match(read(".claude/agents/evaluator.md"), /W3/, "evaluator.md が時計の固定（W3）を持っていない");
  assert.match(read(".claude/agents/generator.md"), /W3/, "generator.md が時計の差し替え口（W3）を持っていない");
  assert.match(read(".claude/commands/harness-init.md"), /pace-one-week\.md/, "harness-init.md が pace-one-week.md を写していない");
});

// 見た目の方向（v2.10.0）: 見本の前に方向を聞き、iOS の半透明は付録に作り方と確かめ方を置く。
test("見た目の方向と iOS の半透明が配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  assert.match(read(".claude/commands/design.md"), /^### 0\. 見た目の方向を1回聞く/m, "design.md が見本の前に方向を聞いていない");
  const rn = read("adapters/expo-react-native/README.md");
  assert.match(rn, /^### iOS の半透明/m, "付録 expo-react-native に「iOS の半透明」の節が無い");
  assert.match(rn, /isGlassEffectAPIAvailable/, "付録が API の在りか（beta で落ちる）を確かめていない");
  assert.match(rn, /isReduceTransparencyEnabled/, "付録が「透明度を下げる」を確かめていない");
});

test("付録（adapters）がそろい、必ず置く見出しを持つ", () => {
  assert.ok(existsSync(path.join(ROOT, "adapters", "README.md")), "adapters/README.md が無い");
  for (const name of ["web", "expo-react-native", "convex"]) {
    const file = path.join(ROOT, "adapters", name, "README.md");
    assert.ok(existsSync(file), `adapters/${name}/README.md が無い`);
    const content = readFileSync(file, "utf8");
    for (const heading of ["見分け方", "スキルの例", "土台への差し込み"]) {
      assert.match(content, new RegExp(`^#+ .*${heading}`, "m"), `adapters/${name}: 見出し「${heading}」が無い`);
    }
  }
  assert.ok(existsSync(path.join(ROOT, "adapters", "expo-react-native", "design-tokens.ts")));
  assert.ok(existsSync(path.join(ROOT, "adapters", "expo-react-native", "scripts", "release-build.mjs")));
  assert.ok(existsSync(path.join(ROOT, "adapters", "convex", "list-public-functions.mjs")));
});

// 土台（決まりの本文）に、特定の技術名とアプリ固有の語を戻さない。
// 技術名は「例」の行か、付録（adapters/）を指す行にだけ置いてよい。
// /harness-init は付録を選ぶコマンドなので、技術名の検査から外す（アプリ固有の語は検査する）。
const CORE = [
  "CLAUDE.md",
  ...AGENTS.map((r) => `.claude/agents/${r}.md`),
  ...["plan", "design", "sprint", "polish", "feedback", "release-check", "handoff-codex", "harness-init"].map((c) => `.claude/commands/${c}.md`),
  "docs/runbook.md",
  "docs/release-checklist.md",
  "docs/rubric.md",
  "docs/design-tokens.md",
  "docs/product-direction.md",
  "docs/pace-one-week.md",
  "docs/sprints/status.md",
];
const APP_WORDS = /PawNow|befitting|お題|ペット|グループ/;
const TECH_WORDS = /Expo|React Native|\bRN\b|Convex|\bEAS\b|TestFlight|RevenueCat|PostHog|App Store Connect|app\.json|eas\.json|asc-/;
const lines = (rel) => readFileSync(path.join(ROOT, rel), "utf8").split(/\r?\n/);

test("土台の本文にアプリ固有の語が無い", () => {
  for (const rel of CORE) {
    lines(rel).forEach((line, i) => assert.ok(!APP_WORDS.test(line), `${rel}:${i + 1} にアプリ固有の語: ${line.trim()}`));
  }
});

test("土台の本文の技術名は「例」か付録を指す行にだけある", () => {
  for (const rel of CORE.filter((r) => !r.endsWith("harness-init.md"))) {
    lines(rel).forEach((line, i) => {
      if (!TECH_WORDS.test(line)) return;
      assert.ok(/例|adapters\//.test(line), `${rel}:${i + 1} に技術名（例でも付録でもない）: ${line.trim()}`);
    });
  }
});

// 全件の並走と軽さ（v2.11.0）: 合格の前の全件を別の作業フォルダで回して次の回と並走させ、テストを数で軽く保つ。
test("全件は別の作業フォルダで回し、次の回の評価だけを待たせる決まりが配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const core = read("CLAUDE.md");
  assert.match(core, /^### 全件は別の作業フォルダで回し、次の回と並走する/m, "CLAUDE.md に並走の節が無い");
  assert.match(core, /^### 測っている作業フォルダの中では誰もコミットしない/m, "CLAUDE.md の「誰もコミットしない」が作業フォルダの中に絞られていない");
  assert.match(core, /git worktree add --detach/, "CLAUDE.md が測る木を固定した作業フォルダの作り方を書いていない");
  assert.match(core, /合格するまで次の回の評価に入らない（計画と実装は先行してよい）/, "CLAUDE.md の「ルール」が書き換わっていない");
  assert.ok(!core.includes("Evaluator が合格を出すまで次のスプリントに進んではならない"), "古いルールが残っている");
  const sprint = read(".claude/commands/sprint.md");
  for (const phase of ["Phase C1: 合格の前の全件", "Phase C2: 判定", "全件の回し方"]) {
    assert.ok(sprint.includes(phase), `sprint.md に「${phase}」が無い`);
  }
  assert.match(sprint, /^\| 全件待ち \|/m, "sprint.md の現在地の表に「全件待ち」が無い");
  assert.match(read("docs/sprints/status.md"), /全件待ち/, "status.md の雛形のフェーズの値に「全件待ち」が無い");
  const evaluator = read(".claude/agents/evaluator.md");
  assert.match(evaluator, /あなたは全件を自分で回さない/, "evaluator.md が全件を自分で回している");
  assert.match(evaluator, /判定: 全件待ち/, "evaluator.md に「全件待ち」の書き方が無い");
  const rn = read("adapters/expo-react-native/README.md");
  assert.match(rn, /^### 全件を別の作業フォルダで回す/m, "付録 expo-react-native に全件の作業フォルダの節が無い");
  assert.match(rn, /npm ci/, "付録が部品を本当に入れていない");
  assert.match(rn, /reuseExistingServer/, "付録が開発サーバーの再利用を切っていない");
  assert.match(rn, /TMPDIR/, "付録が一時ファイルとキャッシュを分けていない");
  assert.match(rn, /git worktree remove/, "付録が作業フォルダを片付けていない");
});

test("テストを数で軽く保つ決まりと、その道具がそろっている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  for (const rel of ["CLAUDE.md", ".claude/agents/evaluator.md", "docs/pace-one-week.md"]) {
    const content = read(rel);
    assert.match(content, /60秒/, `${rel} に1本の時間の目安（60秒）が無い`);
    assert.match(content, /1本ずつの組/, `${rel} に「1本ずつの組」が無い`);
  }
  assert.match(read("CLAUDE.md"), /2時間を超えたら「テストを軽くする回」を立てる/, "CLAUDE.md に全件の時間の上限が無い");
  assert.match(read(".claude/agents/evaluator.md"), /上位10/, "evaluator.md が時間の上位10を評価の文書に書かせていない");
  const solo = JSON.parse(read("adapters/expo-react-native/scripts/e2e-solo.example.json"));
  assert.ok(Array.isArray(solo.files) && solo.files.every((f) => f.file && f.reason), "名簿の型に file と reason が無い");
});

test("時間の上位の台本が、Playwright の JSON からファイル別 ・ 本別の上位と時間切れを出す", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const spec = (file, title, line, ms, status = "passed") => ({
    title, file, line, tests: [{ projectName: "parallel", status: status === "timedOut" ? "unexpected" : "expected", results: [{ duration: ms, status }] }],
  });
  const report = {
    stats: { duration: 3 * 3600 * 1000 },
    suites: [
      { title: "heavy.spec.ts", file: "heavy.spec.ts", specs: [spec("heavy.spec.ts", "C1: 重い", 3, 300000, "timedOut")],
        suites: [{ title: "まとまり", file: "heavy.spec.ts", specs: [spec("heavy.spec.ts", "C2: 中くらい", 9, 90000)] }] },
      { title: "light.spec.ts", file: "light.spec.ts", specs: [spec("light.spec.ts", "C1: 軽い", 2, 1000)] },
    ],
  };
  const dir = mkdtempSync(path.join(tmpdir(), "e2e-timing-"));
  const file = path.join(dir, "parallel.json");
  writeFileSync(file, JSON.stringify(report));
  const script = path.join(ROOT, "adapters", "expo-react-native", "scripts", "e2e-timing.mjs");
  const res = spawnSync(process.execPath, [script, file, "--top", "10"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  const out = res.stdout;
  assert.match(out, /本数: 3/);
  assert.match(out, /60秒を超えた本: 2 ／ 時間切れの本: 1/);
  assert.match(out, /\| 1 \| heavy\.spec\.ts \| 2 \|/, "ファイル別の1位が重いファイルでない");
  assert.match(out, /heavy\.spec\.ts:9 まとまり › C2: 中くらい/, "describe の題名が本の題名に入っていない");
  assert.match(out, /走行の時間が2時間を超えたか: \*\*はい/);
  assert.match(out, /時間切れの本[\s\S]*heavy\.spec\.ts:3 C1: 重い/);
});

// 本物のプロジェクトのテストを軽くする回で分かったこと（v2.11.0 の追加）:
// 上限の字 ・ 字で決まる条件の先の数え ・ 生成物の入力の先行 ・ 全件の 3D の描き手。
test("上限の字と、字で決まる条件の先の数えが、評価係と計画係に配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const evaluator = read(".claude/agents/evaluator.md");
  assert.match(evaluator, /\*\*上限の字も外側の上限まで\*\*/, "evaluator.md に上限の字の決まりが無い");
  assert.match(evaluator, /延ばした後の最大で読む/, "evaluator.md が延ばす式の読み方を書いていない");
  assert.match(evaluator, /上限の字だけを外側の上限以下へ/, "evaluator.md が見つけたときの付け替えを書いていない");
  assert.match(evaluator, /上限を戻して通さない/, "evaluator.md が付け替えの後の赤の扱いを書いていない");
  const planner = read(".claude/agents/planner.md");
  assert.match(planner, /^## 先に数えたこと/m, "planner.md の契約の雛形に「先に数えたこと」が無い");
  assert.match(planner, /着手の木の字だけで決まる条件は、契約を書くときに先に数える/, "planner.md に先の数えの決まりが無い");
  assert.match(planner, /2つの数え方/, "planner.md が2つの数え方を求めていない");
  assert.match(planner, /当たりが 0 なら 0 と書く/, "planner.md が 0 の書き方を決めていない");
});

test("生成物の入力を回の途中で変えたときの型が、土台と各役に配線されている", () => {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const core = read("CLAUDE.md");
  assert.match(core, /^### 生成物の入力を回の途中で変えたとき/m, "CLAUDE.md に生成物の入力の節が無い");
  assert.match(core, /どの回の Generator が生成物を書き直すか/, "CLAUDE.md が先に status.md へ書かせていない");
  assert.match(core, /\*\*赤（記録）\*\*/, "CLAUDE.md が製品を触らない回の記録の赤を書いていない");
  assert.match(core, /全件をやり直さない/, "CLAUDE.md が全件のやり直しを止めていない");
  assert.match(read(".claude/commands/sprint.md"), /生成物の入力を回の途中で変えたとき/, "sprint.md がオーケストレーターの手順に入れていない");
  assert.match(read(".claude/agents/evaluator.md"), /赤（記録）/, "evaluator.md が記録の赤の読み方を持っていない");
  assert.match(read(".claude/agents/planner.md"), /赤（記録 ・ 合否に数えない）/, "planner.md の R 表に記録の赤の書き方が無い");
});

test("付録 expo-react-native が全件の 3D を GPU で描き、描き手を確かめる", () => {
  const rn = readFileSync(path.join(ROOT, "adapters", "expo-react-native", "README.md"), "utf8");
  assert.match(rn, /^### 全件の 3D は GPU で描く（全件の設定だけ）/m, "付録に GPU の節が無い");
  assert.match(rn, /playwright\.full\.config\.ts/, "付録に全件だけの設定が無い");
  assert.match(rn, /根の `playwright\.config\.ts`（各役の狙い撃ちの既定）は変えない/, "付録が狙い撃ちの設定を変えないと書いていない");
  assert.match(rn, /UNMASKED_RENDERER_WEBGL/, "付録が描き手の名を読んでいない");
  assert.match(rn, /狙い撃ちと全件で描き手が違う/, "付録が描き手の違いの注意を書いていない");
  assert.match(rn, /mkdir -p で明に作る/, "付録が一時のフォルダを明に作っていない");
  // 全件の設定の起こし方の表と、確かめの台本の表は同じ字でなければならない
  const tables = [...rn.matchAll(/gpu: \[([^\]]+)\]/g)].map((m) => m[1].replace(/\s/g, ""));
  assert.ok(tables.length >= 2, "GPU の起こし方の表が2つ（設定と確かめ）そろっていない");
  assert.ok(tables.every((t) => t === tables[0]), `設定と確かめで GPU の起こし方が違う: ${tables.join(" ／ ")}`);
});
