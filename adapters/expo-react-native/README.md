# 付録: Expo / React Native

Expo / React Native で作り、EAS でビルドして TestFlight ・ App Store に出すアプリ。
1か月 ・ 約70スプリントの実運用（Windows の機械で開発し、iPhone の実機で確かめた）から書いた。

補助ファイル:

| ファイル | 中身 |
|---|---|
| [`design-tokens.ts`](design-tokens.ts) | RN 用のトークンの正本（プロジェクトの `docs/design-tokens.ts` に写す） |
| [`scripts/release-build.mjs`](scripts/release-build.mjs) | ビルド番号を引数に取る、1本だけのビルドの台本 |
| [`scripts/e2e-timing.mjs`](scripts/e2e-timing.mjs) | 全件の結果（Playwright の JSON）から、ファイル別 ・ 本別の時間の上位を出す台本（2 の「1本ずつの組と時間の上位」）。Web の付録でもそのまま使える |
| [`scripts/e2e-solo.example.json`](scripts/e2e-solo.example.json) | 1本ずつの組の名簿の型（プロジェクトの `e2e/solo.json` に写す） |

## 1. 見分け方

- `package.json` に `expo` か `react-native` がある
- `app.json` ・ `app.config.*` ・ `eas.json` がある

## 2. 評価の面 —— Web の束で測る

**回帰の E2E は `expo start --web`（または `expo export -p web` の束）を Playwright で操作する。**
react-native-web が DOM を出すので、Playwright がそのまま使える。

**なぜ Web か:** iOS シミュレータは macOS 専用で、Windows の機械ではネイティブの自動 E2E が物理的にできない。
自動で測れる面は Web だけになる。

**限界（Web の全緑は実機の保証ではない）:**

| 差 | 起きること |
|---|---|
| JS のエンジン（ブラウザ と Hermes） | Web で動く書き方が実機で落ちる（実運用の実機の欠陥は、全部ビルドとスクリーンショットが捕まえた） |
| 見た目 | 影 ・ 字の行の高さ ・ フォントの読み込み ・ 安全領域が違う |
| ネイティブのモジュール | Web では代わりの実装か、何もしない |
| サーバー | E2E はローカル、実機はクラウドを見ていることがある（[`convex` の付録](../convex/README.md) の 2） |

- 合否には必ず「**Web で**」と添える
- 幅は **375px が主軸**。768 ／ 1280 はタブレット対応が契約にあるときだけ
- `playwright.config.ts` の `webServer.command` に `npx expo start --web`、`timeout` は 120000 以上（Metro の初回起動が遅い）
- **束（`expo export -p web` の出力）を作り直さない走行コマンドがあるなら、製品のコードが動いた後のフル回帰の前に束を作り直し、
  走行の頭に束の名（`entry-<hash>.js`）を記録する**。記録が無いと、その走行が古い束で走ったか言えなくなる（実運用で2回の走行がそうなった）

### 全件を別の作業フォルダで回す

土台の `CLAUDE.md` の「全件は別の作業フォルダで回し、次の回と並走する」を、ここではこう満たす。**回すのはオーケストレーターだけ。**
そのあいだ、元の作業フォルダでは次の回の計画と実装が進む（E2E は同時に1本だけなので、次の回の実装係は全件が終わるまで E2E を回さない）。

**なぜ**: 2026-12-09 の合格の前の全件は 4時間13分（単体 21分 ・ 3つ並べた E2E 526本 3時間 ・ 1本ずつの取り直し 48分）かかり、
そのあいだ元の作業フォルダの仕事がすべて止まっていた。

**作る**（bash の例。`<scratchpad>` は作業フォルダを片付けても残る場所）:

```bash
TREE=$(git rev-parse HEAD)                  # 測る木（評価係の付け替えをコミットした後の木）
WT=../app-full-${TREE:0:7}                  # 測りの作業フォルダ（元の作業フォルダの外）
OUT=<scratchpad>/full-${TREE:0:7}           # 結果の書き出し先
git worktree add --detach "$WT" "$TREE"     # 枝を付けない
(cd "$WT" && npm ci)                        # 部品は本当に入れる（ジャンクションで借りない ・ 約2分）
```

**走らせる**（上限を付けた1本の background。ポート ・ 一時ファイル ・ Metro のキャッシュを元の作業フォルダと分ける）:

```bash
# 一時のフォルダと結果の書き出し先は、ここで mkdir -p で明に作る（npm ci などの副作用で偶然できる形に頼らない。
# 部品の入れ方を変えたときに一時のフォルダが無くなり、Metro の写しの置き場が黙って変わる）
cd "$WT" && mkdir -p .tmp-e2e "$OUT" && \
E2E_PORT=8091 TMPDIR="$PWD/.tmp-e2e" TEMP="$PWD/.tmp-e2e" TMP="$PWD/.tmp-e2e" OUT="$OUT" \
timeout 21600 sh -c '
  npm test > "$OUT/unit.log" 2>&1
  node scripts/gl-check.mjs gpu > "$OUT/gl-parallel.txt" 2>&1   # 当たった描き手の名（下の「全件の 3D は GPU で描く」）
  PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/parallel.json" npx playwright test -c playwright.full.config.ts --project=parallel --workers=3 --reporter=line,json > "$OUT/parallel.log" 2>&1
  node scripts/gl-check.mjs gpu > "$OUT/gl-solo.txt" 2>&1
  PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/solo.json" npx playwright test -c playwright.full.config.ts --project=solo --workers=1 --reporter=line,json > "$OUT/solo.log" 2>&1
'
```

- 3D を描く画面が無いアプリは、`gl-check` の行と `-c playwright.full.config.ts` を省く（根の設定で回す）
- 走り出す前に、最初の開発サーバーで既知の画面の印（例: `data-testid` の READY）が出ることを1回確かめる。Expo の初期画面（「Welcome to Expo」）なら走らせずに止める
- 段の頭ごとに作業フォルダの `git rev-parse HEAD` を記録し、測る木と違えば止める（実運用で、元の作業フォルダが18コミット進んでも、段ごとの HEAD は11行とも測る木だった）
- 走り出して数分のうちに、`parallel.log` の最初の数本が通っているかを見る（全部が同じ時間切れなら、部品か画面の入口を疑って止める）
- 1本ずつの組の名簿が空なら、最後の行は回さない（本が無いと Playwright は失敗で終わる）
- Windows の PowerShell には上限を付ける `timeout` が無い（同じ名の `timeout.exe` は待つだけの道具）。background の走行は bash から投げる

**終わったら**:

```bash
git -C "$WT" rev-parse HEAD                       # 頭の TREE と同じか（違えば結果を使わない）
git -C "$WT" status --short --untracked-files=no  # 空か（追跡中のファイルが変わっていれば結果を使わない）
node scripts/e2e-timing.mjs "$OUT/parallel.json" "$OUT/solo.json" --top 10
git worktree remove --force "$WT" && git worktree prune
```

- `--force` が要るのは、作業フォルダに部品（`node_modules`）と `.tmp-e2e` が残っているから。**部品を本当に入れているので、`--force` で消してよい**。
  ジャンクションで借りていると、`--force` が本体の部品まで消しうる（6 のビルドの片付けの順を参照）

**`playwright.config.ts` の形**（ポートを環境変数で分け、測りの作業フォルダでは開発サーバーを再利用しない ・ 名簿で組を分ける）:

```ts
import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 8081);
const solo = JSON.parse(fs.readFileSync(new URL("./e2e/solo.json", import.meta.url), "utf8"));
const soloFiles: string[] = solo.files.map((f: { file: string }) => `**/${f.file}`);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000, // 1本は60秒まで。育ったスイートは今の値で始め、テストを軽くする回で下げる
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npx expo start --web --port ${port}`,
    url: `http://localhost:${port}`,
    timeout: 180_000,
    reuseExistingServer: !process.env.E2E_PORT, // 測りの作業フォルダ（E2E_PORT あり）では再利用しない
  },
  projects: [
    { name: "parallel", testIgnore: soloFiles },
    { name: "solo", testMatch: soloFiles },
  ],
});
```

**罠**:

| 罠 | 起きること ・ どうする |
|---|---|
| 部品（`node_modules`）を本体へのジャンクションで借りる | **実害**: 2026-11-12 の全件で、expo-router が自分の画面のフォルダを見つけられず、全頁が Expo の初期画面（「Welcome to Expo」）になり、E2E 74本のほぼ全部が時間切れで落ちた（約1時間の無駄）。単体の確かめはジャンクションでも通るので気づきにくい。**`npm ci` で本当に入れる**。6 のビルドの台本のジャンクションは、EAS が部品を入れ直すので別の話 |
| ポートを分けない ・ 開発サーバーを再利用する | 元の作業フォルダの開発サーバー（同じポート）に当たり、**測る木ではなく元の作業フォルダを測る**。測りの作業フォルダでは `E2E_PORT` を別の番号にし、`reuseExistingServer` を切る |
| 一時ファイル ・ Metro のキャッシュを分けない | Metro は変換の結果を OS の一時フォルダに置く。元の作業フォルダの Metro と同じ所を読み書きし、片方の `--clear` がもう片方のキャッシュを消す ・ どの変換で測ったか言えなくなる。`TMPDIR` ・ `TEMP` ・ `TMP` を作業フォルダの中に向ける（`.expo/` は作業フォルダごとに分かれる） |
| 片付け忘れ | 作業フォルダごとに部品（数百 MB〜数 GB）が残り、ディスクを食う。`git worktree list` に残り続け、次の走行の作業フォルダの名とぶつかる。終わったら毎回 `git worktree remove` ・ `git worktree prune` |
| 測りの作業フォルダの中でコミットする | その走行がどの木を測ったか言えなくなる。中では誰もコミットしない（`--detach` で枝を付けない） |
| 作業フォルダを本体と別のドライブに置く | 実運用（Windows）で、本体が E: のとき作業フォルダを C: に置くと、Metro が全頁を Expo の初期画面にした。**本体と同じドライブの、元の作業フォルダの外の隣**に置く |
| 一時のフォルダを副作用で作る | 台本が一時のフォルダを `npm ci` などの副作用でできる形に頼ると、部品の入れ方を変えたときに壊れる。台本の中で `mkdir -p` で明に作る |
| 片付けを台本の最後の行にだけ書く | 途中で落ちた ・ 止めたときに片付かない。`trap … EXIT` でどの終わり方でも片付ける。プロセスの木ごと止めた（例: `taskkill /T /F`）ときは trap も走らないので、片付けだけの入口（例: `<台本> <名> clean`）を持つ。片付けで消すのは、その走行が作ったフォルダだけ（同じ名で前からあったフォルダは使わず ・ 消さない） |
| 落ちた本の跡（trace）をコミットする | 結果のフォルダが数百 MB になる（実運用で 600 MB）。コミットするのは JSON ・ 記録 ・ 上位の出力だけ。跡は読むだけ |

### 1本ずつの組と時間の上位

土台の「テストを重くしすぎない」の数の決まりを、ここではこう満たす。

- **名簿**: [`scripts/e2e-solo.example.json`](scripts/e2e-solo.example.json) をプロジェクトの `e2e/solo.json` に写す。
  並べると時間切れになる本（ファイル）を、重いと分かった時点で評価係が足す（`reason` ・ `since` ・ `seconds`）。
  全件は「並べる組」（`--project=parallel --workers=3`）の後に「1本ずつの組」（`--project=solo --workers=1`）を回す
- **時間の上位**: 全件の後に `node scripts/e2e-timing.mjs <結果の JSON…> --top 10` を回し、出力を評価の文書に写す。
  60秒を超えた本 ・ 時間切れの本 ・ 走行が2時間を超えたかも出る。時間切れの本は名簿に入れる候補
- 60秒を超える本は、契約が名指したときだけ `test.setTimeout()` で延ばし、`// 重い: <契約ID と理由>` を付ける
- **上限の字も外側の上限まで**: 全件に入る本の `test.setTimeout()` ・ `test.slow()` ・ `test.describe.configure({ timeout })` ・ `testInfo.setTimeout()` は
  300,000 ms（5分）を超えない。`test.info().timeout + 60_000` のような式は、延ばした後の最大で読む。数えは2つの方法で
  （構文で `test(…)` ごとに集める ・ `rg -n "\.setTimeout\(|test\.slow\(|describe\.configure\(" e2e/` の字の検索）。数の字でない引数は別に出して字で読む

### 全件の 3D は GPU で描く（全件の設定だけ）

3D（例: three.js ・ WebGL の canvas）を描く画面があり、偽の時計（`page.clock`）を進めて測る本があるアプリで効く。

**なぜ**: 頭なしの Chromium は、既定で WebGL を CPU（SwiftShader）で描く。偽の時計を進めると、そのあいだのフレームを全部描くので、
進めた時間の分だけ CPU の描画が積もる。実運用（2026-12-09 ・ テストを軽くする回）で測った値:

| 測り（3D の画面 ・ 375×812） | SwiftShader（CPU） | GPU |
|---|---|---|
| 偽の時計を 32 ms 進める1回（1並べ） | 48 ms | 2.5 ms |
| 同じ（3並べ ・ CPU を取り合う） | 97 ms | 2.7 ms |

- 時計を大きく一度に進めても、描く量は同じなので縮まない（本の待ちの形を変える手は効かない）。計画係の最初の見立て（「時計を読む往復が重い」）は外れていた
- 全件の設定だけ GPU にして、合格の前の全件が **4時間13分 → 100分8秒**（並べる組 2時間59分 → 48分 ・ 1本ずつの組 51分 → 30分 ・ 単体は変わらず 約22分）。
  重いファイルの秒は 0.08〜0.20 倍になった
- 4並べも試したが、赤 0 でも3並べより遅かった（6ファイル 68本で 3並べ 5分23秒 ・ 4並べ 7分20秒。ファイルの単位で並べるので、重いファイルが尻尾になる）。並べの数は試してから変える

**どうする**: 全件の設定（根の設定を広げた別のファイル）だけで、Chromium を GPU で起こす。**根の `playwright.config.ts`（各役の狙い撃ちの既定）は変えない**
（実運用のテストを軽くする回は、根の設定を触らない約束だった。GPU の無い機械でも、狙い撃ちは今までどおりに動く）。全件の設定は製品の設定なので、実装係が作る。

```ts
// playwright.full.config.ts —— 全件の走行だけに使う（全件の台本が -c playwright.full.config.ts で読む）
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// scripts/gl-check.mjs と同じ表にする（ずれると、確かめた描き手と走った描き手が別物になる）
export const GL_ARGS: Record<string, string[]> = {
  gpu: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"], // Windows の例。ほかの OS は ANGLE の別の値になる（下の確かめで名を見る）
  swiftshader: [], // 前の形（CPU で描く）
};
const gl = process.env.E2E_GL ?? "gpu";
if (!(gl in GL_ARGS)) throw new Error(`E2E_GL は ${Object.keys(GL_ARGS).join(" / ")} のどれか（今 ${gl}）`);

export default defineConfig({
  ...base,
  use: { ...base.use, launchOptions: { args: GL_ARGS[gl] } }, // 変えるのは描く道具だけ。本 ・ 上限 ・ 期待 ・ 時計 ・ 並べの数は変えない
});
```

**描き手の確かめ**（GPU を頼んでも、GPU の無い機械 ・ リモートの画面 ・ ドライバーの都合で、黙って SwiftShader に落ちる。落ちると全件は元の時間に戻る）:

```js
// scripts/gl-check.mjs —— 全件の E2E の組の頭で1行出す（node scripts/gl-check.mjs gpu）
import { chromium } from "@playwright/test";

const GL_ARGS = { gpu: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"], swiftshader: [] };
const gl = process.argv[2] ?? "gpu";
const browser = await chromium.launch({ args: GL_ARGS[gl] });
const name = await (await browser.newPage()).evaluate(() => {
  const c = document.createElement("canvas").getContext("webgl");
  const e = c && c.getExtension("WEBGL_debug_renderer_info");
  return e ? String(c.getParameter(e.UNMASKED_RENDERER_WEBGL)) : c ? "webgl（名を読めない）" : "webgl なし";
});
await browser.close();
console.log(`GL ${gl} ・ ${name}`);
if (gl === "gpu" && /SwiftShader/i.test(name)) console.log("注意: GPU を頼んだのに SwiftShader で描いている（全件は遅くなる）");
```

- 全件の台本は、**E2E の組（並べる組 ・ 1本ずつの組）ごとの頭に、この1行を記録に書く**。GPU なら `ANGLE (NVIDIA, … Direct3D11 …)` のような名、
  CPU なら `SwiftShader` を含む名になる。評価係は判定（Phase C2）の前にこの行を読み、評価の文書に描き手を書く
- **狙い撃ちと全件で描き手が違う。** 全件の赤を狙い撃ちで取り直すときは、全件の設定で回す（`npx playwright test -c playwright.full.config.ts <ファイル>:<行>`）。
  根の設定で取り直すと CPU で描くので、秒も、実の時計でフレームを読む本の値も変わる
- 実の時計でフレームを読む本（例: 押した長さの ±150 ms の床）は、描き手で値が変わりうる。赤を描き手のせいにする前に、両方の描き手で取り直して比べる
  （実運用で、そういう本の赤は CPU でも GPU でも同じように出て、描き手とは関係が無かった）
- 製品の側に、速さで描画の段階を自動で下げる作りがあると、描き手が速くなったときに測る段階が変わる。あるなら、全件では段階を固定する

## 3. 手動検証に回すもの

契約の表とは別の「手動検証項目」節に書く。**自動の契約に混ぜると Evaluator が永久に合格を出せない。**

| 自動の契約に入れてよい（Web で測れる） | 手動検証へ（実機だけ） |
|---|---|
| 画面遷移 ・ 入力 ・ バリデーション | プッシュ通知の受信 |
| 一覧 ・ 検索 ・ 並べ替え ・ 状態の更新 | カメラ ・ マイク ・ 位置情報 ・ 写真の権限 |
| 空の状態 ・ エラー ・ 読み込み中 | アプリ内課金 ・ 生体認証 ・ Apple でサインイン |
| 永続化と再読み込み後の復元 | ディープリンク ・ バックグラウンド動作 ・ ウィジェット |
| 半透明の部品が**在ること**（押せる ・ 文字が出る） | 半透明（Liquid Glass）の**見え方**（下の 4 の「iOS の半透明」） |

ビルドを配ったら `/release-check device <n>` で、そのビルドの手動検証の一覧を作ってユーザーに渡す。

## 4. デザイントークン —— `design-tokens.ts`

**RN では `docs/design-tokens.ts` を使う。`.css` は使わない。**
RN に CSS 変数は無い。`.css` は Expo Web でだけ効いてしまい、**ブラウザでは正しく見えるのに実機で崩れる**。

```ts
import { colors, spacing, radius, shadow } from "@/docs/design-tokens";

const styles = StyleSheet.create({
  card: { backgroundColor: colors.bgElevated, padding: spacing[4], borderRadius: radius.md, ...shadow.sm },
});
```

- 影は iOS（`shadow*`）と Android（`elevation`）で別物。`shadow.*` は両方を含むので展開して使う
- `lineHeight` は倍率ではなく絶対値（dp）。`typography.size.base * typography.leading.normal` で出す
- フォントは `expo-font` で読み込んだ名前を書く。読み込んでいない名前は、**ネイティブでは警告も無く既定のフォントになる**
- `gap` は RN 0.71 以降だけ
- デザインのスキル（例: `ui-ux-pro-max`）は**プラグインの本体だけ**を使う。同じプラグインの `ui-styling` ・ `design-system` は
  Web 前提（Tailwind ・ shadcn ・ CSS 変数）で、**実機で崩れる**。取り入れた助言と退けた助言を、両方報告に書く
- `EXPO_PUBLIC_*` の環境変数は束に埋め込まれる。秘密を置かない

### iOS の半透明（Liquid Glass ・ iOS 26 以降）

iPhone の半透明のボタン ・ タブ ・ シート（Apple の呼び名は Liquid Glass）は、`expo-glass-effect` の `GlassView` で作る。
**シンプルで、浮いているものだけが半透明**の見た目にしたいアプリは、見本の段（`/design`）で方向に選び、ここに従う。

**どこに使うか**: 中身の上に**浮いているもの**（タブバー ・ 浮いたボタン ・ 下から出るシート ・ 小さなピル）。
写真 ・ 本文 ・ 一覧の行のような**中身そのものには使わない**（読みにくくなり、どこが押せるかも分かりにくくなる）。

**ガラスにするのは、3つがそろったときだけ。** どれかが欠けたら不透明の地に落とす:

| 条件 | 確かめ方 |
|---|---|
| OS が Liquid Glass を持つ（iOS 26 以降） | `isLiquidGlassAvailable()` |
| その API が在る（iOS 26 の一部の beta には無く、呼ぶと落ちる） | `isGlassEffectAPIAvailable()` |
| 利用者が「透明度を下げる」を入れていない | `AccessibilityInfo.isReduceTransparencyEnabled()` と、その変化の知らせ |

落とし先は、不透明の地（Web と同じ色）か、`expo-blur` の `BlurView`（`tint="systemMaterial"`）。どちらにするかは見本の段で決める。

**ガラスの箱にしないこと**:
- `overflow: "hidden"` で外から切らない。ガラスは自分の `borderRadius` で切る（外から切ると縁の光が欠ける。`BlurView` は逆に `overflow: "hidden"` が要る）
- 上に不透明の地の色や縁を重ねない（透けなくなる）
- 不透明度（`opacity`）を動かさない（例: 下から出すモーダルは iOS で `animationType="none"` にする）
- `isInteractive` は押せるもの（ボタン）にだけ付ける
- ピルの角は高さの半分にし、描いた高さ（`onLayout`）から求めて渡す（大きすぎる角の数で形が崩れうる）

**部品は1つにまとめる**: `glass-surface.ios.tsx`（iOS の束にだけ入る ・ 3つの条件と落とし先を持つ）と
`glass-surface.tsx`（Web と Android ・ 不透明の地）の2ファイルにし、画面からは部品だけを呼ぶ。画面ごとに `GlassView` を直に書かない
（条件の確かめ忘れが画面の数だけ生まれる）。

**評価と確認**:
- ガラスは **Web の束（自動の E2E）では見えない**（不透明の地で描かれる）。自動の契約では「部品が在る ・ 押せる ・ 字が出る」だけを測る
- 見え方は契約の「手動検証項目」に書く: **明るい写真の上 ・ 暗い写真の上で字が読めるか** ／ 「透明度を下げる」を入れると不透明になるか ／ iOS 26 より前の端末で不透明に落ちるか
- 見本（`/design`）でも、ガラスは**写真や色のある地の上**に描いてから承認する（白い地の上では違いが見えない）
- 使うスキルの例: `expo-native-ui`（`references/visual-effects.md` に GlassView と BlurView の書き方がある）

## 5. サーバーの公開の入口

アプリ自身は入口を持たない。サーバーの付録（例: [`convex`](../convex/README.md)）の 5 を見る。
**束に入ったサーバーの URL は誰でも読める**ので、「アプリからしか呼ばれないはず」は守りにならない。

## 6. ビルドと配布（EAS）

土台の `docs/release-checklist.md` の「配布のビルドの決まり」を、EAS ではこう満たす。

### 別フォルダ（まっさらな `git worktree`）から出す

```powershell
git worktree add --detach ..\app-build-<n> <合格のコミット>
New-Item -ItemType Junction -Path ..\app-build-<n>\node_modules -Target .\node_modules
```

- **なぜ:** Windows の eas-cli は、**入れ子の `.gitignore` を当てられない**（`path.relative` が `\` を返すので、規則の `/` 区切りと一致しない）。
  ルートの規則は効き、入れ子の規則だけが黙って効かない。実運用ではローカルのサーバーのデータ（2.3GB）を丸ごとアーカイブに入れて上げた。
  恒久の直しはルートの `.easignore`
- ジャンクションは PowerShell で作る（Git Bash の `mklink /J` は `/J` が道に書き換えられて落ちる）
- **片付けはジャンクションを先に外す**（`cmd /c rmdir ..\app-build-<n>\node_modules`）→ 本体の `node_modules` が無事か確かめる → `git worktree remove`。
  逆順は本体の `node_modules` を消しうる

### アーカイブの大きさを見る

```bash
npx eas-cli build:inspect --platform ios --profile production --stage archive --output <scratchpad>/archive-<n>
```

アップロードせずに中身を作る。いつもの大きさ（実運用では 286MB 前後）から桁が違えば止めて中を見る。

### ビルドの前の一括検査（`npm run build:gate` の例）

1段でも落ちたら出さない。段の例: `expo-doctor` ／ 本番のエンジン（Hermes）で束が作れるか ／ 計測や課金のキーの有無 ／
サーバーへ配備した記録と手元のサーバーのコードの突き合わせ ／ 古いビルドが呼ぶ入口を消していないか（[`convex`](../convex/README.md) の 3）。

### 台本は1本 ・ 番号を引数で

```bash
node scripts/release-build.mjs --build 27 --tree <合格のコミット> [--submit]
```

[`scripts/release-build.mjs`](scripts/release-build.mjs) をプロジェクトの `scripts/` に写して使う。
**ビルドごとに台本をコピーして書き換えない。** 実運用で、コピーの置換漏れから**前回のログを今回の結果として表示していた**
（判定そのものは正しかったが、記録が信用できなくなった）。台本は番号から作業フォルダ ・ ログ ・ タグの名をすべて作る。

### 待ち方

- `--no-wait` を使わない。`eas build` は完了まで待つ形のまま、**background で走らせて完了の通知を受ける**
- 見張りは1つ。時間切れで見張りを足し直さない

### 費用

- 無料プランには iOS のビルドの月の上限がある（実運用で月の途中に使い切った）
- 有料プランは1回ごとに費用がかかる（実運用の例: 中サイズ 1回 $2 ・ 月の枠 $45）。**ビルド番号と費用を `status.md` の台帳に書く**
- **追加の支払い ・ 枠の超過 ・ プランの変更はユーザーが決める。** 枠が尽きそうなら止めて言う

### 送信の後

- `git tag -a testflight/<n> <木> -m "sent YYYY-MM-DD"`（どのビルドがどの木かの台帳。古いビルドが呼ぶ入口を消してよいかの判定に使う）
- `/release-check device <n>` でそのビルドの実機チェックリストを作る

## 7. TestFlight と外部テスト

| | 内部テスト | 外部テスト |
|---|---|---|
| 誰に | App Store Connect の利用者（チーム） | メールか公開リンクで招いた人 |
| 審査 | 無し | **その版の最初のビルドに、ベータ版の審査が要る** |
| 要るもの | ビルドだけ | ベータ版の説明 ・ フィードバックのメール ・ 「テストの内容」・ 審査の連絡先とデモアカウント |

- **外部のテスターに配る前に、開発用のログイン（審査用 ・ テスト用の裏口）を閉じる。** 閉じられないなら、本番の利用者が通れない関門の後ろに置く
- 暗号化の申告を毎回聞かれないよう、`app.json` の `ios.infoPlist.ITSAppUsesNonExemptEncryption` を設定する（値は暗号の使い方に合わせてユーザーが決める）

## 8. App Store Connect の作業の分担

土台の `docs/release-checklist.md` の「外部サービスの管理画面の作業の分担」の、App Store Connect の例。
道具（App Store Connect の MCP ・ `asc` CLI）が入っている前提。**書き込みは毎回ユーザーの承認の後。**

| 作業 | 道具で書けるか | 担当 | 文字数の上限と注意 |
|---|---|---|---|
| 説明文 ・ キーワード ・ プロモーション用テキスト ・ 新機能 ・ サポート URL | 書ける（版の地域ごとの情報） | エージェント（承認の後） | 説明 4000 ・ キーワード 100 バイト ・ プロモーション 170 ・ 新機能 4000 |
| アプリ名 ・ サブタイトル ・ プライバシーポリシー URL | 道具に更新が無いことがある | ユーザー（画面） | 名前 30 ・ サブタイトル 30 |
| 画面写真 ・ プレビュー動画 | 道具に無いことがある | ユーザー（画面） | 寸法は端末の大きさごとに決まっている（例: 6.9 インチ 1320×2868） |
| App のプライバシー（集めるデータ） | 画面だけ | ユーザー（材料はエージェント） | 何を集めて誰に渡すかを文書で用意して渡す |
| 年齢区分 | 書ける | エージェント（承認の後） | 記録がまだ無いと更新できない |
| 審査の連絡先 ・ デモアカウント ・ メモ | 書ける | エージェント（メモ）／ユーザー（パスワード） | **記録がまだ無いと更新の道具が使えない** → 最初の1回は画面で保存してもらう ・ パスワードはエージェントが入れない |
| 価格 ・ 配信地域 ・ 課金の商品 | 一部 | ユーザー | 価格と支払いはユーザーが決める |
| テスターとグループ | 書ける | エージェント（承認の後） | テスターのメールはユーザーが渡したものだけ |
| ベータ版の審査への提出 ・ **審査への提出（submit-for-review の族）** | 書ける | **ユーザー** | **常設の承認があってもエージェントは出さない** |

- 道具が安全装置に止められたら、回り道をせず、ユーザーが打つ1行か、画面の手順と貼り付け用の文をすぐ渡す（土台の `CLAUDE.md` の「安全装置に止められたら」）

## 9. 罠（実害つき）

| 罠 | 実害 |
|---|---|
| `.css` のトークンを RN で使う | Web では正しく、実機で崩れた |
| アイコンと起動画面がテンプレートの見本のまま | 29ビルド配った後に気づいた（`/release-check early` の E1） |
| Apple ・ Google のログインのクライアント ID | 提出の前夜に判明した（E2） |
| 本体のフォルダから `eas build` | ローカルのデータ 2.3GB がアーカイブに入った（6） |
| サーバーから入口を消す配備 | 端末に入っていたビルドの画面が落ちる見込みになった（[`convex`](../convex/README.md) の 3） |
| 束を作り直さない走行 | どの束で測ったか言えなくなった（2） |
| 全件の作業フォルダの部品をジャンクションで借りる | 全頁が Expo の初期画面になり、E2E のほぼ全部が時間切れで落ちた（2 の「全件を別の作業フォルダで回す」） |
| 全件を元の作業フォルダで回す | 合格の前の全件 4時間13分のあいだ、ほかの仕事がすべて止まった（2 の「全件を別の作業フォルダで回す」） |
| 並べると時間切れになる本を名簿に入れない | 3つ並べて落ちた9本がどれも5分の時間切れで、1本ずつの取り直しに48分かかった（2 の「1本ずつの組と時間の上位」） |
| 本の上限の字を 5分より長くする | 前の4回で書かれた19本が 400,000〜1,200,000 ms を持ち、5分の時間切れの見張りが効いていなかった（2 の「1本ずつの組と時間の上位」） |
| 全件の 3D を CPU（SwiftShader）で描く | 合格の前の全件 4時間13分の大半が、偽の時計で進めた分の描画だった。全件の設定だけ GPU にして 100分（2 の「全件の 3D は GPU で描く」） |
| 全件の作業フォルダを本体と別のドライブに置く | 全頁が Expo の初期画面になった（2 の「全件を別の作業フォルダで回す」の罠） |
| ビルドの台本をコピーして書き換え | 前回のログを今回の結果として表示した（6） |
| 「1画面に収めて」をそのまま詰めた | 実機で「窮屈」と言われ、往復に2スプリント（土台の Phase A0） |

## 10. スキルの例

| 場面 | 役 | 例 |
|---|---|---|
| 実装 ・ 評価 | Generator ・ Evaluator | `react-native-best-practices` |
| UI の仕上げ | Designer | `ui-ux-pro-max`（**本体だけ**）・ `expo-native-ui` |
| ビルドと配布 | オーケストレーター | `eas-app-stores` |
| 提出の前の確かめ ・ ストアの文 | オーケストレーター（`/release-check`） | `asc-*` の読み取り系 ・ `asc-whats-new-writer` ・ `metadata-optimization` |

## 11. 土台への差し込み

### `docs/runbook.md` の「起動」表

| 項目 | 値 |
|---|---|
| 評価の面 | Expo Web（`expo start --web`）。**実機の保証ではない** |
| 開発サーバー起動（評価用） | `npx expo start --web` |
| ベースURL | `http://localhost:8081`（起動ログのポートに合わせる） |
| 実機確認（手動） | `npx expo start` → Expo Go か開発ビルドで QR を読む |
| 型チェック | `npx tsc --noEmit` |

### `docs/runbook.md` の「テスト」表に足す行

補助ファイルは `scripts/e2e-timing.mjs` をプロジェクトの `scripts/` に、`scripts/e2e-solo.example.json` を `e2e/solo.json` に写す。
3D を描く画面があるなら、2 の「全件の 3D は GPU で描く」の `playwright.full.config.ts` と `scripts/gl-check.mjs` を実装係に作らせる。

| 項目 | 値 |
|---|---|
| 全件（合格の前 ・ 別の作業フォルダ） | 2 の「全件を別の作業フォルダで回す」の手順。オーケストレーターだけが回す |
| 並べる組 | `npx playwright test --project=parallel --workers=3` |
| 1本ずつの組 | `npx playwright test --project=solo --workers=1`（名簿は `e2e/solo.json`） |
| 測りの作業フォルダのポート | `E2E_PORT=8091`（元の作業フォルダは 8081） |
| 時間の上位 | `node scripts/e2e-timing.mjs <結果の JSON…> --top 10`（評価の文書に写す） |
| 1本の時間の目安 | 60秒まで（`playwright.config.ts` の `timeout`。延ばすのは契約が名指した本だけ） |
| 本の上限の字 | 全件に入る本は 300,000 ms まで（`test.setTimeout` ほか ・ 例外は契約が名指した本だけ） |
| 全件の設定 | `playwright.full.config.ts`（3D を GPU で描く ・ `E2E_GL=swiftshader` で前の形）。狙い撃ちの既定は根の `playwright.config.ts`（CPU のまま） |
| 描き手の確かめ | `node scripts/gl-check.mjs gpu`（全件の E2E の組ごとの頭に1行 ・ SwiftShader なら注意） |
| 全件の赤の取り直し | `npx playwright test -c playwright.full.config.ts <ファイル>:<行>`（全件と同じ描き手で） |

### `docs/runbook.md` の「配布」表

| 項目 | 値 |
|---|---|
| ビルド方式 | EAS Build（iOS ・ production） |
| ビルドの台本 | `node scripts/release-build.mjs --build <n> --tree <木>` |
| ビルド元 | `git worktree add --detach ../app-build-<n> <木>`（6） |
| 一括検査 | `npm run build:gate` |
| アーカイブのいつもの大きさ | （初回に測って書く） |
| 送信後のタグ | `testflight/<n>` |
| 月の枠 | （プランと上限） |

### `CLAUDE.md` に足す行（常設の承認の書き方の例）

```markdown
- **`eas build`（iOS ・ production）と `eas submit`（TestFlight まで）には常設の承認がある**（YYYY-MM-DD ユーザー）。
  範囲: 合格した木から、まっさらな worktree で出すビルドと、その TestFlight への送信だけ。
  範囲の外（毎回仰ぐ）: 審査への提出 ・ プランの変更 ・ 追加の支払い ・ Apple のアカウント操作。
  毎回すること: 一括検査 ・ アーカイブの大きさ ・ サーバーの差 0 ・ 費用と番号を status.md に ・ 送信の後にタグ。
  **オーケストレーターだけが打つ。サブエージェントには打たせない**
```
