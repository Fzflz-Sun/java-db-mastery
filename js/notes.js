// Reader Highlighter (5 Colors) + Multimedia Thought Notes (Text + Image Paste/Upload + Mini Sketchpad)
// Storage: IndexedDB (large capacity for images) with automatic fallback & JSON/Markdown export
import { escapeHtml } from './renderer.js?v=2';

export const PEN_COLORS = [
  { id: 'yellow', name: '暖黄·重点', hex: '#facc15' },
  { id: 'green',  name: '翠绿·掌握', hex: '#34d399' },
  { id: 'blue',   name: '天蓝·架构', hex: '#38bdf8' },
  { id: 'pink',   name: '樱粉·易错', hex: '#f472b6' },
  { id: 'purple', name: '紫罗兰·思考', hex: '#a78bfa' },
];

const COLOR_MAP = Object.fromEntries(PEN_COLORS.map(c => [c.id, c]));

/* ==========================================================================
   Storage Layer (IndexedDB primary, localStorage fallback)
   ========================================================================== */
class NotesStore {
  constructor(siteKey) {
    this.dbName = `${siteKey}_notes_idb_v1`;
    this.lsKey = `${siteKey}_notes_fallback_v1`;
    this.storeName = 'notes';
    this.db = null;
    this.useFallback = false;
  }

  async open() {
    if (this.db || this.useFallback) return;
    if (!window.indexedDB) { this.useFallback = true; return; }
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            const store = db.createObjectStore(this.storeName, { keyPath: 'id' });
            store.createIndex('chapterId', 'chapterId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch {
      this.useFallback = true;
    }
  }

  async getAll() {
    await this.open();
    if (this.useFallback) {
      try { return JSON.parse(localStorage.getItem(this.lsKey) || '[]'); } catch { return []; }
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).getAll();
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)));
      req.onerror = () => reject(req.error);
    });
  }

  async put(note) {
    await this.open();
    if (this.useFallback) {
      const all = await this.getAll();
      const idx = all.findIndex(n => n.id === note.id);
      if (idx >= 0) all[idx] = note; else all.unshift(note);
      localStorage.setItem(this.lsKey, JSON.stringify(all));
      return note;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).put(note);
      tx.oncomplete = () => resolve(note);
      tx.onerror = () => reject(tx.error);
    });
  }

  async remove(id) {
    await this.open();
    if (this.useFallback) {
      const all = (await this.getAll()).filter(n => n.id !== id);
      localStorage.setItem(this.lsKey, JSON.stringify(all));
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async bulkImport(notesList) {
    await this.open();
    for (const n of notesList) {
      if (n && n.id && n.chapterId && n.quote) {
        await this.put(n);
      }
    }
  }
}

/* ==========================================================================
   Image Compression Helper (Keeps screenshots crisp yet compact)
   ========================================================================== */
function compressImageFile(blob, maxDim = 1400, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(reader.result); // fallback raw dataURL (e.g. animated gif)
      img.onload = () => {
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && blob.size < 220 * 1024) {
          return resolve(reader.result);
        }
        const scale = Math.min(1, maxDim / Math.max(width, height));
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const out = canvas.toDataURL('image/webp', quality);
        resolve(out.startsWith('data:image/webp') ? out : canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(blob);
  });
}

/* ==========================================================================
   Robust Text-Anchor Range Serialization & Restoration
   (Badge-immune TreeWalker guarantees identical offsets even with overlapping notes!)
   ========================================================================== */
function isIgnoredNode(node) {
  const p = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  return !p || Boolean(p.closest('.hl-thought-badge, button, input, textarea, select'));
}

function createCleanTextWalker(container) {
  return document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.length) return NodeFilter.FILTER_REJECT;
      return isIgnoredNode(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });
}

function extractCleanText(container) {
  const walker = createCleanTextWalker(container);
  let out = '';
  let node;
  while ((node = walker.nextNode())) out += node.nodeValue;
  return out;
}

function findAnchorContainer(node, articleRoot) {
  let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (el && el !== articleRoot) {
    if (el.id && (el.classList.contains('lesson-section') || el.classList.contains('article-header') || el.classList.contains('quiz-card'))) {
      return el;
    }
    el = el.parentElement;
  }
  return articleRoot;
}

function serializeSelection(range, articleRoot) {
  const container = findAnchorContainer(range.commonAncestorContainer, articleRoot);
  const containerId = container === articleRoot ? '__article__' : container.id;

  const walker = createCleanTextWalker(container);
  let cursor = 0;
  let startOffset = -1;
  let endOffset = -1;
  let quote = '';
  let node;

  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (range.intersectsNode(node)) {
      const s = node === range.startContainer ? range.startOffset : 0;
      const e = node === range.endContainer ? range.endOffset : len;
      if (e > s) {
        if (startOffset === -1) startOffset = cursor + s;
        endOffset = cursor + e;
        quote += node.nodeValue.slice(s, e);
      }
    }
    cursor += len;
  }

  if (startOffset === -1 || !quote.trim()) return null;

  const fullText = extractCleanText(container);
  const prefix = fullText.slice(Math.max(0, startOffset - 28), startOffset);
  const suffix = fullText.slice(endOffset, Math.min(fullText.length, endOffset + 28));

  return { containerId, startOffset, endOffset, quote, prefix, suffix };
}

function locateOffsetsInContainer(container, note) {
  const fullText = extractCleanText(container);
  const q = note.quote || '';
  if (!q) return null;

  // 1. Exact offset match (fast path)
  if (typeof note.startOffset === 'number' && fullText.slice(note.startOffset, note.startOffset + q.length) === q) {
    return { start: note.startOffset, end: note.startOffset + q.length };
  }

  // 2. Context-disambiguated search (prefix + quote + suffix)
  const candidates = [];
  let pos = fullText.indexOf(q, 0);
  while (pos !== -1) {
    candidates.push(pos);
    pos = fullText.indexOf(q, pos + 1);
  }
  if (!candidates.length) return null;
  if (candidates.length === 1) return { start: candidates[0], end: candidates[0] + q.length };

  let bestPos = candidates[0];
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    if (note.prefix && fullText.slice(Math.max(0, c - note.prefix.length), c) === note.prefix) score += 3;
    if (note.suffix && fullText.slice(c + q.length, c + q.length + note.suffix.length) === note.suffix) score += 3;
    if (typeof note.startOffset === 'number') score -= Math.abs(c - note.startOffset) / 100000;
    if (score > bestScore) { bestScore = score; bestPos = c; }
  }
  return { start: bestPos, end: bestPos + q.length };
}

function wrapTextOffsets(container, start, end, note) {
  const walker = createCleanTextWalker(container);

  const targets = [];
  let cursor = 0;
  let node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    const nodeStart = cursor;
    const nodeEnd = cursor + len;
    cursor = nodeEnd;

    if (nodeEnd <= start) continue;
    if (nodeStart >= end) break;

    const sliceStart = Math.max(0, start - nodeStart);
    const sliceEnd = Math.min(len, end - nodeStart);
    if (sliceEnd > sliceStart) {
      targets.push({ node, sliceStart, sliceEnd });
    }
  }

  if (!targets.length) return null;

  const hasThought = Boolean((note.thought && note.thought.trim()) || (note.images && note.images.length));
  let firstMark = null;
  let lastMark = null;

  for (const { node: textNode, sliceStart, sliceEnd } of targets) {
    let targetNode = textNode;
    if (sliceStart > 0) targetNode = targetNode.splitText(sliceStart);
    if (sliceEnd - sliceStart < targetNode.nodeValue.length) targetNode.splitText(sliceEnd - sliceStart);

    const mark = document.createElement('mark');
    mark.className = `user-hl hl-${note.color || 'yellow'}${hasThought ? ' has-thought' : ''}`;
    mark.dataset.noteId = note.id;
    mark.title = hasThought ? '点击查看/编辑想法与附图' : '点击更换笔色、写想法或删除标记';
    targetNode.parentNode.insertBefore(mark, targetNode);
    mark.appendChild(targetNode);
    if (!firstMark) firstMark = mark;
    lastMark = mark;
  }

  if (hasThought && lastMark) {
    const badge = document.createElement('span');
    badge.className = 'hl-thought-badge';
    badge.dataset.noteId = note.id;
    badge.textContent = (note.images && note.images.length) ? '🖼️' : '💭';
    badge.title = '点击查看想法/插图';
    lastMark.appendChild(badge);
  }

  return firstMark;
}

function unwrapAllHighlights(root) {
  if (!root) return;
  root.querySelectorAll('.hl-thought-badge').forEach(b => b.remove());
  root.querySelectorAll('mark.user-hl').forEach(mark => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  });
}

/* ==========================================================================
   Main NotesManager Controller
   ========================================================================== */
export class NotesManager {
  constructor({ siteKey, getChapterTitle, onToast }) {
    this.siteKey = siteKey;
    this.store = new NotesStore(siteKey);
    this.getChapterTitle = getChapterTitle;
    this.onToast = onToast || (() => {});
    this.notes = [];
    this.currentChapterId = null;
    this.currentArticleRoot = null;
    this.activePen = 'yellow';
    this.pendingSelection = null;
    this.pendingJumpNoteId = null;
    this.drawerFilter = { scope: 'chapter', color: 'all', onlyWithThought: false, query: '' };
    this.modalImages = []; // dataURLs currently staged in Thought Composer
    this.editingNoteId = null;
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;
    this.injectUI();
    this.notes = await this.store.getAll();
    this.updateBadgeCount();
    this.bindGlobalEvents();
  }

  updateBadgeCount() {
    const badge = document.getElementById('nav-notes-count');
    if (badge) badge.textContent = String(this.notes.length);
  }

  async applyChapterHighlights(chapterId, mainContainer) {
    await this.init();
    this.currentChapterId = chapterId;
    this.currentArticleRoot = mainContainer.querySelector('.article-wrap') || mainContainer;
    this.rerenderHighlightsInDom();

    if (this.pendingJumpNoteId) {
      const targetId = this.pendingJumpNoteId;
      this.pendingJumpNoteId = null;
      setTimeout(() => this.focusHighlight(targetId), 90);
    }
  }

  clearChapterContext() {
    this.currentChapterId = null;
    this.currentArticleRoot = null;
    this.hideSelectionToolbar();
    this.hideQuickPopover();
  }

  rerenderHighlightsInDom() {
    if (!this.currentChapterId || !this.currentArticleRoot) return;
    unwrapAllHighlights(this.currentArticleRoot);

    const chapNotes = this.notes
      .filter(n => n.chapterId === this.currentChapterId)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    for (const note of chapNotes) {
      let container = this.currentArticleRoot;
      if (note.containerId && note.containerId !== '__article__') {
        container = document.getElementById(note.containerId) || this.currentArticleRoot;
      }
      const loc = locateOffsetsInContainer(container, note) || locateOffsetsInContainer(this.currentArticleRoot, note);
      if (loc) {
        const useContainer = locateOffsetsInContainer(container, note) ? container : this.currentArticleRoot;
        wrapTextOffsets(useContainer, loc.start, loc.end, note);
      }
    }
  }

  focusHighlight(noteId) {
    const mark = document.querySelector(`mark.user-hl[data-note-id="${CSS.escape(noteId)}"]`);
    if (!mark) return;
    mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    mark.classList.add('hl-pulse');
    setTimeout(() => mark.classList.remove('hl-pulse'), 1800);
    const note = this.notes.find(n => n.id === noteId);
    if (note) setTimeout(() => this.showQuickPopover(note, mark), 260);
  }

  /* ------------------------------------------------------------------------
     DOM UI Injection (Floating Toolbar, Quick Popover, Composer Modal,
     Sketchpad, Image Lightbox, Slide-Over Notes Drawer)
     ------------------------------------------------------------------------ */
  injectUI() {
    const wrap = document.createElement('div');
    wrap.id = 'notes-ui-root';
    wrap.innerHTML = `
      <!-- 1. Floating Selection Toolbar -->
      <div class="hl-toolbar" id="hl-toolbar" role="toolbar" aria-label="划词标注工具栏">
        <div class="hl-pen-group">
          ${PEN_COLORS.map(c => `
            <button type="button" class="hl-pen-dot" data-pen="${c.id}" style="--pen:${c.hex}" title="${c.name}"></button>
          `).join('')}
        </div>
        <span class="hl-sep"></span>
        <button type="button" class="hl-action-btn" id="hl-btn-thought">💭 写想法 / 插图</button>
      </div>

      <!-- 2. Quick Popover when clicking an existing highlight -->
      <div class="hl-popover" id="hl-popover" role="dialog"></div>

      <!-- 3. Thought Composer Modal (Text + Image Paste/Upload + Mini Sketchpad) -->
      <div class="modal-overlay" id="thought-modal" aria-hidden="true">
        <div class="modal-dialog thought-dialog" role="dialog" aria-label="写想法与插图">
          <div class="thought-modal-head">
            <h3 id="thought-modal-title">💭 记下你的想法 / 插入配图</h3>
            <button type="button" class="icon-btn" id="btn-close-thought" aria-label="关闭">✕</button>
          </div>
          <div class="thought-modal-body">
            <div class="thought-quote-box" id="thought-quote-preview"></div>

            <div class="thought-pen-row">
              <span class="thought-label">标记笔颜色：</span>
              <div class="hl-pen-group" id="thought-pen-picker">
                ${PEN_COLORS.map(c => `
                  <button type="button" class="hl-pen-dot" data-modal-pen="${c.id}" style="--pen:${c.hex}" title="${c.name}"></button>
                `).join('')}
              </div>
              <span class="thought-pen-name" id="thought-pen-name">暖黄·重点</span>
            </div>

            <div class="thought-field">
              <label for="thought-textarea">文字想法（支持直接 <code>Cmd/Ctrl+V</code> 粘贴截图到此处）</label>
              <textarea id="thought-textarea" rows="4" placeholder="写下一句话总结、实战联想、踩坑经验，或直接按 Cmd/Ctrl+V 粘贴截图…"></textarea>
            </div>

            <div class="thought-img-bar">
              <label class="btn btn-secondary btn-sm" for="thought-file-input">🖼️ 上传本地图片</label>
              <input type="file" id="thought-file-input" accept="image/*" multiple style="display:none;" />
              <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-sketch">✏️ 手绘草图 / 架构图</button>
              <span class="thought-paste-hint">或拖拽图片到此区域 / 直接粘贴剪贴板图片</span>
            </div>

            <!-- Built-in Mini Sketchpad -->
            <div class="sketch-box" id="sketch-box" style="display:none;">
              <div class="sketch-tools">
                <div class="sketch-colors">
                  <button type="button" class="sk-color active" data-sk-color="#ef4444" style="background:#ef4444" title="红笔"></button>
                  <button type="button" class="sk-color" data-sk-color="#3b82f6" style="background:#3b82f6" title="蓝笔"></button>
                  <button type="button" class="sk-color" data-sk-color="#10b981" style="background:#10b981" title="绿笔"></button>
                  <button type="button" class="sk-color" data-sk-color="#f59e0b" style="background:#f59e0b" title="橙笔"></button>
                  <button type="button" class="sk-color" data-sk-color="#1e293b" style="background:#1e293b" title="黑笔"></button>
                </div>
                <label style="font-size:0.78rem;display:inline-flex;align-items:center;gap:4px;">
                  粗细 <input type="range" id="sk-size" min="1" max="10" value="3" style="width:68px;" />
                </label>
                <button type="button" class="btn btn-ghost btn-sm" id="sk-undo">↩ 撤销</button>
                <button type="button" class="btn btn-ghost btn-sm" id="sk-clear">清空</button>
                <button type="button" class="btn btn-primary btn-sm" id="sk-insert" style="margin-left:auto;">✓ 插入此草图到想法</button>
              </div>
              <canvas id="sketch-canvas" class="sketch-canvas" width="600" height="280"></canvas>
            </div>

            <!-- Attached Images Preview Grid -->
            <div class="thought-img-grid" id="thought-img-grid"></div>
          </div>

          <div class="thought-modal-foot">
            <button type="button" class="btn btn-ghost btn-sm" id="btn-delete-in-modal" style="display:none;color:var(--red);">🗑️ 删除此条笔记</button>
            <div style="margin-left:auto;display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-thought">取消</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-save-thought">💾 保存标记与想法</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 4. Slide-Over Notes Drawer -->
      <div class="notes-drawer-backdrop" id="notes-drawer-backdrop"></div>
      <aside class="notes-drawer" id="notes-drawer" aria-label="我的学习笔记">
        <div class="notes-drawer-head">
          <div>
            <h3>📒 我的划线与想法笔记</h3>
            <div class="notes-drawer-sub" id="notes-drawer-sub">支持 5 色笔标记、文字想法、截图与手绘草图</div>
          </div>
          <button type="button" class="icon-btn" id="btn-close-drawer" aria-label="关闭笔记抽屉">✕</button>
        </div>

        <div class="notes-drawer-controls">
          <div class="notes-scope-tabs">
            <button type="button" class="notes-scope-btn active" data-scope="chapter">本章节</button>
            <button type="button" class="notes-scope-btn" data-scope="all">全站笔记</button>
          </div>
          <input type="text" id="notes-search-input" class="sidebar-filter" placeholder="搜索摘录原文或我的想法…" autocomplete="off" />
          <div class="notes-filter-row">
            <div class="hl-pen-group" id="drawer-color-filter">
              <button type="button" class="notes-pill active" data-fcolor="all">全部</button>
              ${PEN_COLORS.map(c => `<button type="button" class="hl-pen-dot" data-fcolor="${c.id}" style="--pen:${c.hex}" title="筛选${c.name}"></button>`).join('')}
            </div>
            <label class="notes-only-check">
              <input type="checkbox" id="notes-only-thought" /> 仅看带想法/图
            </label>
          </div>
        </div>

        <div class="notes-drawer-list" id="notes-drawer-list"></div>

        <div class="notes-drawer-foot">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-export-md" title="导出可读 Markdown 笔记">📄 导出 MD</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-export-json" title="导出完整备份（含所有图片）">💾 备份 JSON</button>
          <label class="btn btn-ghost btn-sm" for="notes-import-input" title="导入之前备份的 JSON 笔记">📥 导入</label>
          <input type="file" id="notes-import-input" accept="application/json" style="display:none;" />
        </div>
      </aside>

      <!-- 5. Image Lightbox Modal -->
      <div class="modal-overlay lightbox-overlay" id="img-lightbox" aria-hidden="true">
        <img id="lightbox-img" alt="笔记配图大图预览" />
        <button type="button" class="lightbox-close" id="btn-close-lightbox" aria-label="关闭预览">✕</button>
      </div>
    `;
    document.body.appendChild(wrap);
    this.initSketchpad();
  }

  /* ------------------------------------------------------------------------
     Built-in Mini Sketchpad (Supports Mouse & Touch Drawing + Undo)
     ------------------------------------------------------------------------ */
  initSketchpad() {
    const canvas = document.getElementById('sketch-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let drawing = false;
    let color = '#ef4444';
    let size = 3;
    const history = [];

    const fillCanvasBg = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    fillCanvasBg();
    history.push(canvas.toDataURL());

    const getPos = e => {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: (clientX - rect.left) * (canvas.width / rect.width),
        y: (clientY - rect.top) * (canvas.height / rect.height)
      };
    };

    const startDraw = e => {
      e.preventDefault();
      drawing = true;
      const { x, y } = getPos(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
    };

    const moveDraw = e => {
      if (!drawing) return;
      e.preventDefault();
      const { x, y } = getPos(e);
      ctx.lineTo(x, y);
      ctx.stroke();
    };

    const endDraw = () => {
      if (!drawing) return;
      drawing = false;
      ctx.closePath();
      history.push(canvas.toDataURL());
      if (history.length > 25) history.shift();
    };

    canvas.addEventListener('mousedown', startDraw);
    canvas.addEventListener('mousemove', moveDraw);
    window.addEventListener('mouseup', endDraw);
    canvas.addEventListener('touchstart', startDraw, { passive: false });
    canvas.addEventListener('touchmove', moveDraw, { passive: false });
    canvas.addEventListener('touchend', endDraw);

    document.querySelectorAll('.sk-color').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.sk-color').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        color = btn.dataset.skColor;
      });
    });

    document.getElementById('sk-size')?.addEventListener('input', e => { size = Number(e.target.value); });

    document.getElementById('sk-clear')?.addEventListener('click', () => {
      fillCanvasBg();
      history.push(canvas.toDataURL());
    });

    document.getElementById('sk-undo')?.addEventListener('click', () => {
      if (history.length <= 1) return;
      history.pop();
      const prev = history[history.length - 1];
      const img = new Image();
      img.onload = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0); };
      img.src = prev;
    });

    document.getElementById('sk-insert')?.addEventListener('click', () => {
      const dataUrl = canvas.toDataURL('image/webp', 0.88);
      this.modalImages.push(dataUrl.startsWith('data:image/webp') ? dataUrl : canvas.toDataURL('image/png'));
      this.renderModalImageGrid();
      fillCanvasBg();
      history.length = 0;
      history.push(canvas.toDataURL());
      document.getElementById('sketch-box').style.display = 'none';
      this.onToast('🎨 已将手绘草图添加到想法');
    });
  }

  /* ------------------------------------------------------------------------
     Global Event Listeners
     ------------------------------------------------------------------------ */
  bindGlobalEvents() {
    // 1. Text selection detection inside article area
    const onSelectEnd = e => {
      if (e.target.closest?.('#notes-ui-root, .topbar, .sidebar, .toc-panel, input, textarea, button')) return;
      setTimeout(() => this.handleSelectionChange(), 15);
    };
    document.addEventListener('mouseup', onSelectEnd);
    document.addEventListener('touchend', onSelectEnd);

    // 2. Click on existing highlights / outside dismissal
    document.addEventListener('mousedown', e => {
      const toolbar = document.getElementById('hl-toolbar');
      const popover = document.getElementById('hl-popover');
      if (toolbar && !toolbar.contains(e.target)) this.hideSelectionToolbar();
      if (popover && !popover.contains(e.target) && !e.target.closest?.('mark.user-hl, .hl-thought-badge')) {
        this.hideQuickPopover();
      }
    });

    document.addEventListener('click', e => {
      const target = e.target.closest?.('mark.user-hl, .hl-thought-badge');
      if (!target) return;
      // Don't hijack if user just dragged a text selection
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;
      const noteId = target.dataset.noteId;
      const note = this.notes.find(n => n.id === noteId);
      if (note) {
        e.stopPropagation();
        this.showQuickPopover(note, target);
      }
    });

    // 3. Floating toolbar pen clicks (instant highlight!)
    document.querySelectorAll('#hl-toolbar .hl-pen-dot').forEach(btn => {
      btn.addEventListener('mousedown', e => e.preventDefault()); // keep selection alive until click
      btn.addEventListener('click', async () => {
        if (!this.pendingSelection) return;
        this.activePen = btn.dataset.pen;
        await this.createHighlightOnly(this.pendingSelection, this.activePen);
      });
    });

    // 4. Floating toolbar "Write Thought / Image" click
    const thoughtBtn = document.getElementById('hl-btn-thought');
    thoughtBtn?.addEventListener('mousedown', e => e.preventDefault());
    thoughtBtn?.addEventListener('click', () => {
      if (!this.pendingSelection) return;
      const selData = this.pendingSelection;
      this.hideSelectionToolbar();
      window.getSelection()?.removeAllRanges();
      this.openThoughtModal({ selection: selData, color: this.activePen });
    });

    // 5. Thought modal controls
    document.getElementById('btn-close-thought')?.addEventListener('click', () => this.closeThoughtModal());
    document.getElementById('btn-cancel-thought')?.addEventListener('click', () => this.closeThoughtModal());
    document.getElementById('thought-modal')?.addEventListener('click', e => {
      if (e.target.id === 'thought-modal') this.closeThoughtModal();
    });

    document.querySelectorAll('#thought-pen-picker .hl-pen-dot').forEach(btn => {
      btn.addEventListener('click', () => this.setModalPen(btn.dataset.modalPen));
    });

    document.getElementById('btn-toggle-sketch')?.addEventListener('click', () => {
      const box = document.getElementById('sketch-box');
      if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
    });

    // Image file input
    document.getElementById('thought-file-input')?.addEventListener('change', async e => {
      const files = [...(e.target.files || [])];
      await this.addImageFilesToModal(files);
      e.target.value = '';
    });

    // Clipboard paste inside thought modal
    const modalEl = document.getElementById('thought-modal');
    modalEl?.addEventListener('paste', async e => {
      const items = [...(e.clipboardData?.items || [])];
      const imgFiles = items.filter(it => it.type.startsWith('image/')).map(it => it.getAsFile()).filter(Boolean);
      if (imgFiles.length) {
        e.preventDefault();
        await this.addImageFilesToModal(imgFiles);
      }
    });

    // Drag & Drop images into thought modal
    modalEl?.addEventListener('dragover', e => { e.preventDefault(); });
    modalEl?.addEventListener('drop', async e => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
      if (files.length) await this.addImageFilesToModal(files);
    });

    // Save / Delete inside modal
    document.getElementById('btn-save-thought')?.addEventListener('click', () => this.saveThoughtFromModal());
    document.getElementById('btn-delete-in-modal')?.addEventListener('click', async () => {
      if (!this.editingNoteId) return;
      await this.deleteNote(this.editingNoteId);
      this.closeThoughtModal();
    });

    // 6. Topbar Notes Drawer button
    document.getElementById('btn-open-notes')?.addEventListener('click', () => this.openDrawer());
    document.getElementById('btn-close-drawer')?.addEventListener('click', () => this.closeDrawer());
    document.getElementById('notes-drawer-backdrop')?.addEventListener('click', () => this.closeDrawer());

    // Drawer filters
    document.querySelectorAll('.notes-scope-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.notes-scope-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.drawerFilter.scope = btn.dataset.scope;
        this.renderDrawerList();
      });
    });

    document.getElementById('notes-search-input')?.addEventListener('input', e => {
      this.drawerFilter.query = e.target.value;
      this.renderDrawerList();
    });

    document.querySelectorAll('#drawer-color-filter [data-fcolor]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#drawer-color-filter [data-fcolor]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.drawerFilter.color = btn.dataset.fcolor;
        this.renderDrawerList();
      });
    });

    document.getElementById('notes-only-thought')?.addEventListener('change', e => {
      this.drawerFilter.onlyWithThought = e.target.checked;
      this.renderDrawerList();
    });

    // Export / Import
    document.getElementById('btn-export-md')?.addEventListener('click', () => this.exportMarkdown());
    document.getElementById('btn-export-json')?.addEventListener('click', () => this.exportJson());
    document.getElementById('notes-import-input')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      await this.importJsonFile(file);
      e.target.value = '';
    });

    // Lightbox close
    document.getElementById('btn-close-lightbox')?.addEventListener('click', () => this.closeLightbox());
    document.getElementById('img-lightbox')?.addEventListener('click', e => {
      if (e.target.id === 'img-lightbox') this.closeLightbox();
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this.closeLightbox();
        this.closeThoughtModal();
        this.hideQuickPopover();
        this.hideSelectionToolbar();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Selection Toolbar Logic
     ------------------------------------------------------------------------ */
  handleSelectionChange() {
    if (!this.currentChapterId || !this.currentArticleRoot) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      this.hideSelectionToolbar();
      return;
    }

    const range = sel.getRangeAt(0);
    const text = range.toString().trim();
    if (!text || text.length < 1) {
      this.hideSelectionToolbar();
      return;
    }

    // Must be inside the current tutorial article area
    if (!this.currentArticleRoot.contains(range.commonAncestorContainer)) {
      this.hideSelectionToolbar();
      return;
    }
    // Ignore selections inside buttons / inputs / existing popups
    const anchorEl = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
    if (anchorEl?.closest('button, input, textarea, select, .quiz-actions, .code-header')) {
      this.hideSelectionToolbar();
      return;
    }

    const serialized = serializeSelection(range, this.currentArticleRoot);
    if (!serialized) return;
    this.pendingSelection = serialized;

    const rect = range.getBoundingClientRect();
    const tb = document.getElementById('hl-toolbar');
    if (!tb || (rect.width === 0 && rect.height === 0)) return;

    tb.classList.add('open');
    const tbRect = tb.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tbRect.width / 2;
    left = Math.max(10, Math.min(window.innerWidth - tbRect.width - 10, left));
    let top = rect.top - tbRect.height - 10;
    if (top < 68) top = rect.bottom + 10;

    tb.style.left = `${left}px`;
    tb.style.top = `${top}px`;
  }

  hideSelectionToolbar() {
    document.getElementById('hl-toolbar')?.classList.remove('open');
    this.pendingSelection = null;
  }

  /* ------------------------------------------------------------------------
     CRUD Operations
     ------------------------------------------------------------------------ */
  async createHighlightOnly(selData, color) {
    const note = {
      id: 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      chapterId: this.currentChapterId,
      chapterTitle: this.getChapterTitle(this.currentChapterId) || this.currentChapterId,
      containerId: selData.containerId,
      startOffset: selData.startOffset,
      endOffset: selData.endOffset,
      quote: selData.quote,
      prefix: selData.prefix,
      suffix: selData.suffix,
      color,
      thought: '',
      images: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    await this.store.put(note);
    this.notes.unshift(note);
    this.updateBadgeCount();
    this.hideSelectionToolbar();
    window.getSelection()?.removeAllRanges();
    this.rerenderHighlightsInDom();
    this.onToast(`🖍️ 已用「${COLOR_MAP[color]?.name || color}」标记`);
  }

  async deleteNote(id) {
    await this.store.remove(id);
    this.notes = this.notes.filter(n => n.id !== id);
    this.updateBadgeCount();
    this.hideQuickPopover();
    this.rerenderHighlightsInDom();
    if (document.getElementById('notes-drawer')?.classList.contains('open')) this.renderDrawerList();
    this.onToast('🗑️ 已删除标记与想法');
  }

  async updateNoteColor(id, newColor) {
    const note = this.notes.find(n => n.id === id);
    if (!note) return;
    note.color = newColor;
    note.updatedAt = Date.now();
    await this.store.put(note);
    this.rerenderHighlightsInDom();
    const mark = document.querySelector(`mark.user-hl[data-note-id="${CSS.escape(id)}"]`);
    if (mark) this.showQuickPopover(note, mark);
    if (document.getElementById('notes-drawer')?.classList.contains('open')) this.renderDrawerList();
  }

  /* ------------------------------------------------------------------------
     Quick Popover for Existing Highlight
     ------------------------------------------------------------------------ */
  showQuickPopover(note, anchorEl) {
    const pop = document.getElementById('hl-popover');
    if (!pop) return;
    const hasThought = Boolean((note.thought && note.thought.trim()) || (note.images && note.images.length));

    pop.innerHTML = `
      <div class="hl-pop-top">
        <div class="hl-pen-group">
          ${PEN_COLORS.map(c => `
            <button type="button" class="hl-pen-dot ${note.color === c.id ? 'active' : ''}" data-pop-pen="${c.id}" style="--pen:${c.hex}" title="换为${c.name}"></button>
          `).join('')}
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="btn btn-primary btn-sm" id="pop-edit-btn">${hasThought ? '✏️ 编辑想法' : '💭 写想法/插图'}</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pop-del-btn" title="删除标记">🗑️</button>
        </div>
      </div>
      ${hasThought ? `
        <div class="hl-pop-body">
          ${note.thought ? `<div class="hl-pop-text">${escapeHtml(note.thought).replace(/\n/g, '<br/>')}</div>` : ''}
          ${(note.images && note.images.length) ? `
            <div class="hl-pop-imgs">
              ${note.images.map((src, i) => `<img src="${src}" class="hl-pop-thumb" data-zoom-src="${i}" alt="想法附图" />`).join('')}
            </div>
          ` : ''}
        </div>
      ` : `<div class="hl-pop-empty">仅荧光笔高亮标记 · 点击上方「写想法/插图」补充文字或图片</div>`}
    `;

    pop.classList.add('open');
    const rect = anchorEl.getBoundingClientRect();
    const pRect = pop.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - pRect.width / 2;
    left = Math.max(12, Math.min(window.innerWidth - pRect.width - 12, left));
    let top = rect.bottom + 10;
    if (top + pRect.height > window.innerHeight - 12) {
      top = Math.max(68, rect.top - pRect.height - 10);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    pop.querySelectorAll('[data-pop-pen]').forEach(b => {
      b.addEventListener('click', () => this.updateNoteColor(note.id, b.dataset.popPen));
    });
    pop.querySelector('#pop-edit-btn')?.addEventListener('click', () => {
      this.hideQuickPopover();
      this.openThoughtModal({ existingNote: note });
    });
    pop.querySelector('#pop-del-btn')?.addEventListener('click', () => this.deleteNote(note.id));
    pop.querySelectorAll('.hl-pop-thumb').forEach(img => {
      img.addEventListener('click', () => this.openLightbox(note.images[Number(img.dataset.zoomSrc)]));
    });
  }

  hideQuickPopover() {
    document.getElementById('hl-popover')?.classList.remove('open');
  }

  /* ------------------------------------------------------------------------
     Thought Composer Modal (Text + Image Paste/Upload + Sketchpad)
     ------------------------------------------------------------------------ */
  openThoughtModal({ selection = null, existingNote = null, color = 'yellow' }) {
    const modal = document.getElementById('thought-modal');
    if (!modal) return;

    this.editingNoteId = existingNote ? existingNote.id : null;
    this.stagedSelection = selection;
    this.modalImages = existingNote ? [...(existingNote.images || [])] : [];

    const quote = existingNote ? existingNote.quote : (selection?.quote || '');
    const useColor = existingNote ? (existingNote.color || 'yellow') : color;

    document.getElementById('thought-modal-title').textContent = existingNote ? '✏️ 编辑标记与想法' : '💭 写下你的想法 / 插入配图';
    const preview = document.getElementById('thought-quote-preview');
    preview.textContent = quote.length > 220 ? quote.slice(0, 220) + '…' : quote;
    preview.className = `thought-quote-box border-${useColor}`;

    document.getElementById('thought-textarea').value = existingNote ? (existingNote.thought || '') : '';
    document.getElementById('btn-delete-in-modal').style.display = existingNote ? 'inline-flex' : 'none';
    document.getElementById('sketch-box').style.display = 'none';

    this.setModalPen(useColor);
    this.renderModalImageGrid();

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => document.getElementById('thought-textarea')?.focus(), 40);
  }

  setModalPen(colorId) {
    this.modalPen = colorId;
    document.querySelectorAll('#thought-pen-picker .hl-pen-dot').forEach(b => {
      b.classList.toggle('active', b.dataset.modalPen === colorId);
    });
    const nameEl = document.getElementById('thought-pen-name');
    if (nameEl) nameEl.textContent = COLOR_MAP[colorId]?.name || colorId;
    const preview = document.getElementById('thought-quote-preview');
    if (preview) preview.className = `thought-quote-box border-${colorId}`;
  }

  async addImageFilesToModal(files) {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      const compressed = await compressImageFile(f);
      this.modalImages.push(compressed);
    }
    this.renderModalImageGrid();
    this.onToast(`🖼️ 已添加 ${files.length} 张图片`);
  }

  renderModalImageGrid() {
    const grid = document.getElementById('thought-img-grid');
    if (!grid) return;
    if (!this.modalImages.length) {
      grid.innerHTML = '';
      return;
    }
    grid.innerHTML = this.modalImages.map((src, idx) => `
      <div class="thought-img-item">
        <img src="${src}" alt="想法附图 ${idx + 1}" data-preview-idx="${idx}" />
        <button type="button" class="thought-img-del" data-del-img="${idx}" title="移除图片">✕</button>
      </div>
    `).join('');

    grid.querySelectorAll('[data-preview-idx]').forEach(img => {
      img.addEventListener('click', () => this.openLightbox(this.modalImages[Number(img.dataset.previewIdx)]));
    });
    grid.querySelectorAll('[data-del-img]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.modalImages.splice(Number(btn.dataset.delImg), 1);
        this.renderModalImageGrid();
      });
    });
  }

  async saveThoughtFromModal() {
    const thought = (document.getElementById('thought-textarea')?.value || '').trim();
    const color = this.modalPen || this.activePen || 'yellow';
    this.activePen = color;

    if (this.editingNoteId) {
      const note = this.notes.find(n => n.id === this.editingNoteId);
      if (note) {
        note.color = color;
        note.thought = thought;
        note.images = [...this.modalImages];
        note.updatedAt = Date.now();
        await this.store.put(note);
      }
    } else if (this.stagedSelection) {
      const sel = this.stagedSelection;
      const note = {
        id: 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        chapterId: this.currentChapterId,
        chapterTitle: this.getChapterTitle(this.currentChapterId) || this.currentChapterId,
        containerId: sel.containerId,
        startOffset: sel.startOffset,
        endOffset: sel.endOffset,
        quote: sel.quote,
        prefix: sel.prefix,
        suffix: sel.suffix,
        color,
        thought,
        images: [...this.modalImages],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await this.store.put(note);
      this.notes.unshift(note);
    }

    this.updateBadgeCount();
    this.closeThoughtModal();
    this.rerenderHighlightsInDom();
    if (document.getElementById('notes-drawer')?.classList.contains('open')) this.renderDrawerList();
    this.onToast('💾 标记与想法已保存！');
  }

  closeThoughtModal() {
    const modal = document.getElementById('thought-modal');
    modal?.classList.remove('open');
    modal?.setAttribute('aria-hidden', 'true');
    this.editingNoteId = null;
    this.stagedSelection = null;
    this.modalImages = [];
  }

  /* ------------------------------------------------------------------------
     Notes Drawer & Export / Import
     ------------------------------------------------------------------------ */
  openDrawer() {
    // If not inside a chapter, default to "all" scope
    if (!this.currentChapterId) {
      this.drawerFilter.scope = 'all';
      document.querySelectorAll('.notes-scope-btn').forEach(b => b.classList.toggle('active', b.dataset.scope === 'all'));
    }
    document.getElementById('notes-drawer')?.classList.add('open');
    document.getElementById('notes-drawer-backdrop')?.classList.add('open');
    this.renderDrawerList();
  }

  closeDrawer() {
    document.getElementById('notes-drawer')?.classList.remove('open');
    document.getElementById('notes-drawer-backdrop')?.classList.remove('open');
  }

  renderDrawerList() {
    const listEl = document.getElementById('notes-drawer-list');
    const subEl = document.getElementById('notes-drawer-sub');
    if (!listEl) return;

    const q = this.drawerFilter.query.trim().toLowerCase();
    let list = [...this.notes];
    if (this.drawerFilter.scope === 'chapter' && this.currentChapterId) {
      list = list.filter(n => n.chapterId === this.currentChapterId);
    }
    if (this.drawerFilter.color !== 'all') {
      list = list.filter(n => n.color === this.drawerFilter.color);
    }
    if (this.drawerFilter.onlyWithThought) {
      list = list.filter(n => (n.thought && n.thought.trim()) || (n.images && n.images.length));
    }
    if (q) {
      list = list.filter(n => `${n.quote} ${n.thought || ''} ${n.chapterTitle || ''}`.toLowerCase().includes(q));
    }

    if (subEl) subEl.textContent = `共 ${this.notes.length} 条记录 · 当前筛选展示 ${list.length} 条`;

    if (!list.length) {
      listEl.innerHTML = `
        <div class="notes-empty">
          <div style="font-size:2rem;margin-bottom:8px;">🖍️</div>
          <strong>${this.notes.length ? '当前筛选条件下暂无笔记' : '还没有任何划线或想法'}</strong>
          <p>在任意教程正文、表格或代码块中<strong>用鼠标选中任意文字</strong>，即可用 5 色笔高亮标记，或写下文字想法、粘贴截图、手绘架构草图！</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = list.map(n => {
      const timeStr = new Date(n.updatedAt || n.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const chTitle = this.getChapterTitle(n.chapterId) || n.chapterTitle || n.chapterId;
      return `
        <div class="note-card border-${escapeHtml(n.color || 'yellow')}">
          <div class="note-card-head">
            <button type="button" class="note-chap-jump" data-jump-chap="${escapeHtml(n.chapterId)}" data-jump-note="${escapeHtml(n.id)}" title="定位到原文划线处">
              📖 ${escapeHtml(chTitle)}
            </button>
            <span class="note-time">${timeStr}</span>
          </div>
          <div class="note-quote" data-jump-chap="${escapeHtml(n.chapterId)}" data-jump-note="${escapeHtml(n.id)}">
            ${escapeHtml(n.quote.length > 160 ? n.quote.slice(0, 160) + '…' : n.quote)}
          </div>
          ${n.thought ? `<div class="note-thought">${escapeHtml(n.thought).replace(/\n/g, '<br/>')}</div>` : ''}
          ${(n.images && n.images.length) ? `
            <div class="hl-pop-imgs" style="margin-top:8px;">
              ${n.images.map((src, i) => `<img src="${src}" class="hl-pop-thumb" data-drawer-zoom="${escapeHtml(n.id)}" data-img-i="${i}" alt="笔记配图" />`).join('')}
            </div>
          ` : ''}
          <div class="note-card-actions">
            <span class="tag" style="font-size:0.7rem;">${escapeHtml(COLOR_MAP[n.color]?.name || n.color)}</span>
            <div style="margin-left:auto;display:flex;gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" data-drawer-edit="${escapeHtml(n.id)}">✏️ 编辑</button>
              <button type="button" class="btn btn-ghost btn-sm" data-drawer-del="${escapeHtml(n.id)}">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-jump-chap]').forEach(el => {
      el.addEventListener('click', () => {
        const chapId = el.dataset.jumpChap;
        const noteId = el.dataset.jumpNote;
        this.closeDrawer();
        if (this.currentChapterId === chapId) {
          this.focusHighlight(noteId);
        } else {
          this.pendingJumpNoteId = noteId;
          if (chapId === '__books__') location.hash = '#/books';
          else if (chapId === '__roadmap__') location.hash = '#/roadmap';
          else if (chapId === '__resources__') location.hash = '#/resources';
          else location.hash = `#/chapter/${chapId}`;
        }
      });
    });

    listEl.querySelectorAll('[data-drawer-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const note = this.notes.find(n => n.id === btn.dataset.drawerEdit);
        if (note) this.openThoughtModal({ existingNote: note });
      });
    });

    listEl.querySelectorAll('[data-drawer-del]').forEach(btn => {
      btn.addEventListener('click', () => this.deleteNote(btn.dataset.drawerDel));
    });

    listEl.querySelectorAll('[data-drawer-zoom]').forEach(img => {
      img.addEventListener('click', () => {
        const note = this.notes.find(n => n.id === img.dataset.drawerZoom);
        if (note?.images?.[Number(img.dataset.imgI)]) {
          this.openLightbox(note.images[Number(img.dataset.imgI)]);
        }
      });
    });
  }

  openLightbox(src) {
    const lb = document.getElementById('img-lightbox');
    const img = document.getElementById('lightbox-img');
    if (!lb || !img) return;
    img.src = src;
    lb.classList.add('open');
    lb.setAttribute('aria-hidden', 'false');
  }

  closeLightbox() {
    const lb = document.getElementById('img-lightbox');
    lb?.classList.remove('open');
    lb?.setAttribute('aria-hidden', 'true');
  }

  exportMarkdown() {
    if (!this.notes.length) return this.onToast('暂无笔记可导出');
    const grouped = new Map();
    for (const n of this.notes) {
      const title = this.getChapterTitle(n.chapterId) || n.chapterTitle || n.chapterId;
      if (!grouped.has(title)) grouped.set(title, []);
      grouped.get(title).push(n);
    }
    const lines = [`# 学习划线与想法笔记 (${new Date().toLocaleDateString('zh-CN')})\n`];
    for (const [chapTitle, items] of grouped.entries()) {
      lines.push(`## ${chapTitle}\n`);
      for (const n of items) {
        lines.push(`> **[${COLOR_MAP[n.color]?.name || n.color}]** ${n.quote.replace(/\n/g, ' ')}\n`);
        if (n.thought) lines.push(`- **💭 我的想法**：${n.thought}\n`);
        if (n.images && n.images.length) lines.push(`- **🖼️ 附图数量**：${n.images.length} 张（完整图片请使用「备份 JSON」导出）\n`);
        lines.push('');
      }
    }
    this.downloadFile(lines.join('\n'), `${this.siteKey}-notes-${Date.now()}.md`, 'text/markdown;charset=utf-8');
    this.onToast('📄 Markdown 笔记已导出');
  }

  exportJson() {
    if (!this.notes.length) return this.onToast('暂无笔记可备份');
    const payload = JSON.stringify({ siteKey: this.siteKey, exportedAt: new Date().toISOString(), notes: this.notes }, null, 2);
    this.downloadFile(payload, `${this.siteKey}-notes-backup-${Date.now()}.json`, 'application/json;charset=utf-8');
    this.onToast('💾 完整笔记与图片 JSON 备份已下载');
  }

  async importJsonFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : (parsed.notes || []);
      if (!arr.length) return this.onToast('导入文件中没有有效笔记');
      await this.store.bulkImport(arr);
      this.notes = await this.store.getAll();
      this.updateBadgeCount();
      this.rerenderHighlightsInDom();
      this.renderDrawerList();
      this.onToast(`📥 成功导入 ${arr.length} 条笔记（含图片）`);
    } catch {
      this.onToast('❌ 导入失败：JSON 格式无效');
    }
  }

  downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
