import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Scenario: The published blessing pages were delivered with missing effects despite existing public source descriptions.
// Purpose: Prevent accepting a release with blank core blessing/weapon effects again.
test('InterT10_published_blessings_have_effects_for_every_weapon',()=>{
 const c=JSON.parse(fs.readFileSync(new URL('../content/published/content.json',import.meta.url)));
 assert.deepEqual(c.blessings.filter(b=>!b.effect_zh_tw).map(b=>b.blessing_id),[]);
 assert.deepEqual(c.variants.filter(b=>!b.effect_zh_tw).map(b=>b.variant_id),[]);
});
// Scenario: Reviewed blessing repairs, Holy Tools, player wording, and SYP-723 icons change only their approved fields.
// Purpose: Reject accidental source, number, relation, or tree mutations during content recovery.
test('InterT20_effect_repairs_preserve_all_other_public_fields',()=>{
 const before=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/content-ux-20261011/content.before.json',import.meta.url)));
 const after=JSON.parse(fs.readFileSync(new URL('../content/published/content.json',import.meta.url)));
 const report=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/content-ux-20261011/player-text-repair.json',import.meta.url)));
 assert.equal(report.patches.length,45);
 for(const p of report.patches){const rows=p.kind==='blessing'?before.blessings:before.variants;const id=p.kind==='blessing'?'blessing_id':'variant_id';const row=rows.find(r=>r[id]===p.id);assert.equal(row.effect_zh_tw,null);row.effect_zh_tw=p.after;assert.match(p.pinned_sha256,/^[a-f0-9]{64}$/);}
 const review=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/content-ux-20261011/inapplicable-claims-review.json',import.meta.url)));
 assert.equal(review.removed.length,276);
 for(const item of review.removed){const tier=before.variants.find(v=>v.variant_id===item.variant_id).tier_claims.find(t=>t.tier===item.tier);assert.equal(item.claim.state,'unknown');tier.claims=tier.claims.filter(c=>c.claim_id!==item.claim.claim_id);}
 for(const p of review.effectPatches){const b=before.blessings.find(b=>b.blessing_id===p.blessing_id);assert.equal(b.effect_zh_tw,p.before);b.effect_zh_tw=p.after;}
 const holyBefore=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/holy-tools-20261011/before.json',import.meta.url)));
 const holyAfter=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/holy-tools-20261011/after.json',import.meta.url)));
 const holySources=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/holy-tools-20261011/public-sources.json',import.meta.url)));
 const holyIndex=before.skills.findIndex(s=>s.archetype==='zealot'&&s.skill_id==='zealot_weapon_special_damage');
 assert.deepEqual(before.skills[holyIndex],holyBefore,'Holy Tools baseline must match the reviewed before record');
 before.skills[holyIndex]=holyAfter;
 assert.equal(holySources.length,4);
 assert.ok(holySources.every(s=>s.source_id.startsWith('holy-tools-')));
 before.sources.push(...holySources);
 const wording=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/player-wording-20261012/review.json',import.meta.url)));
 assert.equal(wording.patches.length,wording.changed_fields);
 for(const p of wording.patches){
  assert.ok(['skills','blessings','variants','weapons','marks'].includes(p.kind));
  assert.ok(['effect_zh_tw','mechanics_zh_tw','trigger_zh_tw'].includes(p.field));
  const id={skills:'skill_id',blessings:'blessing_id',variants:'variant_id',weapons:'weapon_id',marks:'mark_id'}[p.kind];
  const row=before[p.kind].find(r=>r[id]===p.id);
  assert.ok(row,'reviewed record must exist');
  assert.equal(row[p.field],p.before,'wording baseline must match the reviewed text');
  row[p.field]=p.after;
 }
 const icons=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/syp-723-icons/icon-metadata.json',import.meta.url)));
 assert.equal(icons.ticket,'SYP-723');
 assert.equal(icons.asset_metadata.length,779);
 assert.equal(icons.added_assets.length,70);
 assert.equal(icons.weapon_asset_ids.length,70);
 assert.equal(icons.mark_asset_ids.length,135);
 assert.equal(icons.blessing_asset_ids.length,1);
 for(const p of icons.asset_metadata){
  const asset=before.assets.find(a=>a.asset_id===p.asset_id);
  assert.ok(asset,'reviewed asset must exist');
  assert.equal(asset.sha256,null,'icon metadata baseline must have null sha256');
  assert.equal(asset.media_type,null,'icon metadata baseline must have null media_type');
  asset.sha256=p.sha256;
  asset.media_type=p.media_type;
 }
 before.assets.push(...icons.added_assets);
 before.assets.sort((a,b)=>a.asset_id<b.asset_id?-1:a.asset_id>b.asset_id?1:0);
 for(const p of icons.weapon_asset_ids){
  const weapon=before.weapons.find(w=>w.weapon_id===p.weapon_id);
  assert.ok(weapon,'reviewed weapon must exist');
  assert.deepEqual(weapon.asset_ids,[],'weapon icon baseline must be empty');
  weapon.asset_ids=p.asset_ids;
 }
 for(const p of icons.mark_asset_ids){
  const mark=before.marks.find(m=>m.mark_id===p.mark_id);
  assert.ok(mark,'reviewed mark must exist');
  assert.deepEqual(mark.asset_ids,[],'mark icon baseline must be empty');
  mark.asset_ids=p.asset_ids;
 }
 for(const p of icons.blessing_asset_ids){
  const blessing=before.blessings.find(b=>b.blessing_id===p.blessing_id);
  assert.ok(blessing,'reviewed blessing must exist');
  assert.equal(p.blessing_id,'hit-and-run-activated');
  assert.deepEqual(p.before,[],'reviewed blessing icon baseline must be empty');
  assert.deepEqual(blessing.asset_ids,p.before,'blessing icon baseline must match the reviewed record');
  blessing.asset_ids=p.after;
 }
 // SYP-729 replaces only the two placeholder mastery icons with defaults.
 const placeholders=[['transonic_knife_p1','transonic_knife_p1_m1','github-7bb974343e7f0310c4ddcb5a6eb70cc53f12a36d5604b3c3cb01a3028ce7c6ce'],['transonic_sword_p1','transonic_sword_p1_m1','github-381a74c29cc32e3635de36038b00844c5fdc68e18a21b088553875671e93c484']];
 for(const [weaponId,markId,assetId] of placeholders){
  const weapon=before.weapons.find(w=>w.weapon_id===weaponId),mark=before.marks.find(m=>m.mark_id===markId);
  assert.deepEqual(weapon.asset_ids,[assetId]); assert.deepEqual(mark.asset_ids,[assetId]);
  weapon.asset_ids=[]; mark.asset_ids=[];
  assert.equal(before.assets.filter(a=>a.asset_id===assetId).length,1);
  before.assets=before.assets.filter(a=>a.asset_id!==assetId);
 }
 // SYP-945 adds the seven 1.14.3 weapon families with their marks, canonical routes and the pinned 1.14.3 source.
 const families=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/syp-945-weapon-families/weapon-families.json',import.meta.url)));
 assert.equal(families.ticket,'SYP-945');
 assert.equal(families.added_weapons.length,7); assert.equal(families.added_marks.length,9); assert.equal(families.added_routes.length,16);
 const byKey=(field)=>(a,b)=>a[field]<b[field]?-1:a[field]>b[field]?1:0;
 for(const w of families.added_weapons){assert.equal(before.weapons.some(x=>x.weapon_id===w.weapon_id),false);assert.deepEqual(w.asset_ids,[]);assert.equal(w.name_zh_tw,null);}
 before.sources.push(...families.added_sources);
 before.weapons.push(...families.added_weapons); before.weapons.sort(byKey('weapon_id'));
 before.marks.push(...families.added_marks); before.marks.sort(byKey('mark_id'));
 for(const kind of ['weapon','mark']){
  const first=before.routes.findIndex(r=>r.content_kind===kind);
  const block=[...before.routes.filter(r=>r.content_kind===kind),...families.added_routes.filter(r=>r.content_kind===kind)].sort(byKey('content_key'));
  before.routes=before.routes.filter(r=>r.content_kind!==kind); before.routes.splice(first,0,...block);
 }
 // SYP-945 then binds the Games Lantern mastery icons of the seven 1.14.3 families to each family and its marks.
 const familyIcons=JSON.parse(fs.readFileSync(new URL('../docs/acceptance/syp-945-weapon-families/weapon-icons.json',import.meta.url)));
 assert.equal(familyIcons.ticket,'SYP-945'); assert.equal(familyIcons.added_assets.length,7); assert.equal(familyIcons.bindings.length,7);
 for(const b of familyIcons.bindings){
  const weapon=before.weapons.find(x=>x.weapon_id===b.weapon_id); assert.deepEqual(weapon.asset_ids,[]); weapon.asset_ids=[b.asset_id];
  assert.deepEqual(before.marks.filter(m=>m.weapon_id===b.weapon_id).map(m=>m.mark_id),b.mark_ids);
  for(const m of before.marks.filter(m=>m.weapon_id===b.weapon_id)){assert.deepEqual(m.asset_ids,[]); m.asset_ids=[b.asset_id];}
 }
 before.assets.push(...familyIcons.added_assets); before.assets.sort(byKey('asset_id'));
 assert.deepEqual(after,before);
});
