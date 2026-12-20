// 离线模拟定高列表、退场中的评论层、Safari 后台恢复和后退缓存，不访问知乎。
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

async function testMobile(browser) {
  const page = await browser.newPage({viewport:{width:393,height:852}, hasTouch:true, isMobile:true});
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript({path:path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js')});
  await page.route('**/*', route => route.fulfill({contentType:'text/html', body:`
    <!doctype html><meta charset="utf-8">
    <style>
      body, #root { height:100vh; max-height:100vh; overflow:auto }
      .TopstoryItem { height:270px }
      #overlay { position:fixed; inset:0; z-index:3000 }
      header { position:fixed; top:0 }
    </style>
    <div id="root">
      <header class="AppHeader"><div class="SearchBar"><input></div></header>
      <main class="Topstory"><div class="Topstory-mainColumn">
        <div id="wide" style="width:1032px;height:30px">内容</div>
        <div class="Topstory-recommend"><div id="end"></div></div>
      </div></main>
    </div>
    <script>
      const end = document.querySelector('#end');
      function appendBatch() {
        for (let i = 0; i < 5; i++)
          end.insertAdjacentHTML('beforebegin','<article class="TopstoryItem"><button>阅读全文</button></article>');
      }
      appendBatch();
      window.taps = 0;
      document.querySelector('main').onclick = e => { if (e.target.tagName === 'BUTTON') window.taps++; };
      new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting && entry.intersectionRect.height > 0)) appendBatch();
      }).observe(end);
    </script>`}));
  await page.goto('https://www.zhihu.com/');
  const button = page.locator('#toggle-header-btn');
  const items = page.locator('.TopstoryItem');
  const bottom = async expected => {
    await page.evaluate(() => window.scrollTo(0,document.scrollingElement.scrollHeight));
    await page.waitForFunction(n => document.querySelectorAll('.TopstoryItem').length === n, expected);
  };
  await page.waitForFunction(() => document.querySelector('#wide').style.maxWidth === '100%');
  assert.equal((await page.locator('#wide').boundingBox()).width, 393);
  assert.equal(await page.locator('#zhihu-classic-nav').isVisible(), false);
  assert((await page.locator('#end').boundingBox()).height > 0);
  // Safari 地址栏收放只改变高度，不应短暂撤销定宽修复。
  assert.equal(await page.evaluate(() => {
    window.dispatchEvent(new Event('resize'));
    return document.querySelector('#wide').style.maxWidth;
  }), '100%');
  await bottom(10);
  assert(await page.evaluate(() => scrollY > 0));
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend',
    '<div id="overlay"><div><div class="Modal-content"><div class="CommentContent">评论</div></div></div></div>'));
  await page.waitForSelector('html[data-zhihu-comments-open]');
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
  });
  assert.equal(await button.isVisible(), false, 'Open comments must keep the background locked');
  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
    document.querySelector('#overlay').style.opacity = '0';
    const original = document.querySelector('#toggle-header-btn');
    original.replaceWith(original.cloneNode(true));
    document.querySelector('#custom-layout-css').remove();
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await button.waitFor({state:'visible'});
  assert.equal(await page.locator('html[data-zhihu-comments-open]').count(), 0);
  assert.equal(await page.locator('#custom-layout-css').count(), 1);
  assert.equal(await button.count(), 1);
  await items.nth(5).locator('button').tap();
  assert.equal(await page.evaluate(() => window.taps), 1);
  await button.tap();
  await page.locator('.SearchBar input').waitFor({state:'visible'});
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}));
    document.querySelector('#overlay').remove();
  });
  // 两次点击跨越真实的后台停留时间，不能合成双击诊断手势。
  await page.waitForTimeout(650);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
  });
  await button.tap();
  await page.locator('.SearchBar input').waitFor({state:'hidden'});
  await bottom(15);
  assert.deepEqual(errors, []);
  console.log('PASS', browser.browserType().name(), 'mobile scrolling, comment lock, resume and taps');
}

if (require.main === module) (async () => {
  const browser = process.argv.includes('--webkit')
    ? await webkit.launch() : await chromium.launch({channel:'msedge'});
  try { await testMobile(browser); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });

module.exports = testMobile;
