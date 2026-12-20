// 只重建有限的布局节点。浏览器使用空白会话，断网，数据不作为 HTML 或脚本解释。
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const fixture = require('./answers-fixture.cjs');
const script = path.join(__dirname, '../for_ios_zhihu_desktop_mode.user.js');
const out = path.join(__dirname, 'screenshots', 'layout');
const namePattern = /^zhihu-layout-(detail|search)-\d{13}(?: \(\d+\))?\.json$/;

function validate(sample) {
  assert(sample?.format === 'zhihu-layout-1' && ['search','detail'].includes(sample.page), 'Invalid layout format');
  assert(Number.isInteger(sample.viewport) && sample.viewport > 0 && sample.viewport <= 16384);
  assert(Array.isArray(sample.nodes) && sample.nodes.length > 0 && sample.nodes.length <= 300);
  for (const [i, node] of sample.nodes.entries()) {
    assert(Number.isInteger(node.parent) && node.parent >= -1 && node.parent < i);
    assert(typeof node.tag === 'string' && /^(DIV|SECTION|MAIN|ARTICLE|H1|H2|P|SPAN|BUTTON|FIGURE|PRE|TABLE)$/.test(node.tag));
    assert(Array.isArray(node.classes) && node.classes.every(c => typeof c === 'string' && /^[A-Za-z-]{1,48}$/.test(c)));
    assert(Array.isArray(node.box) && node.box.length === 2 && node.box.every(Number.isFinite));
    for (const [key, value] of Object.entries(node.style)) {
      assert(/^(width|min-width|max-width|padding-left|padding-right|margin-left|margin-right|flex-basis|flex-grow|flex-shrink|column-gap|font-size|display|box-sizing|flex-direction|flex-wrap|position|white-space|overflow-x)$/.test(key));
      assert(typeof value === 'string' && /^([a-z-]{1,32}|-?\d{1,5}(\.\d+)?(px|%)?)$/.test(value));
    }
  }
  assert(sample.nodes.some(n => n.classes.includes('RichContent-inner') && n.box[1] > 0), 'Missing answer body');
}

async function replay(browser, sample, source = 'component') {
  validate(sample);
  fs.mkdirSync(out, {recursive:true});
  const context = await browser.newContext({offline:true, serviceWorkers:'block'});
  const report = {page:sample.page, sourceWidth:sample.viewport, checks:[]};
  try {
    const page = await context.newPage();
    const url = 'https://fixture.invalid' + (sample.page === 'search' ? '/search' : fixture.detail);
    await context.route('**/*', route => route.request().url() === url && route.request().isNavigationRequest()
      ? route.fulfill({contentType:'text/html', body:'<!doctype html><meta charset="utf-8"><div id="root"></div>',
        headers:{'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}})
      : route.abort());
    await page.addInitScript({path:script});
    await page.goto(url);
    await page.evaluate(nodes => {
      const root = document.getElementById('root');
      const built = [];
      for (const node of nodes) {
        const el = document.createElement(node.tag);
        el.classList.add(...node.classes);
        for (const [key,value] of Object.entries(node.style)) el.style.setProperty(key, value);
        (built[node.parent] || root).appendChild(el);
        built.push(el);
      }
      for (const el of built) {
        if (el.matches('button')) el.textContent = el.matches('.ContentItem-rightButton') ? '收起' : '操作 1234';
        else if (el.matches('.SearchItem-time')) el.textContent = '2000-01-01';
        else if (el.matches('h1,.QuestionHeader-title,.ContentItem-title') && !el.childElementCount) el.textContent = '测试问题标题';
        else if (el.matches('.ShareMenu') && !el.childElementCount) el.textContent = '分享';
        else if (el.matches('p,pre,figure,table,.RichContent-inner') && !el.childElementCount)
          el.textContent = '占位文字用于检查换行。'.repeat(14);
      }
    }, sample.nodes);
    await page.waitForTimeout(400);
    for (const width of [1440, 848, 800, 769, 768, 640, 402, 393, 375, 320, 1024, 393]) {
      await page.setViewportSize({width, height:852});
      const metrics = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
        const root = document.getElementById('root');
        const col = root.getBoundingClientRect();
        const boxes = [...root.querySelectorAll('.AnswerItem .RichContent-inner')].map(e => e.getBoundingClientRect());
        const clipped = [...root.querySelectorAll('h1,.QuestionHeader-title,.ContentItem-title,.RichContent-inner,p,pre,button,.SearchItem-time,.ShareMenu')]
          .filter(e => {
            const r = e.getBoundingClientRect();
            return r.width && (r.left < col.left - 1 || r.right > col.right + 1);
          }).map(e => e.tagName);
        const title = root.querySelector('h1')?.getBoundingClientRect();
        resolve({width:innerWidth, column:col.width, left:col.left, clipped,
          titleLeft:title?.left, bodyLeft:boxes[0]?.left,
          body:boxes.filter(b => b.height).map(b => b.width), scroll:document.documentElement.scrollWidth});
      })));
      const expected = width > 768 ? Math.min(sample.page === 'search' ? 720 : 900,width-128) : Math.min(width,640);
      const edge = width > 768 ? Math.min(350, Math.max(40, width - expected - 88)) : (width-expected)/2;
      metrics.pass = metrics.width === width && metrics.column === expected && metrics.left === edge
        && (metrics.titleLeft === undefined || Math.abs(metrics.titleLeft - metrics.bodyLeft) <= 1)
        && metrics.scroll <= width+1 && !metrics.clipped.length && metrics.body.length > 0
        && metrics.body.every(w => w >= expected-80);
      report.checks.push(metrics);
    }
    const failures = report.checks.filter(c => !c.pass);
    assert(!failures.length, 'Layout failed at ' + failures.map(c => c.width).join(', '));
    console.log('PASS', sample.page, report.checks.length, 'offline viewport checks');
  } finally {
    await context.close();
    fs.writeFileSync(path.join(out, source + '-' + sample.page + '-report.json'), JSON.stringify(report,null,2));
  }
}

async function collect(page) {
  const pending = page.waitForEvent('download', {timeout:5000});
  await page.keyboard.press('Alt+Shift+KeyL');
  const download = await pending;
  assert(namePattern.test(download.suggestedFilename()));
  return JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
}

async function selfTest(browser) {
  for (const route of [fixture.detail, '/search']) {
    const context = await browser.newContext({offline:true, serviceWorkers:'block'});
    await fixture.install(context,'success');
    await context.addInitScript({path:script});
    const page = await context.newPage();
    await page.goto('https://www.zhihu.com' + route + '?q=secretQuery');
    await page.evaluate(() => {
      const body = document.querySelector('.RichContent-inner');
      body.dataset.secret = 'privateData';
      body.classList.add('privateClass');
      body.insertAdjacentHTML('afterbegin','<p>privateBody<a href="https://privateLink.invalid">privateName</a></p>');
    });
    await page.waitForTimeout(450);
    const before = await page.locator('.RichContent-inner').first().boundingBox();
    const sample = await collect(page);
    assert(!/private|secret|zhihu\.com|这段文字|测试长回答/i.test(JSON.stringify(sample)));
    assert.deepEqual(await page.locator('.RichContent-inner').first().boundingBox(), before);
    await context.close();
    await replay(browser, sample, 'fixture');
    const bad = structuredClone(sample);
    bad.nodes[0].tag = 'SCRIPT';
    assert.throws(() => validate(bad));
    bad.nodes[0].tag = 'DIV';
    bad.nodes[0].style.width = 'url(https://example.invalid)';
    assert.throws(() => validate(bad));
  }
}

async function readSample(arg) {
  if (arg === '--watch') {
    const directory = path.join(os.homedir(), 'Downloads');
    const start = Date.now();
    console.log('Waiting for a new layout sample in Downloads (5 minutes)');
    while (Date.now()-start < 300000) {
      const file = fs.readdirSync(directory).filter(n => namePattern.test(n))
        .map(n => path.join(directory,n)).find(f => fs.statSync(f).mtimeMs >= start);
      if (file) return readSample(file);
      await new Promise(resolve => setTimeout(resolve,1000));
    }
    throw Error('No new layout sample');
  }
  assert(arg && namePattern.test(path.basename(arg)), 'Provide a zhihu-layout sample, --watch or --self-test');
  const stat = fs.lstatSync(arg);
  assert(stat.isFile() && stat.size <= 512*1024);
  const sample = JSON.parse(fs.readFileSync(arg,'utf8'));
  validate(sample);
  return {sample, source:path.basename(arg, '.json')};
}

module.exports = {collect, replay};
if (require.main === module) (async () => {
  const arg = process.argv[2];
  const input = arg === '--self-test' ? null : await readSample(arg);
  const browser = await chromium.launch({channel:'chrome'});
  try {
    if (input) await replay(browser,input.sample,input.source);
    else await selfTest(browser);
  } finally { await browser.close(); }
})().catch(e => { console.error(e.name, e.message.split('\n')[0]); process.exitCode = 1; });
