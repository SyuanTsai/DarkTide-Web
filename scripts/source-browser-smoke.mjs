import { WEAPON_FAMILY_ENTRY_SELECTOR } from './smoke-selectors.mjs';
import { sha256 } from '../src/static/common.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createStaticServer } from './serve.mjs';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadAnnouncements } from '../src/build/announcements.mjs';
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
export function assertBlessingTiers(text, tiers, fixture = false) {
  for (const { tier } of tiers) assert.ok(text.includes(`LV${tier}`), `missing LV${tier}`);
  if (fixture) for (const tier of [1, 2, 3, 4]) assert.ok(text.includes(`LV${tier}`), `missing fixture LV${tier}`);
}
export async function runSourceBrowserSmoke(distPath, verification, { origin } = {}) {
  let server;
  if(!origin){server=await createStaticServer({distPath});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;}
  let browser;
  try {
    const localBrowser=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
    browser=await chromium.launch({headless:true,...(!existsSync(chromium.executablePath()) && localBrowser ? {executablePath:localBrowser} : {})});
    const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const visualRoutes = new Map([['home','/'], ['announcements','/announcements/'], ['history','/history/1.13.1/']]);
    const goto=async route=>{await page.goto(origin+route);await page.locator('#main h1').waitFor();assert.doesNotMatch(await page.locator('#main').innerText(),/資料驗證失敗|共享資料未能通過/);};
    const versionResponse=await page.request.get(origin+'/version.json');const version=await versionResponse.json();
    assert.equal(version.build_id,verification.build_id);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await goto('/');
      await page.locator('.design-home-hero').waitFor();
      const nav = page.locator('.design-home-grid');
      assert.equal(await nav.locator('a').count(), 6);
      assert.ok(await nav.locator('a').evaluateAll(links => links.every(link => new URL(link.href).searchParams.has('version'))));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'homepage must fit viewport ' + width);
      await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === '#141416');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const skillRequests = [];
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (/^\/data\/[^/]+\/domains\/skills(?:\/|\.json$)/.test(pathname)) skillRequests.push(pathname);
    });
    const weaponRequests = [];
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (/^\/data\/[^/]+\/domains\/(?:weapons\/|weapons-index\.json$|weapon-families\.json$)/.test(pathname)) {
        weaponRequests.push(pathname);
      }
    });
    let testedTrees = 0;
    for(const pointer of version.game_releases){
      const manifest=await(await page.request.get(origin+pointer.manifest_path)).json();
      assert.equal(manifest.gameVersion,pointer.game_version);
      assert.equal(manifest.schemaVersion, '3.1.0');
      const prefix = '/data/' + manifest.dataRevision + '/';
      const skillIndex = await (await page.request.get(origin + prefix + 'domains/skills-index.json')).json();
      const presentationFile = manifest.files.find(row => row.kind === 'skill-presentation');
      const presentation = presentationFile && await (await page.request.get(origin + prefix + presentationFile.path)).json();
      const params = { version: pointer.game_version };
      const skillsRoute = query => '/skills/?' + new URLSearchParams({ ...query, ...params });
      const entries = page.locator('#main .shared-entry[data-item-id]');
      skillRequests.length = 0;
      await goto(skillsRoute({}));
      assert.equal(await entries.count(), skillIndex.items.length);
      assert.equal(await entries.locator('a[href*="?id="]').count(), skillIndex.items.length);
      assert.equal(await entries.locator('dl, [data-section]').count(), 0);
      const [first] = skillIndex.items;
      assert.ok(first, 'smoke data must contain skills');
      const effect = first.explanation.effect || first.official.zh || '此技能尚無繁體中文效果說明。';
      assert.ok((await entries.first().textContent()).includes(effect));
      assert.deepEqual(skillRequests, [], 'skill list requests no shard or monolith');
      const [tree] = presentation?.trees ?? [];
      if (tree) {
        await goto(skillsRoute({ archetype: tree.archetype, tree: tree.tree }));
        const nodes = page.locator('.source-talent-tree .talent-node');
        assert.equal(await nodes.count(), tree.nodes.length);
        const skillNode = tree.nodes.findIndex(node => node.skillId !== null);
        if (verification.package_kind === 'fixture') assert.ok(skillNode >= 0, 'fixture tree must contain a skill-backed node');
        await nodes.nth(Math.max(0, skillNode)).click();
        if (skillNode >= 0) {
          const item = skillIndex.items.find(item => item.id === tree.nodes[skillNode].skillId);
          assert.ok(item, 'selected node must reference an indexed skill');
          if (verification.package_kind === 'fixture') assert.ok(item.explanation.effect, 'fixture node must have effect text');
          const nodeEffect = item.explanation.effect || item.official.zh || '此技能尚無繁體中文效果說明。';
          const panel = page.locator('.tree-detail');
          const detail = panel.getByRole('link', { name: '開啟技能詳情', exact: true });
          assert.equal(await detail.getAttribute('href'), skillsRoute({ id: item.id }));
          assert.ok((await panel.textContent()).includes(nodeEffect), 'tree panel must show the selected skill effect');
        }
        assert.deepEqual(skillRequests, [], 'skill tree requests no shard or monolith');
        const listSwitch = page.getByRole('link', { name: '改用清單檢視', exact: true });
        await listSwitch.click();
        await page.waitForURL(url => url.searchParams.get('view') === 'list');
        const listParams = new URL(page.url()).searchParams;
        assert.equal(listParams.get('archetype'), tree.archetype);
        assert.equal(listParams.get('tree'), tree.tree);
        await page.locator('#main nav[aria-label="職業與天賦樹"]').waitFor();
        const expectedIds = skillIndex.items
          .filter(item => item.values.archetype === tree.archetype && item.values.tree === tree.tree)
          .map(item => item.id);
        if (verification.package_kind === 'fixture') {
          assert.ok(expectedIds.length > 0 && expectedIds.length < skillIndex.items.length,
            'fixture tree skills must be a strict subset of all release skills');
          assert.deepEqual(new Set(expectedIds), new Set(tree.nodes.map(node => node.skillId).filter(Boolean)));
        }
        assert.deepEqual(await entries.evaluateAll(nodes => nodes.map(node => node.dataset.itemId)), expectedIds);
        assert.deepEqual(skillRequests, [], 'filtered skill list requests no shard or monolith');
        testedTrees++;
      }
      await goto(skillsRoute({ id: first.id }));
      const article = page.locator('#main article.shared-entry[data-item-id]');
      assert.equal(await article.count(), 1);
      assert.equal(await article.getAttribute('data-item-id'), first.id);
      assert.equal(await article.locator('dl').count(), 1);
      assert.deepEqual(skillRequests, [prefix + first.path], 'skill detail requests exactly the selected shard');
      skillRequests.length = 0;
      const absentId = 'darktide:skill:veteran:syp741_absent_smoke';
      assert.ok(!skillIndex.items.some(item => item.id === absentId), 'smoke skill ID must be absent');
      await Promise.all([
        page.waitForRequest(origin + prefix + 'domains/skills-index.json'),
        goto(skillsRoute({ id: absentId })),
      ]);
      assert.equal(await page.locator('#main h1').innerText(), '找不到');
      assert.deepEqual(skillRequests, [], 'unknown skill requests no shard');
      await goto(`/blessings/?version=${pointer.game_version}`);
      await page.locator('#main a[href*="id="]').first().click();await page.locator('[data-item-id]').first().waitFor();
      const id=new URL(page.url()).searchParams.get('id');
      const blessingFile=manifest.files.find(f=>f.kind==='blessings-index');
      const index=await(await page.request.get(origin+`/data/${manifest.dataRevision}/${blessingFile.path}`)).json();
      const shard=index.items.find(item=>item.id===id);
      const blessing=await(await page.request.get(origin+`/data/${manifest.dataRevision}/${shard.path}`)).json();
      assertBlessingTiers(await page.locator('#main').innerText(),blessing.items.find(item=>item.id===id).values.tiers,verification.package_kind==='fixture');
      const weaponsPath = prefix + 'domains/weapons-index.json';
      const weaponIndex = await (await page.request.get(origin + weaponsPath)).json();
      const weaponRoute = query => '/weapons/?' + new URLSearchParams({ ...query, ...params });
      const weaponArticles = page.locator('#main article[data-item-id]');
      weaponRequests.length = 0;
      await goto(weaponRoute({}));
      const artFrame = page.locator('.weapon-group-family .entry-icon, .weapon-family-card .entry-icon').first();
      await artFrame.waitFor();
      assert.ok((await artFrame.boundingBox()).width >= 100, 'weapon image frame must remain legible on mobile');
      assert.deepEqual(weaponRequests, [weaponsPath], 'weapon list requests the index and no detail or classification shard');
      const firstModelLink = await page.locator(WEAPON_FAMILY_ENTRY_SELECTOR).first().getAttribute('href');
      const model = new URL(firstModelLink, origin).searchParams.get('family');
      const modelItems = weaponIndex.items.filter(item => item.family === model);
      assert.ok(modelItems.length, 'weapon directory links to an indexed model');
      const [firstMark] = modelItems;
      if (pointer.game_version === version.game_version) {
        for (const [name, route] of [
          ['weapons',weaponRoute({})], ['weapon-detail',firstModelLink],
          ['skills',skillsRoute({})], ['skill-detail',skillsRoute({id:first.id})],
          ['blessings','/blessings/?'+new URLSearchParams(params)],
          ['blessing-detail','/blessings/?'+new URLSearchParams({...params,id})],
          ['terms','/terms/?'+new URLSearchParams(params)],
          ['game-changes','/game-changes/?'+new URLSearchParams(params)],
          ['not-found',skillsRoute({id:absentId})],
        ]) visualRoutes.set(name,route);
        if (tree) visualRoutes.set('talent-tree',skillsRoute({archetype:tree.archetype,tree:tree.tree}));
      }

      weaponRequests.length = 0;
      await goto(firstModelLink);
      assert.deepEqual(await weaponArticles.evaluateAll(nodes => nodes.map(node => node.dataset.itemId)),
        modelItems.map(item => item.id), 'model page renders only its own marks');
      assert.deepEqual(weaponRequests, [weaponsPath, prefix + firstMark.path], 'model page requests only its series shard');

      const selectedMark = modelItems.at(-1);
      weaponRequests.length = 0;
      await goto(weaponRoute({ family: model, mark: selectedMark.id }));
      assert.deepEqual(await weaponArticles.evaluateAll(nodes => nodes.map(node => node.dataset.itemId)),
        [selectedMark.id], 'the mark query selects the existing mark ID');
      assert.deepEqual(weaponRequests, [weaponsPath, prefix + firstMark.path], 'mark page requests the same series shard');

      weaponRequests.length = 0;
      await goto(weaponRoute({ family: model, mark: selectedMark.mark }));
      assert.deepEqual(await weaponArticles.evaluateAll(nodes => nodes.map(node => node.dataset.itemId)),
        modelItems.filter(item => item.mark === selectedMark.mark || item.id === selectedMark.mark).map(item => item.id),
        'the legacy mark value still selects the matching marks');
      assert.deepEqual(weaponRequests, [weaponsPath, prefix + firstMark.path], 'legacy mark page requests the same series shard');
      await goto(`/terms/?version=${pointer.game_version}`);
      assert.ok(await page.locator('nav[aria-label="術語分類"] a').count());
      await goto(`/game-changes/?version=${pointer.game_version}`);
      if(!manifest.files.some(f=>f.kind==='game-changes'))assert.ok((await page.locator('#main').innerText()).includes('此版本尚無遊戲變更紀錄'));
    }
    if(verification.package_kind==='fixture'){
      assert.ok(testedTrees > 0, 'fixture smoke data must contain a skill tree');
      await goto('/skills/?version=9.9.2&id=darktide%3Askill%3Afixture_a');
      const text = await page.locator('#main article').innerText();
      for (const expected of ['官方原文', '原始碼未公開', '效果', '條件', '計算', '補充', '額外']) assert.ok(text.includes(expected), expected);
      await goto('/skills/?version=9.9.2&id=darktide%3Askill%3Afixture_b');
      assert.match(await page.locator('#main article').innerText(), /非官方譯名/);
      assert.equal(await page.locator('[data-item-id="darktide:skill:fixture_b"] [data-section]').count(), 1);
      await goto('/blessings/?id=darktide%3Ablessing%3Afixture_a');assert.ok((await page.locator('.source-errata').first().innerText()).includes('勘誤'));
    }
    const announcementCount = (await loadAnnouncements(repoRoot)).items.length;
    // SYP-740: the list reads only the announcement index; one detail page reads exactly one shard.
    const announcementRequests = [];
    const trackAnnouncements = request => { const { pathname } = new URL(request.url()); if (/^\/data\/[^/]+\/domains\/announcements(?:\/|[-.])/.test(pathname)) announcementRequests.push(pathname); };
    page.on('request', trackAnnouncements);
    await goto('/announcements/');
    assert.ok(announcementRequests.some(path => path.endsWith('/domains/announcements-index.json')), 'announcement list must read the index');
    assert.deepEqual(announcementRequests.filter(path => !path.endsWith('/domains/announcements-index.json')), [], 'announcement list must not read shards or the retired monolith');
    assert.equal(await page.locator('.shared-announcement-entry').count(),announcementCount);{const dates=await page.locator('.shared-announcement-entry .shared-muted').allInnerTexts();assert.deepEqual(dates,[...dates].sort().reverse(),'announcements must list newest first');}
    await page.locator('.shared-announcement-entry a[href^="/announcements/"]').first().click();await page.locator('.shared-announcement-content').waitFor();
    assert.equal(announcementRequests.filter(path => /\/domains\/announcements\//.test(path)).length, 1, 'announcement detail must read exactly one shard');
    page.off('request', trackAnnouncements);
    visualRoutes.set('announcement-detail',new URL(page.url()).pathname+new URL(page.url()).search);
    await goto('/history/1.13.1/');assert.match(await page.locator('#main').innerText(),/1.13.1 歷史資料/);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({width,height:900});
      for (const [name,route] of visualRoutes) {
        await goto(route);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name+' overflows at '+width);
        if (name === 'weapons') {
          const frame=page.locator('.weapon-group-family .entry-icon, .weapon-family-card .entry-icon').first();
          await frame.waitFor();
          assert.ok((await frame.boundingBox()).width >= 100,'weapon art frame at '+width);
        }
        if (name === 'not-found') assert.equal(await page.locator('#main h1').innerText(),'找不到');
      }
    }
    await page.setViewportSize({width:390,height:844});
    await goto('/history/1.13.1/');
    console.log('V7 responsive route matrix passed: '+visualRoutes.size+' routes × 3 viewport widths.');
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile layout overflows');
    const response=await page.request.get(origin+'/source-data/current.json');assert.equal(response.headers()['access-control-allow-origin'],'*');assert.match(response.headers()['cache-control'],/no-cache/);
    const rawPrefix=`/source-data/${version.game_version}/`;
    const transportResponse=await page.request.get(origin+rawPrefix+'weapons.manifest.json');
    assert.equal(transportResponse.status(),200); assert.match(transportResponse.headers()['content-type'],/application\/json/i); assert.equal(transportResponse.headers()['access-control-allow-origin'],'*');
    const transport=await transportResponse.json(), part=transport.parts[0], partResponse=await page.request.get(origin+rawPrefix+part.path);
    assert.equal(partResponse.status(),200); assert.match(partResponse.headers()['content-type'],part.path.endsWith('.bin')?/application\/octet-stream/i:/application\/json/i); assert.equal(partResponse.headers()['access-control-allow-origin'],'*');
    const partBytes=await partResponse.body(); assert.equal(partBytes.length,part.sizeBytes); assert.equal(sha256(partBytes),part.sha256);
    console.log('Source-Data browser smoke passed: skill list/tree/detail requests, explanations, tiers, weapon list/model/mark requests, announcements, history and mobile layout.');
  }finally{if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));}
}
