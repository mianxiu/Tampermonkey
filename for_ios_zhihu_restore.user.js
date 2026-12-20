// ==UserScript==
// @name         知乎全站自适应 · Safari 后备启动
// @namespace    http://tampermonkey.net/
// @version      1.51
// @description  可选。配合 v1.49 及以上主脚本，在页面就绪时补一次启动机会，已有实例时只检查是否需要恢复。
// @author       mianxiu
// @homepageURL  https://github.com/mianxiu/Tampermonkey
// @match        *://*.zhihu.com/*
// @run-at       document-end
// @grant        none
// @require      https://raw.githubusercontent.com/mianxiu/Tampermonkey/7bd581cbc7d9322e1cc61b37b107d62bd8b573c7/for_ios_zhihu_desktop_mode.user.js
// ==/UserScript==

// @require 运行上面固定版本的主脚本，由它检查当前文档是否已有运行实例。
void 0;
