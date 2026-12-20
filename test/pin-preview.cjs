// 关注流的想法缩略图。用本地图片复现方形占位框，避免依赖当日关注内容。
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

function tile(width, height) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`;
  return `<div class="tile"><div class="square"><div class="layer">
    <img class="Image-Preview" width="200" height="200" src="data:image/svg+xml,${encodeURIComponent(svg)}">
  </div></div></div>`;
}

function pin(id, tiles) {
  return `<article class="ContentItem PinItem" id="${id}"><div class="RichContent is-collapsed">
    <div><div class="RichText ztext"><div class="grid">${tiles}</div></div>
    <div class="ContentItem-time">发布于今天</div></div>
    <div class="ContentItem-actions">赞同</div>
  </div></article>`;
}

(async () => {
  const browser = await (process.argv.includes('--webkit') ? webkit.launch() : chromium.launch({channel:'chrome'}));
  try {
    const page = await browser.newPage();
    await page.addInitScript({path:path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js')});
    await page.route('**/*', route => route.fulfill({contentType:'text/html', body:`
      <!doctype html><meta charset="utf-8">
      <style>
        .grid {display:flex;flex-wrap:wrap}
        .tile {width:25%;padding:0 2px 2px 0}
        .square {position:relative;height:0;padding-bottom:100%}
        .layer {position:absolute;inset:0}
        .Image-Preview {width:100%;height:100%;object-fit:cover}
        .ContentItem-time {margin-top:10px}
      </style>
      <main id="root"><div class="Topstory-mainColumn">
        ${pin('wide',tile(1600,900))}
        ${pin('tall',tile(300,1200))}
        ${pin('multi',tile(200,200).repeat(3))}
      </div></main>`}));
    await page.goto('https://www.zhihu.com/follow');
    await page.evaluate(() => Promise.all(Array.from(document.images, im => im.decode())));
    for (const width of [1536, 960, 393, 1536]) {
      await page.setViewportSize({width,height:850});
      const [wide,tall,multi] = await page.locator('.PinItem').evaluateAll(pins => pins.map(pin => {
        const rect = sel => pin.querySelector(sel).getBoundingClientRect();
        const img = rect('img');
        return {width:img.width, height:img.height, gap:rect('.ContentItem-time').top-img.bottom,
          column:rect('.grid').width, last:rect('.tile:last-child').right-rect('.grid').left};
      }));
      assert.ok(wide.gap >= 9 && wide.gap <= 14, `图与日期间距 ${wide.gap}px @${width}`);
      assert.ok(Math.abs(wide.width*9/16-wide.height)<1);
      assert.ok(Math.abs(wide.width-wide.column/4+2)<1);
      assert.ok(tall.height <= tall.width+1 && tall.gap >= 9 && tall.gap <= 14);
      assert.ok(Math.abs(multi.last-multi.column*0.75)<1 && multi.width===multi.height);
      console.log('PASS pin preview',width,wide);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
