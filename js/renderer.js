// Rich Content Renderer + Zero-Dependency Syntax Highlighter (JavaDB Mastery)

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderInline(text = '') {
  let s = escapeHtml(text);
  // Protect inline code spans first so bold/italic/links don't trigger inside them
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, inner) => {
    codes.push(`<code class="inline-code">${inner}</code>`);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });
  // Markdown links [label](https://...)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  // Bold **...**
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic *...*
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  // Restore code spans
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)]);
  return s;
}

export function renderParagraphs(text = '') {
  return String(text)
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${renderInline(p).replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

// Lightweight token-based syntax highlighter supporting Java, SQL, Bash, YAML, JSON, Lua, JS, XML
const LANG_KEYWORDS = {
  java: /\b(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|if|implements|import|instanceof|int|interface|long|native|new|non-sealed|package|permits|private|protected|public|record|return|sealed|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|var|void|volatile|when|while|yield|true|false|null)\b/g,
  sql: /\b(SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|INDEX|UNIQUE|PRIMARY|KEY|FOREIGN|REFERENCES|JOIN|INNER|LEFT|RIGHT|FULL|OUTER|CROSS|ON|GROUP|BY|ORDER|ASC|DESC|HAVING|LIMIT|OFFSET|UNION|ALL|DISTINCT|AS|AND|OR|NOT|IN|EXISTS|BETWEEN|LIKE|ILIKE|IS|NULL|CASE|WHEN|THEN|ELSE|END|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|FOR|SHARE|NOWAIT|SKIP|LOCKED|EXPLAIN|ANALYZE|BUFFERS|WITH|RECURSIVE|OVER|PARTITION|CONCURRENTLY|USING|CONFLICT|DO|NOTHING|RETURNING|VACUUM|FULL|VERBOSE|POLICY|ENABLE|ROW|LEVEL|SECURITY|ALGORITHM|INSTANT|INPLACE|LOCK|NONE|ENGINE|PARTITION|HASH|RANGE|ORDER|FINAL|PREWHERE|MATERIALIZED|VIEW|TRUE|FALSE)\b/gi,
  lua: /\b(local|function|if|then|else|elseif|end|for|in|do|while|repeat|until|return|break|and|or|not|nil|true|false)\b/g,
  bash: /\b(if|then|else|fi|for|do|done|while|export|echo|grep|awk|sed|curl|jcmd|jstack|jmap|jstat|top|printf|java|psql|mysql|redis-cli|docker|kubectl|gh-ost)\b/g,
  javascript: /\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|new|class|extends|import|export|default|async|await|try|catch|finally|throw|true|false|null|undefined)\b/g,
  js: /\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|new|class|extends|import|export|default|async|await|try|catch|finally|throw|true|false|null|undefined)\b/g,
};

export function highlightCode(rawCode = '', lang = 'text') {
  const l = (lang || 'text').toLowerCase();
  let code = escapeHtml(rawCode);
  if (l === 'text' || l === 'plain') return code;

  // Placeholder masking to prevent nested replacements
  const tokens = [];
  const mask = (cls, text) => {
    tokens.push(`<span class="${cls}">${text}</span>`);
    return `\u0001T${tokens.length - 1}\u0001`;
  };

  // 1. Block comments /* ... */
  code = code.replace(/\/\*[\s\S]*?\*\//g, m => mask('tok-cmt', m));
  // 2. Single-line comments (//, --, # depending on language)
  if (l === 'sql' || l === 'lua') {
    code = code.replace(/--[^\n]*/g, m => mask('tok-cmt', m));
  } else if (l === 'bash' || l === 'sh' || l === 'yaml' || l === 'yml' || l === 'properties') {
    code = code.replace(/#[^\n]*/g, m => mask('tok-cmt', m));
  } else {
    code = code.replace(/\/\/[^\n]*/g, m => mask('tok-cmt', m));
  }

  // 3. Strings (double and single quoted)
  code = code.replace(/&quot;(?:\\.|[^&]|&(?!quot;))*?&quot;/g, m => mask('tok-str', m));
  code = code.replace(/'(?:\\.|[^'\n])*?'/g, m => mask('tok-str', m));

  // 4. Annotations (@Override, @Transactional)
  if (l === 'java') {
    code = code.replace(/@[A-Za-z_][A-Za-z0-9_]*/g, m => mask('tok-ann', m));
  }

  // 5. YAML / JSON keys
  if (l === 'yaml' || l === 'yml') {
    code = code.replace(/^(\s*[a-zA-Z0-9_.-]+)(:)/gm, (_, k, c) => mask('tok-fn', k) + c);
  }

  // 6. Keywords
  const kwRegex = LANG_KEYWORDS[l];
  if (kwRegex) {
    code = code.replace(kwRegex, m => mask('tok-kw', m));
  }

  // 7. Java Capitalized Types & SQL types
  if (l === 'java') {
    code = code.replace(/\b([A-Z][A-Za-z0-9_]*)\b/g, m => mask('tok-type', m));
  } else if (l === 'sql') {
    code = code.replace(/\b(BIGINT|INT|INTEGER|SMALLINT|TINYINT|VARCHAR|CHAR|TEXT|JSONB|JSON|TIMESTAMP|TIMESTAMPTZ|DATE|DECIMAL|NUMERIC|BOOLEAN|UUID|VECTOR|BYTEA|SERIAL|BIGSERIAL|INT64|FLOAT64|STRING|DATETIME)\b/gi, m => mask('tok-type', m));
  }

  // 8. Numbers
  code = code.replace(/\b(\d+(?:\.\d+)?(?:L|f|d|ms|s|MB|GB|KB)?)\b/g, m => mask('tok-num', m));

  // Restore tokens
  code = code.replace(/\u0001T(\d+)\u0001/g, (_, i) => tokens[Number(i)]);
  return code;
}

export function renderCodeBlock(code, lang = 'java', title = '') {
  const id = 'code-' + Math.random().toString(36).slice(2, 9);
  return `
    <div class="code-block">
      <div class="code-header">
        <div class="code-header-left">
          <span class="code-lang-tag">${escapeHtml(lang || 'code')}</span>
          ${title ? `<span>${escapeHtml(title)}</span>` : ''}
        </div>
        <button class="btn-copy" data-copy-target="${id}">复制代码</button>
      </div>
      <pre class="code-pre" id="${id}"><code>${highlightCode(code, lang)}</code></pre>
    </div>
  `;
}

export function renderBlock(block) {
  if (!block || !block.type) return '';
  const bodyText = block.content ?? block.text ?? block.code ?? '';

  switch (block.type) {
    case 'text':
      return `<div class="prose">${renderParagraphs(bodyText)}</div>`;

    case 'code':
      return renderCodeBlock(block.content ?? block.code ?? '', block.lang || block.language || 'java', block.title || block.filename || '');

    case 'callout': {
      const variant = block.variant || block.style || block.kind || 'info';
      const defaultTitles = {
        enterprise: '🏢 企业实战视角',
        warning: '⚠️ 生产避坑指南',
        danger: '🚨 高危事故警示',
        book: '📚 权威书目延伸',
        tip: '💡 架构师经验谈',
        info: 'ℹ️ 深度原理解析',
      };
      const title = block.title || defaultTitles[variant] || '要点提示';
      return `
        <div class="callout callout-${escapeHtml(variant)}">
          <div class="callout-title">${renderInline(title)}</div>
          <div class="callout-body prose">${renderParagraphs(bodyText)}</div>
        </div>
      `;
    }

    case 'diagram': {
      const diag = block.content ?? block.diagram ?? block.code ?? '';
      return `
        <div class="diagram-box">
          ${block.title ? `<div class="diagram-title">📐 ${escapeHtml(block.title)}</div>` : ''}
          <pre class="diagram-pre">${escapeHtml(diag)}</pre>
        </div>
      `;
    }

    case 'table': {
      const headers = block.headers || block.columns || [];
      const rows = block.rows || [];
      return `
        <div class="table-wrap">
          ${block.title ? `<div class="table-caption">📊 ${escapeHtml(block.title)}</div>` : ''}
          <table class="data-table">
            <thead><tr>${headers.map(h => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>
            <tbody>
              ${rows.map(r => `<tr>${r.map(cell => `<td>${renderInline(cell)}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const items = (block.items || []).map(item => {
        if (typeof item === 'string') return `<li>${renderInline(item)}</li>`;
        const t = item.title ? `<strong>${renderInline(item.title)}</strong>：` : '';
        const d = renderInline(item.desc || item.description || item.content || '');
        return `<li>${t}${d}</li>`;
      }).join('');
      return `
        <div class="styled-list-wrap">
          ${block.title ? `<div class="styled-list-title">${renderInline(block.title)}</div>` : ''}
          <${tag} class="styled-list">${items}</${tag}>
        </div>
      `;
    }

    case 'qa': {
      const items = block.items || (block.q || block.question ? [{ q: block.q || block.question, a: block.a || block.answer }] : []);
      return `
        <div class="qa-list">
          ${items.map(it => `
            <details class="qa-item">
              <summary>💬 ${renderInline(it.q || it.question || '')}</summary>
              <div class="qa-answer prose">${renderParagraphs(it.a || it.answer || '')}</div>
            </details>
          `).join('')}
        </div>
      `;
    }

    case 'lab-link': {
      const labId = block.labId || 'jvm-gc';
      const desc = block.desc || block.description || '动手操作可视化模型，加深底层机制直觉';
      return `
        <div class="lab-cta-card">
          <div class="lab-cta-info">
            <h4>🔬 ${escapeHtml(block.title || '交互可视化实验室')}</h4>
            <p>${escapeHtml(desc)}</p>
          </div>
          <a class="btn btn-primary btn-sm" href="#/labs/${escapeHtml(labId)}">立即进入实验 →</a>
        </div>
      `;
    }

    default:
      return `<div class="prose">${renderParagraphs(bodyText)}</div>`;
  }
}

export function bindCopyButtons(root = document) {
  root.querySelectorAll('.btn-copy').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      const text = target.innerText;
      navigator.clipboard?.writeText(text).then(() => {
        const old = btn.textContent;
        btn.textContent = '已复制 ✓';
        setTimeout(() => { btn.textContent = old; }, 1500);
      }).catch(() => {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        btn.textContent = '已复制 ✓';
        setTimeout(() => { btn.textContent = '复制代码'; }, 1500);
      });
    });
  });
}
