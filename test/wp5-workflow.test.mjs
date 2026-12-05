import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
// Scenario: Inspect the production workflow as structured YAML.
// Purpose: Keep API and manual deployment pinned and gate both with tests and online commit verification.
test('UnitT10_正式部署可由API或手動workflow_dispatch指定commit並執行前後驗證', async () => {
  const workflow=YAML.parse(await readFile(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8'));
  assert.ok(!JSON.stringify(workflow).includes('retained-name-inputs'));
  assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);assert.equal(workflow.on.workflow_dispatch.inputs.source_data_commit.required,true);
  assert.deepEqual(workflow.permissions,{contents:'read'});assert.equal(workflow.concurrency.group,'darktide-cloudflare-production');assert.equal(workflow.concurrency['cancel-in-progress'],false);
  const job=workflow.jobs.deploy;assert.equal(job.environment,'production');assert.equal(job['runs-on'],'ubuntu-latest');
  const steps=job.steps;const runs=steps.map(s=>s.run??'').join('\n');assert.ok(runs.includes('^[0-9a-f]{40}$'));
  const checkout=steps.find(s=>s.with?.repository==='SyuanTsai/DarkTide-Source-Data');assert.equal(checkout.with.ref,'${{ inputs.source_data_commit }}');assert.equal(checkout.with['persist-credentials'],false);assert.equal(checkout.with.path,'.source-data');
  const index=command=>steps.findIndex(s=>s.run?.includes(command));assert.ok(index('npm test')<index('scripts/build.mjs'));assert.ok(index('scripts/build.mjs')<index('scripts/cloudflare-deploy.mjs'));assert.ok(index('scripts/cloudflare-deploy.mjs')<index('scripts/cloudflare-runtime-smoke.mjs'));
  assert.ok(runs.includes('--source-data-commit $env:SOURCE_DATA_COMMIT'));assert.ok(runs.includes('--origin https://darktide.tw-syuan.com'));
  for(const step of steps.filter(s=>s.uses?.startsWith('actions/')))assert.match(step.uses,/@[0-9a-f]{40}$/);
  const ci=YAML.parse(await readFile(new URL('../.github/workflows/static-ci.yml',import.meta.url),'utf8'));assert.ok(!JSON.stringify(ci).includes('retained-name-inputs'));assert.ok(ci.on.pull_request===null);assert.ok(ci.on.push);
  assert.equal(ci.jobs['static-package']['runs-on'],'ubuntu-latest');assert.equal(ci.jobs['static-package'].steps.filter(s=>s.run?.includes('cloudflare-deploy')).length,0);
  for (const job of [workflow.jobs.deploy, ci.jobs['static-package']]) {
    const reader=job.steps.find(s=>s.with?.repository==='SyuanTsai/Darktide-GamesLantern-Assisted-Translation');
    assert.equal(reader.with.ref,'08106d2f63807c181b2f7694c2614a1a7b53c857');
    assert.equal(reader.with.path,'.extension-reader');assert.equal(reader.with['persist-credentials'],false);
    const testStep=job.steps.find(s=>s.run==='npm test');assert.equal(testStep.env.SYP807_EXTENSION_DIR,'.extension-reader');
    assert.ok(job.steps.indexOf(reader)<job.steps.indexOf(testStep));
  }
});

// Scenario: The deployment gate is moved after deployment or configured to continue on error.
// Purpose: The deployment configuration rejects any bypass of the compatibility gate.
test('UnitT20_部署設定拒絕繞過相容性檢查', async () => {
 const {assertDeployWorkflow}=await import('../scripts/verify-deploy-config.mjs');
 const original=YAML.parse(await readFile(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8'));
 assert.doesNotThrow(()=>assertDeployWorkflow(original));
 for(const mutate of [steps=>{const i=steps.findIndex(s=>s.run?.includes('verify-extension-compat.mjs'));steps.push(...steps.splice(i,1));},steps=>{steps.find(s=>s.run?.includes('verify-extension-compat.mjs'))['continue-on-error']=true;}]) {
  const bad=structuredClone(original);mutate(bad.jobs.deploy.steps);assert.throws(()=>assertDeployWorkflow(bad));
 }
});

// Scenario: Automatic handoff runs inside the production queue and only guarded steps may deploy.
// Purpose: Preserve manual rollback and prevent a stale automatic run from deploying or bypassing checks.
test('UnitT30_automatic_handoff_queue_and_manual_bypass_are_guarded', async () => {
 const {assertDeployWorkflow}=await import('../scripts/verify-deploy-config.mjs');
 const workflow=YAML.parse(await readFile(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8'));
 assert.doesNotThrow(()=>assertDeployWorkflow(workflow));
 for(const mutate of [w=>{delete w.concurrency.queue;},w=>{w.jobs.deploy.steps.find(s=>s.id==='source_handoff').if='always()';},w=>{w.jobs.deploy.steps.find(s=>s.run?.includes('cloudflare-deploy.mjs')).if='always()';},w=>{w.jobs.deploy.steps.find(s=>s.with?.repository==='SyuanTsai/DarkTide-Source-Data').with['fetch-depth']=1;}]) {
  const bad=structuredClone(workflow);mutate(bad);assert.throws(()=>assertDeployWorkflow(bad));
 }
});
