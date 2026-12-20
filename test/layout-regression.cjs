const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const mobileWidth = 640;
const desktopWidth = 720;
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
      history.replaceState(null, '', '/search?type=content&q=example');
      document.body.innerHTML = `
        <div id="root"><div>
          <div style="position:fixed;width:100%;top:0"><header class="LeanAppHeaderBar" role="banner" style="position:relative">
            <div style="padding:0 40px;display:flex;height:58px;transform:translateY(-58px)">
              <a href="/"><svg width="64" viewBox="0 0 64 30"><path d="M0 0H64V30H0Z"/></svg></a>
              <div class="css-test-tabs"><a>综合</a><a>用户</a><a>论文</a></div>
              <div style="flex:0 0 115px"><div class="SearchBar"><form class="SearchBar-tool" style="display:flex;margin:0">
                <label class="SearchBar-input" style="flex:1;min-width:0"><input style="width:100%" value="example"></label>
                <button type="submit">搜索</button>
              </form></div></div>
            </div>
          </header></div><div style="height:58px"></div>
          <div style="display:flex;width:1175px">
            <div style="flex:none;width:40px"></div>
            <aside style="flex:none;width:58px"><div><nav>导航</nav></div></aside>
            <div style="display:flex;flex:none;width:1000px">
              <div style="flex:1;min-width:0"><main class="App-main">
                <div class="Search-container"><div style="padding:0 40px">
                  <div class="SearchMain"><div class="List" style="padding:20px">
                    <div class="Card SearchResult-Card"><div class="List-item">
                      <h2 class="ContentItem-title">搜索结果</h2>
                    </div></div>
                  </div></div>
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
    for (const width of [393, 375, mobileWidth - 1, mobileWidth, mobileWidth + 1, 768, 769, 800, 848, 1024, 1920]) {
      await startup.setViewportSize({width,height:852});
      if (width > 768) await startup.locator('header a[href="/"]').waitFor({state:'visible',timeout:2000});
      if (width === 1920) await startup.waitForTimeout(500); // 包括延迟溢出扫描
      const viewport = await startup.evaluate(() => document.documentElement.clientWidth);
      const column = width > 768 ? Math.min(desktopWidth, viewport - 128) : Math.min(mobileWidth, viewport);
      const edge = width > 768 ? Math.min(350, Math.max(40, viewport - column - 88)) : (viewport - column) / 2;
      for (const selector of ['#root', 'div:has(> .LeanAppHeaderBar)', 'header', '.SearchMain']) {
        const box = await startup.locator(selector).boundingBox();
        const fullWidth = width > 768 && !['#root', '.SearchMain'].includes(selector);
        assert.equal(box.width, fullWidth ? viewport : column, selector + ' width at ' + width);
        assert(Math.abs(box.x - (fullWidth ? 0 : edge)) <= 0.5, selector + ' left position at ' + width);
      }
      const input = await startup.locator('.SearchBar input').boundingBox();
      const title = await startup.locator('.ContentItem-title').boundingBox();
      assert.equal(await nav.count(), 0);
      assert.equal(await startup.locator('.css-test-tabs').isVisible(), false);
      assert.equal(await startup.locator('aside nav').isVisible(), false);
      assert.equal(await startup.locator('.HotSearchCard').isVisible(), false);
      assert(input.y >= 0 && input.width > 150 && input.x + input.width <= viewport);
      if (width > 768) {
        const logo = await startup.locator('header a[href="/"]').boundingBox();
        const submit = await startup.locator('header button[type=submit]').boundingBox();
        assert(logo.x <= 40 && logo.width === 64 && logo.y >= 0);
        assert.equal(title.x, edge);
        assert(input.x >= viewport - 350 && submit.x + submit.width === viewport - 40);
        assert.equal(await startup.locator('header input').inputValue(), 'example');
        assert.equal(await startup.locator('#toggle-header-btn').isVisible(), false);
        assert(title.y >= 58 && title.width === column);
      } else {
        assert(input.x >= edge && input.x + input.width <= edge + column);
      }
      assert(title.width >= column - 48 && title.x >= edge && title.x + title.width <= edge + column,
        'Search results must fill the reading column');
    }
    await startup.locator('header form').evaluate(form => {
      form.onsubmit = event => {
        event.preventDefault();
        form.dataset.submitted = form.querySelector('input').value;
      };
    });
    await startup.locator('header input').fill('新关键词');
    await startup.locator('header button[type=submit]').click({timeout:2000});
    assert.equal(await startup.locator('header form').getAttribute('data-submitted'), '新关键词');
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
    await startup.waitForFunction(() => !document.documentElement.hasAttribute('data-zhihu-search-page'), null, {timeout:2000});
    assert.equal(await nav.count(), 0);
    assert(await startup.locator('.css-test-tabs').isVisible(), 'Restore native header when leaving search');
    for (const width of [320, 393, 768]) {
      await startup.setViewportSize({width,height:852});
      const box = selector => startup.locator(selector).boundingBox();
      const avatar = await box('.ProfileHeader-avatar');
      const name = await box('.ProfileHeader-name');
      const bio = await box('.ProfileHeader-contentBody');
      assert(name.x >= avatar.x + avatar.width && bio.y >= avatar.y + avatar.height);
      const column = Math.min(mobileWidth, width);
      const edge = (width - column) / 2;
      assert(bio.width >= column - 32 && (await box('.List-item')).width >= column - 32);
      await startup.locator('.ProfileMain-tabs').evaluate(el => { el.scrollLeft = el.scrollWidth; });
      const last = await box('.ProfileMain-tabs li:last-child');
      assert(last.x >= edge && last.x + last.width <= edge + column - 74, 'Last tab must clear the profile search icon');
    }
    await startup.setViewportSize({width:1440,height:852});
    assert.equal((await startup.locator('.ProfileMain .List-item').boundingBox()).width, desktopWidth);
    await startup.evaluate(() => {
      history.pushState(null, '', '/follow');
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
      assert.equal(box.width, desktopWidth);
      assert.equal(box.x, 350);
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
          .TopstoryItem, .ContentItem, .RichContent, .ContentItem-actions { padding:20px }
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
    await startup.locator('#toggle-header-btn').waitFor({state:'attached'});
    assert.equal(await startup.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    const cards = await startup.locator('.TopstoryItem').evaluateAll(items => items.map(item => {
      const {top,bottom,width} = item.getBoundingClientRect();
      return {top,bottom,width,padding:getComputedStyle(item).padding};
    }));
    assert(cards.every(card => card.width === desktopWidth && card.padding === '12px 0px'));
    assert.equal((await startup.locator('.RichContent-inner').boundingBox()).width, desktopWidth);
    assert.equal(await startup.locator('.ContentItem-actions').evaluate(el => getComputedStyle(el).paddingLeft), '0px');
    assert.equal(cards[1].top, cards[0].bottom);
    await startup.locator('.ContentItem-more').click();
    await floating.waitFor({state:'visible',timeout:2000});
    for (const width of [1280, 769, 800, 848, 1024, 1158, 1920]) {
      await startup.setViewportSize({width,height:800});
      const box = await floating.boundingBox();
      const card = await startup.locator('.TopstoryItem').first().boundingBox();
      assert.equal(card.width, Math.min(desktopWidth,width-128));
      assert(box.x >= card.x + card.width && box.x + box.width <= width,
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
    // 不等 180ms 维护定时器，验证每次缩放的第一帧及父容器独立变化。
    await page.evaluate(() => {
      window.resizeFrames = [];
      window.addEventListener('resize', () => requestAnimationFrame(() => {
        const box = document.querySelector('#wrapper').getBoundingClientRect();
        window.resizeFrames.push([innerWidth, box.width, box.left]);
      }));
    });
    for (const [width, left] of [[1440,350], [1158,350], [1157,349], [1024,216], [849,41],
      [848,40], [800,40], [769,40], [768,64], [601,0], [402,0], [320,0], [393,0]]) {
      await page.setViewportSize({width,height:852});
      await page.waitForFunction(w => window.resizeFrames.at(-1)?.[0] === w, width, {timeout:2000});
      const column = width > 768 ? Math.min(desktopWidth, width - 128) : Math.min(mobileWidth, width);
      assert.deepEqual(await page.evaluate(() => window.resizeFrames.at(-1)), [width,column,left]);
    }
    assert.deepEqual(await page.evaluate(() => {
      const wrapper = document.querySelector('#wrapper');
      const host = wrapper.parentElement;
      return [315, 393].map(w => {
        host.style.width = w === 393 ? '' : w + 'px';
        return wrapper.getBoundingClientRect().width;
      });
    }), [315,393]);
    await page.setViewportSize({width:768,height:852});
    await page.waitForTimeout(600);
    state=await layout();
    assert.equal(state.outer, mobileWidth, 'Width must grow to the column limit after rotation');
    await page.setViewportSize({width:1920,height:852});
    await page.waitForTimeout(600);
    state=await layout();
    assert.equal(state.outer,desktopWidth, 'Repair wrappers that fit the viewport but exceed the column');
    assert.equal(state.innerMax, '');
    assert.equal((await page.locator('#wrapper').boundingBox()).x, 350);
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
      topics.style.paddingInline = '20px';
      topics.innerHTML = '<div class="Tag" data-za-detail-view-path-module="Topic">明星</div><div class="Tag" data-za-detail-view-path-module="Topic">演员</div>';
      document.getElementById('root').appendChild(topics);
    });
    assert.equal((await page.locator('.QuestionHeader-topics .Tag').first().boundingBox()).x, 350);
    const tags = await page.locator('.QuestionHeader-topics .Tag').evaluateAll(els=>els.map(el=>({width:el.getBoundingClientRect().width,top:el.getBoundingClientRect().top})));
    assert(tags.every(t=>t.width<100), 'Topic pills must not become full-width rows');
    assert.equal(tags[0].top,tags[1].top);
    assert.equal((await layout()).visible, true);
    await page.locator('header.AppHeader').evaluate(el => el.style.position = 'fixed');
    const legacy = await page.locator('header.AppHeader').boundingBox();
    assert.equal(legacy.width, 1400);
    assert.equal(legacy.x, 0);
    await page.setViewportSize({width:393,height:852});
    await page.locator('header.AppHeader').waitFor({state:'hidden',timeout:2000});
    await page.locator('#toggle-header-btn').click();
    await page.waitForTimeout(650);
    assert.equal((await layout()).visible,true);
    assert(await page.locator('.SearchBar input').isVisible());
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
