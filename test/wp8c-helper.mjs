import { renderSharedPage } from '../web/shared-render.mjs';
export class Element {
  constructor(tag) { this.tagName=tag; this.childNodes=[]; this.dataset={}; this.value=''; this.attributes={}; }
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) { this.childNodes=nodes; this.value=''; }
  removeAttribute(k) { delete this.attributes[k]; } setAttribute(k,v) { this.attributes[k]=v; } focus() {}
  hasAttribute(k) { return Object.hasOwn(this.attributes,k); }
  get classList() { return {
    add: token => { this.className=[...new Set([...(this.className || '').split(' ').filter(Boolean),token])].join(' '); },
    remove: token => { this.className=(this.className || '').split(' ').filter(x=>x!==token).join(' '); },
    contains: token => (this.className || '').split(' ').includes(token),
  }; }
  addEventListener(event,handler) {
    if (!this.events) Object.defineProperty(this,'events',{value:new Map()});
    this.events.set(event,handler);
  }
  set textContent(v) { this.value=String(v); this.childNodes=[]; }
  get textContent() { return this.value+this.childNodes.map(x=>x.textContent).join(''); }
  querySelector(tag) { return this.childNodes.find(x=>x.tagName===tag) ?? null; }
}
export function renderWeapon(item, family, blessings, schemaVersion='1.1.0') {
  const old=globalThis.document;
  globalThis.document={head:new Element('head'),createElement:tag=>new Element(tag),createElementNS:(_ns,tag)=>new Element(tag),querySelector:()=>null,querySelectorAll:()=>[]};
  const main=new Element('main');
  const url=new URL(`https://example.test/weapons/?family=${encodeURIComponent(item.values.family)}&id=${encodeURIComponent(item.id)}&version=1.13.4`);
  try { renderSharedPage({main,buildMeta:new Element('p'),url,result:{sourceData:true,manifest:{gameVersion:'1.13.4',dataRevision:'a'.repeat(64)},versions:[],domains:[{kind:'weapons-index',document:{items:family}},{kind:'weapon-family',document:{schemaVersion,items:[item]}},...(blessings === null ? [] : [{kind:'blessings-index',document:{items:blessings}}])]}}); }
  finally {globalThis.document=old;}
  return main;
}
export function allNodes(root) {return [root,...root.childNodes.flatMap(allNodes)];}
