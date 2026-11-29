import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeaponFamilies } from '../src/build/weapon-families.mjs';
import { sourceWeaponFamilies } from '../web/shared-view.mjs';

// Scenario: Content names, term fallbacks, missing names and invalid kinds are mixed.
// Purpose: Preserve only source families with valid classification and canonical names.
test('UnitT10_建置族名降級與分類', () => {
  const weapons = { items: ['z','a','b','c','d','e','f'].map(family => ({ values: { family } })) };
  const published = { weapons: [
    { weapon_id:'a', kind:'ranged', category:'ranged', name_zh_tw:' 名稱 ' },
    { weapon_id:'b', kind:'melee', category:'melee', name_zh_tw:null },
    { weapon_id:'c', kind:'melee', category:'melee', name_zh_tw:' ' },
    { weapon_id:'d', kind:'melee', category:'melee' },
    { weapon_id:'e', kind:'other', category:'other' },
    { weapon_id:'f', kind:'melee', category:'ranged' },
    { weapon_id:'extra', kind:'ranged', category:'ranged' },
  ] };
  const terms = { items: [{ id:'darktide:term:weapon-type:b', name:{ zh:'*Transonic Knife' } }, { id:'darktide:term:weapon-type:c', name:{ zh:'**  X' } }] };
  const result = buildWeaponFamilies({ published, weapons, terms, gameVersion:'1.13.4' });
  assert.deepEqual(Object.keys(result.families), ['a','b','c','d']);
  assert.deepEqual(Object.values(result.families).map(x => x.name), ['名稱','Transonic Knife','X',null]);
});
// Scenario: Each malformed family has one invalid field.
// Purpose: Reject invalid records without suppressing valid null names.
test('UnitT20_驗證文件與各族欄位', () => {
  const doc = { schemaVersion:'1.0.0', category:'weapon-families', gameVersion:'v', families:{ a:{name:null,kind:'melee'}, b:{name:' ',kind:'melee'}, c:{name:1,kind:'melee'}, d:{name:{},kind:'melee'}, e:{name:'x',kind:'other'}, f:{name:'x'}, g:{name:'x',kind:'ranged'} } };
  const families = new Set(['a','b','c','d','e','f']);
  assert.deepEqual([...sourceWeaponFamilies(doc,'v',families)], [['a',{name:null,kind:'melee'}]]);
  for (const patch of [{category:'x'}, {schemaVersion:'x'}, {gameVersion:'x'}, {families:[]}]) assert.equal(sourceWeaponFamilies({...doc,...patch},'v',families).size,0);
});
import { renderSharedPage } from '../web/shared-render.mjs';
import { readFile } from 'node:fs/promises';
class Element {
  constructor(tag) { this.tagName=tag; this.childNodes=[]; this.attributes={}; this.dataset={}; this.className=''; this.value=''; this.events=new Map(); }
  classList={ add:()=>{}, remove:()=>{} };
  append(...nodes){this.childNodes.push(...nodes)}
  replaceChildren(...nodes){this.childNodes=nodes;this.value=''}
  set textContent(v){this.value=String(v);this.childNodes=[]} get textContent(){return this.value+this.childNodes.map(n=>n.textContent).join('')}
  setAttribute(k,v){this.attributes[k]=v} removeAttribute(k){delete this.attributes[k]}
  addEventListener(k,v){this.events.set(k,v)} focus(){}
}
const all = root => [root,...root.childNodes.flatMap(all)];
const has = (n,c) => n.className.split(' ').includes(c);
const entries = [
  {id:'one',family:'a',name:{zh:'型號一',origin:'official'}},
  {id:'two',family:'a',name:{zh:null,origin:'official'}},
  {id:'three',family:'b',name:{zh:'型號三',origin:'glossary'}},
  {id:'four',family:'c',name:{zh:'未分類型號',origin:'official'}}
];
function render(query='', familyDoc={schemaVersion:'1.0.0',category:'weapon-families',gameVersion:'v',families:{a:{name:'遠程族',kind:'ranged'},b:{name:null,kind:'melee'}}}, iconDoc=null) {
  const old=globalThis.document;
  globalThis.document={head:new Element('head'),createElement:t=>new Element(t),createElementNS:(_n,t)=>new Element(t),querySelector:()=>null,querySelectorAll:()=>[]};
  try {
    const main=new Element('main');
    renderSharedPage({main,buildMeta:new Element('p'),url:new URL(`https://example.test/weapons/?${query}`),result:{sourceData:true,manifest:{gameVersion:'v',dataRevision:'a'.repeat(64)},versions:[],domains:[{kind:'weapons-index',document:{items:entries}},{kind:'weapon-families',document:familyDoc},{kind:'icon-presentation',document:iconDoc}]}});
    return main;
  } finally {globalThis.document=old}
}
// Scenario: Both category links and unknown categories are visited with a version.
// Purpose: Render only the selected families while keeping unclassified records and mark links.
test('UnitT30_分類導覽型號與未分類',()=>{
  for(const [query,label,selected] of [['','遠程武器','ranged'],['type=foo','遠程武器','ranged'],['type=melee','近戰武器','melee']]) {
    const main=render(query); const nodes=all(main); const tabs=nodes.find(n=>has(n,'weapon-type-tabs'));
    assert.equal(tabs.childNodes.find(n=>n.attributes['aria-current']==='page').href,`/weapons/?type=${selected}`);
    assert.equal(tabs.childNodes.filter(n=>n.attributes['aria-current']==='page').length,1);
    const list=main.childNodes.find(n=>n.attributes['aria-label']===label); assert.equal(list.childNodes.length,1);
    const family=list.childNodes[0].childNodes[0]; assert.ok(has(family,'weapon-group-family'));
    assert.equal(family.childNodes[1].textContent,selected==='ranged'?'遠程族':'名稱待確認');
    assert.ok(has(family.childNodes[0],'entry-icon'));
    assert.equal(family.href, selected==='ranged'?'/weapons/?family=a':'/weapons/?family=b');
    assert.equal(all(list.childNodes[0]).filter(n=>has(n,'weapon-group-family')).length,1);
    assert.equal(family.attributes['aria-label'],undefined); assert.equal(family.attributes.title,undefined);
    const marks=list.childNodes[0].childNodes[1];
    assert.deepEqual(marks.childNodes.map(x=>x.textContent),selected==='ranged'?['型號一','名稱待確認']:['型號三（非官方譯名）']);
    if(selected==='ranged') assert.equal(marks.childNodes[0].childNodes[0].href,'/weapons/?id=one&family=a');
    assert.ok(nodes.some(n=>has(n,'weapon-group-unclassified') && n.textContent.includes('未分類型號')));
  }
  const version=render('version=v'); const tabs=all(version).find(n=>has(n,'weapon-type-tabs'));
  assert.deepEqual(tabs.childNodes.map(x=>x.href),['/weapons/?type=ranged&version=v','/weapons/?type=melee&version=v']);
});
// Scenario: An old or invalid domain reaches the weapon index.
// Purpose: Preserve the previous family card grid.
test('UnitT40_舊資料保留卡片',()=>{
  for(const doc of [null,{schemaVersion:'bad'}]) assert.ok(all(render('',doc)).some(n=>has(n,'weapon-family-grid')));
});
// Scenario: Inspect desktop rules and the balanced mobile media block.
// Purpose: Keep icons proportional and groups usable on small screens.
test('UnitT50_CSS_響應式比例',async()=>{
  const css=await readFile(new URL('../web/style.css',import.meta.url),'utf8');
  const blocks=text=>{const result=[];let i=0;while(i<text.length){const o=text.indexOf('{',i);if(o<0)break;let d=1,j=o+1;while(j<text.length&&d){if(text[j]==='{')d++;if(text[j]==='}')d--;j++}assert.equal(d,0);result.push([text.slice(i,o).replace(/\/\*[\s\S]*?\*\//g,'').trim(),text.slice(o+1,j-1)]);i=j}return result};
  const rule=(text,sel)=>blocks(text).find(x=>x[0]===sel)?.[1]??'';
  assert.match(rule(css,'.weapon-group'),/display:\s*flex/);
  assert.match(rule(css,'.weapon-group-family'),/flex-direction:\s*row/);
  assert.match(rule(css,'.weapon-group-family .entry-icon'),/aspect-ratio:\s*740\s*\/\s*640/);
  assert.match(rule(css,'.weapon-group-family .entry-icon'),/width:\s*7\.5rem/);
  assert.match(rule(css,'.weapon-type-tabs a'),/min-height:\s*2\.75rem/);
  const mobile=blocks(css).filter(x=>x[0]==='@media (max-width: 760px)').map(x=>x[1]).join('\n');
  assert.match(rule(mobile,'.weapon-group-family'),/flex-basis:\s*100%/); assert.match(rule(mobile,'.weapon-group-marks'),/flex-direction:\s*column/);
});
import { buildSiteData } from '../src/build/site-data.mjs';
import { loadSourceData } from '../src/build/source-data.mjs';
import { createSourceClient } from '../web/source-client.mjs';
import { fileURLToPath } from 'node:url';
// Scenario: A published and an old build serve weapon routes.
// Purpose: Load the optional family domain only on the index.
test('InterT60_首頁限定載入與舊版相容',async()=>{
 const source=await loadSourceData({directory:fileURLToPath(new URL('./fixtures/source-data',import.meta.url)),fixture:true});
 for(const published of [null,{assets:[],weapons:[],marks:[],blessings:[],variants:[]}]) {
  const bundle=buildSiteData({source,published});
  const client=createSourceClient({build:{game_version:source.current.gameVersion,game_releases:bundle.pointers},fetchImpl:async path=>new Response(bundle.files.get(path.slice(1)),{headers:{'content-type':'application/json'}})});
  const index=JSON.parse([...bundle.files].find(([p])=>p.endsWith('/domains/weapons-index.json'))[1]);
  for(const search of ['',`?family=${encodeURIComponent(index.items[0].family)}`,`?id=${encodeURIComponent(index.items[0].id)}`]) {
   const result=await client.load({pathname:'/weapons/',search});
   assert.equal(result.domains.some(x=>x.kind==='weapon-families'),Boolean(published)&&!search);
  }
 }
});
// Scenario: A family icon has media and Games Lantern sources, while another has none.
// Purpose: Preserve decorative alt text, fallback sequence and one credit after unclassified groups.
test('UnitT70_圖片降級與署名位置',()=>{
 const media='https://github.com/user-attachments/assets/abcdef01-2345-6789-abcd-0123456789ab';
 const gl='https://gameslantern.com/storage/sites/darktide/blessings/example.png';
 const doc={schemaVersion:'1.0.0',category:'icon-presentation',gameVersion:'v',weapons:{a:{src:gl,mediaSrc:media,creditHref:gl,creditText:'credit'}},blessings:{}};
 const main=render('',undefined,doc); const list=main.childNodes.find(n=>n.attributes['aria-label']==='遠程武器');
 const icon=list.childNodes[0].childNodes[0].childNodes[0]; const [svg,img]=icon.childNodes;
 assert.equal(img.alt,''); assert.equal(img.src,media); img.events.get('error')(); assert.equal(img.src,gl);
 img.events.get('error')(); assert.equal(img.dataset.iconSource,'fallback'); assert.equal(svg.attributes['aria-hidden'],'true');
 const section=main.childNodes.find(n=>has(n,'weapon-group-unclassified'));
 assert.equal(main.childNodes[main.childNodes.indexOf(section)+1].className,'asset-credit');
 assert.equal(all(main).filter(n=>has(n,'asset-credit')).length,1);
 const missing=all(section).find(n=>has(n,'entry-icon')); assert.equal(missing.childNodes.length,1);
});
