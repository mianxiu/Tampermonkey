// 专栏正文和右侧作者卡可能同处于 720px 外框，仅检查 #root 会漏掉正文被挤压。
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium, webkit} = require('playwright');

(async () => {
  const browser = await (process.argv.includes('--webkit') ? webkit.launch() : chromium.launch({channel:'chrome'}));
  try {
    const page = await browser.newPage({viewport:{width:1500,height:850}});
    await page.addInitScript({path:path.join(__dirname,'../for_ios_zhihu_desktop_mode.user.js')});
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:`
      <!doctype html><meta charset="utf-8">
      <style>
        .columns {display:flex;width:1175px;gap:104px;padding-inline:40px}
        .reader {flex:1;min-width:0;padding-inline:40px}
        .rail {flex:none;width:296px}
        .author {display:flex;align-items:center}
        .author button {margin-left:auto;width:96px}
        .Post-RichText {width:100%;max-width:660px}
        .Post-RichText blockquote {margin-inline:22px}
      </style>
      <div id="root"><main class="App-main"><div class="columns">
        <div class="reader"><article>
          <h1>一篇用于检查排版的专栏文章</h1>
          <div class="author"><span>文章作者</span><button>已关注</button></div>
          <div class="RichText ztext Post-RichText">
            <p>测试专栏文章的段落行宽和换行。</p>
            <blockquote>引用</blockquote><aside>文内说明</aside>
            <pre>${'x'.repeat(250)}</pre>
          </div>
        </article></div>
        <div class="rail"><div><h2>关于作者</h2></div><div>大家都在搜</div></div>
      </div></main></div>`}));
    await page.goto('https://zhuanlan.zhihu.com/p/1234');
    const box = sel => page.locator(sel).boundingBox();
    for (const width of [1500,1024,800,393,320,1500]) {
      await page.setViewportSize({width,height:850});
      const root = await box('#root');
      const pad = width <= 768 ? 12 : 0;
      const expected = width <= 768 ? width : Math.min(720,width-128);
      assert.equal(root.width,expected);
      for (const selector of ['h1','.author','.Post-RichText p']) {
        const rect = await box(selector);
        assert.equal(rect.width,expected-pad*2,selector+' width @'+width);
        assert.equal(rect.x,root.x+pad);
      }
      assert.equal((await box('blockquote')).x,root.x+pad+22);
      assert.equal(await box('.rail'),null);
      assert(await box('article aside'));
      const name = await box('.author span'), follow = await box('.author button');
      assert(name.x+name.width <= follow.x && follow.x+follow.width <= root.x+expected-pad);
      assert(await page.locator('.Post-RichText').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      console.log('PASS column article',width,expected-pad*2);
    }
    // 在 DOM 变更后的首帧检查，避免 WebKit 驱动往返时间计入页面布局耗时。
    const railVisibleNextFrame = action => page.evaluate(async action => {
      if (action === 'replace') {
        document.querySelector('.rail').outerHTML = '<aside class="rail"><div class="AuthorCard">资料</div></aside>';
        document.querySelector('.columns').style.cssText = 'display:grid;grid-template-columns:1fr 296px';
      } else {
        history.replaceState({}, '', '/other');
        document.querySelector('article').remove();
      }
      await new Promise(requestAnimationFrame);
      const rail = document.querySelector('.rail');
      const rect = rail.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(rail).visibility === 'visible';
    }, action);
    assert.equal(await railVisibleNextFrame('replace'), false, 'Replacement sidebar should be hidden');
    assert.equal((await box('article p')).width,720);
    assert.equal(await railVisibleNextFrame('leave'), true, 'Sidebar should return when leaving the column');
    console.log('PASS dynamic sidebar and route change');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
