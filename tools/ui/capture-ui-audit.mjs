#!/usr/bin/env node
/* UI interaction audit: real rendered screens, panels, menus, dialogs, hover/focus states. */
/* Import panel checks follow the shared scroll/focus behavior in OtherSections.js. */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.resolve(ROOT, "artifacts/ui-audit-screenshots");
const HOST = "127.0.0.1";
const PORT = 4174;
const MIME = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8", ".json":"application/json; charset=utf-8", ".svg":"image/svg+xml", ".png":"image/png", ".webp":"image/webp", ".txt":"text/plain; charset=utf-8", ".woff2":"font/woff2" };
const audit = { generatedAt: new Date().toISOString(), screenshots: [], failures: [], consoleErrors: [], httpErrors: [], pageErrors: [], layoutWarnings: [], interactions: [], accessibilityScans: [], accessibilityErrors: [] };
let page;
let view = "unknown";

function log(s) { console.log("[ui-audit] " + s); }
function slug(s) { return String(s).trim().replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "screen"; }
function makeServer() {
  return http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url || "/", "http://" + HOST).pathname); }
    catch { res.writeHead(400).end("Bad request"); return; }
    if (p === "/") p = "/index.html";
    const f = path.resolve(ROOT, "." + p);
    if (f !== ROOT && !f.startsWith(ROOT + path.sep)) { res.writeHead(403).end("Forbidden"); return; }
    fs.stat(f, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404).end("Not found"); return; }
      res.writeHead(200, { "content-type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      fs.createReadStream(f).pipe(res);
    });
  });
}
async function visible(loc) {
  try {
    return (await loc.count()) > 0 && await loc.first().isVisible() && await loc.first().evaluate((el) => {
      for (let node = el; node instanceof Element; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.03 || node.getAttribute("aria-hidden") === "true") return false;
      }
      return true;
    });
  } catch { return false; }
}
async function collapsePreviewIfOpen() {
  const panel=page.locator(".preview.is-open").first();
  if(!(await visible(panel))) return false;
  const width=page.viewportSize()?.width||1440;
  const toggle=page.locator(width<=640?".preview-mobile-toggle":"#lbt-preview-edge-toggle").first();
  if(!(await visible(toggle))) throw new Error("プレビューを閉じる操作が見つかりません");
  await click(toggle);
  await page.waitForFunction(()=>!document.querySelector(".preview.is-open"),null,{timeout:5000});
  return true;
}
async function click(loc) {
  if (!(await visible(loc))) throw new Error("target is not visible: " + String(loc));
  const target = loc.first();
  /* 固定ボトムナビがある端末では、要素の一部が見えていても中心点がナビの
     下へ残ることがある。nearest ではなく中央へ寄せ、実際に押せる位置で検証する。 */
  await target.evaluate((el) => el.scrollIntoView({
    block: "center", inline: "nearest", behavior: "instant"
  }));
  await page.waitForTimeout(60);
  const hit = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(innerWidth - 1, r.left + r.width / 2));
    const y = Math.max(0, Math.min(innerHeight - 1, r.top + r.height / 2));
    const at = document.elementFromPoint(x, y);
    const style = getComputedStyle(el);
    return {
      disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
      pointerEvents: style.pointerEvents,
      center: { x, y },
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      hitTarget: at ? {
        tag: at.tagName,
        className: typeof at.className === "string" ? at.className : "",
        label: at.getAttribute("aria-label") || (at.innerText || "").trim().slice(0, 48)
      } : null,
      centerReachable: !!at && (at === el || el.contains(at))
    };
  });
  if (hit.disabled || hit.pointerEvents === "none" || !hit.centerReachable) {
    throw new Error("操作対象の中心点がクリック可能ではありません: " + JSON.stringify(hit));
  }
  /* hasTouch:true のスマートフォン検証では mouse.click ではなく実タップ経路を通す。
     これにより touch/pointer の発火と hover 前提でない操作を検証できる。 */
  if (view.startsWith("mobile")) await target.tap({ timeout: 4000 });
  else await target.click({ timeout: 4000 });
  await page.waitForTimeout(250);
}
function mainNavigation() {
  return page.locator((page.viewportSize()?.width || 1440) <= 640
    ? ".btype-mobile-bottom-nav button"
    : ".rail-item");
}
async function restoreAuditAccountAfterReload() {
  /* Every full page load returns to SINNER SELECT, even when an active account
     was previously selected. Re-select the disposable fixture before expecting
     the workbench rail or mobile bottom navigation to exist. */
  await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {});
  const gate = page.locator(".acct-gate:visible").first();
  if (await visible(gate)) {
    const accountCard = gate.locator(".acct-card--gate")
      .filter({ hasText: "UI監査用キャラクター" }).first();
    const hit = accountCard.locator(".acct-card-hit").first();
    await hit.waitFor({ state: "visible", timeout: 15000 });
    await click(hit);
    await gate.waitFor({ state: "hidden", timeout: 12000 });
  }
  const viewportWidth = page.viewportSize()?.width || 1440;
  const navSelector = viewportWidth <= 640
    ? ".btype-mobile-bottom-nav:visible button:visible"
    : ".rail:visible .rail-item:visible";
  await page.locator(navSelector).first().waitFor({ state: "visible", timeout: 15000 });
  const activeId = await page.evaluate(() => window.LBT_accounts?.getActiveId?.() || null);
  if (!activeId) throw new Error("再読込後に監査用アカウントが選択されていません");
}

async function go(label) {
  /* Previous audit scenarios can leave a full-screen drawer or sheet open.
     Close it before resolving navigation controls; otherwise the underlying rail
     is obscured/inert and all of its items appear unavailable to Playwright. */
  await closeOverlay();
  const viewportWidth = page.viewportSize()?.width || 1440;
  if (viewportWidth <= 640) {
    /* Select only visible nodes before waiting; a hidden duplicate can appear first
       in the DOM and make waitFor() on the unfiltered selector time out forever. */
    const nav = page.locator(".btype-mobile-bottom-nav:visible").first();
    await nav.waitFor({state:"visible",timeout:8000});
    const directLabels = {
      "ホーム": "ホーム", "ビルド": "ビルド", "記録": "記録", "記録・所持品": "記録",
      "データ取り込み": "取込", "取込": "取込"
    };
    if (directLabels[label]) {
      const direct = nav.getByRole("button", { name: directLabels[label], exact: true });
      if (await visible(direct)) return click(direct);
    }
    const utilityLabels = {
      "ショップ": "ショップ", "設定": "詳細設定",
      "詳細設定": "詳細設定", "使い方": "使い方"
    };
    const utilityLabel = utilityLabels[label];
    if (utilityLabel) {
      const other = nav.getByRole("button", { name: "その他", exact: true });
      if (await visible(other)) await click(other);
      const target = page.locator(".utility-section-grid:visible").getByRole("button", { name: utilityLabel, exact: true });
      return click(target);
    }
  }
  /* Like the mobile case, wait on the visible locator itself, not the first DOM
     match. Hidden duplicate rails are legitimate in responsive/transition layouts. */
  const rail = page.locator(".rail:visible").first();
  await rail.waitFor({state:"visible",timeout:8000});
  const liveRailItems = rail.locator(".rail-item:visible");
  let loc = liveRailItems.filter({ hasText: label }).first();
  if (await visible(loc)) return click(loc);
  loc = page.locator("button[title='" + label + "']:visible").first();
  if (await visible(loc)) return click(loc);
  const available = await liveRailItems.evaluateAll((items) => items.map((item) => ({
    title: item.getAttribute("title") || "",
    label: (item.innerText || "").trim().replace(/\s+/g, " ")
  })));
  const state = await page.evaluate(() => ({
    readyState: document.readyState,
    url: location.href,
    activeDialogs: document.querySelectorAll('[role="dialog"]:not([aria-hidden="true"]), [aria-modal="true"]:not([aria-hidden="true"])').length,
    mainText: (document.querySelector("#main-content")?.innerText || "").slice(0, 350)
  }));
  throw new Error("表示中のナビゲーション項目が見つかりません: " + label + " / available=" + JSON.stringify(available) + " / state=" + JSON.stringify(state));
}
async function closeOverlay() {
  // Always choose an actually visible dismissal control. Calling visible() on a
  // locator ending in .last() is unsafe because visible() internally inspects
  // locator.first(), which may be a hidden duplicate elsewhere in the DOM.
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(120);
  for (let attempt = 0; attempt < 6; attempt++) {
    const visibleLabel = page.locator(
      'button[aria-label*="閉じる"]:visible, button[title*="閉じる"]:visible, button[aria-label*="close" i]:visible, button[title*="close" i]:visible'
    ).last();
    const visibleGlyph = page.locator("button:visible").filter({ hasText: /^\\s*[×✕✖]\\s*$/ }).last();
    let target = (await visibleLabel.count()) ? visibleLabel : ((await visibleGlyph.count()) ? visibleGlyph : null);

    if (!target) {
      const shell = page.locator(
        '[role="dialog"]:visible, [aria-modal="true"]:visible, .share-modal-backdrop:visible, .acct-overlay:visible, .utility-sheet-backdrop:visible, .cp-overlay:visible'
      ).last();
      if (await shell.count()) {
        const buttons = shell.locator("button:visible");
        const n = await buttons.count();
        for (let j = n - 1; j >= 0; j--) {
          const button = buttons.nth(j);
          const meta = await button.evaluate((el) => ({
            text: (el.innerText || "").trim(),
            aria: el.getAttribute("aria-label") || "",
            title: el.getAttribute("title") || "",
            rect: (() => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()
          }));
          const viewportWidth = page.viewportSize()?.width || 1440;
          if (/閉じる|close|^[×✕✖]$/i.test(meta.aria + " " + meta.title + " " + meta.text)
              || (meta.rect.x > viewportWidth * 0.65 && meta.rect.y < 180 && meta.rect.w < 80 && meta.rect.h < 80)) {
            target = button;
            break;
          }
        }
      }
    }
    if (!target) break;
    if (view.startsWith("mobile")) await target.tap({ timeout: 2500 }).catch(() => {});
    else await target.click({ timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(220);
  }
  const remaining = await page.locator(
    '.ledger-classification-overlay:visible, .acct-overlay:visible, .utility-sheet-backdrop:visible, .share-modal-backdrop:visible'
  ).count();
  if (remaining) throw new Error("閉じる操作後も操作を遮るオーバーレイが残っています: " + remaining);
}
async function readMetrics() {
  return page.evaluate(() => {
    const isVisible = (e) => {
      let node = e;
      while (node instanceof Element) {
        const s = getComputedStyle(node);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.03 || node.getAttribute("aria-hidden") === "true") return false;
        node = node.parentElement;
      }
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const rect = (e) => { const r=e.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)}; };
    const dialogs = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"],.share-modal-backdrop,.acct-overlay,.utility-sheet-backdrop,.cp-overlay')].filter(isVisible).map(e=>({className:typeof e.className==="string"?e.className:"",label:e.getAttribute("aria-label")||e.getAttribute("aria-labelledby")||(e.innerText||"").trim().slice(0,55),rect:rect(e)}));
    const smallTargets=[...document.querySelectorAll("button,[role=button],input,select,textarea,a[href]")].filter(isVisible).map(e=>({label:(e.getAttribute("aria-label")||e.innerText||e.getAttribute("title")||e.getAttribute("placeholder")||"").trim().replace(/\s+/g," ").slice(0,32),rect:rect(e)})).filter(x=>x.rect.width<40||x.rect.height<40).slice(0,40);
    /* Controls whose purpose depends on a reliable tap are audited separately
       from decorative links and native checkbox glyphs. Only visible targets
       inside the current viewport are considered; the 40px rule applies to phones. */
    const touchTargetSelector = [
      ".topbar-search", ".topbar-balance", ".preview-mobile-toggle", ".acct-close", ".import-router-close",
      "button.btn-sm", "button.btn", "button.secondary", "button[type=\"submit\"]", ".share-private-notes-clear", ".btype-back-link", ".btype-record-hub .btype-page-heading > .record-import-launch",
      ".piece-art-actions > button", ".piece-tab", ".piece-preview-tab",
      ".acct-gate-edit-btn", ".acct-upload-btn", ".pw-listbar-toggle",
      ".lbt-glossary-term", ".lbt-glossary-popover-close", "button.rm", ".es-kw-add",
      'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"])',
      "select", "textarea",
      ".acct-card-actions .acct-icon-btn", ".spp-slot .rm", ".record-import-launch", ".p-fav",
      ".utility-sheet-close", ".detail-dialog-close", ".ego-quick-close",
      ".persona-draft-dialog button.btn-icon", "button.btn-icon", ".es-kw-rm",
      ".ledger-reward-item-chip button", ".reorder-btn", ".ledger-row-move-action",
      ".ledger-row-release", ".ledger-row-trash", ".ledger-card-edit-btn",
      ".ledger-card-edit-save", ".ledger-card-edit-cancel", ".ledger-card-move-target",
      ".ledger-queue-move-target", ".ledger-result-object-actions > summary",
      ".ledger-persona-audit-disclosure > summary",
      ".ledger-result-entry-body details > summary",
      ".ledger-result-details > summary",
      ".ledger-import-notes > summary",
      ".ledger-held-result > summary",
      ".ledger-history-editor-disclosure > summary",
      ".ledger-result-reward-disclosure > summary",
      ".pv-ccfolia-preview .pv-token-mode-switch > button",
      "button.chip.is-sm",
      '.build-tabs .segmented[role="tablist"][aria-label="ビルドセクション"] > button',
      'button[aria-label*="閉じる"]'
    ].join(",");
    const touchTargetViolations = innerWidth <= 640
      ? [...document.querySelectorAll(touchTargetSelector)].filter(isVisible).map(e => {
          const r = e.getBoundingClientRect();
          return {
            label: (e.getAttribute("aria-label") || e.innerText || e.getAttribute("title") || e.className || e.id || "").trim().replace(/\s+/g," ").slice(0,64),
            tag: e.tagName.toLowerCase(),
            className: typeof e.className === "string" ? e.className : "",
            width: r.width,
            height: r.height,
            rect: rect(e)
          };
        }).filter(item => item.rect.x < innerWidth && item.rect.y < innerHeight
          && item.rect.x + item.rect.width > 0 && item.rect.y + item.rect.height > 0
          && (item.width < 40 || item.height < 40))
      : [];

    /* 既知セレクターだけでは新しい操作部品を見落とすため、画面内にある全操作要素を
       補助計測する。これは初回は診断専用で、見た目上の小型チップ等を誤ってCI失敗にしない。 */
    const smallActionableTargets = [...document.querySelectorAll(
      'button,[role="button"],a[href],input:not([type="checkbox"]):not([type="radio"]),select,textarea,summary'
    )].filter(isVisible).map(e => {
      const r = e.getBoundingClientRect();
      return {
        label: (e.getAttribute("aria-label") || e.innerText || e.getAttribute("title") || e.getAttribute("placeholder") || "").trim().replace(/\s+/g," ").slice(0,64),
        tag: e.tagName.toLowerCase(),
        type: e.getAttribute("type") || "",
        className: typeof e.className === "string" ? e.className : "",
        width: r.width,
        height: r.height,
        rect: rect(e)
      };
    }).filter(item => item.rect.x < innerWidth && item.rect.y < innerHeight
      && item.rect.x + item.width > 0 && item.rect.y + item.height > 0
      && (item.width < 40 || item.height < 40)).slice(0, 100);
    const horizontalScrollers=[...document.querySelectorAll("body *")].filter(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>80&&r.height>20&&e.scrollWidth>e.clientWidth+12&&["auto","scroll","hidden"].includes(s.overflowX);}).slice(0,24).map(e=>({tag:e.tagName,className:typeof e.className==="string"?e.className:"",label:(e.getAttribute("aria-label")||e.innerText||"").trim().replace(/\s+/g," ").slice(0,42),clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,overflowX:getComputedStyle(e).overflowX,rect:rect(e)}));
    const layoutElements=[...document.querySelectorAll("#lbt-preview-edge-toggle,.preview,.preview-reopen,.preview-close,.preview-edge-toggle,.preview-actions,.preview-hint,.preview-tabs,.focus,.rail,.section-title-row,.section-title,.build-tabs,.baseinfo-workspace,.piece-hero-grid,.build-params-shell,.build-params-tabs,.basic-ccfolia-preview,.basic-preview-mode-tabs,.basic-preview-panel,.record-tabbar")].filter(isVisible).map(e=>{const s=getComputedStyle(e);return {tag:e.tagName,id:e.id||"",className:typeof e.className==="string"?e.className:"",text:(e.innerText||"").trim().replace(/\s+/g," ").slice(0,48),rect:rect(e),style:{position:s.position,display:s.display,top:s.top,right:s.right,bottom:s.bottom,width:s.width,height:s.height,writingMode:s.writingMode,opacity:s.opacity,zIndex:s.zIndex,pointerEvents:s.pointerEvents}};});
    const buildTablistMetrics = (() => {
      const element = document.querySelector('.build-tabs .btype-build-tablist[role="tablist"][aria-label="ビルドセクション"]');
      if (!element || !isVisible(element)) return null;
      const style = getComputedStyle(element);
      const buttons = [...element.querySelectorAll(':scope > button[role="tab"]')].filter(isVisible);
      const buttonRects = buttons.map(button => {
        const r = button.getBoundingClientRect();
        return {x:r.x,y:r.y,width:r.width,height:r.height};
      });
      const rows = [...new Set(buttonRects.map(r => Math.round(r.y)))];
      return {
        display: style.display,
        gridTemplateColumns: style.gridTemplateColumns,
        gridColumnCount: style.gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length,
        overflowX: style.overflowX,
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        buttonCount: buttons.length,
        rowCount: rows.length,
        buttonsBelowMinimum: buttonRects.filter(r => r.width < 40 || r.height < 40).length,
        buttonsOutsideList: buttonRects.filter(r => r.x < element.getBoundingClientRect().x - 1
          || r.x + r.width > element.getBoundingClientRect().right + 1).length
      };
    })();
    return {viewport:{width:innerWidth,height:innerHeight},document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,horizontalScrollers,layoutElements,dialogs,smallTargets,smallActionableTargets,touchTargetViolations,buildTablistMetrics,activeElement:document.activeElement?{tag:document.activeElement.tagName,aria:document.activeElement.getAttribute("aria-label"),text:(document.activeElement.innerText||"").trim().slice(0,40)}:null};
  });
}
async function snap(name, note) {
  /* A success toast is transient (1.8s) but can cover the form on a phone.
     Wait for it to leave before taking the visual evidence. */
  await page.locator(".toast.is-show").waitFor({ state: "hidden", timeout: 2600 }).catch(() => {});
  await page.waitForTimeout(180);
  await page.evaluate(async()=>{ if(document.fonts&&document.fonts.ready) await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,700))]); });
  const base=view+"-"+String(audit.screenshots.length+1).padStart(3,"0")+"-"+slug(name);
  const file=path.join(OUT,base+".png");
  await page.screenshot({path:file,animations:"disabled"});
  const m=await readMetrics();
  /* Dialog and sheet states are part of the real interaction surface. Run axe only
     when a modal is visible to keep the 400+ screenshot pass practical, while
     recording the exact dialog state and viewport for follow-up. */
  if ((m.dialogs || []).length && page) {
    try {
      const result = await page.evaluate(async () => {
        if (!window.axe) throw new Error("axe-coreが初期化されていません。ダイアログ状態の診断を省略できません");
        const r = await window.axe.run(document, { resultTypes: ["violations"] });
        return {
          unavailable: false,
          violations: r.violations.map(v => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.map(n => ({
              target: n.target.join(" "),
              html: n.html.slice(0, 220),
              summary: (n.failureSummary || "").slice(0, 260)
            }))
          }))
        };
      });
      audit.accessibilityScans.push({
        screen: base,
        viewport: m.viewport,
        dialogs: m.dialogs,
        ...result
      });
    } catch (error) {
      audit.accessibilityErrors.push({ screen: base, error: String(error?.message || error).slice(0, 220) });
    }
  }
  audit.screenshots.push({name:base,note:note||"",file:path.relative(ROOT,file),metrics:m});
  if(m.horizontalOverflow) audit.layoutWarnings.push({name:base,type:"document-horizontal-overflow",viewport:m.viewport,document:m.document});
  const clippedTopbar=(m.horizontalScrollers||[]).find((item)=>item.className.split(" ").includes("topbar")&&item.overflowX==="hidden");
  if(m.viewport.width<=360&&clippedTopbar) audit.layoutWarnings.push({name:base,type:"topbar-content-clipped",viewport:m.viewport,container:clippedTopbar});
  if (m.viewport.width <= 640 && (m.touchTargetViolations || []).length) {
    audit.layoutWarnings.push({
      name: base,
      type: "touch-target-too-small",
      minimum: "40x40 CSS px",
      targets: m.touchTargetViolations
    });
  }
  // Desktop preview must be wide enough to read the CCFOLIA sheet/JSON without forcing a narrow column.
  if (m.viewport.width >= 1100) {
    const preview = (m.layoutElements || []).find((item) => item.className.split(/\s+/).includes("preview"));
    if (preview && preview.rect.width < 320) audit.layoutWarnings.push({name:base,type:"preview-panel-too-narrow",viewport:m.viewport,previewRect:preview.rect,minimumWidth:320});
  }
  // Unified Workbench v4 keeps the portrait + identity controls in the hero grid,
  // then places the ST / label / output formatting panel beneath that hero.
  if ((m.layoutElements || []).some((item) => item.className.split(/\s+/).includes("basic-ccfolia-preview"))) {
    const hero = (m.layoutElements || []).find((item) => item.className.split(/\s+/).includes("piece-hero-grid"));
    const params = (m.layoutElements || []).find((item) => item.className.split(/\s+/).includes("build-params-shell"));
    if (hero && params && params.rect.y < hero.rect.y + hero.rect.height - 2) {
      audit.layoutWarnings.push({name:base,type:"basic-format-panel-overlaps-v4-hero",heroRect:hero.rect,paramsRect:params.rect});
    }
  }
  if (m.viewport.width <= 640 && m.buildTablistMetrics) {
    const nav = m.buildTablistMetrics;
    if (nav.buttonCount !== 9 || nav.display !== "grid" || nav.gridColumnCount !== 5 || nav.rowCount !== 2
        || nav.scrollWidth > nav.clientWidth + 2 || nav.buttonsBelowMinimum > 0 || nav.buttonsOutsideList > 0) {
      audit.layoutWarnings.push({
        name: base,
        type: "build-tab-grid-not-reflowed",
        expected: "all nine build destinations directly visible in a five-column, two-row grid with 40px targets",
        actual: nav
      });
    }
  }
  if (m.viewport.width <= 640) {
    const toggle = (m.layoutElements || []).find((item) => item.id === "lbt-preview-edge-toggle");
    if (toggle) {
      for (const target of (m.layoutElements || []).filter((item) => ["section-title-row","section-title","build-tabs","record-tabbar"].includes(item.className))) {
        const a = toggle.rect, b = target.rect;
        const overlapX = Math.max(0, Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x));
        const overlapY = Math.max(0, Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
        if (overlapX > 4 && overlapY > 4) audit.layoutWarnings.push({name:base,type:"preview-toggle-overlaps-header",target:target.className,overlap:{width:overlapX,height:overlapY},toggle:a,targetRect:b});
      }
    }
  }
  if(view==="mobile") {
    const previewControls=(m.layoutElements||[]).filter(e=>e.id==="lbt-preview-edge-toggle" || e.className.split(/\s+/).includes("preview-reopen") || e.className.split(/\s+/).includes("preview-close"));
    if(previewControls.length>1) audit.layoutWarnings.push({name:base,type:"duplicate-preview-controls",controls:previewControls});
    for(const element of (m.layoutElements||[]).filter(e=>e.id==="lbt-preview-edge-toggle" || e.className.split(/\s+/).includes("preview-edge-toggle"))) {
      if(element.rect.y < 220) audit.layoutWarnings.push({name:base,type:"preview-toggle-overlaps-header",rect:element.rect,style:element.style});
      if(element.className.split(/\s+/).includes("is-open")) {
        for(const target of (m.layoutElements||[]).filter(e=>["preview-actions","preview-hint","preview-tabs"].includes(e.className))) {
          const a=element.rect,b=target.rect;
          const overlapX=Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x));
          const overlapY=Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
          if(overlapX>4 && overlapY>4) audit.layoutWarnings.push({name:base,type:"preview-toggle-overlaps-panel-controls",target:target.className,overlap:{width:overlapX,height:overlapY},toggle:a,targetRect:b});
        }
      }
      const open=element.className.split(/\s+/).includes("is-open");
      const owner=open
        ? (m.layoutElements||[]).find(e=>e.className.split(/\s+/).includes("preview") && e.className.split(/\s+/).includes("is-open"))
        : (m.layoutElements||[]).find(e=>e.className==="focus");
      if(owner && owner.rect.y+owner.rect.height>element.rect.y-4) {
        audit.layoutWarnings.push({name:base,type:"preview-toggle-overlaps-content-dock",owner:owner.className,ownerRect:owner.rect,toggle:element.rect});
      }
    }
  }
  log("captured "+base);
}
async function attempt(name, fn) {
  try { await fn(); audit.interactions.push({name,status:"captured"}); }
  catch(e) { const err=String(e&&e.message||e).slice(0,900); audit.failures.push({name,error:err}); audit.interactions.push({name,status:"failed",error:err}); log("skip "+name+": "+err); }
}
async function seed() {
  return page.evaluate(() => {
    const A = window.LBT_accounts;
    const DB = window.DB || {};
    if (!A || !A.getActiveId || !A.getActiveId()) return { ok: false, reason: "no active account" };
    const normal = Array.isArray(DB.normal_personas) ? DB.normal_personas : [];
    const special = Array.isArray(DB.tokui_personas) ? DB.tokui_personas : [];
    const all = [
      ...normal.map((p) => ({ p, mode: "n" })),
      ...special.map((p) => ({ p, mode: "t" }))
    ];
    const chosen = all.find(({ p }) => (p.unique_buffs || []).length > 0) || all[0];
    if (!chosen) return { ok: false, reason: "no persona in DB" };
    const p = chosen.p;
    const mode = chosen.mode;
    const now = Date.now();

    const normalizedSkills = (source, prefix) => (Array.isArray(source) ? source : []).map((skill, i) => ({
      ...skill,
      id: skill.id || (prefix + "-skill-" + (i + 1)),
      rank: skill.rank || ("スキル" + i),
      dice: (Array.isArray(skill.dice) ? skill.dice : []).map((die) => ({
        ...die, roll: die.roll || "", d: die.d ?? "", plus: !!die.plus, effect: die.effect || ""
      }))
    }));

    // Use real DB personas as fixture data, not empty placeholder cards. Keep both
    // normal and special identities so sync/original filters and long lists are visible.
    const sameModeCandidates = [chosen, ...all.filter(({ p: candidate, mode: candidateMode }) =>
      candidateMode === mode && String(candidate.no) !== String(p.no)
    )];
    const otherModeCandidates = all.filter(({ mode: candidateMode }) => candidateMode !== mode);
    /* 最大20件の所持人格を実表示で検証する。通常／特異が混在するよう17+3件を用意。 */
    const rosterCandidates = [...sameModeCandidates.slice(0, 17), ...otherModeCandidates.slice(0, 3)];
    const seenPersonas = new Set();
    const rosterPersonas = rosterCandidates.filter(({ p: candidate, mode: candidateMode }) => {
      const key = candidateMode + ":" + candidate.no;
      if (seenPersonas.has(key)) return false;
      seenPersonas.add(key);
      return true;
    }).slice(0, 20).map(({ p: candidate, mode: candidateMode }, index) => ({
      uid: "ui-audit-persona-" + candidateMode + "-" + candidate.no,
      mode: candidateMode,
      no: candidate.no,
      displayName: candidate.name,
      syncRank: index === 0 ? "000" : index % 2 ? "00" : "0",
      syncMax: index === 0,
      skills: normalizedSkills(candidate.skills, "ui-audit-" + candidateMode + "-" + candidate.no),
      pas: {
        name: candidate.passive_name || "",
        cond: candidate.passive_cond || "",
        always: candidate.passive_always || "",
        effect: candidate.passive_effect || "",
        quick: ""
      },
      pas2: null,
      pas2Enabled: false,
      support: null,
      spirit: null,
      enhancer: null,
      build: null
    }));

    if (rosterPersonas.length !== 20 || new Set(rosterPersonas.map((entry) => entry.mode)).size !== 2) {
      return { ok: false, reason: "20件の所持人格（通常・特異の両方）を用意できませんでした", rosterPersonas: rosterPersonas.length };
    }

    /* Keep one non-equipped persona as a deliberately edited sync fixture. This exercises
       the same roster resolver and detail card used after account sync/import: old roster
       displayName, newer saved build name, changed attributes, passive, skills and buffs. */
    const syncedPersonaFixture = (() => {
      const entry = rosterPersonas.find((candidate) => candidate.mode === mode && String(candidate.no) !== String(p.no));
      if (!entry) return null;
      const source = (entry.mode === "t" ? special : normal).find((candidate) => String(candidate.no) === String(entry.no));
      if (!source) return null;
      const latestName = "同期UI監査・最新名称";
      const passiveName = "同期UI監査パッシブ";
      const skillName = "同期UI監査スキル";
      const uniqueName = "同期UI監査固有バフ";
      const pas = {
        name: passiveName, cond: "憤怒x2", always: "戦闘開始時、保護1を得る",
        effect: "マッチ勝利時、出血1を付与", quick: ""
      };
      const skills = normalizedSkills(source.skills, "ui-audit-synced-" + entry.no).slice(0, 2).map((skill, index) => ({
        ...skill,
        name: skillName + (index + 1),
        effect: "同期編集済みの効果 " + (index + 1)
      }));
      if (!skills.length) skills.push({
        rank: "スキル0", name: skillName + "1", type: "斬撃", sin: "憤怒",
        effect: "同期編集済みの効果 1", dice: [{ roll: "2d8", effect: "命中時" }]
      });
      const personaSrc = {
        ...source,
        name: latestName,
        hp: 222, san: 65, speed: "1d5+2", bullets: "3",
        res_slash: "耐性", res_pierce: "普通", res_blunt: "弱点",
        passive_name: passiveName, passive_cond: pas.cond,
        passive_always: pas.always, passive_effect: pas.effect,
        keywords: ["同期UI監査キーワード"]
      };
      entry.displayName = "同期UI監査・旧表示名";
      entry.updatedAt = now - 2000;
      entry.syncRank = "00";
      entry.syncMax = true;
      entry.build = {
        savedAt: now,
        personaSrc,
        hp: "222", san: "65", speed: "1d5+2", bullets: "3",
        resS: "耐性", resP: "普通", resB: "弱点",
        pas, skills,
        uniqueBuffs: [{ name: uniqueName, type: "バフ", initial: 1, max: 4, desc: "同期で保存された固有バフ", place: "status" }],
        extraPassives: [{ name: "同期UI監査追加パッシブ", cond: "嫉妬x1", always: "", effect: "同期で保存された追加効果" }]
      };
      return {
        mode: entry.mode, no: entry.no, latestName, oldDisplayName: entry.displayName,
        passiveName, skillNames: skills.map((skill) => skill.name), uniqueName,
        speed: "1d5+2", resSlash: "耐性"
      };
    })();
    if (!syncedPersonaFixture) return { ok: false, reason: "could not prepare a non-equipped synced persona fixture" };

    const ownedRosterKeys = new Set(rosterPersonas.map((entry) => entry.mode + ":" + String(entry.no)));
    const initialCandidate = all.find(({ p: candidate, mode: candidateMode }) => !ownedRosterKeys.has(candidateMode + ":" + String(candidate.no))) || all.find(({ p: candidate }) => String(candidate.no) !== String(p.no)) || chosen;
    const initialCandidateKey = initialCandidate.mode + ":" + String(initialCandidate.p.no);
    const historicalCandidate = all.find(({ p: candidate, mode: candidateMode }) =>
      !ownedRosterKeys.has(candidateMode + ":" + String(candidate.no))
      && candidateMode + ":" + String(candidate.no) !== initialCandidateKey) || initialCandidate;
    const supports = (DB.support_passives || []).slice(0, 6).map((s, i) => ({
      uid: "ui-audit-support-" + (i + 1), name: s.name, cond: s.cond || "", effect: s.effect || "",
      lp: Number(s.lp) || 0, source: s.source || "core", slot: i < 2 ? "normal" : "library",
      equipped: i < 2, resultId: null, addedAt: now, notes: "Playwright QA sample"
    }));
    const deathSupport = (DB.death_passives || [])[0] || null;
    const egos = (DB.egos || []);
    const egoRanks = ["ZAYIN", "TETH", "HE", "WAW", "ALEPH"];
    const egoByRank = egoRanks.map((rank) => egos.find((e) => e.rank === rank)).filter(Boolean);
    const spirits = (DB.spirits || []).slice(0, 4);
    const enhancementCandidates = [
      (DB.special_enhancements || [])[0],
      (DB.normal_enhancements || [])[0],
      (DB.normal_enhancements || [])[1]
    ].filter(Boolean).map((e, i) => ({
      id: "ui-audit-enh-" + (i + 1), name: e.name, group: e.group || e.category || "common",
      category: e.category || "common", effect: e.effect || "", shards: Number(e.shards) || 0
    }));
    const itemCandidates = (DB.items || []).filter((item) =>
      ["heal-bandage", "heal-hp-ampoule", "heal-hp-bullet"].includes(item.id)
    );
    const inventory = itemCandidates.map((item, i) => ({
      uid: "ui-audit-item-" + (i + 1), itemId: item.id, quantity: i === 0 ? 2 : 1,
      memo: i === 0, palette: true, origin: "ui-audit-sample"
    }));

    const next = {
      schemaVersion: 1,
      charName: "UI監査用キャラクター",
      plName: "Playwright QA",
      imgUrls: "",
      shareImageData: "",
      shareImageBlockedReason: "",
      color: "#c8a84b",
      initiative: 12,
      personaMode: mode,
      personaNo: p.no,
      personaSrc: p,
      syncedManual: true,
      hp: p.hp || 100,
      san: p.san || 50,
      speed: p.speed || "1d8",
      bullets: p.bullets || "4",
      resS: p.res_slash || "抵抗",
      resP: p.res_pierce || "普通",
      resB: p.res_blunt || "弱点",
      pas: {
        name: p.passive_name || "",
        cond: p.passive_cond || "",
        always: p.passive_always || "",
        effect: p.passive_effect || "",
        quick: ""
      },
      pas2Enabled: true,
      pas2: {
        name: "UI監査用追加パッシブ",
        cond: "色欲x1 保有",
        always: "戦闘開始時、保護1を得る",
        effect: "マッチ勝利時、出血1を付与"
      },
      uniqueBuffs: (p.unique_buffs || []).map((b, i) => ({
        id: "ui-audit-buff-" + (i + 1),
        name: b.name || ("固有バフ" + (i + 1)),
        type: b.type || "固有バフ",
        initial: b.initial == null ? 1 : b.initial,
        max: b.max == null ? 3 : b.max,
        desc: b.desc || "Playwright QA sample",
        place: b.place || "status"
      })),
      skills: normalizedSkills(p.skills, "ui-audit-active-" + mode + "-" + p.no),
      supports: supports.slice(0, 2).map((s) => ({ ...s, slot: "normal" })),
      deathSupport,
      inventory,
      initialItems: [],
      customItems: [],
      enhancements: enhancementCandidates,
      roster: {
        personas: rosterPersonas,
        supports,
        egos: egoByRank.map((e, i) => ({
          uid: "ui-audit-ego-" + (i + 1), rank: e.rank, no: e.no, name: e.name,
          analyzed: true, analyzeMax: true, notes: "Playwright QA sample"
        })),
        spirits: spirits.map((s, i) => ({ uid: "ui-audit-spirit-" + (i + 1), name: s.name, source: s.source || "core" }))
      },
      egoSlots: Object.fromEntries(egoByRank.slice(0, 3).map((e) => [e.rank, e])),
      spirit: spirits[0]?.name || "",
      spiritMorale: spirits[0]?.morale_effect || "",
      spiritConfuse: spirits[0]?.confuse_effect || "",
      spiritAlways: spirits[0]?.always_effect || "",
      skillLibrary: [],
      favorites: [mode + ":" + p.no],
      historyRecent: [],
      results: [
        {
          id: "res-initial", name: "初期作成", date: "2026-09-01",
          income: { lp: 30, shards: 0, tickets: { persona: 2, ego: 0, choice: 0, pack: {} } },
          initialPersona: { method: "unknown", mode: "", no: "", name: "" },
          personaAcquisitions: [], rewardItems: [],
          note: "Playwright QA 初期人格保存テスト", createdAt: now - 3000, updatedAt: now - 3000
        },
        {
          id: "ui-audit-result-1", name: "UI監査用セッション", date: "2026-10-01",
          income: { lp: 250, shards: 80 }, exchange: { lp: 0, shards: 0 },
          personaAcquisitions: [], rewardItems: [],
          note: "Playwright QA sample record", createdAt: now, updatedAt: now
        }
      ],
      entries: [{
        id: "ui-audit-entry-1", kind: "purchase", name: "包帯",
        cost: { lp: 15, shards: 0 }, resultId: "ui-audit-result-1",
        at: now, note: "Playwright QA sample expense"
      }, {
        id: "ui-audit-entry-initial-ticket", kind: "ticket",
        name: "人格抽出チケット を使用",
        cost: { lp: 0, shards: 0 },
        tickets: { persona: 1, ego: 0, choice: 0, pack: {} },
        resultId: "res-initial", at: now - 1500,
        note: "Playwright QA: explicit initial extraction spend"
      }],
      ui: { codexMode: mode, currentSection: "persona", previewOpen: false, layoutVersion: "b-workbench-v2" }
    };
    const merged = Object.assign({}, A.loadActive() || {}, next);
    const saved = A.saveActive(merged);
    if (!saved) return { ok: false, reason: "could not save the seeded audit account" };
    /* Create a deliberately long account list in this disposable browser context.
       The SINNER SELECT regression must be exercised with multiple cards, not a
       one-account fixture that never overflows the grid. */
    const accountFixtures = [];
    for (let i = 1; i <= 7; i++) {
      const entry = A.create("UI監査サブアカウント " + i, "Playwright QA");
      if (!entry?.id) return { ok: false, reason: "could not create account fixture " + i, accountFixtures };
      accountFixtures.push(entry.id);
    }
    return {
      ok: !!saved,
      persona: p.name,
      accountFixtureCount: accountFixtures.length,
      mode,
      sample: {
        rosterPersonas: rosterPersonas.length,
        rosterModeCounts: { normal: rosterPersonas.filter((entry) => entry.mode === "n").length, special: rosterPersonas.filter((entry) => entry.mode === "t").length },
        skills: next.skills.length,
        supports: supports.length,
        egos: egoByRank.length,
        spirits: spirits.length,
        inventory: inventory.length,
        enhancements: enhancementCandidates.length,
        results: next.results.length,
        entries: next.entries.length,
        syncedPersonaFixture,
        initialPersonaCandidate: { mode: initialCandidate.mode, no: String(initialCandidate.p.no), name: initialCandidate.p.name },
        historicalPersonaCandidate: { mode: historicalCandidate.mode, no: String(historicalCandidate.p.no), name: historicalCandidate.p.name }
      }
    };
  });
}
async function boot() {
  await page.goto("http://"+HOST+":"+PORT+"/",{waitUntil:"domcontentloaded",timeout:30000});
  await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{});
  await page.waitForTimeout(700);
  if(await visible(page.locator(".acct-gate"))) {
    await snap("account-gate-initial","起動時のSINNER SELECT");
    const initialGateLayout=await page.evaluate(()=>{
      const panel=document.querySelector(".acct-gate-panel");
      const grid=panel?.querySelector(".acct-panel-accounts > .acct-grid--gate");
      const panelRect=panel?.getBoundingClientRect();
      const cardCount=grid?.querySelectorAll(".acct-card--gate").length||0;
      return {
        viewportHeight:innerHeight,
        viewportWidth:innerWidth,
        panelTop:panelRect?.top??null,
        panelBottom:panelRect?.bottom??null,
        panelCenterY:panelRect?(panelRect.top+panelRect.bottom)/2:null,
        accountCount:cardCount,
        documentWidth:document.documentElement.scrollWidth
      };
    });
    audit.accountGateInitialLayout=initialGateLayout;
    if(initialGateLayout.accountCount===0 && (initialGateLayout.panelCenterY===null
      || Math.abs(initialGateLayout.panelCenterY-initialGateLayout.viewportHeight/2)>3
      || initialGateLayout.panelTop<0 || initialGateLayout.panelBottom>initialGateLayout.viewportHeight+1
      || initialGateLayout.documentWidth>initialGateLayout.viewportWidth+2)) {
      throw new Error("空のSINNER SELECTがスマホ画面中央に収まっていません: "+JSON.stringify(initialGateLayout));
    }
    const add=page.locator(".acct-card--add").first();
    if(await visible(add)) {
      await click(add);
      await snap("account-create-form","新規キャラクター作成フォーム");
      const name=page.locator(".acct-gate input[placeholder='キャラクター名']").first();
      if(await visible(name)) await name.fill("UI監査用キャラクター");
      const create=page.getByRole("button",{name:"作成して開く",exact:true});
      if(await visible(create)) await click(create);
      await page.locator(".acct-gate").waitFor({ state: "hidden", timeout: 12000 });
      if(!(await visible(mainNavigation().first()))) {
        await snap("account-create-submit-result","作成ボタン押下後、通常画面へ遷移しない場合の診断状態");
        audit.accountCreateDiagnostic=await page.evaluate(()=>{
          const A=window.LBT_accounts;
          return {
            storageAvailable:A?.storageAvailable?.(), accounts:A?.list?.(), activeId:A?.getActiveId?.(),
            gateText:document.querySelector(".acct-gate")?.innerText?.slice(0,1400)||"",
            visibleNotices:[...document.querySelectorAll('[role="alert"],[aria-live="assertive"],.toast,.toast-message')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}).map(e=>(e.innerText||"").trim()).filter(Boolean).slice(0,10),
            nameInput:document.querySelector(".acct-gate input[placeholder='キャラクター名']")?.value||"",
            buttonState:[...document.querySelectorAll(".acct-gate button")].map(b=>({text:(b.innerText||"").trim(),disabled:b.disabled,cls:b.className})).slice(-8)
          };
        });
        throw new Error("SINNER SELECTの新規作成フォームから通常画面へ遷移できません: "+JSON.stringify(audit.accountCreateDiagnostic));
      }
    } else if(await visible(page.locator(".acct-card-hit").first())) await click(page.locator(".acct-card-hit").first());
  }
  await mainNavigation().first().waitFor({state:"visible",timeout:25000});
  /* アカウント初回作成直後の RELOAD_ACCOUNT は state の自動保存を400ms遅延で予約する。
     その保存が終わる前に QA fixture を投入すると、古い初期状態が後から上書きされ、
     高速なPC幅だけ人格・サポート・リザルトが空になる。最初の保存を完了させてから seed する。 */
  await page.waitForTimeout(500);
  const seeded=await seed().catch(e=>({ok:false,reason:String(e)}));
  audit.seed=seeded;
  if(seeded&&seeded.ok) {
    // Reload to prove the fixture survives persistence. AccountGate is shown on
    // every visit, so wait for it explicitly before selecting the fixture account.
    await page.reload({waitUntil:"domcontentloaded"});
    await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{});
    const gate=page.locator(".acct-gate").first();
    await gate.waitFor({state:"visible",timeout:15000}).catch(()=>{});
    if(await visible(gate)) {
      await snap("account-gate-multiple-accounts","複数アカウントのSINNER SELECT一覧");
      const gateMetrics = await page.evaluate(() => {
        const root=document.querySelector("main.acct-gate");
        const panel=root?.querySelector(".acct-gate-panel");
        const grid=panel?.querySelector(".acct-panel-accounts > .acct-grid--gate");
        const cards=grid ? [...grid.querySelectorAll(".acct-card--gate")] : [];
        const heights=cards.map(card=>card.getBoundingClientRect().height).filter(Number.isFinite);
        const panelRect=panel?.getBoundingClientRect();
        const gridRect=grid?.getBoundingClientRect();
        const cardsFit=!!gridRect && cards.every(card=>{
          const r=card.getBoundingClientRect();
          return r.left>=gridRect.left-1 && r.right<=gridRect.right+1;
        });
        const gridStyle=grid?getComputedStyle(grid):null;
        return {
          viewportWidth:innerWidth,
          viewportHeight:innerHeight,
          documentWidth:document.documentElement.scrollWidth,
          accountCount:cards.length,
          gridClientHeight:grid?.clientHeight||0,
          gridScrollHeight:grid?.scrollHeight||0,
          gridColumnCount:gridStyle?gridStyle.gridTemplateColumns.trim().split(/\s+/).length:0,
          minCardHeight:heights.length?Math.min(...heights):0,
          panelHeight:panel?.clientHeight||0,
          panelWidth:panel?.clientWidth||0,
          panelInsideViewport:!!panelRect && panelRect.left>=-1 && panelRect.right<=innerWidth+1 && panelRect.top>=-1 && panelRect.bottom<=innerHeight+1,
          cardsFit,
          onlineBackupCollapsed:panel?.querySelector(".acct-panel-cloud > details.lbt-cloud-panel")?.open === false,
          gridOverflowY:gridStyle?.overflowY||"",
          panelOverflowY:panel?getComputedStyle(panel).overflowY:""
        };
      });
      audit.accountGateLayout = audit.accountGateLayout || {};
      audit.accountGateLayout[view] = gateMetrics;
      const phoneGate=view.startsWith("mobile");
      const minimumGateCardHeight=phoneGate?92:152;
      if(gateMetrics.accountCount < 8 || gateMetrics.gridClientHeight < 220
        || gateMetrics.minCardHeight < minimumGateCardHeight || !gateMetrics.onlineBackupCollapsed
        || gateMetrics.gridOverflowY !== "auto" || gateMetrics.panelOverflowY !== "hidden"
        || (phoneGate && (gateMetrics.gridScrollHeight <= gateMetrics.gridClientHeight + 1 || gateMetrics.gridColumnCount!==1 || gateMetrics.panelWidth/gateMetrics.viewportWidth<0.85
          || gateMetrics.documentWidth>gateMetrics.viewportWidth+2 || !gateMetrics.panelInsideViewport || !gateMetrics.cardsFit))) {
        throw new Error("複数アカウントの起動ゲートでスマホ比率／一覧スクロール／カード配置が期待どおりではありません: " + JSON.stringify(gateMetrics));
      }
      // The edit affordance is a separate target from the card-selection hit area.
      const edit=page.locator(".acct-card--gate").filter({hasText:"UI監査用キャラクター"}).locator(".acct-gate-edit-btn").first();
      if(await visible(edit)) {
        const editRect=await edit.evaluate(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height};});
        if(view.startsWith("mobile") && (editRect.width<40 || editRect.height<40))
          throw new Error("SINNER SELECT編集ボタンが40x40px未満です: "+JSON.stringify(editRect));
        await click(edit);
        const manager=page.locator(".acct-overlay").first();
        try {
          await manager.waitFor({state:"visible",timeout:5000});
        } catch (error) {
          const diagnostic = await page.evaluate(() => ({
            accountGateVisible: !!document.querySelector(".acct-gate"),
            gateEditButton: document.querySelector(".acct-gate-edit-btn")?.outerHTML || null,
            accountOverlayCount: document.querySelectorAll(".acct-overlay").length,
            accountPanelCount: document.querySelectorAll(".acct-panel").length,
            accountList: window.LBT_accounts?.list?.() || null,
            rootText: (document.querySelector("#root")?.innerText || document.body.innerText || "").slice(0, 1800),
            activeElement: document.activeElement?.outerHTML?.slice(0, 600) || null
          }));
          throw new Error("SINNER SELECT編集ボタン後に管理画面が開きません: " + JSON.stringify({
            original: error?.message || String(error),
            diagnostic,
            pageErrors: audit.pageErrors.filter(item => item.view === view)
          }));
        }
        const form=manager.locator(".acct-card--form").first();
        await form.waitFor({state:"visible",timeout:5000});
        await snap("account-gate-edit-form","起動時SINNER SELECTから対象アカウントの編集へ入った状態");
        /* Gate edit opens the account manager above the gate. Close that exact dialog
           explicitly before tapping the underlying gate card; generic overlay cleanup
           may otherwise leave the manager's transparent hit surface intercepting input. */
        const managerClose=manager.locator(".acct-close").first();
        await click(managerClose);
        await manager.waitFor({state:"hidden",timeout:5000});
        await gate.waitFor({state:"visible",timeout:5000});
      }
      // Match the card (which contains the account name), then click its transparent hit area.
      // Filtering .acct-card-hit itself by text is unreliable because that button is intentionally blank.
      const card=page.locator(".acct-card--gate").filter({hasText:"UI監査用キャラクター"}).first();
      const hit=card.locator(".acct-card-hit").first();
      if(!(await visible(hit))) throw new Error("SINNER SELECTの監査用アカウントカードにタップ対象がありません");
      await click(hit);
      await page.waitForTimeout(350);
      if(await visible(gate)) throw new Error("SINNER SELECTのアカウントカードを操作しても起動ゲートが閉じません");
    }
    try {
      await mainNavigation().first().waitFor({state:"visible",timeout:15000});
    } catch(error) {
      await snap("account-gate-reload-diagnostic","保存済みの監査用キャラクターを選び直した後の起動診断");
      audit.accountGateReloadDiagnostic=await page.evaluate(()=>({
        gateVisible:!!document.querySelector(".acct-gate"),
        gateText:document.querySelector(".acct-gate")?.innerText?.slice(0,800)||"",
        activeId:window.LBT_accounts?.getActiveId?.()||null,
        accounts:window.LBT_accounts?.list?.()||null,
        railCount:document.querySelectorAll(".rail-item").length,
        appText:(document.querySelector("#root")?.innerText||"").slice(0,1200)
      }));
      throw new Error("保存済みアカウント選択後に本体ナビゲーションが表示されません: "+String(error?.message||error));
    }
  }
  await page.waitForTimeout(350);
}
async function captureProfile(browser, mode) {
  view=mode;
  const mobile=mode.startsWith("mobile");
  const tablet=mode==="tablet";
  const viewport=mode==="mobile-narrow"?{width:320,height:640}:mobile?{width:390,height:844}:tablet?{width:1024,height:768}:{width:1440,height:1000};
  const context=await browser.newContext({viewport,deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block",colorScheme:"dark",reducedMotion:"reduce"});
  page=await context.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript({ content: fs.readFileSync(path.join(ROOT, ".browser-deps/node_modules/axe-core/axe.min.js"), "utf8") });
  // Keep external counters deterministic in localhost screenshots. Aborting these requests
  // creates browser console errors (and a CORS failure) unrelated to the UI under test.
  await page.route("**/cdn-cgi/rum**", (route) => route.fulfill({
    status: 204,
    headers: { "cache-control": "no-store", "access-control-allow-origin": "*" },
    body: ""
  }));
  page.on("console",m=>{if(m.type()==="error")audit.consoleErrors.push({view:mode,message:m.text().slice(0,160)});});
  page.on("response",response=>{if(response.status()>=400 && !response.url().includes("/cdn-cgi/rum?"))audit.httpErrors.push({view:mode,status:response.status(),url:response.url().slice(0,240)});});
  page.on("pageerror",e=>audit.pageErrors.push({view:mode,message:e.message.slice(0,160)}));
  try {
    await boot();
    /* axe-core is installed before boot and injected before each navigation below. */
    /* The B-type migration deliberately opens Home. Navigate to the actual workbench
       before capturing editor tabs and preview states, rather than assuming an old default. */
    const workbenchNav = mobile
      ? page.locator(".btype-mobile-bottom-nav button").getByText("ビルド", { exact: true }).first()
      : page.locator(".rail-item[title='ビルド']").first();
    await workbenchNav.waitFor({ state: "visible", timeout: 10000 });
    await attempt("section-navigation-scroll-reset", async () => {
      const originalViewport = page.viewportSize();
      await page.setViewportSize({ width: originalViewport.width, height: Math.min(originalViewport.height, 520) });
      try {
        const main = page.locator("#main-content");
        const before = await main.evaluate((el) => {
          const previousBehavior = el.style.scrollBehavior;
          el.style.scrollBehavior = "auto";
          el.scrollTop = el.scrollHeight;
          const result = { scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight };
          el.style.scrollBehavior = previousBehavior;
          return result;
        });
        if (before.maxScroll < 80 || before.scrollTop < 40) {
          throw new Error("長いホーム画面のスクロールを再現できませんでした: " + JSON.stringify(before));
        }
        if (mobile) {
          await click(page.locator(".btype-mobile-bottom-nav button").filter({ hasText: "その他" }).first());
          await page.locator(".utility-sheet").waitFor({ state: "visible", timeout: 4000 });
          await click(page.locator(".utility-section-link").filter({ hasText: "ショップ" }).first());
        } else {
          await click(page.locator(".rail-item[title='ショップ']").first());
        }
        const after = await main.evaluate((el) => ({
          scrollTop: el.scrollTop,
          heading: (el.querySelector("h1,h2,.section-title")?.textContent || "").trim().slice(0, 36)
        }));
        if (after.scrollTop > 2) {
          throw new Error("ショップへ移動してもホームのスクロール位置が残っています: " + JSON.stringify({ before, after }));
        }
        await snap("section-navigation-scroll-reset", "ホームの末尾からショップへ移動した後、画面先頭へ戻ることを検証");
      } finally {
        await closeOverlay();
        if (await visible(workbenchNav)) await click(workbenchNav);
        await page.setViewportSize(originalViewport);
      }
    });
    await click(workbenchNav);
    await page.locator(".build-tabs").waitFor({ state: "visible", timeout: 10000 });
    const previewToggle=page.locator("#lbt-preview-edge-toggle").first();
    if(await visible(previewToggle)) {
      await previewToggle.hover().catch(()=>{});
      await snap("preview-toggle-hover","画面右端のプレビュー開閉タブのホバー");
      await click(previewToggle);
      await snap("preview-toggled-open","プレビュー開閉タブを押して開いた状態");
      const movedToggle=page.locator("#lbt-preview-edge-toggle").first();
      if(await visible(movedToggle)) { await movedToggle.hover().catch(()=>{}); await snap("preview-toggle-open-hover","プレビューを開いた状態で開閉タブをホバー"); await click(movedToggle); await snap("preview-toggled-closed","プレビューを再度閉じた状態"); }
    }
    await snap("build-persona-default","ビルドの初期表示。専用の使い捨てデータを使用");
    const buildTabSequence=["基本","人格","スキル","パッシブ","強化","サポート","E.G.O","精神","アイテム"];
    for(const label of buildTabSequence) {
      const tab=page.locator(".btype-build-tablist > [role='tab']").filter({hasText:label}).first();
      await tab.waitFor({state:"visible",timeout:8000});
      await attempt("build-tab-"+label,async()=>{
        if (!mobile) {
          await tab.hover().catch(()=>{});
          await snap("build-tab-hover-"+label,"デスクトップ：ビルド内"+label+"タブのホバー状態");
        }
        await click(tab);
        await snap("build-tab-"+label,"ビルド内の"+label+"タブ");
        if(label==="人格") {
          const rosterToggle=page.locator(".pw-listbar-toggle").first();
          if(await visible(rosterToggle)) { await click(rosterToggle); await snap("persona-list-expanded","PERSONA LISTを展開した状態"); }
          await attempt("persona-synced-roster-details", async () => {
            const fixture = audit.seed?.sample?.syncedPersonaFixture;
            if (!fixture) throw new Error("同期人格の検証用データを準備できませんでした");
            const rosterMode = page.locator(".codex-modes button").filter({ hasText: "所持" }).first();
            if (await visible(rosterMode)) await click(rosterMode);
            const rosterCards = page.locator(".p-card");
            const rosterCardCount = await rosterCards.count();
            const rosterModes = await rosterCards.evaluateAll((cards) => [...new Set(cards.map((card) => card.dataset.mode))]);
            audit.personaRosterCapacity = audit.personaRosterCapacity || {};
            audit.personaRosterCapacity[view] = { count: rosterCardCount, modes: rosterModes };
            if (rosterCardCount !== 20 || rosterModes.length !== 2) {
              throw new Error("所持人格一覧が20件または通常・特異の混在表示になっていません: " + JSON.stringify({ rosterCardCount, rosterModes }));
            }
            const syncedCard = page.locator(".p-card").filter({ hasText: fixture.latestName }).first();
            await syncedCard.waitFor({ state: "visible", timeout: 5000 });
            await syncedCard.scrollIntoViewIfNeeded();
            const cardText = (await syncedCard.innerText()).replace(/\\s+/g, " ");
            if (!cardText.includes(fixture.latestName)) throw new Error("所持人格カードに最新同期名が反映されません: " + cardText.slice(0, 220));
            await snap("persona-synced-latest-roster-name", "旧表示名ではなく最新の同期保存ビルド名が一覧に反映された状態");
            await click(syncedCard.locator(".p-card-hit").first());
            const detail = page.locator(".detail-dialog-backdrop").last();
            await detail.waitFor({ state: "visible", timeout: 5000 });
            const detailText = (await detail.innerText()).replace(/\\s+/g, " ");
            for (const expected of [fixture.latestName, fixture.passiveName, ...fixture.skillNames, fixture.uniqueName, fixture.speed, fixture.resSlash, "所持 / OWNED"]) {
              if (!detailText.includes(expected)) throw new Error("同期人格詳細に「" + expected + "」がありません: " + detailText.slice(0, 500));
            }
            const statLabels = await detail.locator(".detail-stat-label").allTextContents();
            if (statLabels.length !== 1 || statLabels[0].trim() !== "速度") {
              throw new Error("人格詳細の基礎数値は速度のみを表示する想定です: " + JSON.stringify(statLabels));
            }
            const ownershipBadge = detail.locator(".detail-ownership").first();
            if (!(await ownershipBadge.isVisible()) || !(await ownershipBadge.innerText()).includes("所持")) {
              throw new Error("所持人格詳細に所有状態バッジがありません");
            }
            await snap("persona-synced-build-detail", "所持状態・速度・耐性・パッシブ・スキル・固有バフを反映し、HP/SAN/弾丸を省いた人格詳細");
            const close = page.locator(".detail-dialog-close").last();
            if (await visible(close)) await click(close);
            if (await visible(page.locator(".detail-dialog-backdrop"))) {
              await page.keyboard.press("Escape").catch(() => {});
              await page.waitForTimeout(200);
            }
            if (await visible(page.locator(".detail-dialog-backdrop"))) throw new Error("同期人格詳細の検証後にダイアログを閉じられません");
          });
          const cardHit=page.locator(".p-card-hit").first();
          if(await visible(cardHit)) {
            await cardHit.hover().catch(()=>{});
            await snap("persona-card-hover","人格カードにマウスを合わせた状態");
            await click(cardHit);
            await snap("persona-card-selected","人格カードを選択し詳細を表示した状態");
            /* 詳細ダイアログが開いたままだと後続タブを覆うため、撮影後は明示的に閉じる。 */
            const closeDetail=page.locator(".detail-dialog-close").last();
            if(await visible(closeDetail)) await click(closeDetail);
            else if(await visible(page.locator(".detail-dialog-backdrop"))) {
              await page.keyboard.press("Escape").catch(()=>{});
              await page.waitForTimeout(250);
            }
            if(await visible(page.locator(".detail-dialog-backdrop"))) throw new Error("人格詳細の撮影後にダイアログを閉じられません");
          }
          const imp=page.locator(".pw-listbar-actions .persona-draft-import-trigger").first();
          if(await visible(imp)) {
            await click(imp);
            await snap("persona-text-import-dialog","人格テキスト流し込みの入口（区分入力）");
            const rawTab=page.getByRole("tab",{name:"一括テキストを貼り付け",exact:true});
            if(await visible(rawTab)) { await click(rawTab); await snap("persona-import-raw-mode","一括テキスト貼り付けへ切り替えた状態"); }
            const glassTab=page.getByRole("tab",{name:"硝子窓URLから移行",exact:true});
            if(await visible(glassTab)) { await click(glassTab); await snap("persona-import-garasumado-mode","硝子窓URL取り込みへ切り替えた状態"); }
            await closeOverlay();
          }
        }
        if(label==="サポート") {
          await attempt("support-passive-detail-pane", async () => {
            const item = page.locator(".spirit-item").first();
            await item.waitFor({ state: "visible", timeout: 5000 });
            const name = (await item.locator(".spirit-item-name").innerText()).trim();
            await click(item);
            const detail = page.locator("#support-passive-detail");
            await detail.waitFor({ state: "visible", timeout: 5000 });
            await detail.scrollIntoViewIfNeeded();
            const detailText = (await detail.innerText()).replace(/\s+/g, " ");
            if (!detailText.includes(name)) throw new Error("サポートパッシブ詳細に選択名が表示されません: " + name + " / " + detailText.slice(0, 240));
            const layout = await page.locator(".codex.support-passive-codex").evaluate(el => {
              const main = el.querySelector(".codex-main")?.getBoundingClientRect();
              const pane = el.querySelector(":scope > #support-passive-detail")?.getBoundingClientRect();
              return { main: main ? { left: main.left, right: main.right, top: main.top } : null,
                detail: pane ? { left: pane.left, right: pane.right, top: pane.top } : null };
            });
            if (!layout.main || !layout.detail) throw new Error("詳細ペインが一覧と同じCodex直下にありません: " + JSON.stringify(layout));
            if ((page.viewportSize()?.width || 1440) > 1024 && layout.detail.left < layout.main.right - 2) {
              throw new Error("デスクトップで詳細ペインが一覧の右側に配置されません: " + JSON.stringify(layout));
            }
            /* 1280px は一覧を見ながら詳細を参照できる幅なので、1440px と同じ二列構成を維持する。 */
            if (!mobile) {
              const originalViewport = page.viewportSize();
              try {
                await page.setViewportSize({ width: 1280, height: Math.max(720, originalViewport.height) });
                await page.waitForTimeout(120);
                const breakpointLayout = await detail.evaluate(node => {
                  const codex = node.closest(".codex");
                  const main = codex?.querySelector(":scope > .codex-main");
                  const paneRect = node.getBoundingClientRect();
                  const mainRect = main?.getBoundingClientRect();
                  return {
                    position: getComputedStyle(node).position,
                    detailLeft: paneRect.left,
                    detailTop: paneRect.top,
                    mainRight: mainRect?.right ?? null,
                    mainTop: mainRect?.top ?? null,
                    gridColumns: codex ? getComputedStyle(codex).gridTemplateColumns : ""
                  };
                });
                const columnCount = breakpointLayout.gridColumns.trim().split(/\s+/).filter(Boolean).length;
                if (columnCount !== 2 || breakpointLayout.position !== "sticky"
                  || breakpointLayout.mainRight === null || breakpointLayout.detailLeft < breakpointLayout.mainRight - 2
                                  /* 詳細は sticky なので固定ヘッダー／本文上端の余白ぶんだけ下がる。
                   同じ top 座標を要求せず、一覧と横に並び、ヘッダーから過度に
                   離れないことを検証する。 */
|| breakpointLayout.mainTop === null
                  || breakpointLayout.detailTop < breakpointLayout.mainTop - 4
                  || breakpointLayout.detailTop - breakpointLayout.mainTop > 80) {
                  throw new Error("1280px幅で一覧と詳細の二列配置が維持されていません: " + JSON.stringify(breakpointLayout));
                }
                await snap("support-passive-detail-1280-two-column", "1280px幅で一覧の右側に詳細ペインを並べた状態");
              } finally {
                await page.setViewportSize(originalViewport);
                await page.waitForTimeout(120);
              }
            }
            await snap("support-passive-detail-visible", "サポートパッシブを選び、右側の詳細ペインに効果と装備操作が表示された状態");
          });
          for(const sel of [".support-card",".support-row",".support-item",".p-card","[class*='support-passive']"]) {
            const item=page.locator(sel).first();
            if(await visible(item)) { await item.hover().catch(()=>{}); await snap("support-passive-hover","サポート候補のホバー状態"); break; }
          }
          await attempt("support-slot-remove-touch-target",async()=>{
            const slot=page.locator(".spp-slot.is-filled").first();
            const remove=slot.locator(":scope > .rm").first();
            if(!(await visible(remove))) throw new Error("装備中サポートの解除ボタンがありません");
            const geometry=await slot.evaluate(el=>{
              const remove=el.querySelector(":scope > .rm");
              const reorder=el.querySelector(".reorder-btns");
              const a=remove?.getBoundingClientRect();
              const b=reorder?.getBoundingClientRect();
              return {
                remove:a?{x:a.x,y:a.y,width:a.width,height:a.height}:null,
                reorder:b?{x:b.x,y:b.y,width:b.width,height:b.height}:null,
                overlap:!!(a&&b&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)
              };
            });
            if(mobile && (!geometry.remove || geometry.remove.width<40 || geometry.remove.height<40))
              throw new Error("サポート解除ボタンが40x40px未満です: "+JSON.stringify(geometry));
            if(geometry.overlap) throw new Error("サポート解除と並べ替えの当たり判定が重なっています: "+JSON.stringify(geometry));
            const viewportWidth=page.viewportSize()?.width||1440;
            if(viewportWidth<=360){
              const narrowLayout=await page.locator(".spp-slots").evaluate(el=>{
                const columns=getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).filter(Boolean);
                const slots=[...el.querySelectorAll(":scope > .spp-slot")].map(slot=>{
                  const r=slot.getBoundingClientRect();
                  const label=slot.querySelector(".spp-slot-idx")?.getBoundingClientRect();
                  return {width:r.width,height:r.height,labelHeight:label?.height||0};
                });
                return {columns:columns.length,slots};
              });
              if(narrowLayout.columns!==1 || narrowLayout.slots.length<2
                || narrowLayout.slots.some(slot=>slot.width<220 || slot.labelHeight>26)){
                throw new Error("320px幅のサポート枠が縦積みにならず、枠名が折り返されています: "+JSON.stringify(narrowLayout));
              }
              await snap("support-slots-narrow-layout","320px幅でサポート装備枠を縦積みにし、枠名と操作を読みやすく表示");
            }
            const before=await page.locator(".spp-slot.is-filled").count();
            await click(remove);
            await page.waitForFunction((count)=>document.querySelectorAll(".spp-slot.is-filled").length===count-1,before,{timeout:3000});
            const after=await page.locator(".spp-slot.is-filled").count();
            if(after!==before-1) throw new Error("サポート解除で1枠だけ外れません: "+before+" -> "+after);
            await snap("support-slot-remove-action","サポートの解除ボタンを押し、選択中の枠が1つだけ外れた状態");
          });
          await attempt("support-passive-purchase-flow", async () => {
            /* 画面からの購入操作を実際に通す。DBの未所持候補を選び、
               価格表示・残高判定・購入ボタン・所持化・装備・通帳明細を確認する。 */
            const fixture = await page.evaluate(() => {
              const state = window.LBT_accounts?.loadActive?.();
              const ownedNames = new Set((state?.roster?.supports || []).map(entry => entry.name));
              const target = (window.DB?.support_passives || []).find(entry =>
                Number(entry?.lp) > 0 && !ownedNames.has(entry.name)
              );
              if (!state || !target) return { ok: false, reason: "購入テスト用の未所持サポートがありません" };
              const cost = window.LBT_purchaseCostOf?.(state, {
                type: "ADD_ROSTER_SUPPORT", spp: target, purchase: true
              });
              const balance = window.LBT_computeLedgerBalance?.(state.results || [], state.entries || []);
              if (!cost || !balance) return { ok: false, reason: "価格または通帳残高を解決できません" };
              return {
                ok: true,
                name: target.name,
                lp: Number(cost.lp) || 0,
                shards: Number(cost.shards) || 0,
                beforeLp: Number(balance.lp) || 0,
                beforeShards: Number(balance.shards) || 0
              };
            });
            if (!fixture.ok) throw new Error(fixture.reason);
            if (fixture.lp <= 0 || fixture.beforeLp < fixture.lp || fixture.beforeShards < fixture.shards) {
              throw new Error("購入テスト用の残高が価格を満たしません: " + JSON.stringify(fixture));
            }

            const showAll = page.getByRole("button", { name: "未所持も表示（全体から選ぶ）", exact: true });
            if (await visible(showAll)) await click(showAll);
            const candidate = page.locator(".spirit-item").filter({
              has: page.locator(".spirit-item-name").getByText(fixture.name, { exact: true })
            }).first();
            await candidate.waitFor({ state: "visible", timeout: 5000 });
            await click(candidate);

            const detail = page.locator("#support-passive-detail");
            await detail.waitFor({ state: "visible", timeout: 5000 });
            const buy = detail.getByRole("button", { name: "購入して装備", exact: true });
            if (!(await visible(buy))) {
              throw new Error("未所持サポートの詳細に「購入して装備」ボタンがありません: " + (await detail.innerText()).slice(0, 240));
            }
            const displayed = (await detail.innerText()).replace(/\\s+/g, " ");
            if (!displayed.includes("LP " + fixture.lp)) {
              throw new Error("購入価格が詳細に表示されていません: " + displayed.slice(0, 240));
            }
            await click(buy);

            await page.waitForFunction((name) => {
              const state = window.LBT_accounts?.loadActive?.();
              const owned = (state?.roster?.supports || []).find(entry => entry.name === name);
              return !!owned && owned.equipped === true
                && (state.entries || []).some(entry => entry.kind === "support" && entry.name === name);
            }, fixture.name, { timeout: 7000 });

            const after = await page.evaluate((name) => {
              const state = window.LBT_accounts.loadActive();
              const owned = (state.roster?.supports || []).find(entry => entry.name === name);
              const entries = (state.entries || []).filter(entry =>
                entry.kind === "support" && entry.name === name && entry.ref?.uid === owned?.uid
              );
              const balance = window.LBT_computeLedgerBalance(state.results || [], state.entries || []);
              return {
                equipped: !!owned?.equipped,
                quantity: (state.roster?.supports || []).filter(entry => entry.name === name).length,
                entryCount: entries.length,
                cost: entries[0]?.cost || null,
                lp: Number(balance.lp) || 0,
                shards: Number(balance.shards) || 0
              };
            }, fixture.name);
            if (!after.equipped || after.quantity !== 1 || after.entryCount !== 1
              || Number(after.cost?.lp) !== fixture.lp || Number(after.cost?.shards) !== fixture.shards
              || after.lp !== fixture.beforeLp - fixture.lp
              || after.shards !== fixture.beforeShards - fixture.shards) {
              throw new Error("購入後の所持・装備・通帳残高が一致しません: " + JSON.stringify({ fixture, after }));
            }
            const remainingBuyButton = detail.getByRole("button", { name: "購入して装備", exact: true });
            if (await visible(remainingBuyButton)) throw new Error("購入完了後も未購入向けボタンが残っています");
            await snap("support-passive-purchase-confirmed", "未所持サポートを購入し、装備・LP支出・通帳明細が反映された状態");
          });
        }
      });
    }
    /* Basic keeps image URL registration, but deliberately has no always-visible
       portrait or miniature output. The shared LivePreview is the only preview. */
    await attempt("basic-ccfolia-workspace",async()=>{
      const basicTab=page.locator("#btab-baseinfo");
      await basicTab.waitFor({state:"visible",timeout:5000});
      await click(basicTab);
      await page.locator(".build-params-shell.piece-format-panel").waitFor({state:"visible",timeout:5000});
      const artDisclosure=page.locator(".piece-image-details > summary").first();
      await artDisclosure.waitFor({state:"visible",timeout:5000});
      if(await artDisclosure.evaluate(el=>el.parentElement?.open!==true)) await click(artDisclosure);
      const artUrl="http://"+HOST+":"+PORT+"/tests/fixtures/ccfolia-preview-sample.svg";
      const faceImageUrls=[artUrl,...Array.from({length:4},(_,index)=>artUrl+"?face="+(index+1))];
      const imageUrls=page.locator("#piece-image-urls");
      const keyboardFaceUrl=artUrl+"?face=keyboard-enter";
      await imageUrls.fill(artUrl);
      const caretReady = await imageUrls.evaluate((el) => {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        return document.activeElement === el && el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
      });
      if (!caretReady) throw new Error("立ち絵URL欄の入力カーソルを末尾へ移動できません");
      await imageUrls.press("Enter");
      await imageUrls.type(keyboardFaceUrl);
      const keyboardMultilineValue=artUrl+"\n"+keyboardFaceUrl;
      if(await imageUrls.inputValue()!==keyboardMultilineValue) {
        throw new Error("Enterで作った次の行が保持されません: "+JSON.stringify(await imageUrls.inputValue()));
      }
      await imageUrls.fill(artUrl);
      const addUrlLine=page.locator(".piece-url-add-line");
      await click(addUrlLine);
      await page.keyboard.type(keyboardFaceUrl);
      if(await imageUrls.inputValue()!==keyboardMultilineValue) {
        throw new Error("「次のURL欄を追加」から2件目を入力できません: "+JSON.stringify(await imageUrls.inputValue()));
      }
      await imageUrls.fill(faceImageUrls.join("\n"));
      if(await imageUrls.inputValue()!==faceImageUrls.join("\n")) throw new Error("立ち絵URL・差分の登録値が保持されません");
      await snap("basic-image-url-multiline-editor","立ち絵URL編集：Enterと追加ボタンで2件目以降を登録");
      const imagePreviewItems=page.locator(".piece-url-preview-item");
      const imagePreviewStrip=page.locator(".piece-url-preview-list");
      const featuredImage=page.locator(".piece-url-preview-featured-frame > img");
      /* The image stays in the visible art card even when the URL editor is closed. */
      await click(artDisclosure);
      await page.waitForFunction(()=> {
        const editor=document.querySelector(".piece-image-details");
        return !editor || !editor.open;
      },null,{timeout:5000});
      const previewToggle=page.locator(".piece-art-preview-toggle").first();
      if(!(await visible(previewToggle))) throw new Error("駒画像プレビューの表示切替がありません");
      const initialPreviewState={
        expanded:await previewToggle.getAttribute("aria-expanded"),
        visible:await page.locator(".piece-art-preview-live").isVisible()
      };
      if(initialPreviewState.expanded!=="true" || !initialPreviewState.visible) {
        throw new Error("駒画像プレビューが初期状態で展開されていません: "+JSON.stringify(initialPreviewState));
      }
      await snap("basic-image-preview-default-expanded","初期状態から立ち絵プレビューを展開");
      await imagePreviewStrip.waitFor({state:"visible",timeout:5000});
      await featuredImage.waitFor({state:"visible",timeout:5000});
      await page.waitForFunction(()=> {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        return image && image.complete && image.naturalWidth>0 && image.naturalHeight>0;
      },null,{timeout:5000});
      if(await imageUrls.isVisible()) throw new Error("画像編集を閉じてもURL入力欄が見えています");
      const collapsedEditorPreview=await featuredImage.evaluate(el=>({
        loaded:el.complete&&el.naturalWidth>0&&el.naturalHeight>0,
        naturalWidth:el.naturalWidth,
        naturalHeight:el.naturalHeight,
        visible:!!(el.getBoundingClientRect().width&&el.getBoundingClientRect().height)
      }));
      if(!collapsedEditorPreview.loaded||!collapsedEditorPreview.visible) {
        throw new Error("編集欄を閉じると駒画像が見えなくなります: "+JSON.stringify(collapsedEditorPreview));
      }
      await snap("basic-image-preview-visible-with-editor-closed","駒画像：URL編集を閉じても基本画像と差分一覧を表示");
      if(!(await visible(previewToggle))) throw new Error("駒画像プレビューを隠す操作がありません");
      await click(previewToggle);
      if(await previewToggle.getAttribute("aria-expanded")!=="false"
        || await page.locator(".piece-art-preview-live").isVisible()) {
        throw new Error("駒画像プレビューを折りたためません");
      }
      await snap("basic-image-preview-collapsed-by-user","駒画像プレビューを折りたたみ、作業スペースを広げた状態");
      await click(previewToggle);
      if(await previewToggle.getAttribute("aria-expanded")!=="true") throw new Error("駒画像プレビューを再表示できません");
      await featuredImage.waitFor({state:"visible",timeout:5000});
      const imageFrame=page.locator(".piece-url-preview-featured-frame").first();
      const imageFrameBox=await imageFrame.boundingBox();
      if(!imageFrameBox) throw new Error("駒画像のドラッグ領域がありません");
      await page.mouse.move(imageFrameBox.x+imageFrameBox.width/2,imageFrameBox.y+imageFrameBox.height/2);
      await page.mouse.wheel(0,-520);
      await page.waitForFunction(() => {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        return image && new DOMMatrixReadOnly(getComputedStyle(image).transform).a > 1.1;
      },null,{timeout:5000});
      const transformBeforeDrag=await featuredImage.evaluate(el=>{
        const m=new DOMMatrixReadOnly(getComputedStyle(el).transform);
        return {scale:m.a,x:m.e,y:m.f};
      });
      await page.mouse.move(imageFrameBox.x+imageFrameBox.width/2,imageFrameBox.y+imageFrameBox.height/2);
      await page.mouse.down();
      await page.mouse.move(imageFrameBox.x+imageFrameBox.width/2+34,imageFrameBox.y+imageFrameBox.height/2+22,{steps:5});
      await page.mouse.up();
      await page.waitForFunction((before) => {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        if(!image) return false;
        const m=new DOMMatrixReadOnly(getComputedStyle(image).transform);
        return Math.abs(m.e-before.x)+Math.abs(m.f-before.y)>12;
      },transformBeforeDrag,{timeout:5000});
      const transformAfterDrag=await featuredImage.evaluate(el=>{
        const m=new DOMMatrixReadOnly(getComputedStyle(el).transform);
        return {scale:m.a,x:m.e,y:m.f};
      });
      if(transformAfterDrag.scale<=1.1 || Math.abs(transformAfterDrag.x-transformBeforeDrag.x)+Math.abs(transformAfterDrag.y-transformBeforeDrag.y)<12) {
        throw new Error("拡大後の駒画像をドラッグで移動できません: "+JSON.stringify({transformBeforeDrag,transformAfterDrag}));
      }
      await snap("basic-image-preview-dragged","立ち絵を拡大し、ドラッグで表示位置を調整した状態");
      const zoomReset=page.locator(".piece-url-preview-zoom-reset").first();
      await zoomReset.scrollIntoViewIfNeeded();
      {
        /* コンテナ相対の収まりを全幅で見る。画面基準だけでは、操作行から
           ボタンが押し出されてもパネルの余白に収まって検出できない。
           help のクリッピング検査は携帯幅（折返し前提）のみ。 */
        const zoomResetLayout = await zoomReset.evaluate(el => {
          const controls = el.closest(".piece-url-preview-zoom-controls");
          const help = controls?.querySelector(".piece-url-preview-zoom-help");
          const buttonRect = el.getBoundingClientRect();
          const controlsRect = controls?.getBoundingClientRect();
          const helpRect = help?.getBoundingClientRect();
          return {
            viewportWidth: innerWidth,
            button: { left: buttonRect.left, right: buttonRect.right, width: buttonRect.width, height: buttonRect.height },
            controls: controlsRect ? { left: controlsRect.left, right: controlsRect.right, width: controlsRect.width } : null,
            help: help ? { clientWidth: help.clientWidth, scrollWidth: help.scrollWidth, left: helpRect.left, right: helpRect.right } : null
          };
        });
        const isNarrow = zoomResetLayout.viewportWidth <= 560;
        if (!zoomResetLayout.controls
          || zoomResetLayout.button.left < zoomResetLayout.controls.left - 1
          || zoomResetLayout.button.right > zoomResetLayout.controls.right + 1
          || zoomResetLayout.button.width <= 0
          || (isNarrow && zoomResetLayout.button.height < 40)
          || zoomResetLayout.controls.right > zoomResetLayout.viewportWidth + 1
          || !zoomResetLayout.help
          || zoomResetLayout.help.right > zoomResetLayout.controls.right + 1
          || (isNarrow && zoomResetLayout.help.scrollWidth > zoomResetLayout.help.clientWidth + 1)) {
          throw new Error("全体表示リセット操作が操作行内に収まりません: " + JSON.stringify(zoomResetLayout));
        }
      }
      await click(zoomReset);
      await page.waitForFunction(() => {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        if(!image) return false;
        const m=new DOMMatrixReadOnly(getComputedStyle(image).transform);
        return Math.abs(m.a-1)<0.001 && Math.abs(m.e)<0.1 && Math.abs(m.f)<0.1;
      },null,{timeout:5000});
      const editAction=page.locator(".piece-art-actions button").first();
      await click(editAction);
      await imageUrls.waitFor({state:"visible",timeout:5000});
      if(!(await artDisclosure.evaluate(el=>el.parentElement?.open===true))) throw new Error("画像編集ボタンからURL編集欄を再度開けません");
      await click(artDisclosure);
      await imageUrls.waitFor({state:"hidden",timeout:5000});
      await imagePreviewStrip.waitFor({state:"visible",timeout:5000});
      /* The thumbnail row sits below a tall portrait. Centering the strip scrolls
         the portrait behind the sticky build tabs on phones/tablets. Anchor the
         large image itself just below the visible tab bar instead. */
      const imageViewport=await page.locator(".piece-url-preview-featured-frame").evaluate(el=>{
        const tabs=document.querySelector(".build-tabs.is-b-workbench");
        const tabsRect=tabs?.getBoundingClientRect();
        const stickyBottom=tabs&&getComputedStyle(tabs).position==="sticky"&&tabsRect
          ? Math.max(0,tabsRect.bottom) : 0;
        const frame=el.getBoundingClientRect();
        /* The app's content column (.focus) is the scroll container. window.scrollTo()
           is a no-op here and left the image behind the sticky tab strip. Move that
           scroll root by the measured overlap so the whole portrait starts below tabs. */
        const scrollRoot=document.querySelector(".focus");
        const targetTop=Math.max(0,(scrollRoot?.scrollTop??window.scrollY)+frame.top-stickyBottom-12);
        if(scrollRoot) scrollRoot.scrollTo({top:targetTop,behavior:"instant"});
        else window.scrollTo({top:targetTop,behavior:"instant"});
        return {
          scrollRoot:scrollRoot?.className||"document",
          scrollTop:scrollRoot?.scrollTop??window.scrollY,
          stickyBottom,
          frameTop:frame.top
        };
      });
      await page.waitForTimeout(100);
      const imageGeometry=await page.evaluate(()=>{
        const frame=document.querySelector(".piece-url-preview-featured-frame")?.getBoundingClientRect();
        const strip=document.querySelector(".piece-url-preview-list")?.getBoundingClientRect();
        const tabs=document.querySelector(".build-tabs.is-b-workbench")?.getBoundingClientRect();
        const nav=document.querySelector(".btype-mobile-bottom-nav");
        const navRect=nav&&getComputedStyle(nav).display!=="none"?nav.getBoundingClientRect():null;
        return {
          frameTop:frame?.top??null,frameBottom:frame?.bottom??null,
          stripTop:strip?.top??null,stripBottom:strip?.bottom??null,
          stickyTabsBottom:tabs?.bottom??0,navTop:navRect?.top??innerHeight,
          imageBelowTabs:!!frame&&frame.top>=(tabs?.bottom??0)+6,
          imageBeforeBottomNav:!!frame&&frame.bottom<=(navRect?.top??innerHeight),
          controlsBeforeBottomNav:!!strip&&strip.bottom<=(navRect?.top??innerHeight)-4
        };
      });
      if(!imageGeometry.imageBelowTabs || !imageGeometry.imageBeforeBottomNav || !imageGeometry.controlsBeforeBottomNav) {
        throw new Error("駒画像の大きなプレビュー／差分選択が固定ナビの表示領域内に収まりません: "+JSON.stringify({imageViewport,imageGeometry}));
      }
      if(await imagePreviewItems.count()!==faceImageUrls.length) throw new Error("登録した5枚すべての駒画像が選択ボタンとして表示されません");

      const allPreviewGeometry=await imagePreviewStrip.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const items=[...el.querySelectorAll(".piece-url-preview-item")].map(item=>{
          const b=item.getBoundingClientRect();
          return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};
        });
        const style=getComputedStyle(el);
        return {
          display:style.display,overflowX:style.overflowX,overflowY:style.overflowY,
          clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,
          clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,
          listRect:{left:r.left,right:r.right,top:r.top,bottom:r.bottom},
          itemCount:items.length,
          itemsOutside:items.filter(b=>b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1).length
        };
      });
      if(allPreviewGeometry.display!=="grid"||allPreviewGeometry.overflowX==="auto"||allPreviewGeometry.scrollWidth>allPreviewGeometry.clientWidth+1||allPreviewGeometry.itemsOutside>0) {
        throw new Error("立ち絵プレビューの全差分が一覧内に折り返して表示されません: "+JSON.stringify(allPreviewGeometry));
      }

      await featuredImage.waitFor({state:"visible",timeout:5000});
      const primaryLoaded=await featuredImage.evaluate(el=>el.complete&&el.naturalWidth>0&&el.naturalHeight>0);
      if(!primaryLoaded || !(await featuredImage.getAttribute("src"))?.endsWith("ccfolia-preview-sample.svg")) {
        throw new Error("基本画像が大きな選択プレビューに表示されません");
      }
      if(await imagePreviewItems.nth(0).getAttribute("aria-pressed")!=="true") {
        throw new Error("基本画像の選択状態が表示されません");
      }
      for(let i=0;i<faceImageUrls.length;i++) {
        const image=imagePreviewItems.nth(i).locator("img");
        await image.waitFor({state:"visible",timeout:5000});
        const loaded=await image.evaluate(el=>el.complete&&el.naturalWidth>0&&el.naturalHeight>0);
        if(!loaded) throw new Error("駒画像の差分サムネイルを読み込めません: "+i);
      }
      await click(imagePreviewItems.nth(4));
      if(await imagePreviewItems.nth(4).getAttribute("aria-pressed")!=="true") {
        throw new Error("5枚目の差分を選んでも選択状態が切り替わりません");
      }
      await page.waitForFunction(()=> {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        return image && image.getAttribute("src")?.endsWith("?face=4") && image.complete && image.naturalWidth>0;
      },null,{timeout:5000});
      await snap("basic-image-preview-fifth-face-selected","駒の画像設定：5枚目の差分まで選択でき、大きな画像が切り替わる状態");
      await click(imagePreviewItems.nth(0));
      await page.waitForFunction(()=> {
        const image=document.querySelector(".piece-url-preview-featured-frame > img");
        return image && image.getAttribute("src")?.endsWith("ccfolia-preview-sample.svg") && image.complete && image.naturalWidth>0;
      },null,{timeout:5000});
      const imagePreviewNavOverlap=await imagePreviewStrip.evaluate(el=>{
        const strip=el.getBoundingClientRect();
        const nav=document.querySelector(".btype-mobile-bottom-nav");
        if(!nav||getComputedStyle(nav).display==="none") return 0;
        const rect=nav.getBoundingClientRect();
        return Math.max(0,Math.min(strip.bottom,rect.bottom)-Math.max(strip.top,rect.top));
      });
      if(imagePreviewNavOverlap>2) throw new Error("駒画像の差分ボタンがスマホ固定ナビに隠れています: "+imagePreviewNavOverlap+"px");
      await snap("basic-image-preview-loaded","駒の画像設定：基本画像と差分画像を読み込み、固定ナビに隠れず表示");
      for(const selector of [".piece-art-frame",".piece-art-wrap",".piece-art-thumbs",".basic-ccfolia-preview",".btype-workbench-preview-panel",".preview-lines"]) {
        if(await page.locator(selector).count()) throw new Error("格納中の基本画面にプレビュー要素が残っています: "+selector);
      }
      if(await page.locator("#preview-panel").count()) throw new Error("格納中なのに共通プレビューがDOMに残っています");
      await snap("basic-workspace-preview-collapsed","共通CCFOLIAプレビューを閉じても、駒画像と差分一覧は画像設定カードに表示");
      const statusTab=page.locator("#build-params-tab-statuses");
      await click(statusTab);
      if(await statusTab.getAttribute("aria-selected")!=="true") throw new Error("STタブが選択状態になりません");
      await page.locator("#build-params-panel-statuses").waitFor({state:"visible",timeout:5000});
      await snap("basic-format-statuses","基本画面のステータス（ST）編集パネル");
      const labelsTab=page.locator("#build-params-tab-labels");
      await click(labelsTab);
      if(await labelsTab.getAttribute("aria-selected")!=="true") throw new Error("ラベルタブが選択状態になりません");
      await page.locator("#build-params-panel-labels").waitFor({state:"visible",timeout:5000});
      await snap("basic-format-labels","基本画面のラベル（パラメータ）編集パネル");
      const toggle=page.locator((page.viewportSize()?.width||1440)<=640?".preview-mobile-toggle":"#lbt-preview-edge-toggle");
      await toggle.waitFor({state:"visible",timeout:5000});
      await click(toggle);
      const preview=page.locator("#preview-panel");
      await preview.waitFor({state:"visible",timeout:5000});
      const tokenTab=preview.locator(".preview-tabs button[aria-label='ココフォリア駒プレビュー']");
      await tokenTab.waitFor({state:"visible",timeout:5000});
      await click(tokenTab);
      await preview.locator(".pv-ccfolia-map").waitFor({state:"visible",timeout:5000});
      await snap("shared-preview-board","共通プレビュー：CCFOLIA盤面");
      await page.getByRole("button",{name:"編集画面",exact:true}).click();
      await preview.locator(".pv-ccfolia-editor").waitFor({state:"visible",timeout:5000});
      await snap("shared-preview-editor","共通プレビュー：CCFOLIAキャラクター編集画面");
      const jsonTab=preview.locator(".preview-tabs .preview-tab").filter({hasText:"JSON"}).first();
      await click(jsonTab);
      const parsed=JSON.parse((await preview.locator(".preview-body").textContent())||"");
      if(!parsed || typeof parsed!=="object" || !parsed.data) throw new Error("共通プレビューのJSONがCCFOLIA出力形式ではありません");
      await snap("shared-preview-json","共通プレビュー：実際のCCFOLIA出力JSON");
      await click(toggle);
      await page.waitForFunction(()=>!document.querySelector("#preview-panel"),{timeout:5000});
      if(await page.locator(".piece-art-frame,.basic-ccfolia-preview,.preview-lines").count()) throw new Error("再格納後にプレビュー表示が残っています");
      await snap("basic-workspace-preview-recollapsed","共通プレビューを再格納し、基本画面の作業領域が戻った状態");
    });
    for(const label of ["ホーム","ショップ","記録","設定","使い方"]) {
      await attempt("section-"+label,async()=>{
        const navHover = page.locator(".rail-item").filter({hasText:label}).first();
        if (!mobile && await visible(navHover)) {
          await navHover.hover().catch(()=>{});
          await snap("navigation-hover-"+label,"デスクトップ：主ナビゲーション「"+label+"」のホバー状態");
        }
        await go(label);
        await snap("section-"+label,"主要セクション: "+label);
        if (mobile) {
          const expectedNavLabel = label === "ホーム" ? "ホーム"
            : ["ショップ", "設定", "使い方"].includes(label) ? "その他"
            : label === "記録" ? "記録" : null;
          if (expectedNavLabel) {
            const currentNavItem = page.locator(".btype-mobile-bottom-nav button.is-active").filter({ hasText: expectedNavLabel }).first();
            if (!(await visible(currentNavItem))) throw new Error("モバイルナビの現在地が表示されていません: " + label);
            await snap("mobile-navigation-current-" + label, "モバイルナビの現在地: " + expectedNavLabel);
          }
        }
        if(label==="ショップ") {
          const categoryCards=page.locator(".btype-shop-category-card");
          const expectedCategories=[
            ["persona","人格"],["support","サポート"],["ego","E.G.O"],
            ["spirit","精神"],["item","アイテム"],["gacha","ガチャ"]
          ];
          if(await categoryCards.count()!==expectedCategories.length) {
            throw new Error("ショップトップに6つのカテゴリカードが揃っていません");
          }
          await snap("shop-category-hub","ショップ：6カテゴリを常時表示する選択ホーム");
          for(const [id,labelText] of expectedCategories) {
            const category=page.locator('.btype-shop-category-card[data-category="'+id+'"]').first();
            if(!(await visible(category))) throw new Error("ショップカテゴリカードが見つかりません: "+labelText);
            await click(category);
            const selected=(await page.locator(".btype-shop-catalog-heading h1").innerText().catch(()=>"")).trim();
            if(selected!==labelText) throw new Error(labelText+"カテゴリのカードから正しい一覧へ遷移しません: "+selected);
            if(await page.locator(".shop-tabs").count()!==0) throw new Error("ショップ一覧でカテゴリタブが重複表示されています");
            await snap("shop-category-"+id,"ショップ分類: "+labelText);
            if(id==="persona") {
              const personaCards=page.locator(".shop-persona-card");
              if(await personaCards.count()===0) throw new Error("人格ショップのビルド統一カードが表示されません");
              await snap("shop-persona-card-layout","ショップ人格カテゴリ：ビルドと統一したカード表示");
            }
            const back=page.locator(".btype-shop-categories-trigger").first();
            if(!(await visible(back))) throw new Error("ショップカテゴリから戻る入口がありません");
            await click(back);
            if(!(await visible(page.locator(".btype-shop-category-grid")))) throw new Error("ショップカテゴリホームへ戻れません");
          }
          const personaCategory=page.locator('.btype-shop-category-card[data-category="persona"]').first();
          await click(personaCategory);
          await snap("shop-catalog-entry","カテゴリカードから通常人格一覧へ直接移動");
          if(await page.locator(".shop-tabs").count()!==0) throw new Error("ショップの商品一覧に重複カテゴリタブがあります");
          if(!(await visible(page.locator(".btype-shop-categories-trigger")))) throw new Error("ショップカテゴリ一覧へ戻る操作が見つかりません");
        }
        if(label==="記録") {
          const resultsEntry=page.locator(".btype-record-task-card").filter({hasText:"リザルト／収支"}).first();
          if(!(await visible(resultsEntry))) throw new Error("B案の記録トップにリザルト／収支の入口がありません");
          await click(resultsEntry);
          await snap("record-ledger-entry","B案の記録トップからリザルト／収支へ移動");
          const toggle=page.locator(".ledger-import-toggle").first();
          if(!(await visible(toggle))) throw new Error("「記録 > リザルトを記録 > 取り込む」ボタンが見つかりません");
          await click(toggle);
          await snap("record-import-menu","記録の取り込みメニュー（3つの入口）");

          const textButton=page.locator(".ledger-import-menu button").filter({hasText:/^テキスト流し込み$/}).first();
          if(!(await visible(textButton))) throw new Error("リザルトのテキスト流し込みメニュー項目が表示されません");
          await click(textButton);
          // The current UI renders import tools as .ledger-gara-wrap blocks;
          // it does not assign the former #ledger-text-import-panel id.
          const textPanel=page.locator("#ledger-text-import-panel");
          await textPanel.waitFor({state:"visible",timeout:5000});
          const textArea=textPanel.locator("textarea.ledger-textarea").first();
          await textArea.waitFor({state:"visible",timeout:5000});
          const textState=await textPanel.evaluate((el)=> {
            const r=el.getBoundingClientRect();
            const input=el.querySelector("textarea.ledger-textarea");
            const ir=input?.getBoundingClientRect();
            return {panelTop:Math.round(r.top),panelBottom:Math.round(r.bottom),inputTop:ir?Math.round(ir.top):null,inputFocused:document.activeElement===input,viewportHeight:innerHeight};
          });
          if(textState.panelTop >= textState.viewportHeight - 24 || textState.inputTop === null || textState.inputTop >= textState.viewportHeight - 36 || !textState.inputFocused) {
            throw new Error("テキスト流し込みを開いた後も入力欄が画面内へ移動・フォーカスされていません: "+JSON.stringify(textState));
          }
          await snap("record-result-text-import","テキスト流し込みを開き、自動スクロール後の入力欄が見える状態");
          await textArea.fill("【シナリオA】\n報酬｜LP:150/自我の欠片:70/人格抽出チケットx1\n購入｜人格抽出x2(100LP)/EGO購入-TETH[鬼退治](75欠片)\n追加購入｜壊し砕く打撃(150LP)");
          await page.waitForTimeout(250);
          await snap("record-result-text-import-preview","例文を入力し、解析結果・候補を確認する状態（確定しない）");
          const closeText= textPanel.getByRole("button",{name:"閉じる",exact:true}).first();
          if(!(await visible(closeText))) throw new Error("テキスト流し込みを閉じるボタンがありません");
          await click(closeText);

          if(await visible(toggle)) await click(toggle);
          const glass=page.locator(".ledger-import-menu button").filter({hasText:"硝子窓から一括取り込む"}).first();
          if(!(await visible(glass))) throw new Error("硝子窓から一括取り込む入口が表示されません");
          await click(glass);
          const glassPanel=page.locator("#ledger-glass-import-panel");
          await glassPanel.waitFor({state:"visible",timeout:5000});
          const glassMetrics=await glassPanel.evaluate((el)=>{const r=el.getBoundingClientRect(),input=el.querySelector("textarea.gara-url-list"),ir=input?.getBoundingClientRect();return {top:Math.round(r.top),height:Math.round(r.height),inputTop:ir?Math.round(ir.top):null,inputFocused:!!input&&document.activeElement===input,viewportHeight:innerHeight};});
          if(glassMetrics.top >= glassMetrics.viewportHeight - 40 || glassMetrics.inputTop === null || glassMetrics.inputTop >= glassMetrics.viewportHeight - 36 || !glassMetrics.inputFocused) throw new Error("硝子窓取り込みパネルが画面内へ移動・フォーカスされません: "+JSON.stringify(glassMetrics));
          await snap("record-result-glass-import","硝子窓から一括取り込むパネルを開いた状態（適用しない）");
          const closeGlass=glassPanel.getByRole("button",{name:"閉じる",exact:true}).first();
          if(await visible(closeGlass)) await click(closeGlass);

          if(await visible(toggle)) await click(toggle);
          const roster=page.locator(".ledger-import-menu button").filter({hasText:/所持人格リストを取り込む/}).first();
          if(!(await visible(roster))) throw new Error("所持人格リスト取り込みの入口が表示されません");
          await click(roster);
          const held=page.locator(".ledger-held-paste").first();
          await held.waitFor({state:"visible",timeout:5000});
          const heldRect=await held.boundingBox();
          const heldFocused=await held.evaluate(el=>document.activeElement===el);
          if(!heldRect || heldRect.y >= (page.viewportSize()?.height||844)-36 || !heldFocused) throw new Error("所持人格リストの入力欄が画面内へスクロール・フォーカスされません: "+JSON.stringify({rect:heldRect,heldFocused}));
          await snap("record-roster-import","所持人格リストの入力欄が見える状態（保存しない）");
          const heldPanel=page.locator(".ledger-gara-wrap").filter({has:held}).last();
          const heldClose=heldPanel.getByRole("button",{name:"閉じる",exact:true}).first();
          if(await visible(heldClose)) await click(heldClose);

          // Audit every owned-library category through the same real tab bar.
          const libraryTabs=page.locator(".record-tabbar .owned-library-bar [role='tab']");
          const libraryCount=await libraryTabs.count();
          if(libraryCount<6) throw new Error("記録・所持品の6カテゴリタブが揃っていません: "+libraryCount);
          for(let i=0;i<libraryCount;i++){
            const tab=libraryTabs.nth(i), label=(await tab.innerText()).trim();
            await click(tab);
            if(await tab.getAttribute("aria-selected")!=="true") throw new Error("記録タブの選択状態が更新されません: "+label);
            await snap("record-library-"+label,"記録・所持品のカテゴリ："+label);
          }
          const ledgerTab=libraryTabs.filter({hasText:"リザルト"}).first();
          if(await visible(ledgerTab)) await click(ledgerTab);
        }
        if(label==="使い方") {
          const openGuide=page.getByRole("button",{name:"操作ガイドを検索",exact:true}).first();
          if(await visible(openGuide)){await click(openGuide);await snap("help-guide-entry","B案の使い方トップから検索ガイドへ移動");}
          const search=page.locator("#guide-search-input").first();
          if(await visible(search)) {
            await search.fill("アカウント"); await snap("help-search-results","使い方ガイド内検索");
            const first=page.locator(".guide-index-toggle").filter({hasText:/アカウント/}).first();
            if(await visible(first)) { await click(first); await snap("help-expanded-entry","使い方の詳細を展開"); }
          }
        }

        if(label==="設定" || label==="詳細設定") {
          const openDetails=page.locator(".btype-settings-task-list .btype-task-row").filter({hasText:"ステータス・出力順"}).first();
          if(await visible(openDetails)){await click(openDetails);await snap("settings-detail-entry","B案の詳細設定トップからステータス・計算式の編集へ移動");}
          await snap("settings-status-workspace","詳細設定：ステータス一覧・編集・出力順");
          const disclosures=page.locator("details.settings-major, details.settings-disclosure");
          const disclosureCount=await disclosures.count();
          if(disclosureCount===0) throw new Error("詳細設定の折り畳みセクションが見つかりません");
          // Some disclosure panels are nested inside another collapsed panel.
          // Repeat passes so newly revealed summaries are included, but never click hidden descendants.
          let totalOpened=0;
          for(let pass=0;pass<4;pass++){
            let opened=0;
            for(let i=0;i<disclosureCount;i++){
              const details=disclosures.nth(i), summary=details.locator("summary").first();
              if(!(await summary.count())) continue;
              const reachable=await details.evaluate(el=>{
                for(let node=el.parentElement;node;node=node.parentElement){
                  if(node.tagName==="DETAILS" && !node.open) return false;
                }
                return true;
              });
              if(!reachable) continue;
              const isOpen=await details.evaluate(el=>el.open);
              if(isOpen) continue;
              const labelText=(await summary.innerText()).trim();
              // Mobile bottom navigation can cover a disclosure that is below the fold.
              // Scroll it into the actual viewport and use a normal user-like click;
              // force-clicking an off-screen summary can report a false expansion failure.
              await summary.scrollIntoViewIfNeeded({timeout:4000});
              await click(summary);
              if(!(await details.evaluate(el=>el.open))) throw new Error("設定セクションを展開できません: "+labelText);
              await snap("settings-disclosure-"+labelText,"詳細設定のセクションを展開："+labelText);
              opened++; totalOpened++;
            }
            if(!opened) break;
          }
          audit.settingsDisclosurePanels=(audit.settingsDisclosurePanels||0)+totalOpened;
          if(totalOpened===0) throw new Error("詳細設定の折り畳み項目を1つも展開できませんでした");
          await attempt("build-basic-formula-create-insert-preview-delete", async () => {
            await go("ビルド");
            const basicTab = page.locator("#btab-baseinfo").first();
            await basicTab.waitFor({ state: "visible", timeout: 8000 });
            await click(basicTab);
            const formulasTab = page.locator("#build-params-tab-formulas").first();
            await formulasTab.waitFor({ state: "visible", timeout: 8000 });
            await click(formulasTab);
            const workspace = page.locator(".build-formula-panel");
            await workspace.waitFor({ state: "visible", timeout: 8000 });
            await snap("build-basic-formula-workspace", "ビルド / 基本：カスタム代入式の編集と保存先を確認できる状態");
            const add = workspace.getByRole("button", { name: "式を追加", exact: true }).first();
            await add.waitFor({ state: "visible", timeout: 5000 });
            const before = await workspace.locator(".formula-custom-card").count();
            await click(add);
            const card = workspace.locator(".formula-custom-card").last();
            await card.waitFor({ state: "visible", timeout: 5000 });
            const name = "UI監査式-" + Date.now();
            await card.locator('input[aria-label$="式の名前"]').fill(name);
            const expression = card.locator("textarea.formula-expression-input");
            await expression.fill("{共鳴}+2");
            const refs = card.locator("details.formula-reference-disclosure");
            const refSummary = refs.locator("summary").first();
            await click(refSummary);
            const resonance = refs.locator(".formula-reference-chip").filter({ hasText: "共鳴" }).first();
            await resonance.waitFor({ state: "visible", timeout: 5000 });
            await click(resonance);
            const value = await expression.inputValue();
            if (value !== "{共鳴}+2+{共鳴}") throw new Error("参照項目を既存式の末尾へ正しく挿入できません: " + value);
            const ready = await card.locator(".formula-ready").innerText();
            if (ready.trim() !== "出力できます") throw new Error("有効な式が出力可能として表示されません: " + ready);
            const output = await card.locator(".formula-effective-preview code").innerText();
            if (output !== value) throw new Error("実際の出力式プレビューが編集内容と一致しません: " + output);
            await snap("formula-editor-reference-preview", "代入式編集：組込式・カスタム式・参照項目・出力式。参照項目の挿入後、実際の出力式を確認できる状態");
            await click(card.locator(".formula-delete-button"));
            if (await workspace.locator(".formula-custom-card").count() !== before) {
              throw new Error("テスト用カスタム式を削除できません");
            }
            await snap("formula-editor-delete-complete", "テスト用のカスタム式を削除し、編集前の一覧へ戻した状態");
            await go("ホーム");
          });
        }
      });
    }
    await attempt("import-router-all-destinations",async()=>{
      const trigger=(page.viewportSize()?.width||1440)<=640
        ? page.locator(".btype-mobile-bottom-nav button").filter({hasText:"取込"}).first()
        : page.locator(".rail-import-item").first();
      if(!(await visible(trigger))) throw new Error("データ取り込みの共通入口が見つかりません");
      await click(trigger);
      const dialog=page.locator(".import-router");
      await dialog.waitFor({state:"visible",timeout:5000});
      const options=dialog.locator(".import-router-option");
      if(await options.count()!==4) throw new Error("取り込み先の選択肢が4種類ではありません");
      await snap("import-router-choice","共通のデータ取り込み先選択ダイアログ");
      for(const id of ["persona","result","garasumado","owned"]){
        const option=options.filter({hasText:
          id==="persona"?"人格データの本文":
          id==="result"?"リザルト・購入履歴":
          id==="garasumado"?"硝子窓のキャラクター全体":"所持人格名の一覧"
        }).first();
        if(!(await visible(option))) throw new Error("取り込み先がありません: "+id);
        await click(option);
        await snap("import-router-destination-"+id,"共通取り込み口から選択した遷移先："+id);
        await closeOverlay();
        if(id!=="owned" && id!=="garasumado") await go("ホーム");
        if(id==="garasumado") await go("ホーム");
        if(id!=="owned" || id==="owned") {
          const nextTrigger=(page.viewportSize()?.width||1440)<=640
            ? page.locator(".btype-mobile-bottom-nav button").filter({hasText:"取込"}).first()
            : page.locator(".rail-import-item").first();
          if(id!=="owned") { await click(nextTrigger); await dialog.waitFor({state:"visible",timeout:5000}); }
        }
      }
      await closeOverlay();
    });
    await attempt("record-reward-item-and-persona-regressions",async()=>{
      await go("記録");
      const resultsEntry=page.locator(".btype-record-task-card").filter({hasText:"リザルト／収支"}).first();
      await resultsEntry.waitFor({state:"visible",timeout:5000});
      await click(resultsEntry);
      const queueTrigger=page.locator(".ledger-command-bar button[aria-haspopup='dialog']").first();
      await queueTrigger.waitFor({state:"visible",timeout:5000});
      await click(queueTrigger);
      const queueDrawer=page.locator(".ledger-queue-drawer");
      await queueDrawer.waitFor({state:"visible",timeout:5000});
      await snap("ledger-unclassified-drawer","リザルト一覧の途中から開いた未分類オブジェクトパネル");
      await click(queueDrawer.locator(".ledger-queue-drawer-close"));
      const assignedResult=page.locator(".ledger-card-wrap").filter({hasText:"UI監査用セッション"}).first();
      const assignedDetails=assignedResult.locator(".ledger-result-details");
      await click(assignedDetails.locator("summary").first());
      const assignedActions=assignedDetails.locator(".ledger-result-object-actions").first();
      await click(assignedActions.locator("summary").first());
      const assignedMove=assignedActions.locator(".ledger-row-move-action").first();
      await assignedMove.waitFor({state:"visible",timeout:5000});
      await click(assignedMove);
      const destinationDrawer=page.locator(".ledger-classification-overlay");
      await destinationDrawer.waitFor({state:"visible",timeout:5000});
      const destinationSearch=destinationDrawer.locator('.ledger-classification-targets-pane [aria-label="移動先のリザルトを検索"]');
      await destinationSearch.waitFor({state:"visible",timeout:5000});
      await snap("ledger-entry-destination-search","割り当て済み明細から開いた全リザルト対象の移動先検索");
      await click(destinationDrawer.locator(".ledger-queue-move-target"));
      const unclassifiedEntry=destinationDrawer.locator(".ledger-queue-item").filter({hasText:"包帯"}).first();
      await unclassifiedEntry.waitFor({state:"visible",timeout:5000});
      await snap("ledger-unclassified-drawer-populated","リザルトから解除した明細が未分類ドロワーへ戻った状態");
      const originalDestination=destinationDrawer.locator(".ledger-classification-target").filter({hasText:"UI監査用セッション"}).first();
      await originalDestination.waitFor({state:"visible",timeout:5000});
      if ((page.viewportSize()?.width || 1440) > 640) {
        /* PC/tablet: the queue handle itself must carry the selected object to the result target. */
        const dragHandle=unclassifiedEntry.locator(".ledger-queue-drag-handle").first();
        await dragHandle.dragTo(originalDestination);
      } else {
        /* Phone: use the explicit select -> search -> tap route instead of native HTML D&D. */
        await click(unclassifiedEntry.getByRole("button",{name:"移動先：包帯",exact:true}));
        const reassignmentSearch=destinationDrawer.locator('.ledger-classification-targets-pane [aria-label="移動先のリザルトを検索"]');
        await reassignmentSearch.waitFor({state:"visible",timeout:5000});
        await reassignmentSearch.fill("UI監査用セッション");
        await click(originalDestination);
      }
      /* useAppState persists mutations after a 400ms debounce */
      await page.waitForTimeout(550);
      const restoredAssignment=await page.evaluate(()=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        return (saved.entries||[]).some(entry=>entry.name==="包帯"&&entry.resultId&&
          (saved.results||[]).some(result=>result.id===entry.resultId&&result.name==="UI監査用セッション"));
      });
      if(!restoredAssignment) throw new Error("未分類から元のリザルトへの再割り当てが保存されません");
      await snap("ledger-entry-reassigned-from-queue","未分類ドロワーの検索から元のリザルトへ再割り当てした状態");
      await click(destinationDrawer.locator(".ledger-queue-drawer-close"));
      const cancelMove=page.locator(".ledger-move-mode button").first();
      if(await visible(cancelMove)) await click(cancelMove);
      const initialCard=page.locator(".ledger-card-wrap").filter({hasText:"初期作成"}).first();
      await initialCard.waitFor({state:"visible",timeout:5000});
      await click(initialCard.locator(".ledger-card-edit-btn").first());
      const initialEditorCard=page.locator(".ledger-card-wrap.is-editing").last();
      await initialEditorCard.waitFor({state:"visible",timeout:5000});
      await snap("ledger-initial-persona-edit","テスト用アカウントの初期作成リザルト編集");
      const initialCandidate=audit.seed?.sample?.initialPersonaCandidate;
      if(!initialCandidate?.mode || !initialCandidate?.no) throw new Error("初期人格QA候補をseedから取得できません");
      /* 同じ初期リザルト内に既存チケット消費があっても、「指定購入」なら初期分を別に消費する。 */
      await initialEditorCard.locator('[aria-label="初期人格の入手方法"]').selectOption("selected");
      const initialPersonaSearch=initialEditorCard.locator('[aria-label="最初に得た人格をDBから検索"]');
      await initialPersonaSearch.fill(initialCandidate.name||String(initialCandidate.no));
      const initialPersonaOption=initialEditorCard.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:initialCandidate.name}).first();
      await initialPersonaOption.waitFor({state:"visible",timeout:5000});
      await click(initialPersonaOption);
      await snap("ledger-initial-persona-selected","初期人格を選択した状態。保存前の確認");
      await click(initialEditorCard.getByRole("button",{name:"保存：初期作成",exact:true}));
      await page.waitForTimeout(450);
      const initialCheck=await page.evaluate((candidate)=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const initial=(saved.results||[]).find((result)=>result.id==="res-initial");
        const owned=(saved.roster?.personas||[]).some((entry)=>entry.mode===candidate.mode&&String(entry.no)===String(candidate.no));
        const ticketIncome=(saved.results||[]).reduce((sum,result)=>sum+(Number(result.income?.tickets?.persona)||0),0);
        const ticketUse=(saved.entries||[]).reduce((sum,entry)=>sum+(Number(entry.tickets?.persona)||0),0);
        return {owned,initialPersona:initial?.initialPersona||null,acquisitions:initial?.personaAcquisitions||[],personaTicketBalance:Math.max(0,ticketIncome-ticketUse)};
      },initialCandidate);
      if(!initialCheck.owned) throw new Error("初期人格を保存したのに所持ライブラリへ追加されていません: "+JSON.stringify(initialCheck));
      if(initialCheck.initialPersona?.no!==String(initialCandidate.no)) throw new Error("初期人格の取得記録が保存されていません: "+JSON.stringify(initialCheck));
      if(!initialCheck.acquisitions.some((entry)=>entry.mode===initialCandidate.mode&&String(entry.no)===String(initialCandidate.no))) throw new Error("初期人格が取得証跡にも反映されていません");
      if(initialCheck.personaTicketBalance!==0) throw new Error("指定購入の初期人格で初期チケットが別途消費されていません（または過剰消費です）: "+JSON.stringify(initialCheck));
      await snap("ledger-initial-persona-owned","初期人格の保存後、所持と取得記録が一致した状態");

      const historicalCard=page.locator(".ledger-card-wrap").filter({hasText:"UI監査用セッション"}).first();
      await click(historicalCard.locator(".ledger-card-edit-btn").first());
      /* 編集開始後は見出しが input に置き換わるため、
         名前のテキスト検索ではなく編集中フラグからカードを取り直す。 */
      const historicalEditorCard=page.locator(".ledger-card-wrap.is-editing").last();
      await historicalEditorCard.waitFor({state:"visible",timeout:5000});
      await click(historicalEditorCard.locator(".ledger-history-editor-disclosure > summary"));
      const historicalEgoCandidate=await page.evaluate(()=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const record=(saved.results||[]).find(result=>result.id==="ui-audit-result-1");
        const recorded=new Set((record?.egoAcquisitions||[]).map(entry=>String(entry.rank||"").toUpperCase()+":"+String(entry.no)));
        const rows=[...new Map((window.DB?.egos||[])
          .filter(row=>row?.rank&&row?.no!=null&&row?.name)
          .map(row=>{
            const rank=String(row.rank).trim().toUpperCase();
            const no=String(row.no).trim();
            return [rank+":"+no,{rank,no,name:String(row.name)}];
          })).values()];
        return rows.find(row=>row.rank&&row.no&&row.name&&!recorded.has(row.rank+":"+row.no))||null;
      });
      if(!historicalEgoCandidate) throw new Error("過去リザルトE.G.Oテスト用の未記録DB候補を取得できません");
      const historicalLedgerEntryCount=await page.evaluate(()=>((window.LBT_accounts?.loadActive?.()||{}).entries||[]).length);
      const historicalEgoSearch=historicalEditorCard.locator('[aria-label="このリザルトで取得したE.G.OをDBから検索"]');
      await historicalEgoSearch.fill("No."+historicalEgoCandidate.no);
      const historicalEgoOption=historicalEditorCard.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:historicalEgoCandidate.rank})
        .filter({hasText:"No."+historicalEgoCandidate.no}).first();
      await historicalEgoOption.waitFor({state:"visible",timeout:5000});
      await click(historicalEgoOption);
      const historicalCandidate=audit.seed?.sample?.historicalPersonaCandidate;
      if(!historicalCandidate?.mode || !historicalCandidate?.no) throw new Error("履歴人格QA候補をseedから取得できません");
      const historicalPersonaSearch=historicalEditorCard.locator('[aria-label="このリザルトで取得した人格をDBから検索"]');
      await historicalPersonaSearch.fill(historicalCandidate.name||String(historicalCandidate.no));
      const historicalPersonaOption=historicalEditorCard.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:historicalCandidate.name}).first();
      await historicalPersonaOption.waitFor({state:"visible",timeout:5000});
      await click(historicalPersonaOption);
      await snap("ledger-historical-persona-draft","過去リザルトへ複数取得人格を追加した編集状態");
      await click(historicalEditorCard.getByRole("button",{name:"保存：UI監査用セッション",exact:true}));
      await page.waitForTimeout(450);
      const historicalCheck=await page.evaluate(({candidate,egoCandidate})=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const record=(saved.results||[]).find((result)=>result.id==="ui-audit-result-1");
        const owned=(saved.roster?.personas||[]).some((entry)=>entry.mode===candidate.mode&&String(entry.no)===String(candidate.no));
        const egoOwned=(saved.roster?.egos||[]).some(entry=>String(entry.rank).toUpperCase()===egoCandidate.rank&&String(entry.no)===egoCandidate.no);
        return {
          owned,
          acquisitions:record?.personaAcquisitions||[],
          egoOwned,
          egoAcquisitions:record?.egoAcquisitions||[],
          ledgerEntries:(saved.entries||[]).length
        };
      },{candidate:historicalCandidate,egoCandidate:historicalEgoCandidate});
      if(!historicalCheck.owned||!historicalCheck.acquisitions.some((entry)=>entry.mode===historicalCandidate.mode&&String(entry.no)===String(historicalCandidate.no))) {
        throw new Error("過去リザルトの取得人格が所持・取得証跡へ反映されません: "+JSON.stringify(historicalCheck));
      }
      if(!historicalCheck.egoOwned||!historicalCheck.egoAcquisitions.some(entry=>entry.rank===historicalEgoCandidate.rank&&String(entry.no)===historicalEgoCandidate.no)) {
        throw new Error("過去リザルトのE.G.O取得が履歴・所持へ反映されません: "+JSON.stringify(historicalCheck));
      }
      if(historicalCheck.ledgerEntries!==historicalLedgerEntryCount) {
        throw new Error("過去リザルトの無償E.G.O追加で購入明細が作成されました: "+JSON.stringify({before:historicalLedgerEntryCount,after:historicalCheck.ledgerEntries}));
      }
      await snap("ledger-historical-persona-saved","過去リザルトの取得人格・E.G.Oが所持へ反映された状態");

      const name="QA報酬アイテム・人格入力テスト";
      const entryCard=page.locator(".ledger-result-entry-card").first();
      if(!(await visible(entryCard))) throw new Error("新規リザルトの入力フォームが表示されていません");
      const entryToggle=entryCard.locator(".ledger-new-entry-toggle");
      if(await entryToggle.getAttribute("aria-expanded")!=="true") await click(entryToggle);
      await entryCard.locator(".ledger-result-entry-body").waitFor({state:"visible",timeout:5000});
      await entryCard.evaluate(el=>{
        el.scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});
        const topbarBottom=document.querySelector(".topbar")?.getBoundingClientRect().bottom??48;
        const rect=el.getBoundingClientRect();
        const shift=topbarBottom+12-rect.top;
        if(shift<=0)return;
        let parent=el.parentElement;
        while(parent&&parent!==document.body){
          const style=getComputedStyle(parent);
          if(/auto|scroll/.test(style.overflowY)&&parent.scrollHeight>parent.clientHeight+1){
            parent.scrollTop=Math.max(0,parent.scrollTop-shift);
            return;
          }
          parent=parent.parentElement;
        }
        window.scrollBy(0,-shift);
      });
      await page.waitForTimeout(80);
      const entryLayout=await page.evaluate(()=>{
        const card=document.querySelector(".ledger-result-entry-card");
        const cardRect=card?.getBoundingClientRect();
        const section=card?.querySelector(".ledger-result-entry-section");
        const body=card?.querySelector(".ledger-result-entry-body");
        const labels=[...(section?.querySelectorAll(".ledger-result-input-field")||[])].map(label=>{
          const input=label.querySelector("input");
          const span=label.querySelector("span");
          const r=input?.getBoundingClientRect();
          return {
            label:(span?.textContent||"").trim(),
            inputWidth:r?.width||0,
            inputLeft:r?.left??null,
            inputRight:r?.right??null,
            visible:!!input&&!!span&&r?.width>0&&r?.height>0
          };
        });
        const ticketGrid=card?.querySelector(".ledger-result-entry-ticket-section .ledger-ticket-grid");
        const ticketColumns=ticketGrid?getComputedStyle(ticketGrid).gridTemplateColumns.trim().split(/\s+/).length:0;
        const ticketRect=(element)=>{
          if(!element)return null;
          const r=element.getBoundingClientRect();
          return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};
        };
        const packSelectField=ticketGrid?.querySelector(".ledger-ticket-field--pack-select");
        const packCountField=ticketGrid?.querySelector(".ledger-ticket-field--pack-count");
        const packSelect=packSelectField?.querySelector("select");
        const packSelectLabel=packSelectField?.querySelector("span");
        const packCountLabel=packCountField?.querySelector("span");
        const commonTicketWidths=[...(ticketGrid?.querySelectorAll(".ledger-ticket-field--common")||[])]
          .map(field=>field.getBoundingClientRect().width);
        const progress=card?.querySelector(".ledger-result-progress");
        const progressRect=progress?.getBoundingClientRect();
        const progressGrid=progress?.querySelector(".ledger-result-progress-steps");
        const progressGridStyle=progressGrid?getComputedStyle(progressGrid):null;
        const progressSteps=[...(progressGrid?.querySelectorAll(".ledger-result-step")||[])].map(button=>{
          const r=button.getBoundingClientRect();
          const note=button.querySelector(".ledger-result-step-copy small");
          return {
            active:button.classList.contains("is-active"),
            left:r.left,
            right:r.right,
            height:r.height,
            noteDisplay:note?getComputedStyle(note).display:"missing"
          };
        });
        return {
          exists:!!card,
          cardTop:cardRect?.top??null,
          viewportHeight:innerHeight,
          topbarBottom:document.querySelector(".topbar")?.getBoundingClientRect().bottom??48,
          viewportWidth:innerWidth,
          documentWidth:document.documentElement.scrollWidth,
          bodyWidth:body?.getBoundingClientRect().width||0,
          labels,
          ticketColumns,
          ticketFields:{
            commonCount:commonTicketWidths.length,
            commonMaxWidth:commonTicketWidths.length?Math.max(...commonTicketWidths):0,
            grid:ticketRect(ticketGrid),
            packSelect:ticketRect(packSelectField),
            packSelectControl:ticketRect(packSelect),
            packSelectValue:packSelect?.value||"",
            packSelectTitle:packSelect?.title||"",
            packSelectLabel:packSelectLabel?.textContent?.trim()||"",
            packCount:ticketRect(packCountField),
            packCountLabel:packCountLabel?.textContent?.trim()||""
          },
          progress:progressRect?{
            left:progressRect.left,
            right:progressRect.right,
            width:progressRect.width,
            height:progressRect.height,
            stepCount:progressSteps.length,
            columns:progressGridStyle?progressGridStyle.gridTemplateColumns.trim().split(/\s+/).length:0,
            steps:progressSteps
          }:null
        };
      });
      if(!entryLayout.exists || entryLayout.cardTop===null || entryLayout.cardTop<entryLayout.topbarBottom+8
        || entryLayout.cardTop>entryLayout.viewportHeight-120 || entryLayout.labels.length!==4
        || entryLayout.labels.some(field=>!field.visible || !field.label || field.inputWidth<80)
        || (view.startsWith("mobile") && (entryLayout.documentWidth>entryLayout.viewportWidth+2
          || entryLayout.labels.some(field=>field.inputLeft<0 || field.inputRight>entryLayout.viewportWidth+1)
          || entryLayout.ticketColumns!==2
           || !entryLayout.ticketFields.packSelect || !entryLayout.ticketFields.packCount
           || entryLayout.ticketFields.packSelect.left<0
           || entryLayout.ticketFields.packSelect.right>entryLayout.viewportWidth+1
           || entryLayout.ticketFields.packCount.left<0
           || entryLayout.ticketFields.packCount.right>entryLayout.viewportWidth+1
           || !entryLayout.ticketFields.grid
           || entryLayout.ticketFields.packSelect.left<entryLayout.ticketFields.grid.left-1
           || entryLayout.ticketFields.packSelect.right>entryLayout.ticketFields.grid.right+1
           || entryLayout.ticketFields.packCount.left<entryLayout.ticketFields.grid.left-1
           || entryLayout.ticketFields.packCount.right>entryLayout.ticketFields.grid.right+1
           || entryLayout.ticketFields.packSelect.width<entryLayout.ticketFields.grid.width-1
           || entryLayout.ticketFields.packCount.width<entryLayout.ticketFields.grid.width-1))
        || (!view.startsWith("mobile") && (!entryLayout.ticketFields.packSelect
           || !entryLayout.ticketFields.packCount
           || entryLayout.ticketFields.commonCount!==3
           || entryLayout.ticketFields.packSelect.width<entryLayout.ticketFields.commonMaxWidth*1.7
           || entryLayout.ticketFields.packSelectTitle!==entryLayout.ticketFields.packSelectValue
           || entryLayout.ticketFields.packCountLabel!=="パック抽出チケット（枚数）"))
         || (view==="mobile-narrow" && (!entryLayout.progress || entryLayout.progress.stepCount!==4
          || entryLayout.progress.columns!==2
          || entryLayout.progress.steps.some(step=>step.height<44
            || step.left<entryLayout.progress.left-1 || step.right>entryLayout.progress.right+1)
          || entryLayout.progress.steps.some(step=>step.active
            ? step.noteDisplay==="none" || step.noteDisplay==="missing"
            : step.noteDisplay!=="none")))) {
        throw new Error("新規リザルトの基本入力／320px進捗カードの幅・高さ・説明表示が期待どおりではありません: "+JSON.stringify(entryLayout));
      }
      await snap("ledger-result-entry-layout","新規リザルト記録フォームの基本情報・獲得チケット入力欄");
      const nameInput=page.getByRole("textbox",{name:"リザルトの名称",exact:true});
      await nameInput.fill(name);
      const rewardCandidate=await page.evaluate(()=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const owned=new Set((saved.roster?.personas||[]).map(entry=>entry.mode+":"+String(entry.no)));
        const candidates=[
          ...(window.DB?.normal_personas||[]).map(row=>({mode:"n",no:String(row.no??""),name:String(row.name||"")})),
          ...(window.DB?.tokui_personas||[]).map(row=>({mode:"t",no:String(row.no??""),name:String(row.name||"")}))
        ];
        return candidates.find(row=>row.no&&row.name&&!owned.has(row.mode+":"+row.no))||null;
      });
      if(!rewardCandidate) throw new Error("新規報酬人格テスト用の未所持人格をDBから選べません");
      const rewardBaseline=await page.evaluate(()=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const balance=window.LBT_computeLedgerBalance?.(saved.results||[],saved.entries||[])||{};
        const ticketIncome=(saved.results||[]).reduce((sum,result)=>sum+(Number(result.income?.tickets?.persona)||0),0);
        const ticketUse=(saved.entries||[]).reduce((sum,entry)=>sum+(Number(entry.tickets?.persona)||0),0);
        return {
          lp:Number(balance.lp)||0,
          shards:Number(balance.shards)||0,
          personaTickets:Math.max(0,ticketIncome-ticketUse),
          ledgerEntries:(saved.entries||[]).length
        };
      });
      await click(page.locator(".ledger-result-reward-disclosure > summary"));
      const rewardEgoSection=page.locator('section[aria-label="報酬E.G.O"]');
      const rewardEgoSearch=rewardEgoSection.locator('[aria-label="報酬E.G.OをDBから検索"]');
      await rewardEgoSearch.fill("No."+historicalEgoCandidate.no);
      const rewardEgoOption=rewardEgoSection.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:historicalEgoCandidate.rank})
        .filter({hasText:"No."+historicalEgoCandidate.no}).first();
      await rewardEgoOption.waitFor({state:"visible",timeout:5000});
      await click(rewardEgoOption);
      if(await rewardEgoSection.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:historicalEgoCandidate.rank})
        .filter({hasText:"No."+historicalEgoCandidate.no}).count()!==0) {
        throw new Error("同じリザルトで選択済みのE.G.Oが検索候補に残っています");
      }
      const rewardPersonaSection=page.locator('section[aria-label="報酬人格"]');
      const rewardPersonaSearch=rewardPersonaSection.locator('[aria-label="報酬人格をDBから検索"]');
      /* 所持済みは候補に出ず、選択した人格も同一リザルト内の候補から消える。 */
      const ownedProbe=initialCandidate.name||String(initialCandidate.no);
      await rewardPersonaSearch.fill(ownedProbe);
      const ownedCandidateVisible = await rewardPersonaSection.locator(".ledger-persona-search-results .ledger-persona-search-result").evaluateAll((buttons, candidate) =>
        buttons.some((button) => {
          const name = button.querySelector("span")?.textContent?.trim() || "";
          const detail = button.querySelector("small")?.textContent || "";
          const kind = candidate.mode === "t" ? "特異" : "通常";
          return name === candidate.name && detail.includes(kind) && detail.includes("No." + candidate.no);
        }), initialCandidate);
      if(ownedCandidateVisible) throw new Error("所持済み人格が新規報酬候補に表示されています");
      await rewardPersonaSearch.fill(rewardCandidate.name);
      const rewardPersonaOption=rewardPersonaSection.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:rewardCandidate.name}).first();
      await rewardPersonaOption.waitFor({state:"visible",timeout:5000});
      await click(rewardPersonaOption);
      if(await rewardPersonaSection.locator(".ledger-persona-search-results .ledger-persona-search-result")
        .filter({hasText:rewardCandidate.name}).count()!==0) {
        throw new Error("同じリザルトで選択済みの人格が検索候補に残っています");
      }
      const glassSelect=page.getByLabel("報酬アイテムのカタログ選択");
      await glassSelect.selectOption("resource-glass-shard");
      await page.getByLabel("報酬アイテム数量", {exact:true}).fill("2");
      const newRewardControls=page.locator(".ledger-reward-item-editor .ledger-reward-item-controls").first();
      await click(newRewardControls.getByRole("button",{name:"追加",exact:true}));
      await page.getByLabel("カタログにない報酬アイテム名",{exact:true}).fill("外付け義体");
      await page.getByLabel("報酬アイテム数量",{exact:true}).fill("1");
      await click(newRewardControls.getByRole("button",{name:"追加",exact:true}));
      await snap("ledger-reward-item-draft","硝子の破片とカタログ外の外付け義体を追加した報酬入力欄");
      await click(page.locator(".ledger-result-submit").getByRole("button",{name:"入力した内容をまとめて記録",exact:true}));
      await page.waitForTimeout(500);
      const rewardCheck=await page.evaluate(({name,egoCandidate})=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const record=(saved.results||[]).find((result)=>result.name===name);
        const glass=saved.inventory?.find((item)=>item.itemId==="resource-glass-shard");
        const custom=saved.inventory?.find((item)=>saved.customItems?.some((definition)=>definition.id===item.itemId&&definition.name==="外付け義体"));
        const egoOwned=(saved.roster?.egos||[]).some(entry=>String(entry.rank).toUpperCase()===egoCandidate.rank&&String(entry.no)===egoCandidate.no);
        return {
          record,
          glassQuantity:glass?.quantity||0,
          customQuantity:custom?.quantity||0,
          customDefinitions:saved.customItems||[],
          egoOwned,
          ledgerEntries:(saved.entries||[]).length
        };
      },{name,egoCandidate:historicalEgoCandidate});
      if(!rewardCheck.record?.rewardItems?.some((item)=>item.itemId==="resource-glass-shard"&&item.quantity===2)) throw new Error("硝子の破片が報酬履歴へ保存されません: "+JSON.stringify(rewardCheck));
      if(!rewardCheck.customDefinitions.some((item)=>item.name==="外付け義体")||rewardCheck.customQuantity!==1) throw new Error("カタログ外の外付け義体がカスタム報酬品として所持へ反映されません: "+JSON.stringify(rewardCheck));
      if(rewardCheck.glassQuantity!==2) throw new Error("硝子の破片が所持在庫へ反映されません: "+JSON.stringify(rewardCheck));
      if(!rewardCheck.egoOwned||!rewardCheck.record?.egoAcquisitions?.some(entry=>entry.rank===historicalEgoCandidate.rank&&String(entry.no)===historicalEgoCandidate.no&&entry.source==="reward")) {
        throw new Error("新規リザルトの報酬E.G.Oが既所持品でも履歴へ保存されません: "+JSON.stringify(rewardCheck));
      }
      if(rewardCheck.ledgerEntries!==rewardBaseline.ledgerEntries) {
        throw new Error("報酬E.G.Oの追加で購入明細が作成されました: "+JSON.stringify({before:rewardBaseline.ledgerEntries,after:rewardCheck.ledgerEntries}));
      }
      const personaRewardCheck=await page.evaluate(({name,rewardCandidate})=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const record=(saved.results||[]).find(result=>result.name===name);
        const owned=(saved.roster?.personas||[]).some(entry=>entry.mode===rewardCandidate.mode&&String(entry.no)===rewardCandidate.no);
        const balance=window.LBT_computeLedgerBalance?.(saved.results||[],saved.entries||[])||{};
        const ticketIncome=(saved.results||[]).reduce((sum,result)=>sum+(Number(result.income?.tickets?.persona)||0),0);
        const ticketUse=(saved.entries||[]).reduce((sum,entry)=>sum+(Number(entry.tickets?.persona)||0),0);
        return {
          owned,
          acquisitions:record?.personaAcquisitions||[],
          lp:Number(balance.lp)||0,
          shards:Number(balance.shards)||0,
          personaTickets:Math.max(0,ticketIncome-ticketUse),
          ledgerEntries:(saved.entries||[]).length
        };
      },{name,rewardCandidate});
      if(!personaRewardCheck.owned) throw new Error("新規リザルトの報酬人格が所持ライブラリへ追加されません: "+JSON.stringify(personaRewardCheck));
      if(!personaRewardCheck.acquisitions.some(entry=>entry.mode===rewardCandidate.mode&&String(entry.no)===rewardCandidate.no&&entry.source==="reward")) {
        throw new Error("新規リザルトへ報酬人格の取得証跡が保存されません: "+JSON.stringify(personaRewardCheck));
      }
      if(personaRewardCheck.lp!==rewardBaseline.lp||personaRewardCheck.shards!==rewardBaseline.shards||personaRewardCheck.personaTickets!==rewardBaseline.personaTickets
        || personaRewardCheck.ledgerEntries!==rewardBaseline.ledgerEntries) {
        throw new Error("無償報酬人格・E.G.Oの追加でLP・欠片・チケット・支出明細が変化しました: "+JSON.stringify({before:rewardBaseline,after:personaRewardCheck}));
      }
      await snap("ledger-reward-item-saved","報酬アイテムと報酬人格の履歴・所持在庫が一致した状態");

      const rewardCard=page.locator(".ledger-card-wrap").filter({hasText:name}).first();
      await click(rewardCard.locator(".ledger-card-edit-btn").first());
      const rewardEditorCard=page.locator(".ledger-card-wrap.is-editing").last();
      await rewardEditorCard.waitFor({state:"visible",timeout:5000});
      await click(rewardEditorCard.locator(".ledger-history-editor-disclosure > summary"));
      const prosthesisId="enh-seagull-prosthetic-arm";
      const prosthesisSelect=rewardEditorCard.locator('[aria-label="編集する報酬アイテムのカタログ選択"]');
      if(await prosthesisSelect.locator('option[value="'+prosthesisId+'"]').count()===0) throw new Error("標準カタログの外付け強化義手が選択肢にありません");
      await prosthesisSelect.selectOption(prosthesisId);
      await rewardEditorCard.locator('[aria-label="編集する報酬アイテム数量"]').fill("1");
      await click(rewardEditorCard.locator(".ledger-reward-item-controls").getByRole("button",{name:"追加",exact:true}));
      await snap("ledger-reward-item-edit-draft","既存リザルトへ標準カタログ品を追加する編集画面");
      await click(rewardEditorCard.getByRole("button",{name:"保存："+name,exact:true}));
      await page.waitForTimeout(450);
      const editCheck=await page.evaluate(({name,prosthesisId})=>{
        const saved=window.LBT_accounts?.loadActive?.()||{};
        const record=(saved.results||[]).find((result)=>result.name===name);
        return {rewardItems:record?.rewardItems||[],quantity:saved.inventory?.find((item)=>item.itemId===prosthesisId)?.quantity||0};
      },{name,prosthesisId});
      if(!editCheck.rewardItems.some((item)=>item.itemId===prosthesisId)||editCheck.quantity!==1) throw new Error("既存リザルト編集で標準アイテム報酬が在庫へ反映されません: "+JSON.stringify(editCheck));
      await snap("ledger-reward-item-edit-saved","既存リザルトへの標準アイテム報酬の反映後");
    });
    await attempt("record-200-result-pagination",async()=>{
      /* Previous ledger regression steps may leave the detail tab selected.
         Explicitly return to the Record hub before opening the ledger again.
         This makes the 200-row test independent of whichever tab the preceding
         regression happened to leave selected. */
      const openLedgerFromRecordHub = async () => {
        /* Do not mistake a visible-but-obscured toolbar for an active ledger screen. */
        await closeOverlay();
        /* The preceding ledger regressions often leave the result screen open.
           Reuse it directly; forcing a Home round-trip can fail on layouts where
           the selected Record subsection is already mounted or the launcher is hidden. */
        let toolbar = page.locator(".ledger-results-toolbar").first();
        if (await visible(toolbar)) return toolbar;

        const resultsEntry = page.locator(".btype-record-task-card")
          .filter({hasText:"リザルト／収支"}).first();
        if (!(await visible(resultsEntry))) await go("記録");
        try {
          await resultsEntry.waitFor({state:"visible",timeout:8000});
        } catch (error) {
          const state = await page.evaluate(() => ({
            currentSection: window.LBT_accounts?.loadActive?.()?.ui?.currentSection || "",
            libraryTab: window.LBT_accounts?.loadActive?.()?.ui?.libraryTab || "",
            body: (document.body.innerText || "").slice(0, 900)
          }));
          throw new Error("記録ハブのリザルト入口が見つかりません: " + JSON.stringify(state) + " / " + String(error));
        }
        await click(resultsEntry);
        toolbar = page.locator(".ledger-results-toolbar").first();
        await toolbar.waitFor({state:"visible",timeout:8000});
        return toolbar;
      };
      let ledgerToolbar = await openLedgerFromRecordHub();
      const originalState=await page.evaluate(()=>{
        const current=window.LBT_accounts?.loadActive?.();
        if(!current||!Array.isArray(current.results)) return null;
        const original=JSON.parse(JSON.stringify(current));
        const template=current.results[0]||{
          income:{lp:0,shards:0,tickets:{}},personaAcquisitions:[],egoAcquisitions:[],rewardItems:[],consumedItems:[]
        };
        const baseResults=current.results.slice(0,199);
        const extraCount=Math.max(0,199-baseResults.length);
        const extras=Array.from({length:extraCount},(_,i)=>({
          ...template,
          id:"ui-audit-long-result-"+String(i+1).padStart(3,"0"),
          name:"QA長期リザルト "+String(i+1).padStart(3,"0"),
          date:"2026-11-18",
          income:{...(template.income||{}),lp:0,shards:0,tickets:{...(template.income?.tickets||{}),persona:0,ego:0,choice:0,pack:{}}},
          initialPersona:null,
          personaAcquisitions:[],
          egoAcquisitions:[],
          rewardItems:[],
          consumedItems:[]
        }));
        const finalResult={
          ...template,
          id:"ui-audit-long-result-200",
          name:"QA長期リザルト 200",
          date:"2026-11-18",
          income:{...(template.income||{}),lp:0,shards:0,tickets:{...(template.income?.tickets||{}),persona:0,ego:0,choice:0,pack:{}}},
          initialPersona:null,
          personaAcquisitions:[],
          egoAcquisitions:[],
          rewardItems:[],
          consumedItems:[]
        };
        const next={...current,results:[...baseResults,...extras,finalResult]};
        if(next.results.length!==200) throw new Error("200件の試験リザルトを作成できません: "+next.results.length);
        if(window.LBT_accounts.saveActive(next)!==true) throw new Error("200件の試験リザルトを保存できません");
        return {state:original,searchName:finalResult.name};
      });
      if(!originalState?.state || !originalState?.searchName) throw new Error("試験用アカウントの保存データを取得できません");
      try {
        await page.reload({waitUntil:"domcontentloaded"});
        await restoreAuditAccountAfterReload();
        const toolbar=await openLedgerFromRecordHub();
        const pageNumber=page.locator(".ledger-results-pagination .ledger-results-page-number").first();
        const countText=await toolbar.locator(".ledger-results-count").innerText();
        const firstPage=await pageNumber.innerText();
        const firstPageCards=await page.locator(".ledger-card-wrap").count();
        if(!/200\s*\/\s*200\s*件/.test(countText)||firstPage.trim()!=="1 / 17"||firstPageCards!==12) {
          throw new Error("200件の先頭ページが12件ずつ表示されません: "+JSON.stringify({countText,firstPage,firstPageCards}));
        }
        await snap("ledger-200-results-first-page","200件のリザルトを12件ずつ表示する先頭ページ");
        await click(toolbar.getByRole("button",{name:"最後のページ",exact:true}));
        const lastPage=await pageNumber.innerText();
        const lastPageCards=await page.locator(".ledger-card-wrap").count();
        if(lastPage.trim()!=="17 / 17"||lastPageCards!==8) {
          throw new Error("200件の最終ページへ移動できません: "+JSON.stringify({lastPage,lastPageCards}));
        }
        await snap("ledger-200-results-last-page","200件中の最終ページと末尾8件");
        const search=toolbar.locator('[aria-label="リザルトを検索"]');
        await search.fill(originalState.searchName);
        await page.waitForTimeout(180);
        const searchCount=await toolbar.locator(".ledger-results-count").innerText();
        const searchPage=await pageNumber.innerText();
        const searchCards=await page.locator(".ledger-card-wrap").count();
        if(!/1\s*\/\s*200\s*件/.test(searchCount)||searchPage.trim()!=="1 / 1"||searchCards!==1) {
          throw new Error("200件全体からのリザルト検索が一致しません: "+JSON.stringify({searchCount,searchPage,searchCards}));
        }

        await snap("ledger-200-results-search","200件全体を対象にしたリザルト検索");

        /* 100件の未分類オブジェクトを作り、20件ページ・検索・ページ一括選択・
           1回の帰属変更まで実画面で確認する。state は最後に originalState へ復元する。 */
        await search.fill("");
        await page.waitForTimeout(180);
        const queueSeed = await page.evaluate(() => {
          const current = window.LBT_accounts?.loadActive?.();
          if (!current || !Array.isArray(current.entries)) return null;
          const prefix = "QA未分類オブジェクト";
          const created = Array.from({length:100},(_,index)=>({
            id:"ui-audit-queue-"+String(index+1).padStart(3,"0"),
            kind:"expense",
            name:prefix+" "+String(index+1).padStart(3,"0"),
            cost:{lp:index+1,shards:0},
            tickets:{},
            resultId:null,
            ref:null,
            at:Date.now()+index,
            note:"100件ページング／一括分類の監査用"
          }));
          const next = {...current,entries:[...current.entries,...created]};
          if(window.LBT_accounts.saveActive(next)!==true) throw new Error("100件の未分類オブジェクトを保存できません");
          return {prefix,ids:created.map(entry=>entry.id)};
        });
        if(!queueSeed?.prefix || queueSeed.ids?.length!==100) throw new Error("未分類100件の試験データを作成できません");
        await page.reload({waitUntil:"domcontentloaded"});
        await restoreAuditAccountAfterReload();
        ledgerToolbar = await openLedgerFromRecordHub();
        await ledgerToolbar.locator('[aria-label="リザルトを検索"]').fill("");
        await page.waitForTimeout(180);
        const queueTrigger = page.locator(".ledger-command-bar button[aria-haspopup='dialog']").first();
        await queueTrigger.waitFor({state:"visible",timeout:5000});
        await click(queueTrigger);
        const classification = page.locator(".ledger-classification-overlay");
        await classification.waitFor({state:"visible",timeout:5000});
        const queueSearch = classification.locator('[aria-label="未分類オブジェクトを検索"]');
        await queueSearch.fill(queueSeed.prefix);
        await page.waitForTimeout(120);
        const queueNav = classification.locator('.ledger-queue-page-nav[aria-label="未分類ページ移動"]');
        const queuePageLabel = queueNav.locator("strong");
        const queueRows = classification.locator(".ledger-queue-item");
        if((await queueRows.count())!==20 || (await queuePageLabel.innerText()).trim()!=="1 / 5") {
          throw new Error("未分類100件が20件×5ページに分割されません: "+JSON.stringify({
            rows:await queueRows.count(),page:await queuePageLabel.innerText(),nav:await queueNav.innerText()
          }));
        }
        await snap("ledger-100-unclassified-first-page","未分類100件の先頭20件と全5ページ表示");
        await click(queueNav.getByRole("button",{name:"最後",exact:true}));
        if((await queueRows.count())!==20 || (await queuePageLabel.innerText()).trim()!=="5 / 5") {
          throw new Error("未分類100件の最終ページへ移動できません: "+JSON.stringify({
            rows:await queueRows.count(),page:await queuePageLabel.innerText()
          }));
        }
        await snap("ledger-100-unclassified-last-page","未分類100件の最終20件");
        await queueSearch.fill(queueSeed.prefix+" 099");
        await page.waitForTimeout(120);
        if((await queueRows.count())!==1 || (await queuePageLabel.innerText()).trim()!=="1 / 1") {
          throw new Error("未分類100件全体を対象にした名前検索が一致しません: "+JSON.stringify({
            rows:await queueRows.count(),page:await queuePageLabel.innerText()
          }));
        }
        await snap("ledger-100-unclassified-search","100件全体から99番目の未分類オブジェクトを検索");
        await queueSearch.fill(queueSeed.prefix);
        await page.waitForTimeout(120);
        /* Search changes reset queuePage to zero. Do not click the disabled
           "最初" button when it is already on the first page. */
        if ((await queuePageLabel.innerText()).trim() !== "1 / 5") {
          await click(queueNav.getByRole("button",{name:"最初",exact:true}));
        }
        if ((await queuePageLabel.innerText()).trim() !== "1 / 5") {
          throw new Error("未分類100件の検索解除後に先頭ページへ戻っていません: " + await queuePageLabel.innerText());
        }
        await click(classification.getByRole("button",{name:"このページを選択",exact:true}));
        const selectedLabel=classification.locator(".ledger-queue-selection-bar strong");
        if((await selectedLabel.innerText()).trim()!=="選択 20件") {
          throw new Error("未分類のページ一括選択が20件を選べません: "+await selectedLabel.innerText());
        }
        await snap("ledger-100-unclassified-bulk-selected","未分類100件から先頭ページ20件を一括選択");
        const destinationSearch=classification.locator('.ledger-classification-targets-pane [aria-label="移動先のリザルトを検索"]');
        await destinationSearch.fill("UI監査用セッション");
        await page.waitForTimeout(120);
        const destination=classification.locator(".ledger-classification-target")
          .filter({hasText:"UI監査用セッション"}).first();
        await destination.waitFor({state:"visible",timeout:5000});
        await click(destination);
        await page.waitForTimeout(550);
        const bulkCheck=await page.evaluate(({prefix,ids,targetName})=>{
          const saved=window.LBT_accounts?.loadActive?.()||{};
          const target=(saved.results||[]).find(result=>result.name===targetName);
          const testRows=(saved.entries||[]).filter(entry=>ids.includes(entry.id));
          return {
            total:testRows.length,
            moved:testRows.filter(entry=>entry.resultId===target?.id).length,
            stillUnclassified:testRows.filter(entry=>!entry.resultId).length,
            targetId:target?.id||null
          };
        },{prefix:queueSeed.prefix,ids:queueSeed.ids,targetName:"UI監査用セッション"});
        if(bulkCheck.total!==100 || bulkCheck.moved!==20 || bulkCheck.stillUnclassified!==80) {
          throw new Error("ページ内20件の一括分類が保存状態へ反映されません: "+JSON.stringify(bulkCheck));
        }
        await snap("ledger-100-unclassified-bulk-assigned","未分類100件のうち選択20件を1操作でリザルトへ移動");
        await click(classification.locator(".ledger-queue-drawer-close"));

      } finally {
        await page.evaluate((saved)=>{
          if(window.LBT_accounts?.saveActive?.(saved)!==true) throw new Error("監査用リザルトデータを復元できません");
        },originalState.state);
        await page.reload({waitUntil:"domcontentloaded"});
        await restoreAuditAccountAfterReload();
        await go("記録");
      }
    });
    await attempt("home-launcher-review",async()=>{
      await closeOverlay();
      await collapsePreviewIfOpen();
      await go("ホーム");
      await snap("home-command-hero","ホームのコマンドヒーローと目的別ランチャー");
      const launcher=page.locator(".btype-home-v2").first();
      if(!(await visible(launcher))) throw new Error("新ホームの作成ランチャーが表示されません");
      const primary=launcher.locator(".btype-home-primary-action");
      const steps=launcher.locator(".btype-home-step");
      const startCards=launcher.locator(".btype-home-start-card");
      const footerActions=launcher.locator(".btype-home-footer-actions button");
      const stepCount=await steps.count();
      const cardCount=await startCards.count();
      const footerCount=await footerActions.count();
      if(await primary.count()!==1 || stepCount!==4 || cardCount!==2 || footerCount<3) {
        throw new Error("新ホームの主要導線が不足しています: "+JSON.stringify({
          primary:await primary.count(),steps:stepCount,startCards:cardCount,footerActions:footerCount
        }));
      }
      await snap("home-launcher-grid","ホームの作成進捗と目的別導線一覧");
      // Exercise the next-action control and every setup/preview step against the disposable audit account.
      await click(primary);
      await snap("home-primary-next-destination","ホームの次の作業ボタンから開いた画面");
      await closeOverlay();
      await collapsePreviewIfOpen();
      await go("ホーム");
      for(let i=0;i<stepCount;i++){
        const action=page.locator(".btype-home-v2 .btype-home-step").nth(i);
        const label=(await action.innerText()).trim().replace(/\\s+/g," ");
        await click(action);
        await snap("home-step-destination-"+i,"ホーム進捗ステップからの遷移先："+label);
        await closeOverlay();
        await collapsePreviewIfOpen();
        await go("ホーム");
      }
      // Verify both alternative starts: importing existing data and managing records.
      await click(page.locator(".btype-home-v2 .btype-home-start-card").nth(0));
      const importDialog=page.locator(".import-router").first();
      await importDialog.waitFor({state:"visible",timeout:8000});
      await snap("home-import-route-dialog","ホームから開いた既存データの取り込み先選択");
      await click(importDialog.locator(".import-router-close"));
      await importDialog.waitFor({state:"hidden",timeout:5000});
      await closeOverlay();
      await go("ホーム");
      await click(page.locator(".btype-home-v2 .btype-home-start-card").nth(1));
      await page.waitForTimeout(250);
      await snap("home-records-destination","ホームから開いた記録・所持品画面");
      await go("ホーム");
      const accountTrigger=page.locator(".btype-home-footer-actions").getByRole("button",{name:/キャラクターを切り替える/});
      await click(accountTrigger);
      const accountManager=page.locator(".acct-panel").first();
      await accountManager.waitFor({state:"visible",timeout:8000});
      await snap("home-account-switcher","ホームのキャラクター切替から開いた管理画面");
      await click(accountManager.locator(".acct-close").first());
      await accountManager.waitFor({state:"hidden",timeout:8000});
      await go("ホーム");
      const continuePanel=page.locator(".btype-continue-panel").first();
      if(await visible(continuePanel)) await snap("home-continue-panel","前回作業の再開パネル");
    });
    await attempt("build-editor-operation-paths",async()=>{
      await go("ビルド");
      const skillTab=page.locator("#btab-skill");
      if(await visible(skillTab)){
        await click(skillTab);
        await snap("build-skill-editor","スキル編集画面の初期状態");
        const addSkill=page.getByRole("button",{name:/スキル.*追加|追加.*スキル/}).first();
        if(await visible(addSkill)){await click(addSkill);await snap("build-skill-add","スキル追加操作後の編集状態");}
      }
      const egoTab=page.locator("#btab-ego");
      if(await visible(egoTab)){
        await click(egoTab);
        const create=page.getByRole("button",{name:/E.G.Oを新規作成/}).first();
        if(await visible(create)){
          await click(create);
          await snap("build-ego-create-dialog","オリジナルE.G.O作成ダイアログ");
          await closeOverlay();
        }
      }
      const basicTab=page.locator("#btab-baseinfo");
      if(await visible(basicTab)) await click(basicTab);
    });
    await attempt("build-item-picker-search",async()=>{
      await go("ビルド");
      const itemTab=page.locator("#btab-items-build");
      if(!(await visible(itemTab))) throw new Error("Buildのアイテムタブが見つかりません");
      await click(itemTab);
      await snap("build-items-inventory","Buildの所持アイテムと検索・表示設定");
      const add=page.getByRole("button",{name:"所持品へ追加",exact:true}).first();
      if(!(await visible(add))) throw new Error("Buildの所持品追加ボタンが見つかりません");
      await click(add);
      const search=page.getByLabel("所持品へ追加するアイテムを検索");
      await search.waitFor({state:"visible",timeout:5000});
      await snap("build-items-picker-open","所持品追加カタログの検索欄");
      await search.fill("酸素ボンベ");
      const match=page.locator(".inv-pick-button").filter({hasText:"酸素ボンベ"}).first();
      if(!(await visible(match))) throw new Error("アイテム検索で酸素ボンベが見つかりません");
      await snap("build-items-picker-search-results","別名・効果検索で絞り込んだアイテム候補");
      const palette=page.locator(".topbar-search").first();
      if(await visible(palette)) await click(palette);
      const commandInput=page.locator(".cp-input").first();
      await commandInput.waitFor({state:"visible",timeout:5000});
      await commandInput.fill("酸素ボンベ");
      const commandResult=page.locator(".cp-item").filter({hasText:"アイテム：酸素ボンベ"}).first();
      if(!(await visible(commandResult))) throw new Error("クイック検索に酸素ボンベが出ません");
      await click(commandResult);
      const routedSearch=page.getByLabel("所持品へ追加するアイテムを検索");
      await routedSearch.waitFor({state:"visible",timeout:5000});
      await snap("build-items-quick-search-route","クイック検索からBuildの該当アイテム検索欄へ直接遷移");
    });
    await attempt("quick-search",async()=>{
      const b=page.locator(".topbar-search").first(); if(await visible(b)) await click(b);
      const input=page.locator(".cp-input").first();
      if(await visible(input)) { await snap("quick-search-empty","クイック検索を開く"); await input.fill("人格"); await snap("quick-search-results","検索語を入力した状態"); await closeOverlay(); }
    });
    await attempt("topbar-hover",async()=>{
      const search=page.locator(".topbar-search").first();
      if(await visible(search)) { await search.hover(); await snap("topbar-search-hover","クイック検索ボタンのホバー"); }
      const buttons=page.locator(".topbar-actions button"), n=Math.min(await buttons.count(),5);
      for(let i=0;i<n;i++) { const b=buttons.nth(i); if(await b.isVisible()) { await b.hover().catch(()=>{}); const label=(await b.getAttribute("aria-label"))||(await b.getAttribute("title"))||("button-"+i); await snap("topbar-hover-"+label,"上部操作ボタンのホバー"); } }
    });
    await attempt("utility-sheet",async()=>{
      const trigger=page.locator("button.utility-trigger").first(); if(await visible(trigger)) await click(trigger);
      await snap("utility-sheet-open","操作・保存シート");
      const actions=page.locator(".utility-sheet-action"), n=Math.min(await actions.count(),8);
      for(let i=0;i<n;i++) { const a=actions.nth(i); if(await a.isVisible()) { await a.hover().catch(()=>{}); await snap("utility-hover-"+(await a.innerText()).trim(),"操作・保存シート内のホバー"); } }

      // The share action opens an in-page chooser before any new tab is opened.
      const share=page.locator(".utility-sheet-action").filter({hasText:"共有シートを開く"}).first();
      if(await visible(share)) {
        await click(share);
        const shareDialog=page.locator("#lbt-share-modal-root .share-modal").first();
        await shareDialog.waitFor({state:"visible",timeout:5000});
        await snap("share-publish-methods","共有シートの方法選択ダイアログ");
        const shareOptions=page.locator("#lbt-share-modal-root .share-opt");
        const shareCount=Math.min(await shareOptions.count(),3);
        for(let i=0;i<shareCount;i++) {
          const opt=shareOptions.nth(i);
          await opt.hover().catch(()=>{});
          await snap("share-method-hover-"+(await opt.innerText()).trim().slice(0,24),"共有方法のホバー状態");
        }
        // “自分だけプレビュー” opens a blob: HTML tab without publishing or copying a URL.
        const originalPage=page;
        const popupPromise=context.waitForEvent("page",{timeout:6500}).catch(()=>null);
        const localPreview=page.locator("#lbt-share-modal-root [data-act=tab]").first();
        if(await visible(localPreview)) await click(localPreview);
        const popup=await popupPromise;
        if(popup) {
          await popup.waitForLoadState("domcontentloaded",{timeout:10000}).catch(()=>{});
          await popup.waitForTimeout(500);
          page=popup;
          await snap("share-html-preview","共有方法から新規タブで開いた自己確認用HTML");
          page=originalPage;
          await popup.close().catch(()=>{});
        } else {
          page=originalPage;
          audit.failures.push({name:"share-html-preview",error:"共有方法の「新規タブで自分だけプレビュー」から別タブを検出できませんでした"});
        }
      }
      await closeOverlay();
    });
    await attempt("state-import-dialog",async()=>{
      await closeOverlay();
      // The import sheet is covered by its own interaction captures above.
      // Trigger the real hidden file input directly here so the scope-dialog
      // capture does not depend on viewport-specific navigation visibility.
      const input=page.locator('input[type="file"][accept="application/json"]').first();
      if (!(await input.count())) throw new Error("保存データ読込用のJSONファイル入力が見つかりません");
      await page.waitForFunction(() => typeof window.LBT_openImportDialog === "function", null, { timeout: 5000 });
      await input.setInputFiles({
        name:"ui-audit-import.json",
        mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({schemaVersion:5,charName:"読み込み確認用",plName:"UI QA",skills:[]}),"utf8")
      });
      const importDialog=page.locator(".import-scope-dialog");
      await importDialog.waitFor({state:"visible",timeout:5000});
      const importOptions=importDialog.locator(".import-scope-options input[type='checkbox']");
      if (!(await importOptions.count())) throw new Error("読み込み対象カテゴリの選択肢が表示されません");
      await snap("state-import-scope-dialog","読み込むカテゴリを選ぶ確認画面。適用しない");
      const emptyDetails=page.locator(".import-scope-empty-categories > summary").first();
      if (await visible(emptyDetails)) {
        await click(emptyDetails);
        await snap("state-import-empty-categories-expanded","確認ダイアログでデータのないカテゴリ一覧を任意に展開した状態。適用しない");
      }
      await closeOverlay();
    });
    await attempt("other-navigation",async()=>{
      const more=page.locator(".rail-more").first();
      if(await visible(more)) {
        await click(more);
        await snap("other-navigation-sheet","ナビゲーションの「その他」から開いたシート");
        await closeOverlay();
      }
    });
    await attempt("disclaimer",async()=>{
      const t=page.locator(".brand-author").first(); if(await visible(t)) await click(t);
      const dialog=page.locator('[role="dialog"]').filter({hasText:/免責|名称|権利/}).first();
      if(await visible(dialog)) await snap("disclaimer-dialog","作者名から開く免責事項");
      await closeOverlay();
    });
    await attempt("account-management",async()=>{
      await page.evaluate(()=>window.dispatchEvent(new Event("lbt:open-accounts")));
      await page.waitForTimeout(250); await snap("account-management-list","アカウント管理の一覧");
      const managerMetrics = await page.evaluate(() => {
        const panel=document.querySelector(".acct-panel");
        const grid=panel?.querySelector(".acct-panel-accounts > .acct-grid--manager");
        const cards=grid ? [...grid.querySelectorAll(".acct-card:not(.acct-card--add)")] : [];
        const cardRects=cards.map(card=>{
          const r=card.getBoundingClientRect();
          return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height};
        });
        let overlappingCardPairs=0;
        for(let i=0;i<cardRects.length;i++) for(let j=i+1;j<cardRects.length;j++) {
          const a=cardRects[i], b=cardRects[j];
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1
            && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) overlappingCardPairs++;
        }
        const actionBounds=cards.map(card=>{
          const action=card.querySelector(".acct-card-actions");
          if(!action) return false;
          const c=card.getBoundingClientRect(), a=action.getBoundingClientRect();
          return a.width>0 && a.height>0 && a.left>=c.left-1 && a.right<=c.right+1
            && a.top>=c.top-1 && a.bottom<=c.bottom+1;
        });
        const heights=cardRects.map(rect=>rect.height).filter(Number.isFinite);
        return {
          accountCount:cards.length,
          gridClientHeight:grid?.clientHeight||0,
          gridScrollHeight:grid?.scrollHeight||0,
          minCardHeight:heights.length?Math.min(...heights):0,
          overlappingCardPairs,
          actionsOutsideCards:actionBounds.filter(within=>!within).length,
          onlineBackupCollapsed:panel?.querySelector(".acct-panel-cloud > details.lbt-cloud-panel")?.open === false,
          gridOverflowY:grid?getComputedStyle(grid).overflowY:"",
          panelOverflowY:panel?getComputedStyle(panel).overflowY:""
        };
      });
      audit.accountManagerLayout = audit.accountManagerLayout || {};
      audit.accountManagerLayout[view] = managerMetrics;
      const minimumManagerCardHeight = view.startsWith("mobile") ? 96 : 136;
      if(managerMetrics.accountCount < 8 || managerMetrics.gridClientHeight < 220
        || managerMetrics.minCardHeight < minimumManagerCardHeight || managerMetrics.overlappingCardPairs > 0
        || managerMetrics.actionsOutsideCards > 0 || !managerMetrics.onlineBackupCollapsed
        || managerMetrics.gridOverflowY !== "auto" || managerMetrics.panelOverflowY !== "hidden"
        || (view.startsWith("mobile") && managerMetrics.gridScrollHeight <= managerMetrics.gridClientHeight + 1)) {
        throw new Error("複数アカウントの管理画面で一覧スクロール／カード行高が期待どおりではありません: " + JSON.stringify(managerMetrics));
      }
      const edit=page.locator(".acct-card-actions .acct-edit-btn").first();
      if(await visible(edit)) {
        await click(edit); await snap("account-edit-form","アカウント編集フォーム");
        const editorMetrics = await page.evaluate(() => {
          const panel=document.querySelector(".acct-panel");
          const grid=panel?.querySelector(".acct-panel-accounts > .acct-grid--manager");
          const editor=grid?.querySelector(".acct-card--form,.acct-card--editing");
          const button=editor?.querySelector(".acct-import-toggle");
          const optionalSettings=editor?.querySelector("details.acct-optional-settings");
          const formActions=editor?.querySelector(".acct-form-actions");
          const backupPanel=panel?.querySelector(".acct-panel-cloud");
          const backup=backupPanel?.querySelector(".lbt-cloud-panel");
          const backupHidden=!backupPanel || getComputedStyle(backupPanel).display==="none"
            || !backup || getComputedStyle(backup).display==="none";
          const rect=(node)=>node?node.getBoundingClientRect():null;
          const er=rect(editor), br=rect(button), gr=rect(grid), ar=rect(formActions);
          return {
            editorHeight:er?.height||0,
            editorScrollHeight:editor?.scrollHeight||0,
            gridScrollHeight:grid?.scrollHeight||0,
            gridClientHeight:grid?.clientHeight||0,
            gridDisplay:grid?getComputedStyle(grid).display:"",
            backupPanelHidden:backupHidden,
            buttonExists:!!button,
            buttonVisible:!!br && br.width>0 && br.height>0 && br.bottom<=window.innerHeight && br.top>=0,
            buttonBottom:br?.bottom||0,
            gridBottom:gr?.bottom||0,
            buttonBottomWithinEditor:!!er && !!br && br.bottom<=er.bottom+1,
            optionalSettingsCollapsed:!!optionalSettings && !optionalSettings.open,
            formActionCount:formActions?.querySelectorAll("button").length||0,
            formActionsVisible:!!ar && ar.width>0 && ar.height>0 && ar.top>=0 && ar.bottom<=window.innerHeight,
            formActionsWithinEditor:!!er && !!ar && ar.bottom<=er.bottom+1
          };
        });
        audit.accountEditorLayout = audit.accountEditorLayout || {};
        audit.accountEditorLayout[view] = editorMetrics;
        if(!editorMetrics.buttonExists || !editorMetrics.buttonBottomWithinEditor || !editorMetrics.backupPanelHidden
          || !editorMetrics.optionalSettingsCollapsed || editorMetrics.formActionCount < 2 || !editorMetrics.formActionsWithinEditor
          || (view === "mobile-narrow" && !editorMetrics.formActionsVisible)
          || editorMetrics.gridDisplay !== "flex" || editorMetrics.editorHeight < editorMetrics.editorScrollHeight - 2) {
          throw new Error("編集中フォームが全列に展開されず、取込ボタンがカード内に収まっていません: " + JSON.stringify(editorMetrics));
        }
        const toggle=page.locator(".acct-import-toggle").first();
        await toggle.scrollIntoViewIfNeeded();
        await click(toggle);
        await snap("account-share-url-import","共有URLから取り込む入口");
        await click(toggle);
        const editor=page.locator(".acct-grid.is-editing > .acct-card--form, .acct-grid.is-editing > .acct-card--editing").first();
        if(!(await visible(editor))) throw new Error("編集操作の後に編集カードを再取得できません");
        const actions=editor.locator(".acct-form-actions").first();
        await actions.scrollIntoViewIfNeeded();
        const actionGeometry=await page.evaluate(()=>{
          const grid=document.querySelector(".acct-panel .acct-panel-accounts > .acct-grid--manager");
          const actions=grid?.querySelector(".acct-form-actions");
          const r=actions?.getBoundingClientRect();
          const g=grid?.getBoundingClientRect();
          return {
            exists:!!actions,
            buttonCount:actions?.querySelectorAll("button").length||0,
            top:r?.top??null,
            bottom:r?.bottom??null,
            gridTop:g?.top??null,
            gridBottom:g?.bottom??null,
            insideGrid:!!(r&&g&&r.top>=g.top-1&&r.bottom<=g.bottom+1),
            insideViewport:!!(r&&r.top>=0&&r.bottom<=innerHeight)
          };
        });
        if(!actionGeometry.exists || actionGeometry.buttonCount<2
          || !actionGeometry.insideGrid || !actionGeometry.insideViewport){
          throw new Error("アカウント編集の保存／キャンセル操作までスクロールで到達できません: "+JSON.stringify(actionGeometry));
        }
        await snap("account-edit-actions-visible","編集フォーム末尾の保存／キャンセルをスクロールして表示");
        await click(actions.getByRole("button",{name:"キャンセル",exact:true}));
        await page.waitForFunction(()=>!document.querySelector(".acct-panel .acct-panel-accounts > .acct-grid--manager.is-editing"),null,{timeout:3000});
        const restore=await page.evaluate(()=>{
          const panel=document.querySelector(".acct-panel");
          const backup=panel?.querySelector(".acct-panel-cloud > .lbt-cloud-panel");
          const r=backup?.getBoundingClientRect();
          return {backupVisible:!!backup&&getComputedStyle(backup).display!=="none"&&!!r&&r.width>0&&r.height>0,
            formRemaining:!!panel?.querySelector(".acct-panel-accounts > .acct-grid--manager.is-editing")};
        });
        if(!restore.backupVisible || restore.formRemaining){
          throw new Error("編集キャンセル後に一覧／オンライン保全欄へ戻りません: "+JSON.stringify(restore));
        }
        await snap("account-edit-cancel-restores-list","編集をキャンセルして一覧とオンライン保全欄が戻った状態");
        const restoredCard = page.locator(".acct-panel .acct-grid--manager .acct-card-hit").first();
        await restoredCard.waitFor({ state: "visible", timeout: 5000 });
        await restoredCard.scrollIntoViewIfNeeded();
        const restoredHitTest = await restoredCard.evaluate(el => {
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const hit = document.elementFromPoint(x, y);
          return {
            pointerEvents: getComputedStyle(el).pointerEvents,
            targetTag: hit?.tagName || "",
            targetClass: typeof hit?.className === "string" ? hit.className : "",
            targetInsideCard: !!hit && (hit === el || el.contains(hit)),
            width: r.width,
            height: r.height
          };
        });
        if (restoredHitTest.pointerEvents === "none" || !restoredHitTest.targetInsideCard
          || restoredHitTest.width < 40 || restoredHitTest.height < 40) {
          throw new Error("編集キャンセル後にアカウントカードのクリック領域が復帰しません: " + JSON.stringify(restoredHitTest));
        }
        await click(restoredCard);
        await page.waitForFunction(() => !document.querySelector(".acct-panel"), null, { timeout: 5000 });
        await snap("account-edit-cancel-card-hit-restored","編集キャンセル後に一覧カードを再クリックできることを確認");
      }
      await closeOverlay();
    });

    await attempt("keyboard-focus",async()=>{await page.keyboard.press("Tab");await snap("keyboard-focus-visible","キーボードTabで移動したフォーカス状態");});
  } finally { await context.close(); }
}
async function main() {
  fs.mkdirSync(OUT,{recursive:true});
  const s=makeServer();
  await new Promise((resolve,reject)=>{s.once("error",reject);s.listen(PORT,HOST,resolve);});
  const browser=await chromium.launch({headless:true});
  try { for(const mode of ["desktop","tablet","mobile","mobile-narrow"]) {log("begin "+mode);await captureProfile(browser,mode);} }
  finally { await browser.close();await new Promise(resolve=>s.close(resolve)); }
  audit.count=audit.screenshots.length;
  audit.overlayAccessibilityScope = "可視化したダイアログ／シート状態のみ（4 viewport）";
  audit.overlayAccessibilityScanCount = audit.accessibilityScans.length;
  audit.overlayAccessibilityViolationNodeCount = audit.accessibilityScans.reduce((n, scan) => n + (scan.violations || []).reduce((m, v) => m + (v.nodes || []).length, 0), 0);
  audit.coverage=["PC 1440px / tablet 1024px / phone 390px / narrow phone 320px","SINNER SELECT/new-account form","all nine build tabs and desktop tab-hover states",
    "synced owned-persona latest name, changed attributes, passive, skills, unique buff and details","Basic workspace ST / label / CCFOLIA preview tabs and all three live preview modes, with loaded primary and face images in image settings","major navigation sections and desktop navigation-hover states","shop category hub cards, all six routes and back-navigation, and build-style persona product cards","record import menu and routes with result parsing preview","all six owned-library categories","settings status workspace and every disclosure panel","dedicated formula editor, custom formula creation, reference insertion, effective output preview and removal","seeded QA: initial persona ownership, historical persona acquisition, standard/custom item rewards and inventory reconciliation",
    "new result entry labels, resource inputs and reward-ticket layout at every viewport","200-result pagination, last-page navigation and global search at every viewport","home command hero, all launcher routes and resume panel","common import router and all four destinations","skill-add and custom E.G.O creation entry paths","share method dialog and local HTML preview","help search and expanded entry","quick search","topbar and sheet hover","disclaimer dialog","account manager/edit/share import","save-state import scope dialog and optional empty-category expansion","keyboard focus","viewport overflow, desktop preview width and placement, duplicate preview controls, 40px mobile touch-target enforcement, and target-size diagnostics"];
  const requiredNotes=[
    "基本画面のステータス（ST）編集パネル","基本画面のラベル（パラメータ）編集パネル","駒の画像設定：基本画像と差分画像を読み込み、固定ナビに隠れず表示","初期状態から立ち絵プレビューを展開","駒画像プレビューを折りたたみ、作業スペースを広げた状態","立ち絵を拡大し、ドラッグで表示位置を調整した状態","共通プレビュー：CCFOLIA盤面","共通プレビュー：CCFOLIAキャラクター編集画面","共通プレビュー：実際のCCFOLIA出力JSON",
    "ビルド内の人格タブ","ビルド内のスキルタブ","ビルド内のパッシブタブ","ビルド内の強化タブ","ビルド内のサポートタブ","ビルド内のE.G.Oタブ","ビルド内の精神タブ","ビルド内のアイテムタブ",
    "ショップ分類: 人格","ショップ分類: サポート","ショップ分類: E.G.O","ショップ分類: 精神","ショップ分類: アイテム","ショップ分類: ガチャ",
    "記録の取り込みメニュー（3つの入口）",
     "記録・所持品のカテゴリ：リザルト","記録・所持品のカテゴリ：人格","記録・所持品のカテゴリ：E.G.O","記録・所持品のカテゴリ：サポパ","記録・所持品のカテゴリ：精神","記録・所持品のカテゴリ：アイテム",
     "ホームのコマンドヒーローと目的別ランチャー","共通のデータ取り込み先選択ダイアログ","詳細設定：ステータス一覧・編集・出力順","代入式編集：組込式・カスタム式・参照項目・出力式",
     "リザルト一覧の途中から開いた未分類オブジェクトパネル","割り当て済み明細から開いた全リザルト対象の移動先検索","リザルトから解除した明細が未分類ドロワーへ戻った状態","未分類ドロワーの検索から元のリザルトへ再割り当てした状態",
    "200件のリザルトを12件ずつ表示する先頭ページ","200件中の最終ページと末尾8件","200件全体を対象にしたリザルト検索","初期人格を選択した状態。保存前の確認","初期人格の保存後、所持と取得記録が一致した状態",
     "過去リザルトへ複数取得人格を追加した編集状態","過去リザルトの取得人格・E.G.Oが所持へ反映された状態",
     "新規リザルト記録フォームの基本情報・獲得チケット入力欄",
     "硝子の破片とカタログ外の外付け義体を追加した報酬入力欄","報酬アイテムと報酬人格の履歴・所持在庫が一致した状態",
     "既存リザルトへ標準カタログ品を追加する編集画面","既存リザルトへの標準アイテム報酬の反映後",
    "テキスト流し込みを開き、自動スクロール後の入力欄が見える状態",
    "例文を入力し、解析結果・候補を確認する状態（確定しない）",
    "硝子窓から一括取り込むパネルを開いた状態（適用しない）",
    "所持人格リストの入力欄が見える状態（保存しない）",
    "クイック検索を開く","操作・保存シート",
    "共有シートの方法選択ダイアログ","共有方法から新規タブで開いた自己確認用HTML",
    "共有URLから取り込む入口","読み込むカテゴリを選ぶ確認画面。適用しない"
  ];
  audit.missingRequiredCaptures=[];
  for (const mode of ["desktop","tablet","mobile","mobile-narrow"]) {
    for (const note of requiredNotes) {
      if (!audit.screenshots.some((shot)=>shot.name.startsWith(mode+"-") && shot.note.includes(note))) {
        audit.missingRequiredCaptures.push({view:mode,note});
      }
    }
  }
  audit.criticalLayoutWarnings=audit.layoutWarnings.filter((item)=>["document-horizontal-overflow","topbar-content-clipped","duplicate-preview-controls","preview-toggle-overlaps-header","preview-toggle-overlaps-panel-controls","preview-toggle-overlaps-content-dock","preview-panel-too-narrow","basic-preview-below-editor-fold","touch-target-too-small","build-tab-grid-not-reflowed"].includes(item.type));
  audit.overlayAccessibilityUnavailableCount=audit.accessibilityScans.filter((item)=>item.unavailable).length;
  fs.writeFileSync(path.join(OUT,"manifest.json"),JSON.stringify(audit,null,2)+"\n");
  log("finished: "+audit.count+" screenshots; failures="+audit.failures.length+"; missing-required="+audit.missingRequiredCaptures.length+"; critical-layout-warnings="+audit.criticalLayoutWarnings.length);
  if(audit.count<140 || audit.failures.length || audit.missingRequiredCaptures.length || audit.pageErrors.length || audit.httpErrors.length || audit.consoleErrors.length || audit.criticalLayoutWarnings.length || audit.accessibilityErrors.length || audit.overlayAccessibilityUnavailableCount) process.exitCode=1;
}
main().catch(e=>{console.error("[ui-audit] fatal: "+(e&&e.stack||String(e)));process.exitCode=1;});
