import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { workflowStep } from '../scripts/testing/workflow-step.mjs';

const source = await readFile(new URL('../.github/workflows/announcements-intake.yml', import.meta.url), 'utf8');
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const quality = 'Run announcement tests and record quality result';
const pr = 'Create pull request and report final result';
const unix = p => p.replaceAll('\\', '/');
async function fixture(t, { nodeStatus, build = '0', check = '0', gate = '', passed = 'false' } = {}) {
  if (process.platform === 'win32' && !existsSync(bash)) { t.skip('Git Bash is unavailable at C:/Program Files/Git/bin/bash.exe'); return; }
  const dir = await mkdtemp(path.join(tmpdir(), 'syp721-quality-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const shim = path.join(dir, 'shim'); await mkdir(shim);
  const runner = path.join(dir, 'runner'); await mkdir(runner);
  const logs = path.join(runner, 'announcement-logs'); await mkdir(logs);
  const output = path.join(dir, 'output'); await writeFile(output, '');
  if (build !== null) await writeFile(path.join(runner, 'build-status'), build);
  if (check !== null) await writeFile(path.join(runner, 'check-status'), check);
  if (gate) await writeFile(path.join(runner, 'gate-errors.txt'), gate);
  if (nodeStatus !== undefined) await writeFile(path.join(shim, 'node'), `#!/bin/sh\necho called > "$NODE_MARKER"\necho test-output\nexit ${nodeStatus}\n`, { mode: 0o755 });
  await writeFile(path.join(shim, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$GH_ARGS"\necho https://example.invalid/pr/1\n', { mode: 0o755 });
  await writeFile(path.join(shim, 'jq'), '#!/bin/sh\necho called > "$JQ_MARKER"\necho 1\n', { mode: 0o755 });
  const batch = path.join(dir, 'content/authoring/v2/official-announcements/batch');
  await mkdir(path.join(batch, 'source-snapshots'), { recursive: true });
  await writeFile(path.join(batch, 'batch-plan.json'), JSON.stringify({ articles: [{ topicId: 1 }] }));
  await writeFile(path.join(batch, 'source-snapshots/source-manifest.json'), JSON.stringify({ posts: [{ topicId: 1, createdAt: '2026-01-01', title: 'Example', url: 'https://example.invalid' }] }));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^DARKTIDE_/i.test(key) || ['GH_TOKEN','GITHUB_TOKEN','OPENAI_API_KEY','ANTHROPIC_API_KEY','ANNOUNCEMENTS_PR_TOKEN'].includes(key.toUpperCase())) delete env[key];
  Object.assign(env, { PATH: [shim, path.dirname(process.execPath), env.PATH].join(path.delimiter), RUNNER_TEMP: unix(runner), GITHUB_OUTPUT: unix(output), GITHUB_STEP_SUMMARY: unix(path.join(dir, 'summary')), GH_ARGS: unix(path.join(dir, 'gh-args')), NODE_MARKER: unix(path.join(dir, 'node-called')), JQ_MARKER: unix(path.join(dir, 'jq-called')), BATCH: 'batch', PROVIDER: 'test', MODEL: 'test', GLOSSARY_SHA: 'test', PASSED: passed, TEST_STATUS: passed === 'true' ? '0' : '1', BUILD_STATUS: '0', CHECK_STATUS: '0', GITHUB_REPOSITORY: 'example/repo' });
  async function run(name) {
    const file = path.join(dir, 'step.sh'); await writeFile(file, workflowStep(source, name));
    const result = spawnSync(bash, ['--noprofile','--norc','-e','-o','pipefail',unix(file)], { cwd: dir, env, encoding: 'utf8' });
    if (name === quality) assert.ok(existsSync(env.NODE_MARKER), 'node shim was not called');
    if (name === pr) {
      assert.ok(existsSync(env.JQ_MARKER), 'jq shim was not called');
      assert.ok(existsSync(env.GH_ARGS), 'gh shim was not called');
    }
    return result;
  }
  return { dir, runner, output, run };
}
// Scenario: announcement tests fail under GitHub bash. Purpose: preserve outputs and log for review.
test('UnitT10_測試失敗仍寫入品質結果', async t => {
  const f = await fixture(t, { nodeStatus: 1 }); if (!f) return;
  const result = await f.run(quality); assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(f.output, 'utf8'), 'passed=false\ntests=1\nbuild=0\ncheck=0\n');
  assert.ok(existsSync(path.join(f.runner, 'announcement-logs/tests.log')));
});
// Scenario: tests and gates pass. Purpose: record a passing result.
test('UnitT20_全部通過時記錄成功', async t => {
  const f = await fixture(t, { nodeStatus: 0 }); if (!f) return;
  assert.equal((await f.run(quality)).status, 0); assert.match(await readFile(f.output, 'utf8'), /^passed=true\ntests=0\n/m);
});
// Scenario: build status is missing. Purpose: fail the quality gate without aborting the step.
test('UnitT30_缺少建置狀態時記錄失敗', async t => {
  const f = await fixture(t, { nodeStatus: 0, build: null }); if (!f) return;
  assert.equal((await f.run(quality)).status, 0); assert.match(await readFile(f.output, 'utf8'), /^passed=false\ntests=0\nbuild=1\ncheck=0\n$/);
});
// Scenario: check status is missing. Purpose: fail the quality gate without aborting the step.
test('UnitT31_缺少檢查狀態時記錄失敗', async t => {
  const f = await fixture(t, { nodeStatus: 0, check: null }); if (!f) return;
  assert.equal((await f.run(quality)).status, 0); assert.equal(await readFile(f.output, 'utf8'), 'passed=false\ntests=0\nbuild=0\ncheck=1\n');
});
// Scenario: both status files are missing. Purpose: record both failures without aborting the step.
test('UnitT32_缺少建置及檢查狀態時記錄失敗', async t => {
  const f = await fixture(t, { nodeStatus: 0, build: null, check: null }); if (!f) return;
  assert.equal((await f.run(quality)).status, 0); assert.equal(await readFile(f.output, 'utf8'), 'passed=false\ntests=0\nbuild=1\ncheck=1\n');
});
// Scenario: a gate error exists. Purpose: prevent a passing quality result.
test('UnitT40_品質閘門有錯誤時記錄失敗', async t => {
  const f = await fixture(t, { nodeStatus: 0, gate: 'error\n' }); if (!f) return;
  assert.equal((await f.run(quality)).status, 0); assert.match(await readFile(f.output, 'utf8'), /^passed=false/m);
});
// Scenario: quality tests fail and the PR step runs. Purpose: create a draft with actionable errors.
test('UnitT50_測試失敗時建立待審草稿', async t => {
  const f = await fixture(t); if (!f) return;
  const result = await f.run(pr); assert.notEqual(result.status, 0); assert.equal(result.status, 1, result.stderr);
  const args = (await readFile(path.join(f.dir, 'gh-args'), 'utf8')).trim().split('\n');
  assert.deepEqual(args.slice(0, 2), ['pr', 'create']); assert.ok(args.includes('--draft'));
  assert.equal(args[args.indexOf('--label') + 1], 'announcements-needs-review'); assert.ok(!args.includes('auto-announcements'));
  const body = await readFile(args[args.indexOf('--body-file') + 1], 'utf8'); assert.match(body, /待修正錯誤/); assert.match(body, /announcement tests exited with code 1/);
});
// Scenario: quality passes and the PR step runs. Purpose: select automatic announcement handling.
test('UnitT60_全部通過時建立自動公告PR', async t => {
  const f = await fixture(t, { passed: 'true' }); if (!f) return;
  const result = await f.run(pr); assert.equal(result.status, 0, result.stderr);
  const args = (await readFile(path.join(f.dir, 'gh-args'), 'utf8')).trim().split('\n');
  assert.equal(args[args.indexOf('--label') + 1], 'auto-announcements'); assert.ok(!args.includes('--draft'));
});
// Scenario: a named step does not exist. Purpose: fail extraction explicitly.
test('UnitT70_找不到步驟時擲出錯誤', () => { assert.throws(() => workflowStep(source, 'missing step')); });
// Scenario: step definitions are ambiguous or lack a literal block. Purpose: reject invalid workflow extraction.
test('UnitT80_重複步驟或缺少區塊時擲出錯誤', () => {
  assert.throws(() => workflowStep('      - name: x\n        run: |\n          true\n      - name: x\n        run: |\n          true\n', 'x'));
  assert.throws(() => workflowStep('      - name: x\n        run: echo hi\n', 'x'));
});
