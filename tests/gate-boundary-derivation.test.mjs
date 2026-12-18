import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";

test("experimental raw-context boundary audit reports incomplete coverage without treating it as a passing gate", () => {
  const root = new URL("..", import.meta.url);
  mkdirSync(new URL("../tmp/", import.meta.url), { recursive: true });
  const stdout = execFileSync(process.execPath, ["tools/gate-boundary-derivation-audit.mjs"], {
    cwd: root,
    encoding: "utf8"
  });
  const summary = JSON.parse(stdout.trim());
  const report = JSON.parse(readFileSync(new URL("../tmp/gate-boundary-derivation.json", import.meta.url), "utf8"));

  assert.ok(summary.checked > 0, "the audit must examine conditional candidates");
  assert.ok(summary.matched > 0, "some source contexts must be independently reconstructed");
  assert.equal(summary.checked, report.checked);
  assert.equal(summary.matched, report.matched);
  assert.equal(summary.gateCandidates, report.gateCandidates);
  assert.equal(summary.manualRuleCandidates, report.manualRuleCandidates);
  assert.equal(summary.structuralTransitions, report.structuralTransitions);
  assert.deepEqual(summary.matchedByContextForm, report.matchedByContextForm);
  assert.deepEqual(summary.matchedByInputVariant, report.matchedByInputVariant);
  assert.ok(summary.matchedByInputVariant.raw > 0, "raw helper-prefix contexts must be reconstructed from their actual parser input");
  assert.ok(summary.matchedByInputVariant.kind > 0, "kindMods candidates must be reconstructed from the exact normalized parser input");
  assert.equal(summary.unmatched, report.unmatched);
  assert.deepEqual(summary.unmatchedReasons, report.unmatchedReasons);
  assert.equal(summary.afterMismatch, report.afterMismatch);
  assert.equal(summary.excludedMismatch, report.excludedMismatch);
  assert.equal(summary.unresolvedMismatch, report.unresolvedMismatch);
  assert.equal(summary.afterMismatch, 0, "every reconstructed candidate must have an independently derived timing boundary");
  assert.equal(summary.excludedMismatch, 0, "every reconstructed candidate must have an independently derived recipient scope");
  assert.equal(summary.unresolvedMismatch, 0, "every reconstructed candidate must have an independently derived recipient certainty");
  assert.equal(summary.unmatched, 0, "every numeric candidate must be reconstructed or explicitly classified as a manual rule");
  assert.equal(summary.matched + summary.unmatched + summary.manualRuleCandidates + summary.structuralTransitions, summary.checked,
    "every conditional candidate must be reconstructed, remain unmatched, or be explicitly classified as a structural skill transition");
  assert.ok(summary.structuralTransitions > 0, "empty-context skill replacements must be classified separately");
  assert.ok(summary.structuralTransitions < summary.checked, "structural transitions must not swallow numeric candidates");
  assert.ok(summary.matchedByContextForm.localNormalized > 0,
    "the audit must reconstruct the same Japanese soft-wrap normalization used by the production parser");
  assert.ok(summary.matchedByContextForm.helperWholePrefix + summary.matchedByContextForm.helperClausePrefix > 0,
    "the audit must reconstruct helper-generated prefix contexts as well as local contexts");
  assert.equal(report.structuralSamples.length, summary.structuralTransitions);
  assert.ok(report.structuralSamples.every(x => x.kind === "damage-only-replacement" && Number.isFinite(x.damageEV)),
    "replacement damage is recorded separately and cannot be mistaken for a match-power modifier");
  assert.equal(report.manualRuleSamples.length, summary.manualRuleCandidates);
  assert.ok(report.manualRuleSamples.every(x => x.candidateOrigin === "リファレンス141-147 (一般規則)" && x.sourceHits.some(hit => hit.startsWith("normalized:skill:") || hit.startsWith("raw-json:skill:"))),
    "manual general-rule candidates must be separated only when their exact skill source phrase is present");
  assert.ok(report.manualRuleSamples.every(x => x.candidateFlags.afterResolution === false && x.candidateFlags.excludedRecipient === false && x.candidateFlags.recipientUnresolved === false),
    "the five manual d-count/d-value applications must not hide timing or recipient flags");
  assert.deepEqual(summary.candidateGeneration, report.candidateGeneration);
  assert.deepEqual(report.candidateGeneration, {
    kindMods: report.matchedByContextForm.local + report.matchedByContextForm.localNormalized,
    coexistingMatchPower: report.matchedByContextForm.helperWholePrefix,
    supplementMatchPower: report.matchedByContextForm.helperClausePrefix,
    manualDefinition: summary.manualRuleCandidates
  });
  assert.equal(Object.values(report.candidateGeneration).reduce((sum, count) => sum + count, 0), summary.gateCandidates,
    "all numeric conditional candidates must be assigned to exactly one production generation path");
  assert.deepEqual(report.boundaryMismatchesByGeneration, {
    kindMods: { afterResolution: 0, excludedRecipient: 0, recipientUnresolved: 0 },
    coexistingMatchPower: { afterResolution: 0, excludedRecipient: 0, recipientUnresolved: 0 },
    supplementMatchPower: { afterResolution: 0, excludedRecipient: 0, recipientUnresolved: 0 }
  });
  assert.deepEqual(report.manualRuleBoundaryValidation, {
    checked: 5, exactSkillSource: 5, actionTimingOnly: 5, clearStoredFlags: 5,
    noAfterResolutionCue: 5, noExcludedRecipientCue: 5, statedCapMatchesValue: 5
  });
  assert.equal(summary.candidateGeneration.kindMods, 2185);
  assert.equal(summary.candidateGeneration.coexistingMatchPower, 12);
  assert.equal(summary.candidateGeneration.supplementMatchPower, 26);
  assert.equal(summary.candidateGeneration.manualDefinition, 5);
  assert.ok(report.candidateGenerationSamples.kindMods.length > 0);
  assert.ok(report.candidateGenerationSamples.coexistingMatchPower.length > 0);
  assert.ok(report.candidateGenerationSamples.supplementMatchPower.length > 0);
  assert.ok(report.structuralSamples.every(x => !String(x.ctx || "").trim() && /^「[^」]+」に変更$/.test(String(x.src || ""))),
    "only evidence-backed skill replacement phrases belong in the structural bucket");

  // These assertions gate the independently reconstructed numeric candidate set.
  // The separately enumerated manual rules and structural transitions remain visible,
  // and full source-row hand review of all 2,467 ranking records is still a separate task.
  console.log("INDEPENDENT_GATE_CONTEXT_DIAGNOSTIC " + JSON.stringify(summary));
  const samples = report.samples.unmatched.slice(0, 12).map(x => ({
    persona: x.p,
    skill: x.s,
    source: String(x.src || "").slice(0, 120),
    context: String(x.ctx || "").slice(0, 160)
  }));
  console.log("INDEPENDENT_GATE_CONTEXT_UNMATCHED_SAMPLES " + JSON.stringify(samples));
});
