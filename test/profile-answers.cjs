const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fixture = require('./answers-fixture.cjs');

const site = 'https://www.zhihu.com';
const live = process.argv.includes('--live');
const components = process.argv.includes('--components');
const control = process.argv.includes('--control');
const login = process.argv.includes('--login');
const search = process.argv.includes('--search');
const resultsOnly = process.argv.includes('--results-only');
const mouse = components || (search && !live);
const author = live || components ? '/people/19-66-52-51-38' : fixture.profile;
const fallbackDetail = live ? '/question/637033038/answer/2116181157192716530' : fixture.detail;
const widths = [393, 320, 375, 402, 768, 1024, 393];
const report = [];
const output = path.join(__dirname, 'screenshots', 'answers');
const script = path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js');
const auth = path.join(__dirname, 'auth-state.json');
const cardList = search ? '.SearchMain .AnswerItem' : '.ProfileMain .Profile-answers .AnswerItem';
const timeout = live ? 12000 : 1700;

// 记录最终文档与目标接口，不落盘 Cookie、请求头、正文、账号或查询参数。
function monitor(context, result) {
  const pending = [];
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== site || response.request().method() !== 'GET') return;
    let kind;
    if (search && (url.pathname === '/search' || url.pathname.endsWith('/search_v3'))) kind = 'list';
    else if (url.pathname === '/api/v4/members/' + author.split('/')[2] + '/answers') kind = 'list';
    else if (response.request().resourceType() === 'document') {
      if (/^\/question\/\d+\/answer\/\d+$/.test(url.pathname)) kind = 'detail';
      else if (url.pathname === author || url.pathname === author + '/answers') kind = 'profile';
    }
    if (!kind) return;
    const event = {kind, status:response.status()};
    result.responses.push(event);
    if (event.status >= 400) pending.push(response.json().then(body => {
      const code = body?.error?.code;
      if (Number.isInteger(code)) event.code = code;
    }).catch(() => {}));
  });
  return async () => Promise.all(pending);
}

async function state(page, kind, target, result) {
  const selector = kind === 'list' ? cardList : '.AnswerItem';
  await page.waitForFunction(sel => {
    const text = document.body?.innerText || '';
    return document.querySelector(sel + ' .RichContent') ||
      /系统繁忙|还没有回答|暂时限制本次访问|40362/.test(text) ||
      document.querySelector('.SignFlowHomepage');
  }, selector, {timeout}).catch(e => { if (e.name !== 'TimeoutError') throw e; });
  const url = new URL(page.url());
  if (url.origin !== site || /^\/(signin|login)/.test(url.pathname)) return 'LOGIN_OR_REDIRECT';
  if (url.pathname !== target) return 'WRONG_TARGET';
  if (target === '/search' && url.searchParams.get('q') !== 'JavaScript') return 'WRONG_QUERY';
  const last = result.responses.findLast(r => r.kind === kind);
  if (last?.status >= 400) return 'HTTP_' + last.status;
  if (kind === 'list' && result.responses.findLast(r => r.kind === 'profile')?.status >= 400)
    return 'PROFILE_HTTP_ERROR';
  const body = await page.locator('body').innerText();
  if (/系统繁忙|暂时限制本次访问/.test(body) && !await page.locator(selector).count()) return 'SITE_ERROR';
  if (kind === 'list' && body.includes('还没有回答') && !await page.locator(selector).count()) return 'EMPTY';
  const text = page.locator(selector + ' .RichContent-inner:visible').first();
  if (!await text.isVisible() || !await text.evaluate(el =>
    el.textContent.trim().length > 0 || !!el.querySelector('img,video'))) return 'NO_CONTENT';
  return 'READY';
}

async function measure(page, selector, label, result) {
  const card = page.locator(selector + ':visible').first();
  if (!live && !components && label !== 'expanded') {
    await page.waitForFunction(() => window.firstRight > 0);
    assert(await page.evaluate(() => window.firstRight <= document.documentElement.clientWidth + 1),
      label + ' overflowed on its first frame');
  }
  for (const width of widths) {
    await page.setViewportSize({width,height:852});
    await page.waitForTimeout(components ? 400 : 350);
    const metrics = await card.evaluate(el => {
      const doc = document.documentElement;
      const column = document.getElementById('root').getBoundingClientRect();
      const box = el.querySelector('.RichContent-inner').getBoundingClientRect();
      const bar = el.querySelector('.ContentItem-actions,.RichContent-actions');
      const results = el.closest('.SearchMain');
      const cover = results && el.querySelector('.RichContent.is-collapsed .RichContent-cover')?.getBoundingClientRect();
      // 只计入与摘要并排的可见封面，不把空白间隙算作正文。
      const coverWidth = cover?.width && cover.right <= box.left + 1 && cover.top < box.bottom && cover.bottom > box.top
        ? cover.width : 0;
      const clippedNode = [...(results || el).querySelectorAll('.ContentItem-title,.RichContent-cover,.RichContent-inner p,.ContentItem-actions button,.SearchItem-time')]
        .find(node => {
          const r = node.getBoundingClientRect();
          return r.width && (r.left < column.left - 1 || r.right > column.right + 1);
        });
      return {viewport:doc.clientWidth, documentWidth:doc.scrollWidth, left:box.left, right:box.right,
        columnWidth:column.width, contentWidth:box.width, coverWidth, clipped:!!clippedNode,
        overflow:clippedNode && {tag:clippedNode.tagName,
          left:clippedNode.getBoundingClientRect().left, right:clippedNode.getBoundingClientRect().right},
        bar:bar && getComputedStyle(bar).position};
    });
    result.layouts.push({label,width,...metrics});
    const {viewport,documentWidth,left,right,contentWidth,clipped,bar} = metrics;
    const desktop = mouse && width > 768;
    const limit = search && label !== 'detail' ? 720 : 900;
    const column = desktop ? Math.min(limit, viewport - 128) : Math.min(viewport, 640);
    const edge = desktop ? Math.min(350, Math.max(40, viewport - column - 88)) : (viewport - column) / 2;
    assert.equal(metrics.columnWidth, column, label + ' column width at ' + width);
    assert(documentWidth <= viewport + 1 && left >= edge - 1 && right <= edge + column + 1 && !clipped, label + ' clipped at ' + width);
    assert(contentWidth + metrics.coverWidth >= column - 80 && contentWidth >= column / 2,
      label + ' squeezed at ' + width);
    assert.equal(bar, 'static', label + ' actions must scroll with the answer');
    if (!live && !components && label === 'detail') {
      const frame = await page.locator('.css-frame').boundingBox();
      assert.equal(frame.width, column);
      assert.equal(contentWidth, column - (desktop ? 0 : 24));
      for (const selector of ['h1','.QuestionRichText','.AnswerItem .RichContent-inner']) {
        const box = await page.locator(selector).first().boundingBox();
        assert.equal(box.x, edge + (desktop ? 0 : 12), selector + ' left at ' + width);
        assert.equal(box.width, contentWidth, selector + ' width at ' + width);
      }
      assert(await page.locator('.css-row > *').evaluateAll(nodes => nodes.every(node => {
        const r = node.getBoundingClientRect();
        const row = node.parentElement.getBoundingClientRect();
        return r.width && r.left >= row.left - 1 && r.right <= row.right + 1 && r.bottom <= row.bottom + 1;
      })), 'Invitation or share action clipped at ' + width);
    }
    if (search && label === 'list') {
      const back = page.locator('.App-main button').filter({hasText:/^←$/}).first();
      if (!live || await back.count()) {
        assert(await back.isVisible(), 'Back button must remain accessible');
        assert(await back.evaluate((b, desktop) => {
          const hint = b.parentElement;
          const box = b.getBoundingClientRect();
          const clear = desktop ? box.left >= document.querySelector('.SearchMain').getBoundingClientRect().right && box.right <= innerWidth
            : getComputedStyle(hint).position === 'static';
          return hint.hasAttribute('data-zhihu-search-back') && clear
            && [...hint.children].every(e => e === b || !e.offsetHeight);
        }, desktop), 'Search back hint overlaps results');
      }
    }
  }
}

async function expandAndFold(page, result) {
  const cards = page.locator(cardList);
  const index = await cards.evaluateAll(nodes => nodes.findIndex(el =>
    [...el.querySelectorAll('.RichContent.is-collapsed button')].some(b => b.offsetHeight && /阅读全文/.test(b.innerText))));
  if (index < 0) return 'NO_EXPANDABLE_CARD';
  const card = cards.nth(index);
  const before = await page.locator(cardList + ' .RichContent.is-collapsed').count();
  const button = card.locator('button:visible').filter({hasText:/阅读全文/}).first();
  const inner = card.locator('.RichContent-inner').first();
  assert((await inner.boundingBox()).height <= 241);
  await button.click();
  await card.locator('.RichContent:not(.is-collapsed)').first().waitFor({timeout});
  await measure(page, cardList + ':has(.RichContent:not(.is-collapsed))', 'expanded', result);
  const fold = card.locator('button.ContentItem-rightButton').filter({hasText:/收起/}).first();
  await fold.waitFor({timeout});
  if ((await inner.boundingBox()).height > 1150) {
    await inner.evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top + 460));
    await page.waitForTimeout(180);
    assert(!await page.locator('#zhihu-collapse-btn').isVisible());
    await page.evaluate(() => scrollBy(0, -180));
    await page.locator('#zhihu-collapse-btn').click({timeout:2000});
    result.floating = true;
  } else await fold.click();
  await card.locator('.RichContent.is-collapsed').first().waitFor({timeout});
  assert.equal(await page.locator(cardList + ' .RichContent.is-collapsed').count(), before);
  assert((await inner.boundingBox()).height <= 241);
  return 'PASSED';
}

async function verifyPanel(page, ready) {
  await page.evaluate(() => window.__diagnoseOverflow());
  const text = await page.locator('#zhihu-diag-panel').innerText();
  assert(text.includes(ready ? '已显示正文' : '正文未显示'));
  await page.locator('#diag-btn-close').click();
}

// 独立的组件测试。只在内存中复用动态页已经展示的回答及样式，不保存原网页或重放接口。
async function checkComponents(browser) {
  const result = {scenario:'components', layouts:[]};
  report.push(result);
  const source = await browser.newContext({storageState:auth, viewport:{width:393,height:852}, serviceWorkers:'block'});
  await source.route('**/*', r => ['GET','HEAD','OPTIONS'].includes(r.request().method()) ? r.continue() : r.abort());
  const page = await source.newPage();
  const styles = new Map();
  page.on('response', r => {
    if (r.ok() && r.request().resourceType() === 'stylesheet')
      styles.set(r.url(), r.body().catch(() => null));
  });
  await page.addInitScript({path:script});
  await page.goto(site + author, {waitUntil:'domcontentloaded'});
  const cards = page.locator('.ProfileMain .ProfileActivities .AnswerItem');
  const expand = cards.locator('button:visible').filter({hasText:/阅读全文/}).first();
  await expand.waitFor({timeout:12000});
  const selected = await expand.evaluate(b => [...document.querySelectorAll('.ProfileMain .ProfileActivities .AnswerItem')]
    .indexOf(b.closest('.AnswerItem')));
  assert(selected >= 0);
  const card = cards.nth(selected);
  const collapsed = await card.evaluate(el => el.outerHTML);
  await expand.click();
  const fold = card.locator('button.ContentItem-rightButton').filter({hasText:/收起/}).first();
  await fold.waitFor({timeout:8000});
  const expanded = await card.evaluate(el => el.outerHTML);
  const css = await page.evaluate(() => [...document.querySelectorAll('style:not(#custom-layout-css),link[rel=stylesheet]')]
    .map(s => s.href ? {url:s.href} : {inline:s.textContent}));
  const sheets = await Promise.all(css.map(async s => s.url ? (await styles.get(s.url))?.toString('utf8') : s.inline));
  result.stylesheets = sheets.filter(Boolean).length;
  assert(sheets.some(s => s?.includes('.ContentItem')), 'Missing native answer styles');
  await fold.click();
  await card.locator('.RichContent.is-collapsed').waitFor({timeout:5000});
  result.nativeExpandCollapse = true;
  await source.close();

  const replay = await browser.newContext({viewport:{width:393,height:852}, serviceWorkers:'block', offline:true});
  await replay.addInitScript({path:script});
  const local = await replay.newPage();
  const list = '<div class="ProfileMain"><div class="List Profile-answers"><div class="List-item">' + collapsed + '</div></div></div>';
  const detail = '<div class="Question-main"><div class="Question-mainColumn"><div class="List">' + expanded + '</div></div></div>';
  await replay.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.invalid' || !route.request().isNavigationRequest()) return route.abort();
    const content = url.pathname.endsWith('/answers') ? list : detail;
    return route.fulfill({contentType:'text/html; charset=utf-8',
      headers:{'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"},
      body:'<!doctype html><style>' + sheets.join('\n').replace(/<\/style/gi, '') +
        '</style><div id="root"><div><main class="App-main">' + content + '</main></div></div>'});
  });
  for (const [label, route, selector] of [['list',fixture.profile + '/answers',cardList],['detail',fixture.detail,'.AnswerItem']]) {
    await local.goto('https://fixture.invalid' + route);
    await measure(local, selector, label, result);
    if (label === 'detail') {
      const layout = require('./replay-layout.cjs');
      await layout.replay(browser, await layout.collect(local));
      result.layoutReplay = true;
    }
  }
  await replay.close();
}

async function run(browser, scenario) {
  const result = {scenario, responses:[], layouts:[]};
  report.push(result);
  const context = await browser.newContext({
    viewport:{width:login ? 1200 : 393,height:852}, hasTouch:!mouse,
    storageState:live && !login ? auth : undefined
  });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  try {
    if (!live) await fixture.install(context, scenario);
    if (live && login) {
      await page.goto(site + '/signin', {waitUntil:'domcontentloaded'});
      console.log('LOGIN_READY');
      await page.waitForURL(url => url.origin === site && url.pathname === '/', {timeout:360000});
      await page.locator('.Topstory-mainColumn').first().waitFor({state:'attached',timeout:30000});
      await page.setViewportSize({width:393,height:852});
      console.log('HOME_READY');
    }
    if (live) {
      const me = await context.request.get(site + '/api/v4/me', {maxRedirects:0});
      result.authenticated = me.ok() && !!(await me.json()).id;
      if (!result.authenticated) throw Error('LOGIN_REQUIRED');
      await context.route('**/*', r => ['GET','HEAD','OPTIONS'].includes(r.request().method()) ? r.continue() : r.abort());
    }
    if (!control) await context.addInitScript({path:script});
    const drain = monitor(context, result);
    const listPath = search ? '/search' : author + '/answers';
    if (search && live) {
      await page.goto(site + '/', {waitUntil:'domcontentloaded'});
      if (!control) await page.locator('#toggle-header-btn').click();
      const input = page.locator('.SearchBar input:visible').first();
      await input.fill('JavaScript');
      await input.press('Enter');
    } else if (search) {
      await page.goto(site + '/search?type=content&q=JavaScript');
    } else {
      await page.goto(site + author, {waitUntil:'domcontentloaded'});
      const tab = page.locator('.ProfileMain .ProfileMain-tabs a[href$="/answers"]:visible').first();
      await tab.waitFor();
      assert.equal(await tab.evaluate(el => el.href), site + listPath);
      await tab.click();
    }
    await page.waitForURL(url => url.origin === site && url.pathname === listPath);
    result.list = await state(page, 'list', listPath, result);
    if (!live) await verifyPanel(page, result.list === 'READY');
    let detailPath = fallbackDetail;
    let detailPage = page;
    if (result.list === 'READY') {
      if (!control && (live || scenario === 'success')) {
        await measure(page, cardList, 'list', result);
        result.expand = await expandAndFold(page, result);
      }
      if (resultsOnly) {
        assert.equal(result.expand, 'PASSED');
        await page.goBack({waitUntil:'domcontentloaded'});
        await page.waitForURL(site + '/');
        await page.locator('.Topstory-mainColumn').first().waitFor();
        result.home = 'READY';
        console.log('PASS search results, expand, fold and back to home (detail skipped)');
        return;
      }
      const link = page.locator(cardList + ' .ContentItem-title a[href*="/answer/"]:visible').first();
      const url = new URL(await link.evaluate(a => a.href));
      assert(url.origin === site && /^\/question\/\d+\/answer\/\d+$/.test(url.pathname));
      detailPath = url.pathname;
      const popup = page.waitForEvent('popup', {timeout:live ? 3000 : 400}).catch(() => null);
      await link.click();
      detailPage = await popup || page;
      await detailPage.waitForURL(url => url.pathname === detailPath, {waitUntil:'domcontentloaded'});
    } else if (live && !search) {
      result.independentDetail = true;
      await page.goto(site + detailPath, {waitUntil:'domcontentloaded'});
    }
    if (result.list === 'READY' || result.independentDetail) {
      result.detail = await state(detailPage, 'detail', detailPath, result);
      if (scenario === 'detail403') assert.equal(await detailPage.locator('#toggle-header-btn').count(), 0);
      else if (!live) await verifyPanel(detailPage, result.detail === 'READY');
      if (result.detail === 'READY' && !control) await measure(detailPage, '.AnswerItem', 'detail', result);
      if (result.detail === 'READY' && result.list === 'READY') {
        if (detailPage !== page) await detailPage.close();
        else await page.goBack({waitUntil:'domcontentloaded'});
        result.returned = await state(page, 'list', listPath, result);
      }
    }
    await drain();
    console.log(scenario, result.list, result.detail, result.returned, result.responses);
    if (scenario === 'list403') {
      assert.equal(result.list, 'HTTP_403');
      assert(result.responses.some(r => r.kind === 'list' && r.code === 10003));
    } else if (scenario === 'detail403') {
      assert.equal(result.detail, 'HTTP_403');
      assert(result.responses.some(r => r.kind === 'detail' && r.code === 40362));
    } else if (scenario === 'empty') assert.equal(result.list, 'EMPTY');
    else if (scenario === 'shell') assert.equal(result.detail, 'NO_CONTENT');
    else {
      assert.equal(result.list, 'READY');
      assert.equal(result.detail, 'READY');
      assert.equal(result.returned, 'READY');
      if (!control) assert.equal(result.expand, 'PASSED');
      if (!live) assert(result.floating);
    }
  } finally {
    await context.close();
  }
}

(async () => {
  assert(!(live && components) && (live || (!control && !login)), 'Invalid test mode');
  assert(!(search && components) && (!resultsOnly || (search && live && !control)), 'Invalid search mode');
  const browser = await chromium.launch({channel:'chrome', headless:!live});
  try {
    if (components) await checkComponents(browser);
    else for (const scenario of live ? ['live'] : search ? ['success','detail403','shell'] : ['success','list403','empty','detail403','shell'])
      await run(browser, scenario);
    console.log('PASS', components ? 'components' : live ? 'live' : 'offline', control ? 'control' : 'userscript');
  } finally {
    await browser.close();
    fs.mkdirSync(output, {recursive:true});
    const name = components ? 'components' : !live ? 'offline' : control ? 'control' : login ? 'fresh' : 'live';
    const prefix = resultsOnly ? 'results-' : search ? 'search-' : '';
    fs.writeFileSync(path.join(output, prefix + name + '.json'), JSON.stringify(report,null,2));
  }
})().catch(e => {
  console.error(e.name, e.message.split('\n')[0].replace(/https?:\/\/\S+/g, '[URL]'));
  process.exitCode = 1;
});
