import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {parse} from 'yaml';
import {assertDeploymentConfig} from '../src/deploy/cloudflare.mjs';

export function assertStaticCiWorkflow(ci){
 assert.equal(ci.permissions.contents,'read');
 assert.ok(Object.hasOwn(ci.on,'pull_request'));assert.deepEqual(ci.on.push.branches,['main']);
 assert.ok(!ci.on.pull_request_target);
 assert.ok(!Object.hasOwn(ci.jobs,'deploy'),'static CI must not deploy');
 assert.ok(!JSON.stringify(ci).includes('secrets.'),'static CI must never receive secrets');
}

export function assertDeployWorkflow(workflow){
 assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);
 assert.equal(workflow.on.workflow_dispatch.inputs.source_data_commit.required,true);
 assert.equal(workflow.concurrency.group,'darktide-cloudflare-production');
 assert.equal(workflow.concurrency['cancel-in-progress'],false);
 assert.equal(workflow.concurrency.queue,'max');
 const handoff=workflow.on.workflow_dispatch.inputs.source_data_handoff;
 assert.equal(handoff.type,'boolean'); assert.equal(handoff.required,false); assert.equal(handoff.default,false);
 assert.equal(workflow.jobs.deploy.environment,'production');
 const tokenRef='secrets.CLOUDFLARE_DARKTIDE_WEB_DEPLOY_ACTIONS_API_TOKEN';
 const steps=workflow.jobs.deploy.steps;
 const pinned=steps.find(s=>s.with?.repository==='SyuanTsai/Darktide-GamesLantern-Assisted-Translation');
 assert.equal(pinned?.uses,'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803');
 assert.equal(pinned.with.ref,'a6a9f4e414902c4b290df09b724d71eaa6660f21');
 assert.equal(pinned.with.path,'.extension-reader'); assert.equal(pinned.with['persist-credentials'],false);
 const index=command=>steps.findIndex(s=>s.run?.includes(command));
 const staticIndex=index('scripts/verify-static.mjs dist'), browserIndex=index('scripts/browser-smoke.mjs dist');
 const gateIndex=index('scripts/verify-extension-compat.mjs'), handoffIndex=index('scripts/verify-source-handoff.mjs'), deployIndex=index('scripts/cloudflare-deploy.mjs');
 const source=steps.find(s=>s.with?.repository==='SyuanTsai/DarkTide-Source-Data');
 assert.equal(source.with['fetch-depth'],0); assert.equal(source.with.ref,'${{ inputs.source_data_commit }}');
 assert.ok(staticIndex>=0 && browserIndex>=staticIndex && gateIndex>browserIndex && handoffIndex>gateIndex && deployIndex>handoffIndex);
 const gate=steps[gateIndex]; assert.equal(gate.run.trim(),'node scripts/verify-extension-compat.mjs dist .extension-reader $env:SOURCE_DATA_COMMIT --snapshot');
 assert.equal(gate.env.SOURCE_DATA_COMMIT,'${{ inputs.source_data_commit }}');
 for (const step of [steps[staticIndex], steps[browserIndex], gate]) { assert.ok(!step.if && !step['continue-on-error']); }
 const order=steps[handoffIndex];assert.equal(order.id,'source_handoff');assert.equal(order.if,'inputs.source_data_handoff');
 assert.equal(order.run.trim(),'node scripts/verify-source-handoff.mjs .source-data .extension-reader $env:SOURCE_DATA_COMMIT');
 assert.equal(order.env.SOURCE_DATA_COMMIT,'${{ inputs.source_data_commit }}');assert.ok(!order['continue-on-error']);
 const deployCondition="${{ !inputs.source_data_handoff || steps.source_handoff.outputs.deploy == 'true' }}";
 const post=[steps[deployIndex],steps[index('scripts/cloudflare-runtime-smoke.mjs')],steps.find(s=>s.run?.includes('scripts/browser-smoke.mjs dist --origin'))];
 assert.ok(post.every(step=>step && step.if===deployCondition && !step['continue-on-error']));
 assert.ok(steps.indexOf(post[1])>deployIndex && steps.indexOf(post[2])>steps.indexOf(post[1]));
 assert.ok(!workflow.jobs.deploy.if && !workflow.jobs.deploy['continue-on-error']);
 assert.ok(steps.indexOf(pinned)<gateIndex);
 assert.equal(steps[deployIndex].env?.CLOUDFLARE_API_TOKEN,'${{ '+tokenRef+' }}');
 assert.equal(JSON.stringify(workflow).split(tokenRef).length-1,1,'only the deploy step may reference the Cloudflare token');

}

async function main(){
 for(const [name,preview]of [['wrangler.json',false],['wrangler.preview.json',true]]){
  assertDeploymentConfig(JSON.parse(await readFile(new URL('../'+name,import.meta.url),'utf8')),{preview});
 }
 const ci=parse(await readFile(new URL('../.github/workflows/static-ci.yml',import.meta.url),'utf8'));
 assertStaticCiWorkflow(ci);
 const release=parse(await readFile(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8'));
 assertDeployWorkflow(release);
 console.log('Cloudflare config and CI boundaries verified');
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
