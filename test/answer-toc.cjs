const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:800}});
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript({path:path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js')});
    await page.route('**/*', r => r.fulfill({contentType:'text/html', body:`
      <!doctype html><meta charset="utf-8">
      <style>section {height:1050px} h2 {margin:0} .outer {padding:0 120px}</style>
      <div id="root"><main class="App-main"><div class="outer"><div><div>
        <div class="Question-mainColumn">
          <article class="AnswerItem"><div class="RichContent"><div class="RichContent-inner">
            <div id="original"><div>目录</div></div>
            <div class="RichText"><section><h2>第一章</h2><p id="literal">目录</p></section>
            <section><h2>第二章</h2></section></div>
          </div></div></article>
          <article class="AnswerItem"><div class="RichContent"><div class="RichContent-inner">
            <section id="next"><p><b>一、正文</b></p><p><b>二、结语</b></p><p><b>三、强调</b>剩余文字</p></section>
          </div></div></article>
          <article class="AnswerItem"><div class="RichContent"><div class="RichContent-inner">
            <section id="plain">无章节</section>
          </div></div></article>
        </div>
      </div></div></div></main></div>`}));
    await page.goto('https://www.zhihu.com/question/123');
    const toc = page.locator('#zhihu-answer-toc');
    const toggle = toc.locator('> button');
    const chapters = toc.locator('div button');
    const body = page.locator('.RichContent-inner').first();
    await chapters.first().waitFor();
    assert.equal((await body.boundingBox()).width,720);
    assert.equal((await body.boundingBox()).x,350);
    await page.locator('#literal').evaluate(p => {
      for (const [id,w,h] of [['tall',1080,2160],['wide',1600,800],['small',120,60]]) {
        const image = document.createElement('img');
        image.id = id;
        image.src = 'data:image/svg+xml,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"></svg>');
        const figure = document.createElement('figure');
        figure.style.margin = 0;
        figure.append(image);
        p.after(figure);
      }
    });
    await page.waitForFunction(() => [...document.images].every(img => img.naturalWidth));
    for (const [id,w,h] of [['tall',288,576],['wide',640,320],['small',120,60]]) {
      const image = await page.locator('#' + id).boundingBox();
      assert.deepEqual([image.width,image.height],[w,h]);
    }
    assert.equal((await body.boundingBox()).width,720);
    await page.locator('figure').evaluateAll(figures => figures.forEach(f => f.remove()));
    const box = await toc.boundingBox();
    assert(box.x > 0 && box.x + box.width <= 322);
    assert.equal(await page.locator('#original').isVisible(), false);
    assert(await page.locator('#literal').isVisible());
    await chapters.last().click();
    await page.waitForFunction(() => document.querySelector('[aria-current]')?.textContent === '第二章');
    assert.equal((await toc.boundingBox()).y, box.y);
    assert.equal((await page.locator('h2').last().boundingBox()).y,68);
    await toggle.click();
    await page.evaluate(() => window.scrollBy(0,80));
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await page.locator('#next').evaluate(el => el.scrollIntoView());
    await toc.getByText('一、正文').waitFor();
    assert.equal(await chapters.count(),2);
    await page.locator('#plain').evaluate(el => el.scrollIntoView());
    await toc.waitFor({state:'hidden'});
    await page.evaluate(() => window.scrollTo(0,0));
    await toc.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();
    await page.setViewportSize({width:1080,height:800});
    await chapters.first().waitFor();
    const sidebar = await toc.boundingBox();
    assert(sidebar.x > 0 && sidebar.x + sidebar.width < (await body.boundingBox()).x);
    await page.setViewportSize({width:1079,height:800});
    await chapters.first().waitFor({state:'hidden'});
    const compact = await toc.boundingBox();
    assert(compact.x + compact.width <= (await body.boundingBox()).x);
    await toggle.click();
    await chapters.first().waitFor();
    await page.setViewportSize({width:393,height:800});
    await toc.waitFor({state:'hidden'});
    assert(await page.locator('#original').isVisible());
    await page.setViewportSize({width:1440,height:800});
    await chapters.first().waitFor();
    await page.evaluate(() => {
      history.pushState({}, '', '/search');
      document.querySelector('#root').replaceChildren(document.createElement('main'));
    });
    await toc.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS question width, fixed TOC, navigation, folding, switching, resize and SPA');
  } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode = 1;});
