// 知乎搜索结果页的 body 比内容短 2px。直接用滚轮验证，scrollBy 会跳过滚动容器的选择。
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1440, height:850}});
    await page.addInitScript({path:path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js')});
    await page.route('**/*', route => route.fulfill({contentType:'text/html', body:`
      <!doctype html><meta charset="utf-8">
      <style>
        body {position:relative;overflow-y:auto}
        body:has(.RichContent:not(.is-collapsed))::after {
          content:'';position:absolute;top:100%;left:0;height:2px;width:1px
        }
        .RichContent-inner {height:2500px}
        .RichContent:not(.is-collapsed) button {display:none}
        body:has([aria-modal="true"]) {overflow-y:hidden}
      </style>
      <div id="root"><main class="App-main"><div class="SearchMain">
        <article class="AnswerItem"><div class="RichContent is-collapsed">
          <div class="RichContent-inner">测试回答</div>
          <button class="ContentItem-expandButton" onclick="this.parentNode.classList.remove('is-collapsed')">阅读全文</button>
        </div></article>
      </div></main></div>`}));
    for (const [url, column] of [['/search','SearchMain'], ['/question/123','Question-mainColumn'],
      ['/','Topstory-mainColumn'], ['/people/example/answers','ProfileMain']]) {
      await page.goto('https://www.zhihu.com' + url);
      await page.locator('.SearchMain').evaluate((el, name) => el.className = name, column);
      await page.getByRole('button',{name:'阅读全文'}).click();
      await page.mouse.wheel(0, 300);
      await page.waitForFunction(() => window.scrollY > 100, null, {timeout:1800});
      assert.equal(await page.evaluate(() => document.body.scrollTop),0);
      await page.evaluate(() => document.body.insertAdjacentHTML('beforeend','<div role="dialog" aria-modal="true"></div>'));
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY),'hidden');
      console.log('PASS first wheel and modal lock',column);
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
