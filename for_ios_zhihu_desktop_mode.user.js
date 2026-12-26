// ==UserScript==
// @name         知乎全站自适应
// @namespace    http://tampermonkey.net/
// @version      1.55
// @description  知乎桌面版保留原生顶栏和搜索，PC 正文统一最大 720px，左侧固定当前回答目录，手机实时适配屏宽。
// @author       mianxiu
// @homepageURL  https://github.com/mianxiu/Tampermonkey
// @match        *://*.zhihu.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function startZhihuLayout() {
    'use strict';

    // 保留知乎的原始错误响应，不在 JSON 等非网页文档上叠加搜索按钮。
    if (document.contentType !== 'text/html') return;

    // document-start 可能早于 <html>。只等根节点，避免错过首屏渲染。
    if (!document.documentElement) {
        const pending = new MutationObserver(() => {
            if (!document.documentElement) return;
            pending.disconnect();
            startZhihuLayout();
        });
        pending.observe(document, { childList: true });
        return;
    }

    // 后备脚本可能在另一个执行环境启动。用同步事件确认当前文档中有活的实例，
    // 不能只看快照中的样式或按钮，也不能重复绑定点击、滚动和观察器。
    const probe = 'zhihu-desktop-mode-check';
    if (!window.dispatchEvent(new Event(probe, {cancelable: true}))) return;

    const desktopQuery = '(min-width: 769px) and (hover: hover) and (pointer: fine)';
    // 720px 正文、右侧 88px 和左侧目录区 272px。
    const compactTocQuery = '(max-width: 1079px)';
    // 移动端默认隐藏 Header
    let isHeaderHidden = true;

    // 1. 核心布局 CSS
    const baseCss = `

        /* --- 全局基础 --- */
        :root { --zhihu-reading-width: 640px; }
        html, body, #root {
            background: #fff !important;
            color-scheme: light;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            /* 用 clip 而非 hidden：hidden 会把 overflow-y 逼成 auto，凭空多一条纵向滚动条 */
            overflow-x: clip !important;
        }
        /* 登录页的扫码和表单并排时需要 733px，保留原有登录布局。 */
        #root:not(:has(.SignFlowHomepage)) {
            max-width: var(--zhihu-reading-width) !important;
            margin-inline: var(--zhihu-reading-start, auto) auto !important;
        }
        /* 列表随内容增高，让文档接收滚动。保留弹窗和评论面板自己的滚动容器。 */
        @media not all and ${desktopQuery} {
            html:not([data-zhihu-comments-open]):not(:has([aria-modal="true"], dialog[open])):has(#root .App-main) {
                overscroll-behavior-y: auto !important;
            }
            /* 让站点的触底观察器看见末尾节点，包括列表末尾多套一层的搜索结果。 */
            #root :is(.Topstory-recommend, .Topstory-follow, .ListShortcut,
                :is(.SearchMain, .ProfileMain, .Question-mainColumn) .List) > div:empty:last-child,
            #root :is(.SearchMain, .ProfileMain, .Question-mainColumn) .List
                > div:last-child > div:empty:last-child {
                min-height: 2px !important;
            }
            #root :is(.Topstory-recommend, .Topstory-follow,
                :is(.SearchMain, .ProfileMain, .Question-mainColumn) .List):not(.RichContent-inner *) {
                padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px)) !important;
            }
            html:not([data-zhihu-comments-open]):not(:has([aria-modal="true"], dialog[open]))
                :is(body, #root, .App-main):has(:is(.Topstory-mainColumn, .Question-mainColumn, .SearchMain, .ProfileMain, .Post-RichText)),
            html:not([data-zhihu-comments-open]):not(:has([aria-modal="true"], dialog[open]))
                #root :is(.Topstory-mainColumn, .Question-mainColumn, .SearchMain, .ProfileMain,
                    .Topstory-recommend, .Topstory-follow, .ListShortcut,
                    :is(.SearchMain, .ProfileMain, .Question-mainColumn) .List):not(.RichContent-inner *) {
                height: auto !important;
                max-height: none !important;
                overflow-x: clip !important;
                overflow-y: visible !important;
                overscroll-behavior-y: auto !important;
            }
        }
        *, *::before, *::after {
            box-sizing: border-box !important;
        }
        /* 答案容器在首次绘制前标记，不等延迟扫描后才改变正文行宽。 */
        [data-zhihu-answer-layout],
        #root [data-zhihu-post]:not([data-zhihu-post="sidebar"]) {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
        }
        /* 专栏的 720px 用于标题、作者和正文，避免右栏和两层内边距瓜分阅读列。 */
        #root [data-zhihu-post="sidebar"] { display: none !important; }
        #root [data-zhihu-post]:has(> [data-zhihu-post="sidebar"]) {
            display: block !important;
        }
        #root [data-zhihu-post] { padding-inline: 0 !important; }
        #root [data-zhihu-post="content"] {
            overflow-wrap: anywhere;
        }
        #root [data-zhihu-post="content"] :is(pre, table) {
            display: block;
            max-width: 100% !important;
            overflow-x: auto;
        }
        #root [data-zhihu-post] .AuthorInfo-content { min-width: 0 !important; }
        #root [data-zhihu-post] .AuthorInfo > button { flex-shrink: 0; }
        @media not all and ${desktopQuery} {
            #root [data-zhihu-post="reader"] { padding-inline: 12px !important; }
        }
        /* 独立回答的外框原宽 944/784px，左右各有 120/40px 留白。
           框宽已等于阅读列，不能再让这些内边距挤压正文。 */
        #root [data-zhihu-answer-layout] > div:has(> h1),
        .App-main [data-zhihu-answer-layout]:has(> div > .Question-mainColumn) {
            padding-inline: 0 !important;
        }
        @media not all and ${desktopQuery} {
            /* 外框层数随路由变化，边距只由标题区和各页主列各给一次。 */
            #root [data-zhihu-answer-layout],
            #root :is(.QuestionHeader-content, .QuestionHeader-main, .QuestionHeader-title,
                .QuestionHeader-topics, .QuestionRichText, .QuestionHeader .LabelContainer-wrapper),
            #root :is(.Question-mainColumn, .SearchMain, .ProfileMain, .TopstoryItem)
                :is(.List, .List-item, .Card, .ContentItem, .ContentItem-title, .RichContent, .RichContent-inner):not(.RichContent-inner *) {
                padding-inline: 0 !important;
            }
            #root :is(.QuestionHeader, .Question-mainColumn),
            #root [data-zhihu-answer-layout="question"] > div:has(> h1):not(.QuestionHeader *, .RichContent-inner *),
            #root :is(.SearchMain, .ProfileMain) .List:not(.List .List, .RichContent-inner *),
            #root .Topstory :is(.TopstoryItem, .HotItem) {
                padding-inline: 12px !important;
            }
            #root [data-zhihu-answer-layout] div:has(> .QuestionButtonGroup-invite),
            #root [data-zhihu-answer-layout] div:has(> .ShareMenu):not(.ContentItem-actions, .AnswerItem *) {
                flex-wrap: wrap !important;
                max-width: 100% !important;
                height: auto !important;
                row-gap: 6px;
            }
        }

        /* 所有媒体元素限制最大宽度 */
        img, svg, video, iframe, canvas, figure {
            max-width: 100% !important;
            height: auto !important;
        }

        /* 想法单图原本用 100% 底部内边距占一个正方形。让横图撑起实际高度，
           竖图最多占原来的一格，保留多图网格和原生看图入口。 */
        #root .PinItem .RichText > div > div:only-child > div:has(> div > img.Image-Preview) {
            container-type: inline-size;
            height: auto !important;
            padding-bottom: 0 !important;
        }
        #root .PinItem .RichText > div > div:only-child > div > div:has(> img.Image-Preview) {
            position: relative !important;
            inset: auto !important;
            height: auto !important;
        }
        #root .PinItem .RichText > div > div:only-child > div > div > img.Image-Preview {
            display: block;
            max-height: 100cqi;
            object-fit: contain;
        }

        @media not all and ${desktopQuery} {
            /* 窄屏搜索栏跟随阅读列。 */
            #root > div > div:has(> .LeanAppHeaderBar),
            header.AppHeader,
            header[role="banner"] {
                width: 100% !important;
                min-width: 0 !important;
                max-width: var(--zhihu-reading-width) !important;
                inset-inline: 0 !important;
                margin: 0 auto !important;
                overflow: hidden !important;
            }
        }

        body{
        background:white!important;
        }
        /* --- 全局宽度自适应与去侧边栏 --- */
        /* ════════════════════════════════════════════════════════ */
        /*  拦截 CSS-in-JS 布局容器（知乎新架构生成的 hash class wrapper） */
        /*  这些 div 有固定宽度（1000px~1175px）、负 margin 等桌面版设置， */
        /*  由于 class 名是动态 hash 且 DOM 层级不可预测，CSS 选择器无法命中。 */
        /*  改为 JS 端扫描修复（见 fixOverflowingContainers 函数）。 */
        /* ════════════════════════════════════════════════════════ */

        /* 隐藏首页、问题页、搜索页侧边栏 */
        .GlobalSideBar,
        .Question-sideColumn,
        div[data-za-detail-view-path-module="RightSideBar"],
        .SearchSideBar,
        html[data-zhihu-search-page] .HotSearchCard {
            display: none !important;
        }

        .QuestionHeader-main{
            display: flex !important;
            flex-direction: column;
            width: 100% !important;

        }

        /* 强制主容器撑满：适配首页、问题页、搜索页 */

        /* 页面所有主要容器填满正文列 */
        #root > div,
        #root > div > main,
        #root .App-main,
        #root .Topstory,
        .App,
        main[role="main"],
        .Topstory-container,
        .Topstory-mainColumn,
        .Topstory-mainColumnCard,
        .Question-main,
        .Question-mainColumn,
        .Search-container,
        .SearchResult-main,
        .SearchMain {
            width: 100% !important;
            max-width: 100% !important;
            min-width: auto !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
        }

        .Topstory-container,
        .Question-main,
        .Search-container,
        .SearchResult-main
        {
            display: flex !important;
        }
        @media not all and ${desktopQuery} {
            .AnswerItem-authorInfo { padding: 10px 0; }
        }
        .Question-main{
        padding:0!important;
        }
        .QuestionHeader-footer-main{
        flex-direction: row;
        min-width:100%!important;
        }
        .QuestionHeader{
        min-width:100%!important;
        }
        .QuestionHeader-topics {
            display: flex !important;
            flex-wrap: wrap !important;
            gap: 6px;
        }
        .QuestionHeader-topics .Tag,
        .QuestionHeader-topics .QuestionTopic {
            width: auto !important;
            max-width: 100% !important;
            margin: 0 !important;
        }
        .QuestionRichText--expandable.QuestionRichText--collapsed{
        max-height:100%!important;
        }

        /* 登录页的扫码栏和表单在窄屏改为上下排列，保留两种登录方式。 */
        @media (max-width: 700px) {
            .SignFlowHomepage {
                height: auto !important;
                min-height: 100vh;
            }
            .SignFlowHomepage-content {
                flex: none !important;
                padding: 24px 0;
            }
            .SignFlowHomepage .signQr-container {
                flex-direction: column-reverse !important;
                align-items: center;
                width: min(400px, 100%) !important;
                height: auto !important;
            }
            .SignFlowHomepage .signQr-rightContainer,
            .SignFlowHomepage .signQr-rightContainer > div,
            .SignFlowHomepage .signQr-leftContainer {
                width: 100% !important;
                min-width: 0 !important;
                border-left: 0 !important;
            }
            .SignFlow .SignFlow-accountInputContainer,
            .SignFlow .Input {
                min-width: 0 !important;
            }
            .SignFlow-tabs {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0 16px;
            }
            .SignFlow-tabs .SignFlow-tab { margin-right: 0 !important; }
            .SignFlow-tabs .SignFlow-orgLink {
                position: static !important;
                margin-left: auto;
            }
        }
        body:has(.SignFlowHomepage) #toggle-header-btn { display: none; }

        /* --- 发现页(Explore)宽度修复 --- */
        .ExploreHomePage,
        .ExploreHomePage-square,
        #guestSquare,
        #special,
        .ExploreHomePage-ContentSection,
        .ExploreHomePage-ContentSection-header,
        .ExploreHomePage-ContentSection-body,
        .ExploreHomePage-ContentSection-moreButton,
        .ExploreRoundtableCard,
        .ExploreRoundtableCard-questionItem,
        .ExploreRoundtableCard-questionTitle,
        .ExploreRoundtableCard-questionCounts,
        .ExploreRoundtableCard-headerBackgrounds,
        .ExploreSpecialCard,
        .ExploreSpecialCard-banner,
        .ExploreSpecialCard-contentItem,
        .ExploreSpecialCard-contentTitle,
        .ExploreSpecialCard-header,
        .ExploreCollectionCard,
        .ExploreCollectionCard-contentItem,
        .ExploreCollectionCard-contentTitle,
        .ExploreCollectionCard-contentExcerpt,
        .ExploreCollectionCard-contentTags,
        .ExploreFollowButton,
        .ExploreHeader,
        .ExploreColumnCard,
        .ExploreColumnCard-avatar,
        .ExploreColumnCard-title,
        .ExploreColumnCard-count,
        .ExploreColumnCard-intro,
        .ExploreColumnCard-entryButton,
        .ExploreSpecialCard-followButton {
            width: 100% !important;
            max-width: 100% !important;
            min-width: auto !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
        }

        /* 桌面卡片的固定高度和按钮宽度不能一起套用全宽规则。 */
        .ExploreSpecialCard {
            height: auto !important;
        }
        .ExploreSpecialCard-banner {
            height: auto !important;
        }
        .ExploreSpecialCard-banner img {
            display: block;
            width: 100% !important;
        }
        .ExploreSpecialCard-header {
            width: auto !important;
            margin: 0 16px !important;
            padding: 16px 0 !important;
            flex-wrap: wrap !important;
            gap: 12px;
        }
        .ExploreSpecialCard-header > :first-child {
            flex: 1 1 200px !important;
            min-width: 0 !important;
        }
        .ExploreSpecialCard-title {
            display: block !important;
            max-width: 100% !important;
            white-space: normal !important;
            overflow-wrap: break-word !important;
        }
        .ExploreSpecialCard-followButton,
        .ExploreFollowButton,
        .ExploreSpecialCard-contentItem,
        .ExploreCollectionCard-contentItem {
            width: auto !important;
        }
        .ExploreSpecialCard-followButton {
            flex: 0 0 auto !important;
            margin: 0 !important;
        }
        .ExploreHomePage-square > div {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
        }
        .Search-container > [data-zhihu-search-sidebar] {
            display: none !important;
        }
        /* 从首页搜索时，站点会把桌面返回提示固定在结果上方。保留原生返回按钮。 */
        html[data-zhihu-search-page] [data-zhihu-search-back] {
            width: 44px !important;
            height: auto !important;
            left: calc(var(--zhihu-reading-start) + var(--zhihu-reading-width) + 12px) !important;
            transform: none !important;
        }
        html[data-zhihu-search-page] [data-zhihu-search-back] > :not(button) {
            display: none !important;
        }
        @media not all and ${desktopQuery} {
            html[data-zhihu-search-page] [data-zhihu-search-back] {
                position: static !important;
                margin: 8px 12px !important;
            }
        }
        /* 新版桌面布局将导航、空白占位和右栏移到了 App-main 外面。
           搜索页右栏固定 320px，单靠限制父元素宽度会把正文压到 0。 */
        #root > div > div:has(> aside nav) > :is(aside, div:empty),
        #root > div > div:has(> aside nav) > div:has(> div > main.App-main) > aside,
        html:not([data-zhihu-header-visible]) #root > div > div:has(> .LeanAppHeaderBar) + div:empty {
            display: none !important;
        }
        #root > div > div:has(> aside nav),
        #root > div > div:has(> aside nav) > div:has(> div > main.App-main),
        .Search-container > div:has(> .SearchMain) {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            padding-inline: 0 !important;
            margin-inline: 0 !important;
        }
        .Search-container > div:has(> .SearchMain) {
            flex: 1 1 100% !important;
        }
        /* 个人主页的封面和动态各有一层桌面定宽容器。 */
        .App-main div:has(> .Card > .ProfileHeader-wrapper),
        .App-main div:has(> div > .Card > .ProfileHeader-wrapper),
        .App-main div:has(> .ProfileMain),
        .ProfileMain {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            padding-inline: 0 !important;
            margin-inline: 0 !important;
        }
        .ProfileMain .ProfileMain-tabs {
            max-width: 100% !important;
            overflow-x: auto !important;
            overscroll-behavior-x: contain;
            scrollbar-width: none;
        }
        /* 新回答在翻页和切换排序时异步插入，首帧就约束正文外的定宽包装层。 */
        .ProfileMain .Profile-answers .List-item,
        .ProfileMain .Profile-answers .List-item div:has(> .AnswerItem) {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            margin-inline: 0 !important;
        }
        @media (max-width: 768px) {
            .ProfileHeader-userCover,
            .ProfileHeader-userCover .UserCoverEditor,
            .ProfileHeader-userCover .UserCoverEditor > div:has(> .UserCover),
            .ProfileHeader-userCover .UserCover {
                height: clamp(120px, 24vw, 184px) !important;
            }
            .ProfileHeader-userCover .UserCover-image {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover;
            }
            .ProfileHeader-userCover .UserCoverEditor-simpleEditButton {
                left: 14px !important;
                right: auto !important;
                top: 12px !important;
            }
            .ProfileHeader-main { margin: 0 14px 12px !important; }
            .ProfileHeader-main .ProfileHeader-avatar {
                top: -32px !important;
                left: 0 !important;
            }
            .ProfileHeader-main .ProfileHeader-avatar,
            .ProfileHeader-avatar .UserAvatar {
                width: 80px !important;
                height: 80px !important;
            }
            .ProfileHeader-avatar .UserAvatar-inner {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover;
            }
            /* 桌面版用 164px 的透明边框给头像占位。只让姓名避开头像。 */
            .ProfileHeader-main .ProfileHeader-content {
                border-left: 0 !important;
                padding: 0 !important;
                overflow-wrap: anywhere;
            }
            .ProfileHeader-contentHead {
                padding: 8px 0 4px 92px !important;
                min-height: 52px;
                align-items: center;
            }
            .ProfileHeader-title {
                min-width: 0;
                flex-wrap: wrap;
            }
            .ProfileHeader-name { font-size: 20px !important; }
            .ProfileHeader-content > div:has(> .ProfileButtonGroup) {
                flex-flow: row wrap !important;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .ProfileHeader-content .ProfileButtonGroup {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }
            .ProfileHeader-content .ProfileButtonGroup .Button {
                margin: 0 !important;
                padding-inline: 10px !important;
                white-space: nowrap;
            }
            .ProfileMain .ProfileMain-tabs { padding-left: 12px !important; }
            .ProfileMain .ProfileMain-tabs.withSearchIcon { padding-right: 74px !important; }
            .ProfileMain .List { padding: 0 12px !important; }
            .ProfileMain .ContentItem-actions {
                flex-wrap: wrap;
                row-gap: 4px;
            }
        }
        /* 全站评论只保留阅读，隐藏旧版编辑器及 JS 标记的新版 hash 容器。 */
        .CommentEditor,
        .CommentEditorV2,
        .CommentInput,
        .CommentsV2-footer,
        [data-zhihu-comment-composer] {
            display: none !important;
        }
        html[data-zhihu-comments-open] {
            overflow: hidden !important;
        }
        [data-zhihu-comment-inactive] { pointer-events: none !important; }
        html[data-zhihu-comments-open] #toggle-header-btn,
        html[data-zhihu-comments-open] #zhihu-collapse-btn {
            display: none !important;
        }
        [data-zhihu-comment-overlay] {
            background: #fff !important;
            position: fixed !important;
            inset: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
        }
        [data-zhihu-comment-shell] {
            position: absolute !important;
            inset: 0 !important;
            width: 100% !important;
            height: 100% !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            border-radius: 0 !important;
            transform: none !important;
            background: white !important;
            padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
                env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px) !important;
        }
        [data-zhihu-comment-fill] {
            width: 100% !important;
            height: 100% !important;
            max-height: none !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
        }
        /* 遮罩和外壳保持全屏，评论正文与页面同宽。 */
        [data-zhihu-comment-shell] > [data-zhihu-comment-fill] {
            max-width: var(--zhihu-reading-width) !important;
            margin-inline: var(--zhihu-reading-start, auto) auto !important;
        }
        [data-zhihu-comment-scroll] {
            flex: 1 1 0% !important;
            min-height: 0 !important;
            height: auto !important;
            overflow-y: auto !important;
            overscroll-behavior: contain;
            -webkit-overflow-scrolling: touch;
        }
        [data-zhihu-comment-heading] {
            flex-shrink: 0 !important;
            padding-right: 56px !important;
        }
        [data-zhihu-comment-close] {
            position: absolute !important;
            left: auto !important;
            bottom: auto !important;
            transform: none !important;
            top: calc(env(safe-area-inset-top, 0px) + 8px) !important;
            right: calc(env(safe-area-inset-right, 0px) + 8px) !important;
            width: 38px !important;
            height: 38px !important;
            color: #666 !important;
            background: white !important;
            z-index: 10 !important;
        }
        [data-zhihu-comment-close] svg {
            color: #666 !important;
            fill: currentColor !important;
        }
        /* 搜索按钮控制 Header 显隐。 */
        html:not([data-zhihu-header-visible]) header.LeanAppHeaderBar,
        html:not([data-zhihu-header-visible]) header.AppHeader,
        html:not([data-zhihu-header-visible]) header[role="banner"] {
            display: none !important;
        }
        .AppHeader-inner {
            width: 100% !important;
            min-width: 0 !important;
        }
        @media not all and ${desktopQuery} {
            /* 移动端只保留搜索入口，避免桌面导航挤压输入框。 */
            [data-zhihu-header-search-path] > :not([data-zhihu-header-search-path]):not(.SearchBar) {
                display: none !important;
            }
            [data-zhihu-header-search-path] {
                display: flex;
                flex: 1 1 auto !important;
                /* 搜索结果页会把整行搜索框向上移出 Header。 */
                transform: none !important;
                width: 100% !important;
                min-width: 0 !important;
                max-width: 100% !important;
                margin: 0 !important;
                gap: 0 !important;
                padding-inline: 0 !important;
            }
            header[data-zhihu-header-search-path] {
                padding: 0 64px 0 12px !important;
            }
            header .SearchBar {
                width: 100% !important;
                min-width: 0 !important;
                max-width: 100% !important;
            }
            header .SearchBar:has(> .SearchBar-tool) > :not(.SearchBar-tool) {
                display: none !important;
            }
            header .SearchBar-tool,
            header .SearchBar-tool > div,
            header .SearchBar-tool .Popover,
            header .SearchBar-input {
                width: 100% !important;
                min-width: 0 !important;
                max-width: 100% !important;
                flex: 1 1 auto !important;
            }
            header .SearchBar-input input {
                width: 100% !important;
                min-width: 0 !important;
                max-width: 100% !important;
            }
        }

        /*搜索页*/
        .Card{
        box-shadow:none!important;
        }
        .RichContent.is-collapsed .RichContent-inner{
        max-height:240px!important;
        overflow:hidden!important;
        }
        .RichContent-inner,
        .ContentItem-title{
        margin-bottom:10px;
        }
        .HotLanding-contentItemCountWithoutSub { padding-left: 10px; }
        .HotLanding-title{
         padding:10px;
        }
        @media not all and ${desktopQuery} {
            .List { padding: 20px; }
            .ContentItem-time { margin-bottom: 10px; }
            .List-item { padding: 0 !important; margin-bottom: 20px !important; }
            .RichContent-cover-inner.RichContent-cover--normal { left: auto !important; }
            .ContentItem-actions { padding: 0 !important; margin: 0 !important; }
        }
/* 知乎会为答案操作栏加 Sticky/is-fixed；保留原节点，让它随正文滚动。 */
.ContentItem-actions,
.RichContent-actions {
    position: static !important;
    /* 桌面卡片已去掉内边距，同步取消原生操作栏两侧的负边距。 */
    margin-inline: 0 !important;
    inset: auto !important;
    transform: none !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    z-index: auto !important;
    box-shadow: none !important;
}
        @media not all and ${desktopQuery} {
            .RichContent-actions {
                flex-wrap: wrap !important;
                height: auto !important;
                gap: 2px;
                align-items: center !important;
                white-space: nowrap !important;
            }
            .RichContent-actions .VoteButton {
                padding: 0 4px !important;
                min-width: 0 !important;
                width: auto !important;
                height: 30px !important;
                line-height: 28px !important;
            }
            .RichContent-actions .VoteButton--down {
                padding: 0 4px !important;
                margin-left: 2px !important;
            }
            .RichContent-actions .ContentItem-action {
                margin-left: 0 !important;
                flex: none !important;
            }
            .RichContent-actions .ContentItem-rightButton:not(.ContentItem-expandButton) {
                margin-left: auto !important;
                padding: 2px 4px !important;
                line-height: 22px !important;
                border-radius: 999px !important;
                background: #f0f6ff !important;
                color: #1772f6 !important;
                flex: none !important;
            }
        }
@media (max-width: 480px) {
    .RichContent-actions button { font-size: 12px !important; }
    .RichContent-actions .ContentItem-action svg {
        width: 14px !important;
        height: 14px !important;
        flex: none !important;
    }
}
.HotLanding-contentItem:not(:last-child){
padding-bottom:5px!important;
}
.HotLanding-content{
border:none!important;
padding-left:0px!important;
}
        @media not all and ${desktopQuery} {
            .RichContent-cover { width: 100px !important; padding-left: 10px; }
        }
/* 热榜封面图：全局 height:auto 会让各图按原始比例高低不一，高图溢出行高盖住下一条。
   固定尺寸 + object-fit:cover 统一高度，消除重叠 */
.HotItem-img,
.HotItem-img img{
width:100px!important;
height:70px!important;
max-width:100px!important;
max-height:70px!important;
flex:none!important;
object-fit:cover!important;
}
.HotItem-img {
    /* 新版封面的遮罩仍按桌面图片高度绘制。 */
    overflow: hidden !important;
}
.HotItem{
align-items:flex-start!important;
}
/* 热榜摘要冗长且与底部"热度/分享"绝对定位栏重叠，列表只保留标题+热度更清爽 */
.HotItem-excerpt{
display:none!important;
}
/* 让热度/分享栏回归正常文档流，不再绝对定位盖住上方内容 */
.HotItem-metrics.HotItem-metrics--bottom{
position:static!important;
margin-top:6px!important;
flex-wrap:nowrap!important;
white-space:nowrap!important;
}
.HotItem-metrics.HotItem-metrics--bottom>*{
flex:none!important;
white-space:nowrap!important;
}
.HotItem-content{
padding-bottom:0!important;
}

/* --- 答案/问题正文防溢出 & SPA flex 容器收缩 --- */
/* flex 子元素默认 min-width:auto 阻止收缩，改为 0 允许内容适配视口 */
.Question-mainColumn,
.Topstory-mainColumn,
.SearchResult-main,
.SearchMain,
.Question-main {
    min-width: 0 !important;
}
/* 正文内容强制换行，防止 pre/code/长链接撑破容器 */
.RichContent,
.QuestionRichText,
.AnswerItem-content,
[class*="AnswerItem"] {
    overflow-wrap: break-word !important;
    word-wrap: break-word !important;
    min-width: 0 !important;
}
.RichContent pre,
.RichContent code,
.QuestionRichText pre,
.QuestionRichText code {
    white-space: pre-wrap !important;
    word-break: break-all !important;
    max-width: 100% !important;
}
.RichContent table,
.QuestionRichText table {
    display: block !important;
    max-width: 100% !important;
    overflow-x: auto !important;
}
/* 答案项本身也要允许收缩 */
.AnswerItem,
.ContentItem {
    min-width: 0 !important;
    max-width: 100% !important;
}
        @media not all and ${desktopQuery} {
            .Card.SearchResult-Card{
            margin-bottom:0!important;
            width:100%;
            }

            .Card.SearchResult-Card>.List-item,
            #SearchMain{
            width:100%!important;
            }
        }

        /* 内容列占据全部宽度 */
        .App-main,
        .AppHeader,
        .Topstory,
        .Topstory-mainColumnCard,
        div[data-za-detail-view-path-module],
        div[style="opacity: 1; transform: none;"],
.QuestionHeader-footer-inner,
        .Topstory-mainColumn,
        .Question-mainColumn,
        .SearchResult-main,
        .Question-main,
        .QuestionHeader-content {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
        }

        /* --- 隐藏无关元素 --- */
        /* 写回答/文章按钮 */
        .WriteArea, .WriteArea-btn,
        [class*="WriteArea"],
        /* 侧边栏 */
        .GlobalSideBar, .GlobalSideBar *,
        .Question-sideColumn, .Question-sideColumn *,
        [class*="SideBar"], [class*="Sidebar"],
        div[data-za-detail-view-path-module="RightSideBar"],
        /* 关注/收藏/喜欢/更多按钮 */
        button[aria-label="关注"], button[aria-label="收藏"],
        button[aria-label="喜欢"], button[aria-label="更多"],
        button[aria-label="分享"], button[aria-label="举报"],
        button[data-tooltip="解释这篇内容"],
        /* 问题页无关 */
        .GoodQuestionAction, .QuestionHeader-Comment,
        .QuestionHeader-side, .QuestionHeader-footer>*:not(.QuestionHeader-footer-inner),
        #root .QuestionHeader-footer button,
        /* 热榜无关 */
        .HotLanding-ListTitle, .HotLanding-contentItemCountWithoutSub,
        .HotLanding-contentItem:not(:last-child),
        /* 搜索页无关 */
        .SearchTabs, .SearchTabs-link,
        /* Link card 等 */
        [class*="OpenInApp"], [class*="open-in-app"],
        [class*="AppBanner"], [class*="app-banner"],
        [class*="DownloadApp"], [class*="download-app"],
        /* 底部推荐/广告 */
        [class*="RelatedCommodity"], [class*="Advert"],
        [class*="CardLink"], [class*="GoodsCard"],
        /* 运营位 */
        [class*="Operation"], [class*="Banner"], [class*="Promotion"] {
            display: none !important;
        }
        /* 保留点赞/评论/收藏等基本操作 */
        .ContentItem-action {
            display: inline-flex !important;
        }

        .ContentItem-action{
        margin-left:12px!important;
        }

        /* 搜索摘要和展开后的回答都可能把赞同、评论等包在第二层操作栏里。
           给同级的收起按钮留出空间，日期和操作项在窄屏按需换行。 */
        :is(.AnswerItem, .SearchMain) .ContentItem-actions {
            flex-wrap: wrap !important;
            align-items: center !important;
            height: auto !important;
            row-gap: 4px;
        }
        .ContentItem-actions > .ContentItem-actions.ContentItem-action {
            flex: 1 1 0% !important;
            width: auto !important;
            margin-inline: 0 !important;
        }
        .SearchMain .SearchItem-time { white-space: nowrap; }
        @media not all and ${desktopQuery} {
            .SearchMain .ContentItem-actions .ContentItem-action {
                margin-left: 0 !important;
            }
            .SearchMain .ContentItem-actions {
                gap: 4px;
            }
            .SearchMain .ContentItem-actions .VoteButton {
                padding-inline: 4px !important;
            }
        }

        #root a[data-draft-type="link-card"]{
        width:100%!important;
        }

        /* --- 修正作者信息勋章超出 body 的问题 --- */
        .AuthorInfo-badge,
        .AuthorInfo-content,
        .AuthorInfo {
            max-width: 100% !important;
            box-sizing: border-box !important;
            overflow: hidden !important; /* 防止内容溢出 */

        }

        .AuthorInfo-badge {
            display: inline-flex !important;
            align-items: center;
            white-space: nowrap; /* 强制不换行，配合 ellipsis 使用 */
            text-overflow: ellipsis; /* 超出部分显示省略号 */
        }

        /* 作者名、用户链接等 span 溢出修复 */
        .AuthorInfo-name,
        .UserLink,
        .UserLink-link,
        [class*="AuthorInfo"] span {
            display: inline-block !important;
            max-width: 100% !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            white-space: nowrap !important;
            vertical-align: middle !important;
        }

        /* 针对勋章内部文字的限制 */
        .AuthorInfo-badgeText {
            max-width: 200px !important; /* 限制勋章文字最大宽度，防止撑开 */
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            white-space: nowrap !important;
        }

        /* 确保父容器也具有响应式宽度 */
        .AuthorInfo-main {
            flex: 1 !important;
            min-width: 0 !important; /* 关键：允许 flex 子元素缩小至小于其内容宽度 */
        }

        @media not all and ${desktopQuery} {
            /* 搜索框修正 */
            #root div.Popover label.SearchBar-input,
            #root div.Popover > label.SearchBar-input {
                margin-left: 0px !important;
                width: 100% !important;
            }

            #root > div > div[class*="css-"] > header > div {
                margin-left: 0px !important;
            }

            /* --- 隐藏变动的 Placeholder --- */
            .SearchBar input::-webkit-input-placeholder,
            .SearchBar input::placeholder {
                color: transparent !important;
            }
        }

        /* --- 悬浮按钮样式 --- */
        #toggle-header-btn {
            position: fixed;
            top: calc(env(safe-area-inset-top, 0px) + 8px);
            right: calc(env(safe-area-inset-right, 0px) + 8px);
            width: 44px;
            height: 44px;
            background: #fff;
            color: #1772f6;
            border: 1px solid #e5eaf2;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            /* 低于诊断面板，避免挡住右上角关闭按钮。 */
            z-index: 2147483645;
            box-shadow: 0 4px 12px rgba(0,0,0,0.2);
            font-size: 18px;
            opacity: 0.2;
            transition: background-color 0.15s;
            user-select: none;
        }
        #toggle-header-btn svg {
            width: 22px;
            height: 22px !important;
            pointer-events: none;
        }
        html[data-zhihu-header-visible] #toggle-header-btn {
            background: #1772f6;
            color: #fff;
        }
        #zhihu-collapse-btn {
            position: fixed;
            right: calc(env(safe-area-inset-right, 0px) + 12px);
            bottom: calc(env(safe-area-inset-bottom, 0px) + 18px);
            padding: 10px 18px;
            border: 1px solid #dbe8ff;
            border-radius: 999px;
            background: #fff;
            color: #1772f6;
            box-shadow: 0 4px 16px rgba(23, 114, 246, 0.16);
            font-size: 14px;
            line-height: 22px;
            cursor: pointer;
            z-index: 100;
        }
        #zhihu-collapse-btn[hidden] { display: none !important; }

        #zhihu-answer-toc { display: none; }
        /* PC 保留原生顶栏。右侧给浮动按钮留 88px，先收窄左边距，再缩小正文。 */
        @media ${desktopQuery} {
            :root {
                --zhihu-reading-width: min(720px, 100% - 128px);
                --zhihu-reading-start: clamp(40px, 100% - var(--zhihu-reading-width) - 88px, 350px);
            }
            /* 展开后 body 的可滚动高度有时只有 2px，Chrome 会把第一轮滚动交给它。
               让文档直接接收滚轮，保留站点弹窗和评论打开时的滚动锁。 */
            html:not([data-zhihu-comments-open]):not(:has([aria-modal="true"], dialog[open]))
                > body:has(#root .AnswerItem) {
                overflow-y: visible !important;
            }
            /* 全部回答页和独立回答页的外框层数不同。只清理回答外层，不碰文章内部缩进。 */
            #root .App-main [data-zhihu-answer-layout="question"] { padding-inline: 0 !important; }
            /* 限制回答和专栏里的大图。手机长截图按视口高度缩放，原生点击看大图仍可用。 */
            #root :is(.AnswerItem .RichContent-inner, [data-zhihu-post="content"]) :is(figure img, img.zh-lightbox-thumb) {
                display: block;
                max-width: min(100%, 640px) !important;
                max-height: 72vh !important;
                object-fit: contain !important;
                margin-inline: auto !important;
            }
            [data-zhihu-native-toc] { display: none !important; }
            html:not([data-zhihu-comments-open]):not(:has([aria-modal="true"])) #zhihu-answer-toc:not([hidden]) {
                display: flex;
                flex-direction: column;
                position: fixed;
                z-index: 99;
                top: 82px;
                right: calc(100% - var(--zhihu-reading-start) + 28px);
                width: clamp(200px, var(--zhihu-reading-start) - 52px, 260px);
                max-height: calc(100vh - 106px);
                border: 1px solid #ebedf0;
                border-radius: 10px;
                background: white;
                box-shadow: 0 3px 14px #1212120a;
                overflow: hidden;
            }
            #zhihu-answer-toc button {
                display: block;
                width: 100%;
                padding: 7px 14px;
                text-align: left;
                color: #526070;
                background: transparent;
                font-family: inherit;
                font-size: 14px;
                line-height: 1.55;
                cursor: pointer;
                overflow-wrap: anywhere;
                border: none;
            }
            #zhihu-answer-toc button:hover, #zhihu-answer-toc [aria-current] {
                color: #056de8;
                background: #f1f6ff;
            }
            #zhihu-answer-toc > button { font-weight: 600; padding-block: 10px; }
            #zhihu-answer-toc > button[aria-expanded="true"]::after { content: '‹'; float: right; }
            #zhihu-answer-toc:has([aria-expanded="false"]) { width: auto !important; }
            #zhihu-answer-toc > div { overflow-y: auto; overscroll-behavior: contain; padding-bottom: 6px; }
            #zhihu-answer-toc > div[hidden] { display: none; }
            @media ${compactTocQuery} {
                #zhihu-answer-toc:not([hidden]) { left: 4px; right: auto !important; }
                #zhihu-answer-toc > button[aria-expanded="false"] { writing-mode: vertical-rl; padding: 9px 3px; }
            }
            html { scroll-padding-top: 68px; }
            #toggle-header-btn { display: none; }
            #root > div > div:has(> .LeanAppHeaderBar),
            header.AppHeader {
                inset-inline: 0 !important;
                width: 100% !important;
                min-width: 0 !important;
                max-width: none !important;
            }
            #root .TopstoryItem--advertCard { display: none !important; }
            /* 正文不重复缩进，列表间距只留在每条内容的外层。 */
            #root :is(.QuestionHeader-content, .QuestionHeader-main, .QuestionHeader-title,
                .QuestionHeader-topics, .QuestionRichText, .QuestionHeader .LabelContainer-wrapper,
                .ContentItem, .ContentItem-title, .RichContent, .ContentItem-actions) {
                padding-inline: 0 !important;
            }
            #root :is(.SearchMain, .Question-mainColumn, .ProfileMain) .List,
            #root .SearchMain .SearchResult-Card {
                padding: 0 !important;
            }
            #root .TopstoryItem,
            #root :is(.SearchMain, .Question-mainColumn, .ProfileMain) .List-item {
                padding: 12px 0 !important;
            }
            /* 仅搜索结果页去掉中间的分类。保留站点自身的标志链接、输入框和提交按钮。 */
            html[data-zhihu-search-page] header :is([role="tablist"], nav):not([data-zhihu-header-search-path], [data-zhihu-logo-path]),
            html[data-zhihu-search-page] [data-zhihu-header-search-path] >
                :not([data-zhihu-header-search-path], [data-zhihu-logo-path], .SearchBar) {
                display: none !important;
            }
            html[data-zhihu-search-page] [data-zhihu-header-search-path]:not(header) {
                display: flex !important;
                align-items: center;
                justify-content: space-between;
                transform: none !important;
                min-width: 0 !important;
                margin-inline: 0 !important;
                flex: 1 1 auto !important;
            }
            html[data-zhihu-search-page] [data-zhihu-header-search-path]:not([data-zhihu-logo-path]) {
                justify-content: flex-end;
                margin-left: auto !important;
            }
            html[data-zhihu-search-page] header .SearchBar {
                width: min(100%, 300px) !important;
                flex: 0 1 300px !important;
                min-width: 0 !important;
            }
            /* 收起放在正文右侧留白内，原生按钮仍在回答末尾。 */
            #zhihu-collapse-btn {
                left: calc(var(--zhihu-reading-start) + var(--zhihu-reading-width) + 12px);
                right: auto;
                bottom: 18vh;
                width: 56px;
                padding: 6px 0;
                border-radius: 4px;
                font-size: 14px;
                white-space: nowrap;
                box-shadow: 0 1px 3px #00366e26;
            }
            #zhihu-collapse-btn,
            #root .ContentItem-actions .ContentItem-rightButton:not(.ContentItem-expandButton) {
                background: #e5efff !important;
                border: 1px solid transparent !important;
                color: #0066ff !important;
            }
            #zhihu-collapse-btn:is(:hover, :focus-visible),
            #root .ContentItem-actions .ContentItem-rightButton:not(.ContentItem-expandButton):hover {
                background: #0066ff !important;
                color: white !important;
            }
        }
    `;

    // 2. 桌面保留站点 Header。移动端仍用浮动按钮开关搜索。
    const desktopScreen = window.matchMedia(desktopQuery);
    const headerSelector = 'header.LeanAppHeaderBar, header.AppHeader, header[role="banner"]';
    function applyHeaderDisplay() {
        const desktop = desktopScreen.matches;
        const searchPage = location.pathname === '/search';
        document.documentElement.toggleAttribute('data-zhihu-search-page', searchPage);
        document.documentElement.toggleAttribute('data-zhihu-header-visible', desktop || !isHeaderHidden);
        btn.setAttribute('aria-expanded', String(!isHeaderHidden));
        btn.setAttribute('aria-label', isHeaderHidden ? '打开搜索' : '收起搜索');
        if (desktop && !searchPage) return;
        const header = document.querySelector(headerSelector);
        if (!header) return;
        const searchBar = header.querySelector('.SearchBar');
        if (!searchBar) return;
        for (let node = searchBar.parentElement; node && header.contains(node); node = node.parentElement) {
            node.setAttribute('data-zhihu-header-search-path', '');
        }
        if (desktop) {
            const logo = header.querySelector('svg[viewBox="0 0 64 30"]')
                || header.querySelector('a[href="/"], a[href="https://www.zhihu.com/"], a[href="https://www.zhihu.com"]');
            for (let node = logo; node && header.contains(node); node = node.parentElement) {
                node.setAttribute('data-zhihu-logo-path', '');
            }
        }
    }
    desktopScreen.addEventListener('change', applyHeaderDisplay);

    // 新版评论编辑器、头像和发布工具栏不再具有稳定的容器类名。
    // 用编辑器提示定位，隐藏最小的完整编辑区，不触碰搜索或 AI 追问输入。
    function hideCommentComposers() {
        const candidates = document.querySelectorAll(
            '.InputLike.Editable, .CommentEditor, .CommentEditorV2, .CommentInput, '
            + 'textarea[placeholder*="评论"], textarea[placeholder*="回复"], '
            + 'input[placeholder*="评论"], input[placeholder*="回复"], [data-placeholder*="评论"], [data-placeholder*="回复"]'
        );
        for (const editor of candidates) {
            if (editor.closest('[data-zhihu-comment-composer], .SearchBar')) continue;
            const hint = editor.getAttribute('placeholder') || editor.getAttribute('data-placeholder')
                || editor.querySelector('.public-DraftEditorPlaceholder-inner')?.textContent
                || editor.textContent;
            const known = editor.matches('.CommentEditor, .CommentEditorV2, .CommentInput');
            if (!known && !/理性发言|友善互动|评论|^回复(?:\s|：|:)/.test((hint || '').trim())) continue;
            let composer = editor;
            for (let parent = editor.parentElement, depth = 0; parent && depth < 5; parent = parent.parentElement, depth++) {
                if (parent.matches('body, #root, main, article, .AnswerItem, .RichContent')
                    || parent.querySelector('.CommentContent, .CommentItem')) break;
                const submit = [...parent.querySelectorAll('button')].filter(button =>
                    /^(发布|发送|发表评论|评论)$/.test(button.textContent.trim())
                );
                if (submit.length) {
                    submit.forEach(button => { button.disabled = true; });
                    composer = parent;
                    break;
                }
                // 折叠输入框常与头像一起放在一个小容器内，没有发布按钮。
                if (parent.children.length <= 3 && parent.querySelector(':scope > .Avatar')) composer = parent;
            }
            const row = composer.parentElement;
            if (row && row.children.length <= 3 && row.querySelector(':scope > .Avatar')
                && !row.querySelector('.CommentContent, .CommentItem')) composer = row;
            composer.setAttribute('data-zhihu-comment-composer', '');
            if (composer.contains(document.activeElement)) document.activeElement.blur();
        }
    }

    // 退场动画可能只改样式，或者在后台移除评论正文后留下外壳。
    function syncCommentLock() {
        let open = false;
        for (const overlay of document.querySelectorAll('[data-zhihu-comment-overlay]')) {
            const content = overlay.querySelector('.Modal-content');
            if (!content) {
                overlay.removeAttribute('data-zhihu-comment-overlay');
                overlay.removeAttribute('data-zhihu-comment-inactive');
                continue;
            }
            const style = getComputedStyle(overlay);
            const inactive = !!overlay.closest('[hidden], [inert], [aria-hidden="true"]')
                || style.visibility === 'hidden' || style.opacity === '0'
                || !content.getClientRects().length;
            overlay.toggleAttribute('data-zhihu-comment-inactive', inactive);
            if (!inactive) open = true;
        }
        document.documentElement.toggleAttribute('data-zhihu-comments-open', open);
    }

    // 评论弹层外壳使用动态 hash；从稳定的评论正文和 Modal-content 定位。
    function fullscreenComments() {
        for (const content of document.querySelectorAll('.Modal-content')) {
            if (!content.querySelector('.CommentContent, .CommentItem, .CommentsV2')) continue;
            let overlay = content.parentElement;
            for (let depth = 0; overlay && depth < 5; depth++, overlay = overlay.parentElement) {
                if (getComputedStyle(overlay).position === 'fixed') break;
            }
            if (!overlay || getComputedStyle(overlay).position !== 'fixed') continue;
            // 弹层打开前可能被通用扫描按旧视口宽度收窄；全屏接管后恢复这些声明。
            for (const el of overflowStyles.keys()) {
                if (overlay.contains(el)) restoreOverflowStyle(el);
            }
            overlay.setAttribute('data-zhihu-comment-overlay', '');
            let shell = content;
            while (shell.parentElement && shell.parentElement !== overlay) shell = shell.parentElement;
            shell.setAttribute('data-zhihu-comment-shell', '');
            for (let el = content; el && el !== shell; el = el.parentElement) {
                el.setAttribute('data-zhihu-comment-fill', '');
            }
            for (const panel of content.children) {
                panel.setAttribute('data-zhihu-comment-fill', '');
                // 不修改 display，保留知乎主评论/回复面板的原生切换。
                for (const child of panel.children) {
                    if (child.querySelector('.CommentContent, .CommentItem')
                        && /auto|scroll/.test(getComputedStyle(child).overflowY)) {
                        child.setAttribute('data-zhihu-comment-scroll', '');
                    } else if (child === panel.firstElementChild) {
                        child.setAttribute('data-zhihu-comment-heading', '');
                    }
                }
            }
            const close = [...shell.children].find(el => el.tagName === 'BUTTON');
            if (close) {
                close.setAttribute('data-zhihu-comment-close', '');
                if (!close.getAttribute('aria-label')) close.setAttribute('aria-label', '关闭评论');
            }
        }
        syncCommentLock();
    }
    for (const event of ['transitionend', 'animationend']) {
        document.addEventListener(event, e => {
            if (e.target.matches?.('[data-zhihu-comment-overlay], [data-zhihu-comment-shell]')) syncCommentLock();
        });
    }

    // 新版搜索侧栏只有 hash class；以稳定的热搜卡片定位其直接布局列。
    function adaptSearchLayout() {
        if (location.pathname !== '/search') return;
        // 返回浮层与搜索容器的外层并列，类名随构建变化。仅识别独立的固定箭头。
        const wrapper = document.querySelector('.Search-container')?.parentElement;
        for (const sibling of wrapper?.parentElement?.children || []) {
            if (sibling === wrapper || sibling.hasAttribute('data-zhihu-search-back')) continue;
            const button = sibling.querySelector(':scope > button');
            if (button?.textContent.trim() === '←' && getComputedStyle(sibling).position === 'fixed') {
                sibling.setAttribute('data-zhihu-search-back', '');
            }
        }
        for (const card of document.querySelectorAll('.Search-container .HotSearchCard')) {
            let column = card;
            while (column.parentElement && !column.parentElement.matches('.Search-container')) {
                column = column.parentElement;
            }
            if (column.parentElement?.matches('.Search-container') && column.previousElementSibling) {
                column.setAttribute('data-zhihu-search-sidebar', '');
            }
        }
    }

    // 专栏的栏位可能只有动态类名。只检查标题和正文的共同外框旁边的侧栏，
    // 不触碰正文内嵌的作者卡、引用或标题下的关注按钮。
    let postNodes = new Map();
    function stabilizePostLayout(root) {
        const next = new Map();
        const content = root?.querySelector('.Post-RichText')
            || root?.querySelector('.Post-RichTextContainer .RichText, article .RichText.ztext, main .RichText.ztext')
            || root?.querySelector('.Post-RichTextContainer, .RichText.ztext:has(> p)');
        const title = root?.querySelector('.Post-Title, article h1, main h1') || root?.querySelector('h1');
        if (content && title) {
            for (const seed of [content, title]) {
                for (let el = seed; el && el !== root && !next.has(el); el = el.parentElement) {
                    next.set(el, el === content ? 'content' : 'path');
                }
            }
            let reader = title.parentElement;
            while (reader && reader !== root && !reader.contains(content)) reader = reader.parentElement;
            if (reader && reader !== root) next.set(reader, 'reader');
            for (let el = reader; el && el !== root; el = el.parentElement) {
                const side = el.nextElementSibling;
                if (!side || !side.matches('aside, div, section') || side.matches('[role="dialog"]')) continue;
                if (side.matches('.Post-Sidebar, .Post-SideColumn, .AuthorCard, .HotSearchCard')
                    || side.querySelector('.AuthorCard, .HotSearchCard')
                    || /^(关于作者|大家都在搜)/.test(side.textContent.trimStart())) {
                    next.set(side, 'sidebar');
                }
            }
        }
        for (const el of postNodes.keys()) {
            if (!next.has(el)) el.removeAttribute('data-zhihu-post');
        }
        for (const [el, role] of next) {
            if (el.getAttribute('data-zhihu-post') !== role) el.setAttribute('data-zhihu-post', role);
        }
        postNodes = next;
    }

    // 沿正文祖先链在首次绘制前建立约束，无需读取布局。
    function stabilizeAnswerLayout() {
        if (location.hostname === 'zhuanlan.zhihu.com' && /^\/p\/\d+\/?$/.test(location.pathname)) {
            stabilizePostLayout(document.getElementById('root'));
            return;
        }
        if (postNodes.size) stabilizePostLayout(null);
        const search = location.pathname === '/search';
        if (!search && !location.pathname.startsWith('/question/')) return;
        const seen = new Set();
        const seeds = document.querySelectorAll(search ? '.SearchMain, .SearchMain .SearchResult-Card' : '.AnswerItem, .QuestionHeader');
        for (const seed of [...seeds].slice(0, 8)) {
            if (seed.closest('.Modal-content, [role="dialog"]')) continue;
            for (let el = seed, depth = 0; el && el.id !== 'root' && depth < 16; el = el.parentElement, depth++) {
                if (seen.has(el)) break;
                seen.add(el);
                if (!el.matches('div, section, main, article')) continue;
                if (!el.hasAttribute('data-zhihu-answer-layout')) {
                    restoreOverflowStyle(el);
                    el.setAttribute('data-zhihu-answer-layout', search ? 'search' : 'question');
                }
            }
        }
    }

    // 每轮只测一次正文列。宽屏上的定宽容器可能超出正文，但仍在视口内。
    function layoutBounds() {
        const width = document.documentElement.clientWidth || window.innerWidth;
        const viewport = { left: 0, right: width, width };
        const root = document.getElementById('root');
        const column = root?.getBoundingClientRect();
        if (!column?.width || column.width >= width) return () => viewport;
        // PC 顶栏固定在视口两端，不受正文列宽限制。
        const header = desktopScreen.matches && root.querySelector(headerSelector);
        return el => root.contains(el) && !(header && header.contains(el)) && !el.closest('[role="dialog"], [data-zhihu-comment-overlay]')
            ? column : viewport;
    }

    // 3b. 修复无法用稳定选择器命中的 CSS-in-JS 定宽容器。
    const fixOverflowingContainers = () => {
        adaptSearchLayout();
        // 移出阅读列后恢复站点原样式。缩放期间始终保留百分比约束。
        for (const [el, original] of overflowStyles) {
            if (el.parentElement !== original.parent) restoreOverflowStyle(el);
        }
        const boundsFor = layoutBounds();
        const toFix = [];
        // 只看块级/弹性容器（忽略 inline/span/button 等内联元素，它们 follow 父宽度）
        for (const el of document.querySelectorAll('div, section, header, main, nav, article, footer, table, ul, ol')) {
            if (el.closest('#zhihu-diag-panel, #toggle-header-btn, [data-zhihu-comment-overlay]')) continue;
            const r = el.getBoundingClientRect();
            // 跳过不可见、太小、已正确约束的元素
            if (r.width < 200) continue;
            if (r.height < 5) continue; // 空容器不管
            const bounds = boundsFor(el);
            const overflow = Math.max(r.right - bounds.right, r.width - bounds.width);
            if (overflow < 20 && r.width <= bounds.width + 1) continue;
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden' || s.position === 'fixed') continue;
            let depth = 0;
            for (let parent = el.parentElement; parent; parent = parent.parentElement) depth++;
            toFix.push({ el, overflow, depth, bounds });
        }
        // 按溢出量从大到小排列，先修外层再修内层（避免修完外层后内层自动正确）
        toFix.sort((a, b) => a.depth - b.depth || b.overflow - a.overflow);
        // 每轮最多修 15 个。小偏移仍容忍 20px，整块超过列宽的容器则直接收窄。
        const fixed = [];
        for (const item of toFix) {
            if (fixed.length >= 15) break;
            // 外层修复后，重新测量内层，避免用旧坐标重复压缩。
            const rect = item.el.getBoundingClientRect();
            const { left, right, width } = item.bounds;
            const available = right - Math.max(left, rect.left);
            if (available < 100 || (rect.right - right < 20 && rect.width <= width + 1)) continue;
            if (!overflowStyles.has(item.el)) {
                overflowStyles.set(item.el, {
                    parent: item.el.parentElement,
                    properties: overflowProperties.map(name => ({
                        name, value: item.el.style.getPropertyValue(name),
                        priority: item.el.style.getPropertyPriority(name),
                    })),
                });
            }
            // 不锁定本轮测得的像素宽度。保留元素原有 width，父容器变窄时当帧收缩。
            item.el.style.setProperty('max-width', '100%', 'important');
            item.el.style.setProperty('min-width', '0', 'important');
            item.el.style.setProperty('margin-left', '0', 'important');
            item.el.style.setProperty('margin-right', '0', 'important');
            const cls = typeof item.el.className === 'string' ? item.el.className.trim().split(/\s+/).slice(0, 3).join(' ') : '';
            fixed.push((item.el.tagName + (cls ? '.' + cls : '') + ' +' + item.overflow + 'px'));
        }
        if (fixed.length > 0) {
            console.log('[知乎适配] JS 修复 ' + fixed.length + ' 个溢出容器: ' + fixed.join(', '));
        }
    };

    const overflowProperties = ['max-width', 'min-width', 'margin-left', 'margin-right'];
    const overflowStyles = new Map();
    function restoreOverflowStyle(el) {
        const original = overflowStyles.get(el);
        if (!original) return;
        for (const {name, value, priority} of original.properties) {
            if (value) el.style.setProperty(name, value, priority);
            else el.style.removeProperty(name);
        }
        overflowStyles.delete(el);
    }
    let overflowTimer;
    const scheduleOverflowFix = (delay = 180) => {
        // 合并同一批渲染请求，持续更新时也能按时执行，避免不断重启定时器。
        if (overflowTimer) return;
        overflowTimer = setTimeout(() => {
            overflowTimer = undefined;
            fixOverflowingContainers();
        }, delay);
    };
    // 已适配的容器由 CSS 跟随视口，延迟扫描只负责发现新溢出的容器。
    let layoutWidth = document.documentElement.clientWidth;
    function checkLayoutWidth() {
        const width = document.documentElement.clientWidth;
        if (!width || layoutWidth === width) return;
        layoutWidth = width;
        scheduleOverflowFix();
    }
    window.addEventListener('resize', checkLayoutWidth);

    // 3c. 强制 viewport meta：让布局视口 = 设备宽度，配合 CSS 的 width:100%
    //    （SPA 切换或桌面版模板可能没有/替换此 meta，需要持续兜底）
    const VIEWPORT_CONTENT = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover';
    const enforceViewport = () => {
        // 解析器可能在脚本创建 viewport 后再写入一条桌面宽度声明。
        const viewports = [...document.querySelectorAll('meta[name="viewport"]')];
        if (!viewports.length) {
            const vp = document.createElement('meta');
            vp.name = 'viewport';
            (document.head || document.documentElement).appendChild(vp);
            viewports.push(vp);
        }
        for (const vp of viewports) {
            if (vp.content !== VIEWPORT_CONTENT) vp.content = VIEWPORT_CONTENT;
            if (document.head && vp.parentElement !== document.head) document.head.appendChild(vp);
        }
        // Safari 可用网页主题色为浏览器界面着色；同时覆盖知乎已有的深色主题色。
        let themes = document.querySelectorAll('meta[name="theme-color"]');
        if (!themes.length) {
            const theme = document.createElement('meta');
            theme.name = 'theme-color';
            theme.content = '#ffffff';
            (document.head || document.documentElement).appendChild(theme);
        } else {
            for (const theme of themes) {
                if (theme.content !== '#ffffff') theme.content = '#ffffff';
                if (document.head && theme.parentElement !== document.head) document.head.appendChild(theme);
            }
        }
    };

    // 3d. 注入 CSS（强制覆盖，应对 SPA 切换时 <head> 被替换）
    let layoutStyle;
    const injectCss = () => {
        // 先移除旧的（可能已被 SPA 清理但残留）
        const old = document.getElementById('custom-layout-css');
        if (old) old.remove();

        const style = document.createElement('style');
        style.id = 'custom-layout-css';
        style.textContent = baseCss;
        (document.head || document.documentElement).appendChild(style);
        layoutStyle = style;
        enforceViewport();
        // CSS-in-JS 渲染可能晚于注入，延迟 300ms 后 JS 修复一次
        scheduleOverflowFix();
    };

    // 4. 移动搜索与浮动收起按钮
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'toggle-header-btn';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg>';
    const collapseBtn = document.createElement('button');
    collapseBtn.id = 'zhihu-collapse-btn';
    collapseBtn.type = 'button';
    collapseBtn.textContent = '收起 ↑';
    collapseBtn.setAttribute('aria-label', '收起当前答案');
    collapseBtn.hidden = true;
    let activeCollapse, scrollFrame, lastScrollY = window.scrollY, scrollingUp = false;
    let suppressCollapse = false;
    // 原生收起会自动跳回答案开头，这次程序滚动不应再次显示浮动按钮。
    const resumeCollapse = () => { suppressCollapse = false; };
    window.addEventListener('wheel', resumeCollapse, {passive: true});
    window.addEventListener('touchstart', resumeCollapse, {passive: true});
    window.addEventListener('pointerdown', resumeCollapse, {passive: true});
    window.addEventListener('keydown', event => {
        if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(event.key)) resumeCollapse();
    });
    // 目录独立于每条回答的滚动容器，切换回答时只替换章节列表。
    const toc = document.createElement('nav');
    toc.id = 'zhihu-answer-toc';
    toc.hidden = true;
    toc.setAttribute('aria-label', '当前回答目录');
    const tocToggle = document.createElement('button');
    tocToggle.type = 'button';
    tocToggle.textContent = '目录';
    const tocList = document.createElement('div');
    toc.append(tocToggle, tocList);
    const compactToc = window.matchMedia(compactTocQuery);
    const foldedTocs = new WeakSet();
    let tocCards = [], tocBody, tocHeadings = [], currentChapter, compactOpen = false;
    function syncTocToggle() {
        const open = compactToc.matches ? compactOpen : !foldedTocs.has(tocBody);
        tocToggle.setAttribute('aria-expanded', String(open));
        tocToggle.title = open ? '收起目录' : '展开目录';
        tocList.hidden = !open;
    }
    tocToggle.onclick = () => {
        if (compactToc.matches) compactOpen = !compactOpen;
        else if (foldedTocs.has(tocBody)) foldedTocs.delete(tocBody);
        else foldedTocs.add(tocBody);
        syncTocToggle();
        updateToc();
    };
    compactToc.addEventListener('change', () => { compactOpen = false; syncTocToggle(); });
    function refreshTocCards() {
        tocCards = [];
        if (!desktopScreen.matches || !location.pathname.startsWith('/question/')) return;
        for (const body of document.querySelectorAll('#root .AnswerItem .RichContent-inner')) {
            if (body.closest('.is-collapsed, [role="dialog"], .Modal-content')) continue;
            const text = body.querySelector('.RichText') || body;
            let headings = [...text.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => h.textContent.trim());
            // 部分作者用独占一段的加粗序号代替标题。忽略段首强调和正文内的数字。
            if (!headings.length) {
                headings = [...text.querySelectorAll('p > strong:only-child, p > b:only-child')]
                    .filter(h => /^[一二三四五六七八九十]+[、，.]/.test(h.textContent.trim())
                        && h.parentElement.textContent.trim() === h.textContent.trim());
                if (headings.length < 2) headings = [];
            }
            tocCards.push({body, headings});
            if (!headings.length) continue;
            // 仅替换正文旁独立的原生目录控件，保留作者写在文章里的“目录”。
            for (let el = text; el && !el.matches('.AnswerItem'); el = el.parentElement) {
                const sibling = el.previousElementSibling;
                if (sibling?.matches('div,nav,aside,button') && sibling.textContent.trim() === '目录') {
                    sibling.setAttribute('data-zhihu-native-toc', '');
                    break;
                }
            }
        }
    }
    function updateToc() {
        if (!tocCards.length) {
            toc.hidden = true;
            tocBody = currentChapter = undefined;
            tocHeadings = [];
            return;
        }
        let selected, best = 0;
        for (const card of tocCards) {
            if (!card.body.isConnected || card.body.closest('.is-collapsed')) continue;
            const r = card.body.getBoundingClientRect();
            const visible = Math.min(innerHeight, r.bottom) - Math.max(68, r.top);
            if (visible > best) { selected = card; best = visible; }
        }
        toc.hidden = !selected?.headings.length;
        if (toc.hidden) {
            compactOpen = false;
            syncTocToggle();
            return;
        }
        const {body, headings} = selected;
        if (body !== tocBody || headings.length !== tocHeadings.length || headings.some((h,i) => h !== tocHeadings[i])) {
            tocBody = body;
            tocHeadings = headings;
            compactOpen = false;
            currentChapter = undefined;
            tocList.replaceChildren(...headings.map(heading => {
                const link = document.createElement('button');
                link.type = 'button';
                link.textContent = heading.textContent.trim();
                if (heading.matches('h3,h4,h5,h6')) link.style.paddingLeft = '26px';
                link.onclick = () => {
                    if (compactToc.matches) { compactOpen = false; syncTocToggle(); }
                    heading.scrollIntoView({block:'start'});
                };
                return link;
            }));
            syncTocToggle();
        }
        if (tocList.hidden) return;
        let index = 0, end = headings.length;
        while (index + 1 < end) {
            const mid = Math.floor((index + end) / 2);
            if (headings[mid].getBoundingClientRect().top <= 100) index = mid;
            else end = mid;
        }
        const next = tocList.children[index];
        if (currentChapter === next) return;
        currentChapter?.removeAttribute('aria-current');
        currentChapter = next;
        next.setAttribute('aria-current', 'location');
        const box = next.getBoundingClientRect(), list = tocList.getBoundingClientRect();
        if (box.top < list.top || box.bottom > list.bottom) tocList.scrollTop += box.top - list.top;
    }
    // 首页、搜索和问题页都使用原生收起动作。只在内容变化时查找按钮，滚动时复用。
    let desktopFolds = [];
    function refreshCollapseTargets() {
        refreshTocCards();
        desktopFolds = desktopScreen.matches
            ? [...document.querySelectorAll('#root .RichContent:not(.is-collapsed) button.ContentItem-rightButton:not(.ContentItem-expandButton)')]
                // 知乎在箭头图标前插入零宽空格。不要把“收起评论”当作收起答案。
                .filter(button => /^收起(?:全文|回答)?$/.test(button.textContent.replace(/[\s\u200b]/g, ''))
                    && !button.closest('.Modal-content, [role="dialog"]'))
            : [];
        updateFloatingCollapse();
    }
    function desktopCollapseTarget() {
        let target, mostVisible = 0;
        const top = 58;
        for (const button of desktopFolds) {
            if (!button.isConnected || button.disabled || button.closest('.is-collapsed')) continue;
            const card = button.closest('.ContentItem, .AnswerItem') || button.closest('.RichContent');
            if (!card) continue;
            const rect = card.getBoundingClientRect();
            const visible = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, top);
            if (visible <= mostVisible) continue;
            const native = button.getBoundingClientRect();
            if (!native.height) continue;
            target = native.bottom > window.innerHeight ? button : undefined;
            mostVisible = visible;
        }
        return target;
    }
    function updateFloatingCollapse() {
        updateToc();
        activeCollapse = undefined;
        const commentsOpen = document.documentElement.hasAttribute('data-zhihu-comments-open');
        const profileAnswers = /^\/people\/[^/]+\/answers\/?$/.test(location.pathname);
        if (desktopScreen.matches && !commentsOpen) {
            activeCollapse = desktopCollapseTarget();
        } else if (scrollingUp && !suppressCollapse && !commentsOpen
            && (profileAnswers || location.pathname === '/search' || location.pathname.startsWith('/question/'))) {
            const line = window.innerHeight * 0.35;
            const scope = profileAnswers ? document.querySelector('.ProfileMain .Profile-answers')
                : location.pathname === '/search' ? document.querySelector('.SearchMain') : document;
            const hits = scope?.querySelectorAll('.AnswerItem .RichContent:not(.is-collapsed)') || [];
            for (const content of [...hits].slice(0, 15)) {
                const rect = content.getBoundingClientRect();
                if (rect.top >= line || rect.bottom <= line) continue;
                activeCollapse = [...content.querySelectorAll('button.ContentItem-rightButton')]
                    .find(button => button.textContent.includes('收起'));
                if (activeCollapse) break;
            }
        }
        collapseBtn.hidden = !activeCollapse;
    }
    // 有些版本展开时只切换 class，没有插入新节点。
    document.addEventListener('click', event => {
        if (desktopScreen.matches && event.target.closest?.('.ContentItem-more, .ContentItem-expandButton, .ContentItem-rightButton')) {
            requestAnimationFrame(refreshCollapseTargets);
        }
    }, true);
    desktopScreen.addEventListener('change', refreshCollapseTargets);
    window.addEventListener('resize', () => {
        if (desktopScreen.matches) updateFloatingCollapse();
    });
    // Safari 回退时可能先显示空列表，浏览器此时只能恢复到顶部。
    // 只在当前文档内记住最近的滚动位置，不改站点 history 或浏览器的滚动恢复模式。
    const mobilePositions = new Map();
    const entryKey = () => window.navigation?.currentEntry?.key || location.pathname + location.search;
    let pendingReturn, returnTimer, headerEntry;
    function rememberMobilePosition() {
        if (desktopScreen.matches || pendingReturn || document.hidden
            || document.documentElement.hasAttribute('data-zhihu-comments-open')) return;
        const key = entryKey();
        if (!isHeaderHidden && key === headerEntry) return;
        mobilePositions.delete(key);
        mobilePositions.set(key, Math.max(0, window.scrollY));
        if (mobilePositions.size > 16) mobilePositions.delete(mobilePositions.keys().next().value);
    }
    function cancelReturn() {
        if (!pendingReturn) return;
        clearTimeout(returnTimer);
        pendingReturn = undefined;
    }
    function restoreMobilePosition() {
        if (!pendingReturn) return;
        const {key, y, closingHeader, target} = pendingReturn;
        if (desktopScreen.matches || entryKey() !== key || document.hidden
            || document.querySelector('html[data-zhihu-comments-open], [aria-modal="true"], dialog[open]')) {
            return cancelReturn();
        }
        // 旧详情有时会保留几帧，不能在它上面消耗掉列表的恢复请求。
        if (target && !document.querySelector(target)) return;
        const scroller = document.scrollingElement;
        if (!scroller || scroller.scrollHeight - scroller.clientHeight < y) return;
        // 站点或浏览器已恢复阅读位置时优先沿用。关闭搜索栏时去掉它带来的位移。
        if (window.scrollY <= 1 || closingHeader) window.scrollTo({top:y, behavior:'instant'});
        cancelReturn();
    }
    window.addEventListener('popstate', () => {
        cancelReturn();
        if (desktopScreen.matches || location.hash || document.hidden
            || document.documentElement.hasAttribute('data-zhihu-comments-open')) return;
        clearTimeout(clickTimer);
        const closingHeader = !isHeaderHidden;
        isHeaderHidden = true;
        applyHeaderDisplay();
        const key = entryKey();
        const y = mobilePositions.get(key);
        if (y > 0) {
            const path = location.pathname;
            const target = path === '/search' ? '.SearchMain .SearchResult-Card'
                : path.startsWith('/people/') ? '.ProfileMain'
                : /^\/question\/\d+\/?$/.test(path) ? '.Question-mainColumn .List'
                : ['/', '/follow', '/hot'].includes(path) ? '.Topstory-mainColumn' : null;
            pendingReturn = {key, y, closingHeader, target};
            returnTimer = setTimeout(cancelReturn, 3000);
        }
        requestAnimationFrame(() => {
            if (!suspended && key === entryKey()) init();
        });
    });
    for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown']) {
        window.addEventListener(event, cancelReturn, {capture:true, passive:true});
    }
    window.addEventListener('scroll', () => {
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
            scrollFrame = undefined;
            const delta = window.scrollY - lastScrollY;
            lastScrollY = window.scrollY;
            rememberMobilePosition();
            if (!desktopScreen.matches && Math.abs(delta) < 4) return;
            scrollingUp = delta < 0;
            updateFloatingCollapse();
        });
    }, {passive: true});
    collapseBtn.addEventListener('click', () => {
        const target = activeCollapse;
        scrollingUp = false;
        suppressCollapse = true;
        collapseBtn.hidden = true;
        if (target?.isConnected) target.click();
        activeCollapse = undefined;
    });
    let clickTimer;

    btn.addEventListener('click', (e) => {
        e.preventDefault();
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => {
            if (isHeaderHidden) {
                rememberMobilePosition();
                headerEntry = entryKey();
            }
            isHeaderHidden = !isHeaderHidden;
            applyHeaderDisplay();
            if (!isHeaderHidden) document.querySelector('.SearchBar input')?.focus();
            scheduleOverflowFix();
        }, 300);
    });

    // 真机诊断：双击悬浮按钮，直接在当前页面显示诊断面板（无需外接 Mac/Safari）
    btn.addEventListener('dblclick', (e) => {
        e.preventDefault();
        clearTimeout(clickTimer);
        showDiagnosticPanel();
    });

    // 初始化执行
    injectCss();

    function hasLayoutStyle() {
        return layoutStyle?.isConnected && layoutStyle.sheet && !layoutStyle.sheet.disabled
            && layoutStyle.firstChild?.length === baseCss.length && layoutStyle.sheet.cssRules.length > 0;
    }

    function maintainPage() {
        if (!document.body) return;
        if (!hasLayoutStyle()) injectCss();
        else enforceViewport();
        for (const button of [btn, collapseBtn, toc]) {
            if (document.body.contains(button)) continue;
            // 页面快照可能只恢复了 DOM 副本，重新挂上带原监听器的按钮。
            document.getElementById(button.id)?.remove();
            document.body.appendChild(button);
        }
        applyHeaderDisplay();
        hideCommentComposers();
        fullscreenComments();
        restoreMobilePosition();
        refreshCollapseTargets();
        for (const el of overflowStyles.keys()) {
            if (!el.isConnected) restoreOverflowStyle(el);
        }
        scheduleOverflowFix();
    }
    const init = () => {
        stabilizeAnswerLayout();
        maintainPage();
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    // 回放只采样正文和操作栏的布局路径，不序列化网页、正文、链接或任意属性。
    function captureReadingLayout() {
        const search = location.pathname === '/search';
        if (!search && !/^\/question\/\d+\/answer\/\d+\/?$/.test(location.pathname)) return;
        const root = document.getElementById('root');
        const scope = search ? root?.querySelector('.SearchMain') : root;
        if (!scope || document.querySelector('.SignFlowHomepage')) return;
        const paths = new Set();
        const include = el => {
            for (; el && el !== root; el = el.parentElement) paths.add(el);
        };
        let count = 0;
        for (const body of scope.querySelectorAll('.AnswerItem .RichContent-inner')) {
            if (body.closest('[role="dialog"], .Modal-content') || !body.offsetHeight
                || (!body.textContent.trim() && !body.querySelector('img, video'))) continue;
            include(body);
            const card = body.closest('.AnswerItem');
            for (const el of card.querySelectorAll('.ContentItem-title, .ContentItem-actions, .ContentItem-actions button, .SearchItem-time')) {
                if (el.offsetHeight) include(el);
            }
            for (const el of [...body.querySelectorAll('p, pre, figure, table')].slice(0, 6)) include(el);
            if (++count === (search ? 3 : 1)) break;
        }
        if (!count) return;
        if (!search) {
            include(root.querySelector('.QuestionHeader-title, main h1'));
            for (const button of root.querySelectorAll('main .QuestionButtonGroup-invite, main .ShareMenu:not(.ContentItem *)')) {
                for (const action of button.parentElement.children) include(action);
            }
        }
        if (paths.size > 300) return;
        const classes = new Set(('App-main QuestionHeader QuestionHeader-content QuestionHeader-main QuestionHeader-title '
            + 'Question-main Question-mainColumn Search-container SearchMain SearchResult-Card List List-item Card '
            + 'ContentItem AnswerItem ContentItem-title RichContent RichContent-inner RichText is-collapsed QuestionButtonGroup-invite ShareMenu '
            + 'ContentItem-actions RichContent-actions ContentItem-action ContentItem-rightButton VoteButton VoteButton--down SearchItem-time').split(' '));
        const elements = [...paths].sort((a,b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
        const boxes = elements.map(el => {
            const rect = el.getBoundingClientRect();
            return [Math.round(rect.left), Math.round(rect.width)];
        });
        const sample = {format: 'zhihu-layout-1', page: search ? 'search' : 'detail',
            viewport: document.documentElement.clientWidth, nodes: []};
        const css = document.getElementById('custom-layout-css');
        // 在同一任务中读取站点自身的宽度声明，避免把适配结果当作回放输入。
        const saved = [];
        const disabled = css.disabled;
        try {
            css.disabled = true;
            for (const el of elements) {
                if (!overflowStyles.has(el)) continue;
                saved.push([el, el.style.cssText, overflowStyles.get(el)]);
                restoreOverflowStyle(el);
            }
            for (const [i, el] of elements.entries()) {
                const s = getComputedStyle(el);
                const typed = el.computedStyleMap?.();
                const style = {};
                for (const key of ['width','min-width','max-width','padding-left','padding-right','margin-left','margin-right',
                    'flex-basis','flex-grow','flex-shrink','column-gap','font-size']) {
                    const value = typed?.get(key)?.toString() ?? s.getPropertyValue(key);
                    if (/^(?:auto|none|normal|-?\d+(?:\.\d+)?(?:px|%)?)$/.test(value)) style[key] = value;
                }
                for (const key of ['display','box-sizing','flex-direction','flex-wrap','position','white-space','overflow-x']) {
                    const value = s.getPropertyValue(key);
                    if (/^[a-z-]+$/.test(value)) style[key] = value;
                }
                sample.nodes.push({parent: elements.indexOf(el.parentElement),
                    tag: /^(DIV|SECTION|MAIN|ARTICLE|H1|H2|P|SPAN|BUTTON|FIGURE|PRE|TABLE)$/.test(el.tagName) ? el.tagName : 'DIV',
                    classes: [...el.classList].filter(c => classes.has(c)), style, box: boxes[i]});
            }
        } finally {
            for (const [el, inline, original] of saved) {
                el.style.cssText = inline;
                overflowStyles.set(el, original);
            }
            css.disabled = disabled;
        }
        return sample;
    }

    function exportReadingLayout() {
        const sample = captureReadingLayout();
        if (!sample) {
            alert('请在已显示回答正文的独立详情页或搜索结果页采集。');
            return;
        }
        downloadBlob(JSON.stringify(sample), 'zhihu-layout-' + sample.page + '-' + Date.now() + '.json', 'application/json');
    }
    document.addEventListener('keydown', event => {
        if (event.isTrusted && !event.repeat && event.altKey && event.shiftKey && event.code === 'KeyL'
            && !event.ctrlKey && !event.metaKey && !event.target.closest?.('input,textarea,[contenteditable]')) {
            exportReadingLayout();
        }
    });

    function downloadBlob(content, filename, mimeType) {
        const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.hidden = true;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    // 5. 溢出诊断（双击悬浮按钮弹出面板 + 可下载 JSON / 复制）
    const showDiagnosticPanel = () => {
        // 再次打开时重新采集，不能沿用上一页或上一次的快照。
        const existing = document.getElementById('zhihu-diag-panel');
        if (existing) {
            existing.remove();
        }

        const boundsFor = layoutBounds();
        const de = document.documentElement;
        const vp = document.querySelector('meta[name="viewport"]');

        // ── 扫描溢出元素（完整 CSS 属性，用于 JSON 导出） ──
        const found = [];
        for (const el of document.querySelectorAll('*')) {
            if (el.closest('#toggle-header-btn')) continue;
            const r = el.getBoundingClientRect();
            const bounds = boundsFor(el);
            const overflow = Math.max(r.right - bounds.right, r.width - bounds.width);
            if (r.width > 30 && overflow > 1) {
                const s = getComputedStyle(el);
                found.push({
                    sel: el.tagName.toLowerCase()
                        + (el.id ? '#' + el.id : '')
                        + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 6).join('.') : ''),
                    tag: el.tagName.toLowerCase(),
                    id: el.id || null,
                    classes: typeof el.className === 'string' ? el.className.trim() : '',
                    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) },
                    overflow: Math.round(overflow),
                    css: {
                        display: s.display, position: s.position, float: s.float,
                        width: s.width, minWidth: s.minWidth, maxWidth: s.maxWidth,
                        height: s.height, minHeight: s.minHeight, maxHeight: s.maxHeight,
                        margin: s.margin, padding: s.padding,
                        boxSizing: s.boxSizing,
                        overflowX: s.overflowX, overflowY: s.overflowY,
                        overflowWrap: s.overflowWrap, wordBreak: s.wordBreak, whiteSpace: s.whiteSpace,
                        flex: s.flex, flexShrink: s.flexShrink, flexGrow: s.flexGrow, flexBasis: s.flexBasis,
                        textOverflow: s.textOverflow,
                        visibility: s.visibility,
                        transform: s.transform,
                    },
                    text: (el.textContent || '').trim().slice(0, 80),
                });
            }
        }
        found.sort((a, b) => b.overflow - a.overflow);

        // 只有外壳的错误页也可能恰好不溢出。区分正文是否出现和宽度是否合适。
        const list = /^\/people\/[^/]+\/answers\/?$/.test(location.pathname);
        const detail = /^\/question\/\d+\/answer\/\d+\/?$/.test(location.pathname);
        let answers;
        const search = location.pathname === '/search';
        if (list || detail || search) {
            const scope = list ? document.querySelector('.ProfileMain .Profile-answers')
                : search ? document.querySelector('.SearchMain') : document;
            const items = scope?.querySelectorAll(search ? '.ContentItem .RichContent-inner' : '.AnswerItem .RichContent-inner') || [];
            const visible = [...items].filter(el => el.getBoundingClientRect().height > 0
                && (el.textContent.trim() || el.querySelector('img, video')));
            const first = visible[0]?.getBoundingClientRect();
            answers = {
                page: list ? '回答列表' : search ? '搜索结果' : '回答详情',
                rendered: visible.length,
                firstWidth: first ? Math.round(first.width) : 0,
                status: first ? '已显示正文' : /系统繁忙|稍后再试|暂时限制本次访问/.test(scope?.innerText || '')
                    ? '页面提示加载失败' : '暂无可见正文',
            };
        }

        // ── 诊断数据 ──
        const data = {
            timestamp: new Date().toISOString(),
            version: '1.55',
            url: location.href,
            pathname: location.pathname,
            hasRoot: !!document.getElementById('root'),
            answers,
            viewport: {
                innerWidth: window.innerWidth,
                innerHeight: window.innerHeight,
                documentElement_clientWidth: de.clientWidth,
                documentElement_scrollWidth: de.scrollWidth,
                screen: { width: screen.width, height: screen.height, dpr: window.devicePixelRatio },
                visualViewport: window.visualViewport ? { width: Math.round(window.visualViewport.width), height: Math.round(window.visualViewport.height), scale: window.visualViewport.scale } : null,
                viewportMeta: vp ? vp.getAttribute('content') : null,
            },
            overview: {
                totalElements: document.querySelectorAll('*').length,
                overflowingElements: found.length,
                maxOverflow: found.length > 0 ? found[0].overflow : 0,
            },
            overflowing: found,
        };

        const jsonStr = JSON.stringify(data, null, 2);

        const copyText = (text, label) => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(() => {
                    alert('✅ 已复制到剪贴板（' + label + '）');
                }).catch(() => {
                    alert('❌ 复制失败，请用下方的"下载"按钮');
                });
            } else {
                // fallback：创建 textarea 手动复制
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:200px;z-index:999999999;font-size:10px;';
                document.body.appendChild(ta);
                ta.select();
                ta.focus();
                alert('iOS 限制自动复制。请手动全选 → 拷贝，然后粘贴发送给我。');
                setTimeout(() => { document.body.removeChild(ta); }, 60000);
            }
        };

        // ── 构建面板 HTML ──
        let html = '';
        // 顶部操作栏（sticky）
        html += '<div style="padding:8px 10px;background:#222;position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:6px;flex-wrap:wrap;border-bottom:1px solid #444;">';
        html += '<b style="color:#fff;font-size:12px;margin-right:auto;">🔍 诊断 ' + data.overview.overflowingElements + ' 个溢出</b>';
        if (search || detail) html += '<button id="diag-btn-layout">导出脱敏回放</button>';
        html += '<button id="diag-btn-json" style="padding:6px 12px;background:#0084ff;color:#fff;border:none;border-radius:5px;font-size:11px;font-weight:bold;">⬇ JSON</button>';
        html += '<button id="diag-btn-txt" style="padding:6px 12px;background:#0084ff;color:#fff;border:none;border-radius:5px;font-size:11px;font-weight:bold;">⬇ TXT</button>';
        html += '<button id="diag-btn-copy" style="padding:6px 12px;background:#555;color:#fff;border:none;border-radius:5px;font-size:11px;">📋 复制</button>';
        html += '<button id="diag-btn-close" style="padding:6px 12px;background:#c33;color:#fff;border:none;border-radius:5px;font-size:11px;font-weight:bold;margin-left:4px;">✕ 关</button>';
        html += '</div>';

        // 视图信息
        if (answers) {
            html += '<div style="padding:8px;color:' + (answers.rendered ? '#fff' : '#fa0') + '">'
                + answers.page + ' · ' + answers.status + ' · ' + answers.rendered + ' 条'
                + (answers.rendered ? ' · 首条宽 ' + answers.firstWidth + 'px' : '') + '</div>';
        }
        html += '<table style="width:100%;border-collapse:collapse;font-size:10px;font-family:monospace;">';
        html += '<tr style="background:#1a1a1a;"><td style="padding:4px 8px;color:#888;width:40%;">URL</td><td style="padding:4px 8px;">' + data.pathname.replace(/</g,'&lt;') + '</td></tr>';
        html += '<tr><td style="padding:4px 8px;color:#888;">innerWidth</td><td style="padding:4px 8px;"><b>' + data.viewport.innerWidth + '</b></td></tr>';
        html += '<tr style="background:#1a1a1a;"><td style="padding:4px 8px;color:#888;">scrollWidth</td><td style="padding:4px 8px;">' + data.viewport.documentElement_scrollWidth + (data.viewport.documentElement_scrollWidth > data.viewport.innerWidth ? ' <span style="color:#f66;">⚠️ 溢出</span>' : ' <span style="color:#0f0;">✅</span>') + '</td></tr>';
        html += '<tr><td style="padding:4px 8px;color:#888;">screen / dpr</td><td style="padding:4px 8px;">' + data.viewport.screen.width + '×' + data.viewport.screen.height + ' / @' + data.viewport.screen.dpr + 'x</td></tr>';
        html += '<tr style="background:#1a1a1a;"><td style="padding:4px 8px;color:#888;">visualViewport</td><td style="padding:4px 8px;">' + (data.viewport.visualViewport ? data.viewport.visualViewport.width + '×' + data.viewport.visualViewport.height + ' scale:' + data.viewport.visualViewport.scale : 'n/a') + '</td></tr>';
        html += '<tr><td style="padding:4px 8px;color:#888;">viewport meta</td><td style="padding:4px 8px;">' + (data.viewport.viewportMeta || '<span style="color:#f66;">（无）</span>') + '</td></tr>';
        html += '<tr style="background:#1a1a1a;"><td style="padding:4px 8px;color:#888;">hasRoot / 总元素数</td><td style="padding:4px 8px;">' + data.hasRoot + ' / ' + data.overview.totalElements + ' 个</td></tr>';
        html += '</table>';

        // 溢出元素表格
        html += '<div style="padding:8px 10px;font-size:11px;background:#333;color:#ccc;position:sticky;top:42px;z-index:2;">';
        html += '<b>溢出元素</b> — 按超出程度排序（共 ' + data.overview.overflowingElements + ' 个）';
        html += '</div>';

        if (found.length === 0 && answers?.rendered === 0) {
            html += '<div style="padding:20px;color:#fa0;">正文未显示，暂时无法判断排版。</div>';
        } else if (found.length === 0) {
            html += '<div style="padding:40px 20px;color:#0f0;text-align:center;font-size:14px;">✅ 所有元素都在视口宽度内，没有溢出</div>';
        } else {
            html += '<table style="width:100%;border-collapse:collapse;font-size:9px;font-family:monospace;table-layout:fixed;">';
            html += '<thead style="background:#222;position:sticky;top:72px;z-index:2;">';
            html += '<tr>';
            html += '<th style="text-align:left;padding:3px 4px;width:4%;">#</th>';
            html += '<th style="text-align:left;padding:3px 4px;width:30%;">选择器 (CSS)</th>';
            html += '<th style="text-align:right;padding:3px 4px;width:8%;">宽</th>';
            html += '<th style="text-align:right;padding:3px 4px;width:7%;">超出</th>';
            html += '<th style="text-align:left;padding:3px 4px;width:18%;">minW/ow/ws/flex</th>';
            html += '<th style="text-align:left;padding:3px 4px;width:8%;">pos</th>';
            html += '<th style="text-align:left;padding:3px 4px;width:25%;">内容预览</th>';
            html += '</tr></thead><tbody>';

            for (let i = 0; i < Math.min(found.length, 50); i++) {
                const f = found[i];
                const bg = i % 2 === 0 ? '#141414' : '#0a0a0a';
                const color = f.overflow > 100 ? '#f66' : f.overflow > 30 ? '#fa0' : '#ff6';
                html += '<tr style="background:' + bg + ';">';
                html += '<td style="padding:2px 4px;color:' + color + ';font-weight:bold;">' + (i + 1) + '</td>';
                html += '<td style="padding:2px 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#88f;" title="' + f.sel.replace(/"/g, '&quot;') + '">' + f.sel + '</td>';
                html += '<td style="padding:2px 4px;text-align:right;">' + f.rect.w + '</td>';
                html += '<td style="padding:2px 4px;text-align:right;color:' + color + ';font-weight:bold;">+' + f.overflow + '</td>';
                html += '<td style="padding:2px 4px;font-size:8px;color:#aaa;">' + f.css.minWidth + '/' + f.css.overflowWrap + '/' + f.css.whiteSpace.slice(0,8) + '/' + (f.css.flexShrink !== '1' ? 'shrink:'+f.css.flexShrink : '') + '</td>';
                html += '<td style="padding:2px 4px;font-size:8px;color:#aaa;">' + f.css.position + '</td>';
                html += '<td style="padding:2px 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:8px;color:#666;">' + f.text.replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</td>';
                html += '</tr>';
            }
            html += '</tbody></table>';
            if (found.length > 50) {
                html += '<div style="padding:10px;color:#888;text-align:center;font-size:10px;">...还有 ' + (found.length - 50) + ' 个溢出元素（面板显示前 50，JSON 中包含全部 ' + found.length + ' 个）</div>';
            }
        }

        // ── 创建面板 ──
        const panel = document.createElement('div');
        panel.id = 'zhihu-diag-panel';
        panel.innerHTML = html;
        panel.style.cssText = 'position:fixed;top:8px;left:5px;right:5px;bottom:8px;background:#080808;color:#ccc;z-index:2147483646;border-radius:8px;overflow:auto;-webkit-overflow-scrolling:touch;font-size:11px;box-shadow:0 0 50px rgba(0,0,0,0.95);border:1px solid #555;';
        document.body.appendChild(panel);

        // ── 绑定按钮事件 ──
        panel.querySelector('#diag-btn-layout')?.addEventListener('click', exportReadingLayout);
        panel.querySelector('#diag-btn-json').addEventListener('click', () => {
            downloadBlob(jsonStr, 'zhihu-diag-' + Date.now() + '.json', 'application/json');
        });
        panel.querySelector('#diag-btn-txt').addEventListener('click', () => {
            // TXT 格式更易读——只输出溢出元素摘要
            let txt = '=== 知乎诊断报告 ===\n';
            txt += '时间: ' + data.timestamp + '\n';
            txt += 'URL: ' + data.url + '\n';
            txt += 'pathname: ' + data.pathname + '\n';
            if (answers) txt += answers.page + ' ' + answers.status + ' ' + answers.rendered + ' 条，首条宽 ' + answers.firstWidth + 'px\n';
            txt += 'innerWidth: ' + data.viewport.innerWidth + '  scrollWidth: ' + data.viewport.documentElement_scrollWidth + '\n';
            txt += 'screen: ' + data.viewport.screen.width + 'x' + data.viewport.screen.height + ' @' + data.viewport.screen.dpr + 'x\n';
            txt += 'viewport meta: ' + (data.viewport.viewportMeta || '(none)') + '\n';
            txt += 'hasRoot: ' + data.hasRoot + '  total elements: ' + data.overview.totalElements + '\n';
            txt += 'overflowing: ' + data.overview.overflowingElements + '\n\n';
            txt += '=== 溢出元素（按超出排序） ===\n';
            for (let i = 0; i < found.length; i++) {
                const f = found[i];
                txt += '\n[' + (i + 1) + '] +' + f.overflow + 'px  width=' + f.rect.w + '  left=' + f.rect.l + '  right=' + f.rect.r + '\n';
                txt += '    selector: ' + f.sel + '\n';
                txt += '    CSS: display=' + f.css.display + ' position=' + f.css.position + ' minW=' + f.css.minWidth + ' maxW=' + f.css.maxWidth + '\n';
                txt += '         ow=' + f.css.overflowWrap + ' wb=' + f.css.wordBreak + ' ws=' + f.css.whiteSpace + ' flex=' + f.css.flex + ' shrink=' + f.css.flexShrink + '\n';
                txt += '         padding=' + f.css.padding + ' margin=' + f.css.margin + ' boxSizing=' + f.css.boxSizing + '\n';
                txt += '    text: ' + f.text + '\n';
            }
            downloadBlob(txt, 'zhihu-diag-' + Date.now() + '.txt', 'text/plain');
        });
        panel.querySelector('#diag-btn-copy').addEventListener('click', () => {
            copyText(jsonStr, JSON.stringify({ n: found.length, maxOverflow: found.length > 0 ? found[0].overflow : 0 }));
        });
        panel.querySelector('#diag-btn-close').addEventListener('click', () => {
            panel.remove();
        });
        // 点面板空白区域也可关闭
        panel.addEventListener('click', (ev) => {
            if (ev.target === panel) { panel.style.display = 'none'; }
        });
    };

    window.__diagnoseOverflow = showDiagnosticPanel;

    // 6. MutationObserver + 防抖（解决 SPA 跳转）
    let debounceTimer, restoreTimer, suspended = false;
    // Safari 切到后台或进入后退缓存时，未执行的动画帧和定时器不能继续占用调度标记。
    function suspendPage() {
        suspended = true;
        cancelReturn();
        clearTimeout(debounceTimer);
        clearTimeout(restoreTimer);
        clearTimeout(overflowTimer);
        clearTimeout(clickTimer);
        if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
        debounceTimer = restoreTimer = overflowTimer = clickTimer = scrollFrame = undefined;
    }
    function resumePage() {
        if (document.hidden || !document.body) return;
        suspended = false;
        lastScrollY = window.scrollY;
        scrollingUp = suppressCollapse = false;
        checkLayoutWidth();
        init();
    }
    // Safari 可能丢弃后台标签，重新加载时 pageshow.persisted 为 false。
    // 还原快照和站点接管 DOM 也可能晚于 pageshow。只在恢复后补查一次，绝不刷新网页。
    function verifyPage() {
        if (document.hidden || !document.body) return;
        if (suspended || !hasLayoutStyle() || !btn.isConnected || !collapseBtn.isConnected
            || !document.querySelector('meta[name="viewport"][content*="width=device-width"]')) resumePage();
    }
    function onPageShown() {
        if (document.hidden) return;
        resumePage();
        clearTimeout(restoreTimer);
        restoreTimer = setTimeout(verifyPage, 800);
    }
    window.addEventListener('pagehide', suspendPage);
    window.addEventListener('pageshow', onPageShown);
    window.addEventListener('load', verifyPage);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) suspendPage();
        else onPageShown();
    });
    window.addEventListener('focus', verifyPage);
    window.addEventListener('pointerdown', verifyPage, {capture: true, passive: true});

    const observer = new MutationObserver((records) => {
        if (suspended) return;
        // 答案先约束，再等待防抖维护，避免已显示的正文延迟换行。
        if (records.some(record => [...record.addedNodes].some(node => node.nodeType === 1)
            || (postNodes.size && record.removedNodes.length))) {
            stabilizeAnswerLayout();
        }
        // 文本流更新与脚本自己的按钮/诊断 DOM 不需要重扫全站布局。
        const relevant = records.some(record => {
            // 样式正文被清空只会产生文本节点变更。跳过脚本自己挂载的样式，避免重试循环。
            if (record.target === layoutStyle) return true;
            if ([...record.addedNodes, ...record.removedNodes].every(node =>
                node.nodeType === 1 && node.id === 'custom-layout-css')) return !layoutStyle.isConnected;
            const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (target?.closest('#toggle-header-btn, #zhihu-collapse-btn, #zhihu-answer-toc, #zhihu-diag-panel')) return false;
            // 评论提示可能在编辑器插入后才补上文字，仍需及时隐藏输入区。
            if (target?.closest('.InputLike.Editable, .CommentEditor, .CommentEditorV2, .CommentInput')) return true;
            return [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1);
        });
        if (!relevant || debounceTimer) return;
        debounceTimer = setTimeout(() => {
            debounceTimer = undefined;
            maintainPage();
        }, 100);
    });

    observer.observe(document, {
        childList: true,
        subtree: true,
    });
    window.addEventListener(probe, event => {
        event.preventDefault();
        verifyPage();
    });

})();
