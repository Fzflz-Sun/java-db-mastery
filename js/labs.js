// 5 Interactive Visual Labs for Java, Networking & Multi-Model Databases (Light & Dark Theme Aware)
import { escapeHtml } from './renderer.js?v=2';

const LABS = [
  { id: 'jvm-gc', icon: '⚙️', title: 'JVM 分代内存与 GC 模拟器' },
  { id: 'tcp-tls-sim', icon: '🌐', title: 'TCP 拥塞控制 & 握手/TLS 状态机' },
  { id: 'innodb-mvcc', icon: '🐬', title: 'InnoDB MVCC ReadView 演示器' },
  { id: 'btree-explain', icon: '🌲', title: 'B+树索引与 EXPLAIN 路径分析' },
  { id: 'db-advisor', icon: '🗄️', title: '企业多模数据库选型决策矩阵' },
];

export function renderLabsView(container, activeLabId = 'jvm-gc') {
  const currentId = LABS.some(l => l.id === activeLabId) ? activeLabId : 'jvm-gc';

  container.innerHTML = `
    <div class="article-wrap" style="max-width:1000px;">
      <div style="margin-bottom:18px;">
        <h1 style="margin:0 0 6px;font-size:1.7rem;">🔬 底层原理交互可视化实验室</h1>
        <p style="margin:0;color:var(--text-muted);font-size:0.92rem;">告别死记硬背——亲手操作 JVM 堆分配、TCP 拥塞窗口、InnoDB MVCC 版本链、B+树回表与企业数据库架构选型。</p>
      </div>
      <div class="labs-tabs">
        ${LABS.map(l => `
          <button class="lab-tab-btn ${l.id === currentId ? 'active' : ''}" data-lab="${l.id}">
            ${l.icon} ${escapeHtml(l.title)}
          </button>
        `).join('')}
      </div>
      <div class="lab-stage" id="lab-stage"></div>
    </div>
  `;

  container.querySelectorAll('.lab-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      location.hash = `#/labs/${btn.dataset.lab}`;
    });
  });

  const stage = container.querySelector('#lab-stage');
  if (currentId === 'jvm-gc') mountJvmGcLab(stage);
  else if (currentId === 'tcp-tls-sim') mountTcpTlsLab(stage);
  else if (currentId === 'innodb-mvcc') mountMvccLab(stage);
  else if (currentId === 'btree-explain') mountBTreeLab(stage);
  else if (currentId === 'db-advisor') mountDbAdvisorLab(stage);
}

/* ==========================================================================
   Lab 1: JVM Generational Heap & GC Simulator
   ========================================================================== */
function mountJvmGcLab(stage) {
  const state = {
    edenMax: 256,
    s0Max: 64,
    s1Max: 64,
    oldMax: 512,
    eden: [], // { size, alive, age }
    s0: [],
    s1: [],
    old: [],
    activeS: 's0',
    tenuringThreshold: 4,
    minorCount: 0,
    fullCount: 0,
    logs: ['[JVM Init] -Xms896m -Xmx896m -XX:NewRatio=2 -XX:MaxTenuringThreshold=4 (模拟模型就绪)']
  };

  const sum = arr => arr.reduce((a, o) => a + o.size, 0);

  function log(msg, cls = '') {
    state.logs.unshift({ msg, cls });
    if (state.logs.length > 40) state.logs.pop();
  }

  function allocate(size, aliveProb, label) {
    // Large object directly to Old Gen (PretenureSizeThreshold simulation)
    if (size >= 120) {
      if (sum(state.old) + size > state.oldMax) {
        triggerFullGC('大对象直接进入 Old 区空间不足');
      }
      if (sum(state.old) + size <= state.oldMax) {
        state.old.push({ size, alive: true, age: 15 });
        log(`[Alloc] ${label} (${size}MB) 触发 PretenureSizeThreshold / Humongous -> 直接分配至 Old 区！`, 'log-gc');
      } else {
        log(`[OOM] java.lang.OutOfMemoryError: Java heap space! 无法分配 ${size}MB 大对象`, 'log-err');
      }
      render();
      return;
    }

    if (sum(state.eden) + size > state.edenMax) {
      triggerMinorGC('Eden 区已满，触发 Minor GC (Young GC)');
    }
    state.eden.push({ size, alive: Math.random() < aliveProb, age: 0 });
    log(`[TLAB Alloc] ${label} (${size}MB) 分配至 Eden 区`);
    render();
  }

  function triggerMinorGC(reason) {
    state.minorCount++;
    const fromKey = state.activeS;
    const toKey = fromKey === 's0' ? 's1' : 's0';
    const survivors = [...state.eden, ...state[fromKey]].filter(o => o.alive);
    const deadCount = (state.eden.length + state[fromKey].length) - survivors.length;
    const freedMB = sum(state.eden) + sum(state[fromKey]) - sum(survivors);

    state.eden = [];
    state[fromKey] = [];
    state[toKey] = [];

    let promoted = 0;
    for (const obj of survivors) {
      obj.age += 1;
      // Dynamic age or threshold promotion or survivor overflow
      if (obj.age >= state.tenuringThreshold || sum(state[toKey]) + obj.size > state.s0Max) {
        if (sum(state.old) + obj.size > state.oldMax) {
          triggerFullGC('老年代担保分配失败 (Promotion Failed)');
        }
        if (sum(state.old) + obj.size <= state.oldMax) {
          state.old.push(obj);
          promoted += obj.size;
        }
      } else {
        // Small chance long-lived object becomes garbage later
        if (Math.random() < 0.25) obj.alive = false;
        state[toKey].push(obj);
      }
    }
    state.activeS = toKey;
    log(`[Minor GC #${state.minorCount}] ${reason} | 回收 ${deadCount} 个短命对象 (${freedMB}MB) | 晋升老年代 ${promoted}MB | 活跃区切换至 ${toKey.toUpperCase()}`, 'log-gc');
  }

  function triggerFullGC(reason) {
    state.fullCount++;
    // Simulate clearing ~45% dead objects in Old Gen + clearing dead young
    const beforeOld = sum(state.old);
    state.old = state.old.filter((_, idx) => idx % 2 === 0);
    const afterOld = sum(state.old);
    state.eden = state.eden.filter(o => o.alive);
    log(`[Full GC #${state.fullCount}] STW 停顿！原因：${reason} | Old 区 ${beforeOld}MB -> ${afterOld}MB (释放 ${beforeOld - afterOld}MB)`, 'log-err');
  }

  function render() {
    const eUsed = sum(state.eden);
    const s0Used = sum(state.s0);
    const s1Used = sum(state.s1);
    const oUsed = sum(state.old);

    stage.innerHTML = `
      <h3 style="margin:0 0 6px;">⚙️ JVM 分代堆内存与 GC 回收动态模拟器</h3>
      <p style="margin:0;font-size:0.86rem;color:var(--text-muted);">观察短命 HTTP 请求对象如何在 Eden 区快速回收，长命缓存对象如何经 Survivor 晋升老年代，以及大对象 (Humongous) 如何诱发 Full GC。</p>
      <div class="lab-controls">
        <button class="btn btn-primary btn-sm" id="gc-alloc-short">+ 分配短命请求对象 (32MB, 存活率15%)</button>
        <button class="btn btn-secondary btn-sm" id="gc-alloc-cache">+ 分配长命缓存对象 (24MB, 存活率90%)</button>
        <button class="btn btn-secondary btn-sm" id="gc-alloc-big">+ 分配超大对象/导出Excel (140MB)</button>
        <button class="btn btn-ghost btn-sm" id="gc-trigger-minor">手动触发 Minor GC</button>
        <button class="btn btn-ghost btn-sm" id="gc-trigger-full">手动触发 Full GC</button>
        <button class="btn btn-ghost btn-sm" id="gc-reset">重置堆</button>
      </div>

      <div class="lab-grid-2">
        <div class="lab-panel">
          <h4>堆内存实时水位（Minor GC: ${state.minorCount} 次 | Full GC: ${state.fullCount} 次）</h4>
          <div class="mem-bar-group">
            <div class="mem-bar-label"><span>Eden 区 (TLAB)</span><span>${eUsed} / ${state.edenMax} MB (${Math.round(eUsed / state.edenMax * 100)}%)</span></div>
            <div class="mem-track"><div class="mem-seg seg-eden" style="width:${Math.min(100, eUsed / state.edenMax * 100)}%">${eUsed > 20 ? eUsed + 'M' : ''}</div></div>
          </div>
          <div class="mem-bar-group">
            <div class="mem-bar-label"><span>Survivor S0 ${state.activeS === 's0' ? '(From)' : '(To 空闲)'}</span><span>${s0Used} / ${state.s0Max} MB</span></div>
            <div class="mem-track"><div class="mem-seg seg-s0" style="width:${Math.min(100, s0Used / state.s0Max * 100)}%">${s0Used > 8 ? s0Used + 'M' : ''}</div></div>
          </div>
          <div class="mem-bar-group">
            <div class="mem-bar-label"><span>Survivor S1 ${state.activeS === 's1' ? '(From)' : '(To 空闲)'}</span><span>${s1Used} / ${state.s1Max} MB</span></div>
            <div class="mem-track"><div class="mem-seg seg-s1" style="width:${Math.min(100, s1Used / state.s1Max * 100)}%">${s1Used > 8 ? s1Used + 'M' : ''}</div></div>
          </div>
          <div class="mem-bar-group">
            <div class="mem-bar-label"><span>Old 老年代 (晋升阈值 Age=${state.tenuringThreshold})</span><span>${oUsed} / ${state.oldMax} MB (${Math.round(oUsed / state.oldMax * 100)}%)</span></div>
            <div class="mem-track"><div class="mem-seg seg-old" style="width:${Math.min(100, oUsed / state.oldMax * 100)}%">${oUsed > 30 ? oUsed + 'M' : ''}</div></div>
          </div>
        </div>

        <div class="lab-panel">
          <h4>JVM GC 日志实时流 (-Xlog:gc*)</h4>
          <div class="lab-log">
            ${state.logs.map(l => typeof l === 'string'
              ? `<div class="log-ok">${escapeHtml(l)}</div>`
              : `<div class="${l.cls}">${escapeHtml(l.msg)}</div>`
            ).join('')}
          </div>
        </div>
      </div>
    `;

    stage.querySelector('#gc-alloc-short').onclick = () => allocate(32, 0.15, 'HTTP DTO');
    stage.querySelector('#gc-alloc-cache').onclick = () => allocate(24, 0.90, 'LocalCache Entry');
    stage.querySelector('#gc-alloc-big').onclick = () => allocate(140, 1.0, 'Excel Export byte[]');
    stage.querySelector('#gc-trigger-minor').onclick = () => { triggerMinorGC('手动触发'); render(); };
    stage.querySelector('#gc-trigger-full').onclick = () => { triggerFullGC('System.gc() / 手动触发'); render(); };
    stage.querySelector('#gc-reset').onclick = () => mountJvmGcLab(stage);
  }

  render();
}

/* ==========================================================================
   Lab 2: TCP Handshake / Congestion Control (cwnd) & TLS 1.3 Simulator
   ========================================================================== */
function mountTcpTlsLab(stage) {
  const state = {
    mode: 'congestion', // 'congestion' | 'handshake'
    algo: 'reno',       // 'reno' | 'bbr'
    cwnd: 2,
    ssthresh: 16,
    rtt: 1,
    history: [{ rtt: 1, cwnd: 2, ssthresh: 16, event: '初始 Slow Start (cwnd=2)' }],
    handshakeStep: 0
  };

  const HANDSHAKE_STEPS = [
    { client: 'CLOSED', server: 'LISTEN', pkt: '准备建连：服务端已调用 bind()+listen()，监听 443 端口', note: '内核已分配半连接队列 (SYN Queue) 与全连接队列 (Accept Queue / somaxconn)。' },
    { client: 'SYN_SENT', server: 'SYN_RCVD', pkt: '1. Client -> Server: SYN (seq=x) [第1次握手]', note: '服务端收到 SYN 后将连接放入半连接队列；若遭 SYN Flood 攻击可开启 tcp_syncookies 防护。' },
    { client: 'SYN_SENT', server: 'SYN_RCVD', pkt: '2. Server -> Client: SYN+ACK (seq=y, ack=x+1) [第2次握手]', note: '确认客户端发送能力，同时同步服务端初始序列号 ISN。' },
    { client: 'ESTABLISHED', server: 'ESTABLISHED', pkt: '3. Client -> Server: ACK (ack=y+1) + TLS 1.3 ClientHello (KeyShare ECDHE) [第3次握手 + TLS启动]', note: '连接移入全连接队列等待 accept()！在 TLS 1.3 中，客户端无需等待即可在首包发送 ECDHE 公钥。' },
    { client: 'ESTABLISHED (TLS Ready)', server: 'ESTABLISHED (TLS Ready)', pkt: '4. Server -> Client: ServerHello (KeyShare) + Encrypted Certificate + Finished [TLS 1.3 1-RTT 完成！]', note: '相比 TLS 1.2 的 2-RTT，TLS 1.3 仅需 1-RTT 即协商出前向安全会话密钥，客户端立刻可发加密 HTTP/2 请求！' },
    { client: 'FIN_WAIT_1 -> FIN_WAIT_2', server: 'CLOSE_WAIT', pkt: '5. 主动关闭方发 FIN，被动方回 ACK 进入 CLOSE_WAIT', note: '⚠️ 生产高危：如果 Java 服务端出现海量 CLOSE_WAIT，几乎 100% 是代码漏掉 close()（如 HttpClient Response 未关闭）！' },
    { client: 'TIME_WAIT (2MSL)', server: 'LAST_ACK -> CLOSED', pkt: '6. 被动方发 FIN，主动方回 ACK 进入 TIME_WAIT 等待 2MSL (通常 60s)', note: 'TIME_WAIT 防止迷路旧报文干扰新连接并保证最后一个 ACK 丢失可重传；高并发短连接代理需开启连接池 Keep-Alive 避免端口耗尽。' }
  ];

  function stepCwnd(eventType) {
    state.rtt++;
    let ev = '';
    if (eventType === 'ack') {
      if (state.algo === 'bbr') {
        const bdp = 24;
        if (state.cwnd < bdp) {
          state.cwnd = Math.min(bdp, Math.round(state.cwnd * 1.6) + 1);
          ev = 'BBR Startup/ProbeBW: 向瓶颈带宽 BDP 探测';
        } else {
          state.cwnd = bdp + ((state.rtt % 3 === 0) ? 3 : 0);
          ev = 'BBR Cruise: 稳定在 BDP 附近，避免填满路由器 Bufferbloat';
        }
      } else {
        if (state.cwnd < state.ssthresh) {
          state.cwnd = Math.min(state.ssthresh, state.cwnd * 2);
          ev = 'Slow Start 指数增长 (cwnd × 2)';
        } else {
          state.cwnd += 1;
          ev = 'Congestion Avoidance 线性增长 (cwnd + 1)';
        }
      }
    } else if (eventType === 'dup3') {
      if (state.algo === 'bbr') {
        state.cwnd = Math.max(4, Math.round(state.cwnd * 0.9));
        ev = '3次重复ACK：BBR 不盲目腰斩窗口，维持高吞吐（基于带宽/RTT建模）';
      } else {
        state.ssthresh = Math.max(2, Math.floor(state.cwnd / 2));
        state.cwnd = state.ssthresh;
        ev = `3次重复ACK触发快重传/快恢复：ssthresh=${state.ssthresh}, cwnd 减半`;
      }
    } else if (eventType === 'rto') {
      state.ssthresh = Math.max(2, Math.floor(state.cwnd / 2));
      state.cwnd = 1;
      ev = `RTO 超时重传（严重拥塞）：ssthresh=${state.ssthresh}, cwnd 骤降至 1！`;
    }
    state.history.push({ rtt: state.rtt, cwnd: state.cwnd, ssthresh: state.ssthresh, event: ev });
    if (state.history.length > 22) state.history.shift();
    render();
  }

  function drawChart(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const w = canvas.width = canvas.clientWidth * (window.devicePixelRatio || 1);
    const h = canvas.height = 240 * (window.devicePixelRatio || 1);
    ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth;
    const ch = 240;

    ctx.clearRect(0, 0, cw, ch);
    const pad = { l: 42, r: 20, t: 20, b: 30 };
    const maxY = Math.max(32, ...state.history.map(p => p.cwnd + 4));

    // Grid
    ctx.strokeStyle = isDark ? '#243045' : '#dbe3ee';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ch - pad.t - pad.b) * (i / 4);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(cw - pad.r, y); ctx.stroke();
      const val = Math.round(maxY * (1 - i / 4));
      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.font = '11px monospace';
      ctx.fillText(String(val), 8, y + 4);
    }

    const pts = state.history;
    const xAt = idx => pad.l + (cw - pad.l - pad.r) * (pts.length === 1 ? 0 : idx / (pts.length - 1));
    const yAt = val => pad.t + (ch - pad.t - pad.b) * (1 - val / maxY);

    // ssthresh dashed line (Reno)
    if (state.algo === 'reno') {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = xAt(i), y = yAt(p.ssthresh);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // cwnd line
    ctx.strokeStyle = isDark ? '#34d399' : '#059669';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xAt(i), y = yAt(p.cwnd);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Points
    pts.forEach((p, i) => {
      const x = xAt(i), y = yAt(p.cwnd);
      ctx.fillStyle = isDark ? '#10b981' : '#047857';
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      if (i % 2 === 0 || i === pts.length - 1) {
        ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
        ctx.font = '10px monospace';
        ctx.fillText(`R${p.rtt}`, x - 8, ch - 8);
      }
    });
  }

  function render() {
    stage.innerHTML = `
      <h3 style="margin:0 0 6px;">🌐 TCP 拥塞控制 (Reno vs BBR) & 握手/TLS 1.3 状态机</h3>
      <div class="lab-controls">
        <button class="btn ${state.mode === 'congestion' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="tcp-tab-cwnd">📈 拥塞窗口 cwnd 演进</button>
        <button class="btn ${state.mode === 'handshake' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="tcp-tab-hs">🤝 TCP 握手/挥手 + TLS 1.3 状态机</button>
      </div>

      ${state.mode === 'congestion' ? `
        <div class="lab-controls">
          <label style="font-size:0.84rem;font-weight:700;">拥塞控制算法：</label>
          <select id="tcp-algo" class="filter-select">
            <option value="reno" ${state.algo === 'reno' ? 'selected' : ''}>TCP Reno / Cubic (基于丢包反馈)</option>
            <option value="bbr" ${state.algo === 'bbr' ? 'selected' : ''}>Google BBR (基于带宽与最小RTT建模)</option>
          </select>
          <button class="btn btn-primary btn-sm" id="cwnd-ack">+ 正常收到 ACK (下一 RTT)</button>
          <button class="btn btn-secondary btn-sm" id="cwnd-dup3">⚠️ 模拟轻度丢包 (3个重复ACK)</button>
          <button class="btn btn-secondary btn-sm" id="cwnd-rto">🚨 模拟严重拥塞 (RTO 超时)</button>
          <button class="btn btn-ghost btn-sm" id="cwnd-reset">重置</button>
        </div>
        <canvas id="cwnd-canvas" class="btree-canvas" style="height:240px;"></canvas>
        <div class="callout callout-info" style="margin-top:12px;">
          <div class="callout-title">当前 RTT #${state.rtt} 状态：cwnd = ${state.cwnd} MSS | ssthresh = ${state.ssthresh} MSS</div>
          <div class="callout-body"><p>${escapeHtml(state.history[state.history.length - 1].event)}</p></div>
        </div>
      ` : `
        <div class="lab-controls">
          <button class="btn btn-secondary btn-sm" id="hs-prev" ${state.handshakeStep === 0 ? 'disabled' : ''}>← 上一步</button>
          <span style="font-weight:700;font-size:0.86rem;">阶段 ${state.handshakeStep + 1} / ${HANDSHAKE_STEPS.length}</span>
          <button class="btn btn-primary btn-sm" id="hs-next" ${state.handshakeStep >= HANDSHAKE_STEPS.length - 1 ? 'disabled' : ''}>下一步 →</button>
        </div>
        <div class="lab-grid-2">
          <div class="lab-panel">
            <h4>Client (Java HttpClient / 浏览器)</h4>
            <div style="font-family:var(--font-mono);font-size:1.1rem;font-weight:800;color:var(--accent);">${HANDSHAKE_STEPS[state.handshakeStep].client}</div>
          </div>
          <div class="lab-panel">
            <h4>Server (Nginx / Netty / Tomcat)</h4>
            <div style="font-family:var(--font-mono);font-size:1.1rem;font-weight:800;color:var(--blue);">${HANDSHAKE_STEPS[state.handshakeStep].server}</div>
          </div>
        </div>
        <div class="callout callout-enterprise" style="margin-top:14px;">
          <div class="callout-title">📦 报文交互：${escapeHtml(HANDSHAKE_STEPS[state.handshakeStep].pkt)}</div>
          <div class="callout-body"><p>${escapeHtml(HANDSHAKE_STEPS[state.handshakeStep].note)}</p></div>
        </div>
      `}
    `;

    stage.querySelector('#tcp-tab-cwnd').onclick = () => { state.mode = 'congestion'; render(); };
    stage.querySelector('#tcp-tab-hs').onclick = () => { state.mode = 'handshake'; render(); };

    if (state.mode === 'congestion') {
      drawChart(stage.querySelector('#cwnd-canvas'));
      stage.querySelector('#tcp-algo').onchange = e => { state.algo = e.target.value; render(); };
      stage.querySelector('#cwnd-ack').onclick = () => stepCwnd('ack');
      stage.querySelector('#cwnd-dup3').onclick = () => stepCwnd('dup3');
      stage.querySelector('#cwnd-rto').onclick = () => stepCwnd('rto');
      stage.querySelector('#cwnd-reset').onclick = () => mountTcpTlsLab(stage);
    } else {
      stage.querySelector('#hs-prev').onclick = () => { if (state.handshakeStep > 0) { state.handshakeStep--; render(); } };
      stage.querySelector('#hs-next').onclick = () => { if (state.handshakeStep < HANDSHAKE_STEPS.length - 1) { state.handshakeStep++; render(); } };
    }
  }

  render();
}

/* ==========================================================================
   Lab 3: MySQL InnoDB MVCC & ReadView Interactive Stepper
   ========================================================================== */
function mountMvccLab(stage) {
  const state = {
    isolation: 'RR', // 'RC' | 'RR'
    step: 0
  };

  const STEPS = [
    {
      desc: '初始状态：订单表 id=1 的余额 balance=100，由已提交事务 trx_id=90 写入。',
      chain: [{ trx: 90, val: 100, committed: true }],
      txA: { started: false, readView: null, readVal: null },
      txB: { started: false, committed: false }
    },
    {
      desc: 'T1：事务 A (trx_id=101) 开启，并执行首次快照读 SELECT balance FROM account WHERE id=1；此时事务 B (trx_id=102) 也已开启但尚未修改。',
      chain: [{ trx: 90, val: 100, committed: true }],
      txA: { started: true, readView: { creator: 101, m_ids: [101, 102], min: 101, max: 103 }, readVal: 100 },
      txB: { started: true, committed: false }
    },
    {
      desc: 'T2：事务 B (trx_id=102) 执行 UPDATE account SET balance=500 WHERE id=1（尚未提交）。Undo Log 生成版本链！',
      chain: [{ trx: 102, val: 500, committed: false }, { trx: 90, val: 100, committed: true }],
      txA: { started: true, readView: { creator: 101, m_ids: [101, 102], min: 101, max: 103 }, readVal: 100 },
      txB: { started: true, committed: false }
    },
    {
      desc: 'T3：事务 B (trx_id=102) 执行 COMMIT 提交！紧接着事务 A 再次执行普通 SELECT 快照读——注意对比 RC 与 RR 的结果差异！',
      chain: [{ trx: 102, val: 500, committed: true }, { trx: 90, val: 100, committed: true }],
      txA: { started: true, readViewRR: { creator: 101, m_ids: [101, 102], min: 101, max: 103 }, readViewRC: { creator: 101, m_ids: [101], min: 101, max: 103 } },
      txB: { started: true, committed: true }
    },
    {
      desc: 'T4：事务 A 执行当前读 SELECT balance FROM account WHERE id=1 FOR UPDATE（或 UPDATE）。当前读绕过 ReadView，直接读最新已提交版本并加锁！',
      chain: [{ trx: 102, val: 500, committed: true }, { trx: 90, val: 100, committed: true }],
      currentRead: true,
      txA: { started: true, readViewRR: { creator: 101, m_ids: [101, 102], min: 101, max: 103 }, readViewRC: { creator: 101, m_ids: [101], min: 101, max: 103 } },
      txB: { started: true, committed: true }
    }
  ];

  function isVersionVisible(trxId, rv, isCurrentRead) {
    if (isCurrentRead) return true; // first committed version
    if (!rv) return true;
    if (trxId === rv.creator) return true;
    if (trxId < rv.min) return true;
    if (trxId >= rv.max) return false;
    return !rv.m_ids.includes(trxId);
  }

  function render() {
    const s = STEPS[state.step];
    const rv = s.txA.readView || (state.isolation === 'RR' ? s.txA.readViewRR : s.txA.readViewRC);
    let visibleNode = null;
    for (const node of s.chain) {
      if (s.currentRead ? node.committed : isVersionVisible(node.trx, rv, false)) {
        visibleNode = node;
        break;
      }
    }

    stage.innerHTML = `
      <h3 style="margin:0 0 6px;">🐬 MySQL InnoDB MVCC & ReadView 可见性演示器</h3>
      <p style="margin:0;font-size:0.86rem;color:var(--text-muted);">切换 <code>READ COMMITTED (RC)</code> 与 <code>REPEATABLE READ (RR)</code>，单步观察事务 A 读取 Undo Log 版本链时的精确判断逻辑。</p>

      <div class="lab-controls">
        <label style="font-weight:700;font-size:0.85rem;">事务隔离级别：</label>
        <button class="btn ${state.isolation === 'RR' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="mvcc-rr">REPEATABLE READ (默认)</button>
        <button class="btn ${state.isolation === 'RC' ? 'btn-primary' : 'btn-secondary'} btn-sm" id="mvcc-rc">READ COMMITTED (大厂常用)</button>
        <span style="margin-left:auto;display:flex;gap:8px;align-items:center;">
          <button class="btn btn-secondary btn-sm" id="mvcc-prev" ${state.step === 0 ? 'disabled' : ''}>← 上一步</button>
          <strong>T${state.step} / T${STEPS.length - 1}</strong>
          <button class="btn btn-primary btn-sm" id="mvcc-next" ${state.step >= STEPS.length - 1 ? 'disabled' : ''}>下一步 →</button>
        </span>
      </div>

      <div class="callout callout-info">
        <div class="callout-title">当前演进时间点 T${state.step}</div>
        <div class="callout-body"><p>${escapeHtml(s.desc)}</p></div>
      </div>

      <div class="lab-grid-2">
        <div class="lab-panel">
          <h4>InnoDB 行记录与 Undo Log 版本链（最新 -> 最旧）</h4>
          <div class="chain-row">
            ${s.chain.map((node, idx) => {
              const isChosen = visibleNode && visibleNode.trx === node.trx;
              return `
                ${idx > 0 ? '<span style="font-weight:800;color:var(--text-muted);">→ roll_ptr →</span>' : ''}
                <div class="chain-node ${isChosen ? 'visible' : 'invisible'}">
                  <strong>balance = ${node.val}</strong>
                  <span>DB_TRX_ID: ${node.trx}</span>
                  <span>状态: ${node.committed ? '已提交' : '未提交'}</span>
                  <span style="color:${isChosen ? 'var(--accent)' : 'var(--text-muted)'};font-weight:700;">${isChosen ? '✓ 事务 A 命中此版本' : '✗ 不可见/跳过'}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="lab-panel">
          <h4>事务 A (trx_id=101) 当前 ReadView 快照</h4>
          ${rv ? `
            <div style="font-family:var(--font-mono);font-size:0.84rem;line-height:1.8;">
              <div><strong>隔离级别策略：</strong>${state.isolation === 'RR' ? 'RR 复用首次快照读生成的 ReadView' : 'RC 每条 SELECT 重新生成最新 ReadView'}</div>
              <div><strong>m_ids (活跃未提交集合)：</strong>[${rv.m_ids.join(', ')}]</div>
              <div><strong>min_trx_id：</strong>${rv.min} &nbsp;|&nbsp; <strong>max_trx_id：</strong>${rv.max}</div>
              <div style="margin-top:8px;padding:8px 10px;border-radius:6px;background:var(--accent-soft);color:var(--accent-text);font-weight:700;">
                ${s.currentRead
                  ? `当前读 (FOR UPDATE) 绕过 MVCC -> 读到 balance = ${visibleNode?.val}！`
                  : `事务 A 快照读结果：balance = ${visibleNode?.val} (${state.isolation === 'RR' && state.step === 3 ? 'trx_id=102 在旧 m_ids 中 -> 不可见 -> 顺着 roll_ptr 找到 90！' : state.isolation === 'RC' && state.step === 3 ? '新 ReadView 的 m_ids 不再包含 102 -> 立刻可见 500！' : 'trx_id=90 < min_trx_id(101) -> 可见'})`
                }
              </div>
            </div>
          ` : '<p style="color:var(--text-muted);font-size:0.86rem;">事务 A 尚未开启，点击「下一步」启动并发事务。</p>'}
        </div>
      </div>
    `;

    stage.querySelector('#mvcc-rr').onclick = () => { state.isolation = 'RR'; render(); };
    stage.querySelector('#mvcc-rc').onclick = () => { state.isolation = 'RC'; render(); };
    stage.querySelector('#mvcc-prev').onclick = () => { if (state.step > 0) { state.step--; render(); } };
    stage.querySelector('#mvcc-next').onclick = () => { if (state.step < STEPS.length - 1) { state.step++; render(); } };
  }

  render();
}

/* ==========================================================================
   Lab 4: B+Tree Index & EXPLAIN Execution Path Visualizer
   ========================================================================== */
function mountBTreeLab(stage) {
  const SCENARIOS = {
    pk: {
      name: '主键聚簇索引查询 (WHERE id = 42)',
      sql: 'SELECT * FROM orders WHERE id = 42;',
      type: 'const',
      key: 'PRIMARY',
      rows: 1,
      extra: 'null (直接命中聚簇索引叶子节点，零回表)',
      hops: ['Root Page (id范围: 1..1000)', 'Branch Page (id: 30..60)', 'Leaf Page [id=42 | user_id=7 | amount=299 | status=PAID]'],
      backToTable: false,
      cost: '极低 (~3 次页 IO，Buffer Pool 命中时仅微秒级)'
    },
    covering: {
      name: '覆盖索引免回表 (idx_user_status)',
      sql: 'SELECT user_id, status FROM orders WHERE user_id = 7;',
      type: 'ref',
      key: 'idx_user_status (user_id, status)',
      rows: 5,
      extra: 'Using index (覆盖索引！所需列全在二级索引叶子上)',
      hops: ['二级索引 Root', '二级索引 Leaf [user_id=7, status=PAID, pk=42]', '✓ 无需回表，直接返回！'],
      backToTable: false,
      cost: '很低 (仅扫二级索引，避免大量随机 IO 回表)'
    },
    lookup: {
      name: '二级索引 + 回表 (SELECT *)',
      sql: 'SELECT * FROM orders WHERE user_id = 7;',
      type: 'ref',
      key: 'idx_user_status (user_id, status)',
      rows: 1200,
      extra: 'Using index condition (需拿 pk=42,58... 逐条回聚簇索引查完整行)',
      hops: ['二级索引 Root -> Leaf 取出 1200 个 PK', '回表：按 PK 查聚簇索引 (产生大量随机磁盘/页访问)', '返回完整行记录'],
      backToTable: true,
      cost: '中等偏高 (若命中行数 > 20%~30%，优化器可能直接放弃索引走全表扫描！)'
    },
    invalid: {
      name: '索引失效案例 (对索引列使用函数/隐式转换)',
      sql: "SELECT * FROM orders WHERE YEAR(created_at) = 2026;\n-- 或 phone(varchar) = 13800138000 (缺少引号触发 CAST 隐式转换)",
      type: 'ALL (全表扫描灾难!)',
      key: 'NULL',
      rows: 15000000,
      extra: 'Using where (B+树有序性被函数破坏，被迫扫描 1500 万行！)',
      hops: ['无法利用 B+树二分查找', '顺序扫描全部 1500 万行聚簇索引叶子页', 'CPU 100% + Buffer Pool 被污染！'],
      backToTable: false,
      cost: '灾难级！正确改写：WHERE created_at >= \'2026-01-01\' AND created_at < \'2027-01-01\''
    }
  };

  let cur = 'pk';

  function render() {
    const sc = SCENARIOS[cur];
    stage.innerHTML = `
      <h3 style="margin:0 0 6px;">🌲 B+树索引查找路径与 EXPLAIN 执行计划分析器</h3>
      <p style="margin:0;font-size:0.86rem;color:var(--text-muted);">切换 4 种企业高频 SQL 写法，对比 InnoDB 聚簇索引、二级索引回表、覆盖索引与索引失效时的 EXPLAIN 核心指标。</p>

      <div class="lab-controls">
        ${Object.entries(SCENARIOS).map(([k, v]) => `
          <button class="btn ${k === cur ? 'btn-primary' : 'btn-secondary'} btn-sm" data-sc="${k}">${escapeHtml(v.name)}</button>
        `).join('')}
      </div>

      <div class="code-block" style="margin-top:10px;">
        <div class="code-header"><span class="code-lang-tag">SQL</span><span>当前分析语句</span></div>
        <pre class="code-pre"><code>${escapeHtml(sc.sql)}</code></pre>
      </div>

      <div class="lab-panel" style="margin-top:14px;">
        <h4>执行路径拆解</h4>
        <div class="chain-row">
          ${sc.hops.map((h, i) => `
            ${i > 0 ? '<span style="font-weight:800;color:var(--accent);">⟹</span>' : ''}
            <div class="chain-node ${cur === 'invalid' ? '' : 'visible'}" style="${cur === 'invalid' ? 'border-color:var(--red);background:var(--red-soft);' : ''}">
              <strong>Step ${i + 1}</strong>
              <span>${escapeHtml(h)}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="table-wrap" style="margin-top:14px;">
        <div class="table-caption">📊 模拟 EXPLAIN 关键列诊断</div>
        <table class="data-table">
          <thead><tr><th>type (访问类型)</th><th>key (命中索引)</th><th>rows (估算扫描行数)</th><th>Extra</th></tr></thead>
          <tbody>
            <tr>
              <td><strong style="color:${cur === 'invalid' ? 'var(--red)' : 'var(--accent)'};">${escapeHtml(sc.type)}</strong></td>
              <td><code>${escapeHtml(sc.key)}</code></td>
              <td>${sc.rows.toLocaleString()}</td>
              <td>${escapeHtml(sc.extra)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="callout ${cur === 'invalid' ? 'callout-danger' : 'callout-tip'}">
        <div class="callout-title">⚡ 性能代价评估</div>
        <div class="callout-body"><p>${escapeHtml(sc.cost)}</p></div>
      </div>
    `;

    stage.querySelectorAll('[data-sc]').forEach(btn => {
      btn.onclick = () => { cur = btn.dataset.sc; render(); };
    });
  }

  render();
}

/* ==========================================================================
   Lab 5: Enterprise Multi-Model Database Selection Advisor
   ========================================================================== */
function mountDbAdvisorLab(stage) {
  const weights = {
    acid: true,
    highWrite: false,
    fulltext: false,
    analytics: false,
    lowLatency: false,
    vectorJson: false,
    massiveScale: false
  };

  const DBS = [
    {
      name: 'MySQL 8.4 LTS (InnoDB)',
      role: '核心交易 OLTP 主库',
      score: w => 55 + (w.acid ? 35 : 0) + (w.highWrite ? 10 : 0) - (w.analytics ? 25 : 0) - (w.fulltext ? 15 : 0),
      reason: '国内 Java 后端生态最成熟，InnoDB 行锁/MVCC/Binlog CDC 体系完善，单表 2000 万行内极稳。'
    },
    {
      name: 'PostgreSQL 18 (+ pgvector)',
      role: '一库多模现代首选 (OLTP + JSONB + GIS + AI 向量)',
      score: w => 60 + (w.acid ? 35 : 0) + (w.vectorJson ? 40 : 0) + (w.analytics ? 15 : 0) + (w.fulltext ? 12 : 0),
      reason: '复杂 SQL/窗口函数/GIN/BRIN/RLS 多租户与 pgvector 向量检索能力极强，中小到中大型企业可直接减少组件数量。'
    },
    {
      name: 'Redis 7.x Cluster',
      role: '亚毫秒缓存 / 分布式锁 / 排行榜 / 秒杀预扣减',
      score: w => 30 + (w.lowLatency ? 65 : 0) + (w.highWrite ? 25 : 0) - (w.acid ? 10 : 0),
      reason: '纯内存操作支持 10 万+ QPS 与亚毫秒 P99，但不可作为唯一持久化金融主库，必须配合 DB 兜底。'
    },
    {
      name: 'Elasticsearch / OpenSearch',
      role: '全文分词检索 / 多条件组合筛选 / 日志检索',
      score: w => 20 + (w.fulltext ? 75 : 0) + (w.analytics ? 20 : 0) - (w.acid ? 20 : 0),
      reason: '倒排索引秒级解决模糊搜索、高亮、聚合分析，企业常通过 Debezium/Canal 从 MySQL/PG 异构同步。'
    },
    {
      name: 'ClickHouse / Apache Doris',
      role: '亿级实时 OLAP 报表与用户行为分析',
      score: w => 15 + (w.analytics ? 80 : 0) + (w.massiveScale ? 30 : 0) - (w.acid ? 25 : 0),
      reason: '列式存储 + SIMD 向量化聚合比行存快 100 倍；切忌做高频单行 UPDATE/DELETE。'
    },
    {
      name: 'TiDB / CockroachDB (NewSQL)',
      role: '免手工分库分表的水平扩展强一致 OLTP',
      score: w => 25 + (w.acid ? 30 : 0) + (w.massiveScale ? 55 : 0) + (w.highWrite ? 20 : 0),
      reason: '单库超 TB 且不想承担 ShardingSphere 跨分片折磨时，Raft + 分布式事务提供弹性扩展能力。'
    },
    {
      name: 'MongoDB (WiredTiger)',
      role: '动态 Schema 文档 / CMS / 商品异构属性 / IoT',
      score: w => 25 + (w.vectorJson ? 30 : 0) + (w.highWrite ? 30 : 0) + (w.massiveScale ? 15 : 0) - (w.acid ? 10 : 0),
      reason: '嵌套文档减少 JOIN、水平分片友好，适合灵活内容与日志载荷，不适合复杂多表财务核算。'
    }
  ];

  const TOGGLES = [
    ['acid', '强 ACID 事务一致性（订单/支付/库存）'],
    ['lowLatency', '亚毫秒级热点读写 / 高并发计数（>5万 QPS）'],
    ['vectorJson', '半结构化 JSONB / AI 向量语义混合检索'],
    ['fulltext', '复杂全文分词搜索 / 多维动态筛选'],
    ['analytics', '亿级数据实时聚合报表 / BI 分析 (OLAP)'],
    ['highWrite', '超高并发写入吞吐（日志/秒杀/IoT）'],
    ['massiveScale', '数据量超 10TB+ 需原生水平弹性扩容']
  ];

  function render() {
    const ranked = DBS.map(d => ({ ...d, val: Math.max(5, Math.min(100, d.score(weights))) }))
      .sort((a, b) => b.val - a.val);

    stage.innerHTML = `
      <h3 style="margin:0 0 6px;">🗄️ 企业多模数据库选型决策矩阵</h3>
      <p style="margin:0;font-size:0.86rem;color:var(--text-muted);">勾选你的业务负载特征，实时计算企业级「组合架构」推荐评分（现实生产中往往是主库 + 缓存/搜索/OLAP 组合拳）。</p>

      <div class="lab-controls" style="flex-direction:column;align-items:flex-start;">
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${TOGGLES.map(([k, label]) => `
            <button class="btn ${weights[k] ? 'btn-primary' : 'btn-secondary'} btn-sm" data-toggle="${k}">
              ${weights[k] ? '✓ ' : '+ '}${escapeHtml(label)}
            </button>
          `).join('')}
        </div>
      </div>

      <div style="margin-top:16px;">
        ${ranked.map((db, idx) => `
          <div class="advisor-result-card ${idx < 2 ? 'top-pick' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>${idx === 0 ? '🏆 首选主推：' : idx === 1 ? '⚡ 最佳搭档：' : ''}${escapeHtml(db.name)}</strong>
                <span class="tag" style="margin-left:6px;">${escapeHtml(db.role)}</span>
              </div>
              <strong style="color:var(--accent);font-family:var(--font-mono);">匹配度 ${db.val}%</strong>
            </div>
            <div class="score-bar"><div style="width:${db.val}%;"></div></div>
            <div style="font-size:0.84rem;color:var(--text-secondary);">${escapeHtml(db.reason)}</div>
          </div>
        `).join('')}
      </div>
    `;

    stage.querySelectorAll('[data-toggle]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.dataset.toggle;
        weights[k] = !weights[k];
        render();
      };
    });
  }

  render();
}
