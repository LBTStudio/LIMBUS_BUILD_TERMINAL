/* Ctrl/Command の実装と同じ判定で、ヘッダーの検索ショートカットをOSごとに表示する。 */
const QUICK_SEARCH_SHORTCUT = (() => {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const platform = String(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || "");
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl+K";
})();

/* V13: 基本機能の説明書（ヘルプ）セクション */
const HELP_ITEMS = [
  { group: "prepare", icon: "settings", title: "駒整形で基本情報を設定する", body: "左側の「ビルド」を開き、「基本」タブでキャラクター名・PL名・立ち絵URL・イニシアティブ・駒の色を設定します。立ち絵URLと差分は「立ち絵URL・差分を編集」から登録します。画像プレビューは初期表示され、必要に応じて一時的に折りたためます。盤面・編集画面・JSONの確認は右側プレビューを使用します。ここでの登録は画像ファイルをCCFOLIAへアップロードする処理ではありません。実際のCCFOLIAでは画像をルームへアップロードし、キャラクター編集画面から選択してください。" },
  { group: "output", icon: "eye", title: "CCFOLIAの駒プレビューを確認する", body: "立ち絵URL・差分はビルド → 基本 → 駒の画像設定から登録します。基本画面内の立ち絵プレビューはURL登録後に表示され、「プレビューを隠す／プレビューを表示」で個別に折りたためます。CCFOLIA表示の確認は別の右側パネルで行います。画面右端（スマートフォンは上部）のプレビュー操作でパネルを開き、「駒」タブを選びます。「盤面」と「編集画面」を切り替えて、現在の出力JSONに基づく表示を確認できます。JSONの確認・コピーも同じ右側パネルのJSONタブで行います。画像はCCFOLIAのルームへ別途アップロードしてから、キャラクター編集画面で設定してください。" },
  { group: "prepare", icon: "persona", title: "人格を装備する", body: "左側の「ビルド」を開き、「人格」タブでカードを一度押すと詳細が表示され、同じカードをもう一度押すと装備します。装備後にHP、SAN、耐性、パッシブ、スキルを確認します。手動編集は上の「はじめに：人格を選ぶ・作る」を参照してください。" },
  { group: "prepare", icon: "persona", title: "公式人格を手動編集して所持ビルドに保存する", body: "人格を装備して「◈ 同期化して手動編集」を押します。これはステータス・パッシブ・スキル・固有バフの編集モードで、ゲーム上の同期ランク（0・00・000）や同期MAXの設定とは別です。編集を終えるときは「✓ 編集を終了（内容は保持）」を押します。所持人格の保存ビルドとして変更を残すには、変更後に「装備解除」を押し、確認画面でOK（変更を所持人格へ保存して装備解除）を選びます。キャンセルすると装備を継続し、変更は現在の状態に残ります。同期ランクと同期MAXは別設定です。同期ランクは「記録」の所持人格詳細で設定でき、同期MAXはそこに加えて装備中の人格パネルからも切り替えられます。" },
  { group: "prepare", icon: "ego", title: "E.G.Oをランク枠に装備・解析する", body: "ビルド内の「E.G.O」タブでZAYINからALEPHまでの各ランク枠に装備します。装備済み枠を押すと右側に簡易詳細が表示されます。全文の確認・編集は、その詳細で「解析を開始」を押します。終えるときは「解析を終了」を押すと内容を保持して終了します。未解析のE.G.Oは、必要な自我の欠片が不足していると解析を開始できません。" },
  { group: "prepare", icon: "plus", title: "オリジナルE.G.Oを作成する", body: "ビルド内の「E.G.O」タブで「E.G.Oを新規作成」を押し、名前と作成ランクを入力して作成します。選んだランク枠が埋まっている場合は確認が表示されます。作成後は対象の枠を選び、「解析を開始」して効果・ダイスなどを編集します。" },
  { group: "prepare", icon: "item", title: "未所持の候補はショップで探す", body: "ショップではサポート・E.G.O・精神・アイテムなどを購入／入手できます。ビルド側のサポート・精神タブは初期状態で「所持のみ」を表示します。候補が見つからないときは「未所持も表示（全体から選ぶ）」へ切り替えるか、ショップで入手してからビルドへ戻ります。" },
  { group: "blocks", icon: "skill", title: "戦術スキルを確認・編集する", body: "スキルタブでは、戦術スキルのオーダー、名称、種別、大罪、範囲、効果、ダイスを確認・編集します。d値・d数が変動する効果は、スキル全体または個別ダイスで変動設定を選びます。" },
  { group: "blocks", icon: "passive", title: "パッシブとサポートを確認・編集する", body: "人格パッシブの入力欄を編集するには、まず人格タブで「◈ 同期化して手動編集」を有効にします。表示カードへ戻すには「カード表示に戻す」を使います。サポートパッシブは、編集できる状態でカードの「この枠を編集」を押します。候補一覧は選択して詳細を確認し、「通常スロットへ装備」などから装備します。選択中のカードをもう一度クリック／タップして装備することもできます。ビルド側の候補は初期状態で「所持のみ」です。未所持候補は「未所持も表示（全体から選ぶ）」を選ぶと、一覧から購入して装備できます。" },
  { group: "blocks", icon: "spirit", title: "精神・強化を確認・編集する", body: "精神タブでは混乱時の挙動を、強化タブでは身体強化と特殊強化を確認・編集します。該当する項目がない場合は空欄のままにします。" },
  { group: "blocks", icon: "settings", title: "カスタム代入式と組込式を編集する", body: "カスタム代入式は「ビルド」→「基本」→「代入式」で編集します。式は装備中の人格ごとに保存されるため、対象の人格を装備してから追加・編集してください。組込式（MT／DM／DT／MDT／QB）の上書き・非表示、自動補正、追記コマンドは「詳細設定」で調整します。メモ／チャットパレットの段落順は設定ではなく、プレビューの各タブで並べ替えます。" },
  { group: "output", icon: "drag", title: "表示・出力順を変更する", body: "スキル順はビルド→スキルの一覧、ステータス順はビルド→基本→ステータス（ST）、ラベル順は同じ基本タブ内の「ラベル（パラメータ）」で変更します。メモ／チャットパレットの段落順はプレビューの各タブで変更します。各一覧の「⋮⋮」グリップをドラッグし、スマートフォンではグリップを押し続けてから動かします。対応する一覧では矢印／▲▼ボタンも使えます。" },
  { group: "output", icon: "eye", title: "プレビューとJSON出力を確認する", body: "プレビューは右側パネルの一か所に表示します。格納中はパネル内の内容だけでなく、基本画面に別の簡易プレビューや立ち絵画像も残しません。PCでは画面右端、スマートフォンでは上部の目のボタンから展開できます。JSONをコピー／出力する前に、除外設定も含めてプレビューを確認してください。" },
  { group: "operation", icon: "undo", title: "変更を戻す・やり直す", body: "入力や並べ替えを間違えた場合は、画面上部の矢印で元に戻す・やり直すことができます。PCでは入力欄の外でCtrl+Zを押すとアプリ全体の直前の変更を戻し、Ctrl+Shift+ZまたはCtrl+Yでやり直せます。入力欄にカーソルがある間は、Ctrl+Zは文字入力の取り消しを優先します。" },
  { group: "operation", icon: "search", title: "クイック検索で画面や候補を探す", body: "クイック検索はPCではCtrl+K（Macでは⌘K）、スマートフォンでは検索ボタンから開きます。画面移動や操作、人格・E.G.O・アイテム候補を横断して探す機能です。通常の人格図鑑では名前・効果・キーワード、大罪・所属・耐性・所持条件など、E.G.O一覧では名前・効果・キーワード、ランク・必要資源／除外資源・所持条件などで絞り込めます。同期ランク／同期MAXは、通常の人格図鑑の共通フィルターではありません。一方、「記録」の所持人格一覧には同期・同期ランク／MAXの絞り込みがあり、設定変更は所持人格詳細から行います。" },
  { group: "save", icon: "archive", title: "所持ライブラリを保存する", body: "記録タブでは所持データと保存済みビルド、リザルトと収支を確認します。PCでは上部バーのアーカイブアイコン「所持ライブラリを保存」、スマートフォンや幅の狭い画面では「操作・保存」（または「その他」）からJSONファイルを書き出し、別端末へ引き継げます。この専用ファイルは登録済みの所持データ・保存済みビルドに加えて、お気に入り・履歴を含みます。現在の作業状態ファイルとは別です。読み込み時は「所持ライブラリ」および「お気に入り・最近の履歴」の適用範囲を確認してください。" },
  { group: "save", icon: "download", title: "作業状態を保存・復元する", body: "通常の編集内容はブラウザー内に自動保存されます。画面上部の保存状態が「端末内保存不可」と表示された場合は、作業を失わないようJSONファイルにも保存してください。「現在の作業状態を保存」は現在のキャラクターだけでなく、所持データ・導入アイテム・リザルト／収支明細・設定なども含む広い作業データを書き出します。読み込み時はファイルに存在するカテゴリが初期選択されます。適用すると選択したカテゴリを上書きするため、残したいものはチェックを外し、表示された適用範囲を確認してください。なお、抽選ログは現行のカテゴリ選択読み込みでは復元されません。" },
  { group: "save", icon: "cloud", title: "オンライン保全・別端末への復元", body: "アカウント選択画面または「アカウントを切替・管理」の中にある「オンライン保全（復旧キー方式）」を開きます。元の端末で「復旧キーを発行して保全」を押すと全アカウントを初回保存し、復旧キーのファイルをダウンロードします。この端末では以後の変更が自動同期の対象になります。復旧キーは再発行できない秘密情報なので、別の安全な場所へ保管してください。別端末ではキーを入力して照合し、アカウント数・内容差分を確認してから「クラウドの内容でこの端末を復元」または「この端末の内容でクラウドを更新」を選びます。Google／Xなどの外部ログインは使いません。AES-256-GCMに対応しないブラウザーでは平文送信となるため、最新ブラウザーを使い、全アカウントJSONも別に保管してください。詳しくは docs/optional-account-cloud-backup.md を参照してください。" },
  { group: "imports", icon: "persona", title: "人格データを文章から取り込む", body: "「ビルド」を開き、「人格」タブを選びます。人格一覧の上部操作列にある「テキスト流し込み反映」を押してください（人格未選択時は詳細欄にも同じボタンがあります）。入力方法は「完成データを分けて入力」「一括テキストを貼り付け」「硝子窓URLから移行」「LBT共有リンクから移行」の4つ。LBT共有リンクからは人格本体のみを取り込み、サポートパッシブ・E.G.O・精神・強化・アイテム・所持情報は対象外です。解析結果とエラーを確認し、必要なら同期元を選んでから「この人格を作成」または「同期人格として反映」を押します。既存の公式人格データ自体を書き換える機能ではありません。" },
  { group: "imports", icon: "copy", title: "リザルト／購入履歴を文章から取り込む", body: "「記録」→「リザルトを記録」カードの「取り込む」→「テキスト流し込み」です。「【シナリオ名】」「報酬｜」「購入｜」「追加購入｜」などを貼り付けると、リザルトと支出の候補が表示されます。読み取れなかった行、金額が決められない支出、除外する行を確認してから「取り込む」を押します。" },
  { group: "imports", icon: "link", title: "硝子窓のキャラクターURLから取り込む", body: "キャラクター全体の所持・履歴を移す場合は、起動時のキャラクター選択画面か上部のキャラクター表示から対象キャラクターを選び、カードの「編集」を押します。「硝子窓の共有データ」内の「共有URLから取り込む」へ進み、対象項目・入手方法・追加予定を確認してから確定します。人格1件だけの草案URLは、人格の「テキスト流し込み反映」内にある「硝子窓URLから移行」を使います。" },
  { group: "imports", icon: "roster", title: "所持人格の一覧をまとめて取り込む", body: "「記録」→「リザルトを記録」→「取り込む」→「所持人格リストを取り込む」です。名前を改行で貼り、「検出する」で一致候補を確認し、見つからない名称を必要に応じて解決してから「保存する」を押します。これは所持一覧の追加であり、リザルトや購入履歴の取り込みとは別機能です。" },
  { group: "accounts", icon: "roster", title: "キャラクター（アカウント）を選ぶ・作る", body: "初回は「最初のキャラクターを作る」からキャラクター名だけ入力し、「作成して開く」を押します。用途タグ・アイコンは任意で、後から設定できます。既存のキャラクターがある場合は「作業するキャラクターを選ぶ」からカードを選びます。データはキャラクターごとに分かれ、ビルド・所持品・リザルトをこのブラウザー内に保存します。" },
  { group: "accounts", icon: "settings", title: "アカウントを編集・切替・削除する", body: "画面上部の現在アカウント表示を押すか、「設定」→「アカウントを切替・管理」を開きます。カードの「編集」から名前、用途タグ、アイコンを変更し、「保存」を押します。同じ編集欄から硝子窓URLの取り込みも開始できます。削除後は直近1件だけごみ箱に残り、「元に戻す」で復元できます。次の削除で前のごみ箱は完全に削除され、ごみ箱の「完全に削除」も取り消せません。最後の1件は削除できません。" },
  { group: "record", icon: "roster", title: "リザルトと収支を確認する", body: "「記録」のリザルト／収支タブで、セッションごとの報酬、抽出チケット、購入履歴、現在の残高を確認します。新規リザルトは「リザルトを記録」から追加し、既存カードの「編集」から訂正します。結果テキストにDB上のE.G.O購入名が一意に含まれる場合は所持にも追加し、購入費は「E.G.O入手」の明細に記録します。硝子窓の一括取り込みは1件ずつではなくアカウント全体へ反映する操作です。" },
  { group: "record", icon: "item", title: "手動の支出・消耗を記録する", body: "価格がデータベースにない購入や、手動で記録したい消耗は、記録画面の「支出・消耗を記録」から名前・種別・LP／欠片を入力して「記録」を押します。所持操作などから自動で作成される明細を、同じ消費について重ねて入力しないよう注意してください。" },
  { group: "save", icon: "share", title: "共有シートと保存ファイルを使い分ける", body: "「共有シートを開く」は人に見せる共有用HTMLを作る機能、「CCFOLIA JSONをコピー」はセッション用データの出力、「現在の作業状態を保存」は広い作業データのJSON、「所持ライブラリを保存」は所持人格・E.G.O・保存済みビルドやお気に入り・履歴の引き継ぎです。「オンライン保全（復旧キー方式）」は全アカウントをクラウドへ保全し、復旧キーで別端末へ移す機能です。互いに代用できるものではありません。保存データの読み込みでは、適用対象のチェックを確認してください。" }
];

const GUIDE_FLOWS = {
  main: {
    title: "基本の進め方",
    note: "普段の編集はこの端末のブラウザー内へ自動保存されます。別端末へ移すときは保存ファイルを使います。",
    nodes: [
      { step: "01", title: "キャラクターを作成・選択", body: "初回は名前だけ入力。既存データがあれば使うキャラクターを選ぶ" },
      { step: "02", title: "ビルド（基本）", body: "立ち絵・名前・行動順・駒色・ST・ラベルを整える" },
      { step: "03", title: "ビルド", body: "基本・人格・スキル・パッシブ・E.G.O等を整える" },
      { step: "04", title: "ショップ（必要な場合）", body: "未所持の候補を探して購入・入手する" },
      { step: "05", title: "プレビュー → CCFOLIA JSON", body: "出力を確認し、必要な形式でコピー・保存" }
    ]
  },
  imports: {
    title: "取り込み口は、入れたいものによって違います",
    note: "4つは別々の入口です。上から順に全部実行する必要はありません。入れたいデータを選び、解析結果・未解決項目・反映先を確認してから確定します。",
    alternatives: true,
    nodes: [
      { step: "A", title: "人格データそのもの", body: "ビルド → 人格 → テキスト流し込み反映" },
      { step: "B", title: "セッション報酬・購入履歴", body: "記録 → リザルトを記録 → 取り込む → テキスト流し込み" },
      { step: "C", title: "硝子窓のキャラクター全体", body: "キャラクター選択 → 対象キャラクターの編集 → 共有URLから取り込む" },
      { step: "D", title: "所持人格の名前一覧", body: "記録 → リザルトを記録 → 取り込む → 所持人格リストを取り込む" }
    ]
  },
  account: {
    title: "硝子窓のキャラクターURLを取り込む",
    note: "人格URLだけを移す場合は、人格タブの「テキスト流し込み反映」→「硝子窓URLから移行」を使います。キャラクター全体の取り込みとは別の入口です。",
    nodes: [
      { step: "01", title: "キャラクターを選ぶ", body: "起動時の選択画面／上部のキャラクター表示／設定の管理ボタン" },
      { step: "02", title: "対象キャラクターの「編集」", body: "違うアカウントを選ばないよう、名前を確認する" },
      { step: "03", title: "「共有URLから取り込む」", body: "URLを貼り付けてデータを読み込む" },
      { step: "04", title: "項目・候補・件数を確認", body: "反映したい内容を選んでから確定する" }
    ]
  },
  save: {
    title: "保存・共有・出力は目的が違います",
    note: "下の6つは目的が異なる機能です。順番に実行する手順ではありません。共有シートとCCFOLIA JSONはバックアップの代わりにならず、オンライン保全もJSONバックアップを不要にするものではありません。",
    alternatives: true,
    nodes: [
      { step: "A", title: "自動保存", body: "同じ端末・同じブラウザーで続きを編集する" },
      { step: "B", title: "現在の作業状態を保存", body: "所持・設定・リザルト等を含む広い作業状態のJSON" },
      { step: "C", title: "所持ライブラリを保存", body: "所持人格・E.G.O・保存ビルド + お気に入り・履歴" },
      { step: "D", title: "オンライン保全", body: "全アカウントを復旧キーで保全・別端末へ復元" },
      { step: "E", title: "共有シート", body: "共有相手に見せるHTMLを作成する" },
      { step: "F", title: "CCFOLIA JSON", body: "セッションで使うキャラクター出力を作る" }
    ]
  }
};

const GUIDE_ITEM_FLOW_KINDS = {
  "駒整形で基本情報を設定する": "basicSettings",
  "CCFOLIAの駒プレビューを確認する": "ccfoliaPreview",
  "人格を装備する": "equipPersona",
  "公式人格を手動編集して所持ビルドに保存する": "manualPersona",
  "E.G.Oをランク枠に装備・解析する": "egoAnalysis",
  "オリジナルE.G.Oを作成する": "createEgo",
  "未所持の候補はショップで探す": "ownedCandidates",
  "戦術スキルを確認・編集する": "tacticalSkills",
  "パッシブとサポートを確認・編集する": "passivesSupport",
  "精神・強化を確認・編集する": "spiritEnhancements",
  "カスタム代入式と組込式を編集する": "formulas",
  "表示・出力順を変更する": "reorder",
  "プレビューとJSON出力を確認する": "previewJson",
  "変更を戻す・やり直す": "undoRedo",
  "クイック検索で画面や候補を探す": "quickSearch",
  "所持ライブラリを保存する": "ownedLibrary",
  "作業状態を保存・復元する": "stateRestore",
  "オンライン保全・別端末への復元": "cloudRecovery",
  "人格データを文章から取り込む": "personaTextImport",
  "リザルト／購入履歴を文章から取り込む": "resultTextImport",
  "硝子窓のキャラクターURLから取り込む": "accountUrlImport",
  "所持人格の一覧をまとめて取り込む": "rosterTextImport",
  "キャラクター（アカウント）を選ぶ・作る": "chooseAccount",
  "アカウントを編集・切替・削除する": "manageAccount",
  "リザルトと収支を確認する": "ledgerReview",
  "手動の支出・消耗を記録する": "manualExpense",
  "共有シートと保存ファイルを使い分ける": "shareData"
};

Object.assign(GUIDE_FLOWS, {
  "basicSettings": {
    "title": "基本情報を整える",
    "note": "基本タブの立ち絵登録とCCFOLIAへの画像アップロードは別操作です。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → 基本",
        "body": "名前・PL名・行動順・駒色を設定"
      },
      {
        "step": "02",
        "title": "立ち絵URL・差分を編集",
        "body": "URLを1行ずつ登録して閉じる"
      },
      {
        "step": "03",
        "title": "画像プレビューを確認",
        "body": "基本画像と差分を確認して調整"
      }
    ]
  },
  "ccfoliaPreview": {
    "title": "CCFOLIA表示を確認する",
    "note": "基本タブの立ち絵プレビューと右側のCCFOLIAプレビューは別機能です。",
    "nodes": [
      {
        "step": "01",
        "title": "右側プレビューを開く",
        "body": "PCは右端、スマートフォンは上部の目のボタン"
      },
      {
        "step": "02",
        "title": "「駒」タブを選ぶ",
        "body": "現在の出力内容を表示"
      },
      {
        "step": "03",
        "title": "盤面／編集画面を切替",
        "body": "両方の表示例を確認"
      },
      {
        "step": "04",
        "title": "JSONタブを確認",
        "body": "コピー前に出力内容と除外設定を点検"
      }
    ]
  },
  "equipPersona": {
    "title": "人格を選んで装備する",
    "note": "1回目は詳細表示、同じカードの2回目の選択で装備します。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → 人格",
        "body": "人格一覧を開く"
      },
      {
        "step": "02",
        "title": "候補カードを1回選ぶ",
        "body": "能力・説明を詳細欄で確認"
      },
      {
        "step": "03",
        "title": "同じカードを再選択",
        "body": "選択中の人格を装備"
      },
      {
        "step": "04",
        "title": "装備結果を確認",
        "body": "HP・SAN・耐性・パッシブ・スキル"
      }
    ]
  },
  "manualPersona": {
    "title": "公式人格の編集を保存する",
    "note": "編集モードの終了と所持ビルドへの保存は別操作です。",
    "nodes": [
      {
        "step": "01",
        "title": "人格を装備",
        "body": "対象の公式人格をビルドへ装備"
      },
      {
        "step": "02",
        "title": "手動編集を開始",
        "body": "「◈ 同期化して手動編集」"
      },
      {
        "step": "03",
        "title": "編集を終了",
        "body": "「✓ 編集を終了（内容は保持）」"
      },
      {
        "step": "04",
        "title": "装備解除して保存",
        "body": "確認画面でOK（所持人格へ保存）"
      }
    ]
  },
  "egoAnalysis": {
    "title": "E.G.Oを装備・解析する",
    "note": "解析開始には必要な自我の欠片が必要です。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → E.G.O",
        "body": "装備するランク枠を選ぶ"
      },
      {
        "step": "02",
        "title": "装備済み枠を選択",
        "body": "右側の簡易詳細を開く"
      },
      {
        "step": "03",
        "title": "解析を開始",
        "body": "必要な欠片を確認して編集へ"
      },
      {
        "step": "04",
        "title": "解析を終了",
        "body": "内容を保持して解析モードを閉じる"
      }
    ]
  },
  "createEgo": {
    "title": "オリジナルE.G.Oを作成する",
    "note": "枠が埋まっている場合は置き換えるかどうかを確認します。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → E.G.O",
        "body": "「E.G.Oを新規作成」"
      },
      {
        "step": "02",
        "title": "名前と作成ランク",
        "body": "作成先のランクを決める"
      },
      {
        "step": "03",
        "title": "作成して枠を選ぶ",
        "body": "既存枠の置き換え確認に注意"
      },
      {
        "step": "04",
        "title": "解析を開始して編集",
        "body": "効果・ダイス等を編集し、解析を終了"
      }
    ]
  },
  "ownedCandidates": {
    "title": "未所持候補を表示する",
    "note": "ビルド側の候補一覧は初期状態で「所持のみ」です。",
    "nodes": [
      {
        "step": "01",
        "title": "対象タブを開く",
        "body": "ビルド → サポート／精神など"
      },
      {
        "step": "02",
        "title": "表示範囲を切り替える",
        "body": "「未所持も表示（全体から選ぶ）」"
      },
      {
        "step": "03",
        "title": "候補の詳細を確認",
        "body": "名前・効果・入手条件を確認"
      },
      {
        "step": "04",
        "title": "必要ならショップで入手",
        "body": "購入後にビルドへ戻って装備"
      }
    ]
  },
  "tacticalSkills": {
    "title": "戦術スキルを編集する",
    "note": "スキルの効果・種別・範囲・ダイスは項目ごとに確認します。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → スキル",
        "body": "編集するスキル枠を選ぶ"
      },
      {
        "step": "02",
        "title": "基本情報を整える",
        "body": "オーダー・名称・種別・大罪・範囲"
      },
      {
        "step": "03",
        "title": "効果とダイスを編集",
        "body": "効果文・ダイス数・ダイス値を入力"
      },
      {
        "step": "04",
        "title": "変動設定を確認",
        "body": "d値・d数はスキル全体／各ダイスで設定"
      }
    ]
  },
  "passivesSupport": {
    "title": "パッシブとサポートを編集する",
    "note": "人格パッシブの編集とサポートパッシブの装備は別操作です。",
    "nodes": [
      {
        "step": "01",
        "title": "人格パッシブを編集",
        "body": "人格タブで「◈ 同期化して手動編集」"
      },
      {
        "step": "02",
        "title": "サポート枠を編集",
        "body": "対象枠の「この枠を編集」"
      },
      {
        "step": "03",
        "title": "候補を選び詳細を確認",
        "body": "カードを選び効果と装備先を確認"
      },
      {
        "step": "04",
        "title": "装備を確定",
        "body": "通常スロット等の装備ボタンか再タップ"
      }
    ]
  },
  "spiritEnhancements": {
    "title": "精神と強化を編集する",
    "note": "該当する項目だけを編集し、不要な欄は空欄のままにします。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → 精神",
        "body": "混乱時の挙動などを確認"
      },
      {
        "step": "02",
        "title": "ビルド → 強化",
        "body": "身体強化と特殊強化を確認"
      },
      {
        "step": "03",
        "title": "必要な項目を編集",
        "body": "該当する内容だけ入力"
      },
      {
        "step": "04",
        "title": "不要な項目は空欄",
        "body": "対象外の効果を追加しない"
      }
    ]
  },
  "formulas": {
    "title": "代入式を編集する",
    "note": "カスタム代入式は装備中の人格ごとに保存されます。",
    "nodes": [
      {
        "step": "01",
        "title": "対象人格を装備",
        "body": "編集する人格を先に選ぶ"
      },
      {
        "step": "02",
        "title": "ビルド → 基本 → 代入式",
        "body": "カスタム代入式の編集欄を開く"
      },
      {
        "step": "03",
        "title": "式を追加・変更",
        "body": "対象人格で使う式を編集"
      },
      {
        "step": "04",
        "title": "組込式は詳細設定",
        "body": "MT／DM／DT／MDT／QB等を調整"
      }
    ]
  },
  "reorder": {
    "title": "表示順を並べ替える",
    "note": "メモとチャットパレットはプレビュー側で並べ替えます。",
    "nodes": [
      {
        "step": "01",
        "title": "対象一覧を開く",
        "body": "スキル／基本のST・ラベル／プレビュー"
      },
      {
        "step": "02",
        "title": "⋮⋮グリップをつかむ",
        "body": "PCはドラッグ、スマホは長押し"
      },
      {
        "step": "03",
        "title": "目的の位置へ移動",
        "body": "移動先で離す"
      },
      {
        "step": "04",
        "title": "順序を確認",
        "body": "矢印／▲▼も使い、プレビューで確認"
      }
    ]
  },
  "previewJson": {
    "title": "プレビューとJSONを確認する",
    "note": "コピー前に出力対象と除外設定が意図どおりか確認します。",
    "nodes": [
      {
        "step": "01",
        "title": "プレビューを開く",
        "body": "PCは右端、スマホは目のボタン"
      },
      {
        "step": "02",
        "title": "必要なタブを確認",
        "body": "メモ・チャットパレット・駒・JSON"
      },
      {
        "step": "03",
        "title": "出力対象を点検",
        "body": "除外設定や表示順を確認"
      },
      {
        "step": "04",
        "title": "JSONをコピー／出力",
        "body": "セッション用データとして取り出す"
      }
    ]
  },
  "undoRedo": {
    "title": "変更を戻す・やり直す",
    "note": "入力欄にカーソルがある間は文字入力の取り消しが優先されます。",
    "nodes": [
      {
        "step": "01",
        "title": "変更を加える",
        "body": "入力や並べ替えなどを行う"
      },
      {
        "step": "02",
        "title": "元に戻す",
        "body": "上部の戻す矢印／入力欄外でCtrl+Z"
      },
      {
        "step": "03",
        "title": "やり直す",
        "body": "上部の矢印／Ctrl+Shift+Z／Ctrl+Y"
      },
      {
        "step": "04",
        "title": "入力欄では注意",
        "body": "文字入力とアプリ全体のUndoは別"
      }
    ]
  },
  "quickSearch": {
    "title": "クイック検索を使う",
    "note": "画面・操作・人格・E.G.O・アイテム候補を横断して検索します。",
    "nodes": [
      {
        "step": "01",
        "title": "検索を開く",
        "body": "PC Ctrl+K／Mac ⌘K／スマホは検索ボタン"
      },
      {
        "step": "02",
        "title": "目的や名前を入力",
        "body": "画面名・ボタン名・候補名で検索"
      },
      {
        "step": "03",
        "title": "検索結果を選ぶ",
        "body": "該当する操作や候補を開く"
      },
      {
        "step": "04",
        "title": "必要なら絞り込む",
        "body": "一覧ごとの専用フィルターも使う"
      }
    ]
  },
  "ownedLibrary": {
    "title": "所持ライブラリを保存する",
    "note": "作業状態ファイルとは別に所持データ・保存ビルド・お気に入り・履歴を引き継ぎます。",
    "nodes": [
      {
        "step": "01",
        "title": "記録タブを開く",
        "body": "所持データと保存済みビルドを確認"
      },
      {
        "step": "02",
        "title": "所持ライブラリを保存",
        "body": "PCはアーカイブ、狭い画面は操作・保存"
      },
      {
        "step": "03",
        "title": "JSONファイルを保管",
        "body": "別端末へファイルを移動"
      },
      {
        "step": "04",
        "title": "新しい端末で読み込む",
        "body": "所持ライブラリ・お気に入り・履歴の範囲を確認"
      }
    ]
  },
  "stateRestore": {
    "title": "作業状態を保存・復元する",
    "note": "読み込み時に選択したカテゴリは現在のデータを上書きします。",
    "nodes": [
      {
        "step": "01",
        "title": "現在の作業状態を保存",
        "body": "操作・保存からJSONを書き出す"
      },
      {
        "step": "02",
        "title": "別端末で読み込む",
        "body": "保存データを読み込むからJSONを選ぶ"
      },
      {
        "step": "03",
        "title": "適用範囲を確認",
        "body": "対象カテゴリと上書き範囲を点検"
      },
      {
        "step": "04",
        "title": "必要なカテゴリだけ反映",
        "body": "残す項目はチェックを外して適用"
      }
    ]
  },
  "cloudRecovery": {
    "title": "オンライン保全・別端末への復元",
    "note": "復旧キーは再発行できません。JSONバックアップも別に保管します。",
    "nodes": [
      {
        "step": "01",
        "title": "元端末で保全を開始",
        "body": "アカウント管理 → オンライン保全"
      },
      {
        "step": "02",
        "title": "キーを安全に保管",
        "body": "復旧キーをダウンロードし端末外へ退避"
      },
      {
        "step": "03",
        "title": "新しい端末で照合",
        "body": "アカウント数・内容・差分を確認"
      },
      {
        "step": "04",
        "title": "反映方向を選択",
        "body": "クラウド→端末／端末→クラウド"
      }
    ]
  },
  "personaTextImport": {
    "title": "人格データを文章から取り込む",
    "note": "LBT共有リンクから移せるのは人格本体で、サポート・E.G.O・所持情報は対象外です。",
    "nodes": [
      {
        "step": "01",
        "title": "ビルド → 人格",
        "body": "「テキスト流し込み反映」を開く"
      },
      {
        "step": "02",
        "title": "入力方法を選択",
        "body": "分割入力／一括文章／硝子窓URL／LBT共有リンク"
      },
      {
        "step": "03",
        "title": "解析結果を確認",
        "body": "能力・スキル・不足・エラーを点検"
      },
      {
        "step": "04",
        "title": "反映先を決めて確定",
        "body": "同期または新規作成を選ぶ"
      }
    ]
  },
  "resultTextImport": {
    "title": "報酬・購入履歴を取り込む",
    "note": "読み取り結果を確認し、不要な支出のチェックを外してから確定します。",
    "nodes": [
      {
        "step": "01",
        "title": "記録 → リザルトを記録",
        "body": "「取り込む」を開く"
      },
      {
        "step": "02",
        "title": "テキスト流し込み",
        "body": "報酬・購入履歴の文章を貼り付け"
      },
      {
        "step": "03",
        "title": "候補と不明行を確認",
        "body": "金額・入手方法・読めない行を点検"
      },
      {
        "step": "04",
        "title": "取り込むを押して記録",
        "body": "不要な行を外して確定"
      }
    ]
  },
  "accountUrlImport": {
    "title": "キャラクター全体のURLを取り込む",
    "note": "人格1件の草案URLは人格タブのテキスト流し込みから取り込みます。",
    "nodes": [
      {
        "step": "01",
        "title": "取り込み先アカウントを選ぶ",
        "body": "キャラクター名を確認"
      },
      {
        "step": "02",
        "title": "アカウントカードの編集",
        "body": "硝子窓の共有データを開く"
      },
      {
        "step": "03",
        "title": "共有URLから取り込む",
        "body": "URLを貼り付けて読み込む"
      },
      {
        "step": "04",
        "title": "対象数と帰属先を確認",
        "body": "取り込む項目を選び確定"
      }
    ]
  },
  "rosterTextImport": {
    "title": "所持人格の名前一覧を取り込む",
    "note": "報酬・購入履歴を記録するテキスト流し込みとは別機能です。",
    "nodes": [
      {
        "step": "01",
        "title": "記録 → リザルトを記録",
        "body": "「取り込む」を開く"
      },
      {
        "step": "02",
        "title": "所持人格リストを取り込む",
        "body": "人格名を1行ずつ貼り付ける"
      },
      {
        "step": "03",
        "title": "検出する",
        "body": "一致候補と未解決の名前を確認"
      },
      {
        "step": "04",
        "title": "候補を解決して保存",
        "body": "手動選択して「保存する」"
      }
    ]
  },
  "chooseAccount": {
    "title": "キャラクターを選ぶ・作る",
    "note": "用途タグとアイコンは任意で、データはキャラクターごとに分かれます。",
    "nodes": [
      {
        "step": "01",
        "title": "初回は名前を入力",
        "body": "「最初のキャラクターを作る」"
      },
      {
        "step": "02",
        "title": "作成して開く",
        "body": "「作成して開く」を押す"
      },
      {
        "step": "03",
        "title": "次回以降はカードを選択",
        "body": "「作業するキャラクターを選ぶ」"
      },
      {
        "step": "04",
        "title": "作業を開始",
        "body": "ビルド・記録などを開く"
      }
    ]
  },
  "manageAccount": {
    "title": "アカウントを編集・切替・削除する",
    "note": "削除は直近1件のみ復元可能です。次の削除や完全削除は取り消せません。",
    "nodes": [
      {
        "step": "01",
        "title": "アカウント管理を開く",
        "body": "上部の現在アカウント表示／設定から管理"
      },
      {
        "step": "02",
        "title": "編集・切替",
        "body": "カードの「編集」または別カードを選択"
      },
      {
        "step": "03",
        "title": "削除する場合",
        "body": "対象カードの削除を選び確認"
      },
      {
        "step": "04",
        "title": "必要ならごみ箱から復元",
        "body": "直近1件の「元に戻す」"
      }
    ]
  },
  "ledgerReview": {
    "title": "リザルトと収支を確認する",
    "note": "購入・報酬の記録と現在の残高を同じ記録画面で確認できます。",
    "nodes": [
      {
        "step": "01",
        "title": "記録を開く",
        "body": "リザルト／収支の一覧を表示"
      },
      {
        "step": "02",
        "title": "セッションカードを選ぶ",
        "body": "報酬・抽出チケット・購入履歴"
      },
      {
        "step": "03",
        "title": "収支と残高を確認",
        "body": "LP・欠片・チケットの現在値"
      },
      {
        "step": "04",
        "title": "訂正・追加",
        "body": "既存は「編集」、新規は「リザルトを記録」"
      }
    ]
  },
  "manualExpense": {
    "title": "支出・消耗を手動記録する",
    "note": "自動作成された同じ支出を二重に記録しないよう確認します。",
    "nodes": [
      {
        "step": "01",
        "title": "記録画面を開く",
        "body": "「支出・消耗を記録」を選ぶ"
      },
      {
        "step": "02",
        "title": "内容を入力",
        "body": "名前・種別・LP／欠片を設定"
      },
      {
        "step": "03",
        "title": "記録を押す",
        "body": "支出・消耗の明細へ追加"
      },
      {
        "step": "04",
        "title": "履歴を確認",
        "body": "同じ支出が自動記録されていないか点検"
      }
    ]
  },
  "shareData": {
    "title": "共有・バックアップ・出力を使い分ける",
    "note": "共有HTML・作業JSON・所持ライブラリJSON・CCFOLIA JSONは目的も内容も異なります。",
    "nodes": [
      {
        "step": "01",
        "title": "人に見せる",
        "body": "共有シート → 共有用HTML"
      },
      {
        "step": "02",
        "title": "作業を保管・移動",
        "body": "現在の作業状態を保存 → 作業JSON"
      },
      {
        "step": "03",
        "title": "所持データを移動",
        "body": "所持ライブラリを保存 → 所持JSON"
      },
      {
        "step": "04",
        "title": "セッション用に出力",
        "body": "CCFOLIA JSONをコピー"
      },
      {
        "step": "05",
        "title": "別端末へ同期",
        "body": "オンライン保全（復旧キー方式）"
      }
    ]
  }
});

const GUIDE_UI_LOCATORS = {
  "persona-import": {
    title: "「テキスト流し込み反映」はここ",
    image: "docs/tutorial-captures/persona-import-desktop.webp",
    mobileImage: "docs/tutorial-captures/persona-import-mobile.webp",
    alt: "実際のビルド画面。橙色の枠と矢印で人格一覧上部の「テキスト流し込み反映」を示す",
    note: "実画面に矢印と枠を重ねています。「人格一覧」の上部操作列にあり、人格をまだ装備していなくても使えます。"
  },
  "result-import": {
    title: "リザルト文章の入口はここ",
    image: "docs/tutorial-captures/result-text-import-desktop.webp",
    mobileImage: "docs/tutorial-captures/result-text-import-mobile.webp",
    alt: "実際の記録画面。開いた取り込みメニュー内の「テキスト流し込み」を橙色の枠と矢印で示す",
    note: "人格データではなく、報酬・購入履歴の文章を記録する入口です。"
  },
  "roster-import": {
    title: "所持人格の名前一覧はここ",
    image: "docs/tutorial-captures/roster-import-desktop.webp",
    mobileImage: "docs/tutorial-captures/roster-import-mobile.webp",
    alt: "実際の記録画面。取り込みメニューの「所持人格リストを取り込む」を橙色の枠と矢印で示す",
    note: "名前の一覧を所持データへ加える機能です。リザルトや購入履歴の記録とは別です。"
  },
  account: {
    title: "キャラクター全体の共有URLはここ",
    image: "docs/tutorial-captures/account-share-import-desktop.webp",
    mobileImage: "docs/tutorial-captures/account-share-import-mobile.webp",
    alt: "実際のアカウント編集画面。「共有URLから取り込む」を橙色の枠と矢印で示す",
    note: "対象キャラクターの「編集」を開いた中にあります。先に反映先の名前を確認してください。"
  },
  "save-share": {
    title: "保存・共有のメニューはここ",
    image: "docs/tutorial-captures/save-work-state-desktop.webp",
    mobileImage: "docs/tutorial-captures/save-work-state-mobile.webp",
    alt: "実際の操作・保存メニュー。「現在の作業状態を保存」を橙色の枠と矢印で示す",
    secondaryTitle: "共有用HTMLを作る「共有シートを開く」はここ",
    secondaryImage: "docs/tutorial-captures/share-sheet-desktop.webp",
    secondaryMobileImage: "docs/tutorial-captures/share-sheet-mobile.webp",
    secondaryAlt: "実際の操作・保存メニュー。「共有シートを開く」を橙色の枠と矢印で示す",
    note: "共有シートは人に見せるHTML、保存ファイルはバックアップ用です。目的に合う項目を選んでください。"
  }
};

const GuideUiLocator = ({ kind }) => {
  const h = React.createElement;
  const item = GUIDE_UI_LOCATORS[kind];
  if (!item) return null;
  const narrow = typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(max-width: 640px)").matches;
  const imageLink = (image, mobileImage, alt, title) => h("a", {
    href: narrow && mobileImage ? mobileImage : image,
    target: "_blank", rel: "noreferrer",
    className: "guide-ui-locator-link",
    "aria-label": title + "（別タブで拡大）"
  }, h("picture", null,
    mobileImage ? h("source", { media: "(max-width: 640px)", srcSet: mobileImage, type: "image/webp" }) : null,
    h("img", {
      className: "guide-ui-locator-image", src: image, alt,
      loading: "lazy", decoding: "async"
    })
  ));
  return h("figure", { className: "guide-ui-locator" },
    h("figcaption", { className: "guide-ui-locator-caption" }, item.title),
    imageLink(item.image, item.mobileImage, item.alt, item.title),
    item.secondaryImage ? h("div", { className: "guide-ui-locator-secondary" },
      h("p", { className: "guide-ui-locator-secondary-title" }, item.secondaryTitle),
      imageLink(item.secondaryImage, item.secondaryMobileImage, item.secondaryAlt || item.secondaryTitle, item.secondaryTitle)
    ) : null,
    h("p", { className: "guide-ui-locator-note" }, item.note + " 画像をクリック／タップすると拡大できます。")
  );
};

const GuideFlowDiagram = ({ kind }) => {
  const h = React.createElement;
  const flow = GUIDE_FLOWS[kind];
  if (!flow) return null;
  const wrapText = (value, maxChars) => {
    const lines = []; let line = "";
    for (const char of String(value || "")) {
      if (char === "\n") { lines.push(line); line = ""; continue; }
      if (line.length >= maxChars && char !== " " && char !== "　") { lines.push(line); line = char; }
      else line += char;
    }
    if (line || !lines.length) lines.push(line);
    return lines;
  };
  const svgText = (key,x,y,value,options={}) => {
    const {maxChars=36,size=16,fill="#d2cabd",weight=400,lineHeight=20}=options;
    return h("text",{key,x,y,fontSize:size,fontWeight:weight,fill,fontFamily:"Noto Sans JP, Yu Gothic, sans-serif"},
      wrapText(value,maxChars).map((line,index)=>h("tspan",{key:key+"-"+index,x,dy:index===0?0:lineHeight},line)));
  };
  const isChoices=Boolean(flow.alternatives),panelX=26,panelW=isChoices?344:708,nodeH=isChoices?176:88,nodeGap=isChoices?16:14,top=58;
  const positions=flow.nodes.map((node,index)=>({node,x:isChoices?panelX+(index%2)*(panelW+20):panelX,y:isChoices?top+Math.floor(index/2)*(nodeH+nodeGap):top+index*(nodeH+nodeGap)}));
  const rows=isChoices?Math.ceil(flow.nodes.length/2):flow.nodes.length,height=top+rows*(nodeH+nodeGap)-nodeGap+24;
  const titleId="guide-flow-title-"+kind,descId="guide-flow-desc-"+kind;
  const svgChildren=[
    h("title",{key:"title",id:titleId},flow.title),
    h("desc",{key:"desc",id:descId},flow.nodes.map(n=>n.step+" "+n.title+"："+n.body).join("。")),
    h("defs",{key:"defs"},h("marker",{id:"guide-arrow-"+kind,markerWidth:8,markerHeight:8,refX:6,refY:3,orient:"auto",markerUnits:"strokeWidth"},h("path",{d:"M0,0 L6,3 L0,6 Z",fill:"#d7b76b"}))),
    h("rect",{key:"bg",x:0,y:0,width:760,height,rx:14,fill:"#100f0e",stroke:"#4b4030",strokeWidth:1}),
    svgText("flow-heading",26,34,flow.title,{maxChars:48,size:21,fill:"#e4c579",weight:700})
  ];
  positions.forEach(({node,x,y},index)=>{
    if(!isChoices&&index<positions.length-1)svgChildren.push(h("path",{key:"arrow-"+index,d:"M 380 "+(y+nodeH)+" L 380 "+(y+nodeH+nodeGap-3),fill:"none",stroke:"#d7b76b",strokeWidth:2,markerEnd:"url(#guide-arrow-"+kind+")"}));
    if(isChoices){
      svgChildren.push(h("g",{key:"node-"+index},
        h("rect",{x,y,width:panelW,height:nodeH,rx:10,fill:index%2===0?"#201b14":"#1a1917",stroke:index%2===0?"#897143":"#554a37",strokeWidth:1.4}),
        h("rect",{x,y,width:6,height:nodeH,rx:3,fill:"#d7b76b"}),
        svgText("step-"+index,x+20,y+28,node.step,{maxChars:8,size:15,fill:"#e4c579",weight:700}),
        svgText("heading-"+index,x+20,y+57,node.title,{maxChars:24,size:19,fill:"#f5efe4",weight:700}),
        svgText("body-"+index,x+20,y+87,node.body,{maxChars:21,size:14,fill:"#d2cabd",lineHeight:19})
      ));
    }else{
      svgChildren.push(h("g",{key:"node-"+index},
        h("rect",{x,y,width:panelW,height:nodeH,rx:9,fill:index===0?"#242016":"#1a1917",stroke:index===0?"#c7a75b":"#554a37",strokeWidth:1.4}),
        h("rect",{x,y,width:7,height:nodeH,rx:3.5,fill:"#d7b76b"}),
        svgText("step-"+index,x+24,y+29,node.step,{maxChars:8,size:16,fill:"#e4c579",weight:700}),
        svgText("heading-"+index,x+68,y+29,node.title,{maxChars:40,size:19,fill:"#f5efe4",weight:700}),
        svgText("body-"+index,x+68,y+55,node.body,{maxChars:46,size:14,fill:"#d2cabd",lineHeight:17})
      ));
    }
  });
  const mobile=h("div",{className:"guide-flow-mobile"+(isChoices?" is-choices":""),"aria-label":isChoices?flow.title+"：いずれかを選択":flow.title+"：順番に進む"},
    isChoices?h("p",{className:"guide-flow-mobile-note"},"以下は別々の選択肢です。目的に合う入口を1つ選んでください。"):null,
    positions.map(({node},index)=>h("div",{key:"mobile-"+index,className:"guide-flow-mobile-item"},
      h("span",{className:"guide-flow-mobile-step"},node.step),
      h("div",{className:"guide-flow-mobile-copy"},h("b",null,node.title),h("p",null,node.body))
    ))
  );
  return h("figure",{className:"guide-flow-figure"},
    h("figcaption",{className:"guide-flow-caption"},flow.title),
    h("div",{className:"guide-flow-diagram"},
      h("svg",{className:"guide-flow-svg",viewBox:"0 0 760 "+height,role:"img","aria-labelledby":titleId+" "+descId,xmlns:"http://www.w3.org/2000/svg"},svgChildren),
      mobile
    ),
    h("p",{className:"guide-flow-note"},flow.note)
  );
};

const HelpSection = ({ onNavigate, onOpenUtilities, onOpenImportRouter }) => {
  const h = React.createElement;
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("start");
  const [expandedKey, setExpandedKey] = React.useState("");
  const [helpView, setHelpView] = React.useState("overview");
  const openAccounts = () => window.dispatchEvent(new Event("lbt:open-accounts"));
  const go = (section, ui) => onNavigate?.(section, ui || {});
  const categories = [
    { key: "start", label: "はじめて" },
    { key: "frequent", label: "よく使う" },
    { key: "imports", label: "取り込み" },
    { key: "accounts", label: "アカウント" },
    { key: "build", label: "ビルド" },
    { key: "record", label: "記録" },
    { key: "save", label: "保存・出力" },
    { key: "operation", label: "検索・操作" },
    { key: "all", label: "すべて" }
  ];
  const starterOrder = [
    "キャラクター（アカウント）を選ぶ・作る",
    "駒整形で基本情報を設定する",
    "人格を装備する",
    "プレビューとJSON出力を確認する",
    "作業状態を保存・復元する"
  ];
  const starterItems = new Set(starterOrder);
  const frequentItems = new Set([
    "人格データを文章から取り込む",
    "リザルト／購入履歴を文章から取り込む",
    "硝子窓のキャラクターURLから取り込む",
    "キャラクター（アカウント）を選ぶ・作る",
    "パッシブとサポートを確認・編集する",
    "作業状態を保存・復元する"
  ]);
  const groupLabels = {
    prepare: "ビルド", blocks: "ビルド", imports: "取り込み", accounts: "アカウント",
    record: "記録", output: "保存・出力", save: "保存・出力", operation: "検索・操作"
  };
  const categoryGroups = {
    imports: ["imports"], accounts: ["accounts"], build: ["prepare", "blocks"],
    record: ["record"], save: ["save", "output"], operation: ["operation"]
  };
  const trimmedQuery = query.trim().toLocaleLowerCase("ja");
  const queryTerms = trimmedQuery ? trimmedQuery.split(/\s+/).filter(Boolean) : [];
  const effectiveCategory = category;
  const filteredItems = HELP_ITEMS.filter((item) => {
    const categoryMatch = effectiveCategory === "all"
      || (effectiveCategory === "start" && starterItems.has(item.title))
      || (effectiveCategory === "frequent" && frequentItems.has(item.title))
      || (categoryGroups[effectiveCategory] || []).includes(item.group);
    if (!categoryMatch) return false;
    if (!queryTerms.length) return true;
    const haystack = (item.title + " " + item.body + " " + (groupLabels[item.group] || "")).toLocaleLowerCase("ja");
    return queryTerms.every((term) => haystack.includes(term));
  }).sort((a, b) => {
    if (!queryTerms.length && effectiveCategory === "start") {
      return starterOrder.indexOf(a.title) - starterOrder.indexOf(b.title);
    }
    if (!queryTerms.length) return 0;
    const aRank = queryTerms.some((term) => a.title.toLocaleLowerCase("ja").includes(term)) ? 0 : 1;
    const bRank = queryTerms.some((term) => b.title.toLocaleLowerCase("ja").includes(term)) ? 0 : 1;
    return aRank - bRank;
  });

  const getPath = (item) => {
    const title = item.title;
    if (title.includes("人格データを文章")) return "ビルド › 人格 › テキスト流し込み反映";
    if (title.includes("リザルト／購入履歴")) return "記録 › リザルトを記録 › 取り込む › テキスト流し込み";
    if (title.includes("硝子窓のキャラクターURL")) return "キャラクター選択 › 対象キャラクターの編集 › 共有URLから取り込む";
    if (title.includes("所持人格の一覧")) return "記録 › リザルトを記録 › 取り込む › 所持人格リストを取り込む";
    if (title.includes("キャラクター（アカウント）を選ぶ・作る")) return "起動時のキャラクター選択画面 / 上部の現在キャラクター表示 → キャラクター管理";
    if (title.includes("オンライン保全")) return "キャラクター選択画面 / アカウント管理 → オンライン保全（復旧キー方式）";
    if (title.includes("アカウント")) return "上部のアカウント表示 / 設定 › アカウントを切替・管理";
    if (title.includes("駒整形")) return "ビルド › 基本";
    if (title.includes("ショップ") || title.includes("未所持")) return "ショップ / ビルドの候補フィルター";
    if (title.includes("E.G.O")) return "ビルド › E.G.O";
    if (title.includes("戦術スキル")) return "ビルド › スキル";
    if (title.includes("パッシブとサポート")) return "ビルド › パッシブ / サポート";
    if (title.includes("精神・強化")) return "ビルド › 精神 / 強化";
    if (title.includes("ステータス・出力先")) return "設定";
    if (title.includes("表示・出力順")) return "ビルド / 設定 / プレビュー";
    if (title.includes("プレビュー")) return "プレビュー › メモ / チャットパレット / JSON";
    if (title.includes("戻す") || title.includes("クイック検索")) return "画面上部の操作 / Ctrl+K";
    if (item.group === "record") return "記録";
    if (item.group === "save") return "操作・保存";
    return "ビルド";
  };
  const getAction = (item) => {
    const title = item.title;
    if (title.includes("硝子窓のキャラクターURL") || title.includes("オンライン保全") || item.group === "accounts") return { label: "アカウント管理を開く", run: openAccounts };
    if (title.includes("人格データを文章")) return { label: "人格タブを開く", run: () => go("persona") };
    if (title.includes("リザルト") || title.includes("所持人格の一覧") || item.group === "record") return { label: "記録を開く", run: () => go("roster", { libraryTab: "ledger" }) };
    if (title.includes("駒整形")) return { label: "ビルドの基本を開く", run: () => go("baseinfo") };
    if (title.includes("未所持") || title.includes("ショップ")) return { label: "ショップを開く", run: () => go("shop") };
    if (title.includes("ステータス・出力先")) return { label: "設定を開く", run: () => go("settings") };
    if (item.group === "prepare" || item.group === "blocks") return { label: "ビルドを開く", run: () => go("persona") };
    if (item.group === "output") return { label: "プレビューを開く", run: () => go("persona", { previewOpen: true }) };
    if (item.group === "save") return { label: "保存・共有メニューを開く", run: () => onOpenUtilities?.() };
    return null;
  };
  const getFlowKind = (item) => GUIDE_ITEM_FLOW_KINDS[item.title] || null;
  const getLocatorKind = (item) => {
    const title = item.title;
    if (title.includes("人格データを文章")) return "persona-import";
    if (title.includes("リザルト／購入履歴")) return "result-import";
    if (title.includes("所持人格の一覧")) return "roster-import";
    if (title.includes("硝子窓のキャラクターURL")) return "account";
    if (title.includes("オンライン保全")) return "save";
    if (title.includes("共有シートと保存ファイル")) return "save-share";
    return null;
  };

  if (helpView === "overview") return h("section", { className: "btype-help-hub" },
    h("header", { className: "btype-page-heading" },
      h("div", null,
        h("div", { className: "btype-eyebrow" }, "GUIDE"),
        h("h1", null, "使い方"),
        h("p", null, "操作名・目的・画面名から、ここで直接探せます。")
      )
    ),
    h("div", { className: "guide-search-field", style: { display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", border: "1px solid var(--line-dim)", borderRadius: "var(--r-md)", background: "var(--surface-inset)" } },
      h(Icon, { name: "search", size: 17 }),
      h("input", {
        type: "search", className: "guide-search-input input", style: { flex: 1, minWidth: 0 },
        value: query,
        onChange: (event) => { const value = event.target.value; setQuery(value); setCategory(value.trim() ? "all" : "start"); setExpandedKey(""); },
        onKeyDown: (event) => { if (event.key === "Enter") { setCategory("all"); setHelpView("guide"); } },
        placeholder: "操作を検索（例：硝子窓、保存、サポート）",
        "aria-label": "使い方を直接検索"
      }),
      query ? h("button", { type: "button", className: "guide-search-clear", onClick: () => { setQuery(""); setCategory("start"); setExpandedKey(""); }, "aria-label": "検索をクリア" }, h(Icon, { name: "x", size: 15 })) : null
    ),
    queryTerms.length
      ? h("div", { className: "guide-index-list", style: { display: "grid", gap: 6 }, "aria-live": "polite" },
          filteredItems.slice(0, 5).map((item) => {
            const key = item.group + ":" + item.title;
            return h("button", { key, type: "button", className: "btype-task-row", onClick: () => { setCategory("all"); setExpandedKey(key); setHelpView("guide"); } },
              h("span", { className: "btype-task-glyph", "aria-hidden": true }, "⌕"),
              h("span", { className: "btype-task-copy" }, h("strong", null, item.title), h("small", null, groupLabels[item.group] || "操作")),
              h(Icon, { name: "chevron-right", size: 16 })
            );
          }),
          !filteredItems.length ? h("p", { className: "guide-no-results" }, "一致する項目がありません。別の言葉でも検索してください。") : null
        )
      : null,
    h("div", { className: "panel btype-help-entry" },
      h("button", {
        type: "button", className: "secondary",
        onClick: onOpenImportRouter
      }, "取り込みの違いを確認"),
      h("p", { className: "btype-muted" }, "各機能の説明を目的別で読めます。")
    ),
    h("div", { className: "btype-help-actions" },
      h("button", { type: "button", className: "btype-task-row", onClick: () => setHelpView("guide") },
        h("span", { className: "btype-task-glyph", "aria-hidden": true }, "⌕"),
        h("span", null, h("strong", null, "操作ガイドを検索"), h("small", null, "画面名・目的・操作内容から探します")),
        h("span", { className: "btype-task-chevron", "aria-hidden": true }, "›")
      )
    )
  );
  return h("div", { className: "guide guide-compact btype-help-guide" },
    h("div", { className: "btype-back-row" }, h("button", { type: "button", className: "btype-back-link", onClick: () => setHelpView("overview") }, "← 使い方へ戻る")),
    h("div", { className: "guide-search-field" },
      h(Icon, { name: "search", size: 17 }),
      h("input", {
        type: "search", id: "guide-search-input", className: "guide-search-input",
        value: query, onChange: (event) => { const value = event.target.value; setQuery(value); setExpandedKey(""); if (value.trim()) setCategory("all"); },
        placeholder: "操作を検索（例：硝子窓、保存、サポート）",
        "aria-label": "使い方を検索"
      }),
      query ? h("button", {
        type: "button", className: "guide-search-clear",
        onClick: () => { setQuery(""); setCategory("start"); setExpandedKey(""); },
        "aria-label": "検索をクリア", title: "検索をクリア"
      }, h(Icon, { name: "x", size: 15 })) : null
    ),
    h("nav", { className: "guide-filter-row", "aria-label": "操作の分類" },
      categories.map((entry) => h("button", {
        key: entry.key, type: "button",
        className: "guide-filter" + (effectiveCategory === entry.key ? " is-active" : ""),
        onClick: () => { setCategory(entry.key); setExpandedKey(""); },
        "aria-pressed": effectiveCategory === entry.key
      }, entry.label))
    ),
    h("div", { className: "guide-results-heading" },
      h("h3", null, queryTerms.length ? "検索結果" : categories.find((entry) => entry.key === category)?.label || "操作一覧"),
      h("span", { className: "guide-results-count", "aria-live": "polite" }, filteredItems.length + "件")
    ),
    filteredItems.length
      ? h("div", { className: "guide-index-list" },
          filteredItems.map((item, index) => {
            const key = item.group + ":" + item.title;
            const expanded = expandedKey === key;
            const detailId = "guide-index-detail-" + index;
            const action = getAction(item);
            const flowKind = expanded ? getFlowKind(item) : null;
            const locatorKind = expanded ? getLocatorKind(item) : null;
            return h("article", { key, className: "guide-index-row" + (expanded ? " is-expanded" : "") },
              h("button", {
                type: "button", className: "guide-index-toggle",
                onClick: () => setExpandedKey(expanded ? "" : key),
                "aria-expanded": expanded, "aria-controls": detailId
              },
                h("span", { className: "guide-index-main" },
                  h("span", { className: "guide-index-title" }, item.title),
                  h("span", { className: "guide-index-category" }, groupLabels[item.group] || "操作")
                ),
                h(Icon, { name: expanded ? "chevron-up" : "chevron-down", size: 16 })
              ),
              expanded ? h("div", { id: detailId, className: "guide-index-detail" },
                h("p", { className: "guide-index-path" }, getPath(item)),
                h("p", { className: "guide-index-body" }, item.body),
                action ? h("button", { type: "button", className: "guide-index-action", onClick: action.run }, action.label) : null,
                flowKind ? h(GuideFlowDiagram, { kind: flowKind }) : null,
                locatorKind ? h(GuideUiLocator, { kind: locatorKind }) : null
              ) : null
            );
          })
        )
      : h("div", { className: "guide-no-results" },
          h("p", null, "一致する項目がありません。別の言葉でも検索してみてください。"),
          h("button", { type: "button", className: "guide-index-action", onClick: () => { setQuery(""); setCategory("all"); } }, "すべての項目を表示")
        )
  );
};

const SECTIONS = [
  /* ホームは目的別ランチャー。実際の編集画面はビルドに集約する。 */
  { id: "home", label: "ホーム", icon: "home", title: "HOME / LAUNCHER", subtitle: "目的から作業を始める", num: null, group: "home" },
  /* 基本設定・人格・戦術データを同じ作業面にまとめる。 */
  { id: "persona", label: "ビルド", icon: "grid", title: "BUILD WORKSPACE", subtitle: "基本設定・人格・スキル・パッシブ・強化・サポート・E.G.O・精神・アイテム", num: "01", group: "build" },
  { id: "shop", label: "ショップ", icon: "item", title: "SHOP", subtitle: "人格・サポート・E.G.O・精神・アイテムを購入", num: "02", group: "utility" },
  { id: "roster", label: "記録・所持品", icon: "roster", title: "CHARACTER RECORD", subtitle: "所持品・リザルト・収支・取り込み", num: null, group: "utility" },
  { id: "settings", label: "詳細設定", icon: "settings", title: "BUILD PARAMETERS", subtitle: "ステータス設計・計算・出力", num: null, group: "utility" },
  { id: "help", label: "使い方", icon: "book", title: "使い方を探す", subtitle: "検索して、押す場所を図で確認", num: null, group: "utility" }
];

function isComplete(section, s) {
  switch (section) {
    case "persona":
      return !!s.personaSrc;
    case "skill":
      return s.skills.length > 0 && s.skills.every((sk) => sk.name);
    case "passive":
      return !!s.pas.name;
    case "support":
      return s.supports.length > 0;
    case "ego":
      return Object.values(s.egoSlots).some((v) => v);
    case "spirit":
      return !!s.spirit;
    case "enh":
      return true;
    // optional
    case "roster":
      return true;
    case "settings":
      return true;
    // optional
    default:
      return false;
  }
}
function getSessionReadiness(s) {
  return [
    { id: "persona", label: "人格" },
    { id: "skill", label: "スキル" },
    { id: "passive", label: "パッシブ" }
  ].filter((entry) => !isComplete(entry.id, s));
}
window.LBT_getSessionReadiness = getSessionReadiness;
const CommandPalette = ({ open, onClose, state, dispatch }) => {
  const [q, setQ] = React.useState("");
  const [idx, setIdx] = React.useState(0);
  /* 検索で選んだ項目。詳細を出して、取得するかどうかは利用者が決める。 */
  const [picked, setPicked] = React.useState(null);
  const inputRef = React.useRef(null);
  const paletteRef = React.useRef(null);
  const returnFocusRef = React.useRef(null);
  React.useEffect(() => {
if (open) {
returnFocusRef.current = document.activeElement;
/* 開くたびに前回の詳細は捨てる。閉じる側で捨てると、
   項目の選択（run）と閉じる処理が連続radaるため詳細が消えてしまう。 */
setPicked(null);
setTimeout(() => inputRef.current?.focus(), 20);
} else {
    setQ("");
    setIdx(0);
  }
}, [open]);
/* 詳細からの取得。人格は該当の章节へ移して詳細を開かせる。
   検索で選んだだけでは装備も取得もしない。 */
const acquirePicked = () => {
  if (!picked || picked.kind !== "persona") return;
  const { p, m } = picked;
  setPicked(null);
  onClose();
  dispatch({ type: "SET_UI", ui: { currentSection: "persona", personaSearchTarget: { mode: m, no: p.no } } });
};
  /* Escape と Tab を dialog 全体で捕捉する。input の onKeyDown だけに依存すると
     フォーカスが外れた瞬間に Escape が効かなくなる。UtilitySheet と同じ実装。 */
  React.useEffect(() => {
    if (!open) return void 0;
    const getFocusable = () => Array.from(paletteRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []).filter((node) => node.getClientRects().length > 0);
    const onKeyDown = (event) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  /* 閉じたら呼び出し元へフォーカスを戻す */
  React.useEffect(() => {
    if (open) return;
    const prev = returnFocusRef.current;
    if (prev && typeof prev.focus === "function") prev.focus();
  }, [open]);
  const items = React.useMemo(() => {
    const ql = q.trim().toLowerCase();
    const cmds = [
      ...SECTIONS.map((s) => ({ type: "nav", label: `${s.label} \u30BB\u30AF\u30B7\u30E7\u30F3\u3078\u79FB\u52D5`, kbd: s.num, run: () => dispatch({ type: "SET_UI", ui: { currentSection: s.id === "persona" ? "baseinfo" : s.id } }) })),
      /* ビルドは1画面タブ統合。タブへの直接ジャンプをパレットにも出す。 */
      ...(window.LBT_BUILD_TABS || []).map((t) => ({ type: "nav", label: `ビルド：${t.label}`, kbd: t.num, run: () => dispatch({ type: "SET_UI", ui: { currentSection: t.id } }) })),
      { type: "act", label: "JSON\u3092\u30B3\u30D4\u30FC", kbd: "JSON", run: async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify(LBT_gen.buildCcfoliaJSON(state)));
          toast("JSON\u3092\u30B3\u30D4\u30FC");
        } catch (e) {
        }
      } },
      { type: "act", label: "\u73FE\u5728\u306E\u4F5C\u696D\u72B6\u614B\u3092\u4FDD\u5B58", keywords: ["\u72B6\u614B\u3092\u30A8\u30AF\u30B9\u30DD\u30FC\u30C8", "\u30A8\u30AF\u30B9\u30DD\u30FC\u30C8", "\u4FDD\u5B58"], kbd: "", run: () => exportState(state) },
      { type: "act", label: "作業入力をクリア", kbd: "", run: () => {
        if (!confirm("キャラクター設定・入力欄を初期化します。所持品・購入／収支記録・抽選記録・お気に入り・履歴は保持されます。作業前の状態も端末内バックアップへ退避します。続けますか？")) return;
        if (!window.LBT_accounts?.backupActive?.(state, window.__LBT_BOOT_ACCOUNT_ID || undefined)) {
          toast("作業前バックアップを作成できなかったため、クリアを中止しました");
          return;
        }
        dispatch({ type: "RESET" });
        toast("入力欄を初期化しました。所持・収支記録・履歴は保持されています");
      } }
    ];
    const personaHits = [];
    const egoHits = [];
    const itemHits = [];
    if (ql) {
      const all = [...DB.normal_personas.map((p) => ({ p, m: "n" })), ...DB.tokui_personas.map((p) => ({ p, m: "t" }))];
all.forEach(({ p, m }) => {
    if ((p.name + " " + p.no).toLowerCase().includes(ql)) {
      personaHits.push({ type: "persona", label: `人格：${p.name}`, kbd: m === "n" ? "通常" : "特異", run: () => {
    /* 選択しただけで装備しない。取得するかどうかは詳細で決める。 */
    setPicked({ kind: "persona", p, m });
  } });
}
});
      (DB.egos || []).forEach((ego) => {
        const haystack = `${ego.name || ""} ${ego.rank || ""} ${ego.resources || ""} ${(ego.keywords || []).join(" ")} ${ego.kakusei?.effect || ""} ${ego.shinshoku?.effect || ""}`.toLowerCase();
        if (haystack.includes(ql)) {
          egoHits.push({ type: "ego", label: `E.G.O：${ego.name}`, kbd: `${ego.rank} / 詳細`, run: () => {
            dispatch({ type: "SET_UI", ui: { currentSection: "ego", egoSearchTarget: { rank: ego.rank, no: ego.no } } });
          } });
        }
      });
      const searchableItems = [
        ...(DB.items || []),
        ...(DB.specialItems || []).filter((item) => !item?.ledgerResource),
        ...(state.customItems || [])
      ];
      const uniqueItems = [...new Map(searchableItems.filter((item) => item?.id).map((item) => [String(item.id), item])).values()];
      uniqueItems.forEach((item) => {
        const haystack = [
          item.name, item.id, item.category, item.effect,
          ...(item.searchAliases || []), ...(item.tags || [])
        ].filter(Boolean).join(" ").toLocaleLowerCase("ja");
        if (haystack.includes(ql)) {
          itemHits.push({ type: "item", label: `アイテム：${item.name}`, kbd: "Buildへ", run: () => {
            dispatch({ type: "SET_UI", ui: { currentSection: "items-build", itemSearchTarget: { id: item.id } } });
          } });
        }
      });
    }
    const cmdFiltered = ql ? cmds.filter((c) => c.label.toLowerCase().includes(ql) || (c.keywords || []).some((keyword) => keyword.toLowerCase().includes(ql))) : cmds;
    return [...cmdFiltered, ...personaHits.slice(0, 6), ...egoHits.slice(0, 5), ...itemHits.slice(0, 5)];
  }, [q, state]);
  React.useEffect(() => setIdx(0), [q]);
  const onKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIdx((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[idx]?.run();
      onClose();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  const overlay = /* @__PURE__ */ React.createElement("div", { className: `cp-overlay${open ? " is-open" : ""}`, onClick: (e) => e.target === e.currentTarget && onClose() }, /* @__PURE__ */ React.createElement("div", { ref: paletteRef, className: "cp-box", role: "dialog", "aria-modal": "true", "aria-label": "クイック検索" }, /* @__PURE__ */ React.createElement("input", { ref: inputRef, className: "cp-input", "aria-label": "クイック検索：人格・E.G.O・アイテム・操作", placeholder: "\u30AF\u30A4\u30C3\u30AF\u691C\u7D22\uFF1A\u4EBA\u683C\u30FBE.G.O\u30FB\u30A2\u30A4\u30C6\u30E0\u30FB\u64CD\u4F5C\u2026", value: q, onChange: (e) => setQ(e.target.value), onKeyDown: onKey }), /* @__PURE__ */ React.createElement("div", { className: "cp-list", tabIndex: 0 }, items.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "cp-empty" }, "\u8A72\u5F53\u306A\u3057") : items.map((it, i) => /* @__PURE__ */ React.createElement("div", { key: i, className: `cp-item${i === idx ? " sel" : ""}`, onClick: () => {
    it.run();
    onClose();
  }, onMouseMove: () => setIdx(i) }, /* @__PURE__ */ React.createElement("span", { className: "kind" }, it.type === "nav" ? "\u25B8" : it.type === "persona" ? "\u25C8" : it.type === "ego" ? "\u25C7" : it.type === "item" ? "\u25C6" : "\u2318"), /* @__PURE__ */ React.createElement("span", { className: "lbl" }, it.label), it.kbd && /* @__PURE__ */ React.createElement("span", { className: "kbd" }, it.kbd)))), /* @__PURE__ */ React.createElement("div", { className: "cp-hint" }, /* @__PURE__ */ React.createElement("span", null, "\u2191\u2193 \u79FB\u52D5"), /* @__PURE__ */ React.createElement("span", null, "Enter \u8A73\u7D30\u3092\u958B\u304F"), /* @__PURE__ */ React.createElement("span", null, "Esc \u9589\u3058\u308B"))));
  /* 検索で選んだ項目の詳細。選択だけでは装備も取得もしない。 */
  const pickedDetail = picked && picked.kind === "persona" ? /* @__PURE__ */ React.createElement("div", { className: "cp-detail", role: "dialog", "aria-label": picked.p.name + " の詳細" },
    /* @__PURE__ */ React.createElement("div", { className: "cp-detail-head" },
      /* @__PURE__ */ React.createElement("span", { className: "badge" }, picked.m === "t" ? "特異" : "通常"),
      /* @__PURE__ */ React.createElement("strong", null, picked.p.name)
    ),
    /* @__PURE__ */ React.createElement("dl", { className: "cp-detail-stats" },
      /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("dt", null, "HP"), /* @__PURE__ */ React.createElement("dd", null, String(picked.p.hp ?? "—"))),
      /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("dt", null, "SAN"), /* @__PURE__ */ React.createElement("dd", null, String(picked.p.san ?? "—"))),
      /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("dt", null, "速度"), /* @__PURE__ */ React.createElement("dd", null, String(picked.p.speed ?? "—"))),
      /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("dt", null, "パッシブ"), /* @__PURE__ */ React.createElement("dd", null, String(picked.p.passive_name ?? "—")))
    ),
    picked.p.passive_effect ? /* @__PURE__ */ React.createElement("p", { className: "cp-detail-text" }, String(picked.p.passive_effect)) : null,
    (picked.p.skills || []).slice(0, 4).map((skill, n) => /* @__PURE__ */ React.createElement("p", { key: n, className: "cp-detail-skill" },
      [skill.type, skill.sin].filter(Boolean).join("：") + " " + (skill.name || "")
    )),
    /* @__PURE__ */ React.createElement("div", { className: "cp-detail-acts" },
      /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-primary btn-sm", onClick: acquirePicked }, "この人格を取得する"),
      /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: () => setPicked(null) }, "戻る")
    ),
    /* @__PURE__ */ React.createElement("p", { className: "cp-detail-hint" }, "選択しただけでは装備しません。取得はここで確定します。")
  ) : null;
  return /* @__PURE__ */ React.createElement("div", { className: "cp-layer" }, overlay, pickedDetail);
};
function exportState(state) {
  const { ui, ...data } = state;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const _pn = state.personaSrc?.name ? `_${state.personaSrc.name.replace(/[\\/:*?"<>|\s]+/g, "")}` : "";
  a.download = `${(state.charName || "character").replace(/[\\/:*?"<>|\s]+/g, "")}${_pn}_current-work_lbt.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
  toast("\u73FE\u5728\u306E\u4F5C\u696D\u72B6\u614B\u3092\u4FDD\u5B58\u3057\u307E\u3057\u305F");
}
/* V22: 所持人格・所持E.G.Oのみを単体ファイルとしてエクスポートする。
   統合セーブデータから分離し、所持データだけを別端末へ引き継ぐ運用を可能にする。
   編集済み人格（build）は roster エントリに内包されるため、そのまま持ち運べる。 */
function exportRoster(state) {
  const payload = {
    schemaVersion: state.schemaVersion || 2,
    _lbtRosterOnly: true,
    exportedAt: new Date().toISOString(),
    roster: state.roster || { personas: [], egos: [] },
    favorites: state.favorites || [],
    historyRecent: state.historyRecent || []
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const cn = (state.charName || "character").replace(/[\\/:*?"<>|\s]+/g, "");
  a.download = `${cn}_owned-library_lbt.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
  toast("所持ライブラリを保存しました");
}

/* T26: セーブデータのカテゴリ定義（部分ロード用）。
   各カテゴリはトップレベル state フィールドの集合。 */
const IMPORT_GROUPS = [
  { key: "persona", label: "\u88C5\u5099\u4EBA\u683C\u30FB\u57FA\u672C\u60C5\u5831", fields: ["charName","plName","imgUrls","shareImageData","color","initiative","personaMode","personaNo","personaSrc","syncedManual","hp","san","speed","bullets","resS","resP","resB"] },
  { key: "skills", label: "\u30B9\u30AD\u30EB\uFF08\u6D3E\u751F\u542B\u3080\uFF09", fields: ["skills"] },
  { key: "passive", label: "\u30D1\u30C3\u30B7\u30D6", fields: ["pas","pas2Enabled","pas2","extraPassives"] },
  { key: "support", label: "\u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6\uFF08\u6B7B\u4EA1\u5F8C\u542B\u3080\uFF09", fields: ["supports","deathSupport"] },
  { key: "ego", label: "E.G.O\u88C5\u5099", fields: ["egoSlots"] },
  { key: "mental", label: "\u7CBE\u795E", fields: ["spirit","spiritMorale","spiritConfuse","spiritAlways"] },
  { key: "roster", label: "所持ライブラリ", fields: ["roster"] },
  { key: "ledger", label: "\u901A\u5E33\uFF08\u30EA\u30B6\u30EB\u30C8\u3068\u6536\u652F\u660E\u7D30\uFF09", fields: ["results", "entries"] },
  { key: "gacha", label: "抽選記録・旧セーブ移行データ", fields: ["gachaLog","draws","appliedDrawBatchIds","tickets"] },
  { key: "usage-history", label: "お気に入り・最近の履歴", fields: ["favorites","historyRecent"] },
  { key: "status", label: "\u30B9\u30C6\u30FC\u30BF\u30B9\u30FB\u56FA\u6709\u30D0\u30D5\u30FB\u51FA\u529B\u8A2D\u5B9A", fields: ["uniqueBuffs","customStatuses","defaultStatuses","outputExclude","shareOptions","paletteOptions"] },
  { key: "enh", label: "\u7279\u6B8A\u5F37\u5316", fields: ["enhancements"] },
  { key: "items", label: "\u5C0E\u5165\u6E08\u307F\u30A2\u30A4\u30C6\u30E0", fields: ["inventory","initialItems","customItems"] },
  { key: "formulas", label: "\u4EE3\u5165\u5F0F\u30FB\u305D\u306E\u4ED6\u8A2D\u5B9A", fields: ["formulas","builtinFormulasOverride","autoFml","moraleLine","extraCmd"] }
];
/* Partial JSON import checks caps against the definitions that will actually be used.
   normalizeStateShape clamps over-cap quantities; reject beforehand instead of reporting a successful
   import that silently reduces the number of owned items. */
function validateImportedInventoryCaps(data, fields, currentState) {
  const selectedFields = new Set(Array.isArray(fields) ? fields : []);
  if (!selectedFields.has("inventory") || !Array.isArray(data?.inventory)) return null;

  /* If custom item definitions are included in the selected import, validate against those;
     otherwise the existing definitions in the current state remain authoritative. */
  const useIncomingCustomItems = selectedFields.has("customItems")
    && Object.prototype.hasOwnProperty.call(data, "customItems")
    && Array.isArray(data.customItems);
  const customItems = useIncomingCustomItems
    ? data.customItems
    : (Array.isArray(currentState?.customItems) ? currentState.customItems : []);
  const candidateState = { customItems };

  const parseQuantity = (value) => {
    if (value === void 0 || value === null || value === "") return 1;
    if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : null;
    if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  };

  /* normalizeStateShape coalesces repeated item IDs into one stack, so validate the
     same aggregate here rather than allowing individually-valid rows to be silently capped. */
  const quantitiesByItemId = new Map();
  for (let i = 0; i < data.inventory.length; i += 1) {
    const entry = data.inventory[i];
    const itemId = typeof entry?.itemId === "string" ? entry.itemId.trim() : "";
    if (!itemId) continue; // validateImportData reports missing IDs before the dialog opens.

    const quantity = parseQuantity(entry.quantity);
    if (quantity === null) return "inventory[" + i + "].quantity は1以上の整数で入力してください";
    const group = quantitiesByItemId.get(itemId) || { quantity: 0, lastIndex: i };
    const total = group.quantity + quantity;
    if (!Number.isSafeInteger(total)) {
      return "inventory[" + i + "].quantity の合計が安全な整数の範囲を超えています";
    }
    group.quantity = total;
    group.lastIndex = i;
    quantitiesByItemId.set(itemId, group);
  }

  for (const [itemId, incoming] of quantitiesByItemId) {
    const rawMaximum = window.LBT_getItemMaxOwned?.(candidateState, itemId);
    const maximum = Number.isSafeInteger(rawMaximum) && rawMaximum > 0 ? rawMaximum : 99;
    if (incoming.quantity <= maximum) continue;

    const official = Array.isArray(window.DB?.items)
      ? window.DB.items.find((item) => item?.id === itemId) : null;
    const custom = customItems.find((item) => item?.id === itemId) || null;
    const itemName = String((official || custom)?.name || itemId);
    return "inventory[" + incoming.lastIndex + "]「" + itemName + "」の合計数量 " + incoming.quantity
      + " 個は所持上限 " + maximum + " 個を超えています";
  }
  return null;
}
function filterInventoryImportActions(actions, state) {
  const source = Array.isArray(actions) ? actions : [];
  const inventory = Array.isArray(state?.inventory) ? state.inventory : [];
  const parseQuantity = (value) => {
    if (value === void 0 || value === null || value === "") return 1;
    if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : null;
    if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  };

  const rejectedActions = new Set();
  const skipped = [];
  const quantitiesByItem = new Map();

  for (const action of source) {
    if (action?.type !== "ADD_ITEM_INVENTORY") continue;
    const itemId = typeof action.itemId === "string" ? action.itemId.trim() : "";
    if (!itemId) {
      rejectedActions.add(action);
      skipped.push({ key: "", reason: "アイテムIDがありません" });
      continue;
    }
    const quantity = parseQuantity(action.quantity);
    if (quantity === null) {
      rejectedActions.add(action);
      skipped.push({ key: itemId, reason: "アイテムの個数が正の整数ではありません" });
      continue;
    }
    const group = quantitiesByItem.get(itemId) || { quantity: 0 };
    group.quantity += quantity;
    quantitiesByItem.set(itemId, group);
  }

  const overCapItemIds = new Set();
  for (const [itemId, incoming] of quantitiesByItem) {
    const currentQuantity = inventory.reduce((sum, entry) => {
      if (entry?.itemId !== itemId) return sum;
      const quantity = Number(entry.quantity);
      return sum + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
    }, 0);
    let maximum = 99;
    try {
      const rawMaximum = window.LBT_getItemMaxOwned?.(state, itemId);
      if (Number.isSafeInteger(rawMaximum) && rawMaximum > 0) maximum = Math.min(99, rawMaximum);
    } catch (_) {
      /* If catalog metadata is unavailable, use the same default cap as the reducer. */
    }
    if (currentQuantity + incoming.quantity <= maximum) continue;
    overCapItemIds.add(itemId);
    const official = Array.isArray(window.DB?.items)
      ? window.DB.items.find((item) => item?.id === itemId) : null;
    const custom = Array.isArray(state?.customItems)
      ? state.customItems.find((item) => item?.id === itemId) : null;
    const name = String((official || custom)?.name || itemId);
    skipped.push({
      key: itemId,
      reason: "「" + name + "」は所持上限×" + maximum + "を超えるため未取り込み（現在"
        + currentQuantity + "個／追加" + incoming.quantity + "個）"
    });
  }

  return {
    actions: source.filter((action) => action?.type !== "ADD_ITEM_INVENTORY"
      || (!rejectedActions.has(action) && !overCapItemIds.has(String(action.itemId || "").trim()))),
    skipped
  };
}

function validateImportData(data) {
  // 既知の構造のみ受け入れる。壊れたデータの部分適用で state を壊さない。
  if (!data || typeof data !== "object" || Array.isArray(data)) return "オブジェクト形式ではありません";

  const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const validateRecordArray = (value, path) => {
    if (value === void 0) return null;
    if (!Array.isArray(value)) return path + " は配列ではありません";
    const badIndex = value.findIndex((entry) => !isRecord(entry));
    return badIndex < 0 ? null : path + "[" + badIndex + "] はオブジェクトではありません";
  };
  const validateSkillArray = (value, path) => {
    const arrayError = validateRecordArray(value, path);
    if (arrayError) return arrayError;
    if (!Array.isArray(value)) return null;
    for (let i = 0; i < value.length; i += 1) {
      const diceError = validateRecordArray(value[i].dice, path + "[" + i + "].dice");
      if (diceError) return diceError;
    }
    return null;
  };
  const validatePersonaSource = (value, path) => {
    if (value === void 0 || value === null) return null;
    if (!isRecord(value)) return path + " はオブジェクトではありません";
    const skillError = validateSkillArray(value.skills, path + ".skills");
    if (skillError) return skillError;
    const buffError = validateRecordArray(value.unique_buffs, path + ".unique_buffs");
    if (buffError) return buffError;
    // Custom Persona secondary passives are part of the source definition and must
    // survive equip/save/import just like the primary passive and skills.
    const extraPassiveError = validateRecordArray(value.extra_passives, path + ".extra_passives");
    if (extraPassiveError) return extraPassiveError;
    if (value.keywords !== void 0 && (!Array.isArray(value.keywords)
      || value.keywords.some((keyword) => typeof keyword !== "string"))) {
      return path + ".keywords は文字列配列ではありません";
    }
    return null;
  };

  const rootSkillError = validateSkillArray(data.skills, "skills");
  if (rootSkillError) return rootSkillError;
  const personaSourceError = validatePersonaSource(data.personaSrc, "personaSrc");
  if (personaSourceError) return personaSourceError;
  // null は「DB既定を使う」正常値。配列なら各状態がオブジェクトであることを要求する。
  if (data.defaultStatuses !== void 0 && data.defaultStatuses !== null) {
    const statusError = validateRecordArray(data.defaultStatuses, "defaultStatuses");
    if (statusError) return statusError;
  }
  if (data.outputExclude !== void 0 && data.outputExclude !== null) {
    if (!isRecord(data.outputExclude)) return "outputExclude はオブジェクトではありません";
    for (const group of ["memo", "palette"]) {
      const map = data.outputExclude[group];
      if (map !== void 0 && !isRecord(map)) return "outputExclude." + group + " はオブジェクトではありません";
      if (isRecord(map)) {
        const badKey = Object.entries(map).find(([, enabled]) => typeof enabled !== "boolean");
        if (badKey) return "outputExclude." + group + "." + badKey[0] + " は真偽値ではありません";
      }
    }
  }
  if (data.builtinFormulasOverride !== void 0 && data.builtinFormulasOverride !== null) {
    if (!isRecord(data.builtinFormulasOverride)) return "builtinFormulasOverride はオブジェクトではありません";
    const badOverride = Object.entries(data.builtinFormulasOverride).find(([, value]) => value !== null && typeof value !== "string");
    if (badOverride) return "builtinFormulasOverride." + badOverride[0] + " は文字列またはnullではありません";
  }
  if (data.egoSlots !== void 0 && data.egoSlots !== null) {
    if (!isRecord(data.egoSlots)) return "egoSlots はオブジェクトではありません";
    const validRanks = new Set(["ZAYIN", "TETH", "HE", "WAW", "ALEPH"]);
    for (const [rank, slot] of Object.entries(data.egoSlots)) {
      if (!validRanks.has(rank)) return "egoSlots." + rank + " は未知のランクです";
      if (slot !== null && !isRecord(slot)) return "egoSlots." + rank + " はオブジェクトまたはnullではありません";
    }
  }

  // 未解決の旧チケット行は移行のために保持する。形式そのものが壊れている場合だけ拒否し、
  // パック名なし／不明な種類など、移行不能なレコード内容は勝手に捨てない。
  if (data.tickets !== void 0) {
    if (Array.isArray(data.tickets)) {
      const badIndex = data.tickets.findIndex((ticket) => !isRecord(ticket));
      if (badIndex >= 0) return "tickets[" + badIndex + "] はオブジェクトではありません";
    } else if (isRecord(data.tickets)) {
      const badKey = Object.entries(data.tickets).find(([, count]) =>
        count !== null && typeof count !== "number" && typeof count !== "string"
      );
      if (badKey) return "tickets." + badKey[0] + " は数値または数値文字列ではありません";
    } else {
      return "tickets は配列またはオブジェクトではありません";
    }
  }

  // インポートに使う配列フィールドは適用前に型を確認する。
  const arrayFields = [
    "skills", "supports", "gachaLog", "draws", "results", "entries", "inventory", "formulas",
    "initialItems", "customItems", "enhancements", "uniqueBuffs", "extraPassives",
    "customStatuses", "favorites", "historyRecent"
  ];
  for (const field of arrayFields) {
    if (data[field] !== void 0 && !Array.isArray(data[field])) {
      return field + " は配列ではありません";
    }
  }

  // reducer の正規化処理は results / entries の各要素をレコードとして参照する。
  // JSON として有効でも [null] や ["broken"] が入ると、適用時に例外または静かな欠損を起こす。
  const objectArrayFields = [
    "skills", "supports", "gachaLog", "draws", "results", "entries", "inventory", "formulas",
    "customItems", "enhancements", "uniqueBuffs", "extraPassives", "customStatuses"
  ];
  for (const field of objectArrayFields) {
    if (!Array.isArray(data[field])) continue;
    const badIndex = data[field].findIndex((item) =>
      !item || typeof item !== "object" || Array.isArray(item)
    );
    if (badIndex >= 0) return field + "[" + badIndex + "] はオブジェクトではありません";
  }

  // 所持アイテムとオリジナルアイテムの数量・上限も部分一致で解釈しない。
  // normalizeStateShape は破損したローカルセーブを安全な既定値へ直すが、
  // JSONインポートは数量が変わってしまう前に項目パス付きで拒否する。
  const isPositiveIntegerCount = (value) => {
    if (value === void 0 || value === null || value === "") return true;
    if (typeof value === "number") return Number.isSafeInteger(value) && value > 0;
    if (typeof value !== "string") return false;
    const text = value.trim();
    if (!/^\d+$/.test(text)) return false;
    const number = Number(text);
    return Number.isSafeInteger(number) && number > 0;
  };
  const seenInventoryItemIds = new Set();
  for (let i = 0; i < (data.inventory || []).length; i += 1) {
    const itemId = typeof data.inventory[i].itemId === "string" ? data.inventory[i].itemId.trim() : "";
    if (!itemId) return "inventory[" + i + "].itemId は空でない文字列で入力してください";
    if (seenInventoryItemIds.has(itemId)) {
      return "inventory[" + i + "] に重複 itemId " + itemId + " があります";
    }
    seenInventoryItemIds.add(itemId);
    if (!isPositiveIntegerCount(data.inventory[i].quantity)) {
      return "inventory[" + i + "].quantity は1以上の整数で入力してください";
    }
  }
  for (let i = 0; i < (data.customItems || []).length; i += 1) {
    if (!isPositiveIntegerCount(data.customItems[i].maxOwned)) {
      return "customItems[" + i + "].maxOwned は正の整数または未指定で入力してください";
    }
  }

  // 通帳の通貨／チケット数量は部分一致の parseInt で解釈しない。
  // 不正な金額を正規化時に0へ落とすだけだと、バックアップを取り込めたように見えて
  // 収入や支出の数字だけ消えるため、適用前に項目パス付きで拒否する。
  const isNonNegativeIntegerAmount = (value) => {
    if (value === void 0 || value === null || value === "") return true;
    if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0;
    if (typeof value !== "string") return false;
    const text = value.trim();
    if (!/^\+?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return false;
    const number = Number(text.replace(/,/g, ""));
    return Number.isSafeInteger(number) && number >= 0;
  };
  const validateMoneyObject = (value, path) => {
    if (value === void 0 || value === null) return null;
    if (!isRecord(value)) return path + " はオブジェクトではありません";
    for (const currency of ["lp", "shards"]) {
      if (!isNonNegativeIntegerAmount(value[currency])) {
        return path + "." + currency + " は0以上の整数で入力してください";
      }
    }
    return null;
  };
  const validateTicketCounts = (value, path) => {
    if (value === void 0 || value === null) return null;
    if (!isRecord(value)) return path + " はオブジェクトではありません";
    for (const kind of ["persona", "ego", "choice"]) {
      if (!isNonNegativeIntegerAmount(value[kind])) {
        return path + "." + kind + " は0以上の整数で入力してください";
      }
    }
    if (value.pack !== void 0 && value.pack !== null) {
      if (!isRecord(value.pack)) return path + ".pack はオブジェクトではありません";
      for (const [name, count] of Object.entries(value.pack)) {
        if (!isNonNegativeIntegerAmount(count)) {
          return path + ".pack." + name + " は0以上の整数で入力してください";
        }
      }
    }
    return null;
  };
  for (let i = 0; i < (data.results || []).length; i += 1) {
    const result = data.results[i];
    for (const [field, value] of [["income", result.income], ["exchange", result.exchange]]) {
      const error = validateMoneyObject(value, "results[" + i + "]." + field);
      if (error) return error;
    }
    const ticketError = validateTicketCounts(result.income?.tickets, "results[" + i + "].income.tickets");
    if (ticketError) return ticketError;
  }
  for (let i = 0; i < (data.entries || []).length; i += 1) {
    const entry = data.entries[i];
    const moneyError = validateMoneyObject(entry.cost, "entries[" + i + "].cost");
    if (moneyError) return moneyError;
    const ticketError = validateTicketCounts(entry.tickets, "entries[" + i + "].tickets");
    if (ticketError) return ticketError;
  }

  // 抽選の封緘記録は検証単位の records を必要とする。壊れたバッチを
  // 正規化時に黙って捨てるのではなく、インポート時点で明示的に拒否する。
  if (Array.isArray(data.draws)) {
    const seenProofKeys = new Set();
    for (let i = 0; i < data.draws.length; i += 1) {
      const batch = data.draws[i];
      if (!Array.isArray(batch.records)) return "draws[" + i + "].records は配列ではありません";
      const proofKey = String(batch.batchHash || batch.commit || "").trim();
      if (!proofKey) return "draws[" + i + "] に batchHash または commit がありません";
      if (seenProofKeys.has(proofKey)) {
        return "draws[" + i + "] に重複した証明キー " + proofKey + " があります";
      }
      seenProofKeys.add(proofKey);
      const badRecord = batch.records.findIndex((record) =>
        !record || typeof record !== "object" || Array.isArray(record)
      );
      if (badRecord >= 0) return "draws[" + i + "].records[" + badRecord + "] はオブジェクトではありません";
    }
  }

  // 抽選ログは封緘バッチとは別に表示されるが、同じ明示IDを複数行受け入れると
  // 画面上で同じ抽選の件数・結果を二重に数えうる。IDなしの旧ログは互換のため許容する。
  if (Array.isArray(data.gachaLog)) {
    const seenLogIds = new Set();
    for (let i = 0; i < data.gachaLog.length; i += 1) {
      const id = String(data.gachaLog[i].id ?? "").trim();
      if (!id) continue;
      if (seenLogIds.has(id)) return "gachaLog[" + i + "] に重複ID " + id + " があります";
      seenLogIds.add(id);
    }
  }

  // ID重複は編集／削除／帰属操作が複数行へ誤爆する。古いレコードでIDが無いものは
  // state 正規化が採番するため許容し、同じIDを明示したレコードだけを拒否する。
  for (const field of ["results", "entries"]) {
    if (!Array.isArray(data[field])) continue;
    const seenIds = new Set();
    for (let i = 0; i < data[field].length; i += 1) {
      const id = String(data[field][i].id ?? "").trim();
      if (!id) continue;
      if (seenIds.has(id)) return field + "[" + i + "] に重複ID " + id + " があります";
      seenIds.add(id);
    }
  }

  // 所持ライブラリの単独ファイル／通常セーブのどちらも、roster配下の配列を検証する。
  if (data.roster !== void 0) {
    if (!data.roster || typeof data.roster !== "object" || Array.isArray(data.roster)) {
      return "roster はオブジェクトではありません";
    }
    for (const field of ["personas", "egos", "supports", "spirits"]) {
      if (data.roster[field] !== void 0 && !Array.isArray(data.roster[field])) {
        return "roster." + field + " は配列ではありません";
      }
      if (Array.isArray(data.roster[field])) {
        const badIndex = data.roster[field].findIndex((entry) =>
          !entry || typeof entry !== "object" || Array.isArray(entry)
        );
        if (badIndex >= 0) return "roster." + field + "[" + badIndex + "] はオブジェクトではありません";
      }
    }
    for (let i = 0; i < (data.roster.personas || []).length; i += 1) {
      const persona = data.roster.personas[i];
      const path = "roster.personas[" + i + "]";
      const sourceError = validatePersonaSource(persona.src, path + ".src");
      if (sourceError) return sourceError;
      if (persona.build !== void 0 && persona.build !== null) {
        if (!isRecord(persona.build)) return path + ".build はオブジェクトではありません";
        const buildSkillError = validateSkillArray(persona.build.skills, path + ".build.skills");
        if (buildSkillError) return buildSkillError;
        for (const field of ["uniqueBuffs", "extraPassives", "supports", "enhancements", "customStatuses", "formulas"]) {
          const error = validateRecordArray(persona.build[field], path + ".build." + field);
          if (error) return error;
        }
        const buildSourceError = validatePersonaSource(persona.build.personaSrc, path + ".build.personaSrc");
        if (buildSourceError) return buildSourceError;
      }
    }
    for (let i = 0; i < (data.roster.egos || []).length; i += 1) {
      const build = data.roster.egos[i].build;
      if (build !== void 0 && build !== null && !isRecord(build)) {
        return "roster.egos[" + i + "].build はオブジェクトではありません";
      }
    }
  }

  // ID/UID は編集・削除・通帳帰属で対象レコードを指定するキー。
  // JSONとして有効でも同じキーが複数あると、一操作で複数行を更新／削除し、
  // 異なる所持品の支出明細まで一緒に消す可能性がある。古い形式でキーが無い
  // レコードは正規化で採番するため許容し、明示された重複だけを拒否する。
  const validateUniqueIdentity = (rows, field, path, skipEntry = null) => {
    if (!Array.isArray(rows)) return null;
    const seen = new Set();
    for (let i = 0; i < rows.length; i += 1) {
      if (typeof skipEntry === "function" && skipEntry(rows[i])) continue;
      const raw = rows[i]?.[field];
      if (raw === void 0 || raw === null || String(raw).trim() === "") continue;
      const id = String(raw).trim();
      if (seen.has(id)) return path + "[" + i + "] に重複" + field + " " + id + " があります";
      seen.add(id);
    }
    return null;
  };
  const identityCollections = [
    ["skills", data.skills, "id"],
    ["supports", data.supports, "id"],
    ["inventory", data.inventory, "uid"],
    ["customItems", data.customItems, "id"],
    ["enhancements", data.enhancements, "id"],
    ["uniqueBuffs", data.uniqueBuffs, "id"],
    ["extraPassives", data.extraPassives, "id"],
    ["customStatuses", data.customStatuses, "id"],
    ["formulas", data.formulas, "id"]
  ];
  for (const [path, rows, field] of identityCollections) {
    const error = validateUniqueIdentity(rows, field, path);
    if (error) return error;
  }
  if (data.roster) {
    for (const [field, rows] of [
      ["personas", data.roster.personas],
      ["egos", data.roster.egos],
      ["supports", data.roster.supports],
      ["spirits", data.roster.spirits]
    ]) {
      /* Custom Persona UID collisions are repairable: normalizeCustomPersonaRosterIdentity
         deterministically assigns fresh IDs while preserving each source/build record. */
      const skipRepairableCustomUid = field === "personas" ? (entry) => entry?.mode === "custom" : null;
      const error = validateUniqueIdentity(rows, "uid", "roster." + field, skipRepairableCustomUid);
      if (error) return error;
    }
    const personaKeys = new Set();
    for (let i = 0; i < (data.roster.personas || []).length; i += 1) {
      const persona = data.roster.personas[i];
      /* Custom Persona source.no was historically a shared 999 placeholder.
         Their owned identity is uid/no after migration, so treating every custom
         source as a normal Persona falsely rejects valid legacy multi-custom saves. */
      if (persona.mode === "custom") continue;
      const no = String(persona.no ?? "").trim();
      if (!no) continue; // 旧形式で識別子のない行は既存の互換処理へ任せる
      const key = (persona.mode === "t" ? "t:" : "n:") + no;
      if (personaKeys.has(key)) return "roster.personas[" + i + "] に重複人格 " + key + " があります";
      personaKeys.add(key);
    }
    const egoKeys = new Set();
    for (let i = 0; i < (data.roster.egos || []).length; i += 1) {
      const ego = data.roster.egos[i];
      const no = String(ego.no ?? "").trim();
      const rank = String(ego.rank ?? "").trim();
      if (!no || !rank) continue;
      const key = rank + ":" + no;
      if (egoKeys.has(key)) return "roster.egos[" + i + "] に重複E.G.O " + key + " があります";
      egoKeys.add(key);
    }
    for (const field of ["supports", "spirits"]) {
      const names = new Set();
      const rows = data.roster[field] || [];
      for (let i = 0; i < rows.length; i += 1) {
        const name = String(rows[i].name ?? "").trim();
        if (!name) continue;
        if (names.has(name)) return "roster." + field + "[" + i + "] に重複名称 " + name + " があります";
        names.add(name);
      }
    }
  }

  // V22: roster 単体ファイル（所持人格/E.G.Oのみ）はここで検証後に受け入れる。
  if (data._lbtRosterOnly) {
    if (!data.roster) return "roster 単体ファイルに所持データがありません";
    return null;
  }

  const known = IMPORT_GROUPS.flatMap((g) => g.fields).concat(["schemaVersion", "ui"]);
  const unknown = Object.keys(data).filter((k) => !known.includes(k));
  if (unknown.length > Object.keys(data).length * 0.8 && unknown.length > 3) {
    return "LBTのセーブデータではない可能性があります";
  }
  return null;
}

function importStateFromFile(file, dispatch) {
  const rd = new FileReader();
  rd.onload = () => {
    let data = null;
    try {
      data = JSON.parse(rd.result);
    } catch (e) {
      toast("\u30A4\u30F3\u30DD\u30FC\u30C8\u5931\u6557\uFF08JSON\u3068\u3057\u3066\u8AAD\u3081\u307E\u305B\u3093\uFF09");
      return;
    }
    const err = validateImportData(data);
    if (err) {
      toast("\u30A4\u30F3\u30DD\u30FC\u30C8\u5931\u6557: " + err);
      return;
    }
    // 部分ロードの選択ダイアログを表示（全選択が既定）
    window.LBT_openImportDialog && window.LBT_openImportDialog(data);
  };
  rd.readAsText(file);
}

const UtilitySheet = ({ open, onClose, actions, sections, currentSection, onNavigate }) => {
  const utilitySheetRef = React.useRef(null);
  /* 閉じるモーションは accounts-ui の acct-overlay と同じ規約（is-closing +
     140ms + reduced-motion で即時）。CSS は v56-refinements.css の
     utility-sheet-out / acct-fade-out。accounts-ui.js が先に読まれるため
     prefersReducedMotion はこのスコープから見える。 */
  const [closing, setClosing] = React.useState(false);
  const closeTimer = React.useRef(null);
  const requestClose = React.useCallback(() => {
    if (prefersReducedMotion()) { onClose(); return; }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => { setClosing(false); onClose(); }, 140);
  }, [onClose]);
  React.useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  React.useEffect(() => {
    if (!open) { setClosing(false); return void 0; }
    const getFocusable = () => Array.from(utilitySheetRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []).filter((node) => node.getClientRects().length > 0);
    const focusInitialControl = () => getFocusable()[0]?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") { event.preventDefault(); requestClose(); }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const focusFrame = requestAnimationFrame(focusInitialControl);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, requestClose]);
  if (!open) return null;
  const h = React.createElement;
  const activate = (fn) => { fn(); onClose(); };
  return h("div", { className: `utility-sheet-backdrop${closing ? " is-closing" : ""}`, onClick: (e) => e.target === e.currentTarget && requestClose() },
    h("section", { ref: utilitySheetRef, className: `utility-sheet${closing ? " is-closing" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": "操作と保存" },
      h("div", { className: "utility-sheet-head" },
        h("div", null, h("span", { className: "utility-sheet-kicker" }, "ACTIONS"), h("h2", null, "操作・保存"), h("p", null, "保存対象と表示操作を、用途の説明とともに選べます。")),
        h("button", { type: "button", className: "utility-sheet-close", onClick: requestClose, "aria-label": "操作メニューを閉じる" }, h(Icon, { name: "x", size: 18 }))
      ),
      h("div", { className: "utility-sheet-grid" }, actions.map((action) => h("button", {
        type: "button", key: action.key, className: `utility-sheet-action${action.tone ? ` ${action.tone}` : ""}`,
        onClick: () => activate(action.onClick)
      }, h("span", { className: "utility-sheet-icon" }, h(Icon, { name: action.icon, size: 18 })), h("span", { className: "utility-sheet-copy" }, action.scope && h("span", { className: "utility-sheet-scope" }, action.scope), h("b", null, action.label), h("small", null, action.note))))),
      h("div", { className: "utility-sheet-section" },
        h("span", { className: "utility-sheet-kicker" }, "OTHER SECTIONS"),
        h("p", null, "構築の補助、保存済みデータ、設定、ガイドへ移動します。"),
        h("div", { className: "utility-section-grid" }, sections.map((section) => h("button", {
          key: section.id, type: "button", className: `utility-section-link${currentSection === section.id ? " is-active" : ""}`,
          "aria-current": currentSection === section.id ? "page" : void 0,
          onClick: () => { onNavigate(section.id); onClose(); }
        }, h(Icon, { name: section.icon, size: 16 }), h("span", null, section.label))))
      )
    )
  );
};

/* 免責事項の本文。.topbar 左の鮭マーク（作者・しゃけ）から開く。 */
const DISCLAIMER_BLOCKS = [
  { head: "このツールについて", body: "本ツールは「リンバスTRPG ルールブック（以下LBT）」ユーザーの支援を目的とした非公式ツールです。" },
  { head: "公式ではありません", body: "本ツールは、原著作権者・権利者・関連企業等が公式に提供・承認・監修しているものではありません。" },
  { head: "LBT での解釈について", body: "LBTにおいては、原作者であるProject Moonが明確に定義していない事項について、原作の設定や描写に基づく解釈から定められたルールやデータが存在します。しかし、本ツールはそのような解釈を公式設定として提示すること、または原作に対する特定の解釈を示すことを意図したものではありません。" },
  { head: "正確性は保証しません", body: "本ツールに掲載・表示される情報については、可能な限り正確な内容となるよう努めていますが、その完全性、正確性、最新性を保証するものではありません。ルールの裁定やゲーム上の処理については、必ず公式の「リンバスTRPG ルールブック」および関連する公式資料を確認してください。" },
  { head: "損害について", body: "本ツールの利用によって生じた損害、データの消失、誤ったルール適用、その他のトラブルについて、運営者は責任を負いかねます。ただし、法令上免責することが認められない事項については、この限りではありません。" },
  { head: "原著作物の代替ではありません", body: "本ツールは原著作物そのものを代替することを目的としたものではありません。ルールブックその他資料の利用を妨げるものではなく、あくまでユーザーによるゲームプレイやキャラクター管理等を補助することを目的としています。" },
  { head: "名称・著作物の権利", body: "本ツールで使用される名称、設定、画像、文章その他の著作物について、運営者が権利を主張するものではありません。権利者からの申し立てや要請があった場合には、必要に応じて該当するコンテンツの修正・削除等を行う場合があります。" },
];

const DisclaimerSheet = ({ open, onClose }) => {
  const h = React.createElement;
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const focusable = () => ref.current?.querySelectorAll('button:not([disabled]), [href], a[href], [tabindex]:not([tabindex="-1"])');
    focusable()?.[0]?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab") return;
      const list = focusable();
      if (!list?.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); if (prev && prev.focus) prev.focus(); };
  }, [open]);
  if (!open) return null;
  return h("div", { className: "utility-sheet-backdrop", onClick: (e) => e.target === e.currentTarget && onClose() },
    h("section", { ref, className: "utility-sheet disclaimer-sheet", role: "dialog", "aria-modal": "true", "aria-label": "免責事項" },
      h("div", { className: "utility-sheet-head" },
        h("div", null,
          h("span", { className: "utility-sheet-kicker" }, "DISCLAIMER"),
          h("h2", null, "免責事項"),
          h("p", null, "本ツールは非公式のファンによる補助ツールです。実際の裁定は必ず公式のルールブックと関連資料で確認してください。")),
        h("button", { type: "button", className: "utility-sheet-close", onClick: onClose, "aria-label": "免責事項を閉じる" }, h(Icon, { name: "x", size: 18 }))),
      h("div", { className: "disclaimer-body" },
        DISCLAIMER_BLOCKS.map((b, i) => h("section", { key: i, className: "disclaimer-block" },
          h("h3", null, b.head),
          h("p", null, b.body)))),
      h("p", { className: "disclaimer-sign" },
        h("span", { className: "brand-author-fish" }, h(Icon, { name: "salmon", size: 18 })),
        h("span", null, "作者：しゃけ"))));
};

const RailNavigation = ({ sections, current, dispatch, onOpenUtilities, onOpenImportRouter, importRouterOpen, state, saveStatus }) => {
  const h = React.createElement;
  const buildIds = ["baseinfo", "persona", "skill", "passive", "enh", "support", "ego", "spirit", "items-build"];
  const buildRailItem = (s) => {
    /* ビルドは旧 currentSection 値と基本タブを含めてアクティブ表示する。 */
    const isBuild = s.id === "persona";
    const active = isBuild ? buildIds.includes(current) : current === s.id;
    const done = isBuild
      ? isComplete("persona", state) && isComplete("skill", state) && isComplete("passive", state)
      : isComplete(s.id, state);
    return h("button", {
      key: s.id,
      type: "button",
      className: `rail-item${s.group === "utility" ? " is-utility" : ""}${active ? " is-active" : ""}`,
      onClick: () => dispatch({ type: "SET_UI", ui: { currentSection: s.id === "persona" ? "baseinfo" : s.id, ...(s.id === "roster" ? { libraryTab: "home" } : {}), ...(s.id === "shop" ? { shopView: "overview" } : {}), ...(s.id === "settings" ? { settingsView: "overview" } : {}) } }),
      "aria-current": active ? "page" : void 0,
      title: s.label
    }, h("span", { className: "rail-icon" }, h(Icon, { name: s.icon, size: 18 })), h("span", { className: "rail-label" }, s.label), isBuild && !done && h("span", { className: "dot is-warn" }), done && h("span", { className: "dot" }));
  };
  const groups = [
    { id: "create", label: "ワークスペース", ids: ["home", "persona"] },
    { id: "manage", label: "データ管理", ids: ["roster", "shop"], importAction: true },
    { id: "support", label: "補助", ids: ["settings", "help"] }
  ];
  return h("nav", { className: "rail", "aria-label": "画面移動" },
    groups.map((group) => h("div", { key: group.id, className: `rail-group rail-group-${group.id}` },
      h("div", { className: "rail-group-label", "aria-hidden": true }, group.label),
      group.ids.map((id) => {
        const section = sections.find((item) => item.id === id);
        return section ? buildRailItem(section) : null;
      }),
      group.importAction ? h("button", {
        key: "data-import",
        type: "button",
        className: "rail-item rail-import-item" + (importRouterOpen ? " is-active" : ""),
        onClick: onOpenImportRouter,
        title: "データ取り込み",
        "aria-haspopup": "dialog",
        "aria-current": importRouterOpen ? "page" : void 0
      }, h("span", { className: "rail-icon" }, h(Icon, { name: "upload", size: 18 })), h("span", { className: "rail-label" }, "データ取り込み")) : null
    )),
    h("div", { className: "rail-foot" },
      h("div", null, "状態：", h("span", { className: "rail-save-state" + (saveStatus?.phase === "error" ? " is-error" : "") }, saveStatus?.phase === "saved" ? "自動保存済み" : saveStatus?.phase === "error" ? "保存を確認" : saveStatus?.phase === "retrying" ? "保存を再試行中" : "自動保存中")),
      h("small", null, "誤操作は上部の元に戻すで戻せます。"),
      h("button", { type: "button", className: "rail-foot-action", onClick: onOpenUtilities, "aria-haspopup": "dialog" }, "保存・共有を開く"))
  );
};

/* ホーム：既存機能への入口を目的別にまとめたランチャー。
   処理やデータ更新を複製せず、既存画面と既存アクションへ接続する。 */
const MobileBottomNavigation = ({ current, isBuildWorkspace, importRouterOpen, utilityOpen, dispatch, onOpenImportRouter, onOpenUtilities }) => {
  const h = React.createElement;
  const otherActive = utilityOpen || ["shop", "settings", "help"].includes(current);
  const items = [
    { id: "home", label: "ホーム", icon: "home", active: current === "home",
      run: () => dispatch({ type: "SET_UI", ui: { currentSection: "home", previewOpen: false } }) },
    { id: "build", label: "ビルド", icon: "grid", active: isBuildWorkspace,
      run: () => dispatch({ type: "SET_UI", ui: { currentSection: "baseinfo", previewOpen: false } }) },
    { id: "record", label: "記録", icon: "roster", active: current === "roster",
      run: () => dispatch({ type: "SET_UI", ui: { currentSection: "roster", libraryTab: "home", previewOpen: false } }) },
    { id: "import", label: "取込", icon: "upload", active: importRouterOpen, expanded: importRouterOpen, run: onOpenImportRouter },
    { id: "other", label: "その他", icon: "grid", active: otherActive, expanded: utilityOpen, run: onOpenUtilities }
  ];
  return h("nav", { className: "btype-mobile-bottom-nav", "aria-label": "モバイル画面移動" },
    items.map((item) => h("button", {
      key: item.id, type: "button", className: item.active ? "is-active" : "",
      onClick: item.run,
      "aria-current": item.active ? "page" : void 0,
      "aria-expanded": item.expanded,
      "aria-haspopup": item.id === "import" || item.id === "other" ? "dialog" : void 0
    }, h(Icon, { name: item.icon, size: 18 }), h("span", null, item.label)))
  );
};

const HomeLauncher = ({
  state, dispatch, saveStatus, onOpenAccounts, onOpenUtilities, onOpenImportRouter
}) => {
  const h = React.createElement;
  const [query, setQuery] = React.useState("");
  const navigate = (currentSection, extraUI = {}) =>
    dispatch({ type: "SET_UI", ui: { currentSection, ...extraUI } });
  const charName = String(state.charName || "").trim();
  const basicReady = !!charName;
  const personaReady = !!state.personaSrc;
  const skillReady = isComplete("skill", state);
  const passiveReady = isComplete("passive", state);
  const steps = [
    {
      id: "basic",
      title: "基本情報",
      description: "キャラクター名・立ち絵・パラメータ",
      ready: basicReady,
      run: () => navigate("baseinfo")
    },
    {
      id: "persona",
      title: "人格",
      description: "人格を選択・取り込み",
      ready: personaReady,
      run: () => navigate("persona")
    },
    {
      id: "battle",
      title: "スキル・パッシブ",
      description: "戦闘データを整える",
      ready: skillReady && passiveReady,
      run: () => navigate(skillReady ? "passive" : "skill")
    }
  ];
  const completedCount = steps.filter((step) => step.ready).length;
  const nextStep = steps.find((step) => !step.ready) || {
    id: "preview",
    title: "プレビュー・出力",
    description: "完成したシートを確認",
    run: () => navigate("baseinfo", { previewOpen: true, previewTab: "token" })
  };
  const utilityActions = [
    {
      id: "shop", title: "ショップ", description: "人格・E.G.O・サポート・アイテムを探す",
      terms: "未所持 購入 人格 EGO E.G.O サポート 精神 アイテム",
      run: () => navigate("shop", { shopView: "overview" })
    },
    {
      id: "save", title: "保存・復元・共有", description: "作業データと所持ライブラリを保全する",
      terms: "保存 復元 バックアップ JSON 共有 ライブラリ 作業状態",
      run: onOpenUtilities
    },
    {
      id: "formulas", title: "カスタム代入式", description: "ビルド → 基本 → 代入式で人格ごとの式を編集",
      terms: "カスタム代入式 代入式 計算式 独自計算式 変数",
      run: () => navigate("baseinfo", { basicFormatTab: "formulas" })
    },
    {
      id: "settings", title: "詳細設定・組込式", description: "組込式・自動補正・追加出力を調整",
      terms: "組込式 MT DM DT MDT QB 自動補正 詳細設定 出力補助",
      run: () => navigate("settings", { settingsView: "overview" })
    },
    {
      id: "help", title: "使い方", description: "目的や画面名から操作手順を探す",
      terms: "使い方 ヘルプ 操作 ガイド 検索",
      run: () => navigate("help")
    }
  ];
  const needle = query.trim().toLocaleLowerCase("ja");
  const visibleUtilities = utilityActions.filter((item) =>
    !needle || [item.title, item.description, item.terms].join(" ").toLocaleLowerCase("ja").includes(needle)
  );
  const preview = () => navigate("baseinfo", { previewOpen: true, previewTab: "token" });

  return h("section", {
    className: "home-launcher btype-home btype-home-v2",
    "aria-labelledby": "home-launcher-title"
  },
    h("header", { className: "btype-home-primary" },
      h("div", { className: "btype-home-primary-copy" },
        h("div", { className: "btype-eyebrow" }, "LIMBUS BUILD TERMINAL"),
        h("h1", { id: "home-launcher-title" }, charName ? charName + " のシートを仕上げる" : "キャラクターシートを作る"),
        h("p", { className: "btype-muted" },
          charName
            ? "基本情報からプレビューまで、続きの作業をここから進められます。"
            : "まず基本情報を入力し、人格・スキルを整えて、最後にCCFOLIA用データを確認します。"
        ),
        h("div", { className: "btype-home-context" },
          h("span", null, "対象 ", h("strong", null, charName || "キャラクター名未設定")),
          h("span", { className: "btype-home-save", "data-save-state": saveStatus?.phase || "saving" },
            saveStatus?.phase === "saved" ? "自動保存済み" : saveStatus?.phase === "error" ? "保存状態を確認" : saveStatus?.phase === "retrying" ? "保存を再試行中" : "自動保存中"
          )
        ),
        h("button", {
          type: "button",
          className: "btype-home-primary-action",
          onClick: nextStep.run
        },
          h("span", null, completedCount === steps.length ? "プレビューを確認する" : "次へ： " + nextStep.title),
          h("span", { "aria-hidden": "true" }, "→")
        ),
        h("p", { className: "btype-home-next-hint" },
          completedCount === steps.length
            ? "基本設定・人格・戦闘データが設定されています。出力を確認できます。"
            : "次の設定は「" + nextStep.title + "」です。ほかの項目はいつでも先に編集できます。"
        )
      ),
      h("section", { className: "btype-home-progress", "aria-label": "シート作成の進み具合" },
        h("div", { className: "btype-home-progress-head" },
          h("strong", null, "作成の流れ"),
          h("span", null, completedCount + " / " + steps.length + " 項目を設定済み")
        ),
        h("ol", null, [
          ...steps.map((step, index) => h("li", { key: step.id },
            h("button", {
              type: "button",
              className: "btype-home-step" + (step.ready ? " is-complete" : "") + (step.id === nextStep.id ? " is-next" : ""),
              onClick: step.run
            },
              h("span", { className: "btype-home-step-number", "aria-hidden": "true" }, step.ready ? "✓" : String(index + 1)),
              h("span", { className: "btype-home-step-copy" },
                h("strong", null, step.title),
                h("small", null, step.description)
              ),
              h("span", { className: "btype-home-step-state" }, step.ready ? "設定済み" : step.id === nextStep.id ? "次に設定" : "未設定")
            )
          )),
          h("li", { key: "preview" },
            h("button", {
              type: "button",
              className: "btype-home-step is-preview",
              onClick: preview
            },
              h("span", { className: "btype-home-step-number", "aria-hidden": "true" }, "4"),
              h("span", { className: "btype-home-step-copy" },
                h("strong", null, "プレビュー・出力"),
                h("small", null, "盤面とCCFOLIA JSONを確認")
              ),
              h("span", { className: "btype-home-step-state" }, "いつでも確認")
            )
          )
        ])
      )
    ),
    h("div", { className: "btype-home-secondary-heading" },
      h("strong", null, "別の方法から始める"),
      h("span", null, "作成済みデータやセッション記録がある場合はこちら")
    ),
    h("div", { className: "btype-home-start-grid" },
      h("button", {
        type: "button",
        className: "btype-home-start-card is-import",
        onClick: onOpenImportRouter
      },
        h("span", { className: "btype-home-start-icon", "aria-hidden": "true" }, h(Icon, { name: "upload", size: 19 })),
        h("span", null,
          h("strong", null, "既存データを取り込む"),
          h("small", null, "人格本文・硝子窓・リザルト・所持一覧")
        ),
        h("span", { className: "btype-home-card-arrow", "aria-hidden": "true" }, "→")
      ),
      h("button", {
        type: "button",
        className: "btype-home-start-card",
        onClick: () => navigate("roster", { libraryTab: "home" })
      },
        h("span", { className: "btype-home-start-icon", "aria-hidden": "true" }, h(Icon, { name: "roster", size: 19 })),
        h("span", null,
          h("strong", null, "記録・所持品を管理"),
          h("small", null, "リザルト・報酬・抽出・購入履歴")
        ),
        h("span", { className: "btype-home-card-arrow", "aria-hidden": "true" }, "→")
      )
    ),
    h("section", { className: "btype-home-footer-actions" },
      h("button", { type: "button", onClick: () => navigate("shop", { shopView: "overview" }) },
        h(Icon, { name: "item", size: 15 }), " ショップから探す"
      ),
      h("button", { type: "button", onClick: () => {
        if (typeof onOpenAccounts === "function") onOpenAccounts();
      } },
        h(Icon, { name: "users", size: 15 }), " キャラクターを切り替える"
      ),
      h("button", { type: "button", onClick: onOpenUtilities },
        h(Icon, { name: "archive", size: 15 }), " 保存・共有"
      )
    ),
    h("details", { className: "btype-home-more" },
      h("summary", null, "その他の機能を探す"),
      h("div", { className: "btype-home-more-content" },
        h("label", { className: "btype-command-search" },
          h(Icon, { name: "search", size: 16 }),
          h("input", {
            type: "search",
            value: query,
            onChange: (event) => setQuery(event.target.value),
            placeholder: "例：ステータス、計算式、使い方",
            "aria-label": "その他の機能を検索"
          }),
          query ? h("button", { type: "button", onClick: () => setQuery(""), "aria-label": "検索をクリア" }, "×") : null
        ),
        h("div", { className: "btype-home-utility-list" },
          visibleUtilities.map((item) => h("button", { key: item.id, type: "button", onClick: item.run },
            h("strong", null, item.title),
            h("small", null, item.description),
            h("span", { "aria-hidden": "true" }, "→")
          ))
        ),
        visibleUtilities.length === 0 ? h("p", { className: "btype-empty" }, "一致する機能がありません。別の言葉で検索してください。") : null
      )
    )
  );
};

const ImportRouterDialog = ({ onClose, onSelect }) => {
  const h = React.createElement;
  const routes = [
    { id: "persona", icon: "copy", title: "人格データの本文", body: "人格本文や人格単体の共有URLを解析し、草案作成・同期へ進みます。", destination: "ビルド › 人格 › テキスト流し込み反映" },
    { id: "result", icon: "download", title: "リザルト・購入履歴", body: "報酬や購入・支出を解析し、確認後にセッション記録へ反映します。", destination: "記録 › リザルト／収支" },
    { id: "garasumado", icon: "share", title: "硝子窓のキャラクター全体", body: "選択したアカウントへ所持品・履歴などを移行します。反映対象は確認して選べます。", destination: "アカウント › 共有データの取り込み" },
    { id: "owned", icon: "roster", title: "所持人格名の一覧", body: "人格名の一覧を検出して所持一覧へ追加します。リザルトの収支とは別の処理です。", destination: "記録 › 所持人格リスト" }
  ];
  const firstActionRef = React.useRef(null);
  const dialogRef = React.useRef(null);
  React.useEffect(() => {
    firstActionRef.current?.focus();
    const dialog = dialogRef.current;
    const getFocusable = () => Array.from(dialog?.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    ) || []).filter((node) => node.getClientRects().length > 0);
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return h("div", {
    className: "import-router-backdrop",
    onMouseDown: (event) => { if (event.target === event.currentTarget) onClose(); }
  }, h("section", {
    ref: dialogRef,
    className: "import-router",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "import-router-title",
    "aria-describedby": "import-router-description",
    tabIndex: -1
  },
    h("div", { className: "import-router-head" },
      h("div", null,
        h("span", { className: "import-router-kicker" }, "IMPORT ROUTER / 目的別"),
        h("h2", { id: "import-router-title" }, "どのデータを取り込みますか？"),
        h("p", { id: "import-router-description" }, "取り込み口は一か所から探せます。解析方法と保存先はデータの種類ごとに分けています。")
      ),
      h("button", { type: "button", className: "import-router-close", onClick: onClose, "aria-label": "取り込み選択を閉じる" }, h(Icon, { name: "x", size: 18 }))
    ),
    h("div", { className: "import-router-options" }, routes.map((route, index) => h("button", {
      key: route.id,
      ref: index === 0 ? firstActionRef : void 0,
      type: "button",
      className: "import-router-option",
      onClick: () => onSelect(route.id)
    },
      h("span", { className: "import-router-icon", "aria-hidden": true }, h(Icon, { name: route.icon, size: 19 })),
      h("span", { className: "import-router-copy" },
        h("strong", null, route.title),
        h("span", null, route.body),
        h("small", null, route.destination)
      ),
      h("span", { className: "import-router-arrow", "aria-hidden": true }, "→")
    ))),
    h("footer", { className: "import-router-footer" },
      h("span", null, "反映先が異なるデータを、同じ処理として混ぜません。"),
      h("button", { type: "button", className: "btn btn-ghost btn-sm", onClick: onClose }, "キャンセル")
    )
  ));
};

const App = () => {
  const [importRouterOpen, setImportRouterOpen] = React.useState(false);
  const [state, dispatch, { undo, redo, canUndo, canRedo, saveStatus, retrySave, resetHistory }] = useAppState();
  const latestStateRef = React.useRef(state);
  latestStateRef.current = state;
  const [cpOpen, setCpOpen] = React.useState(false);
  const [qiOpen, setQiOpen] = React.useState(false);
  const [utilityOpen, setUtilityOpen] = React.useState(false);
  const [disclaimerOpen, setDisclaimerOpen] = React.useState(false);
  const [importData, setImportData] = React.useState(null);
  const [importSel, setImportSel] = React.useState({});
  const fileRef = React.useRef(null);
  const utilityReturnFocusRef = React.useRef(null);
  const importRouterTriggerRef = React.useRef(null);
  const importDialogRef = React.useRef(null);
  const importReturnFocusRef = React.useRef(null);
  const openUtilities = (event) => {
    const trigger = event?.currentTarget || document.activeElement;
    utilityReturnFocusRef.current = trigger instanceof HTMLElement ? trigger : null;
    setUtilityOpen(true);
  };
  const closeUtilities = React.useCallback(() => {
    setUtilityOpen(false);
    const trigger = utilityReturnFocusRef.current;
    requestAnimationFrame(() => {
      if (trigger && document.contains(trigger)) trigger.focus();
    });
  }, []);
  const openImportRouter = React.useCallback((event) => {
    const trigger = event?.currentTarget || document.activeElement;
    importRouterTriggerRef.current = trigger instanceof HTMLElement ? trigger : null;
    setImportRouterOpen(true);
  }, []);
  const closeImportRouter = React.useCallback(() => {
    setImportRouterOpen(false);
    const trigger = importRouterTriggerRef.current;
    requestAnimationFrame(() => {
      if (trigger && document.contains(trigger)) trigger.focus();
    });
  }, []);
  const selectImportRoute = React.useCallback((route) => {
    closeImportRouter();
    if (route === "persona") {
      dispatch({ type: "SET_UI", ui: { currentSection: "persona", openPersonaDraftImport: true } });
    } else if (route === "result") {
      dispatch({ type: "SET_UI", ui: { currentSection: "roster", libraryTab: "ledger", recordImportTarget: "text" } });
    } else if (route === "owned") {
      dispatch({ type: "SET_UI", ui: { currentSection: "roster", libraryTab: "ledger", recordImportTarget: "held" } });
    } else if (route === "garasumado") {
      window.dispatchEvent(new CustomEvent("lbt:open-accounts"));
    }
  }, [dispatch, closeImportRouter]);
  // Keep keyboard focus inside the import decision and restore the original trigger on close.
  React.useEffect(() => {
    if (!importData) return;
    const dialog = importDialogRef.current;
    const getFocusable = () => Array.from(dialog?.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    ) || []).filter((node) => node.getClientRects().length > 0);
    const focusInitialControl = () => {
      const firstCheckbox = dialog?.querySelector('input[type="checkbox"]:not([disabled])');
      (firstCheckbox || getFocusable()[0] || dialog)?.focus?.();
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setImportData(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog?.focus?.();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog?.contains(document.activeElement) || !focusable.includes(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    requestAnimationFrame(focusInitialControl);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const trigger = importReturnFocusRef.current;
      importReturnFocusRef.current = null;
      requestAnimationFrame(() => {
        if (trigger && document.contains(trigger)) trigger.focus();
      });
    };
  }, [importData]);
  // T26: インポートファイル検証後に部分ロードダイアログを開く（既定=全カテゴリ選択）
  React.useEffect(() => {
    window.LBT_openImportDialog = (data) => {
      const sel = {};
      IMPORT_GROUPS.forEach((g) => {
        // データ内に該当フィールドが存在するカテゴリのみ既定ON
        sel[g.key] = g.fields.some((f) => f in data);
      });
      importReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setImportSel(sel);
      setImportData(data);
    };
    return () => { delete window.LBT_openImportDialog; };
  }, []);
  

  /* 硝子窓からの取り込みは、このアカウントの state へ直接流す。
     UNDO は state の履歴機構に乗るので、取り込み後も差し戻せる。 */
  const applyImport = (all) => {
    if (!importData) return;
    const fields = all
      ? IMPORT_GROUPS.flatMap((g) => g.fields)
      : IMPORT_GROUPS.filter((g) => importSel[g.key]).flatMap((g) => g.fields);
    if (!fields.length) { toast("\u8AAD\u307F\u8FBC\u3080\u9805\u76EE\u304C\u9078\u629E\u3055\u308C\u3066\u3044\u307E\u305B\u3093"); return; }
    const inventoryCapError = validateImportedInventoryCaps(importData, fields, state);
    if (inventoryCapError) { toast("インポート失敗: " + inventoryCapError, "assertive"); return; }
    dispatch({ type: "APPLY_PARTIAL", state: importData, fields });
    setImportData(null);
    toast(all ? "\u5168\u9805\u76EE\u3092\u30A4\u30F3\u30DD\u30FC\u30C8\u3057\u307E\u3057\u305F\uFF08Ctrl+Z\u3067\u5DEE\u3057\u623B\u3057\u53EF\uFF09" : "\u9078\u629E\u9805\u76EE\u3092\u30A4\u30F3\u30DD\u30FC\u30C8\u3057\u307E\u3057\u305F\uFF08Ctrl+Z\u3067\u5DEE\u3057\u623B\u3057\u53EF\uFF09");
  };
  const selectedImportGroups = importData ? IMPORT_GROUPS.filter((g) => importSel[g.key] && g.fields.some((f) => f in importData)) : [];
  const selectedImportLabel = selectedImportGroups.length ? selectedImportGroups.map((g) => g.label).join("\u30FB") : "\u9078\u629E\u306A\u3057";
  const saveDiagnostic = saveStatus.diagnostic
    || window.LBT_storageDiagnostics?.getLast?.()
    || window.__LBT_STORAGE_DIAGNOSTIC__
    || null;
  const saveStateLabel = saveStatus.phase === "error" ? "端末内保存不可"
    : saveStatus.phase === "saved" ? "端末内に自動保存済み"
    : saveStatus.phase === "retrying" ? "端末内保存を再試行中"
    : saveStatus.phase === "idle" ? "アカウント選択後に保存"
    : "端末内へ自動保存中";
  React.useEffect(() => {
    const host = document.querySelector(".topbar");
    const anchor = host?.querySelector(".topbar-search");
    if (!host || !anchor) return;
    anchor.dataset.autosave = saveStateLabel;
    anchor.dataset.autosaveState = saveStatus.phase;
    anchor.setAttribute("aria-label", `クイック検索 ${QUICK_SEARCH_SHORTCUT}。保存状態：${saveStateLabel}`);
    const indicator = document.getElementById("lbt-autosave-status") || document.createElement("section");
    indicator.id = "lbt-autosave-status";
    indicator.className = `topbar-save-state is-${saveStatus.phase}`;
    indicator.setAttribute("role", saveStatus.phase === "error" ? "alert" : "status");
    indicator.setAttribute("aria-live", saveStatus.phase === "error" ? "assertive" : "polite");
    indicator.setAttribute("aria-atomic", "true");
    indicator.title = saveStatus.phase === "saved" && saveStatus.savedAt
      ? `端末内保存：${new Date(saveStatus.savedAt).toLocaleTimeString()}` : saveStateLabel;
    indicator.replaceChildren();

    const label = document.createElement("span");
    label.className = "autosave-status-label";
    label.textContent = saveStateLabel;
    indicator.appendChild(label);

    if (saveStatus.phase === "error") {
      const diagnostic = saveDiagnostic || {
        code: "save-failed",
        title: "自動保存に失敗しました",
        message: "失敗箇所の詳細を取得できませんでした。現在の作業状態をJSONへ退避してください。",
        action: "他のタブを閉じ、保存先の容量とサイトデータへのアクセスを確認してください。",
        retryable: false,
        at: Date.now()
      };
      const panel = document.createElement("div");
      panel.className = "autosave-diagnostic-panel";

      const heading = document.createElement("strong");
      heading.className = "autosave-diagnostic-title";
      heading.textContent = diagnostic.title || "自動保存に失敗しました";
      panel.appendChild(heading);

      const message = document.createElement("p");
      message.className = "autosave-diagnostic-message";
      message.textContent = diagnostic.message || "保存処理が完了しませんでした。";
      panel.appendChild(message);

      const action = document.createElement("p");
      action.className = "autosave-diagnostic-action";
      action.textContent = "対処： " + (diagnostic.action || "JSONへ退避してから再読み込みしてください。");
      panel.appendChild(action);

      const actions = document.createElement("div");
      actions.className = "autosave-diagnostic-actions";

      const backup = document.createElement("button");
      backup.type = "button";
      backup.className = "autosave-diagnostic-primary";
      backup.textContent = "作業状態をJSONへ退避";
      backup.title = "現在の作業状態をファイルとして保存";
      backup.onclick = () => exportState(state);
      actions.appendChild(backup);

      if (diagnostic.retryable === true) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.textContent = "再試行";
        retry.title = "最新の作業状態を安全確認付きで再保存";
        retry.onclick = () => retrySave();
        actions.appendChild(retry);
      }

      const copy = document.createElement("button");
      copy.type = "button";
      copy.textContent = "診断情報をコピー";
      copy.title = "作業データを含まない原因情報をコピー";
      copy.onclick = async () => {
        const report = [
          "LIMBUS BUILD TERMINAL 自動保存診断",
          "code: " + String(diagnostic.code || "unknown"),
          "category: " + String(diagnostic.category || "unknown"),
          "operation: " + String(diagnostic.operation || "unknown"),
          "scope: " + String(diagnostic.scope || "unknown"),
          "time: " + new Date(diagnostic.at || Date.now()).toISOString(),
          "error: " + String(diagnostic.errorName || "") + " " + String(diagnostic.errorMessage || ""),
          "cause: " + String(diagnostic.causeCode || ""),
          "appVersion: " + String(window.LBT_VERSION || "unknown")
        ].join("\n");
        try {
          if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
          await navigator.clipboard.writeText(report);
          copy.textContent = "コピーしました";
        } catch (_) {
          copy.textContent = "コピー不可（詳細を展開）";
        }
      };
      actions.appendChild(copy);
      panel.appendChild(actions);

      const details = document.createElement("details");
      details.className = "autosave-diagnostic-details";
      const summary = document.createElement("summary");
      summary.textContent = "技術的な原因・診断コード";
      details.appendChild(summary);
      const technical = document.createElement("dl");
      technical.className = "autosave-diagnostic-technical";
      const fields = [
        ["診断コード", diagnostic.code],
        ["処理", diagnostic.operation],
        ["対象", diagnostic.scope],
        ["ブラウザー例外", diagnostic.errorName],
        ["例外メッセージ", diagnostic.errorMessage],
        ["関連する原因", diagnostic.causeCode],
        ["発生時刻", diagnostic.at ? new Date(diagnostic.at).toLocaleString() : ""]
      ];
      fields.forEach(([name, value]) => {
        if (!value) return;
        const term = document.createElement("dt");
        term.textContent = name;
        const description = document.createElement("dd");
        description.textContent = String(value);
        technical.append(term, description);
      });
      details.appendChild(technical);
      panel.appendChild(details);
      indicator.appendChild(panel);
    }

    if (saveStatus.phase === "error") {
      host.insertAdjacentElement("afterend", indicator);
    } else {
      anchor.insertAdjacentElement("afterend", indicator);
    }
    return () => indicator.remove();
  }, [saveStatus.phase, saveStatus.savedAt, saveStateLabel, saveDiagnostic, retrySave, state]);

  React.useEffect(() => {
    if (!["error", "saving", "retrying"].includes(saveStatus.phase)) return;
    const protectUnsavedWork = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", protectUnsavedWork);
    return () => window.removeEventListener("beforeunload", protectUnsavedWork);
  }, [saveStatus.phase]);
  React.useEffect(() => {
    const onKey = (e) => {
      const isCtrl = e.ctrlKey || e.metaKey;
      if (isCtrl && e.key === "k") {
        e.preventDefault();
        setCpOpen((o) => !o);
        return;
      }
      // テキスト入力中の undo/redo はOS標準の入力履歴操作に譲る。
      // アプリ全体のundoで入力中の文字列を巻き戻すと、ユーザーの意図しない
      // ビルド状態変更が発生するため、入力要素へのフォーカス中はスキップする。
      const el = document.activeElement;
      const isTyping = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (isTyping) return;
      if (isCtrl && !e.shiftKey && e.key === "z") {
        e.preventDefault();
        undo();
      } else if (isCtrl && ((e.shiftKey && (e.key === "Z" || e.key === "Y")) || e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);
  // T12: 数値入力 UX。初期値 0 が入った number 入力はフォーカス時に全選択し、
  // 「0 を消してから打ち直す」操作を不要にする。値は変更せず選択のみ（controlled input を壊さない）。
  /* アカウント切替オーバーレイ。設定・topbar の chip からは
     lbt:open-accounts イベントだけで開く（状態の所在を App に一元化）。 */
  const [accountSwitcherOpen, setAccountSwitcherOpen] = React.useState(false);
  const [accountSwitcherInitialEditId, setAccountSwitcherInitialEditId] = React.useState(null);
  const openAccountSwitcher = (editId = null) => {
    setAccountSwitcherInitialEditId(editId);
    setAccountSwitcherOpen(true);
  };
  /* 取り込みは accounts-ui からイベントで届く。状態の所在は App に一元する。 */
  React.useEffect(() => {
    const onImport = (event) => {
      const detail = event.detail && typeof event.detail === "object" ? event.detail : {};
      const requestedActions = Array.isArray(detail.actions) ? detail.actions : [];
      const filtered = filterInventoryImportActions(requestedActions, latestStateRef.current);
      const skipped = [
        ...(Array.isArray(detail.skipped) ? detail.skipped : []),
        ...filtered.skipped
      ];
      /* CustomEvent.detail is shared with the synchronous caller, so return the accepted
         actions and skipped reasons for the source UI's result summary. */
      detail.actions = filtered.actions;
      detail.skipped = skipped;

      if (!filtered.actions.length) {
        toast(skipped.length
          ? "取り込める項目がありません（" + skipped.length + "件を除外しました。理由は取り込み結果を確認してください）"
          : "取り込む項目がありません", "assertive");
        return;
      }

      dispatch({ type: "APPLY_IMPORT_BATCH", actions: filtered.actions });
      toast(skipped.length
        ? filtered.actions.length + "件を取り込みました（" + skipped.length + "件を除外しました。理由は取り込み結果を確認してください）"
        : filtered.actions.length + "件を取り込みました（Ctrl+Z で戻せます）");
    };
    window.addEventListener("lbt:apply-import", onImport);
    return () => window.removeEventListener("lbt:apply-import", onImport);
  }, [dispatch]);
  React.useEffect(() => {
    const onOpenAccounts = (event) => {
      setAccountSwitcherInitialEditId(event.detail?.editId || null);
      setAccountSwitcherOpen(true);
    };
    window.addEventListener("lbt:open-accounts", onOpenAccounts);
    return () => window.removeEventListener("lbt:open-accounts", onOpenAccounts);
  }, []);
  /* アクセス時のアカウント選択ゲート。ページを開いたら必ずこの画面を出す。
     どのアカウントの保存領域で作業するかを利用者が選んでから本体へ入る。
     保存領域そのものが使えない端末（LBT_accounts が機能しない）ときだけ
     素通しにする。ここで止めると作業の入り口が完全に塞がるため。 */
  const [accountGateOpen, setAccountGateOpen] = React.useState(() => window.LBT_accounts?.storageAvailable?.() !== false);
  /* ゲートでアカウントを選んだ通知。ページ再読込はせず、そのアカウントの
     保存領域で state を作り直す。保存の束縛先も選んだアカウントに更新する。 */
  React.useEffect(() => {
    const onAccountsEntered = (event) => {
      const id = event.detail?.id || window.LBT_accounts?.getActiveId?.() || null;
      /* Undo/Redo snapshots belong to the previous account. Never hydrate one
         into the account selected by this event (including cloud restore). */
      resetHistory();
      window.__LBT_BOOT_ACCOUNT_ID = id;
      window.LBT_accounts?.rebaseAfterRestore?.(id);
      dispatch({ type: "RELOAD_ACCOUNT" });
      setAccountGateOpen(false);
    };
    window.addEventListener("lbt:accounts-entered", onAccountsEntered);
    return () => window.removeEventListener("lbt:accounts-entered", onAccountsEntered);
  }, []);
  React.useEffect(() => {
    const onFocusIn = (e) => {
      const el = e.target;
      if (!el || el.tagName !== "INPUT" || el.type !== "number") return;
      // フォーカス直後のブラウザ既定選択を上書きするため次フレームで実行
      requestAnimationFrame(() => {
        try {
          if (document.activeElement === el) el.select();
        } catch (err) {}
      });
    };
    document.addEventListener("focusin", onFocusIn, true);
    return () => document.removeEventListener("focusin", onFocusIn, true);
  }, []);
  const current = state.ui.currentSection || "home";
  /* 画面本体は同じ scroll container を使うため、currentSection だけ変えても
     scrollTop が残り、次画面の見出しが画面外へ飛ぶ。実際の画面/サブ画面が
     切り替わった時だけ先頭へ戻し、検索や入力など同一画面内の更新では保持する。 */
  const mainScrollRouteKey = [
    current,
    state.ui.libraryTab || "",
    state.ui.shopView || "",
    state.ui.shopTab || "",
    state.ui.settingsView || "",
    state.ui.basicFormatTab || ""
  ].join("::");
  const previousMainScrollRouteKeyRef = React.useRef(mainScrollRouteKey);
  React.useLayoutEffect(() => {
    if (previousMainScrollRouteKeyRef.current === mainScrollRouteKey) return;
    previousMainScrollRouteKeyRef.current = mainScrollRouteKey;
    const main = document.getElementById("main-content");
    if (!main) return;
    const previousBehavior = main.style.scrollBehavior;
    main.style.scrollBehavior = "auto";
    main.scrollTop = 0;
    main.style.scrollBehavior = previousBehavior;
  }, [mainScrollRouteKey]);
  const isBuildWorkspace = ["baseinfo", "persona", "skill", "passive", "enh", "support", "ego", "spirit", "items-build"].includes(current);
  const sec = SECTIONS.find((s) => s.id === current) || SECTIONS[0];
  const renderSection = () => {
    switch (current) {
      case "home":
        return React.createElement(HomeLauncher, {
          state, dispatch, saveStatus,
          onOpenAccounts: () => openAccountSwitcher(null),
          onOpenImportFile: () => fileRef.current?.click(),
          onExportState: () => exportState(state),
          onExportRoster: () => exportRoster(state),
          onTogglePreview: togglePreview,
          onCopyJson: copyJson,
          onOpenUtilities: openUtilities,
          onOpenImportRouter: openImportRouter
        });
      /* 基本設定・人格・戦闘データを同じビルド内で扱う。 */
      case "baseinfo":
      case "persona":
      case "skill":
      case "passive":
      case "enh":
      case "support":
      case "ego":
      case "spirit":
      case "items-build":
        return /* @__PURE__ */ React.createElement(BuildWorkspace, { state, dispatch, saveStatus, onTogglePreview: togglePreview, onCopyJson: copyJson });
      case "roster":
        return /* @__PURE__ */ React.createElement(RosterSection, { state, dispatch, onOpenImportRouter: openImportRouter, onOpenUtilities: openUtilities });
      case "shop":
        return /* @__PURE__ */ React.createElement(ShopSection, { state, dispatch });
;
      case "help":
        return /* @__PURE__ */ React.createElement(HelpSection, { onNavigate: (id, ui = {}) => dispatch({ type: "SET_UI", ui: { ...ui, currentSection: id } }), onOpenUtilities: openUtilities, onOpenImportRouter: openImportRouter });
      case "settings":
        return /* @__PURE__ */ React.createElement(SettingsSection, { state, dispatch, onOpenUtilities: openUtilities });
      default:
        return null;
    }
  };
  /* 右側の出力プレビューは初期状態で閉じ、開く操作をした利用者だけ展開する。 */
  const previewOpen = state.ui.previewOpen === true;
  // 初期値が未保存でも、画面に実際に表示されている状態を基準に即時反転する。
  const togglePreview = () => dispatch({ type: "SET_UI", ui: { previewOpen: !previewOpen } });
  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(LBT_gen.buildCcfoliaJSON(state)));
      toast("JSONをコピー");
    } catch (_) {
      toast("JSONをコピーできませんでした", "assertive");
    }
  };
  const utilityActions = [
    { key: "undo", icon: "undo", label: "元に戻す", note: "直前の編集を取り消します。", onClick: undo },
    { key: "redo", icon: "redo", label: "やり直す", note: "取り消した編集をもう一度適用します。", onClick: redo },
    { key: "work", icon: "download", scope: "このビルド", label: "現在の作業状態を保存", note: saveStatus.phase === "error" ? "保存エラー：" + (saveDiagnostic?.title || "原因を確認してください。") + " JSONへ退避してください。" : "端末内には自動保存されています。別端末への移動・長期保管にはファイルとして保存してください。", onClick: () => exportState(state) },
    { key: "library", icon: "archive", scope: "所持データ", label: "所持ライブラリを保存", note: "所持人格・E.G.O・保存済みビルドを書き出して、別端末へ引き継ぎます。", tone: "is-library-save", onClick: () => exportRoster(state) },
    { key: "import", icon: "upload", label: "保存データを読み込む", note: "読み込む範囲を確認して、現在の作業へ適用します。", onClick: () => fileRef.current?.click() },
    { key: "preview", icon: "eye", label: previewOpen ? "プレビューを閉じる" : "プレビューを開く", note: "メモ、パレット、JSONの出力結果を確認します。", onClick: togglePreview },
    { key: "share", icon: "share", label: "共有シートを開く", note: "整形されたHTMLの共有用プレビューを新規タブで開きます。", onClick: () => LBT_gen.openShareSheet(state) },
    { key: "json", icon: "copy", scope: "出力", label: "CCFOLIA JSONをコピー", note: "現在の出力対象をJSONとしてクリップボードへコピーします。", tone: "is-primary", onClick: copyJson }
  ];
  const utilitySections = SECTIONS.filter((s) => s.group === "utility" || s.id === "shop");

  /* アカウント未選択なら本体を出さず、選択ゲートだけを描画する。
     「どのキャラクターのデータか」が決まるまで編集画面へ入れないことで、
     前回の作業状態が別アカウントの画面へ漏れる経路を無くす。 */
  if (accountGateOpen) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null,
      React.createElement(AccountGate, { onEditAccount: openAccountSwitcher }),
      React.createElement(AccountSwitcher, {
        open: accountSwitcherOpen,
        initialEditId: accountSwitcherInitialEditId,
        existingResults: state.results || [],
        onClose: () => { setAccountSwitcherOpen(false); setAccountSwitcherInitialEditId(null); }
      })
    );
  }
  return /* @__PURE__ */ React.createElement("div", { className: `app${isBuildWorkspace && previewOpen ? " has-preview" : ""}${!previewOpen ? " preview-collapsed" : ""}` }, /* 最初のフォーカス可能要素。WCAG 2.4.1 の bypass block。
   通常時は画面外へ逃がし、フォーカス時のみ表示する。 */ /* @__PURE__ */ React.createElement("a", { href: "#main-content", className: "skip-link" }, "本文へスキップ"), /* @__PURE__ */ React.createElement("header", { className: "topbar" }, /* @__PURE__ */ React.createElement("div", { className: "brand" }, /* @__PURE__ */ React.createElement("span", { className: "brand-mark", "aria-hidden": "true" }, "\u25C8"), /* @__PURE__ */ React.createElement("span", { className: "brand-name" }, "LIMBUS BUILD TERMINAL"), /* @__PURE__ */ React.createElement("span", { className: "brand-sub" }, "CCFOLIA CHARACTER BUILDER ", /* @__PURE__ */ React.createElement("span", { className: "brand-ver" }, window.LBT_VERSION || "v64r45"))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "brand-author", onClick: () => setDisclaimerOpen(true), title: "\u4F5C\u8005\uFF1A\u3057\u3083\u3051\uFF08\u514D\u8CAC\u4E8B\u9805\u3092\u958B\u304F\uFF09", "aria-haspopup": "dialog" }, /* @__PURE__ */ React.createElement("span", { className: "brand-author-fish" }, /* @__PURE__ */ React.createElement(Icon, { name: "salmon", size: 20 })), /* @__PURE__ */ React.createElement("span", { className: "brand-author-name" }, "しゃけ")), /* @__PURE__ */ React.createElement("div", { className: "topbar-spacer" }), /* @__PURE__ */ React.createElement("button", { className: "topbar-search", onClick: () => setCpOpen(true) }, /* @__PURE__ */ React.createElement(Icon, { name: "search", size: 14 }), /* @__PURE__ */ React.createElement("span", { className: "topbar-search-text" }, "\u30AF\u30A4\u30C3\u30AF\u691C\u7D22"), /* @__PURE__ */ React.createElement("kbd", null, QUICK_SEARCH_SHORTCUT)), /* 残高は常に見える必要がある。.topbar-actions の中に入れると ≤640px と
   横向きで display:none になるため、.topbar の直接子として置く。 */
/* @__PURE__ */ React.createElement(BalanceChip, { state, onClick: () => dispatch({ type: "SET_UI", ui: { currentSection: "roster", libraryTab: "ledger" } }) }), /* @__PURE__ */ React.createElement("button", { type: "button", className: "preview-mobile-toggle", onClick: togglePreview, title: previewOpen ? "プレビューを格納" : "プレビューを展開", "aria-label": previewOpen ? "プレビューを格納" : "プレビューを展開", "aria-controls": previewOpen ? "preview-panel" : void 0, "aria-expanded": previewOpen }, /* @__PURE__ */ React.createElement(Icon, { name: "eye", size: 16 })), /* @__PURE__ */ React.createElement("div", { className: "topbar-actions" },
  React.createElement(AccountChip, null),
  React.createElement(Button, { variant: "ghost", size: "sm", className: "topbar-undo-btn", icon: "undo", onClick: undo, disabled: !canUndo, "aria-label": "元に戻す", title: "元に戻す (Ctrl+Z)" }),
  React.createElement(Button, { variant: "ghost", size: "sm", className: "topbar-redo-btn", icon: "redo", onClick: redo, disabled: !canRedo, "aria-label": "やり直す", title: "やり直す (Ctrl+Shift+Z)" }),
  React.createElement(Button, { variant: "primary", size: "sm", className: "topbar-json-btn", icon: "copy", onClick: copyJson, "aria-label": "JSONをコピー。CCFOLIA用JSONをクリップボードへ", title: "CCFOLIA用JSONをコピー" }, "JSONをコピー"),
  React.createElement("input", { type: "file", ref: fileRef, accept: "application/json", style: { display: "none" }, onChange: (e) => {
    const f = e.target.files?.[0];
    if (f) importStateFromFile(f, dispatch);
    e.target.value = "";
  } })
), /* @__PURE__ */ React.createElement("button", { type: "button", className: "utility-trigger", "aria-label": "操作・保存", onClick: openUtilities, "aria-haspopup": "dialog", "aria-expanded": utilityOpen }, /* @__PURE__ */ React.createElement(Icon, { name: "grid", size: 15 }), /* @__PURE__ */ React.createElement("span", null, "操作・保存"))), /* @__PURE__ */ React.createElement(RailNavigation, { sections: SECTIONS, current, dispatch, state, saveStatus, importRouterOpen, onOpenUtilities: openUtilities, onOpenImportRouter: openImportRouter }), /* @__PURE__ */ React.createElement("main", { className: "focus", id: "main-content", tabIndex: -1 }, React.createElement("div", { className: "focus-inner" }, renderSection())), React.createElement(MobileBottomNavigation, { current, isBuildWorkspace, importRouterOpen, utilityOpen, dispatch, onOpenImportRouter: openImportRouter, onOpenUtilities: openUtilities }), isBuildWorkspace && previewOpen ? React.createElement(LivePreview, { state, dispatch }) : null, /* プレビューはワークベンチ内でのみ表示する。ホームや記録画面の横幅を奪わない。 */ isBuildWorkspace ? React.createElement("button", { type: "button", id: "lbt-preview-edge-toggle", className: `preview-edge-toggle${previewOpen ? " is-open" : " is-collapsed"}`, onClick: togglePreview, title: previewOpen ? "プレビューを格納" : "プレビューを展開", "aria-label": previewOpen ? "プレビューを格納" : "プレビューを展開", "aria-controls": previewOpen ? "preview-panel" : void 0, "aria-expanded": previewOpen }, previewOpen ? "◀ 格納" : "▶ 展開") : null, /* R15 utility sheet */ utilityOpen && /* @__PURE__ */ React.createElement(UtilitySheet, { open: utilityOpen, onClose: closeUtilities, actions: utilityActions, sections: utilitySections, currentSection: current, onNavigate: (id) => dispatch({ type: "SET_UI", ui: { currentSection: id, ...(id === "settings" ? { settingsView: "overview" } : {}), ...(id === "shop" ? { shopView: "overview" } : {}), ...(id === "roster" ? { libraryTab: "home" } : {}) } }) }), importRouterOpen && React.createElement(ImportRouterDialog, { onClose: closeImportRouter, onSelect: selectImportRoute }), /* @__PURE__ */ React.createElement(DisclaimerSheet, { open: disclaimerOpen, onClose: () => setDisclaimerOpen(false) }), /* @__PURE__ */ React.createElement(CommandPalette, { open: cpOpen, onClose: () => setCpOpen(false), state, dispatch }), /* @__PURE__ */ React.createElement(QualityInspector, { open: qiOpen, onClose: () => setQiOpen(false) }), /* @__PURE__ */ React.createElement(AccountSwitcher, { open: accountSwitcherOpen, initialEditId: accountSwitcherInitialEditId, existingResults: state.results || [], onClose: () => { setAccountSwitcherOpen(false); setAccountSwitcherInitialEditId(null); } }), importData && /* @__PURE__ */ React.createElement("div", { className: "share-modal-backdrop", onClick: (e) => { if (e.target === e.currentTarget) setImportData(null); }, style: { position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 } }, /* @__PURE__ */ React.createElement("div", { ref: importDialogRef, className: "card import-scope-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "import-scope-title", "aria-describedby": "import-scope-description", tabIndex: -1, style: { maxWidth: 520, width: "100%", background: "var(--surface-1, #1a1715)", border: "1px solid var(--line)", borderRadius: 6, padding: 16 } },
    /* @__PURE__ */ React.createElement("div", { id: "import-scope-title", style: { fontFamily: "var(--f-display)", fontWeight: 700, fontSize: "var(--fs-15)", color: "var(--gold)", marginBottom: 4 } }, "\u30BB\u30FC\u30D6\u30C7\u30FC\u30BF\u306E\u8AAD\u307F\u8FBC\u307F"),
    /* @__PURE__ */ React.createElement("div", { id: "import-scope-description", style: { fontSize: "var(--fs-11)", color: "var(--tx-2)", marginBottom: 12, lineHeight: 1.6 } }, "\u8AAD\u307F\u8FBC\u3080\u9805\u76EE\u3092\u9078\u629E\u3057\u3066\u304F\u3060\u3055\u3044\u3002\u73FE\u5728\u306E\u72B6\u614B\u306F\u4E0A\u66F8\u304D\u3055\u308C\u307E\u3059\u304C\u3001Ctrl+Z\u3067\u5DEE\u3057\u623B\u305B\u307E\u3059\u3002"),
    /* @__PURE__ */ React.createElement("div", { className: "import-apply-summary", role: "status", "aria-live": "polite", style: { fontSize: "var(--fs-11)", color: "var(--gold)", marginBottom: 10, padding: "7px 9px", background: "var(--surface-inset)", border: "1px solid var(--line-dim)", borderRadius: 4, lineHeight: 1.5 } }, "\u4ECA\u56DE\u306E\u9069\u7528\u7BC4\u56F2\uFF1A", selectedImportLabel),
    /* @__PURE__ */ React.createElement("div", { className: "stack-2 import-scope-options" }, IMPORT_GROUPS.filter((g) => g.fields.some((f) => f in importData)).map((g) => /* @__PURE__ */ React.createElement("label", { key: g.key, style: { display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", background: "var(--surface-inset)", border: "1px solid var(--line-dim)", borderRadius: 4, cursor: "pointer", fontSize: "var(--fs-12)" } },
      /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: !!importSel[g.key], onChange: (e) => setImportSel((s) => ({ ...s, [g.key]: e.target.checked })), style: { accentColor: "var(--gold)" } }),
      /* @__PURE__ */ React.createElement("span", null, g.label)
    ))),
    /* @__PURE__ */ React.createElement("div", { className: "import-scope-actions" },
      /* @__PURE__ */ React.createElement("button", { className: "btn btn-ghost btn-sm", onClick: () => {
        const sel = {};
        IMPORT_GROUPS.forEach((g) => { sel[g.key] = false; });
        setImportSel(sel);
      }, title: "\u5168\u30AB\u30C6\u30B4\u30EA\u306E\u30C1\u30A7\u30C3\u30AF\u3092\u5916\u3059" }, "\u3059\u3079\u3066\u5916\u3059"),
      /* @__PURE__ */ React.createElement("button", { className: "btn btn-ghost btn-sm", onClick: () => {
        const sel = {};
        IMPORT_GROUPS.forEach((g) => { sel[g.key] = g.fields.some((f) => f in importData); });
        setImportSel(sel);
      }, title: "\u30C7\u30FC\u30BF\u304C\u5B58\u5728\u3059\u308B\u30AB\u30C6\u30B4\u30EA\u306E\u307F\u9078\u629E\u3057\u305F\u521D\u671F\u72B6\u614B\u306B\u623B\u3059" }, "\u9078\u629E\u3092\u521D\u671F\u72B6\u614B\u306B\u623B\u3059"),
      /* @__PURE__ */ React.createElement("div", { style: { flex: 1 } }),
      /* @__PURE__ */ React.createElement("button", { className: "btn btn-ghost btn-sm", onClick: () => setImportData(null) }, "\u30AD\u30E3\u30F3\u30BB\u30EB"),
      /* @__PURE__ */ React.createElement("button", { className: "btn btn-sm btn-primary", onClick: () => applyImport(false), disabled: selectedImportGroups.length === 0, title: selectedImportGroups.length ? "\u8868\u793A\u4E2D\u306E\u9069\u7528\u7BC4\u56F2\u3092\u73FE\u5728\u306E\u4F5C\u696D\u72B6\u614B\u3078\u8AAD\u307F\u8FBC\u307F\u307E\u3059" : "\u8AAD\u307F\u8FBC\u3080\u9805\u76EE\u3092\u4E00\u3064\u4EE5\u4E0A\u9078\u629E\u3057\u3066\u304F\u3060\u3055\u3044" }, "\u9078\u629E\u9805\u76EE\u3092\u8AAD\u307F\u8FBC\u3080")
    )
  )));
};
window.App = App;
