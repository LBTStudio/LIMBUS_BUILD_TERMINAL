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
  assert.equal(summary.unmatched, report.unmatched);
  assert.equal(summary.afterMismatch, report.afterMismatch);
  assert.equal(summary.excludedMismatch, report.excludedMismatch);
  assert.equal(summary.unresolvedMismatch, report.unresolvedMismatch);
  assert.equal(summary.matched + summary.unmatched, summary.checked, "every candidate must be either matched or unmatched");

  // Deliberately do not assert zero mismatches or zero unmatched. This is a diagnostic,
  // not a gate: its remaining context gaps must stay visible until source evidence resolves them.
  console.log("INDEPENDENT_GATE_CONTEXT_DIAGNOSTIC " + JSON.stringify(summary));
  const samples = report.samples.unmatched.slice(0, 12).map(x => ({
    persona: x.p,
    skill: x.s,
    source: String(x.src || "").slice(0, 120),
    context: String(x.ctx || "").slice(0, 160)
  }));
  console.log("INDEPENDENT_GATE_CONTEXT_UNMATCHED_SAMPLES " + JSON.stringify(samples));
});
