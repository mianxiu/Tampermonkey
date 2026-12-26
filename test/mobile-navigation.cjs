// 离线模拟同一文档内的导航、站点延迟重建列表及原生触底观察器。
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

async function test(browser) {
  const page = await browser.newPage({viewport:{width:393,height:852}, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript({path:path.join(__dirname,'../for_ios_zhihu_desktop_mode.user.js')});
  await page.route('**/*', route => route.fulfill({contentType:'text/html', body:`
    <!doctype html><meta charset="utf-8">
    <style>
      html, body {overscroll-behavior-y:none}
      body, .App-main, .ListShortcut, .List { height:100vh;max-height:100vh;overflow:auto }
      .AppHeader {height:58px}
      .Card, .List, .RichContent, .ContentItem, .QuestionHeader-main, .QuestionHeader-title {padding-inline:20px}
      .row {height:260px}
      .quote {padding-inline:18px}
    </style>
    <div id="root">
      <header class="AppHeader"><div class="SearchBar"><input></div></header>
      <main class="App-main"></main>
    </div>
    <script>
      history.scrollRestoration = 'manual';
      const main = document.querySelector('main');
      let observer;
      function showList() {
        observer?.disconnect();
        const route = location.pathname;
        const home = route === '/follow';
        const column = home ? 'Topstory Topstory-mainColumn' : route === '/search' ? 'SearchMain'
          : route.startsWith('/people') ? 'ProfileMain' : 'Question-mainColumn';
        const heading = column === 'Question-mainColumn' ?
          '<div class="QuestionHeader"><div class="QuestionHeader-main"><h1 class="QuestionHeader-title">问题标题</h1></div></div>' : '';
        main.innerHTML = heading + '<div class="' + column + '"><div class="ListShortcut">' +
          (home ? '<div class="Topstory-follow"><div id="end"></div></div>' :
            '<div class="List"><div><div id="end"></div></div></div>') + '</div></div>';
        const end = document.querySelector('#end');
        function append() {
          const card = home ? 'TopstoryItem' : column === 'SearchMain' ? 'SearchResult-Card' : 'List-item';
          end.insertAdjacentHTML('beforebegin', ('<div class="Card row ' + card + '">' +
            '<article class="ContentItem AnswerItem"><div class="RichContent"><div class="RichContent-inner">' +
            '<p>回答正文</p><div class="Card quote">引用</div></div></div></article></div>').repeat(5));
        }
        append();
        observer = new IntersectionObserver(entries => {
          const visible = entries.some(e => e.isIntersecting && e.intersectionRect.height > 0);
          end.dataset.visible = String(visible);
          if (visible) append();
        });
        observer.observe(end);
      }
      function openDetail() {
        observer.disconnect();
        history.pushState(null, '', '/question/1/answer/2');
        main.innerHTML = '<div style="padding-inline:40px"><div class="Question-mainColumn">' +
          '<article class="AnswerItem"><div class="RichContent-inner" style="height:4000px"><p>详情正文</p></div></article></div></div>';
        scrollTo(0,0);
      }
      window.onpopstate = () => {
        if (location.pathname !== '/follow') main.replaceChildren();
        setTimeout(showList, 350);
      };
      showList();
    </script>`}));
  await page.goto('https://www.zhihu.com/search?q=test');
  const edges = async (selector, gap=12) => {
    const box = await page.locator(selector).first().boundingBox();
    const width = page.viewportSize().width;
    assert.equal(box.x, gap, selector + ' left');
    assert.equal(box.width, width - 2*gap, selector + ' width');
  };
  async function bottom(count) {
    await page.evaluate(() => scrollTo(0,document.scrollingElement.scrollHeight));
    // 下一次触底前，观察器须已收到上一批把末尾节点推离视口的通知。
    await page.waitForFunction(n => document.querySelectorAll('.row').length === n &&
      document.querySelector('#end').dataset.visible === 'false', count);
  }
  for (const route of ['/search?q=test','/follow','/people/test/answers','/question/1']) {
    await page.evaluate(route => {
      if (location.pathname + location.search !== route) {
        history.pushState(null, '', route);
        scrollTo(0,0);
        showList();
      }
    }, route);
    for (const width of [320, 402, 393]) {
      await page.setViewportSize({width,height:852});
      await edges('.row p');
      await edges('.quote',12);
      assert.equal(await page.locator('.quote').first().evaluate(el => getComputedStyle(el).paddingLeft),'18px');
      if (route === '/question/1') await edges('h1');
    }
    if (await page.evaluate(() => CSS.supports('overscroll-behavior-y','none'))) {
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY), 'auto');
    }
    await bottom(10);
    await bottom(15);
    await page.evaluate(() => scrollTo(0,370));
    await page.waitForTimeout(150);
    if (route === '/search?q=test') {
      await page.locator('#toggle-header-btn').tap();
      await page.locator('.SearchBar input').waitFor({state:'visible'});
    }
    await page.evaluate(() => openDetail());
    await edges('.AnswerItem p');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('.row') && Math.abs(scrollY - 370) <= 1);
    assert.equal(await page.locator('#toggle-header-btn').getAttribute('aria-expanded'),'false');
    await bottom(10);
  }
  // 用户在回退动画中触屏，后续渲染不能强制跳回原位置。
  await page.evaluate(() => scrollTo(0,310));
  await page.waitForTimeout(150);
  await page.evaluate(() => openDetail());
  await page.goBack();
  await page.evaluate(() => window.dispatchEvent(new Event('touchstart')));
  await page.waitForSelector('.row');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.deepEqual(errors, []);
  console.log('PASS', browser.browserType().name(), 'mobile gutters, two batches, delayed back, further loading and touch cancellation');
}

(async () => {
  const browser = process.argv.includes('--webkit') ? await webkit.launch() : await chromium.launch({channel:'msedge'});
  try { await test(browser); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
