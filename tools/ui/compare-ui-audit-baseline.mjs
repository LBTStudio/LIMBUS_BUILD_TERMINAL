#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const [manifestPath, baselinePath] = process.argv.slice(2);
if (!manifestPath || !baselinePath) {
  console.error("Usage: node compare-ui-audit-baseline.mjs <manifest.json> <baseline.json>");
  process.exit(2);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
}
function length(value) {
  return Array.isArray(value) ? value.length : Number.isFinite(value) ? value : 0;
}
function countsBy(rows, key) {
  const counts = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    const value = String(row?.[key] ?? "(unknown)");
    counts[value] = (counts[value] || 0) + 1;
  }
  return counts;
}
function addedCounts(current, baseline) {
  return Object.entries(current)
    .filter(([key, count]) => count > (baseline[key] || 0))
    .map(([key, count]) => ({ key, baseline: baseline[key] || 0, current: count }));
}

const manifest = readJson(manifestPath);
const baseline = readJson(baselinePath);
if (baseline.schemaVersion !== 1 || !baseline.source?.commit) {
  throw new Error("Unsupported or incomplete UI audit baseline.");
}
if (!Array.isArray(manifest.failures) || !Array.isArray(manifest.missingRequiredCaptures)) {
  throw new Error("UI audit manifest is missing failures or required-capture results.");
}

const currentFailures = countsBy(manifest.failures, "name");
const currentMissing = countsBy(manifest.missingRequiredCaptures, "view");
const newFailures = addedCounts(currentFailures, baseline.failureCountsByName || {});
const newMissing = addedCounts(currentMissing, baseline.missingRequiredCountsByView || {});
const criticalLayoutWarnings = length(manifest.criticalLayoutWarnings);
const pageErrors = length(manifest.pageErrors);
const accessibilityErrors = length(manifest.accessibilityErrors);
const overlayViolations = Number(manifest.overlayAccessibilityViolationNodeCount || 0);

const violations = [];
if (newFailures.length) violations.push("New or increased UI audit failures");
if (newMissing.length) violations.push("New or increased missing required captures");
if (criticalLayoutWarnings > baseline.maxCriticalLayoutWarnings) violations.push("Critical layout warnings exceed main baseline");
if (pageErrors > baseline.maxPageErrors) violations.push("Page errors exceed main baseline");
if (accessibilityErrors > baseline.maxAccessibilityErrors) violations.push("Accessibility errors exceed main baseline");
if (overlayViolations > baseline.maxOverlayAccessibilityViolationNodes) violations.push("Overlay accessibility violations exceed main baseline");

console.log("UI audit baseline comparison");
console.log(`Baseline: ${baseline.source.commit} (workflow run ${baseline.source.workflowRunId})`);
console.log(`Failures: ${manifest.failures.length} total; baseline allowance ${Object.values(baseline.failureCountsByName || {}).reduce((a, b) => a + b, 0)}`);
console.log(`Missing required captures: ${manifest.missingRequiredCaptures.length} total; baseline allowance ${Object.values(baseline.missingRequiredCountsByView || {}).reduce((a, b) => a + b, 0)}`);
console.log(`Critical layout warnings: ${criticalLayoutWarnings}; page errors: ${pageErrors}; accessibility errors: ${accessibilityErrors}; overlay violation nodes: ${overlayViolations}`);
if (newFailures.length) console.error("New failures:", JSON.stringify(newFailures));
if (newMissing.length) console.error("Additional missing captures:", JSON.stringify(newMissing));
console.log("Existing baseline findings remain present in the uploaded manifest; they are not suppressed or removed.");
if (violations.length) {
  for (const violation of violations) console.error("FAIL:", violation);
  process.exit(1);
}
console.log("PASS: no regression beyond the captured main-branch baseline.");
