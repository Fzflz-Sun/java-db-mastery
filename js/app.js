// JavaNetDB Mastery — Main SPA Controller (Runoob 3-Column Layout + Dark Mode + Search + Progress)
import catalog from './data/catalog.js';
import { escapeHtml, renderInline, renderBlock, bindCopyButtons } from './renderer.js?v=2';
import { renderExerciseCard, bindExerciseInteractions, renderExerciseArena, loadQuizState, getQuizStats } from './quiz-engine.js';
import { renderLabsView } from './labs.js';
import { NotesManager } from './notes.js?v=3';

const COMPLETED_KEY = 'javadb_completed_chapters_v1';
const THEME_KEY = 'javadb_theme';

let currentCleanup = null;
let collapsedModules = new Set();

const chapterTitleLookup = new Map(catalog.allChapters.map(c => [c.id, c.title]));
chapterTitleLookup.set('__books__', '权威书单与 12 周路线');

let notesManager = null;

function loadCompleted() {
  try {
    return new Set(JSON.parse(localStorage.getItem(COMPLETED_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveCompleted(set) {
  try {
    localStorage.setItem(COMPLETED_KEY, JSON.stringify([...set]));
  } catch {}
}

function showToast(msg) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/* ==========================================================================
   Theme Toggle (Dark / Light)
   ========================================================================== */
function initTheme() {
  const btn = document.getElementById('btn-theme');
  btn?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    showToast(next === 'dark' ? '🌙 已切换至深色模式' : '☀️ 已切换至浅色模式');
    // Re-render current view if in labs so canvas colors refresh immediately
    if (location.hash.startsWith('#/labs')) handleRoute();
  });
}

/* ==========================================================================
   Progress Header & Left Sidebar
   ========================================================================== */
function updateProgressUI() {
  const completed = loadCompleted();
  const qStats = getQuizStats(catalog.allExercises);
  const totalItems = catalog.allChapters.length + catalog.allExercises.length;
  const doneItems = completed.size + qStats.correct;
  const pct = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;

  const headerText = document.getElementById('header-progress-text');
  if (headerText) headerText.textContent = `${pct}%`;

  const navEx = document.getElementById('nav-ex-count');
  if (navEx) navEx.textContent = String(catalog.allExercises.length);

  const statsEl = document.getElementById('sidebar-stats');
  if (statsEl) {
    statsEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;">
        <span>教程 ${completed.size}/${catalog.allChapters.length}</span>
        <span>题库 ${qStats.correct}/${qStats.total}</span>
      </div>
      <div class="sidebar-bar"><div class="sidebar-bar-fill" style="width:${pct}%;"></div></div>
    `;
  }
}

function renderSidebar(activeChapterId = null, filterQuery = '') {
  const tree = document.getElementById('sidebar-tree');
  if (!tree) return;
  const completed = loadCompleted();
  const q = filterQuery.trim().toLowerCase();

  tree.innerHTML = catalog.modules.map(mod => {
    const chapters = (mod.chapters || []).filter(ch => {
      if (!q) return true;
      const blob = `${mod.title} ${ch.title} ${(ch.tags || []).join(' ')} ${ch.summary || ''}`.toLowerCase();
      return blob.includes(q);
    });
    if (q && chapters.length === 0) return '';

    const isCollapsed = !q && collapsedModules.has(mod.id);
    const doneInMod = (mod.chapters || []).filter(c => completed.has(c.id)).length;

    return `
      <div class="mod-group ${isCollapsed ? 'collapsed' : ''}" data-mod="${mod.id}">
        <button type="button" class="mod-header" data-toggle-mod="${mod.id}">
          <span class="mod-header-left">
            <span>${mod.icon || '📘'}</span>
            <span class="mod-header-title" title="${escapeHtml(mod.title)}">${mod.number}. ${escapeHtml(mod.title)}</span>
          </span>
          <span style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
            <span style="font-size:0.72rem;color:var(--text-muted);">${doneInMod}/${mod.chapters.length}</span>
            <span class="mod-chevron">▼</span>
          </span>
        </button>
        <ul class="mod-chapters">
          ${chapters.map(ch => `
            <li>
              <a href="#/chapter/${escapeHtml(ch.id)}" class="chap-link ${ch.id === activeChapterId ? 'active' : ''}">
                <span>${escapeHtml(ch.title)}</span>
                ${completed.has(ch.id) ? '<span class="chap-check" title="已掌握">✓</span>' : ''}
              </a>
            </li>
          `).join('')}
        </ul>
      </div>
    `;
  }).join('');

  tree.querySelectorAll('[data-toggle-mod]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleMod;
      if (collapsedModules.has(id)) collapsedModules.delete(id);
      else collapsedModules.add(id);
      btn.closest('.mod-group')?.classList.toggle('collapsed');
    });
  });

  tree.querySelectorAll('.chap-link').forEach(a => {
    a.addEventListener('click', () => closeMobileSidebar());
  });
}

/* ==========================================================================
   Views: Home, Chapter Tutorial, Exercises, Labs, Books & Roadmap
   ========================================================================== */
function setNavActive(viewName) {
  document.querySelectorAll('.nav-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.view === viewName);
  });
}

function setShellLayout(mode) {
  const shell = document.getElementById('app-shell');
  shell.classList.remove('wide-mode', 'full-mode');
  if (mode === 'wide') shell.classList.add('wide-mode');
  else if (mode === 'full') shell.classList.add('full-mode');
}

function renderHomeView(main) {
  setNavActive('tutorial');
  setShellLayout('wide');
  renderSidebar(null, document.getElementById('sidebar-filter')?.value || '');

  const completed = loadCompleted();
  const qStats = getQuizStats(catalog.allExercises);
  const firstChap = catalog.allChapters[0]?.id || '';

  main.innerHTML = `
    <div class="article-wrap" style="max-width:1020px;">
      <section class="hero-card">
        <div class="hero-badge">☕ Java 17/21/25 LTS · 🌐 计算机网络 · 🐬 MySQL / 🐘 PG / 多模数据库</div>
        <h1>从源码底层到企业生产架构：Java、网络与数据库全栈深度学习平台</h1>
        <p>采用类菜鸟教程的清爽目录与渐进阅读体验，直击现代互联网与金融大厂真实后端运维痛点。深度融合《DDIA》《深入理解JVM》《JCIP》《TCP/IP详解》《高性能MySQL》《PostgreSQL内幕》等权威著作精华，重点打造 <strong>${qStats.projectsTotal} 个工业级端到端项目实现</strong>、<strong>${catalog.allExercises.length}+</strong> 实战排障练习与 <strong>5 大交互式原理实验室</strong>。</p>
        <div class="hero-actions">
          <a href="#/chapter/${escapeHtml(firstChap)}" class="btn btn-primary">🚀 从第 1 章开始系统学习</a>
          <a href="#/exercises" class="btn btn-secondary">🏗️ 实战项目工坊与题库 (${qStats.projectsTotal}项目 + ${catalog.allExercises.length - qStats.projectsTotal}题)</a>
          <a href="#/labs/jvm-gc" class="btn btn-secondary">🔬 打开底层可视化实验室</a>
          <a href="#/books" class="btn btn-ghost">📚 权威书单与 12 周路线</a>
        </div>
      </section>

      <div class="stats-grid">
        <div class="stat-card"><div class="stat-val">${catalog.modules.length}</div><div class="stat-label">大核心技术专题模块</div></div>
        <div class="stat-card"><div class="stat-val">${catalog.allChapters.length}</div><div class="stat-label">篇深度生产级教程（已完成 ${completed.size}）</div></div>
        <div class="stat-card"><div class="stat-val">${qStats.projectsTotal} 项目</div><div class="stat-label">端到端实战项目实现（通关 ${qStats.projectsDone}）</div></div>
        <div class="stat-card"><div class="stat-val">${catalog.allExercises.length}</div><div class="stat-label">全站实操与故障排障题（掌握 ${qStats.correct}）</div></div>
      </div>

      <h2 style="margin:0 0 8px;font-size:1.3rem;">🗺️ 全部核心模块导览（点击进入对应专题）</h2>
      <div class="module-grid">
        ${catalog.modules.map(mod => {
          const done = mod.chapters.filter(c => completed.has(c.id)).length;
          const firstId = mod.chapters[0]?.id || '';
          return `
            <div class="module-card" data-goto-chapter="${escapeHtml(firstId)}">
              <div class="module-card-top">
                <span class="module-icon-badge">${mod.icon}</span>
                <span class="module-level">${escapeHtml(mod.level)} · 约 ${mod.estimatedHours}h</span>
              </div>
              <h3>${mod.number}. ${escapeHtml(mod.title)}</h3>
              <p>${escapeHtml(mod.subtitle)}</p>
              <div class="module-card-meta">
                <span>📖 ${mod.chapters.length} 篇深度章节 (完成 ${done})</span>
                <span>🧪 ${mod.exercises.length} 道实战题</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  main.querySelectorAll('[data-goto-chapter]').forEach(card => {
    card.addEventListener('click', () => {
      location.hash = `#/chapter/${card.dataset.gotoChapter}`;
    });
  });
}

function renderChapterView(main, chapterId) {
  const idx = catalog.allChapters.findIndex(c => c.id === chapterId);
  if (idx === -1) return renderHomeView(main);

  const chapter = catalog.allChapters[idx];
  const prevChap = idx > 0 ? catalog.allChapters[idx - 1] : null;
  const nextChap = idx < catalog.allChapters.length - 1 ? catalog.allChapters[idx + 1] : null;
  const mod = catalog.modules.find(m => m.id === chapter.moduleId);
  const completed = loadCompleted();
  const isDone = completed.has(chapter.id);

  // Ensure active module is expanded
  collapsedModules.delete(chapter.moduleId);
  setNavActive('tutorial');
  setShellLayout('normal');
  renderSidebar(chapter.id, document.getElementById('sidebar-filter')?.value || '');

  const chapterExercises = catalog.allExercises.filter(e => e.chapterId === chapter.id);
  const quizState = loadQuizState();
  const exerciseMap = new Map(chapterExercises.map(e => [e.id, e]));

  main.innerHTML = `
    <article class="article-wrap">
      <div class="breadcrumb">
        <a href="#/">首页</a> <span>/</span>
        <span>${mod?.icon || ''} ${mod?.number}. ${escapeHtml(mod?.title || '')}</span> <span>/</span>
        <span>${escapeHtml(chapter.title)}</span>
      </div>

      <header class="article-header">
        <h1>${escapeHtml(chapter.title)}</h1>
        ${chapter.summary ? `<p class="article-summary">${renderInline(chapter.summary)}</p>` : ''}
        <div class="meta-row">
          <span class="tag tag-diff-${escapeHtml(chapter.difficulty || '中级')}">难度：${escapeHtml(chapter.difficulty || '中级')}</span>
          ${chapter.readTime ? `<span class="tag">⏱️ 预计精读 ${escapeHtml(chapter.readTime)}</span>` : ''}
          <span class="tag">🧪 本章配套 ${chapterExercises.length} 题</span>
          ${(chapter.tags || []).map(t => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}
        </div>
        ${(chapter.books && chapter.books.length) ? `
          <div class="book-refs">
            ${chapter.books.map(b => `<span class="book-badge">📚 ${escapeHtml(b)}</span>`).join('')}
          </div>
        ` : ''}
        ${chapter.enterpriseContext ? `
          <div class="enterprise-banner">
            <strong>🏢 企业生产背景：</strong> ${renderInline(chapter.enterpriseContext)}
          </div>
        ` : ''}
      </header>

      <div class="lesson-body">
        ${(chapter.sections || []).map((sec, sIdx) => {
          const secId = sec.id || `sec-${sIdx + 1}`;
          const heading = sec.heading || sec.title || `第 ${sIdx + 1} 节`;
          return `
            <section class="lesson-section" id="${escapeHtml(secId)}">
              <h2>${escapeHtml(heading)}</h2>
              ${(sec.blocks || []).map(b => renderBlock(b)).join('')}
            </section>
          `;
        }).join('')}
      </div>

      <div class="chapter-complete-bar">
        <div>
          <strong>${isDone ? '🎉 你已标记掌握本章内容！' : '学完本章核心原理与代码了吗？'}</strong>
          <div style="font-size:0.83rem;color:var(--text-muted);">建议立刻完成下方 ${chapterExercises.length} 道配套实战题检验理解深度。</div>
        </div>
        <button id="btn-toggle-complete" class="btn ${isDone ? 'btn-success' : 'btn-primary'}">
          ${isDone ? '✓ 已标记掌握（点击取消）' : '✓ 标记本章为已掌握'}
        </button>
      </div>

      ${chapterExercises.length ? `
        <section class="embedded-exercises" id="chapter-exercises">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
            <h2 style="margin:0;font-size:1.35rem;">🧪 本章配套实战练习 (${chapterExercises.length} 题)</h2>
            <a href="#/exercises" class="btn btn-ghost btn-sm">前往全站题库与错题本 →</a>
          </div>
          ${chapterExercises.map((ex, i) => renderExerciseCard(ex, i + 1, '', quizState[ex.id])).join('')}
        </section>
      ` : ''}

      <nav class="chapter-nav-footer">
        ${prevChap ? `
          <a href="#/chapter/${escapeHtml(prevChap.id)}" class="chapter-nav-card">
            <span class="nav-dir">← 上一章</span>
            <span class="nav-chap-title">${escapeHtml(prevChap.title)}</span>
          </a>
        ` : '<div></div>'}
        ${nextChap ? `
          <a href="#/chapter/${escapeHtml(nextChap.id)}" class="chapter-nav-card next">
            <span class="nav-dir">下一章 →</span>
            <span class="nav-chap-title">${escapeHtml(nextChap.title)}</span>
          </a>
        ` : '<div></div>'}
      </nav>
    </article>
  `;

  bindCopyButtons(main);
  bindExerciseInteractions(main, exerciseMap, () => {
    updateProgressUI();
  });

  // Mark complete toggle
  document.getElementById('btn-toggle-complete')?.addEventListener('click', () => {
    const curSet = loadCompleted();
    if (curSet.has(chapter.id)) {
      curSet.delete(chapter.id);
      showToast('已取消本章完成标记');
    } else {
      curSet.add(chapter.id);
      showToast('🎉 已标记掌握本章！继续冲下一章！');
    }
    saveCompleted(curSet);
    updateProgressUI();
    renderChapterView(main, chapter.id);
  });

  // Right-side TOC
  renderTOC(chapter, chapterExercises.length);
  notesManager?.applyChapterHighlights(chapter.id, main);
}

function renderTOC(chapter, exCount) {
  const list = document.getElementById('toc-list');
  const actions = document.getElementById('toc-actions');
  if (!list) return;

  const items = (chapter.sections || []).map((sec, idx) => ({
    id: sec.id || `sec-${idx + 1}`,
    text: sec.heading || sec.title || `第 ${idx + 1} 节`
  }));
  if (exCount > 0) items.push({ id: 'chapter-exercises', text: `🧪 本章练习 (${exCount}题)` });

  list.innerHTML = items.map((it, i) => `
    <li><a href="javascript:void(0)" class="toc-link ${i === 0 ? 'active' : ''}" data-toc-id="${escapeHtml(it.id)}">${escapeHtml(it.text)}</a></li>
  `).join('');

  list.querySelectorAll('.toc-link').forEach(a => {
    a.addEventListener('click', () => {
      const target = document.getElementById(a.dataset.tocId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  if (actions) {
    actions.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="toc-open-notes">📒 查看本章笔记</button>
      <a href="#/exercises" class="btn btn-ghost btn-sm">🧪 进入全站刷题</a>
      <a href="#/labs/jvm-gc" class="btn btn-ghost btn-sm">🔬 打开可视化实验室</a>
      <div style="font-size:0.74rem;color:var(--text-muted);line-height:1.5;margin-top:4px;">💡 选中正文任意文字，即可 5 色笔高亮、写想法、贴图或手绘草图</div>
    `;
    actions.querySelector('#toc-open-notes')?.addEventListener('click', () => notesManager?.openDrawer());
  }

  // Scroll spy
  const onScroll = () => {
    let activeId = items[0]?.id;
    for (const it of items) {
      const el = document.getElementById(it.id);
      if (el && el.getBoundingClientRect().top <= 120) activeId = it.id;
    }
    list.querySelectorAll('.toc-link').forEach(a => {
      a.classList.toggle('active', a.dataset.tocId === activeId);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  currentCleanup = () => window.removeEventListener('scroll', onScroll);
}

function renderBooksRoadmapView(main) {
  setNavActive('books');
  setShellLayout('wide');
  renderSidebar(null, document.getElementById('sidebar-filter')?.value || '');

  main.innerHTML = `
    <div class="article-wrap" style="max-width:980px;">
      <h1 style="margin:0 0 8px;font-size:1.75rem;">📚 权威经典书单与 12 周企业后端深度学习路线</h1>
      <p style="margin:0 0 24px;color:var(--text-secondary);">本站所有核心章节均对标以下经典原著与一线企业生产实践，建议以「本站教程建立全局地图 → 精读经典原著关键章 → 刷完对应实战题与实验」的闭环方式攻克。</p>

      <h2 style="font-size:1.3rem;margin:0 0 12px;">🗓️ 12 周从底层到架构师进阶路线</h2>
      <div class="table-wrap" style="margin-bottom:28px;">
        <table class="data-table">
          <thead><tr><th>阶段</th><th>主攻方向</th><th>具体学习动作</th><th>验收标准</th></tr></thead>
          <tbody>
            ${catalog.roadmap.map(r => `
              <tr>
                <td><strong>${escapeHtml(r.stage)}</strong></td>
                <td><strong>${escapeHtml(r.title)}</strong></td>
                <td>${escapeHtml(r.desc)}</td>
                <td><span style="color:var(--accent);font-weight:600;">${escapeHtml(r.target)}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      ${catalog.books.map(group => `
        <h2 style="font-size:1.25rem;margin:24px 0 8px;">📖 ${escapeHtml(group.category)}</h2>
        <div class="book-grid">
          ${group.items.map(b => {
            const mod = catalog.modules.find(m => m.id === b.moduleId);
            const firstId = mod?.chapters[0]?.id || '';
            return `
              <div class="book-card">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="tag" style="background:var(--purple-soft);color:var(--purple);border-color:transparent;">${escapeHtml(b.level)}</span>
                  ${mod ? `<a href="#/chapter/${escapeHtml(firstId)}" style="font-size:0.78rem;font-weight:600;">对应模块 ${mod.number} →</a>` : ''}
                </div>
                <h4>${escapeHtml(b.title)}</h4>
                <div class="book-author">作者：${escapeHtml(b.author)}</div>
                <p class="book-desc">${escapeHtml(b.focus)}</p>
              </div>
            `;
          }).join('')}
        </div>
      `).join('')}
    </div>
  `;
}

/* ==========================================================================
   Global Search Modal (Cmd/Ctrl + K)
   ========================================================================== */
function initSearchModal() {
  const modal = document.getElementById('search-modal');
  const input = document.getElementById('global-search-input');
  const resultsEl = document.getElementById('global-search-results');
  const btnOpen = document.getElementById('btn-search');
  const btnClose = document.getElementById('btn-close-search');

  let activeIdx = 0;
  let currentMatches = [];

  function open() {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    input.value = '';
    renderMatches('');
    setTimeout(() => input.focus(), 30);
  }

  function close() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function renderMatches(query) {
    const q = query.trim().toLowerCase();
    if (!q) {
      currentMatches = [];
      resultsEl.innerHTML = `<div class="search-empty-hint">输入关键词即时检索全部 ${catalog.allChapters.length} 篇深度教程、${catalog.allExercises.length}+ 实战题目。支持：<code>MVCC</code>、<code>TCP</code>、<code>TLS 1.3</code>、<code>epoll</code>、<code>G1</code>、<code>HikariCP</code>、<code>GIN</code>、<code>Outbox</code>…</div>`;
      return;
    }

    const chapHits = catalog.allChapters.filter(ch => {
      const secText = (ch.sections || []).map(s => `${s.heading || s.title || ''} ${(s.blocks || []).map(b => b.content || b.text || '').join(' ')}`).join(' ');
      const blob = `${ch.title} ${ch.summary || ''} ${(ch.tags || []).join(' ')} ${secText}`.toLowerCase();
      return blob.includes(q);
    }).slice(0, 8).map(ch => ({
      kind: '📖 教程',
      title: ch.title,
      sub: `${ch.moduleNumber}. ${ch.moduleTitle} · ${(ch.tags || []).join(' / ')}`,
      href: `#/chapter/${ch.id}`
    }));

    const exHits = catalog.allExercises.filter(ex => {
      const blob = `${ex.question} ${(ex.tags || []).join(' ')} ${ex.explanation || ''}`.toLowerCase();
      return blob.includes(q);
    }).slice(0, 6).map(ex => ({
      kind: '🧪 习题',
      title: ex.question.slice(0, 72) + (ex.question.length > 72 ? '…' : ''),
      sub: `${ex.difficulty} · ${ex.moduleTitle} · ${ex.source || ''}`,
      href: `#/chapter/${ex.chapterId}#card-${ex.id}`
    }));

    currentMatches = [...chapHits, ...exHits];
    activeIdx = 0;

    if (!currentMatches.length) {
      resultsEl.innerHTML = `<div class="search-empty-hint">未找到与「${escapeHtml(query)}」匹配的内容，换个技术关键词试试？</div>`;
      return;
    }

    resultsEl.innerHTML = currentMatches.map((m, i) => `
      <div class="search-result-item ${i === 0 ? 'active' : ''}" data-res-idx="${i}">
        <div class="search-res-top"><span class="tag">${m.kind}</span><span>${escapeHtml(m.title)}</span></div>
        <div class="search-res-sub">${escapeHtml(m.sub)}</div>
      </div>
    `).join('');

    resultsEl.querySelectorAll('.search-result-item').forEach(el => {
      el.addEventListener('click', () => {
        const m = currentMatches[Number(el.dataset.resIdx)];
        if (m) { close(); navigateFromSearch(m.href); }
      });
    });
  }

  function navigateFromSearch(href) {
    const parts = href.split('#card-');
    location.hash = parts[0];
    if (parts[1]) {
      setTimeout(() => {
        document.getElementById(`card-${parts[1]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
  }

  btnOpen?.addEventListener('click', open);
  btnClose?.addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  input.addEventListener('input', e => renderMatches(e.target.value));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown' && currentMatches.length) {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % currentMatches.length;
      highlightActive();
    } else if (e.key === 'ArrowUp' && currentMatches.length) {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + currentMatches.length) % currentMatches.length;
      highlightActive();
    } else if (e.key === 'Enter' && currentMatches[activeIdx]) {
      e.preventDefault();
      const target = currentMatches[activeIdx];
      close();
      navigateFromSearch(target.href);
    }
  });

  function highlightActive() {
    resultsEl.querySelectorAll('.search-result-item').forEach((el, i) => {
      el.classList.toggle('active', i === activeIdx);
      if (i === activeIdx) el.scrollIntoView({ block: 'nearest' });
    });
  }

  window.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      modal.classList.contains('open') ? close() : open();
    }
  });
}

/* ==========================================================================
   Mobile Drawer & Router
   ========================================================================== */
function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('open');
}

function initNavigation() {
  document.getElementById('btn-menu')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
    document.getElementById('sidebar-backdrop')?.classList.toggle('open');
  });
  document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const v = tab.dataset.view;
      if (v === 'tutorial') location.hash = '#/';
      else if (v === 'exercises') location.hash = '#/exercises';
      else if (v === 'labs') location.hash = '#/labs/jvm-gc';
      else if (v === 'books') location.hash = '#/books';
    });
  });

  document.getElementById('progress-chip')?.addEventListener('click', () => {
    location.hash = '#/exercises';
  });

  document.getElementById('sidebar-filter')?.addEventListener('input', e => {
    const hash = location.hash || '#/';
    const activeChap = hash.startsWith('#/chapter/') ? hash.replace('#/chapter/', '').split('#')[0] : null;
    renderSidebar(activeChap, e.target.value);
  });
}

function handleRoute() {
  if (currentCleanup) {
    currentCleanup();
    currentCleanup = null;
  }

  const main = document.getElementById('main-content');
  const rawHash = location.hash || '#/';
  const route = rawHash.replace(/^#/, '');

  if (route.startsWith('/chapter/')) {
    const chapId = route.replace('/chapter/', '').split('#')[0];
    renderChapterView(main, chapId);
  } else if (route.startsWith('/exercises')) {
    notesManager?.clearChapterContext();
    setNavActive('exercises');
    setShellLayout('wide');
    renderSidebar(null, document.getElementById('sidebar-filter')?.value || '');
    currentCleanup = renderExerciseArena(main, catalog, updateProgressUI);
  } else if (route.startsWith('/labs')) {
    notesManager?.clearChapterContext();
    setNavActive('labs');
    setShellLayout('wide');
    renderSidebar(null, document.getElementById('sidebar-filter')?.value || '');
    const labId = route.split('/')[2] || 'jvm-gc';
    renderLabsView(main, labId);
  } else if (route.startsWith('/books')) {
    renderBooksRoadmapView(main);
    notesManager?.applyChapterHighlights('__books__', main);
  } else {
    notesManager?.clearChapterContext();
    renderHomeView(main);
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */
notesManager = new NotesManager({
  siteKey: 'javadb',
  getChapterTitle: id => chapterTitleLookup.get(id) || id,
  onToast: showToast
});
notesManager.init();
initTheme();
initNavigation();
initSearchModal();
updateProgressUI();
window.addEventListener('hashchange', handleRoute);
handleRoute();
