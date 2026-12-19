// Schema 1.3.0 single-entity categories ("遊戲機制"), rendered from the
// version-verified entities index and one detail shard per item.
import { entityBreedNames, entityEnumLabel, entityFieldLabel } from './source-entity-labels.mjs';

export const ENTITY_ROUTE = 'mechanics';
export const ENTITY_GROUPS = Object.freeze([
  { label: '裝備與道具', categories: ['perks', 'stimms'] },
  { label: '敵人', categories: ['enemies', 'blightMarks', 'bossPools', 'encounters'] },
  { label: '任務與難度', categories: ['difficulties', 'modes', 'events', 'havocModifiers', 'maelstromModifiers'] },
]);
export const ENTITY_CATEGORY_LABELS = Object.freeze({
  perks: '珍品特長', stimms: '興奮劑', enemies: '敵人', blightMarks: '枯萎印記', bossPools: '頭目印記池',
  encounters: '遭遇戰', difficulties: '難度', modes: '遊戲模式', events: '任務事件',
  havocModifiers: '浩劫修正', maelstromModifiers: '大漩渦修正',
});
export const ENTITY_SECTION_LABELS = Object.freeze({ effect: '效果', conditions: '條件', calculation: '計算', notes: '補充說明', extra: '額外說明' });
export const ENTITY_UNIT_LABELS = Object.freeze({
  ratio: '比例', percent: '%', seconds: '秒', meters: '公尺', count: '個', points: '點', multiplier: '倍率', level: '級',
});
export const ENTITY_UNKNOWN_LABELS = Object.freeze({
  DYNAMIC_VALUE: '動態數值', RUNTIME_REFERENCE: '執行時參照', FUNCTION_GENERATED: '由函式產生',
  NOT_FOUND: '來源找不到定義', CONDITIONAL_EXPRESSION: '條件運算式',
});
export const ENTITY_UNRESOLVED_TEXT = '無法靜態解析';

function node(tag, value = null, className = '') {
  const result = document.createElement(tag);
  if (value !== null && value !== undefined) result.textContent = String(value);
  if (className) result.className = className;
  return result;
}
// An unverified text erratum is consistent with source, but its numbers were not automatically checked against extracted values, so it carries a visible badge.
export const ERRATUM_UNVERIFIED_TEXT = '數值未經自動比對';
export function sourceErratumNode(row, className = '') {
  const result = node('p', row.corrected, className);
  if (row.kind === 'text' && row.verification === 'unverified') result.append(node('span', ERRATUM_UNVERIFIED_TEXT, 'source-erratum-badge'));
  return result;
}
function link(href, label, className = '') {
  const result = node('a', label, className);
  result.href = href;
  return result;
}

export function entityDisplayName(item) {
  return item.name.zh || item.name.en;
}
export function entitySecondaryName(item) {
  if (item.name.origin === 'internal') return `內部名稱 ${item.name.en}`;
  return item.name.zh ? item.name.en : null;
}
export function entityValueText(field) {
  if (field.value === null) {
    const reason = ENTITY_UNKNOWN_LABELS[field.unknown] ?? '未翻譯原因';
    return `${ENTITY_UNRESOLVED_TEXT}（${reason}・${field.unknown}）`;
  }
  const scalar = value => value === null ? ENTITY_UNRESOLVED_TEXT : typeof value === 'boolean' ? (value ? '是' : '否') : String(value);
  const text = Array.isArray(field.value) ? field.value.map(scalar).join('、') : scalar(field.value);
  return withUnit(text, field.unit);
}
function withUnit(text, unit) {
  if (!unit) return text;
  const label = ENTITY_UNIT_LABELS[unit] ?? unit;
  return unit === 'percent' ? `${text} ${label}` : `${text}（${label}）`;
}
// Field name cell: the glossary label when one exists, with the raw key kept as secondary text.
function entityFieldNode(key) {
  const th = node('th', null);
  th.setAttribute('scope', 'row');
  const label = entityFieldLabel(key);
  if (label) th.append(node('span', label, 'source-entity-label'));
  th.append(node('code', key, label ? 'source-entity-raw' : ''));
  return th;
}
// Value cell: string values with a project term show the label followed by the raw value.
function entityValueNode(key, field, breedNames) {
  const values = Array.isArray(field.value) ? field.value : [field.value];
  const labels = field.value === null ? [] : values.map(value => entityEnumLabel(key, value, breedNames));
  if (!labels.some(Boolean)) return node('td', entityValueText(field));
  const td = node('td', null);
  values.forEach((value, i) => {
    if (i) td.append(node('span', '、'));
    if (labels[i]) td.append(node('span', labels[i], 'source-entity-label'), node('code', value, 'source-entity-raw'));
    else td.append(node('span', entityValueText({ value })));
  });
  if (field.unit) td.append(node('span', withUnit('', field.unit)));
  return td;
}
export function entitySearchText(item) {
  return [item.name.zh, item.name.en, item.key, item.effect].filter(Boolean).join(' ').toLocaleLowerCase('zh-Hant-TW');
}

function categoryNav(index, current, href) {
  const nav = node('nav', null, 'source-data-nav');
  nav.setAttribute('aria-label', '遊戲機制分類');
  for (const group of ENTITY_GROUPS) {
    for (const category of group.categories) {
      if (!index.categories.some(row => row.category === category)) continue;
      const item = link(href(category), ENTITY_CATEGORY_LABELS[category]);
      if (category === current) item.setAttribute('aria-current', 'page');
      nav.append(item);
    }
  }
  return nav;
}

function renderEmpty(main, gameVersion, setMetadata, url) {
  const header = node('header', null, 'page-intro');
  header.append(node('p', '遊戲機制', 'eyebrow'), node('h1', '遊戲機制'));
  main.append(header);
  const empty = node('section', null, 'empty-state source-entities-empty');
  empty.setAttribute('role', 'status');
  empty.append(node('h2', '此版本沒有遊戲機制資料'),
    node('p', `遊戲版本 ${gameVersion} 的來源資料沒有提供特長、興奮劑、敵人、任務事件、浩劫與大漩渦修正等分類。請使用上方版本選單切換到較新的遊戲版本。`));
  main.append(empty);
  setMetadata('遊戲機制', `遊戲版本 ${gameVersion} 沒有遊戲機制資料。`, url);
}

function renderHub(main, index, href) {
  const header = node('header', null, 'page-intro');
  header.append(node('p', '遊戲機制', 'eyebrow'), node('h1', '遊戲機制'),
    node('p', '依遊戲原始碼靜態整理的單一項目資料：特長、興奮劑、敵人、任務事件、難度與修正。'));
  main.append(header);
  for (const group of ENTITY_GROUPS) {
    const rows = group.categories.map(category => index.categories.find(row => row.category === category)).filter(Boolean);
    if (!rows.length) continue;
    const section = node('section', null, 'source-entity-group');
    section.append(node('h2', group.label));
    const nav = node('nav', null, 'category-grid source-entity-categories');
    nav.setAttribute('aria-label', group.label);
    for (const row of rows) {
      const card = link(href(row.category), null, 'surface category-card source-entity-category');
      card.dataset.entityCategory = row.category;
      card.append(node('strong', ENTITY_CATEGORY_LABELS[row.category]), node('span', `${row.count} 項`, 'count'));
      nav.append(card);
    }
    section.append(nav);
    main.append(section);
  }
}

function renderList(main, index, category, url, href, { renderSearch, syncSharedSearchQuery }) {
  const label = ENTITY_CATEGORY_LABELS[category];
  const header = node('header', null, 'page-intro');
  header.append(node('p', '遊戲機制', 'eyebrow'), node('h1', label));
  main.append(header, categoryNav(index, category, href));
  const input = renderSearch(main, url.searchParams.get('q') ?? '');
  const items = index.items.filter(item => item.category === category);
  const list = node('ul', null, 'shared-entry-list source-entity-list');
  list.setAttribute('aria-label', label);
  for (const item of items) {
    const row = node('li', null, 'shared-entry source-entity-entry');
    row.dataset.itemId = item.id;
    row.dataset.searchName = entitySearchText(item);
    const heading = node('h2');
    heading.append(link(href(category, { id: item.id }), entityDisplayName(item)));
    row.append(heading);
    const secondary = entitySecondaryName(item);
    if (secondary) row.append(node('p', secondary, 'shared-muted source-entity-name-en'));
    row.append(node('p', item.effect, 'source-entity-effect'));
    list.append(row);
  }
  main.append(list);
  const empty = node('p', '沒有符合搜尋條件的項目。', 'shared-muted source-entity-no-match');
  empty.setAttribute('role', 'status');
  main.append(empty);
  const applySearch = () => {
    syncSharedSearchQuery(input);
    const query = input.value.trim().toLocaleLowerCase('zh-Hant-TW');
    let visible = 0;
    for (const row of list.childNodes) {
      row.hidden = !row.dataset.searchName.includes(query);
      if (!row.hidden) visible++;
    }
    empty.hidden = visible > 0;
  };
  input.addEventListener('input', applySearch);
  applySearch();
}

function renderDetail(main, index, category, item, href) {
  const label = ENTITY_CATEGORY_LABELS[category];
  main.append(categoryNav(index, category, href));
  const article = node('article', null, 'shared-card source-detail-card source-entity-detail');
  article.dataset.itemId = item.id;
  const heading = node('header', null, 'detail-heading');
  heading.append(node('p', label, 'eyebrow'), node('h1', entityDisplayName(item)));
  const secondary = entitySecondaryName(item);
  if (secondary) heading.append(node('p', secondary, 'shared-muted source-entity-name-en'));
  if (item.name.origin === 'internal') heading.append(node('p', '遊戲沒有提供正式名稱，此處顯示原始碼內部名稱。', 'shared-muted'));
  article.append(heading);
  if (item.official) {
    // The game's own description, Chinese first; English folded when both exist.
    const official = node('section', null, 'source-entity-section source-entity-official');
    official.append(node('h2', '遊戲說明'), node('p', item.official.zh ?? item.official.en));
    if (item.official.zh && item.official.en) { const details = node('details'); details.append(node('summary', '英文原文'), node('p', item.official.en)); official.append(details); }
    article.append(official);
  }
  for (const [key, title] of Object.entries(ENTITY_SECTION_LABELS)) {
    const text = item.explanation[key];
    if (!text) continue;
    const section = node('section', null, 'source-entity-section');
    section.dataset.section = key;
    section.append(node('h2', title), node('p', text));
    article.append(section);
  }
  if (item.errata.length) {
    const errata = node('section', null, 'source-entity-section source-errata');
    errata.append(node('h2', '勘誤'));
    for (const row of item.errata.filter(row => row.locale === 'zh')) errata.append(sourceErratumNode(row, 'source-erratum-text'));
    const english = item.errata.filter(row => row.locale === 'en');
    if (english.length) { const details = node('details'); details.append(node('summary', '英文勘誤')); for (const row of english) details.append(sourceErratumNode(row)); errata.append(details); }
    article.append(errata);
  }
  const fields = Object.entries(item.values.fields);
  const values = node('section', null, 'source-entity-values');
  values.append(node('h2', '數值'));
  if (fields.length) {
    const scroll = node('div', null, 'tier-table-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', '數值表');
    const table = node('table', null, 'tier-table source-entity-table');
    table.append(node('caption', '來源數值'));
    const head = node('thead'); const headRow = node('tr');
    for (const title of ['欄位', '數值']) { const th = node('th', title); th.setAttribute('scope', 'col'); headRow.append(th); }
    head.append(headRow); table.append(head);
    const body = node('tbody');
    const breedNames = entityBreedNames(index);
    for (const [key, field] of fields) {
      const row = node('tr');
      row.dataset.field = key;
      const th = entityFieldNode(key);
      const td = entityValueNode(key, field, breedNames);
      if (field.value === null) { td.dataset.unknown = field.unknown; td.className = 'source-entity-unknown'; }
      row.append(th, td); body.append(row);
    }
    table.append(body); scroll.append(table); values.append(scroll);
  } else values.append(node('p', '此項目沒有可列出的數值欄位。', 'shared-muted'));
  article.append(values);
  const sources = node('section', null, 'source-entity-sources');
  sources.append(node('h2', '來源位置'));
  sources.append(node('p', `遊戲原始碼 commit ${item.source.commit.slice(0, 12)}`, 'shared-muted'));
  const list = node('ul', null, 'source-list');
  for (const file of item.source.files) { const row = node('li'); row.append(node('code', `${file.path}:${file.line}`)); list.append(row); }
  sources.append(list);
  article.append(sources);
  main.append(article);
  main.append(link(href(category), `返回${label}列表`, 'button-link'));
}

export function renderSourceEntities({ main, result, url, domain, setMetadata, renderSearch, syncSharedSearchQuery, renderNotFound }) {
  const gameVersion = result.manifest.gameVersion;
  const version = url.searchParams.get('version');
  const href = (category, params = {}) => {
    const query = new URLSearchParams({ ...params, ...(version ? { version } : {}) }).toString();
    return `/${ENTITY_ROUTE}/${category ? `${category}/` : ''}${query ? `?${query}` : ''}`;
  };
  const parts = url.pathname.split('/').filter(Boolean);
  const category = parts[1] ?? null;
  if (parts.length > 2 || (category && !Object.hasOwn(ENTITY_CATEGORY_LABELS, category))) return renderNotFound(main, url);
  const index = domain('entities-index');
  if (!index) {
    if (url.searchParams.has('id')) return renderNotFound(main, url);
    renderEmpty(main, gameVersion, setMetadata, url);
    return;
  }
  if (!category) {
    if (url.searchParams.has('id')) return renderNotFound(main, url);
    renderHub(main, index, href);
    setMetadata('遊戲機制', '依遊戲原始碼整理的特長、興奮劑、敵人、任務事件、難度與修正資料。', url);
    return;
  }
  if (!url.searchParams.has('id')) {
    renderList(main, index, category, url, href, { renderSearch, syncSharedSearchQuery });
    setMetadata(ENTITY_CATEGORY_LABELS[category], `${ENTITY_CATEGORY_LABELS[category]}列表（遊戲版本 ${gameVersion}）。`, url);
    return;
  }
  const id = url.searchParams.get('id');
  const indexItem = index.items.find(item => item.id === id && item.category === category);
  const shard = result.domains.find(row => row.kind === 'entity' && row.document.items?.[0]?.id === id)?.document;
  const item = shard?.category === category ? shard.items[0] : null;
  if (!indexItem || !item) return renderNotFound(main, url);
  renderDetail(main, index, category, item, href);
  setMetadata(entityDisplayName(item), indexItem.effect, url);
}
