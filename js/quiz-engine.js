// Interactive Exercise Engine: Hands-On Project Labs + Code/SQL Drills + Incident Scenarios + Conceptual Quizzes
import { escapeHtml, renderInline, renderParagraphs, renderCodeBlock, bindCopyButtons } from './renderer.js?v=2';

const STORAGE_KEY = 'javadb_quiz_state_v1';

export function loadQuizState() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
}
export function saveQuizState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}

export function getQuizStats(allExercises) {
  const state = loadQuizState();
  let attempted = 0, correct = 0, wrong = 0, projectsTotal = 0, projectsDone = 0;
  for (const ex of allExercises) {
    if (ex.type === 'project') projectsTotal++;
    const rec = state[ex.id];
    if (rec && rec.status) {
      attempted++;
      if (rec.status === 'correct') {
        correct++;
        if (ex.type === 'project') projectsDone++;
      } else if (rec.status === 'wrong') wrong++;
    }
  }
  return { total: allExercises.length, attempted, correct, wrong, projectsTotal, projectsDone };
}

const TYPE_LABELS = {
  project: '🏗️ 实战项目实现',
  code: '💻 代码/SQL/命令实战',
  scenario: '🚨 企业故障/架构演练',
  single: '单选题',
  multi: '多选题'
};

function normalizeAnswer(str) {
  return String(str || '').trim().replace(/\s+/g, ' ').replace(/\s*([(),;=<>])\s*/g, '$1').toLowerCase();
}

function renderProjectCard(ex, indexNum, chapterTitle, savedRec) {
  const doneSteps = new Set(savedRec?.checkedMilestones || []);
  const milestones = ex.milestones || [];
  const pct = milestones.length ? Math.round((doneSteps.size / milestones.length) * 100) : 0;
  const isAllDone = savedRec?.status === 'correct' || (milestones.length > 0 && doneSteps.size === milestones.length);

  return `
    <div class="quiz-card project-card ${isAllDone ? 'state-correct' : ''}" id="card-${escapeHtml(ex.id)}" data-card-id="${escapeHtml(ex.id)}">
      <div class="project-card-header">
        <div>
          <div class="quiz-badges">
            ${indexNum !== null ? `<span class="tag">#${indexNum}</span>` : ''}
            <span class="quiz-type-badge" style="background:var(--accent);color:#fff;">🏗️ 实战项目实现</span>
            <span class="tag tag-diff-${escapeHtml(ex.difficulty || '高级')}">${escapeHtml(ex.difficulty || '高级')}</span>
            ${ex.estimatedTime ? `<span class="tag">⏱️ 预计 ${escapeHtml(ex.estimatedTime)}</span>` : ''}
            ${isAllDone ? '<span class="tag" style="background:var(--accent-soft);color:var(--accent-text);">🏆 项目已通关</span>' : ''}
          </div>
          <h3 class="project-title">${escapeHtml(ex.title || ex.question)}</h3>
        </div>
        <div class="quiz-source">
          ${chapterTitle ? `<a href="#/chapter/${escapeHtml(ex.chapterId)}">${escapeHtml(chapterTitle)}</a> · ` : ''}
          ${escapeHtml(ex.source || '企业级工程实战')}
        </div>
      </div>

      ${(ex.techStack && ex.techStack.length) ? `
        <div class="project-tech-row">
          ${ex.techStack.map(t => `<span class="tech-pill">${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}

      <div class="prose" style="margin-bottom:12px;">${renderParagraphs(ex.background || ex.question || '')}</div>

      <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;font-weight:700;">
        <span>📋 实现里程碑（在本地编码完成后逐项打勾）</span>
        <span class="proj-prog-text" data-proj-prog="${escapeHtml(ex.id)}">${doneSteps.size} / ${milestones.length} (${pct}%)</span>
      </div>
      <div class="project-progress-bar">
        <div class="project-progress-fill" data-proj-bar="${escapeHtml(ex.id)}" style="width:${pct}%;"></div>
      </div>

      <div class="milestone-list" data-proj-id="${escapeHtml(ex.id)}">
        ${milestones.map((m, i) => `
          <label class="milestone-item ${doneSteps.has(i) ? 'done' : ''}">
            <input type="checkbox" class="proj-milestone-cb" data-proj-id="${escapeHtml(ex.id)}" data-ms-idx="${i}" ${doneSteps.has(i) ? 'checked' : ''} />
            <span><strong>Step ${i + 1}.</strong> ${renderInline(m)}</span>
          </label>
        `).join('')}
      </div>

      ${ex.starterCode ? renderCodeBlock(ex.starterCode, ex.starterLang || ex.codeLang || 'java', '🚀 项目启动脚手架 / DDL / TODO 骨架（复制到本地即可开写）') : ''}

      ${(ex.verificationCriteria && ex.verificationCriteria.length) ? `
        <div class="project-verify-box">
          <h5>✅ 工业级验收与压测标准（自检清单）</h5>
          <ul>${ex.verificationCriteria.map(v => `<li>${renderInline(v)}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <details class="project-solution-details">
        <summary>💡 展开查看架构师参考实现代码、核心权衡与避坑复盘</summary>
        <div class="project-solution-body">
          ${ex.explanation ? `<div class="prose" style="margin-bottom:12px;">${renderParagraphs(ex.explanation)}</div>` : ''}
          ${ex.solutionCode ? renderCodeBlock(ex.solutionCode, ex.starterLang || ex.codeLang || 'java', '🏆 参考核心实现代码') : ''}
        </div>
      </details>
    </div>
  `;
}

export function renderExerciseCard(ex, indexNum = null, chapterTitle = '', savedRec = null) {
  if (ex.type === 'project') return renderProjectCard(ex, indexNum, chapterTitle, savedRec);

  const stateClass = savedRec?.status === 'correct' ? 'state-correct' : savedRec?.status === 'wrong' ? 'state-wrong' : '';
  const typeLabel = TYPE_LABELS[ex.type] || '练习题';
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  let bodyHtml = '';
  if (ex.code) {
    bodyHtml += renderCodeBlock(ex.code, ex.codeLang || 'java', '题目代码 / SQL / 抓包片段');
  }

  if (ex.type === 'single' || ex.type === 'multi') {
    bodyHtml += `
      <div class="quiz-options" data-ex-id="${escapeHtml(ex.id)}" data-type="${ex.type}">
        ${(ex.options || []).map((opt, idx) => `
          <button type="button" class="quiz-option" data-idx="${idx}">
            <span class="opt-letter">${letters[idx] || idx + 1}</span>
            <span>${renderInline(opt)}</span>
          </button>
        `).join('')}
      </div>
      ${ex.type === 'multi' ? '<div style="font-size:0.78rem;color:var(--text-muted);margin:-6px 0 10px;">提示：多选题，请选中所有正确项后点击「提交判题」。</div>' : ''}
    `;
  } else if (ex.type === 'code') {
    bodyHtml += `
      <input type="text" class="code-answer-input" data-code-input="${escapeHtml(ex.id)}"
        placeholder="${escapeHtml(ex.placeholder || '请输入修复表达式、SQL 关键字或排查命令…')}" autocomplete="off" />
    `;
  } else if (ex.type === 'scenario') {
    bodyHtml += `
      <div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:8px;">请勾选你认为属于<strong>正确根因分析或有效生产治理措施</strong>的项（排除误导做法）：</div>
      <div class="quiz-options" data-ex-id="${escapeHtml(ex.id)}" data-type="scenario">
        ${(ex.checklist || []).map((item, idx) => `
          <button type="button" class="quiz-option" data-idx="${idx}">
            <span class="opt-letter">✓</span>
            <span>${renderInline(item.text)}</span>
          </button>
        `).join('')}
      </div>
    `;
  }

  return `
    <div class="quiz-card ${stateClass}" id="card-${escapeHtml(ex.id)}" data-card-id="${escapeHtml(ex.id)}">
      <div class="quiz-meta">
        <div class="quiz-badges">
          ${indexNum !== null ? `<span class="tag">#${indexNum}</span>` : ''}
          <span class="quiz-type-badge">${typeLabel}</span>
          <span class="tag tag-diff-${escapeHtml(ex.difficulty || '中级')}">${escapeHtml(ex.difficulty || '中级')}</span>
          ${(ex.tags || []).slice(0, 3).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
          ${savedRec?.status === 'correct' ? '<span class="tag" style="background:var(--accent-soft);color:var(--accent-text);">✓ 已掌握</span>' : ''}
          ${savedRec?.status === 'wrong' ? '<span class="tag" style="background:var(--red-soft);color:var(--red);">✗ 错题待复习</span>' : ''}
        </div>
        <div class="quiz-source">
          ${chapterTitle ? `<a href="#/chapter/${escapeHtml(ex.chapterId)}">${escapeHtml(chapterTitle)}</a> · ` : ''}
          ${escapeHtml(ex.source || '')}
        </div>
      </div>

      <div class="quiz-question">${renderInline(ex.question)}</div>
      ${bodyHtml}

      <div class="quiz-actions">
        <button type="button" class="btn btn-primary btn-sm btn-submit-ex" data-ex-id="${escapeHtml(ex.id)}">提交判题</button>
        ${ex.hint ? `<button type="button" class="btn btn-ghost btn-sm btn-hint-ex" data-ex-id="${escapeHtml(ex.id)}">💡 查看提示</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm btn-reveal-ex" data-ex-id="${escapeHtml(ex.id)}">查看完整解析</button>
        <button type="button" class="btn btn-ghost btn-sm btn-reset-ex" data-ex-id="${escapeHtml(ex.id)}">重做</button>
      </div>

      <div class="quiz-hint-box" id="hint-${escapeHtml(ex.id)}" style="display:none;">
        <strong>💡 提示：</strong> ${renderInline(ex.hint || '')}
      </div>
      <div class="quiz-feedback-slot" id="fb-${escapeHtml(ex.id)}"></div>
    </div>
  `;
}

export function bindExerciseInteractions(container, exerciseMap, onProgressChange = () => {}) {
  bindCopyButtons(container);

  // Project Milestone checkboxes
  container.querySelectorAll('.proj-milestone-cb').forEach(cb => {
    cb.addEventListener('change', () => {
      const projId = cb.dataset.projId;
      const ex = exerciseMap.get(projId);
      if (!ex) return;
      const card = container.querySelector(`#card-${CSS.escape(projId)}`);
      const cbs = [...card.querySelectorAll('.proj-milestone-cb')];
      const checked = cbs.filter(c => c.checked).map(c => Number(c.dataset.msIdx));
      cb.closest('.milestone-item')?.classList.toggle('done', cb.checked);

      const total = (ex.milestones || []).length;
      const pct = total ? Math.round((checked.length / total) * 100) : 0;
      const bar = card.querySelector(`[data-proj-bar="${CSS.escape(projId)}"]`);
      const txt = card.querySelector(`[data-proj-prog="${CSS.escape(projId)}"]`);
      if (bar) bar.style.width = `${pct}%`;
      if (txt) txt.textContent = `${checked.length} / ${total} (${pct}%)`;

      const allDone = total > 0 && checked.length === total;
      card.classList.toggle('state-correct', allDone);

      const state = loadQuizState();
      state[projId] = {
        status: allDone ? 'correct' : (checked.length > 0 ? 'in_progress' : undefined),
        checkedMilestones: checked,
        updatedAt: Date.now()
      };
      saveQuizState(state);
      onProgressChange();
    });
  });

  // Options toggle
  container.querySelectorAll('.quiz-options').forEach(group => {
    const type = group.dataset.type;
    group.querySelectorAll('.quiz-option').forEach(btn => {
      btn.addEventListener('click', () => {
        if (type === 'single') {
          group.querySelectorAll('.quiz-option').forEach(b => b.classList.remove('selected'));
          btn.classList.add('selected');
        } else btn.classList.toggle('selected');
      });
    });
  });

  container.querySelectorAll('.btn-hint-ex').forEach(btn => {
    btn.addEventListener('click', () => {
      const box = container.querySelector(`#hint-${CSS.escape(btn.dataset.exId)}`);
      if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
    });
  });

  container.querySelectorAll('.btn-reset-ex').forEach(btn => {
    btn.addEventListener('click', () => {
      const card = container.querySelector(`#card-${CSS.escape(btn.dataset.exId)}`);
      if (!card) return;
      card.classList.remove('state-correct', 'state-wrong');
      card.querySelectorAll('.quiz-option').forEach(b => b.classList.remove('selected', 'opt-correct', 'opt-wrong'));
      const input = card.querySelector('.code-answer-input');
      if (input) input.value = '';
      const fb = card.querySelector('.quiz-feedback-slot');
      if (fb) fb.innerHTML = '';
    });
  });

  container.querySelectorAll('.btn-reveal-ex').forEach(btn => {
    btn.addEventListener('click', () => {
      const ex = exerciseMap.get(btn.dataset.exId);
      if (ex) showSolution(container, ex, null);
    });
  });

  container.querySelectorAll('.btn-submit-ex').forEach(btn => {
    btn.addEventListener('click', () => {
      const ex = exerciseMap.get(btn.dataset.exId);
      if (!ex) return;
      const card = container.querySelector(`#card-${CSS.escape(ex.id)}`);
      let isCorrect = false, userAnswered = false;

      if (ex.type === 'single') {
        const sel = card.querySelector('.quiz-option.selected');
        if (!sel) return alertSelection(card, ex.id, '请先选择一个选项再提交。');
        userAnswered = true;
        const chosen = Number(sel.dataset.idx);
        isCorrect = chosen === Number(ex.answer);
        card.querySelectorAll('.quiz-option').forEach(o => {
          o.classList.remove('opt-correct', 'opt-wrong');
          const i = Number(o.dataset.idx);
          if (i === Number(ex.answer)) o.classList.add('opt-correct');
          else if (i === chosen && !isCorrect) o.classList.add('opt-wrong');
        });
      } else if (ex.type === 'multi') {
        const sels = [...card.querySelectorAll('.quiz-option.selected')].map(o => Number(o.dataset.idx)).sort((a, b) => a - b);
        if (!sels.length) return alertSelection(card, ex.id, '请至少勾选一个选项。');
        userAnswered = true;
        const expected = [...(ex.answer || [])].map(Number).sort((a, b) => a - b);
        isCorrect = sels.length === expected.length && sels.every((v, i) => v === expected[i]);
        card.querySelectorAll('.quiz-option').forEach(o => {
          o.classList.remove('opt-correct', 'opt-wrong');
          const i = Number(o.dataset.idx);
          if (expected.includes(i)) o.classList.add('opt-correct');
          else if (sels.includes(i)) o.classList.add('opt-wrong');
        });
      } else if (ex.type === 'code') {
        const input = card.querySelector('.code-answer-input');
        const val = input ? input.value.trim() : '';
        if (!val) return alertSelection(card, ex.id, '请输入你的代码/SQL/命令答案再提交。');
        userAnswered = true;
        const normUser = normalizeAnswer(val);
        const accepted = (ex.acceptedAnswers || []).map(normalizeAnswer);
        isCorrect = accepted.some(a => normUser === a || (a.length >= 6 && normUser.includes(a)));
      } else if (ex.type === 'scenario') {
        const sels = [...card.querySelectorAll('.quiz-option.selected')].map(o => Number(o.dataset.idx)).sort((a, b) => a - b);
        if (!sels.length) return alertSelection(card, ex.id, '请勾选正确的根因与治理方案。');
        userAnswered = true;
        const expected = (ex.checklist || []).map((c, idx) => c.isKey ? idx : -1).filter(i => i >= 0);
        isCorrect = sels.length === expected.length && sels.every((v, i) => v === expected[i]);
        card.querySelectorAll('.quiz-option').forEach(o => {
          o.classList.remove('opt-correct', 'opt-wrong');
          const i = Number(o.dataset.idx);
          if (expected.includes(i)) o.classList.add('opt-correct');
          else if (sels.includes(i)) o.classList.add('opt-wrong');
        });
      }

      if (userAnswered) {
        card.classList.remove('state-correct', 'state-wrong');
        card.classList.add(isCorrect ? 'state-correct' : 'state-wrong');
        const state = loadQuizState();
        state[ex.id] = { status: isCorrect ? 'correct' : 'wrong', updatedAt: Date.now() };
        saveQuizState(state);
        showSolution(container, ex, isCorrect);
        onProgressChange();
      }
    });
  });

  container.querySelectorAll('.code-answer-input').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') container.querySelector(`.btn-submit-ex[data-ex-id="${CSS.escape(inp.dataset.codeInput)}"]`)?.click();
    });
  });
}

function alertSelection(card, exId, msg) {
  const fb = card.querySelector(`#fb-${CSS.escape(exId)}`);
  if (fb) fb.innerHTML = `<div class="quiz-feedback err">${escapeHtml(msg)}</div>`;
}

function showSolution(container, ex, isCorrect) {
  const fb = container.querySelector(`#fb-${CSS.escape(ex.id)}`);
  if (!fb) return;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  let answerSummary = '';
  if (ex.type === 'single') answerSummary = `正确答案：<strong>${letters[ex.answer]}</strong>`;
  else if (ex.type === 'multi') answerSummary = `正确答案：<strong>${(ex.answer || []).map(i => letters[i]).join('、')}</strong>`;
  else if (ex.type === 'code') answerSummary = `参考答案：<code>${escapeHtml((ex.acceptedAnswers || [])[0] || '')}</code>`;
  else if (ex.type === 'scenario') {
    const keys = (ex.checklist || []).map((c, idx) => c.isKey ? `第 ${idx + 1} 项` : null).filter(Boolean);
    answerSummary = `架构师标准勾选：<strong>${keys.join('、')}</strong>`;
  }

  let headerText = '📖 完整答案与深度解析';
  let cls = 'ok';
  if (isCorrect === true) headerText = '✅ 回答正确！底层逻辑扎实';
  else if (isCorrect === false) { headerText = '❌ 回答有偏差，已收入错题本 — 请细看底层原理'; cls = 'err'; }

  fb.innerHTML = `
    <div class="quiz-feedback ${cls}">
      <div class="quiz-feedback-title">${headerText}（${answerSummary}）</div>
      <div class="prose">${renderParagraphs(ex.explanation || '')}</div>
      ${ex.solutionCode ? renderCodeBlock(ex.solutionCode, ex.codeLang || 'java', '标准修复 / 参考代码') : ''}
    </div>
  `;
  bindCopyButtons(fb);
}

export function renderExerciseArena(container, catalog, onProgressChange, initialFilter = {}) {
  const allExercises = catalog.allExercises;
  const exerciseMap = new Map(allExercises.map(e => [e.id, e]));
  const chapterTitleMap = new Map(catalog.allChapters.map(c => [c.id, c.title]));

  const filters = {
    moduleId: initialFilter.moduleId || 'all',
    type: initialFilter.type || 'project', // Default highlight: Hands-on Project Implementations!
    difficulty: initialFilter.difficulty || 'all',
    status: initialFilter.status || 'all',
    mockMode: false,
    mockIds: [],
    mockSeconds: 0,
    mockTimer: null
  };

  function stopMockTimer() {
    if (filters.mockTimer) { clearInterval(filters.mockTimer); filters.mockTimer = null; }
  }

  function render() {
    const quizState = loadQuizState();
    const stats = getQuizStats(allExercises);

    let list = allExercises;
    if (filters.mockMode) {
      list = filters.mockIds.map(id => exerciseMap.get(id)).filter(Boolean);
    } else {
      if (filters.moduleId !== 'all') list = list.filter(e => e.moduleId === filters.moduleId);
      if (filters.type !== 'all') {
        if (filters.type === 'choice') list = list.filter(e => e.type === 'single' || e.type === 'multi');
        else list = list.filter(e => e.type === filters.type);
      }
      if (filters.difficulty !== 'all') list = list.filter(e => e.difficulty === filters.difficulty);
      if (filters.status === 'todo') list = list.filter(e => !quizState[e.id]?.status);
      else if (filters.status === 'wrong') list = list.filter(e => quizState[e.id]?.status === 'wrong');
      else if (filters.status === 'correct') list = list.filter(e => quizState[e.id]?.status === 'correct');
    }

    const counts = {
      project: allExercises.filter(e => e.type === 'project').length,
      code: allExercises.filter(e => e.type === 'code').length,
      scenario: allExercises.filter(e => e.type === 'scenario').length,
      choice: allExercises.filter(e => e.type === 'single' || e.type === 'multi').length
    };

    container.innerHTML = `
      <div class="article-wrap" style="max-width:980px;">
        <div class="arena-header">
          <div>
            <h1 style="margin:0 0 6px;font-size:1.7rem;">🏗️ 实战项目实现 & 综合排障题库</h1>
            <p style="margin:0;color:var(--text-muted);font-size:0.92rem;"><strong>以动手实现真实工程项目为核心</strong>：涵盖 ${counts.project} 个完整项目实现、${counts.code} 道代码/SQL/抓包实战、${counts.scenario} 道企业故障排查与 ${counts.choice} 道深度原理解析题。</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${filters.mockMode
              ? `<button class="btn btn-secondary btn-sm" id="btn-exit-mock">退出模拟测验</button>`
              : `<button class="btn btn-primary btn-sm" id="btn-start-mock">⏱️ 15 题随机排障测验</button>`
            }
            <button class="btn btn-ghost btn-sm" id="btn-clear-quiz">清空进度</button>
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-card"><div class="stat-val">${stats.projectsDone} / ${stats.projectsTotal}</div><div class="stat-label">🏗️ 实战项目已通关</div></div>
          <div class="stat-card"><div class="stat-val">${stats.correct} / ${stats.total}</div><div class="stat-label">全部实操与习题掌握</div></div>
          <div class="stat-card"><div class="stat-val" style="color:var(--red);">${stats.wrong}</div><div class="stat-label">📕 错题本待攻克</div></div>
          <div class="stat-card"><div class="stat-val">${counts.project + counts.code + counts.scenario}</div><div class="stat-label">硬核动手/排障题占比 ${Math.round(((counts.project + counts.code + counts.scenario) / Math.max(1, stats.total)) * 100)}%</div></div>
        </div>

        ${filters.mockMode ? `
          <div class="exam-banner">
            <div>
              <strong>🎯 模拟大厂后端架构师排障测验</strong>
              <div style="font-size:0.82rem;color:var(--text-secondary);">共 ${list.length} 道跨模块随机抽题，逐题提交实时判题。</div>
            </div>
            <div class="exam-timer" id="mock-timer-val">00:00</div>
          </div>
        ` : `
          <div class="labs-tabs" style="margin-bottom:14px;">
            <button class="lab-tab-btn ${filters.type === 'project' ? 'active' : ''}" data-qtype="project">🏗️ 实战项目实现 (${counts.project})</button>
            <button class="lab-tab-btn ${filters.type === 'code' ? 'active' : ''}" data-qtype="code">💻 代码/SQL/命令实战 (${counts.code})</button>
            <button class="lab-tab-btn ${filters.type === 'scenario' ? 'active' : ''}" data-qtype="scenario">🚨 生产故障/架构演练 (${counts.scenario})</button>
            <button class="lab-tab-btn ${filters.type === 'choice' ? 'active' : ''}" data-qtype="choice">📝 概念深挖题 (${counts.choice})</button>
            <button class="lab-tab-btn ${filters.type === 'all' ? 'active' : ''}" data-qtype="all">🌐 全部 (${stats.total})</button>
          </div>

          <div class="filter-bar">
            <select class="filter-select" id="f-mod">
              <option value="all">全部专题模块 (${catalog.modules.length} 大模块)</option>
              ${catalog.modules.map(m => `<option value="${m.id}" ${filters.moduleId === m.id ? 'selected' : ''}>${m.number}. ${escapeHtml(m.title)}</option>`).join('')}
            </select>
            <select class="filter-select" id="f-diff">
              <option value="all" ${filters.difficulty === 'all' ? 'selected' : ''}>全部难度</option>
              <option value="入门" ${filters.difficulty === '入门' ? 'selected' : ''}>入门</option>
              <option value="中级" ${filters.difficulty === '中级' ? 'selected' : ''}>中级</option>
              <option value="高级" ${filters.difficulty === '高级' ? 'selected' : ''}>高级</option>
              <option value="专家" ${filters.difficulty === '专家' ? 'selected' : ''}>专家</option>
            </select>
            <select class="filter-select" id="f-status">
              <option value="all" ${filters.status === 'all' ? 'selected' : ''}>全部状态</option>
              <option value="todo" ${filters.status === 'todo' ? 'selected' : ''}>未完成</option>
              <option value="wrong" ${filters.status === 'wrong' ? 'selected' : ''}>📕 错题本 (${stats.wrong})</option>
              <option value="correct" ${filters.status === 'correct' ? 'selected' : ''}>✅ 已掌握 (${stats.correct})</option>
            </select>
            <span style="margin-left:auto;font-size:0.82rem;color:var(--text-muted);">当前展示：<strong>${list.length}</strong> 项</span>
          </div>
        `}

        <div id="arena-list">
          ${list.length === 0
            ? `<div class="quiz-card" style="text-align:center;padding:42px 20px;color:var(--text-muted);">当前筛选下暂无条目，切换模块或题型标签即可查看。</div>`
            : list.map((ex, idx) => renderExerciseCard(ex, idx + 1, chapterTitleMap.get(ex.chapterId) || '', quizState[ex.id])).join('')
          }
        </div>
      </div>
    `;

    container.querySelectorAll('[data-qtype]').forEach(b => {
      b.onclick = () => { filters.type = b.dataset.qtype; render(); };
    });
    container.querySelector('#f-mod')?.addEventListener('change', e => { filters.moduleId = e.target.value; render(); });
    container.querySelector('#f-diff')?.addEventListener('change', e => { filters.difficulty = e.target.value; render(); });
    container.querySelector('#f-status')?.addEventListener('change', e => { filters.status = e.target.value; render(); });

    container.querySelector('#btn-start-mock')?.addEventListener('click', () => {
      const pool = allExercises.filter(e => e.type !== 'project');
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 15);
      filters.mockMode = true;
      filters.mockIds = shuffled.map(e => e.id);
      filters.mockSeconds = 0;
      stopMockTimer();
      render();
      filters.mockTimer = setInterval(() => {
        filters.mockSeconds++;
        const el = document.getElementById('mock-timer-val');
        if (!el) return stopMockTimer();
        el.textContent = `${String(Math.floor(filters.mockSeconds / 60)).padStart(2, '0')}:${String(filters.mockSeconds % 60).padStart(2, '0')}`;
      }, 1000);
    });

    container.querySelector('#btn-exit-mock')?.addEventListener('click', () => { stopMockTimer(); filters.mockMode = false; render(); });
    container.querySelector('#btn-clear-quiz')?.addEventListener('click', () => {
      if (confirm('确定清空全部项目里程碑与刷题记录吗？')) { saveQuizState({}); onProgressChange(); render(); }
    });

    bindExerciseInteractions(container, exerciseMap, onProgressChange);
  }

  render();
  return () => stopMockTimer();
}
