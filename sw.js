/* ---------------------------------------------------------------------------
   LIMBUS BUILD TERMINAL Service Worker — B-type production UI rollout 2026-10-29（リポジトリ直下に置くこと。位置が scope になる）

   役割: 再訪時にアセットをネットワークから読まずに済ませる。オフラインでも起動可。

   なぜ cache-first が安全か
   ---------------------------------------------------------------------------
   ?v= はファイル内容のハッシュ（tools/sync-asset-versions.mjs が同期）。
   内容が変われば URL が変わるため、ある URL のレスポンスが後から変わることはない。
   したがって versioned アセットは cache-first で固定してよい。

   ページ本体（index.html / share.html）だけは URL が固定で内容が変わるので
   network-first。オンラインなら常に最新、オフラインはキャッシュへ落ちる。

   更新の流れ
   ---------------------------------------------------------------------------
   アセットが変わると GENERATED ブロックの CACHE_NAME が変わる
   → install で新しいリストを precache → activate で旧 CACHE_NAME を削除。
   ブラウザの SW 更新チェックは index.html 側の reg.update() が発火させる。
--------------------------------------------------------------------------- */
"use strict";

/* ==== GENERATED (tools/sync-asset-versions.mjs) ==== */
const CACHE_NAME = "lbt-61395c6e";
const PRECACHE_URLS = [
  "index.html",
  "share.html",
  "mobile-preview.html",
  "assets/b-type-ui-parity.css?v=eafe7886",
  "assets/b-type-workbench.css?v=e376f9b4",
  "assets/cloud-backup.css?v=51cbaecb",
  "assets/design-system.css?v=7d1a6658",
  "assets/fonts/corporate-logo-bold-subset.woff2?v=b56fa468",
  "assets/fonts/corporate-logo-medium-subset.woff2?v=dbbdb67e",
  "assets/inline-effect-glossary.css?v=f14d3776",
  "assets/items.css?v=1465d658",
  "assets/pawn-image-controls.css?v=90dcd65c",
  "assets/persona-codex.css?v=795d4dea",
  "assets/persona-filter-refinement.css?v=129f7828",
  "assets/sections.css?v=6b30af0e",
  "assets/v52-overlay.css?v=bb012c34",
  "assets/v53-overlay.css?v=21724706",
  "assets/v56-refinements.css?v=207954bb",
  "assets/v65r29-draft-import.css?v=ab5c4fe7",
  "assets/v65r43-ego-readability.css?v=563284f8",
  "assets/v65r44-ego-quick-detail.css?v=1bb6dfa1",
  "assets/v65r47-ego-card-marks.css?v=aaf12533",
  "assets/v66-accounts.css?v=5c59706e",
  "assets/v67-persona-redesign.css?v=974c5650",
  "assets/v68-interaction-a11y.css?v=84ac6219",
  "assets/v69-mobile-ui-audit.css?v=50d098f5",
  "assets/v70-preview-controls.css?v=ef27f951",
  "assets/v71-unified-visual.css?v=8ee58105",
  "assets/v73-ledger-workbench.css?v=6cae8d48",
  "assets/v74-ledger-multicolumn.css?v=4cc4ad82",
  "assets/v75-ledger-classification.css?v=662f1a50",
  "assets/v76-interaction-audit.css?v=21b36194",
  "assets/workspace.css?v=autosave-diagnostics-20261230-1",
  "data/db.json?v=5427f2a0",
  "data/gacha-theme-packs.json?v=8d4dced2",
  "data/items.json?v=b185394a",
  "data/provenance/persona-origins.json?v=29d99df2",
  "data/special-items.json?v=aaa21cfb",
  "js/App.js?v=autosave-diagnostics-20261230-1",
  "js/DataQuality.js?v=a8365c72",
  "js/InlineEffectGlossary.js?v=394bdc47",
  "js/ItemCodex.js?v=3c394422",
  "js/LivePreview.js?v=69b4d6d2",
  "js/OtherSections.js?v=42f86fa0",
  "js/PersonaCodex.js?v=592eb9b4",
  "js/SkillDeck.js?v=f01e2426",
  "js/accounts-ui.js?v=29f3c7ad",
  "js/cloud-backup.js?v=53f97d93",
  "js/core.js?v=6e4a5ff5",
  "js/discord-log-import.js?v=594fd319",
  "js/ego-slot-forms.js?v=85aa4887",
  "js/gacha-identity.js?v=25e8fdfa",
  "js/gacha-proof.js?v=516f754a",
  "js/gacha-tickets.js?v=e39f33f9",
  "js/gacha.js?v=2ad5856f",
  "js/garasumado-export-import.js?v=66700d44",
  "js/garasumado-import-ui.js?v=79fcb6db",
  "js/garasumado-memo-parse.js?v=ca90da72",
  "js/garasumado-roster-import.js?v=3925c3a4",
  "js/generator.js?v=1b2a00a9",
  "js/icon-cropper.js?v=20900dc8",
  "js/ledger-import-reconcile.js?v=cd2638b5",
  "js/ledger-provenance.js?v=564bc607",
  "js/name-fuzzy.js?v=d3eb29a1",
  "js/persona-draft-import.js?v=9159065c",
  "js/persona-inventory-audit.js?v=4e2ed017",
  "js/result-log-parser.js?v=e1bc2df5",
  "js/result-text-import.js?v=dc80c16c",
  "js/roster-resolver.js?v=bb84f9f2",
  "js/share-link.js?v=02313bf8",
  "js/share-viewer.js?v=e7677c97",
  "js/state.js?v=autosave-diagnostics-20261230-1",
  "js/ui.js?v=cec73d70",
  "vendor/react-dom.min.js?v=35f4f974",
  "vendor/react.min.js?v=d949f1c3",
];
/* ==== /GENERATED ==== */
const PAGE_FILES = ["index.html", "share.html", "mobile-preview.html"];
/* Cache Storage is shared by every application on the same origin, even when a
   Service Worker has a narrower path scope. Identify this app's old caches by
   their own page URLs rather than deleting every cache on the origin. */
const APP_PAGE_URLS = new Set(PAGE_FILES.map((file) => new URL(file, self.location).href));

async function isOwnAppCache(cacheName) {
  try {
    const cache = await caches.open(cacheName);
    const requests = await cache.keys();
    return requests.some((request) => APP_PAGE_URLS.has(new URL(request.url).href));
  } catch (_) {
    // If ownership cannot be confirmed, preserve the cache rather than risk data loss.
    return false;
  }
}
const OPTIONAL_PRECACHE_URLS = new Set(PRECACHE_URLS.filter((url) => url === "mobile-preview.html" || url.startsWith("assets/fonts/")));
const REQUIRED_PRECACHE_URLS = PRECACHE_URLS.filter((url) => !OPTIONAL_PRECACHE_URLS.has(url));
const PRECACHE_ABS = new Set(PRECACHE_URLS.map((u) => new URL(u, self.location).href));

function isPageUrl(url) {
  return url.pathname.endsWith("/") || PAGE_FILES.some((f) => url.pathname.endsWith("/" + f));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      /* アプリ本体・DB・必須CSS/JSは全件キャッシュできる場合だけ更新する。
         必須資産の失敗で install を reject すれば、旧SWと旧キャッシュが残る。
         プレビュー専用ページとフォントだけは任意資産として失敗を許容する。 */
      await Promise.all(REQUIRED_PRECACHE_URLS.map((u) => cache.add(u)));
      await Promise.allSettled([...OPTIONAL_PRECACHE_URLS].map((u) => cache.add(u)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const staleOwnCaches = (await Promise.all(keys
        .filter((key) => key !== CACHE_NAME)
        .map(async (key) => await isOwnAppCache(key) ? key : null)))
        .filter(Boolean);
      await Promise.all(staleOwnCaches.map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstPage(request, url) {
  try {
    const response = await fetch(request);
    if (response.ok && isPageUrl(url)) {
      const cache = await caches.open(CACHE_NAME);
      /* ?cb= 等のクエリは計測・デバッグ用。素の URL をキャッシュキーに
         しておかないと、クエリ違いでキャッシュが増殖する。 */
      cache.put(new Request(url.origin + url.pathname), response.clone());
    }
    return response;
  } catch (error) {
    const cached =
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.match(new URL("index.html", self.location).href));
    if (cached) return cached;
    throw error;
  }
}

async function networkFirstData(request) {
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request, url));
    return;
  }

  if (PRECACHE_ABS.has(url.href)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirstData(request));
});
