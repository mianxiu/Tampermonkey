// 离线页面只使用自造文字。模拟两次导航、异步列表、固定宽度包装层与原生展开/收起。
const profile = '/people/test-author';
const detail = '/question/123/answer/456';
const api = '/api/v4/members/test-author/answers';
function answerCard(search = false) {
  const actions = `<button class="VoteButton">赞同 12345</button>
    <button class="ContentItem-action">1234 条评论</button>`;
  return `
  <div ${search ? '' : 'class="css-generated" style="width:1032px; min-width:1000px; margin-right:-630px"'}>
    <article class="ContentItem AnswerItem">
      <h2 class="ContentItem-title"><a href="${detail}">测试长回答的排版和跳转</a></h2>
      <div class="RichContent is-collapsed">
        ${search ? '<div class="RichContent-cover">封面</div>' : ''}
        <div class="RichContent-inner RichText">
          <p>${'这段文字用于检查窄屏下答案能否自动换行。'.repeat(90)}</p>
          <pre>${'x'.repeat(150)}</pre>
          <table><tbody><tr><td style="min-width:900px">宽表格</td></tr></tbody></table>
        </div>
        <button class="ContentItem-expandButton">阅读全文</button>
        <div class="ContentItem-actions RichContent-actions">
          ${search ? `<div class="ContentItem-actions ContentItem-action">${actions}
            <span class="ContentItem-action SearchItem-time">2026-12-20</span></div>` : actions}
          <button class="ContentItem-rightButton">收起</button>
        </div>
      </div>
    </article>
  </div>`;
}
const card = answerCard();
const base = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=1175">
  <style>
    .ContentItem-actions { display:flex; position:fixed; bottom:0; margin-inline:-20px }
    .is-collapsed .ContentItem-actions .ContentItem-rightButton,
    .RichContent:not(.is-collapsed) .ContentItem-expandButton {display:none}
    .List-item {min-width:0}
  </style>
  <script>
    new MutationObserver((records, observer) => {
      const article = document.querySelector('.AnswerItem');
      if (!article) return;
      observer.disconnect();
      requestAnimationFrame(() => { window.firstRight = article.getBoundingClientRect().right; });
    }).observe(document, {childList:true, subtree:true});
    document.addEventListener('click', e => {
      const content = e.target.closest('.RichContent');
      if (e.target.matches('.ContentItem-expandButton')) content.classList.remove('is-collapsed');
      if (e.target.matches('.ContentItem-rightButton')) content.classList.add('is-collapsed');
    });
  </script>`;

async function install(context, scenario) {
  await context.route('**/*', async route => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin !== 'https://www.zhihu.com' || req.method() !== 'GET') return route.abort();
    if (pathname === api) {
      if (scenario === 'list403') return route.fulfill({status:403, json:{error:{code:10003}}});
      return route.fulfill({json:{data:scenario === 'empty' ? [] : [456]}});
    }
    const html = body => route.fulfill({contentType:'text/html; charset=utf-8', body:base + body});
    if (pathname === '/search') {
      return html(`<style>
        .ContentItem-action {flex:none}
        .ContentItem-actions {height:40px}
        .VoteButton {width:112px}
        button.ContentItem-action {width:94px}
        .SearchItem-time {width:90px}
        .RichContent-cover {float:left; width:190px; margin-right:18px; height:105px}
        .RichContent:not(.is-collapsed) .RichContent-cover {display:none}
      </style>
      <div id="root"><div><main class="App-main">
        <div style="position:fixed;top:40%;left:20px;width:260px"><button>←</button><div>后退提示</div></div>
        <div><div class="Search-container"><div><div class="SearchMain"><div class="List">
          <div class="Card SearchResult-Card"><div class="List-item">${answerCard(true)}</div></div>
        </div></div></div></div></div>
      </main></div></div>`);
    }
    if (pathname === profile || pathname === profile + '/answers') {
      return html(`
        <div id="root"><div><main class="App-main"><div class="Card ProfileMain">
          <ul class="ProfileMain-tabs"><li><a href="${profile}/answers">回答</a></li></ul>
          <section class="List ProfileActivities">动态</section>
        </div></main></div></div>
        <script>
          const tab = document.querySelector('.ProfileMain-tabs a');
          async function showList() {
            const list = document.querySelector('section');
            list.className = 'List Profile-answers';
            list.innerHTML = '<h2>他的回答</h2>';
            const r = await fetch('${api}');
            if (!r.ok) { list.append('系统繁忙，请稍后再试'); return; }
            if (!(await r.json()).data.length) { list.append('还没有回答'); return; }
            list.insertAdjacentHTML('beforeend', ${JSON.stringify(('<div class="List-item">'+card+'</div>').repeat(2))});
          }
          tab.onclick = e => { e.preventDefault(); history.pushState(null, '', tab.href); showList(); };
          if (location.pathname.endsWith('/answers')) showList();
        </script>`);
    }
    if (pathname === detail) {
      if (scenario === 'detail403') return route.fulfill({status:403, json:{error:{code:40362}}});
      if (scenario === 'shell') return html('<div class="QuestionHeader">只有问题标题</div>');
      return html(`<div id="root"><div><main class="App-main">
        <style>
          .css-frame {width:944px}
          .css-frame, .css-heading {padding:0 120px}
          @media (max-width:768px) {
            .css-frame {width:784px}
            .css-frame, .css-heading {padding:0 40px}
          }
          .css-row {display:flex; height:32px}
          .css-row > * {flex:none; width:110px}
        </style>
        <div class="css-heading">
          <h1>问题标题</h1>
          <div class="QuestionRichText QuestionRichText--expandable">问题说明</div>
          <div class="css-row"><button>写回答</button><button>关注</button><button class="QuestionButtonGroup-invite">邀请回答</button></div>
          <div class="css-row"><span>好问题</span><span>浏览</span><div class="ShareMenu">分享</div></div>
        </div>
        <div class="css-frame"><div>
          <div class="Question-mainColumn"><div class="List">
            ${card.replace('RichContent is-collapsed','RichContent')}
          </div></div>
        </div></div>
      </main></div></div>`);
    }
    return route.abort();
  });
}

module.exports = {install, profile, detail};
