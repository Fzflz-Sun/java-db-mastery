export default {
  id: 'mod6',
  number: '06',
  title: 'PostgreSQL 17/18 内核与现代一库多模实战',
  subtitle: '吃透 PG MVCC/VACUUM 膨胀治理、GIN/GiST/BRIN 索引家族、JSONB、pgvector 与企业选型',
  icon: '🐘',
  level: '核心突破',
  estimatedHours: 14,
  books: [
    { title: 'PostgreSQL指南：内幕探索', author: 'Hironobu Suzuki', chapters: 'Ch.5-Ch.7' },
    { title: 'PostgreSQL修炼之道', author: '唐成', chapters: 'Ch.4, Ch.7, Ch.10' },
    { title: 'PostgreSQL 18 Docs', author: 'PGDG', chapters: 'Async I/O, Skip Scan, uuidv7()' }
  ],
  chapters: [
    {
      id: 'pg-mvcc-vacuum',
      title: '22. PostgreSQL 架构差异与 MVCC / VACUUM 深度治理',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '从 MySQL InnoDB 思维切换到 PostgreSQL 内核视角，彻底掌握多进程架构、Heap Tuple MVCC、HOT 更新与 Autovacuum / 事务 ID 回卷的生产治理。',
      tags: ['PostgreSQL', 'MVCC', 'VACUUM', 'HOT', 'PgBouncer', '表膨胀'],
      books: ['《PostgreSQL指南：内幕探索》Ch.5-Ch.7', '《PostgreSQL修炼之道》Ch.4'],
      enterpriseContext: '大量从 MySQL 迁移到 PostgreSQL 的团队在上线 3 个月后遭遇诡异事故：几百个微服务 Pod 直连打爆内存、高频更新的订单表体积暴涨 5 倍导致查询雪崩，甚至凌晨触发 `autovacuum: to prevent wraparound` 把磁盘 I/O 打满。不吃透 PG 的多进程模型与 Heap MVCC 机制，就无法驾驭生产级 PostgreSQL。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、进程模型、内存双缓存架构与 MySQL InnoDB 深度对决',
          blocks: [
            {
              type: 'text',
              content: 'Java 后端工程师学习 PostgreSQL 的第一道坎，就是把 **MySQL InnoDB 的心智模型彻底清零**。MySQL 是「单进程多线程 + 聚簇索引 + Undo Log 回滚段 + 自管 Direct I/O 缓冲池」架构；而 PostgreSQL 则是源自伯克利 Unix 哲学的「**多进程架构（Process-per-Connection）+ 堆表（Heap Table）+ 双层缓冲（Shared Buffers + OS Page Cache）**」。\n\n在 PostgreSQL 中，主守护进程 `postmaster` 监听 5432 端口，每当客户端建立一条 TCP 连接，主进程就会 `fork()` 出一个独立的 **Backend 后端工作进程**（PostgreSQL 社区正在推进多线程实验性重构，但截至 PG 17/18 生产环境仍为多进程模型）。此外还有一组后台辅助进程协作：`Background Writer`（异步刷脏页）、`Checkpointer`（定期检查点刷盘与 WAL 截断）、`WAL Writer`（预写日志落盘）、`Autovacuum Launcher/Worker`（垃圾回收与防回卷）以及 `Stats Collector`（PG 15+ 已演进为共享内存统计系统）。'
            },
            {
              type: 'diagram',
              title: '图 22-1：PostgreSQL 多进程 + 双层缓存与 PgBouncer 连接池架构',
              content: `  [Java 微服务集群: 100 Pods × HikariCP(max=30) = 3,000 条连接]
                                  │
                                  ▼  (绝不可直连 PG！)
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 PgBouncer (pool_mode = transaction)                 │
  │    轻量级单线程事件循环，将 3,000 条客户端连接复用至 64 条 PG 后端连接    │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  │ 64 条长连接 (≈ 2~4 × CPU 核数)
                                  ▼
  ┌───────────────────────── PostgreSQL Server ─────────────────────────┐
  │  [postmaster] ──fork()──▶ [Backend 1] [Backend 2] ... [Backend 64]  │
  │                              │   └─ 私有内存: work_mem / catalog cache│
  │                              ▼                                      │
  │  ┌──────────────────── Shared Memory (共享内存) ──────────────────┐  │
  │  │  Shared Buffers (推荐 25% RAM) │ WAL Buffers │ CLOG / LockTbl  │  │
  │  └───────────────────────────┬────────────────────────────────────┘  │
  │       ▲                      │  read()/write() (PG 18 支持 io_uring) │
  │       │ BgWriter/Checkpointer▼                                      │
  │  ┌──────────────────── OS Page Cache (约 50~65% RAM) ─────────────┐  │
  │  │         Linux 内核页缓存（二次缓存命中 + 预读 Read-Ahead）         │  │
  │  └───────────────────────────┬────────────────────────────────────┘  │
  │                              ▼                                      │
  │                   [NVMe SSD: Heap Files / Index / WAL]              │
  └─────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 生产红线：为什么高并发 PG 必须前置 PgBouncer？',
              content: '把 `max_connections` 盲目调大到 3000 是 PG 新手最致命的错误：\n1. **内存爆炸**：每个 Backend 进程常驻内存（含系统目录缓存 `RelCache/CatCache`）约 5~15MB，3000 条空闲连接白白吃掉 30GB+ RAM；若并发执行复杂排序/哈希连接，每个算子节点还会独立分配 `work_mem`。\n2. **快照获取锁争用**：每次开启事务或语句调用 `GetSnapshotData()` 遍历共享内存 `PGPROC` 数组，连接数上千后 CPU 大量消耗在自旋锁与 L3 Cache 颠簸上，吞吐量断崖下跌。\n3. **标准解法**：应用侧 HikariCP 连接到 **PgBouncer（Transaction Pooling 模式）**，数据库侧 `max_connections` 控制在 `200~500`，活跃池大小设为 `CPU 核数 × 2 ~ 4`。\n4. **事务级连接池避坑**：Transaction 模式下不同事务可能路由到不同后端进程，因此**禁止使用会话级状态**（如 `SET work_mem` 必须改用 `SET LOCAL`，禁止依赖 `LISTEN/NOTIFY`、会话级临时表与会话级咨询锁）。若 PgBouncer 版本 ≥ 1.21，可开启 `max_prepared_statements = 200` 原生支持协议级预处理语句，避免 JDBC 被迫设置 `prepareThreshold=0` 损失解析性能。'
            },
            {
              type: 'text',
              content: '内存配置理念同样与 MySQL 截然不同。InnoDB 默认开启 `O_DIRECT` 绕过操作系统缓存，把 **70%~80%** 物理内存交给 `innodb_buffer_pool_size` 独立管理；而 PostgreSQL 长期依赖标准 buffered I/O，数据页会先进入 **OS Page Cache**，再拷贝到 **Shared Buffers**（即「双缓存 Double Buffering」）。如果把 `shared_buffers` 设得过大（例如超过 40% RAM），会导致：第一，同一份热页在两层缓存中重复占据内存；第二，Checkpointer 刷脏页时需要扫描庞大的共享缓冲池引发抖动。因此生产黄金法则为：**`shared_buffers` 设为总内存的 25%**（极端大内存机器一般不超过 64GB~128GB），同时把 **`effective_cache_size` 设为总内存的 75%**——注意后者并不真正分配内存，而是告诉查询优化器「Shared Buffers + OS Page Cache 一共大约能缓存多少数据」，从而让优化器更倾向选择 Index Scan 而非全表扫描。'
            },
            {
              type: 'table',
              title: '表 22-1：PostgreSQL 17/18 与 MySQL 8.0 InnoDB 核心内核架构对比',
              headers: ['架构维度', 'PostgreSQL 17 / 18', 'MySQL 8.0 (InnoDB)', '架构师工程影响'],
              rows: [
                ['并发执行模型', '多进程（Process-per-Connection）', '单进程多线程（Thread-per-Connection）', 'PG 连接开销大，生产必须配 PgBouncer；但进程隔离性极强，单连接崩溃不影响主内存逻辑'],
                ['数据组织方式', '堆表（Heap Table，无序存放）+ 所有索引均为二级索引', '聚簇索引表（主键 B+Tree 叶子即行数据）', 'PG 无「主键回表」概念但二级索引直指物理 `ctid`；表更新易触发索引写放大，需靠 HOT 优化'],
                ['MVCC 多版本实现', '新旧版本同存于 Heap 数据页（`xmin`/`xmax`）', '原位覆盖 + 独立 Undo Log 回滚段构造历史视图', 'PG 回滚 `ROLLBACK` O(1) 瞬间完成且无长事务 Undo 膨胀；但高频更新会造成表与索引膨胀，高度依赖 VACUUM'],
                ['内存缓存机制', 'Shared Buffers (25%) + OS Page Cache 双层缓存', 'InnoDB Buffer Pool (70~80%) + `O_DIRECT`', 'PG 需同时配置 `shared_buffers` 与 `effective_cache_size`；PG 18 引入 `io_uring` 异步 I/O 补齐 I/O 短板'],
                ['事务 ID 长度', '32 位循环 XID（需定期 Freeze 防回卷）', '48 位全局递增 Trx ID（几乎永不回卷）', 'PG 必须严密监控 `age(datfrozenxid)`，防止触发 20 亿事务回卷停服事故'],
                ['默认隔离级别', 'Read Committed（读已提交，无间隙锁）', 'Repeatable Read（可重复读 + Next-Key Lock）', 'PG 并发写入死锁率显著低于 MySQL RR；需强一致防幻读时可升至 Serializable（真正基于 SSI 实现）']
              ]
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、Heap Tuple MVCC 内核：`xmin`/`xmax`/`ctid` 与 InnoDB Undo Log 架构权衡',
          blocks: [
            {
              type: 'text',
              content: 'PostgreSQL 实现 MVCC 的方式极为纯粹且充满美学：**它根本没有独立的 Undo Log 回滚段！** 在 PG 的世界里，`INSERT`、`UPDATE`、`DELETE` 对 8KB Heap 数据页的操作本质上只有「追加写入」与「标记失效」：\n\n每条堆表记录（Heap Tuple）头部都固定携带 **24 字节**的 `HeapTupleHeaderData` 元数据，其中最核心的四个字段是：\n- **`xmin`**（4 字节）：插入该版本元组的事务 ID（XID）。\n- **`xmax`**（4 字节）：删除或更新（本质是逻辑删除旧版）该元组的事务 ID；若当前有效且未被锁，则 `xmax = 0`。\n- **`ctid`**（6 字节 = 4 字节页号 `BlockNumber` + 2 字节页内偏移 `OffsetNumber`）：元组的物理坐标，例如 `(0, 1)` 表示第 0 页第 1 个槽位。当记录被更新时，旧版本的 `ctid` 会指向新版本的物理坐标，形成版本链。\n- **`t_infomask`（Hint Bits 提示位）**：缓存事务是否已提交/回滚的标志位（如 `HEAP_XMIN_COMMITTED`）。首次读取该行的查询需要查共享内存 `CLOG`（`pg_xact`）确认 `xmin` 是否提交，顺手把 Hint Bit 写回页头——这就是为什么**PG 中纯 `SELECT` 查询有时也会产生脏页写盘（Hint Bit Update）**的底层真相！'
            },
            {
              type: 'diagram',
              title: '图 22-2：执行 UPDATE 时的 Heap Tuple 多版本共存与索引指针演变',
              content: `  事务 T100 插入 id=1, balance=100；随后事务 T105 执行 UPDATE SET balance=80：

  ┌────────────────────────── Heap Page #0 (8KB) ──────────────────────────┐
  │  Page Header │ Line Pointer Array: [lp1 -> offset 8100] [lp2 -> 8020]  │
  │ ────────────────────────────────────────────────────────────────────── │
  │  Tuple v1 (ctid = (0,1)) ———— 逻辑已过期 (Dead Tuple，等待 VACUUM)       │
  │  [ xmin=100 | xmax=105 | ctid=(0,2) | id=1, balance=100 ]              │
  │                              │                                         │
  │                              ▼ (版本指针指向新版)                         │
  │  Tuple v2 (ctid = (0,2)) ———— 当前活跃版本 (Live Tuple)                 │
  │  [ xmin=105 | xmax=0   | ctid=(0,2) | id=1, balance=80  ]              │
  └────────────────────────────────────────────────────────────────────────┘
         ▲                                       ▲
         │ 非 HOT 更新时，所有二级索引都必须         │
         │ 额外插入一条指向 (0,2) 的索引项！         │
  ┌──────┴───────────────────────────────────────┴─────────────────────────┐
  │  B-Tree Index (idx_accounts_id):  [key=1 -> (0,1)] , [key=1 -> (0,2)]  │
  └────────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'code',
              lang: 'sql',
              title: '亲手透视 PG 隐含系统列与页内物理布局（pageinspect）',
              content: `-- 1. 查看隐藏系统列 xmin, xmax, ctid（无需任何插件即可执行）
CREATE TABLE accounts (
    id      BIGINT PRIMARY KEY,
    name    TEXT NOT NULL,
    balance NUMERIC(12,2) NOT NULL
);

INSERT INTO accounts VALUES (1, 'Alice', 100.00);
SELECT ctid, xmin, xmax, id, balance FROM accounts;
-- 输出示例: ctid=(0,1), xmin=742, xmax=0, id=1, balance=100.00

-- 2. 执行一次 UPDATE，观察物理位置 ctid 发生变化（原地并没有覆盖！）
UPDATE accounts SET balance = 80.00 WHERE id = 1;
SELECT ctid, xmin, xmax, id, balance FROM accounts;
-- 输出示例: ctid=(0,2), xmin=743, xmax=0, id=1, balance=80.00

-- 3. 使用官方扩展 pageinspect 透视第 0 页内「同时存活的死元组与活元组」
CREATE EXTENSION IF NOT EXISTS pageinspect;
SELECT lp, lp_off, t_xmin, t_xmax, t_ctid,
       (t_infomask & x'0100'::int) > 0 AS xmin_committed,
       (t_infomask2 & x'4000'::int) > 0 AS is_hot_updated,
       (t_infomask2 & x'8000'::int) > 0 AS is_heap_only
FROM heap_page_items(get_raw_page('accounts', 0));
-- 你将亲眼看到 lp=1 (t_xmin=742, t_xmax=743, t_ctid=(0,2)) 与
-- lp=2 (t_xmin=743, t_xmax=0, t_ctid=(0,2)) 共存于同一个 8KB Page 中！`
            },
            {
              type: 'callout',
              variant: 'book',
              title: '📚 架构权衡：为什么 Uber 2016 年曾从 PG 迁回 MySQL，如今大厂却又大规模回流 PG？',
              content: '《PostgreSQL指南：内幕探索》Ch.5 深刻揭示了 Heap MVCC 的双刃剑：\n- **PG 的致命痛点（Uber 2016 论文核心吐槽点）**：在非 HOT 场景下，即使只修改表中 1 个索引列，因为新版本元组获得了全新 `ctid`，**该表上的所有二级索引（哪怕有 10 个未修改的索引）都必须同步插入一条指向新 `ctid` 的索引项**，带来严重的**写放大（Write Amplification）**与索引膨胀！而 InnoDB 二级索引存的是逻辑主键值，更新非索引列时其他二级索引纹丝不动。\n- **PG 的天然优势**：大事务回滚（`ROLLBACK`）只需在 `CLOG` 中把事务状态标为 `ABORTED`，**毫秒级瞬间完成**，绝不会像 InnoDB 那样执行耗时数小时的 Undo 回放导致实例卡死；同时没有长事务阻塞 Undo Purge 拖垮所有表的问题。\n- **现代 PG 14~18 的逆袭**：借助 **HOT 更新**、B-Tree 去重（Deduplication）、Bottom-up 索引死元组删除（PG 14+，即使未触发 VACUUM 也能在页分裂前自动清理过期索引项）以及 PG 17 的 `TidStore` 内存结构，PG 写放大痛点已大幅缓解。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、表膨胀的克星：HOT 更新机制、`fillfactor` 与 `pg_repack` 在线瘦身',
          blocks: [
            {
              type: 'text',
              content: '理解了非 HOT 更新会导致「全表二级索引写放大」，你就能立刻领悟 PostgreSQL 历史上最伟大的性能优化之一——**HOT（Heap-Only Tuple，堆内元组）更新**。\n\n当一条 `UPDATE` 语句同时满足以下**两个黄金条件**时，PostgreSQL 会触发 HOT 更新：\n1. **所有被修改的列均不在任何索引中**（包括表达式索引与部分索引的谓词列）；\n2. **旧版本所在的同一个 8KB 数据页内，仍有足够的空闲空间**容纳新版本元组。\n\n一旦命中 HOT，旧元组的 `t_infomask2` 会打上 `HEAP_HOT_UPDATED` 标记，新元组打上 `HEAP_ONLY_TUPLE` 标记，并由旧元组的 `t_ctid` 链接到新元组。最神奇的是：**该表上的所有索引完全不需要做任何修改！** 索引依然指向旧元组的根槽位（Root Line Pointer），查询通过索引定位到旧槽位后，沿着同一页内的 HOT 链瞬间跳转即可拿到最新版本（全程零额外磁盘 I/O）。不仅如此，下一次任何 `SELECT` 或 `UPDATE` 访问该页时，如果发现页内空间不足，还会触发极其轻量的 **Page-Level Pruning（页内剪枝）**，直接把不再被任何活跃事务可见的旧 HOT 版本回收重用，连 Autovacuum 都无需出动！'
            },
            {
              type: 'diagram',
              title: '图 22-3：HOT 更新与页内剪枝（Page-Level Pruning）机制',
              content: `  [B-Tree 索引项: key='order_99' ──▶ 永远只指向 (Page 5, lp=1)]
                                                │
  ┌────────────────────────── Heap Page #5 ─────▼─────────────────────────┐
  │  Line Pointer Array:                                                  │
  │    lp=1 (Root) ──▶ [v1: xmin=10, xmax=20, HOT_UPDATED, ctid=(5,2)]   │
  │    lp=2        ──▶ [v2: xmin=20, xmax=30, HOT_UPDATED|HEAP_ONLY]     │
  │    lp=3 (Live) ──▶ [v3: xmin=30, xmax=0,  HEAP_ONLY,   status='DONE']│
  │                                                                       │
  │  ═══ 触发页内剪枝 (当所有活跃事务 XID > 30) ═══                         │
  │    lp=1 直接重定向 (LP_REDIRECT) ──▶ lp=3                              │
  │    v1, v2 物理字节空间瞬间释放，供下一次 HOT 更新原地复用！                │
  └───────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'code',
              lang: 'sql',
              title: '生产级 HOT 命中率监控、fillfactor 调优与膨胀诊断 SQL',
              content: `-- 1. 监控核心高频更新表的 HOT 更新命中率与死元组比例
SELECT
    schemaname || '.' || relname AS table_name,
    n_live_tup,
    n_dead_tup,
    ROUND(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 2) AS dead_pct,
    n_tup_upd,
    n_tup_hot_upd,
    ROUND(100.0 * n_tup_hot_upd / NULLIF(n_tup_upd, 0), 2) AS hot_ratio_pct,
    last_autovacuum
FROM pg_stat_user_tables
WHERE n_tup_upd > 10000
ORDER BY n_dead_tup DESC
LIMIT 10;

-- 2. 为高频 UPDATE 的账户/订单表预留 30% 页内空间给 HOT 更新
-- 默认 fillfactor=100（页写满后无法原地 HOT，被迫跨页更新导致索引写放大）
ALTER TABLE accounts SET (fillfactor = 70);
-- 注意：修改 fillfactor 只影响后续新写入的页，存量数据需通过 pg_repack 重排生效！

-- 3. 精准评估表物理膨胀（配合 pgstattuple 扩展，抽样版 pgstattuple_approx 几乎无锁开销）
CREATE EXTENSION IF NOT EXISTS pgstattuple;
SELECT
    pg_size_pretty(table_len) AS total_size,
    approx_tuple_percent      AS live_pct,
    dead_tuple_percent        AS dead_pct,
    approx_free_percent       AS free_space_pct
FROM pgstattuple_approx('accounts');`
            },
            {
              type: 'text',
              content: '当一张表因为历史大批量 `DELETE`、长事务阻塞或 Autovacuum 调优不当，导致物理体积从 20GB 膨胀到 150GB（其中 130GB 是空洞或死元组）时，执行普通 `VACUUM` 只能把死元组空间标记为**表内可复用（登记到 FSM 空闲空间映射表）**，而**几乎不会把磁盘空间归还给操作系统**（除非文件末尾恰好全为空页）。\n\n如果此时有新人执行 `VACUUM FULL accounts;`，那将是一场灾难——`VACUUM FULL` 会全程持有最高级别的 **`ACCESS EXCLUSIVE` 锁**，彻底阻塞该表的所有 `SELECT`/`INSERT`/`UPDATE`/`DELETE`，150GB 大表可能锁表数十分钟直接引发全站故障！企业生产环境的唯一标准武器是 **`pg_repack`**。'
            },
            {
              type: 'list',
              ordered: false,
              title: '表膨胀瘦身工具终极对比与 pg_repack 原理',
              items: [
                '**普通 `VACUUM`**：仅持有 `SHARE UPDATE EXCLUSIVE` 锁（完全不阻塞业务 DML 读写），清理死元组、更新 FSM/VM（Visibility Map）并复用内部空间，但不缩小磁盘物理文件大小。',
                '**`VACUUM FULL`（生产禁用！）**：重写整张表与所有索引，回收磁盘空间，但全程持有 **`ACCESS EXCLUSIVE` 排他锁**，读写全阻断，仅适用于离线维护窗口。',
                '**`pg_repack`（在线无锁重组神器）**：① 创建一张新结构和新 `fillfactor` 的影子表 + 变更日志表 + 触发器记录增量 DML；② 在线全量拷贝旧表活数据并重建索引；③ 循环追平日志表中的增量变更；④ 仅在最后元数据切换（Swap OID）时持有**几毫秒**的 `ACCESS EXCLUSIVE` 锁，实现零停机在线瘦身与 `fillfactor` 落地！要求表必须具备**主键或非空唯一索引**。'
              ]
            },
            {
              type: 'code',
              lang: 'bash',
              title: '使用 pg_repack 在线消除 150GB 订单表膨胀（低峰期安全命令）',
              content: `# --no-order 避免按主键排序减少内存/临时磁盘消耗；-j 4 并行重建索引；
# --wait-timeout 60 设置等待最终切换锁超时时间为 60 秒，避免慢查询导致锁队列雪崩
pg_repack -h 10.0.1.25 -p 5432 -U postgres -d trade_db \\
  --table public.orders \\
  --no-order \\
  --jobs 4 \\
  --wait-timeout 60 \\
  --no-kill-backend`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Autovacuum 生产级调优与事务 ID 回卷（Wraparound）终极排雷',
          blocks: [
            {
              type: 'text',
              content: '许多团队对 PostgreSQL 的恐惧都源于两个词汇：**「Autovacuum 追不上写入」**和**「Transaction ID Wraparound（事务 ID 回卷）」**。默认配置是给几十 MB 的小表准备的，在动辄数亿行的企业级大表上完全不够用：\n\n默认触发 VACUUM 的公式为：\n`死元组阈值 = autovacuum_vacuum_threshold (50) + autovacuum_vacuum_scale_factor (0.2) × 表当前活行数`\n\n算一笔账：一张 **1 亿行**的交易流水表，默认必须积累 **2,000 万条死元组**（20%）才会触发一次 Autovacuum！此时表已经严重膨胀、索引扫描充斥海量无效指针，而且一旦触发，单次清理 2,000 万行会持续数小时、打满磁盘 I/O。此外，默认的 `autovacuum_vacuum_cost_limit = 200`（按页读写计费的限流配额）极其保守，在现代 NVMe SSD 上把清理速度死死锁在每秒仅 **8~16 MB/s**，面对高频写入根本追不上！'
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 PG 17 内核里程碑：TidStore 彻底终结 1GB VACUUM 内存魔咒',
              content: '在 PostgreSQL 16 及以前，VACUUM 用一段连续线性数组存储待清理的死元组 TID，受限于 `MaxAllocSize` 硬上限 **1GB**。面对超大型膨胀表，一次扫描收集的死元组超过 1GB 就会被迫中断、先把全表所有索引完整扫描清理一遍，然后再回来继续扫表（Multi-pass Index Vacuum），耗时成倍暴增！\n**PostgreSQL 17** 引入了基于 **Radix Tree（基数树）的 `TidStore`** 数据结构：内存占用最高降低 **20 倍**，且彻底打破 1GB 上限，内存按需动态增长，超大表往往单趟扫描即可完成全部索引清理！'
            },
            {
              type: 'text',
              content: '比表膨胀更凶险的是**事务 ID 回卷（XID Wraparound）**。由于元组头的 `xmin`/`xmax` 是 **32 位无符号整数**（总数约 42.9 亿），PostgreSQL 采用模 $2^{32}$ 环形算术比较新旧：任意时刻最多允许跨越 $2^{31}$（约 **21.47 亿**）个活跃事务差值。如果某条远古记录的 `xmin` 始终不处理，当全局 XID 向前推进超过 21.47 亿次后，按环形算术这条老数据的 `xmin` 会突然变成「未来事务」——**全表历史数据瞬间从所有查询视野中凭空消失！**\n\nPostgreSQL 的防线称为 **Freeze（冻结）**：VACUUM 会将早于 `vacuum_freeze_min_age`（默认 5000 万）的已提交元组打上 `HEAP_XMIN_FROZEN` 标记，使其永远对所有事务无条件可见，彻底退出环形比较。防线按四级梯度推进：\n1. **`autovacuum_freeze_max_age = 200,000,000`（2 亿）**：一旦某张表的 `age(relfrozenxid)` 触碰此线，即使关闭了 autovacuum，内核也会强制拉起 `autovacuum: VACUUM public.xxx (to prevent wraparound)`；\n2. **`vacuum_failsafe_age = 1,600,000,000`（16 亿，PG 14+）**：触发安全阀！自动忽略一切 cost 限流、跳过耗时索引清理，全速抢救冻结堆表；\n3. **约 21.44 亿（距上限仅剩 300 万事务）**：**停服熔断！** PostgreSQL 拒绝一切写事务（`ERROR: database is not accepting commands to avoid wraparound data loss`），必须停库进入单用户模式手工执行 `VACUUM FREEZE`！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '生产级 Autovacuum 调优模板与事务 ID 回卷 / 长事务告警巡检',
              content: `-- ==================== 1. postgresql.conf 全局 NVMe 生产调优 ====================
-- autovacuum_max_workers = 6                -- 并发清理 worker 数（默认 3）
-- autovacuum_naptime = '15s'                -- 唤醒检查间隔（默认 1min）
-- autovacuum_vacuum_cost_limit = 2000       -- 现代 NVMe 放开 I/O 限流（默认 200 太保守）
-- autovacuum_vacuum_cost_delay = '2ms'      -- 每次达限后的休眠间隔（PG 12+ 默认已为 2ms）
-- autovacuum_work_mem = '1GB'               -- 每个 worker 可用内存（PG 17 TidStore 下效率极高）
-- autovacuum_freeze_max_age = 400000000     -- 大吞吐集群可适当放宽至 4 亿，平滑防回卷风暴

-- ==================== 2. 亿级超大核心表「按表定制」固定阈值策略 ====================
-- 将 scale_factor 设为 0.01（甚至 0）配合固定 threshold，实现「小步快跑」而非攒大招！
ALTER TABLE orders SET (
    autovacuum_vacuum_scale_factor = 0.01,       -- 死元组达 1% 即触发（而非 20%）
    autovacuum_vacuum_threshold = 50000,
    autovacuum_analyze_scale_factor = 0.005,     -- 更频繁刷新统计信息，防止执行计划跑偏
    autovacuum_vacuum_cost_limit = 3000,         -- 给核心热点表单独开绿灯
    fillfactor = 80
);

-- ==================== 3. 事务 ID 回卷监控（接入 Prometheus 告警：> 10 亿 P1 告警） ====================
SELECT
    datname,
    age(datfrozenxid) AS xid_age,
    ROUND(100.0 * age(datfrozenxid) / 2147483647, 2) AS pct_towards_wraparound
FROM pg_database
ORDER BY xid_age DESC;

-- 定位具体哪张表最老
SELECT oid::regclass AS table_name, age(relfrozenxid) AS xid_age,
       pg_size_pretty(pg_total_relation_size(oid)) AS total_size
FROM pg_class
WHERE relkind IN ('r', 'm')
ORDER BY age(relfrozenxid) DESC
LIMIT 10;

-- ==================== 4. 揪出卡死 VACUUM 回收的四大元凶 ====================
-- 元凶 A: 长事务 / idle in transaction（钉死全局 xmin 导致所有表死元组均无法回收！）
SELECT pid, usename, state, backend_xmin,
       now() - xact_start AS xact_duration, left(query, 80) AS query_snippet
FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL
ORDER BY age(backend_xmin) DESC LIMIT 10;

-- 元凶 B: 残留的逻辑/物理复制槽 (pg_replication_slots.xmin / catalog_xmin)
SELECT slot_name, slot_type, active, xmin, catalog_xmin FROM pg_replication_slots;

-- 元凶 C: 孤儿两阶段提交事务 (pg_prepared_xacts)
SELECT gid, prepared, owner, database FROM pg_prepared_xacts;

-- 元凶 D: 生产必配安全兜底参数，自动斩断忘提交的僵尸连接！
-- ALTER SYSTEM SET idle_in_transaction_session_timeout = '5min';
-- ALTER SYSTEM SET transaction_timeout = '30min';  -- PG 17 新增：限制整个事务最大时长！`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么明明对 10 亿行的表手动执行了 `VACUUM VERBOSE orders`，输出却显示 `dead row versions cannot be removed yet`？',
                  a: '这是生产中最高频的血案！VACUUM 只能清理 `xmax` 小于当前**全局最老活跃快照 `GlobalXmin`** 的死元组。一旦系统中存在以下四大「xmin 钉子户」之一，哪怕它在查另一张无关的小表，都会锁死全库所有表的死元组回收：\n1. **长时间未提交的事务**（尤其是应用代码忘记关闭的 `idle in transaction` 连接，必须配置 `idle_in_transaction_session_timeout` 和 PG 17 新增的 `transaction_timeout`）；\n2. **失效的复制槽**（`pg_replication_slots` 中 `active = false` 但保留着古老 `xmin`/`catalog_xmin`）；\n3. **启用了 `hot_standby_feedback = on` 的只读从库**上跑着长达数小时的离线报表大查询，把从库的旧 `xmin` 反馈给了主库；\n4. **遗留未决的 2PC 预备事务**（`pg_prepared_xacts`）。'
                },
                {
                  q: 'PostgreSQL 里的子事务（`SAVEPOINT` / PL/pgSQL `EXCEPTION` 块）为什么在高并发下会导致灾难级雪崩？',
                  a: '每个 `SAVEPOINT` 都会消费一个真正的 32 位 XID（加速回卷），更致命的是每个后端进程在共享内存中最多只能缓存 **64 个**活跃子事务 XID（`PGPROC_MAX_CACHED_SUBXIDS = 64`）。一旦某条事务嵌套超过 64 层 `SAVEPOINT` 发生溢出（`Subtrans Overflow`），所有其他并发查询在判断可见性时都必须去抢 `SubtransControlLock` 轻量锁并穿透读取 `pg_subtrans` SLRU 缓冲池，瞬间将整台 PG 实例的 QPS 从几万打落到几百！因此 Java 切忌在 `for` 循环内部使用 `Propagation.NESTED`（底层即为 `SAVEPOINT`）。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'pg-index-family',
      title: '23. PostgreSQL 强大索引家族与 PG 18 性能黑科技',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '跳出单一 B-Tree 局限，掌握 PG 18 Skip Scan、原生 uuidv7()、GIN 倒排、GiST 排他约束、BRIN 百倍瘦身索引与 Async I/O（io_uring）性能核弹。',
      tags: ['B-Tree Skip Scan', 'uuidv7', 'GIN', 'GiST', 'BRIN', 'io_uring', 'EXPLAIN'],
      books: ['《PostgreSQL修炼之道》Ch.7', '《PostgreSQL 18 Docs》Skip Scan & Async I/O'],
      enterpriseContext: '在 MySQL 中，产品经理提一个「商品多标签任意组合筛选」「模糊搜索 `LIKE \'%手机%\'`」「会议室时段防重预订」或「百亿审计日志按时间范围查询」，后端往往立刻引入 Elasticsearch + Redis 分布式锁 + 分库分表。而在 PostgreSQL 中，凭借可扩展的索引访问方法框架（Index Access Methods）与 PG 18 的最新内核黑科技，一个 SQL + 一个精准索引就能以百分之一的架构复杂度吊打上述痛点。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、B-Tree 进化论：PG 18 Skip Scan、原生 `uuidv7()` 与覆盖索引',
          blocks: [
            {
              type: 'text',
              content: 'B-Tree 依然是关系型数据库的中流砥柱，但 PostgreSQL 的 B-Tree 在 13~18 版本经历了脱胎换骨的进化：\n\n1. **PG 13+ B-Tree 去重（Deduplication）**：当索引列存在大量重复值（如 `status`、`tenant_id`）时，叶子节点自动将相同键值合并为一个压缩 Posting List，索引体积缩小 2~4 倍。\n2. **覆盖索引（Covering Index：`INCLUDE`）与 Index-Only Scan**：把无需排序但查询需要返回的列放进 `INCLUDE (...)`，它们只存储在叶子节点而不进入上层分支节点，保持树高矮胖。**关键细节**：由于 PG 索引项本身不含 MVCC 的 `xmin`/`xmax`，能否真正跳过回表（Index-Only Scan），取决于该数据页在 **Visibility Map（VM，可见性映射表）** 中是否标记为 `all-visible`！若表很久没被 VACUUM 刷新 VM，`EXPLAIN (ANALYZE, BUFFERS)` 会显示巨额 `Heap Fetches`，Index-Only Scan 将退化为高频回表！\n3. **PG 18 重磅特性 #1：B-Tree Skip Scan（跳跃扫描）**：以往铁律「联合索引 `(tenant_id, status, created_at)` 必须遵守最左前缀原则，缺失 `tenant_id` 必然失效」。PG 18 打破了这道铁律！当前导列基数较低（例如系统只有 20 个租户或 5 种状态）时，优化器能够自动在 B-Tree 上枚举前导列的不同离散值，跳跃定位每个 `(tenant_id_i, status=\'PAID\')` 子区间，免去为不同查询组合重复建立多套冗余复合索引的痛苦！\n4. **PG 18 重磅特性 #2：内置原生 `uuidv7()`**：分布式系统用 `gen_random_uuid()`（随机 UUIDv4）做主键堪称 B-Tree 性能杀手——每次插入随机命中不同叶子页，导致频繁 **50% 空间页分裂、Buffer Pool 缓存污染，以及检查点后的海量 WAL Full Page Writes（整页写）风暴**。PG 18 原生实现了 RFC 9562 标准的 **`uuidv7()`**，高 48 位编码毫秒级 Unix 时间戳并附带亚毫秒级单调递增序列，低位保持全局唯一随机性，实现了**「分布式无中心生成 + B-Tree 顺序尾插写入」**的完美统一！'
            },
            {
              type: 'diagram',
              title: '图 23-1：UUIDv4 随机写灾难 vs PG 18 原生 uuidv7() 顺序尾插',
              content: `  [UUIDv4: gen_random_uuid()] — 完全随机，每次插入撕裂整个 B-Tree
     随机键 9f3a.. ──▶ Page #12 (未在缓存 -> 磁盘读 + 页分裂 + 8KB WAL FPW)
     随机键 1b8c.. ──▶ Page #847 (缓存抖动 -> 脏页扩散全盘 -> Checkpointer 写风暴)
     随机键 e401.. ──▶ Page #309 (索引碎片率高达 40%+)

  [PG 18 UUIDv7: uuidv7()] — 48-bit 毫秒时间戳 | 12-bit 单调递增 | 62-bit 随机数
     0195a8f2-7c01-... ──┐
     0195a8f2-7c02-... ──┼──▶ 全部集中尾插至最右侧热页 Page #999！(缓存命中 99.9%)
     0195a8f2-7c03-... ──┘    零随机页分裂，WAL 体积骤降 60%~80%！

  [PG 18 B-Tree Skip Scan] — 索引 (status, created_at)，查询跳过前导列 status：
     WHERE created_at >= '2026-01-01'
     PG 18 自动跳跃探测：
       probe 1: (status='CANCELLED', created_at >= '2026-01-01') ──▶ 命中
       probe 2: (status='PAID',      created_at >= '2026-01-01') ──▶ 命中
       probe 3: (status='PENDING',   created_at >= '2026-01-01') ──▶ 命中
     (EXPLAIN 中新增指标 "Index Searches: 3" 清晰展示跳跃探测次数！)`
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'PG 18 原生 uuidv7() 主键、覆盖索引与 B-Tree Skip Scan 实战',
              content: `-- 1. PG 18 直接用原生 uuidv7() 作为分布式趋势递增主键（告别雪花算法发号器与 UUIDv4 膨胀）
CREATE TABLE payment_orders (
    id          UUID PRIMARY KEY DEFAULT uuidv7(),
    tenant_id   SMALLINT NOT NULL,     -- 低基数列（例如 10 个核心业务线）
    status      SMALLINT NOT NULL,     -- 低基数列（0~4 五种状态）
    amount_cent BIGINT   NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 提取 uuidv7 中内嵌的精确生成时间（PG 18 原生内置 uuid_extract_timestamp()！）
SELECT id, uuid_extract_timestamp(id) AS generated_at FROM payment_orders LIMIT 3;

-- 2. 复合覆盖索引：查询条件列放前面，仅需返回的非过滤列放 INCLUDE
CREATE INDEX idx_orders_tenant_created_cov
    ON payment_orders (tenant_id, created_at)
    INCLUDE (amount_cent, status);

-- 3. PG 18 Skip Scan 实战：即使 WHERE 未写前导列 tenant_id，也能命中索引！
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, amount_cent
FROM payment_orders
WHERE created_at >= now() - INTERVAL '10 minutes';
-- PG 18 典型输出片段：
-- Index Only Scan using idx_orders_tenant_created_cov on payment_orders
--   Index Cond: (created_at >= (now() - '00:10:00'::interval))
--   Heap Fetches: 0                 <-- VM 干净时实现 100% 纯索引扫描！
--   Index Searches: 10              <-- 自动跳跃扫描了 10 个 distinct tenant_id 槽位！
--   Buffers: shared hit=38`
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、GIN 与 GiST：从模糊搜索 `LIKE \'%foo%\'` 到防超订排他约束',
          blocks: [
            {
              type: 'text',
              content: 'B-Tree 只擅长「单值全序比较（`=`, `<`, `>`, `BETWEEN`）」，面对**多值复合类型**（JSONB 文档、数组 `TEXT[]`、全文分词 `tsvector`、任意子串三元组）或**二维空间/时间区间重叠**则束手无策。PostgreSQL 为此提供了两大神级索引引擎：**GIN** 与 **GiST**。\n\n**GIN（Generalized Inverted Index，通用倒排索引）** 的数据结构本质上与 Elasticsearch/Lucene 倒排索引如出一辙：它把一行复合数据拆分成多个原子 Key（例如一条 JSON 的各个键值对、一段商品标题拆解出的所有 3-gram 三元组），在主 B-Tree 中存储所有去重后的 Key，每个 Key 指向包含该 Key 的行指针列表（Posting List，超大时升级为 Posting Tree）。配合官方自带的 **`pg_trgm`** 扩展，PostgreSQL 可以让原本必然全表扫描的 **`LIKE \'%华为手机%\'`、`ILIKE` 和正则表达式 `~*`** 在百万级商品表上做到 **2 毫秒级**响应！'
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ GIN 索引生产踩坑：fastupdate Pending List 引发的毛刺抖动',
              content: '因为插入 1 行含 80 个关键词的 JSONB 需要同时更新 GIN 树中 80 个倒排链表，直接实时写入太慢，PG 默认开启 **`fastupdate = on`**，先把变更暂存在一个未排序的 **Pending List（默认上限 `gin_pending_list_limit = 4MB`）** 中。带来的隐患是：\n1. 每次 GIN 查询都必须额外线性扫描整个 Pending List，且一旦 Pending List 攒满 4MB，**某个倒霉的业务写入线程会被迫阻塞数百毫秒执行同步刷盘合并**！\n2. 调优建议：对延迟极其敏感的高并发读表，可将 `gin_pending_list_limit` 调小至 `1MB` 甚至建索引时设为 `WITH (fastupdate = off)`（配合批量写入），由业务写入平摊微秒级成本换取极致的 P99 稳定性。'
            },
            {
              type: 'text',
              content: '**GiST（Generalized Search Tree，通用搜索树）** 则是一种平衡的多叉包围盒（Bounding Box）树架构，专门解决「空间包含、距离最近邻 KNN（`<->`）、时间区间重叠（`&&`）」问题。它在企业后端中有一个堪称「架构降维打击」的绝技——**排他约束（Exclusion Constraint）**！\n\n思考一个经典高并发难题：酒店订房、会议室预约、医疗挂号或优惠券生效期排期，要求**同一个房间在任意重叠的时间段内绝不允许被预订两次**。传统 MySQL 方案必须依赖应用层分布式锁（Redis Redlock 存在 GC 停顿续期漏洞）+ 悲观锁查范围 + `REPEATABLE READ` 极易触发间隙锁死锁。而在 PostgreSQL 中，只需在表定义上加一条基于 GiST 索引的 **`EXCLUDE USING gist`** 约束，**数据库内核直接在底层原子裁决时间区间冲突，并发再高也零超订、零应用层分布式锁**！（PG 18 更进一步原生支持 SQL:2011 标准的 `PRIMARY KEY (room_id, during WITHOUT OVERLAPS)` 语法糖，底层同样由 GiST 驱动！）'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'GIN 加速全模糊搜索 + GiST 排他约束根治会议室/酒店并发超订',
              content: `-- ==================== 场景 A：pg_trgm + GIN 毫秒级加速 LIKE '%keyword%' ====================
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE products (
    id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title   TEXT NOT NULL,
    tags    TEXT[] NOT NULL DEFAULT '{}'
);

-- 为 title 建立三元组倒排索引（支持前后双通配符 %foo% 与 ILIKE）
CREATE INDEX CONCURRENTLY idx_products_title_trgm
    ON products USING gin (title gin_trgm_ops);

-- 为数组 tags 建立 GIN 索引（支持 @> 包含、&& 交集）
CREATE INDEX CONCURRENTLY idx_products_tags_gin
    ON products USING gin (tags);

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title FROM products
WHERE title ILIKE '%降噪耳机%' AND tags @> ARRAY['数码', '自营'];
-- 执行计划自动执行 BitmapAnd 合并两个 GIN 索引位图，毫秒返回！

-- ==================== 场景 B：GiST 排他约束彻底消灭预约超订（无需 Redis 锁） ====================
CREATE EXTENSION IF NOT EXISTS btree_gist; -- 允许将普通标量 = 与范围 && 组合进同一个 GiST 索引

CREATE TABLE room_bookings (
    id       UUID PRIMARY KEY DEFAULT uuidv7(),
    room_id  INT NOT NULL,
    user_id  BIGINT NOT NULL,
    during   TSTZRANGE NOT NULL,           -- 左闭右开时间戳范围，如 [2026-05-01 10:00, 12:00)
    status   TEXT NOT NULL DEFAULT 'CONFIRMED',
    -- 内核级排他约束：同一 room_id 在非取消状态下，任何两行的时间区间不得重叠 (&&)！
    CONSTRAINT no_room_double_booking
        EXCLUDE USING gist (
            room_id WITH =,
            during  WITH &&
        ) WHERE (status <> 'CANCELLED')
);

-- 并发测试：两个并发事务同时预订 101 会议室的重叠时段
INSERT INTO room_bookings (room_id, user_id, during)
VALUES (101, 1001, '[2026-06-01 14:00+08, 2026-06-01 16:00+08)'); -- 成功

INSERT INTO room_bookings (room_id, user_id, during)
VALUES (101, 1002, '[2026-06-01 15:30+08, 2026-06-01 17:00+08)');
-- 内核原子拦截并抛出 SQLSTATE 23P01 (exclusion_violation)，绝无超订漏洞！
-- 且若原订单取消 (UPDATE SET status='CANCELLED')，因为 WHERE 条件排除，该时段立即自动释放！`
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、BRIN 百倍瘦身、部分索引与 `CONCURRENTLY` 无锁建索引实战',
          blocks: [
            {
              type: 'text',
              content: '当面对**百亿级时序传感器数据、支付审计流水或操作日志表**时，单单给 `created_at` 建一个 B-Tree 索引可能就占用 **80GB~150GB** 内存与磁盘，而且每次写入还要维护庞大的 B-Tree！PostgreSQL 给出的降维打击武器是 **BRIN（Block Range Index，块范围索引）**。\n\nBRIN 的设计极其巧妙：它根本不为每一行建索引，而是每连续 **128 个数据页（`pages_per_range = 128`，即 1MB 物理块）** 仅记录一条极小的摘要——`[min_val, max_val, has_nulls]`！对于按时间顺序只追加写入（Append-Only）的日志表，物理存储顺序与 `created_at` 高度线性相关（`pg_stats.correlation ≈ 1.0`）。一张 **500GB** 的表，B-Tree 索引约 **40GB**，而 BRIN 索引竟然只有 **12MB**——**瘦身超过 3,000 倍**，且写入几乎零开销！查询某小时日志时，BRIN 迅速跳过 99.9% 的无关 1MB 物理块，只读取命中的少数块并做精确过滤。'
            },
            {
              type: 'table',
              title: '表 23-1：PostgreSQL 核心索引家族全景选型速查表',
              headers: ['索引类型', '底层结构', '核心适用场景与操作符', '体积/写入代价', '致命禁忌（慎用场景）'],
              rows: [
                ['B-Tree (默认)', 'Lehman-Yao 并发 B+Tree', '等值 `=`、范围 `< > BETWEEN`、`ORDER BY`、左前缀 `LIKE \'abc%\'`、PG 18 Skip Scan', '体积中；写代价中', '多值 JSON/数组、前导通配符 `%abc%`、几何空间重叠'],
                ['GIN', '多键倒排树 + Posting Tree', 'JSONB `@>`/`?`、数组 `@>`/`&&`、`pg_trgm` 全模糊 `LIKE \'%abc%\'`、全文检索 `@@`', '体积较大；写代价高（靠 `fastupdate` 缓冲）', '高频率小表更新且未调优 Pending List；普通标量范围排序'],
                ['GiST', '平衡 R-Tree / 包围盒搜索树', 'PostGIS 地理空间、范围类型 `&&`、**排他约束防超订**、最近邻 KNN `<->`', '体积中；写代价中高', '普通高基数等值查询（精度与速度远不如 B-Tree）'],
                ['BRIN', '连续物理块（默认 1MB）Min/Max 摘要', '百亿级只追加（Append-Only）时序/审计/IoT 表按时间或自增 ID 范围查询', '**体积缩小 100~3000 倍**；写代价近乎为零', '频繁 `UPDATE`/`DELETE` 打乱物理相关性（`|correlation| < 0.8`），或精确单行点查'],
                ['Hash', '线性可扩展哈希表（PG 10+ 已支持 WAL 崩溃安全）', '超长文本/URL 的纯等值 `=` 精确查询（比 B-Tree 更小）', '体积较小；写代价低', '不支持范围、排序、唯一约束与多列联合']
              ]
            },
            {
              type: 'text',
              content: '另一项极具性价比的工程利器是 **部分索引（Partial Index：`WHERE` 条件索引）**。真实业务中，99.5% 的订单处于 `COMPLETED`/`CANCELLED` 终态，后台定时任务每秒都在轮询「待支付或待重试的 0.5% 订单」。传统全表索引把 99.5% 毫无查询价值的终态数据统统塞进索引树；而部分索引 `WHERE status IN (\'PENDING\', \'RETRY\')` 只索引这 0.5% 的活跃行——**索引体积缩小 200 倍，长驻 Shared Buffers 永不换出，且终态订单归档更新零索引开销！**\n\n最后务必牢记线上 DDL 铁律：普通 `CREATE INDEX` 会持有 **`SHARE` 锁**，虽然不阻塞 `SELECT`，但会**彻底卡死该表的所有 `INSERT`/`UPDATE`/`DELETE` 写入**！生产环境在线建索引必须无条件使用 **`CREATE INDEX CONCURRENTLY`**。它分两阶段扫描表并等待老事务结束，全程仅持 `SHARE UPDATE EXCLUSIVE` 锁，实现零阻塞读写！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'BRIN 百倍瘦身索引、部分索引与 CONCURRENTLY 异常排查实战',
              content: `-- 1. 百亿级审计日志表使用 BRIN 索引（pages_per_range=32 提高时间过滤精度，开启 autosummarize）
CREATE TABLE audit_logs (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    tenant_id   INT NOT NULL,
    action      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX CONCURRENTLY idx_audit_logs_created_brin
    ON audit_logs USING brin (created_at)
    WITH (pages_per_range = 32, autosummarize = on);

-- 检查物理相关性（越接近 +1 或 -1，BRIN 效果越惊艳！）
SELECT tablename, attname, correlation
FROM pg_stats
WHERE tablename = 'audit_logs' AND attname = 'created_at';

-- 2. 部分索引：只为占总表 0.2% 的「未完成任务」建索引，极速扫描且几乎不占内存
CREATE INDEX CONCURRENTLY idx_tasks_pending_schedule
    ON async_tasks (next_retry_at)
    WHERE status IN ('PENDING', 'RETRYING');
-- 注意：查询 SQL 的 WHERE 必须逻辑蕴含索引的 WHERE 谓词，优化器才会选中该部分索引！
SELECT id, payload FROM async_tasks
WHERE status = 'PENDING' AND next_retry_at <= now()
ORDER BY next_retry_at LIMIT 100;

-- 3. CONCURRENTLY 避坑：若建索引途中遇唯一冲突或被取消，会残留一个 INVALID 死索引！
-- 它不被查询使用，却依然拖慢每次写入！上线后务必巡检清理：
SELECT indexrelid::regclass AS invalid_index, indrelid::regclass AS table_name
FROM pg_index
WHERE NOT indisvalid;
-- 发现残留后执行无锁删除：DROP INDEX CONCURRENTLY <invalid_index>;`
            },
            {
              type: 'lab-link',
              labId: 'btree-explain',
              title: '打开交互实验室：索引路径与 EXPLAIN 模拟器',
              desc: '直观对比不同索引策略的执行代价'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、PG 18 异步 I/O（`io_uring`）革命与 `EXPLAIN (ANALYZE, BUFFERS)` 诊断心法',
          blocks: [
            {
              type: 'text',
              content: '在 PostgreSQL 17 之前，后端进程发起磁盘读取本质上是**同步阻塞的 `pread()` 系统调用**：进程发起一次 8KB 页读取后只能干等内核完成 I/O，严重浪费现代 NVMe SSD 和云盘（AWS gp3/io2）的高队列深度并发吞吐能力，高度依赖 OS 的盲目顺序预读（Read-Ahead）碰运气。\n\n**PostgreSQL 18 正式落地了酝酿数年的全新异步 I/O（AIO）子系统**！这是 PG 历史上最底层的存储引擎跃迁之一。通过全新参数 **`io_method`**，PG 18 允许在扫描数据页、执行 Bitmap Heap Scan（高随机读杀手！）、VACUUM 清理和 `ANALYZE` 抽样时，由 PostgreSQL 内核主动把未来数十个待访问的数据页批量提交异步 I/O 队列，实现 **CPU 计算解析当前页与 NVMe 并发读取后续页完全重叠流水线化**！'
            },
            {
              type: 'diagram',
              title: '图 23-2：传统同步 pread() 停顿 vs PG 18 Async I/O (io_uring) 并发流水线',
              content: `  [PG 16 及以前 — 同步阻塞 I/O (io_method = sync)]
  CPU:  [解析P1]----等待磁盘----[解析P2]----等待磁盘----[解析P3]----等待磁盘----
  NVMe:         [==读 P2==]             [==读 P3==]             [==读 P4==]
  痛点: 大量时间耗在 I/O Wait，Bitmap Heap Scan 随机读冷数据性能惨烈！

  [PG 18 — 异步 I/O 子系统 (io_method = io_uring / worker)]
  提交队列(SQ): 一次性异步提交 [读P2, 读P3, 读P4, 读P5, 读P6 ...] (批量并发无 syscall 风暴)
  NVMe 并发:    [==读P2==][==读P3==][==读P4==][==读P5==] (打满多队列 IOPS 带宽)
  CPU 流水线:   [解析P1][解析P2][解析P3][解析P4][解析P5] (零空转，实测吞吐暴涨 2x~3x！)`
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'PG 18 Async I/O 核心配置参数与 EXPLAIN (ANALYZE, BUFFERS) 深度解读',
              content: `-- ==================== PG 18 异步 I/O 配置 (postgresql.conf，修改 io_method 需重启) ====================
-- io_method = 'io_uring'       -- Linux 5.10+ 强推！免去进程间通信开销（跨平台默认值为 'worker'）
-- io_workers = 8               -- 当使用 io_method='worker' 时的后台 I/O 工作进程数（默认 3）
-- effective_io_concurrency = 32 -- PG 18 默认值已从 1 跃升至 16，NVMe/云盘建议设为 32~128

-- 实时查看当前 PG 18 的 AIO 状态与进行中的异步 I/O 句柄（PG 18 新增系统视图 pg_aios）
SHOW io_method;
SELECT * FROM pg_aios LIMIT 10;

-- ==================== 慢 SQL 诊断黄金命令：EXPLAIN (ANALYZE, BUFFERS) ====================
-- 注：PG 18 起 EXPLAIN (ANALYZE) 默认自动开启 BUFFERS！为兼容 PG 14~17 建议仍显式书写
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT o.id, o.amount_cent
FROM payment_orders o
WHERE o.tenant_id = 3 AND o.status = 1
ORDER BY o.created_at DESC
LIMIT 50;

/* 重点盯紧输出中的 6 个核心指标：
   1. actual time=0.042..1.835 rows=50 loops=1
      -> 注意如果 loops=10000，总耗时 = actual time × loops！（Nested Loop 爆炸元凶）
   2. Rows Removed by Filter: 185420
      -> 索引过滤性极差，白白回表读了 18.5 万行才丢弃，需调整联合索引列顺序！
   3. Heap Fetches: 12400 (出现在 Index Only Scan 中)
      -> 表缺乏及时 VACUUM 导致 Visibility Map 脏了，Index-Only Scan 退化成回表！
   4. Buffers: shared hit=120 read=4800 dirtied=15
      -> hit 是共享缓存命中；read 是穿透到 OS Cache 或磁盘（真 I/O 开销！）；
         dirtied 出现在纯 SELECT 中通常说明触发了 Hint Bit 首次刷写！
   5. Sort Method: external merge  Disk: 18432kB
      -> work_mem 不足导致落盘外排，可单会话 SET LOCAL work_mem = '64MB' 或用索引消除排序！
   6. Index Searches: 10 (PG 18 新增指标)
      -> B-Tree Skip Scan 或 = ANY(...) 数组的实际索引探针次数。
*/`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '在 `EXPLAIN (ANALYZE, BUFFERS)` 中看到 `Bitmap Heap Scan` 伴随 `Heap Blocks: exact=1200 lossy=45000`，代表什么性能隐患？',
                  a: '这是 `work_mem` 过小导致**位图退化（Lossy Bitmap）**的典型信号！Bitmap Index Scan 原本在内存中为每个命中的行记录精确的 `(Block, Offset)` 位置（`exact`）。一旦命中行数过多撑爆当前会话的 `work_mem`，PG 被迫把精确行号退化为只记录「整个 8KB 页号」（`lossy`），后续 Bitmap Heap Scan 必须把这 45,000 个数据页里的**每一条无关行**全都加载出来逐行重检（`Recheck Cond`），CPU 与缓冲池开销暴涨！适当调大 `work_mem` 或优化索引筛选性即可消除 `lossy` 块。'
                },
                {
                  q: '为什么明明给 `status` 列建了部分索引 `WHERE status = \'PENDING\'`，查询 `WHERE status = $1`（Java PreparedStatement 绑定参数）却死活走全表扫描？',
                  a: '这是 PostgreSQL 参数化查询规划（Generic Plan vs Custom Plan）的经典陷阱！虽然前 5 次执行 PG 会使用 Custom Plan（带入具体参数 `\'PENDING\'` 从而命中部分索引），但如果优化器在第 6 次尝试评估 Generic Plan（未知 `$1` 值，无法确定是否满足 `WHERE status = \'PENDING\'`，只能走全表扫描）的估算成本偏低，就可能切到 Generic Plan！**最佳实践**：部分索引的谓词条件应尽量直接写死在 SQL 字面量中（`WHERE status = \'PENDING\' AND user_id = $1`），绝不要把部分索引的条件列参数化。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'pg-enterprise-multimodel',
      title: '24. PG 企业级高阶能力：JSONB、窗口函数、pgvector 与逻辑复制',
      difficulty: '专家',
      readTime: '32 分钟',
      summary: '拥抱「Just Use Postgres」现代极简架构，实战 JSONB 高效索引、分析型窗口函数与递归 CTE、pgvector 混合检索（HNSW vs IVFFlat）以及基于 pgoutput 的逻辑复制与企业选型决策。',
      tags: ['JSONB', '窗口函数', 'pgvector', 'HNSW', '逻辑复制', '一库多模'],
      books: ['《PostgreSQL修炼之道》Ch.10', '《PostgreSQL指南：内幕探索》Ch.9', '《PostgreSQL 18 Docs》Logical Replication'],
      enterpriseContext: '过去十年流行的「多专库拼装架构」（MySQL 存交易 + MongoDB 存扩展属性 + Elasticsearch 做检索 + Pinecone 存 AI 向量 + RabbitMQ 做任务队列）给中小及中大型研发团队带来了噩梦般的分布式双写一致性 Bug 与高昂运维账单。2024~2026 年全球架构圈掀起「Just Use Postgres」风潮——用一台 ACID 强一致的 PostgreSQL 覆盖 85% 的多模业务，同时清醒地划定它的架构边界。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、「Just Use Postgres」一库多模哲学与 `JSONB` 极致索引实践',
          blocks: [
            {
              type: 'text',
              content: '「Just Use Postgres」绝不是盲目吹捧 PG 能替代所有组件，而是**基于系统熵减（Complexity Reduction）的架构经济学**：每引入一个外部异构存储（如 MongoDB 或独立向量库），系统就会凭空多出**跨库双写事务不一致、数据同步延迟、独立备份恢复链路、多套权限审计与翻倍的云账单**。在单集群日增量百 GB、峰值数万 QPS 的绝大多数企业业务（90%+ 的 SaaS、AI Agent、金融中台、电商中后台）中，PostgreSQL 的**插件生态 + 一库多模 ACID 强一致**能以极低复杂度直接交付生产级方案。\n\n其中最具代表性的多模引擎就是 **`JSONB`**（Binary JSON）。请永远远离原始的 `JSON` 类型——它只是把纯文本原样存储，每次读取都要重新解析字符串，且不支持 GIN 索引；而 **`JSONB`** 在写入时即解析为去重、按键排序的二进制树结构，不仅支持 **TOAST 透明压缩存储**、支持按路径原子局部更新（`jsonb_set`），还能直接建立 **GIN 倒排索引**，让半结构化扩展属性（如电商 SKU 规格、风控规则上下文、SaaS 自定义表单字段）拥有媲美甚至超越 MongoDB 的事务级检索能力！'
            },
            {
              type: 'table',
              title: '表 24-1：JSONB 两大 GIN 索引操作符类深度对比（jsonb_ops vs jsonb_path_ops）',
              headers: ['对比维度', 'jsonb_ops（默认操作符类）', 'jsonb_path_ops（推荐生产主力）'],
              rows: [
                ['底层索引编码', '把 JSON 中的每一个 Key 和每一个 Value 分别拆成独立倒排项', '把从根节点到叶子的完整「路径 + 值」哈希为单个 32 位哈希整数存入倒排树'],
                ['索引占用体积', '较大（约为原 JSONB 体积的 60%~120%）', '**极小（通常比 `jsonb_ops` 瘦身 40%~65%）**'],
                ['支持加速的操作符', '`@>`（包含）、`?`（键存在）、`?|`、`?&`、`@?`、`@@`', '仅支持 **`@>`（包含）**、JSONPath `@?` 与 `@@`（不支持 `?` 单独判键存在！）'],
                ['`@>` 嵌套查询性能', '需先求多个 Key 与 Value 倒排链的交集再回表重检，误报率较高', '**直接一次哈希精确命中，速度快 2~5 倍**，极低误报率'],
                ['架构选型建议', '必须频繁按 `?` 判断「某字段是否存在」的场景', '90% 的电商规格筛选/标签包含场景首选 `jsonb_path_ops`！']
              ]
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'JSONB 极致索引、表达式索引与 PG 17 SQL/JSON JSON_TABLE() 实战',
              content: `CREATE TABLE sku_catalog (
    sku_id   UUID PRIMARY KEY DEFAULT uuidv7(),
    spu_id   BIGINT NOT NULL,
    price    NUMERIC(10,2) NOT NULL,
    attrs    JSONB NOT NULL   -- 例: {"brand":"Apple","spec":{"ram":"16GB","color":"Black"},"tags":["5G","热销"]}
);

-- 1. 生产主力：jsonb_path_ops 索引，极速支撑任意深度的 @> 包含筛选
CREATE INDEX CONCURRENTLY idx_sku_attrs_path_gin
    ON sku_catalog USING gin (attrs jsonb_path_ops);

-- 2. 高频热点单字段：为高频排序/范围查询的 JSON 字段建 B-Tree 表达式索引（比 GIN 更快！）
CREATE INDEX CONCURRENTLY idx_sku_brand_btree
    ON sku_catalog ((attrs ->> 'brand'));

-- 命中 jsonb_path_ops 的极速多维包含查询（完全走 Bitmap Index Scan，零全表扫描）
EXPLAIN (ANALYZE, BUFFERS)
SELECT sku_id, price, attrs -> 'spec' ->> 'color' AS color
FROM sku_catalog
WHERE attrs @> '{"brand": "Apple", "spec": {"ram": "16GB"}}'::jsonb
  AND price <= 9999.00;

-- 3. PG 17 重磅标准特性：SQL/JSON JSON_TABLE() 把嵌套 JSON 直接投影为强类型关系表！
SELECT s.sku_id, jt.tag_idx, jt.tag_name
FROM sku_catalog s,
     JSON_TABLE(
         s.attrs, '$.tags[*]'
         COLUMNS (
             tag_idx  FOR ORDINALITY,
             tag_name TEXT PATH '$'
         )
     ) AS jt
WHERE s.spu_id = 10086;`
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、现代分析型 SQL：窗口函数、递归 CTE 与原子 Upsert / 咨询锁',
          blocks: [
            {
              type: 'text',
              content: '很多 Java 开发者习惯把几万行数据 `SELECT *` 拉到 JVM 内存里用 `Stream.groupingBy()` 做排名、算环比、拼树形菜单——既打爆网络带宽，又频繁引发 Young GC 甚至 OOM。PostgreSQL 拥有业界最完备的 ANSI SQL 标准引擎，善用**窗口函数（Window Functions）**与**递归 CTE（`WITH RECURSIVE`）**，能将上百行脆弱的 Java 聚合代码压缩为一条声明式、执行计划自动优化的 SQL。\n\n同时，在高并发写链路中，PostgreSQL 的三把瑞士军刀能彻底消除应用层竞态条件：\n1. **原子 Upsert（`INSERT ... ON CONFLICT DO UPDATE`）**：基于唯一索引在内核级原子裁决「不存在则插入，存在则更新」，通过虚拟表 **`EXCLUDED`** 引用冲突的新值，并配合 `RETURNING`（PG 18 更支持 `RETURNING old.val, new.val`！）单次网络往返拿回变更前后对比；\n2. **无锁高并发任务队列（`FOR UPDATE SKIP LOCKED`）**：跳过已被其他 Worker 锁住的行，让 50 个并发消费者零冲突拉取待处理订单，彻底取代简陋的数据库轮询抢锁；\n3. **分布式咨询锁（Advisory Locks）**：直接利用 PG 共享内存锁表实现微秒级轻量分布式互斥锁，无需额外维护 Redis！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '窗口函数、防死循环递归 CTE、原子 Upsert 与 SKIP LOCKED 生产四件套',
              content: `-- ==================== 1. 窗口函数：Top-N 分组排名 + 滑动 7 日移动平均 + 环比 ====================
WITH daily_sales AS (
    SELECT dept_id, sale_date, SUM(amount) AS day_rev
    FROM order_metrics
    WHERE sale_date >= CURRENT_DATE - 30
    GROUP BY dept_id, sale_date
)
SELECT
    dept_id,
    sale_date,
    day_rev,
    -- 同部门按日营收排名（并列不跳号）
    DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY day_rev DESC) AS rev_rank,
    -- 取前一天营收计算日环比
    LAG(day_rev, 1) OVER (PARTITION BY dept_id ORDER BY sale_date) AS prev_day_rev,
    -- 严谨使用 ROWS BETWEEN 定义滑动 7 天累计（默认 RANGE 在存在重复排序键时会打包计算！）
    AVG(day_rev) OVER (
        PARTITION BY dept_id ORDER BY sale_date
        ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
    ) AS ma7_rev
FROM daily_sales;

-- ==================== 2. 递归 CTE：组织架构树展开 + PG 14+ CYCLE 防环死循环兜底 ====================
WITH RECURSIVE org_tree AS (
    SELECT id, parent_id, name, 1 AS depth, ARRAY[id] AS path
    FROM departments
    WHERE id = 100
    UNION ALL
    SELECT d.id, d.parent_id, d.name, t.depth + 1, t.path || d.id
    FROM departments d
    JOIN org_tree t ON d.parent_id = t.id
    WHERE t.depth < 10
) CYCLE id SET is_cycle USING cycle_path   -- 数据出现脏环路时自动熔断，绝不把 CPU 跑死！
SELECT id, name, depth, path FROM org_tree WHERE NOT is_cycle;

-- ==================== 3. 幂等原子 Upsert + PG 18 RETURNING OLD/NEW 审计 ====================
INSERT INTO user_wallets (user_id, balance, version)
VALUES (10001, 500.00, 1)
ON CONFLICT (user_id) DO UPDATE
SET balance = user_wallets.balance + EXCLUDED.balance,
    version = user_wallets.version + 1,
    updated_at = now()
WHERE user_wallets.status = 'ACTIVE'       -- 支持条件更新防并发越权
RETURNING old.balance AS before_bal, new.balance AS after_bal; -- PG 18 原生支持 old/new！

-- ==================== 4. Transactional Job Queue：零锁争用并发抢单 ====================
WITH picked AS (
    SELECT id FROM outbox_events
    WHERE status = 'PENDING' AND scheduled_at <= now()
    ORDER BY scheduled_at ASC
    LIMIT 20
    FOR UPDATE SKIP LOCKED                 -- 跳过被其他 Pod 锁定的行，吞吐线性扩展！
)
UPDATE outbox_events e
SET status = 'PROCESSING', locked_at = now()
FROM picked p
WHERE e.id = p.id
RETURNING e.id, e.topic, e.payload;`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 PgBouncer 下的咨询锁致命陷阱：严禁误用 `pg_advisory_lock()`！',
              content: 'PostgreSQL 咨询锁分为两类：\n- **会话级锁 `pg_advisory_lock(key)`**：绑定在物理后端连接上，事务提交/回滚后**不会自动释放**！在 PgBouncer **Transaction Pooling** 模式下，你的 `unlock()` 很可能被路由到另一条后端连接，导致原连接永久持有死锁直到进程重启！\n- **事务级锁 `pg_advisory_xact_lock(key)`（生产唯一推荐！）**：严格绑定当前事务生命周期，无论事务 `COMMIT` 还是异常 `ROLLBACK` 甚至连接断开，PG 内核都保证**100% 原子自动释放锁**，与 PgBouncer 完美兼容！常配合 `hashtext(\'order:\' || order_no)` 实现按业务键精准串行化。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、AI 时代核武器：`pgvector`（HNSW vs IVFFlat）与关系+向量混合检索',
          blocks: [
            {
              type: 'text',
              content: '在大模型与 RAG（检索增强生成）席卷企业的时代，业务查询早已不是单纯的「全库找最像的 10 篇文档」，而是强耦合业务权限与实时状态的**混合检索（Hybrid Search）**：\n*「在租户 `tenant_id = 42` 且当前用户有权访问、文档状态为 `PUBLISHED`、更新时间在近半年内的知识库中，同时结合 BM25 关键词精确匹配与 1536 维语义向量相似度，返回综合排名 Top-10 的切片！」*\n\n使用独立向量数据库（Pinecone / Milvus / Qdrant）时，一旦主库中某份合同权限被撤销或被删除，向量库哪怕延迟同步 3 秒就会引发**严重的数据越权泄露**！而 **`pgvector`** 直接作为 PostgreSQL 扩展运行在同一个事务引擎内：**业务权限表、全文索引与向量索引共享同一套 MVCC 快照与 ACID 事务**，彻底消灭跨库同步延迟与数据割裂！'
            },
            {
              type: 'table',
              title: '表 24-2：pgvector 两大 ANN 近似最近邻索引终极对决（HNSW vs IVFFlat）',
              headers: ['核心指标', 'HNSW（层次可导航小世界图，生产首选）', 'IVFFlat（倒排聚类文件）'],
              rows: [
                ['数据结构原理', '多层稀疏导航图，从顶层长距跳跃逐层收敛到底层精细近邻', '用 k-means 将全量向量划分为 `lists` 个质心桶，查时搜索最近的 `probes` 个桶'],
                ['是否支持空表建索引', '**支持！** 完美适应持续动态增量写入', '**不支持！** 必须先灌入代表性数据训练聚类中心，后续数据分布漂移召回率骤降'],
                ['召回率 vs 查询延迟', '同等召回率（95%+）下 QPS 显著高于 IVFFlat，P99 极稳', '高召回需调大 `probes`，延迟上升较快'],
                ['建索引速度与内存', '构建较慢、内存占用大（务必调大 `maintenance_work_mem` 让整个图常驻内存构建）', '构建快 5~10 倍、内存占用小（适合离线批量重建且内存紧张的场景）'],
                ['核心调优参数', '构建：`m=16`, `ef_construction=64~128`；查询：`hnsw.ef_search=40~200`', '构建：`lists = rows / 1000`（百万内 `sqrt(rows)`）；查询：`ivfflat.probes = sqrt(lists)`'],
                ['内存降本黑科技（0.7+）', '配合 **`halfvec(1536)`（FP16 减半内存）** 或 **`bit` 二值量化（压缩 32 倍）+ 原向量精排**', '同样支持 `halfvec` / `bit` 量化']
              ]
            },
            {
              type: 'diagram',
              title: '图 24-1：pgvector 0.8+ 单 SQL 混合检索（RRF 倒数排名融合）与迭代扫描防空洞',
              content: `  用户提问: "发票跨年红冲流程" (租户=42, 仅已发布, ACL 权限校验)
           │
           ├─────────────────────────────┬─────────────────────────────┐
           ▼ (一路: 语义向量召回)          ▼ (二路: 全文/关键词精确召回)
  [HNSW 索引 (halfvec_cosine_ops)]     [GIN 倒排索引 (tsvector / pg_trgm)]
  SET LOCAL hnsw.iterative_scan        精准命中专有名词 "红冲"、"税号"
      = relaxed_order; (防过滤饥饿!)   返回 Top-40 + lexical_rank
  返回满足 tenant_id=42 的 Top-40
           │                             │
           └──────────────┬──────────────┘
                          ▼
        [RRF (Reciprocal Rank Fusion) 融合重排]
        score = 1/(60 + vec_rank) + 1/(60 + lex_rank)
                          │
                          ▼
        同一 MVCC 事务内零越权返回 Top-10 精准知识切片！`
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'pgvector 0.8 生产级建表、半精度 HNSW 索引与 RRF 混合检索 SQL',
              content: `CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE kb_chunks (
    id          UUID PRIMARY KEY DEFAULT uuidv7(),
    tenant_id   INT NOT NULL,
    doc_status  TEXT NOT NULL DEFAULT 'PUBLISHED',
    content     TEXT NOT NULL,
    -- 自动维护的全文检索向量（PG 12+ STORED 生成列）
    fts         TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    -- 1536 维语义向量（使用 halfvec 内存与索引直接省 50%，精度损失 < 0.2%！）
    embedding   HALFVEC(1536) NOT NULL
);

-- 1. 建 HNSW 索引前务必临时调大 maintenance_work_mem，否则图落盘交换构建速度慢 10 倍！
SET maintenance_work_mem = '4GB';
SET max_parallel_maintenance_workers = 4;

-- 余弦距离用 halfvec_cosine_ops（对应操作符 <=>）；内积用 halfvec_ip_ops（<#>）
CREATE INDEX CONCURRENTLY idx_kb_chunks_hnsw
    ON kb_chunks USING hnsw (embedding halfvec_cosine_ops)
    WITH (m = 16, ef_construction = 128);

CREATE INDEX CONCURRENTLY idx_kb_chunks_fts ON kb_chunks USING gin (fts);
CREATE INDEX CONCURRENTLY idx_kb_chunks_tenant ON kb_chunks (tenant_id) WHERE doc_status = 'PUBLISHED';

-- 2. 核心实战：开启 pgvector 0.8 iterative_scan 解决「带 WHERE 过滤返回不足 Top-K」痛点，
--    并在单 SQL 中完成 ACID 权限隔离 + 向量语义 + 全文关键词 RRF 混合检索！
BEGIN;
-- 传统 HNSW 后过滤若前 40 个最近邻都不属于 tenant_id=42，会惨烈返回 0 行！
-- iterative_scan = relaxed_order 会自动沿图动态扩展遍历，直到凑够 LIMIT 行数！
SET LOCAL hnsw.ef_search = 100;
SET LOCAL hnsw.iterative_scan = relaxed_order;

WITH vector_recall AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $1::halfvec(1536)) AS v_rank
    FROM kb_chunks
    WHERE tenant_id = 42 AND doc_status = 'PUBLISHED'
    ORDER BY embedding <=> $1::halfvec(1536)
    LIMIT 40
),
keyword_recall AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(fts, plainto_tsquery('simple', $2)) DESC) AS k_rank
    FROM kb_chunks
    WHERE tenant_id = 42 AND doc_status = 'PUBLISHED'
      AND fts @@ plainto_tsquery('simple', $2)
    LIMIT 40
),
rrf_fused AS (
    SELECT
        COALESCE(v.id, k.id) AS id,
        COALESCE(1.0 / (60 + v.v_rank), 0.0) + COALESCE(1.0 / (60 + k.k_rank), 0.0) AS rrf_score
    FROM vector_recall v
    FULL OUTER JOIN keyword_recall k ON v.id = k.id
)
SELECT c.id, c.content, r.rrf_score
FROM rrf_fused r
JOIN kb_chunks c ON c.id = r.id
ORDER BY r.rrf_score DESC
LIMIT 10;
COMMIT;`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、逻辑复制（`pgoutput`）、CDC 实时同步与企业级选型决策矩阵',
          blocks: [
            {
              type: 'text',
              content: 'PostgreSQL 拥有两套互补的复制引擎：\n- **物理流复制（Physical Streaming Replication）**：按 8KB 数据页字节流精准同步 WAL，延迟亚毫秒，是高可用主从容灾与读写分离的基石；但要求主从大版本、架构完全一致且整库全量复制。\n- **逻辑复制（Logical Replication，`wal_level = logical`）**：通过内置插件 **`pgoutput`** 将底层 WAL 实时解码为行级逻辑变更事件（`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`），基于 **发布/订阅（`PUBLICATION` / `SUBSCRIPTION`）** 模型工作！它是实现**跨大版本零停机升级（如 PG 14 → PG 18）、表级/列级/行级精准裁剪同步、以及 Debezium CDC 驱动微服务 Outbox 事件总线与数仓（ClickHouse/Doris/Kafka）实时入湖**的核心发动机。\n\n**PG 17 逻辑复制三大企业级补强**：① 支持高可用 **Failover Slots（`failover = true`）**，主库宕机切换后备库自动保留同步进度，告别以往 HA 切换后 Debezium 全量重扫灾难；② **`pg_upgrade` 保留逻辑复制槽**，大版本升级不再需要重建下游订阅；③ 新增 **`pg_createsubscriber`** 工具，几秒内把现有物理备库就地转化为逻辑复制订阅端！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '逻辑复制 Publication/Subscription 与 Debezium CDC 安全防爆配置',
              content: `-- ==================== 1. 主库前置配置 (postgresql.conf，需重启) ====================
-- wal_level = logical
-- max_replication_slots = 10
-- max_wal_senders = 10
-- 生产救命保底参数！防止某个宕机的 Debezium/下游复制槽无限堆积 WAL 打爆磁盘！
-- max_slot_wal_keep_size = '50GB'

-- ==================== 2. 主库创建精细化发布（PG 15+ 支持列裁剪与行过滤！） ====================
-- 仅发布非敏感列，且只同步已支付订单，同时避免无主键表无法同步 UPDATE/DELETE
ALTER TABLE payment_orders REPLICA IDENTITY DEFAULT; -- 有主键即可；若下游需获取变更前完整旧行则设为 FULL

CREATE PUBLICATION pub_orders_cdc
    FOR TABLE payment_orders (id, tenant_id, status, amount_cent, created_at)
    WHERE (status >= 1);

-- ==================== 3. 订阅端（如目标 PG 18 集群）建立订阅，支持 PG 17 failover 槽 ====================
CREATE SUBSCRIPTION sub_orders_to_pg18
    CONNECTION 'host=10.0.1.10 port=5432 dbname=trade_db user=repl_user password=***'
    PUBLICATION pub_orders_cdc
    WITH (
        copy_data = true,          -- 先自动拍快照初始化存量，再无缝切增量流！
        failover = true,           -- PG 17+ 允许在主库 HA 故障转移时同步此槽位到备库
        streaming = 'parallel'     -- PG 16+ 大事务并行流式回放，消除大事务同步尖刺延迟
    );

-- ==================== 4. 逻辑复制槽积压巡检（必须接入磁盘水位告警！） ====================
SELECT
    slot_name,
    plugin,
    active,
    wal_status,
    pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained_wal_size
FROM pg_replication_slots
ORDER BY pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) DESC;`
            },
            {
              type: 'table',
              title: '表 24-3：企业级架构选型决策矩阵 — 何时「Just Use Postgres」，何时坚决拆出专用引擎？',
              headers: ['业务场景', '推荐首选方案', 'PostgreSQL 能力边界与拆分阈值'],
              rows: [
                ['核心交易、SaaS、金融账务、复杂报表', '**PostgreSQL 17/18**（绝对主力）', '单主库垂直扩展可轻松扛数万 TPS 与 10TB 级数据；搭配 Citus/分区表可继续水平演进'],
                ['半结构化扩展属性、用户画像、商品 SKU', '**PG `JSONB` + `jsonb_path_ops`**', '免去维护 MongoDB；仅当文档体积极大且超 100TB 级高并发无模式写入时再考虑 MongoDB'],
                ['中小规模全文检索、后台多条件模糊查询', '**PG `pg_trgm` / `pg_search`(BM25)**', '千万级以内完胜运维 ES；当需要百亿日志聚合、亿级高并发电商主搜复杂中文相关性打分时拆给 **Elasticsearch / OpenSearch**'],
                ['企业知识库 RAG、千万级以内权限融合向量检索', '**PG `pgvector` (HNSW + halfvec)**', '千万级以内且强依赖 ACID 权限过滤时 PG 是最优解；若向量规模达**数十亿级**且需专用 GPU 加速检索，拆给 **Milvus / Qdrant**'],
                ['热点防刷计数器、分布式 Session、毫秒级热缓存', '**坚决用 Redis / Valkey**', '切忌把 PG 当高并发 KV 缓存！高频 `UPDATE` 单行会引发严重的 MVCC 死元组与 WAL 写放大'],
                ['PB 级离线/实时数仓、百亿行大宽表多维即席 OLAP', '**ClickHouse / StarRocks / Doris**', 'PG 行存架构不适合扫百亿行聚合；标准架构为 **PG 逻辑复制（CDC）→ 实时入湖列存数仓**']
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '生产环境中把 `REPLICA IDENTITY` 设为 `FULL`（为了给 CDC 提供更新前全字段旧值）有哪些隐藏代价？',
                  a: '代价巨大，必须谨慎评估：\n1. **WAL 体积暴涨**：默认 `DEFAULT` 模式下，`UPDATE` 只记录变更列与主键；设为 `FULL` 后，每次 `UPDATE`/`DELETE` 都必须把**整行所有未变更列（甚至包括大文本列）的旧值完整写入 WAL**，WAL 产生量与网络带宽可能翻倍！\n2. **订阅端无主键回放雪崩**：如果下游订阅端没有对应索引，基于全字段匹配的更新会退化为全表扫描。\n因此，如果表已有主键且下游只需最新快照，保持 `DEFAULT` 即可；仅在下游强依赖 `before` 完整字段做审计对比时，才对特定表（最好避开超大 TOAST 列）开启 `FULL`。'
                },
                {
                  q: '如果把旧项目从 MySQL 8.0 迁移到 PostgreSQL 17/18，架构师最容易忽视的 4 个行为差异是什么？',
                  a: '1. **事务内报错即中止（Transaction Aborted）**：MySQL 事务中某条 SQL 语法或约束报错，捕获异常后仍可继续执行后续 SQL；PG 事务中一旦任何语句报错，整个事务立刻进入 `ABORTED` 状态，后续所有语句都会报 `current transaction is aborted, commands ignored until end of transaction block`，除非提前显式打 `SAVEPOINT` 或立即 `ROLLBACK`。\n2. **大小写折叠差异**：PG 未加双引号的标识符会自动转为**全小写**（`userId` 变成 `userid`），且字符串比较默认**区分大小写**。\n3. **空字符串 `\'\'` 与 `NULL` 严格区分**，且 `GROUP BY` 默认遵循严格 SQL 标准。\n4. **必须部署连接池（PgBouncer）+ 重调 Autovacuum + 监控 `age(datfrozenxid)`**，绝不能沿用 MySQL 的直连池与零清理习惯。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  exercises: [
    {
      id: 'ex-m6-01',
      chapterId: 'pg-mvcc-vacuum',
      type: 'single',
      difficulty: '中级',
      tags: ['PgBouncer', '多进程架构', '连接池'],
      source: '《PostgreSQL指南：内幕探索》+ 高并发生产实战',
      question: '某微服务集群共有 80 个 Java Pod，每个 Pod 配置 HikariCP `maximumPoolSize=30` 直连一台 16 核 64GB 的 PostgreSQL 17 实例（`max_connections=3000`）。压测时发现 CPU 飙升但 TPS 反而暴跌、内存持续告警。以下哪项是**最根本且正确的架构改造方案**？',
      options: [
        '把 `shared_buffers` 从 16GB 调大到 50GB（约 80% 内存），照搬 MySQL InnoDB 内存配比即可解决',
        '在应用与 PG 之间引入 PgBouncer（`pool_mode = transaction`），将 PG 侧 `max_connections` 收敛至 300 以内，活跃连接池设为约 32~64，并排查消除业务中的会话级状态依赖',
        '改用 PgBouncer 的 `pool_mode = session` 模式即可把 2400 条长连接压缩为 32 条 PG 后端进程',
        '直接将 PG 升级到 PostgreSQL 18 开启 `io_method = io_uring`，即可无压力支持 3000 条并发连接'
      ],
      answer: 1,
      hint: '回想 PG 的 Process-per-Connection 架构、`GetSnapshotData()` 锁争用以及 PgBouncer `session` 与 `transaction` 池化模式的区别。',
      explanation: 'PostgreSQL 采用多进程模型，数千条直连会造成严重的进程内存开销与共享内存快照（`PGPROC`）锁争用。引入 PgBouncer 并开启 **Transaction Pooling（`transaction` 模式）** 才能将数千条应用空闲连接复用在几十条物理 PG 后端连接上（`session` 模式在整个客户端会话断开前都会独占后端进程，无法真正压缩 HikariCP 长连接数！）。此外 PG 依赖双层缓存，`shared_buffers` 推荐 25% 内存而非 80%。'
    },
    {
      id: 'ex-m6-02',
      chapterId: 'pg-mvcc-vacuum',
      type: 'multi',
      difficulty: '高级',
      tags: ['MVCC', 'Heap Tuple', 'InnoDB对比'],
      source: '《PostgreSQL指南：内幕探索》Ch.5',
      question: '关于 PostgreSQL 的 Heap Tuple MVCC 与 MySQL InnoDB 的 Undo Log MVCC 架构差异，以下哪些陈述是**正确的**？（多选）',
      options: [
        'PG 的 `UPDATE` 本质上是在 Heap 中写入新版本元组（获得新 `ctid`）并将旧版本标记 `xmax`，因此大事务 `ROLLBACK` 可以 O(1) 瞬间完成',
        'PG 中所有表均为堆表，若某次 `UPDATE` 未能触发 HOT，即使只改了 1 个索引列，该表上所有其他未修改的二级索引也必须插入指向新 `ctid` 的索引项',
        'PG 在纯 `SELECT` 查询读取刚提交的新元组时，可能会顺手修改页内 Hint Bits（`t_infomask`），从而导致 `SELECT` 也产生共享缓冲区脏页（`dirtied`）',
        'PG 与 InnoDB 一样，长期未提交的只读事务只会阻塞当前被查询那一张表的垃圾回收，不会影响同库其他无关表的 `VACUUM` 清理'
      ],
      answer: [0, 1, 2],
      hint: '仔细思考 PG 的全局最老快照 `GlobalXmin` 会影响单表还是整库？',
      explanation: 'A 正确：PG 不做原地覆盖，回滚只需在 `CLOG` 标记事务为 `ABORTED`，毫秒级完成。B 正确：这是 PG Heap MVCC 著名的二级索引写放大根源（需靠 HOT 与 PG 14+ Bottom-up 索引删除缓解）。C 正确：首次读触发 Hint Bit 刷写以加速后续可见性判断。D **错误**：只要存在任意长事务持有古老的 `backend_xmin`，它会钉死整个数据库实例的 `GlobalXmin`，导致**同库所有表**在之后产生的死元组都无法被 VACUUM 物理回收！'
    },
    {
      id: 'ex-m6-03',
      chapterId: 'pg-mvcc-vacuum',
      type: 'single',
      difficulty: '高级',
      tags: ['HOT更新', 'fillfactor', '表膨胀'],
      source: '《PostgreSQL修炼之道》Ch.4',
      question: '一张高频更新的账户余额表 `accounts(id PK, user_id, balance, updated_at)` 上建有索引 `idx_accounts_uid(user_id)` 和 `idx_accounts_utime(updated_at)`。业务每次扣款执行 `UPDATE accounts SET balance = balance - 10, updated_at = now() WHERE id = $1;`。尽管已将 `fillfactor` 设为 70 并完成了 `pg_repack`，监控却发现 `n_tup_hot_upd`（HOT 更新数）依然为 **0**！最根本的原因是什么？',
      options: [
        '因为 `WHERE` 条件使用了主键 `id`，主键定位不支持 HOT 更新',
        '因为 `UPDATE` 语句修改了 `updated_at` 列，而该列上建有索引 `idx_accounts_utime`，破坏了 HOT 更新「不得修改任何索引列」的前提条件',
        '因为 `fillfactor = 70` 预留空间不够，必须设为 `fillfactor = 50` 才能启用 HOT',
        '因为 PostgreSQL 默认关闭 HOT 特性，需要手动设置 `enable_hot_update = on`'
      ],
      answer: 1,
      hint: '回顾 HOT（Heap-Only Tuple）更新生效的两大充要条件。',
      explanation: 'HOT 更新必须同时满足两个条件：① **被修改的所有列均不在任何索引中**；② **同一个 8KB 数据页内有足够空闲空间**。本题 `UPDATE` 同时修改了 `balance` 和 `updated_at`，而 `updated_at` 上存在索引 `idx_accounts_utime`，导致索引键值必须变更，彻底破坏了 HOT 条件！实战中评估删除低价值的时间列索引，往往能让高频更新表的 HOT 命中率瞬间从 0% 飙升至 95%+，IOPS 暴降。'
    },
    {
      id: 'ex-m6-04',
      chapterId: 'pg-mvcc-vacuum',
      type: 'code',
      difficulty: '中级',
      tags: ['Autovacuum', '表级调优', 'fillfactor'],
      source: '企业高频表运维规范',
      question: '请补全下方 SQL 的缺失子句：为 1 亿行的核心高频更新表 `orders` 单独配置表级存储参数，使其**死元组比例达到 1% 时即触发 Autovacuum**，并将**页填充因子设为 80** 以预留 HOT 更新空间。',
      code: `ALTER TABLE orders SET (
    /* 请填写两个核心存储参数配置，逗号分隔 */
    ____________________________
);`,
      codeLang: 'sql',
      placeholder: 'autovacuum_vacuum_scale_factor = 0.01, fillfactor = 80',
      acceptedAnswers: [
        'autovacuum_vacuum_scale_factor = 0.01, fillfactor = 80',
        'autovacuum_vacuum_scale_factor=0.01, fillfactor=80',
        'fillfactor = 80, autovacuum_vacuum_scale_factor = 0.01',
        'fillfactor=80, autovacuum_vacuum_scale_factor=0.01'
      ],
      solutionCode: `ALTER TABLE orders SET (
    autovacuum_vacuum_scale_factor = 0.01,
    fillfactor = 80
);`,
      hint: '触发比例参数名为 `autovacuum_vacuum_scale_factor`（1% 即 `0.01`），页填充因子参数名为 `fillfactor`。',
      explanation: '对于亿级大表，默认的 `autovacuum_vacuum_scale_factor = 0.2`（20%）意味着必须攒够 2000 万条死元组才清理，极易引发膨胀和 I/O 风暴。通过 `ALTER TABLE ... SET (autovacuum_vacuum_scale_factor = 0.01, fillfactor = 80)` 可以实现精细化的「小步快跑」清理并为同页 HOT 更新预留 20% 空间。'
    },
    {
      id: 'ex-m6-05',
      chapterId: 'pg-mvcc-vacuum',
      type: 'scenario',
      difficulty: '专家',
      tags: ['表膨胀', '事务ID回卷', 'pg_repack', '故障应急'],
      source: '一线生产 P0 应急演练',
      question: '【生产事故应急】监控突然同时爆出两条 P1 告警：① 核心 300GB 交易流水表 `trade_logs` 膨胀率达 72%（活数据仅 80GB）；② 数据库 `age(datfrozenxid)` 已飙升至 **15.8 亿**（正逼近 16 亿安全阀与 21.4 亿回卷停服线），且 Autovacuum 进程虽然在跑但清理极慢、大量死元组无法回收。以下应急排查与处置动作中，哪些是**正确且安全的**？',
      checklist: [
        { text: '第一时间排查 `pg_stat_activity` 中的 `idle in transaction` 长事务、失效的 `pg_replication_slots` 与 `pg_prepared_xacts`，斩断钉死全局 `xmin` 的元凶', isKey: true },
        { text: '立刻对 `trade_logs` 执行 `VACUUM FULL trade_logs;` 一次性同时解决表膨胀和事务 ID 回卷', isKey: false },
        { text: '临时调高该表或会话的 `vacuum_cost_limit`（甚至设为 0 取消限流）并尽快执行 `VACUUM (FREEZE, VERBOSE) trade_logs;`（无读写阻断）优先化解回卷停服危机', isKey: true },
        { text: '直接设置 `autovacuum = off` 停止后台争抢 I/O，等凌晨业务停机后再手工处理', isKey: false },
        { text: '待回卷危机解除后，在业务低峰期使用 `pg_repack --table trade_logs --wait-timeout 60` 在线无锁重组，安全回收 220GB 膨胀磁盘空间', isKey: true }
      ],
      hint: '分清轻重缓急：回卷停服（P0）优先级高于磁盘瘦身；且绝不可在生产大表上执行持 `ACCESS EXCLUSIVE` 锁的 `VACUUM FULL`！',
      explanation: '面临 15.8 亿 XID 回卷危机时：① 必须先清理阻塞 `GlobalXmin` 的长事务/僵尸复制槽，否则任何 VACUUM 都无法前进；② 通过不阻塞业务 DML 的 `VACUUM (FREEZE)` 并放开 cost 限流快速拉低 `age(relfrozenxid)`；③ 回卷脱险后，再用 `pg_repack` 在线毫秒级锁切换回收膨胀空间。**陷阱排除**：`VACUUM FULL` 会全程 `ACCESS EXCLUSIVE` 锁死 300GB 大表直接导致全站故障；且关闭 `autovacuum` 根本无法阻止防回卷强制触发，反而会加速整库膨胀崩盘！'
    },
    {
      id: 'ex-m6-06',
      chapterId: 'pg-index-family',
      type: 'single',
      difficulty: '中级',
      tags: ['PostgreSQL 18', 'uuidv7', 'B-Tree', 'WAL'],
      source: '《PostgreSQL 18 Docs》uuidv7()',
      question: '在 PostgreSQL 18 中，将亿级订单表的主键默认值从 `gen_random_uuid()`（UUIDv4）切换为原生 **`uuidv7()`** 后，实测高并发写入 TPS 提升超过 40%，WAL 日志产生量大幅下降。其最核心的底层原因是什么？',
      options: [
        '`uuidv7()` 返回的是 64 位整数而非 128 位 UUID，主键长度减半',
        '`uuidv7()` 高 48 位内嵌毫秒级单调递增时间戳，使新行主键按时间趋势尾插至 B-Tree 最右侧热页，大幅消除随机页分裂、Buffer Pool 缓存抖动与检查点后的 WAL 整页写（FPW）放大',
        '`uuidv7()` 在内核中自动跳过了 B-Tree 唯一性冲突校验',
        '`uuidv7()` 自动启用了 BRIN 索引替代主键 B-Tree 索引'
      ],
      answer: 1,
      hint: '对比完全随机的 UUIDv4 与按时间趋势递增的 UUIDv7 对 B-Tree 叶子页局部性（Locality）及 WAL Full Page Write 的影响。',
      explanation: 'UUIDv7 依然是标准 128 位 `UUID` 类型，但它遵循 RFC 9562 在高位编码了 48 位毫秒时间戳与单调递增序列。插入操作全部集中于 B-Tree 最右端的极少数热页，既保证了极高的 Shared Buffers 命中率，又避免了随机写把整个 B-Tree 变成脏页从而在 Checkpoint 后触发海量 8KB WAL Full Page Writes（FPW）。'
    },
    {
      id: 'ex-m6-07',
      chapterId: 'pg-index-family',
      type: 'multi',
      difficulty: '高级',
      tags: ['GIN', 'GiST', 'BRIN', '部分索引'],
      source: '《PostgreSQL修炼之道》Ch.7',
      question: '关于 PostgreSQL 多样化索引家族的适用边界与底层机制，以下哪些说法是**正确的**？（多选）',
      options: [
        '使用 `pg_trgm` 扩展 + `GIN` 索引，可以让包含前后通配符的模糊查询 `WHERE title ILIKE \'%蓝牙耳机%\'` 走索引快速返回',
        '利用 `btree_gist` 扩展与 `EXCLUDE USING gist (room_id WITH =, during WITH &&)` 排他约束，可以在数据库内核原子级防止会议室/酒店时段超订',
        '对于频繁随机 `UPDATE` 与 `DELETE`、导致 `created_at` 物理相关性（`correlation`）仅为 `0.15` 的表，建 BRIN 索引依然能获得极佳的过滤性能',
        '对于仅占总表 0.3% 的待处理任务建立部分索引 `WHERE status = \'PENDING\'`，不仅索引体积缩小几百倍，还能避免终态行更新带来的索引维护开销'
      ],
      answer: [0, 1, 3],
      hint: '回想 BRIN 索引仅记录每个 1MB 物理块 Min/Max 值的核心假设前提！',
      explanation: 'A、B、D 均精准命中 GIN、GiST 排他约束与部分索引的核心实战威力。C **错误**：BRIN 的威力完全建立在「物理存储顺序与索引列值高度相关（`|correlation|` 接近 1.0）」之上。若相关性低至 0.15，几乎每一个 1MB 物理块的 `[min, max]` 范围都会覆盖全表时间跨度，BRIN 无法过滤任何块，彻底退化为全表扫描！'
    },
    {
      id: 'ex-m6-08',
      chapterId: 'pg-index-family',
      type: 'single',
      difficulty: '高级',
      tags: ['EXPLAIN', 'Index-Only Scan', 'Visibility Map'],
      source: '《PostgreSQL指南：内幕探索》Ch.6',
      question: '为加速某核心看板查询，你特意建立了覆盖索引 `CREATE INDEX idx_cov ON orders (tenant_id, created_at) INCLUDE (amount)`。用 `EXPLAIN (ANALYZE, BUFFERS)` 验证时，确实走了 `Index Only Scan`，但耗时依然长达 800ms，且计划中出现惊人的 **`Heap Fetches: 485200`**！以下哪项解释和修复措施最准确？',
      options: [
        '`INCLUDE` 中的列不会存入叶子节点，必须把 `amount` 移到索引键括号内才不会回表',
        'PG 索引项本身不含 MVCC 的 `xmin`/`xmax` 信息，仅当数据页在 Visibility Map（VM）中标记为 `all-visible` 时才可跳过回表；大量 `Heap Fetches` 说明该表写入活跃但 VACUUM 过于滞后导致 VM 未及时更新，应调优 Autovacuum 或执行 `VACUUM orders`',
        '因为没有开启 PostgreSQL 18 的 `io_method = io_uring`，导致 Index Only Scan 失效',
        '因为 `work_mem` 过小触发了 Lossy 退化，应调大 `work_mem`'
      ],
      answer: 1,
      hint: '为什么 PostgreSQL 里的 Index-Only Scan 并非永远「只扫索引」，它依赖哪个辅助位图文件判断 MVCC 可见性？',
      explanation: 'PostgreSQL 的索引条目不存储元组事务可见性（`xmin`/`xmax`）。执行 `Index Only Scan` 时，PG 先检查该行所在堆页在 **Visibility Map (VM)** 中是否被标记为 `all-visible`：若是则直接返回零回表；若否（该页刚被修改且尚未被 VACUUM 清理标净），就必须回堆表读取验证可见性，计数器 **`Heap Fetches`** 随之递增！调快 Autovacuum（或降低 `autovacuum_vacuum_insert_scale_factor` 对纯插入表及时刷 VM）即可把 `Heap Fetches` 压回接近 0。'
    },
    {
      id: 'ex-m6-09',
      chapterId: 'pg-index-family',
      type: 'code',
      difficulty: '中级',
      tags: ['CONCURRENTLY', '部分索引', 'DDL规范'],
      source: '企业线上无锁 DDL 实战',
      question: '线上 2 亿行订单表 `orders` 正在承受高并发读写，现在需要**不阻塞任何业务 `INSERT`/`UPDATE`/`DELETE`**，在线为状态为 `\'PENDING\'` 的待支付订单创建基于 `created_at` 的部分索引 `idx_orders_pending_ct`。请补全下面 SQL 中缺失的关键字与 `WHERE` 条件：',
      code: `CREATE INDEX ____________ idx_orders_pending_ct
    ON orders (created_at)
    ________________________;`,
      codeLang: 'sql',
      placeholder: 'CONCURRENTLY ... WHERE status = \'PENDING\'（请写出完整 CREATE INDEX 语句）',
      acceptedAnswers: [
        "CREATE INDEX CONCURRENTLY idx_orders_pending_ct ON orders (created_at) WHERE status = 'PENDING';",
        "CREATE INDEX CONCURRENTLY idx_orders_pending_ct ON orders (created_at) WHERE status = 'PENDING'",
        "CREATE INDEX CONCURRENTLY idx_orders_pending_ct ON orders (created_at) WHERE (status = 'PENDING');",
        "CONCURRENTLY | WHERE status = 'PENDING'"
      ],
      solutionCode: `CREATE INDEX CONCURRENTLY idx_orders_pending_ct
    ON orders (created_at)
    WHERE status = 'PENDING';`,
      hint: '在线无锁建索引的关键字为 `CONCURRENTLY`，部分索引在末尾附加 `WHERE status = \'PENDING\'`。',
      explanation: '普通 `CREATE INDEX` 会持有 `SHARE` 锁，全程阻塞表上的所有写操作！线上大表建索引必须加上 **`CONCURRENTLY`**（仅持 `SHARE UPDATE EXCLUSIVE` 锁），同时附加 **`WHERE status = \'PENDING\'`** 构造部分索引，将索引体积压缩百倍。注意 `CONCURRENTLY` 不能放在显式 `BEGIN ... COMMIT` 事务块内执行，且若失败需检查并清理 `pg_index.indisvalid = false` 的残留死索引。'
    },
    {
      id: 'ex-m6-10',
      chapterId: 'pg-index-family',
      type: 'scenario',
      difficulty: '高级',
      tags: ['PG 18 Skip Scan', 'io_uring', '索引治理', 'EXPLAIN'],
      source: 'PostgreSQL 18 性能升级架构评审',
      question: '团队刚将核心订单库升级至 Linux 内核 6.6 + **PostgreSQL 18**（NVMe SSD），准备进行一轮索引治理与 I/O 性能释放。以下架构师提出的优化决策中，哪些是**专业且正确的**？',
      checklist: [
        { text: '开启 PG 18 `io_method = \'io_uring\'` 并适当调高 `effective_io_concurrency`（如 32~64），利用异步 I/O 流水线大幅加速 Bitmap Heap Scan、顺序扫描与 VACUUM 吞吐', isKey: true },
        { text: '现有复合索引 `(region_code, created_at)` 中 `region_code` 仅有 6 个离散枚举值，升级 PG 18 后可通过 B-Tree Skip Scan 自动服务 `WHERE created_at >= ...` 查询，经 `EXPLAIN` 验证（关注 `Index Searches`）后可下线冗余单列索引 `(created_at)` 减少写放大', isKey: true },
        { text: '既然 PG 18 支持了 B-Tree Skip Scan，那把高基数列 `user_id`（5000 万个不同值）放前导列、省略 `user_id` 查第二列也能高效走 Skip Scan', isKey: false },
        { text: '巡检 `pg_index WHERE NOT indisvalid` 清理历史 `CONCURRENTLY` 失败残留的无效索引，避免其白白消耗写入 I/O', isKey: true },
        { text: '将部分索引 `WHERE status = \'PENDING\'` 对应的 Java SQL 改写成 `WHERE status = ?` 通用绑定参数，以确保每次必定命中部分索引', isKey: false }
      ],
      hint: '注意 Skip Scan 对前导列基数的要求，以及参数化 Generic Plan 与部分索引的兼容性陷阱！',
      explanation: '① PG 18 的 `io_uring` 异步 I/O 在 NVMe 上收益极大；② 前导列低基数（仅 6 个值）是 Skip Scan 发挥奇效的黄金场景，可削减冗余索引降低写放大；③ 清理 `INVALID` 索引是高并发 PG 必做巡检。**避坑**：若前导列高达 5000 万个不同值，Skip Scan 需做 5000 万次探针，成本远高于全表扫描，优化器不会采用！而部分索引的条件列若参数化为 `?`，一旦切换为 Generic Plan 就会导致部分索引完全失效。'
    },
    {
      id: 'ex-m6-11',
      chapterId: 'pg-enterprise-multimodel',
      type: 'single',
      difficulty: '中级',
      tags: ['JSONB', 'GIN', 'jsonb_path_ops'],
      source: '《PostgreSQL修炼之道》Ch.10',
      question: '某电商商品表的 `attrs JSONB` 列上建有 GIN 索引 `CREATE INDEX idx_attrs ON sku USING gin (attrs jsonb_path_ops);`。以下哪条 SQL 筛选条件**无法使用**该索引而会退化为全表扫描？',
      options: [
        "`WHERE attrs @> '{\"brand\": \"Sony\", \"color\": \"Black\"}'`",
        "`WHERE attrs @> '{\"tags\": [\"自营\"]}'`",
        "`WHERE attrs ? 'discount_code'`（判断顶层键是否存在）",
        "`WHERE attrs @? '$.spec.ram ? (@ == \"16GB\")'`"
      ],
      answer: 2,
      hint: '对比 `jsonb_ops`（默认）与 `jsonb_path_ops` 各自支持的 JSONB 操作符集合。',
      explanation: '`jsonb_path_ops` 将每条「根到叶子的完整路径 + 值」哈希为一个 32 位整数存入 GIN 倒排树，因此索引体积小 40%~65% 且 `@>` 包含查询极快，支持 `@>`、`@?`、`@@`。但正因为它把路径与值一起哈希，**不支持单独判断键是否存在的操作符 `?`、`?|`、`?&`**！如果业务强依赖 `?`，必须使用默认操作符类 `jsonb_ops`。'
    },
    {
      id: 'ex-m6-12',
      chapterId: 'pg-enterprise-multimodel',
      type: 'multi',
      difficulty: '高级',
      tags: ['pgvector', 'HNSW', 'IVFFlat', 'RAG混合检索'],
      source: 'pgvector 0.8 架构实践',
      question: '关于在 PostgreSQL 中使用 **`pgvector`** 构建企业级 RAG 混合检索引擎，以下哪些架构判断与工程实践是**正确的**？（多选）',
      options: [
        '相比 IVFFlat，HNSW 支持在空表上直接建索引并平滑适应持续动态插入，且在同等高召回率下具备更优的查询 QPS 与 P99 延迟',
        '将 1536 维向量以 `halfvec(1536)`（FP16 半精度）存储与建 HNSW 索引，可将向量与索引内存开销直接减半，且语义检索召回精度几乎无损',
        '当 RAG 查询同时带有严格业务过滤（如 `WHERE tenant_id = 42 AND status = \'PUBLISHED\'`）时，在 pgvector 0.8+ 中设置 `SET LOCAL hnsw.iterative_scan = relaxed_order;` 可有效解决后过滤导致返回不足 Top-K 的「过滤饥饿」问题',
        '构建大型 HNSW 索引时，`maintenance_work_mem` 大小对构建耗时几乎没有影响，保持默认 `64MB` 即可'
      ],
      answer: [0, 1, 2],
      hint: '思考 HNSW 建图过程中如果图结构超出 `maintenance_work_mem` 放不下内存会发生什么？',
      explanation: 'A、B、C 均是现代 pgvector 0.8+ 生产级 RAG 的核心最佳实践（动态写友好、FP16 降本 50%、迭代扫描解决带 WHERE 过滤空洞）。D **错误**：构建 HNSW 索引时如果整个近邻图能完全装入 `maintenance_work_mem`，速度极快；一旦图超出 `maintenance_work_mem` 被迫频繁穿透 Shared Buffers / 磁盘读写，**建索引耗时会骤慢 10 倍以上**！建 HNSW 索引前务必临时把 `maintenance_work_mem` 调大到数 GB。'
    },
    {
      id: 'ex-m6-13',
      chapterId: 'pg-enterprise-multimodel',
      type: 'single',
      difficulty: '高级',
      tags: ['Advisory Lock', 'PgBouncer', '分布式锁'],
      source: '企业高并发血案复盘',
      question: '某支付服务接入了 PgBouncer（`pool_mode = transaction`），研发为了防止同一笔订单并发回调，在 Java 事务方法内依次执行 `SELECT pg_advisory_lock(hashtext($1))` → 更新账务 → `COMMIT` → `SELECT pg_advisory_unlock(hashtext($1))`。上线后频繁出现「订单永久卡死、重试全部超时」的诡异死锁。根本原因与正确改法是？',
      options: [
        '`hashtext()` 会产生哈希碰撞导致全表锁死，改用自增 ID 即可',
        '`pg_advisory_lock` 是**会话级锁**，事务提交后不会自动释放；在 PgBouncer Transaction 模式下，`unlock` 被分配到另一条物理后端连接执行失败，原后端连接永久持锁！应改用事务级锁 **`pg_advisory_xact_lock()`**，事务提交/回滚即自动释放',
        'PostgreSQL 咨询锁是悲观表锁，不能用于高并发支付场景',
        '需要在 `pg_advisory_lock` 后显式加 `FOR UPDATE SKIP LOCKED`'
      ],
      answer: 1,
      hint: '区分会话级 `pg_advisory_lock` 与事务级 `pg_advisory_xact_lock` 在连接池复用场景下的生命周期差异！',
      explanation: '在 PgBouncer Transaction Pooling 下，不同事务会被路由至不同的 PG 后端进程。会话级 `pg_advisory_lock()` 绑定物理连接且跨事务保留，导致 `unlock` 落空、原连接永久泄漏锁！生产环境使用咨询锁必须首选事务级 **`pg_advisory_xact_lock()`**（或非阻塞版 `pg_try_advisory_xact_lock()`），由内核保证事务 `COMMIT`/`ROLLBACK` 时 100% 原子自动释放。'
    },
    {
      id: 'ex-m6-14',
      chapterId: 'pg-enterprise-multimodel',
      type: 'code',
      difficulty: '中级',
      tags: ['Upsert', 'ON CONFLICT', '幂等写入'],
      source: '高并发金融幂等实践',
      question: '请补全下方 PostgreSQL 原子 Upsert（幂等累加积分）SQL：当唯一键 `user_id` 冲突时，将原有 `points` 加上本次新传入的积分值（通过冲突虚拟表引用），并更新 `updated_at = now()`。',
      code: `INSERT INTO user_points (user_id, points, updated_at)
VALUES (10086, 50, now())
________________________________________________
SET points = user_points.points + ________.points,
    updated_at = now();`,
      codeLang: 'sql',
      placeholder: 'ON CONFLICT (user_id) DO UPDATE ... EXCLUDED（请写出完整 ON CONFLICT 子句）',
      acceptedAnswers: [
        'ON CONFLICT (user_id) DO UPDATE SET points = user_points.points + EXCLUDED.points, updated_at = now();',
        'ON CONFLICT (user_id) DO UPDATE SET points = user_points.points + EXCLUDED.points, updated_at = now()',
        'ON CONFLICT (user_id) DO UPDATE | EXCLUDED',
        'ON CONFLICT (user_id) DO UPDATE SET points = user_points.points + excluded.points, updated_at = now();'
      ],
      solutionCode: `INSERT INTO user_points (user_id, points, updated_at)
VALUES (10086, 50, now())
ON CONFLICT (user_id) DO UPDATE
SET points = user_points.points + EXCLUDED.points,
    updated_at = now();`,
      hint: 'PG 原子冲突处理语法为 `ON CONFLICT (冲突列) DO UPDATE`，冲突的待插入新行由特殊虚拟表 `EXCLUDED` 引用。',
      explanation: '`INSERT ... ON CONFLICT (user_id) DO UPDATE` 在单条语句内通过唯一索引探测原子解决「先查后插」竞态条件；`EXCLUDED` 虚拟表代表本因冲突而被排除插入的新行数据，从而安全实现 `user_points.points + EXCLUDED.points` 原子累加。'
    },
    {
      id: 'ex-m6-15',
      chapterId: 'pg-enterprise-multimodel',
      type: 'scenario',
      difficulty: '专家',
      tags: ['逻辑复制', 'CDC', '一库多模选型', '故障防御'],
      source: '企业数据中台与多模架构评审',
      question: '某中型 SaaS 团队计划推行「Just Use Postgres」架构精简，用 PostgreSQL 17 承担主交易、自定义字段（JSONB）、千万级文档知识库 RAG（pgvector），并通过逻辑复制（Debezium `pgoutput`）将核心订单流实时同步到 ClickHouse 做经营大屏分析。以下架构设计决策中，哪些是**稳健且符合企业最佳实践的**？',
      checklist: [
        { text: '在主库配置 `max_slot_wal_keep_size`（如 `50GB`）并接入 `pg_replication_slots` 积压告警，防止 Debezium 下游宕机时逻辑复制槽无限保留 WAL 打爆主库磁盘', isKey: true },
        { text: '在主库启用 PG 17 的逻辑复制槽高可用特性（`failover = true` / `sync_replication_slots = on`），避免主从 HA 切换后逻辑复制槽丢失导致下游全量重拉', isKey: true },
        { text: '为了彻底省掉 Redis，将每秒 8 万 QPS 的接口限流计数器与用户心跳全部改为高频 `UPDATE` PostgreSQL 中的单张状态表', isKey: false },
        { text: '业务库使用 `JSONB + jsonb_path_ops` 支撑多租户自定义表单、用 `pgvector` 实现与权限表同事务的千万级 RAG，将 PB 级历史明细多维 OLAP 交由 CDC 下游的 ClickHouse 承担', isKey: true },
        { text: '无脑将全库所有表设为 `REPLICA IDENTITY FULL`，认为反正对 WAL 体积和性能没有任何副作用', isKey: false }
      ],
      hint: '清醒把握「Just Use Postgres」的边界（绝不拿 PG 替 Redis 扛超高频易失计数写）以及逻辑复制槽防爆盘与 `REPLICA IDENTITY FULL` 的代价！',
      explanation: '真正高级的架构师既敢用 PG 一库多模消除无谓分布式组件（JSONB、千万级带 ACID 权限过滤的 pgvector RAG、通过逻辑复制 CDC 优雅对接 ClickHouse OLAP），也严守两条铁律：① 必须设 `max_slot_wal_keep_size` + 开启 PG 17 Failover Slots 防复制槽爆盘与 HA 断链；② **绝不用 PG 替代 Redis 承接超高频热行 `UPDATE`**（否则 MVCC 死元组、锁争用与 WAL 写放大瞬间摧毁主库），也绝不无脑对大表开启 `REPLICA IDENTITY FULL` 引发 WAL 体积翻倍。'
    }
  ]
};
