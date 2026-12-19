const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const readingWidth = 640;
(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  const page = await browser.newPage({viewport:{width:393,height:852}});
  try {
    // 直接按 document-start 注入，不能由测试替脚本等待 <html>。
    const startup = await browser.newPage({viewport:{width:393,height:852}});
    const errors = [];
    startup.on('pageerror', error => errors.push(error.message));
    await startup.addInitScript({path:path.join(__dirname,'../for_ios_zhihu_desktop_mode.user.js')});
    await startup.route('**/*', route => route.fulfill({contentType:'text/html',body:`
      <!doctype html><html><head><meta name="viewport" content="width=1032">
      <style>
        .signQr-container { display:flex; width:733px }
        .signQr-leftContainer { min-width:270px; height:400px }
        .signQr-rightContainer, .signQr-rightContainer > div { width:401px }
        .SignFlow-account { display:flex; padding:0 24px }
        .SignFlow-accountInputContainer { flex:1; overflow:hidden }
        .country { flex:none; width:110px }
      </style></head><body><div id="root"><div class="SignFlowHomepage"><div class="signQr-container">
        <div class="signQr-leftContainer">QR</div>
        <div class="signQr-rightContainer"><div><form class="SignFlow">
          <div class="SignFlow-account"><span class="country">+86</span>
            <div class="SignFlow-accountInputContainer"><input class="Input" placeholder="手机号"></div>
          </div>
        </form></div></div>
      </div></div></div></body></html>`}));
    await startup.goto('https://www.zhihu.com/signin');
    assert.deepEqual(errors, []);
    assert.equal(await startup.locator('#custom-layout-css').count(), 1);
    assert.equal(await startup.locator('#toggle-header-btn').count(), 1);
    assert.equal(await startup.locator('#toggle-header-btn').isVisible(), false);
    await startup.evaluate(() => {
      const extra = document.createElement('meta');
      extra.name = 'viewport';
      extra.content = 'width=1175';
      document.head.appendChild(extra);
    });
    await startup.waitForFunction(() => [...document.querySelectorAll('meta[name=viewport]')]
      .every(meta => meta.content.includes('width=device-width')), null, {timeout:2000});
    for (const width of [393, 320, 768, 1024]) {
      await startup.setViewportSize({width,height:852});
      assert.equal(await startup.locator('#zhihu-classic-nav').isVisible(), false);
      const input = await startup.locator('.SignFlow-accountInputContainer').boundingBox();
      const qr = await startup.locator('.signQr-leftContainer').boundingBox();
      assert(input.width >= 150 && input.x + input.width <= width, 'Phone field must remain usable');
      if (width < 700) assert(qr.y >= input.y + input.height);
      else assert(qr.x + qr.width <= input.x);
    }
    await startup.setViewportSize({width:393,height:852});
    await startup.evaluate(() => {
      history.replaceState(null, '', '/');
      document.body.innerHTML = `
        <div id="root"><div>
          <div style="position:fixed;width:100%;top:0"><header class="LeanAppHeaderBar" role="banner" style="position:relative">
            <a href="/"><svg viewBox="0 0 64 30"><path d="M0 0H64V30H0Z"/></svg></a>
            <div style="padding:0 40px;display:flex;transform:translateY(-58px)">
              <div style="flex:0 0 115px"><div class="SearchBar"><form class="SearchBar-tool">
                <label class="SearchBar-input"><input></label>
              </form></div></div>
            </div>
          </header></div><div style="height:58px"></div>
          <div style="display:flex;width:1175px">
            <div style="flex:none;width:40px"></div>
            <aside style="flex:none;width:58px"><div><nav>导航</nav></div></aside>
            <div style="display:flex;flex:none;width:1000px">
              <div style="flex:1;min-width:0"><main class="App-main">
                <div class="Search-container"><div style="padding:0 40px">
                  <div class="SearchMain"><div class="List"><h2 class="ContentItem-title">搜索结果</h2></div></div>
                </div></div>
              </main></div>
              <aside style="flex:none;width:320px"><div class="HotSearchCard">热搜</div></aside>
            </div>
          </div>
        </div></div>`;
    });
    await startup.locator('#toggle-header-btn').click();
    await startup.waitForSelector('.SearchBar input:visible');
    const field = await startup.locator('.SearchBar input').boundingBox();
    assert(field.y >= 0 && field.width > 220 && field.x + field.width <= 340, 'Search field must fit the visible header');
    const nav = startup.locator('#zhihu-classic-nav');
    for (const width of [393, 375, readingWidth - 1, readingWidth, readingWidth + 1, 768, 769, 1024, 1920]) {
      await startup.setViewportSize({width,height:852});
      if (width === 1920) await startup.waitForTimeout(500); // 包括延迟溢出扫描
      const viewport = await startup.evaluate(() => document.documentElement.clientWidth);
      const column = Math.min(readingWidth, viewport);
      const edge = (viewport - column) / 2;
      for (const selector of ['#root', 'div:has(> .LeanAppHeaderBar)', 'header', '.SearchMain']) {
        const box = await startup.locator(selector).boundingBox();
        assert.equal(box.width, column, selector + ' width at ' + width);
        assert(Math.abs(box.x - edge) <= 0.5, selector + ' must be centered at ' + width);
      }
      const input = await startup.locator('.SearchBar input').boundingBox();
      assert(input.y >= 0 && input.x >= edge && input.x + input.width <= edge + column);
      const title = await startup.locator('.ContentItem-title').boundingBox();
      assert.equal(await nav.isVisible(), width > 768);
      if (width > 768) {
        const topBar = await nav.boundingBox();
        const toggle = await startup.locator('#toggle-header-btn').boundingBox();
        assert(input.y >= topBar.y + topBar.height && title.y >= topBar.height);
        assert.equal(toggle.x + toggle.width, edge + column);
        assert.equal(await nav.locator('[aria-current]').innerText(), '首页');
        assert.equal(await nav.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
        assert.equal(await nav.locator('a:first-child svg').evaluate(el => getComputedStyle(el).fill), 'rgb(0, 102, 255)');
        assert.equal(await startup.locator('.ContentItem-title').evaluate(el => getComputedStyle(el).color), 'rgb(18, 18, 18)');
      }
      assert(title.width >= column - 48 && title.x >= edge && title.x + title.width <= edge + column,
        'Search results must fill the reading column');
    }
    await startup.evaluate(() => {
      history.pushState(null, '', '/hot');
      document.querySelector('.App-main').innerHTML = `
        <div style="width:1000px">
          <div style="width:1000px"><div class="Card">
            <div class="ProfileHeader-userCover" style="height:240px"></div>
            <div class="ProfileHeader-wrapper"><div class="ProfileHeader-main" style="position:relative;margin:0 40px">
              <div class="ProfileHeader-avatar" style="position:absolute;width:168px;height:168px"></div>
              <div class="ProfileHeader-content" style="border-left:164px solid transparent;padding-left:32px">
                <div class="ProfileHeader-contentHead"><span class="ProfileHeader-name">测试作者</span></div>
                <div class="ProfileHeader-contentBody">作者简介</div>
              </div>
            </div></div>
          </div></div>
          <div style="padding:0 40px"><div class="Card ProfileMain">
            <ul class="ProfileMain-tabs withSearchIcon" style="display:flex;margin:0">
              <li style="flex:none;width:680px">动态</li><li style="flex:none;width:64px">更多</li>
            </ul>
            <div class="List"><div class="List-item">动态正文</div></div>
          </div></div>
        </div>`;
    });
    await nav.locator('a[aria-current][href="https://www.zhihu.com/hot"]').waitFor({timeout:2000});
    assert.equal(await nav.count(), 1);
    for (const width of [320, 393, 768]) {
      await startup.setViewportSize({width,height:852});
      const box = selector => startup.locator(selector).boundingBox();
      const avatar = await box('.ProfileHeader-avatar');
      const name = await box('.ProfileHeader-name');
      const bio = await box('.ProfileHeader-contentBody');
      assert(name.x >= avatar.x + avatar.width && bio.y >= avatar.y + avatar.height);
      const column = Math.min(readingWidth, width);
      const edge = (width - column) / 2;
      assert(bio.width >= column - 32 && (await box('.List-item')).width >= column - 32);
      await startup.locator('.ProfileMain-tabs').evaluate(el => { el.scrollLeft = el.scrollWidth; });
      const last = await box('.ProfileMain-tabs li:last-child');
      assert(last.x >= edge && last.x + last.width <= edge + column - 74, 'Last tab must clear the profile search icon');
    }
    await startup.setViewportSize({width:1440,height:852});
    await startup.evaluate(() => {
      document.body.innerHTML = `
        <div id="root" style="min-width:1175px"><div><main class="App-main">
          <div class="Topstory-container"><div class="Topstory-mainColumn">首页</div>
            <aside class="GlobalSideBar" style="width:320px">侧栏</aside>
          </div>
        </main></div></div>
        <div style="position:fixed;inset:0"><div><div class="Modal-content">
          <div><div class="CommentContent">评论</div></div>
        </div><button>关闭</button></div></div>`;
    });
    await startup.waitForSelector('[data-zhihu-comment-shell]');
    assert.equal(await nav.isVisible(), false);
    assert.equal(await startup.locator('.GlobalSideBar').isVisible(), false);
    for (const selector of ['.Topstory-mainColumn', '.CommentContent']) {
      const box = await startup.locator(selector).boundingBox();
      assert.equal(box.width, readingWidth);
      assert.equal(box.x, (1440 - readingWidth) / 2);
    }
    assert.equal((await startup.locator('[data-zhihu-comment-shell]').boundingBox()).width, 1440);
    await startup.setViewportSize({width:393,height:852});
    assert.equal((await startup.locator('.CommentContent').boundingBox()).width, 393);
    // 首页展开后只改变 class，原生收起按钮在长回答末尾，图标前有零宽空格。
    await startup.setViewportSize({width:1280,height:800});
    await startup.evaluate(() => {
      history.pushState(null, '', '/');
      document.body.innerHTML = `
        <style>
          .is-collapsed .ContentItem-rightButton,
          .RichContent:not(.is-collapsed) .ContentItem-more { display:none }
          .ContentItem-actions { display:flex }
        </style>
        <div id="root"><main class="Topstory">
          <div class="Card TopstoryItem"><article class="ContentItem AnswerItem"><div class="RichContent is-collapsed">
            <div class="RichContent-inner" style="height:2100px">长回答</div>
            <button class="ContentItem-more">阅读全文</button>
            <div class="ContentItem-actions RichContent-actions">
              <button class="ContentItem-rightButton">收起评论</button>
              <button class="ContentItem-rightButton" id="native-fold"><span>收起</span><span>&#8203;</span></button>
            </div>
          </div></article></div>
          <div class="Card TopstoryItem">下一条回答</div>
        </main></div>`;
      const content = document.querySelector('.RichContent');
      document.querySelector('.ContentItem-more').onclick = () => content.classList.remove('is-collapsed');
      document.querySelector('#native-fold').onclick = () => content.classList.add('is-collapsed');
    });
    const floating = startup.locator('#zhihu-collapse-btn');
    await startup.locator('#toggle-header-btn').waitFor({state:'visible'});
    await nav.waitFor({state:'visible',timeout:2000});
    assert.equal(await startup.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(246, 246, 246)');
    assert.equal(await startup.locator('#root').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    const cards = await startup.locator('.TopstoryItem').evaluateAll(items => items.map(item => {
      const {top,bottom,width} = item.getBoundingClientRect();
      return {top,bottom,width,background:getComputedStyle(item).backgroundColor};
    }));
    assert(cards.every(card => card.width === readingWidth && card.background === 'rgb(255, 255, 255)'));
    assert.equal(cards[1].top - cards[0].bottom, 10);
    await startup.locator('.ContentItem-more').click();
    await floating.waitFor({state:'visible',timeout:2000});
    for (const width of [1280, 769, 1920]) {
      await startup.setViewportSize({width,height:800});
      const box = await floating.boundingBox();
      assert(box.x >= (width + readingWidth) / 2 && box.x + box.width <= width,
        'Desktop collapse must stay in the right margin at ' + width);
    }
    await startup.evaluate(() => scrollBy(0,400));
    await startup.waitForTimeout(150);
    await floating.click({timeout:2000});
    await startup.locator('.ContentItem-more').waitFor({state:'visible',timeout:2000});
    assert.equal(await floating.isVisible(), false);
    await startup.locator('.ContentItem-more').click();
    await floating.waitFor({state:'visible',timeout:2000});
    await startup.locator('#native-fold').scrollIntoViewIfNeeded();
    await floating.waitFor({state:'hidden',timeout:2000});
    await startup.locator('#native-fold').click();
    assert(await startup.locator('.RichContent.is-collapsed').isVisible());
    assert.deepEqual(errors, []);
    await startup.close();
    console.log('PASS: document-start, viewport, sign-in, desktop navigation, search, profiles, home, comments and desktop collapse');
    await page.setContent('<html><head></head><body><div id="root"><header class="AppHeader"><div><nav>navigation</nav><div class="SearchBar"><input placeholder="search"></div></div></header><main><section><div id="wrapper" style="width:1032px;max-width:1175px;margin-right:-630px"><div id="inner" style="width:100%;height:100px">Content</div></div></section></main></div></body></html>');
    await page.evaluate(fs.readFileSync(path.join(__dirname,'../for_ios_zhihu_desktop_mode.user.js'),'utf8'));
    await page.waitForTimeout(800);
    const layout = () => page.evaluate(() => ({outer:document.getElementById('wrapper').getBoundingClientRect().width, innerMax:document.getElementById('inner').style.maxWidth, max:document.getElementById('wrapper').style.maxWidth, margin:document.getElementById('wrapper').style.marginRight, visible:document.documentElement.hasAttribute('data-zhihu-header-visible')}));
    let state = await layout();
    assert(state.outer <=393);
    assert.equal(state.innerMax, '', 'Outer repair must avoid redundant inner mutation');
    await page.setViewportSize({width:768,height:852});
    await page.waitForTimeout(600);
    state=await layout();
    assert.equal(state.outer, readingWidth, 'Width must grow to the column limit after rotation');
    await page.setViewportSize({width:1920,height:852});
    await page.waitForTimeout(600);
    state=await layout();
    assert.equal(state.outer,readingWidth, 'Repair wrappers that fit the viewport but exceed the column');
    assert.equal(state.innerMax, '');
    assert.equal((await page.locator('#wrapper').boundingBox()).x, (1920 - readingWidth) / 2);
    // 移出正文后再缩放，验证原始声明能恢复，且正文外的元素不受列宽限制。
    await page.evaluate(() => document.body.appendChild(document.querySelector('#wrapper')));
    await page.setViewportSize({width:1400,height:852});
    await page.waitForTimeout(600);
    state=await layout();
    assert.equal(state.outer,1032);
    assert.equal(state.max,'1175px');
    assert.equal(state.margin,'-630px', 'Restore original inline declarations');
    await page.evaluate(() => {
      const topics = document.createElement('div');
      topics.className = 'QuestionHeader-topics';
      topics.innerHTML = '<div class="Tag" data-za-detail-view-path-module="Topic">明星</div><div class="Tag" data-za-detail-view-path-module="Topic">演员</div>';
      document.getElementById('root').appendChild(topics);
    });
    const tags = await page.locator('.QuestionHeader-topics .Tag').evaluateAll(els=>els.map(el=>({width:el.getBoundingClientRect().width,top:el.getBoundingClientRect().top})));
    assert(tags.every(t=>t.width<100), 'Topic pills must not become full-width rows');
    assert.equal(tags[0].top,tags[1].top);
    await page.locator('#toggle-header-btn').click();
    await page.waitForTimeout(650);
    assert.equal((await layout()).visible,true);
    assert(await page.locator('.SearchBar input').isVisible());
    await page.locator('header.AppHeader').evaluate(el => el.style.position = 'fixed');
    const legacy = await page.locator('header.AppHeader').boundingBox();
    assert.equal(legacy.width, readingWidth);
    assert.equal(legacy.x, (1400 - readingWidth) / 2);
    await page.locator('#toggle-header-btn').dblclick();
    await page.waitForTimeout(650);
    assert.equal((await layout()).visible,true, 'Double click must not toggle Header');
    assert.equal(await page.locator('#zhihu-diag-panel').count(),1);
    await page.evaluate(()=>{const el=document.createElement('div');el.id='new-overflow';el.style.cssText='position:absolute;left:1500px;width:50px;height:20px';document.body.appendChild(el);window.__diagnoseOverflow();});
    assert.equal(await page.locator('#zhihu-diag-panel').count(),1);
    assert((await page.locator('#zhihu-diag-panel').innerText()).includes('new-overflow'), 'Reopening diagnostic must refresh snapshot');
    await page.evaluate(() => {
      const fixture = document.createElement('section');
      fixture.innerHTML = '<div class="CommentContent">Existing comment remains readable</div><div id="composer"><img class="Avatar"><div><div class="InputLike Editable"><span class="public-DraftEditorPlaceholder-inner">理性发言，友善互动</span><div contenteditable="true"></div></div><button>发布</button></div></div><div id="ai-input" class="InputLike Editable"><span class="public-DraftEditorPlaceholder-inner">继续追问</span><div contenteditable="true"></div></div><textarea class="CommentInput" placeholder="回复作者"></textarea>';
      document.body.appendChild(fixture);
    });
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#composer').isVisible(), false, 'SPA composer including avatar and toolbar must be hidden');
    assert.equal(await page.locator('.CommentInput').isVisible(), false);
    assert.equal(await page.locator('.CommentContent').isVisible(), true);
    assert.equal(await page.locator('#ai-input').isVisible(), true, 'AI follow-up must remain usable');
    assert.equal(await page.locator('#composer button').isDisabled(), true);
    console.log('PASS: layout, Header, diagnostics, dynamic comment composers, preserved comments and AI input');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
