export default {
  id: 'mod5',
  number: '05',
  title: 'MySQL 8.4 LTS 与 InnoDB 存储引擎深度剖析',
  subtitle: '从 Buffer Pool/三大日志、B+树索引、MVCC 与间隙锁到亿级慢 SQL 与分库分表演进',
  icon: '🐬',
  level: '核心突破',
  estimatedHours: 20,
  books: [
    { title: '高性能MySQL (第4版)', author: 'Silvia Botros / Jeremy Tinley', chapters: 'Ch.4-Ch.9' },
    { title: 'MySQL技术内幕：InnoDB存储引擎 (第2版)', author: '姜承尧', chapters: 'Ch.2, Ch.5-Ch.7' },
    { title: 'MySQL实战45讲', author: '丁奇', chapters: '日志、索引、锁、主备专题' }
  ],
  chapters: [
    // =========================================================================
    // Chapter 17: InnoDB Architecture, Buffer Pool & Three Logs
    // =========================================================================
    {
      id: 'mysql-innodb-logs',
      title: '17. InnoDB 架构、Buffer Pool 与三大日志体系',
      difficulty: '高级',
      readTime: '32 分钟',
      summary: '穿透 InnoDB 内存与磁盘协同机制，掌握 Buffer Pool 防污染 LRU、WAL Redo/Doublewrite/Binlog 两阶段提交与 Undo Purge 生产治理。',
      tags: ['InnoDB', 'Buffer Pool', 'Redo Log', 'Binlog', '2PC', 'Doublewrite', 'Undo Log'],
      books: ['《MySQL技术内幕：InnoDB存储引擎 (第2版)》Ch.2, Ch.7', '《MySQL实战45讲》第2/15/23讲', '《高性能MySQL (第4版)》Ch.4'],
      enterpriseContext: '大促峰值期间，数据库突然出现周期性毛刺抖动（RT 飙升至数秒），或夜间跑完离线统计 SQL 后白天核心交易缓存命中率暴跌，抑或宿主机掉电重启后主从数据发生分歧——这些高危事故的根因几乎全部指向 Buffer Pool 淘汰策略、Checkpoint 刷脏节流与 Redo/Binlog 两阶段提交配置。',
      sections: [
        {
          id: 'sec-17-1',
          heading: '一、InnoDB 内存与磁盘全景架构：Buffer Pool 防污染 LRU 与 Change Buffer',
          blocks: [
            {
              type: 'text',
              content: 'MySQL 采用经典的 **Server 层 + 存储引擎层** 插件式架构。Server 层负责连接管理、SQL 解析、查询优化器、执行器以及逻辑归档日志 **Binlog**；InnoDB 存储引擎层负责行级锁、事务、MVCC、B+树索引以及核心物理/回滚日志（**Redo Log**、**Undo Log**）。\n\n由于磁盘随机 I/O 延迟（机械盘 ~10ms，NVMe SSD ~0.1ms）与内存纳秒级访问存在数个数量级鸿沟，InnoDB 一切读写均以 **16KB 数据页（Page）** 为基本单位，围绕 **Buffer Pool（缓冲池）** 展开：读请求优先命中缓冲池；写请求先修改内存中的脏页（Dirty Page）并顺序写 Redo Log，后台线程再异步刷盘。'
            },
            {
              type: 'diagram',
              title: '图 17-1：MySQL 8.4 LTS Server 层与 InnoDB 内存/磁盘全景架构',
              content: `┌─────────────────────────────────────────────────────────────────────────────┐
│                              MySQL Server 层                                │
│  [连接器] ──▶ [解析器/预处理器] ──▶ [优化器] ──▶ [执行器] ──▶ Binlog (逻辑日志) │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ Handler API
┌──────────────────────────────────────▼──────────────────────────────────────┐
│                          InnoDB 存储引擎 (内存结构)                           │
│  ┌─────────────────────────────────────────────┐  ┌──────────────────────┐  │
│  │        Buffer Pool (默认占物理内存 60%~75%)    │  │  Log Buffer (默认16M) │  │
│  │  ┌─────────────────────┬─────────────────┐  │  │  顺序追加 Redo Entry  │  │
│  │  │  Young (New) 5/8    │  Old 3/8 (37%)  │  │  └──────────┬───────────┘  │
│  │  │  高频热数据页          │◀─ 新读入页插入点   │  │             │ fsync        │
│  │  └─────────────────────┴─────────────────┘  │             │              │
│  │  管理链表: Free List | LRU List | Flush List │             │              │
│  │  ┌───────────────────────────────────────┐  │             │              │
│  │  │ Change Buffer (8.4 LTS 默认关闭: none) │  │             │              │
│  │  │ 自适应哈希索引 AHI (Adaptive Hash Index) │  │             │              │
│  │  └───────────────────────────────────────┘  │             │              │
│  └───────────────────────┬─────────────────────┘             │              │
└──────────────────────────┼───────────────────────────────────┼──────────────┘
                           │ 刷脏页 (先顺序写 Doublewrite)        │ WAL 顺序落盘
┌──────────────────────────▼───────────────────────────────────▼──────────────┐
│                           磁盘持久化文件层 (Disk)                             │
│  [#ib_16384_0.dblwr]    [*.ibd 表空间数据页]    [#innodb_redo/#ib_redoN]     │
│   Doublewrite Buffer     聚簇/二级索引 B+树      Redo Log (动态容量循环写)     │
│  [undo_001 / undo_002]  独立 Undo 表空间        [binlog.00000N] Server 归档  │
└─────────────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '传统 LRU（最近最少使用）算法在数据库场景存在致命缺陷：**全表扫描污染（Buffer Pool Pollution）**与**预读失效**。假设业务核心热数据占 40GB，凌晨定时任务执行 `mysqldump` 或大表全表扫描读入 80GB 冷数据，普通 LRU 会将热数据全部挤出内存，导致白天交易命中率骤降。\n\nInnoDB 设计了 **中点插入策略（Midpoint Insertion Strategy）** 来破解这一难题：将 LRU 链表按 `5:3` 切分为 **Young（热端，63%）** 和 **Old（冷端，37%，由 `innodb_old_blocks_pct=37` 控制）**。新从磁盘加载的数据页**不会**直接放到链表头部，而是插入到 Old 区头部（midpoint）；只有当该页在 Old 区停留时间超过 **`innodb_old_blocks_time`（默认 1000ms）** 之后**再次被访问**，才会晋升（Make Young）到 Young 区头部。全表扫描对同一冷页的访问往往在几毫秒内连续完成然后不再访问，因此永远无法突破 1000ms 门槛，直接从 Old 区尾部淘汰，热数据纹丝不动。'
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 架构演进：Change Buffer 与 MySQL 8.4 LTS 的重大默认变更',
              content: 'Change Buffer（原 Insert Buffer）用于缓存**非唯一二级索引**的增删改操作：当目标索引页不在 Buffer Pool 时，直接把变更记入 Change Buffer 避免随机读盘，待后续该页被读入内存时再 Merge。**唯一索引无法使用 Change Buffer**，因为必须将索引页读入内存校验唯一性约束！\n\n⚠️ **MySQL 8.4 LTS 关键变化**：`innodb_change_buffering` 默认值由历史版本的 `all` 正式改为 **`none`**。原因在于现代数据中心全面普及 NVMe SSD，随机读盘代价极低，而 Change Buffer 在高并发写与崩溃恢复场景下增加了 Purge/Merge 复杂度与潜在页损坏风险。若仍使用机械盘或写多读少的超冷归档库，可手动评估开启 `inserts` 或 `all`。'
            },
            {
              type: 'table',
              title: '表 17-1：Buffer Pool 核心三大链表职责对比',
              headers: ['内部链表', '管理对象', '核心职责与工程意义'],
              rows: [
                ['Free List', '尚未分配的空闲缓冲页', '启动时预分配；需要载入磁盘页时优先从 Free List 摘取空闲帧，空了再触发 LRU 淘汰'],
                ['LRU List', '正在使用的干净页与脏页', '按 5/8 Young + 3/8 Old 分区维护冷热淘汰；且 Young 区前 1/4 再次访问不移动指针，减少高并发互斥锁争用'],
                ['Flush List', '已修改但尚未刷盘的脏页', '按页面**首次被修改时的 LSN（oldest_modification）** 排序；推进 Checkpoint 时直接从链表尾刷最老脏页']
              ]
            }
          ]
        },
        {
          id: 'sec-17-2',
          heading: '二、WAL 机制、Redo Log 与 Doublewrite Buffer：崩溃安全与页写断裂防线',
          blocks: [
            {
              type: 'text',
              content: '如果每次事务提交都直接把修改的 16KB 脏页随机刷回 `.ibd` 磁盘文件，不仅随机 I/O 吞吐极差，而且修改几个字节就要写整页 16KB（严重写放大）。InnoDB 遵循数据库领域基石协议 **WAL（Write-Ahead Logging，先写日志再刷数据页）**：事务修改内存页后，先将「某表空间某页偏移量做了什么物理修改」这一极小的 **Redo Log（重做日志）** 顺序追加写入磁盘；只要 Redo Log 持久化完成，即使数据库瞬间断电、Buffer Pool 脏页全部丢失，重启后也能按 **LSN（Log Sequence Number）** 重放 Redo Log 恢复所有已提交事务，保证 ACID 中的 **Durability（持久性）**。'
            },
            {
              type: 'table',
              title: '表 17-2：innodb_flush_log_at_trx_commit 三种刷盘策略精确对比',
              headers: ['配置值', '事务提交时行为', 'mysqld 进程崩溃', 'OS 宕机 / 宿主机掉电', '性能与适用场景'],
              rows: [
                ['0', '仅写入 Log Buffer，后台线程每秒统一 write + fsync', '最多丢失 ~1 秒事务', '最多丢失 ~1 秒事务', '性能最高；仅限日志采集等可丢数据场景'],
                ['1 (默认/金融强推)', '每次 commit 同步 write 到 OS Page Cache 并强制 `fsync()` 落盘', '零丢失 (RPO=0)', '零丢失 (RPO=0)', '最强崩溃安全，配合 Group Commit 兼顾高吞吐；支付/订单/核心库必选'],
                ['2', '每次 commit 同步 write 到 OS Page Cache，后台每秒 `fsync()`', '零丢失（OS 缓存尚在）', '最多丢失 ~1 秒事务', '折中方案；高吞吐且可容忍极低概率断电丢 1s 数据的非金融业务']
              ]
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 MySQL 8.4 LTS Redo Log 动态容量管理',
              content: '自 MySQL 8.0.30 及 **8.4 LTS** 起，传统的 `innodb_log_file_size` 与 `innodb_log_files_in_group` 已被移除，统一由 **`innodb_redo_log_capacity`** 控制（默认 100MB，生产通常设为 `4G~32G`），并在数据目录 `#innodb_redo/` 下自动维护 32 个循环文件。最大红利在于支持**在线动态扩缩容**（`SET PERSIST innodb_redo_log_capacity = 8589934592;`），再也无需重启实例！若 Redo 容量过小，write pos 频繁追上 checkpoint，会触发同步刷脏（Sync Flush），导致业务 SQL 周期性卡顿。'
            },
            {
              type: 'text',
              content: '仅靠 Redo Log 足以应对所有磁盘故障吗？**答案是否定的！** InnoDB 数据页大小是 **16KB**，而操作系统页是 **4KB**，底层存储扇区是 **512B/4KB**。当后台线程刷脏页到 `.ibd` 时，如果刚写入前 4KB 宿主机突然断电，磁盘上就会残留一个「新旧数据各占一半」的损坏页，称为 **Partial Page Write（部分写失效 / 页写断裂）**。\n\n此时 Redo Log 根本无力回天——因为 InnoDB 的 Redo Log 是 **物理逻辑日志（Physiological Logging）**，记录的是「对 Page 100 偏移 200 处增量修改」。如果 Page 100 自身校验和（Checksum）已损坏断裂，重放增量日志只会雪上加霜！\n\n为此 InnoDB 引入了 **Doublewrite Buffer（双写缓冲）**：刷脏页之前，先把脏页**顺序拷贝写入磁盘上独立的双写文件 `#ib_16384_0.dblwr`（MySQL 8.0.20+/8.4 独立于系统表空间，顺序 I/O 开销极小）**并 `fsync`，然后再将脏页随机写回 `.ibd`。若 `.ibd` 写入中途掉电损坏，重启时 InnoDB 发现页面校验和异常，便从 Doublewrite 文件中拷贝完好副本覆盖回 `.ibd`，再重放 Redo Log，彻底杜绝页断裂。'
            },
            {
              type: 'diagram',
              title: '图 17-2：Doublewrite Buffer 防护页写断裂（Partial Page Write）工作流',
              content: `  Buffer Pool 脏页 (16KB × N)
          │
          ▼ ① 顺序写入 (Sequential I/O, 极快) + fsync
  ┌──────────────────────────────────────────┐
  │  磁盘双写文件 (#ib_16384_0.dblwr / _1)    │ ◀── 崩溃恢复时若发现 .ibd 页
  └───────────────────────┬──────────────────┘     checksum 损坏，从此复制完好页
                          │
                          ▼ ② 随机分散写入各表空间 .ibd 文件
  ┌──────────────────────────────────────────┐
  │  用户表空间 (orders.ibd / users.ibd)      │ ◀── 即使此处只写了 4KB 掉电，
  └──────────────────────────────────────────┘     也有 Doublewrite 完好备份兜底！`
            }
          ]
        },
        {
          id: 'sec-17-3',
          heading: '三、Binlog 格式选型与两阶段提交 (2PC) 崩溃恢复全推演',
          blocks: [
            {
              type: 'text',
              content: 'Redo Log 属于 InnoDB 引擎私有，采用固定容量循环覆盖写，仅用于**崩溃恢复（Crash Recovery）**，无法用于数据归档或跨实例复制。**Binlog（归档日志）**位于 Server 层，采用追加写（Append-Only），承载两大核心使命：**主从复制（Replication）**与**基于时间点的数据恢复（PITR，Point-in-Time Recovery）**。'
            },
            {
              type: 'table',
              title: '表 17-3：Binlog 三种记录格式对比（生产铁律：强制 ROW）',
              headers: ['binlog_format', '记录内容', '优势', '致命缺陷 / 生产结论'],
              rows: [
                ['STATEMENT', '原始 SQL 语句文本', '日志体积最小，不产生大量行事件', '主从数据严重不一致风险（如 `NOW()`、`UUID()`、`LIMIT` 无排序、不同索引扫描顺序）；已被现代生产淘汰'],
                ['ROW (默认/强制)', '每一行被修改前后的完整镜像（Before/After Image）', '100% 保证主从数据一致；支持 RC 隔离级别；支持 Canal/Debezium 实时 CDC 同步与误删闪回（binlog2sql）', '批量 `UPDATE/DELETE` 百万行时日志体积暴涨（建议分批 DML；若无需完整前镜像可权衡 `binlog_row_image=MINIMAL`）'],
                ['MIXED', '一般语句记 STATEMENT，含不确定函数自动切 ROW', '试图兼顾体积与一致性', '无法稳定支持 CDC 增量订阅及部分复杂触发器场景，企业规范统一禁用']
              ]
            },
            {
              type: 'text',
              content: '当执行一条 `UPDATE` 事务时，必须同时写 InnoDB 的 **Redo Log** 和 Server 层的 **Binlog**。这两份日志分属不同模块，若采用朴素的「先写完 A 再写 B」策略，在两者之间发生崩溃就会制造**灾难性数据不一致**：\n\n- **若先写 Redo Commit 再写 Binlog**：写完 Redo 后宕机，重启主库通过 Redo 恢复出新值 `v=2`，但 Binlog 缺失该事务，导致从库与基于 Binlog 恢复的新库停留在旧值 `v=1`。\n- **若先写 Binlog 再写 Redo**：写完 Binlog 后宕机，重启主库无 Redo 事务丢失仍为 `v=1`，但从库重放 Binlog 变成 `v=2`。\n\n为了将两份日志绑定为一个原子事务，MySQL 内部采用 **两阶段提交（Two-Phase Commit, 2PC）**，以事务全局唯一的 **`XID`** 作为关联纽带，把 Redo Log 写入拆分为 **Prepare** 和 **Commit** 两个阶段：'
            },
            {
              type: 'diagram',
              title: '图 17-3：UPDATE 事务执行链路与内部两阶段提交（2PC）崩溃点推演',
              content: `执行器更新行 ──▶ InnoDB 更新 Buffer Pool 脏页 & 写 Undo Log
                        │
                        ▼
        ① 写 Redo Log 并置状态为 [PREPARE] (携带 XID=10086) ──▶ fsync 落盘
                        │
                        │  ◀─── 【崩溃点 A】Binlog 尚未落盘：重启后回滚事务，主从均为旧值 (一致)
                        ▼
        ② Server 层写 [Binlog] (携带相同 XID=10086) ──────────▶ fsync 落盘
                        │
                        │  ◀─── 【崩溃点 B】Redo 为 PREPARE 但 Binlog 已完整落盘：
                        │        重启时校验 XID 存在且 Binlog 完整，自动提交事务！主从均为新值 (一致)
                        ▼
        ③ 写 Redo Log [COMMIT] 标记 (无需强 fsync，Binlog 落盘已标志提交)
                        │
                        ▼
                     返回客户端 Commit 成功`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 双一配置（双 1）与 Group Commit 组提交优化',
              content: '企业核心库必须开启「双一配置」：`innodb_flush_log_at_trx_commit = 1` + `sync_binlog = 1`。有人担心每笔事务 2 次 `fsync()` 会把 TPS 打残——实际上 MySQL 5.6+ 引入了 **Binary Log Group Commit（BLGC 组提交）**，将提交过程细分为 **Flush、Sync、Commit** 三个队列阶段：同一微秒窗口内并发到达的数十个事务会由 Leader 线程**合并为一次磁盘 `fsync()`**，让「双一配置」在 NVMe SSD 上依然能够跑出数万 TPS！'
            }
          ]
        },
        {
          id: 'sec-17-4',
          heading: '四、Undo Log 体系、History List Length 膨胀与生产监控巡检',
          blocks: [
            {
              type: 'text',
              content: '**Undo Log（回滚日志）**是逻辑日志：每执行一次 `INSERT`，Undo 记录一条对应的 `DELETE`；每执行一次 `UPDATE`，Undo 记录反向恢复旧字段值的 `UPDATE`。它承担两大核心职能：一是事务 `ROLLBACK` 时实现原子性回滚；二是串联出历史版本链，支撑 **MVCC 多版本并发控制**。\n\n值得注意的是，事务提交后 `INSERT` 类型 Undo 可立即丢弃，但 `UPDATE/DELETE` 类型 Undo **不能立即删除**，因为可能还有更早开启的只读事务依赖这些历史版本构建快照读。它们会进入 **History List**，等待后台 **Purge Thread** 确认系统中已无任何活跃 ReadView 需要它们后，才异步清理回收。'
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 生产头号隐形杀手：长事务引爆 History List Length (HLL)',
              content: '若开发同学在业务代码里开了一个只读事务（甚至只是 DataGrip/Navicat 手动开启了 `BEGIN` 忘记 `COMMIT` 挂了一整晚），期间线上高频 `UPDATE` 产生了 5000 万个历史版本，Purge 线程会被彻底阻塞！后果极其惨烈：\n1. **Undo 表空间暴涨几十上百 GB**，甚至打满磁盘导致实例只读宕机（MySQL 8.0+ 默认开启 `innodb_undo_log_truncate=ON` 也无法截断仍被引用的 Undo）；\n2. 所有普通 `SELECT` 查询都要顺着超长版本链回溯，**慢 SQL 雪崩**。\n企业规范：务必配置监控告警 **`History list length > 100,000`** 与 **`trx_started 超过 60 秒`**，并在连接池/网关强制超时熔断！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'MySQL 8.4 LTS 生产级 InnoDB 健康度与三大日志核心巡检 SQL',
              content: `-- 1. 核查核心“双一”配置与 MySQL 8.4 Redo 容量 / Doublewrite / Change Buffer 状态
SHOW VARIABLES WHERE Variable_name IN (
  'innodb_buffer_pool_size',
  'innodb_old_blocks_pct',
  'innodb_old_blocks_time',
  'innodb_flush_log_at_trx_commit',
  'sync_binlog',
  'binlog_format',
  'innodb_redo_log_capacity',
  'innodb_doublewrite',
  'innodb_change_buffering'
);

-- 2. 计算 Buffer Pool 实时命中率（健康值应 >= 99.5%，低于 98% 需警惕全表扫描或内存不足）
SELECT
  ROUND(
    (1 - (SELECT VARIABLE_VALUE FROM performance_schema.global_status WHERE VARIABLE_NAME = 'Innodb_buffer_pool_reads')
       / NULLIF((SELECT VARIABLE_VALUE FROM performance_schema.global_status WHERE VARIABLE_NAME = 'Innodb_buffer_pool_read_requests'), 0)
    ) * 100, 4
  ) AS buffer_pool_hit_ratio_pct;

-- 3. 排查正在阻塞 Purge 的长事务（超过 30 秒未提交）与当前 History List Length
SELECT
  t.trx_id,
  t.trx_state,
  TIMESTAMPDIFF(SECOND, t.trx_started, NOW()) AS duration_sec,
  t.trx_rows_modified,
  p.USER,
  p.HOST,
  LEFT(p.INFO, 120) AS current_sql
FROM information_schema.INNODB_TRX t
JOIN performance_schema.processlist p ON t.trx_mysql_thread_id = p.ID
WHERE TIMESTAMPDIFF(SECOND, t.trx_started, NOW()) > 30
ORDER BY duration_sec DESC;

-- 4. 实时查询 Undo History List Length (HLL)
SELECT COUNT AS history_list_length
FROM information_schema.INNODB_METRICS
WHERE NAME = 'trx_rseg_history_len';`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '既然有了 Doublewrite Buffer，为什么还需要 Redo Log？反过来有了 Redo Log 为什么还要 Doublewrite？',
                  a: '两者解决完全不同的故障维度：**Redo Log** 解决「内存脏页尚未刷盘就断电」的事务持久性问题（且把随机写转为顺序写）；**Doublewrite Buffer** 解决「16KB 脏页刷入 `.ibd` 中途断电导致半页写断裂（Partial Page Write）」的问题。因为 Redo Log 是增量物理逻辑日志，重放前提是磁盘上的基页必须是完整的；若基页本身写断了，必须先靠 Doublewrite 还原完好基页，再重放 Redo Log。'
                },
                {
                  q: '2PC 崩溃点 B（Redo 处于 PREPARE，Binlog 已完整落盘，但 Redo 尚未写 COMMIT）重启后会提交还是回滚？',
                  a: '**自动提交！** 核心判定原则是「Binlog 是否已经完整写入且携带匹配的 XID」。因为一旦 Binlog 落盘，它就可能已经被发送给从库回放，或者未来用于全量+增量时间点恢复；为了保证主从和备份绝对一致，主库重启扫描 Redo Prepare 事务时，只要在 Binlog 中核对到完整的对应 XID 事务，就必须补做提交，绝不能回滚。'
                },
                {
                  q: '为什么说 Undo Log 的修改本身也要记录 Redo Log？',
                  a: '因为 Undo Log 同样存储在 InnoDB 表空间数据页（`undo_001/002`）中，修改 Undo 页也是先改 Buffer Pool 里的内存页。如果事务执行一半崩溃（还没提交），重启后需要靠 Undo 回滚未提交的脏页；若 Undo 自身的修改没有靠 WAL Redo Log 持久化，崩溃后将找不到完整的回滚记录，破坏原子性（Atomicity）。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 18: B+Tree Indexing Internals & Enterprise Design Laws
    // =========================================================================
    {
      id: 'mysql-btree-indexing',
      title: '18. B+树索引底层原理与企业级索引设计铁律',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '从 16KB 数据页物理布局出发，精算 3 层 B+树容量，掌握回表、覆盖索引、ICP 下推、最左前缀、UUIDv7 主键选型与十大索引失效根因。',
      tags: ['B+树', '聚簇索引', '覆盖索引', 'ICP', '最左前缀', 'UUIDv7', '索引失效'],
      books: ['《MySQL技术内幕：InnoDB存储引擎 (第2版)》Ch.5', '《高性能MySQL (第4版)》Ch.7', '《MySQL实战45讲》第4/5讲'],
      enterpriseContext: '一张 1800 万行的订单表明明给 `mobile` 和 `created_at` 都建了索引，大促查询却突然退化为 12 秒全表扫描，直接打爆数据库 CPU；另一套微服务使用随机 UUIDv4 作主键，仅写入 2000 万行表空间就膨胀到 45GB、写 IOPS 暴涨 5 倍。不懂 B+树物理页布局与索引优化器规则，写出的索引全是定时炸弹。',
      sections: [
        {
          id: 'sec-18-1',
          heading: '一、InnoDB 16KB 数据页物理结构与 3 层 B+树容量精算',
          blocks: [
            {
              type: 'text',
              content: '数据库索引为什么选择 **B+树**，而不是哈希表、红黑树或普通 B 树？\n\n- **哈希表**：仅支持等值 `=` 查询，无法处理范围查询（`BETWEEN`、`>`、`ORDER BY`）与前缀匹配。\n- **红黑树/AVL 二叉树**：每个节点最多 2 个分支，存 2000 万行树高达 `log₂(2×10⁷) ≈ 25` 层，意味着单次查询可能引发 25 次磁盘随机 I/O，完全不可接受。\n- **B 树 vs B+树**：B 树的非叶子节点同时存索引键和完整行数据，导致单页能装下的分支指针极少、树高增加；且范围扫描需要频繁中序回溯。**InnoDB B+树**将完整行数据全部下沉到**叶子节点**，并通过双向链表串联所有叶子页；非叶子节点只存「索引键 + 子页指针」，极大抬高扇出度（Fan-out），让 **2000 万行数据稳稳压在 3 层之内**。'
            },
            {
              type: 'diagram',
              title: '图 18-1：InnoDB 16KB 数据页内部布局与 3 层 B+树存储模型',
              content: `                     ┌──────────────────────────────────────┐
    Level 1 (Root)   │ [Key=1, Ptr=P3] [Key=1200, Ptr=P4].. │  常驻 Buffer Pool
                     └──────────┬────────────────┬──────────┘
                                ▼                ▼
                     ┌────────────────────┐  ┌────────────────────┐
    Level 2 (Branch) │ [1,P10] [50,P11].. │  │[1200,P80][1280,P81]│ 常驻 Buffer Pool
                     └─────┬──────────┬───┘  └────────────────────┘
                           ▼          ▼
    Level 3 (Leaf)   ┌───────────┐◀═▶┌───────────┐◀═▶┌───────────┐ 叶子页双向链表
    (完整行记录)       │ Page 10   │   │ Page 11   │   │ Page 12   │ (范围扫描顺序读)
                     └───────────┘   └───────────┘   └───────────┘

  ═══════════════ 单个 16KB (16,384 Bytes) InnoDB 数据页内部解剖 ═══════════════
  ┌──────────────┬─────────────┬──────────────────────────┬────────────────────┐
  │ File Header  │ Page Header │ Infimum / Supremum 伪记录 │  User Records      │
  │ (38B 校验/前后页)│ (56B 槽/记录数)│ (26B 最小/最大边界)        │  (按主键单向链表排列)│
  ├──────────────┴─────────────┴──────────────────────────┴────────────────────┤
  │  Free Space (空闲区)   │ Page Directory (页目录槽: 每4~8行1槽,支持页内二分查找) │
  │                        │ File Trailer (8B 尾校验和, 对比 Header 防页断裂)     │
  └────────────────────────┴───────────────────────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '我们来精确算一笔账：**3 层 InnoDB B+树究竟能存多少行数据？**\n\n1. **非叶子节点扇出度**：假设主键为 `BIGINT`（8 字节），InnoDB 子页指针（Page Number）占 6 字节（经典估算 `8 + 6 = 14B`；若计入 5 字节 Compact 记录头约 `19B`）。一页 16,384 字节扣除页头页尾和预留空间（按 ~15KB 计），单页可存放约 **`800 ~ 1,170`** 个目录项指针。\n2. **叶子节点行数**：假设单行完整业务数据约 **1KB**，一页 16KB 约存放 **15 行**记录。\n3. **3 层总容量**：`1,170 × 1,170 × 15 ≈ 2,053 万行`（按严格含记录头 800 扇出计算也达 `~960 万~1,500 万行`）。\n\n由于根节点和绝大部分第 2 层节点常驻 Buffer Pool，在 2000 万级大表上按主键精准查找，通常只需 **0~1 次磁盘随机 I/O** 即可定位到叶子页，随后利用页内 **Page Directory（页目录槽）**做二分查找锁定目标行，耗时低于 1 毫秒！'
            }
          ]
        },
        {
          id: 'sec-18-2',
          heading: '二、聚簇索引、二级索引回表、覆盖索引与索引下推 (ICP)',
          blocks: [
            {
              type: 'text',
              content: 'InnoDB 表是典型的 **索引组织表（Index-Organized Table, IOT）**，数据文件本身就是按主键组织的 **聚簇索引（Clustered Index）** B+树：\n\n- **聚簇索引**：叶子节点直接存放完整行数据（所有列 + 隐藏列）。每张表有且仅有一个聚簇索引（优先选 `PRIMARY KEY`；若无主键则选第一个全列 `NOT NULL` 的唯一索引；否则 InnoDB 隐式生成 6 字节全局自增 `DB_ROW_ID`，极易引发全局自增锁争用，生产严禁无主键表！）。\n- **二级索引（辅助索引）**：叶子节点**不存整行数据**，而是存放「**索引列值 + 主键值**」。通过二级索引查非索引列时，必须先在二级索引树查出主键 ID，再拿主键 ID 去聚簇索引树查一次整行——这一二次查找过程称为 **回表（Bookmark Lookup）**。\n\n为了最大限度减少回表产生的海量随机 I/O，MySQL 提供了两大核心利器：**覆盖索引（Covering Index）**与 **索引下推（Index Condition Pushdown, ICP）**。'
            },
            {
              type: 'diagram',
              title: '图 18-2：普通回表 vs 索引下推 (ICP) vs 覆盖索引的 I/O 路径对比',
              content: `联合索引: idx_city_age (city, age)   SQL: SELECT id, city, age, name FROM users
                                            WHERE city = 'Shanghai' AND age > 25 AND name LIKE '张%'

[路径 A: 无 ICP (老版本)]
  二级索引定位所有 city='Shanghai' (假设 5000 行)
       └──▶ 全部 5000 次回表查聚簇索引 ──▶ 交给 Server 层过滤 age>25 和 name (极慢!)

[路径 B: 开启 ICP (MySQL 5.6+/8.4 默认, Extra: Using index condition)]
  二级索引定位 city='Shanghai' (5000 行)
       └──▶ 在 InnoDB 引擎层直接利用索引列过滤 age>25 (剩 300 行!)
       └──▶ 仅 300 次回表查聚簇索引 ──▶ 交给 Server 层过滤 name (回表骤降 94%!)

[路径 C: 覆盖索引 (若建 idx_city_age_name(city, age, name), Extra: Using index)]
  二级索引直接包含 id + city + age + name
       └──▶ 0 次回表！直接从二级索引叶子页拼装结果返回 (性能天花板!)`
            },
            {
              type: 'code',
              lang: 'sql',
              title: '覆盖索引与 ICP 实战对比（附 EXPLAIN 关键指标）',
              content: `-- 建表：电商订单表
CREATE TABLE t_order (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  status      TINYINT         NOT NULL COMMENT '0待付 1已付 2完成',
  amount_cent INT             NOT NULL,
  remark      VARCHAR(255)    NOT NULL DEFAULT '',
  created_at  DATETIME        NOT NULL,
  KEY idx_user_status_created (user_id, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 1. 覆盖索引（只查索引包含列 + 主键 id）：Extra 显示 Using index，零回表
EXPLAIN SELECT id, status, created_at
FROM t_order
WHERE user_id = 10086 AND status = 1
ORDER BY created_at DESC LIMIT 20;
-- Extra: Backward index scan; Using index

-- 2. 索引下推 ICP：最左前缀 user_id 命中，但中间 status 是范围，created_at 在引擎层下推过滤减少回表
EXPLAIN SELECT id, amount_cent, remark
FROM t_order
WHERE user_id = 10086 AND status > 0 AND created_at >= '2025-01-01';
-- Extra: Using index condition`
            },
            {
              type: 'lab-link',
              labId: 'btree-explain',
              title: '打开交互实验室：B+树页分裂与 EXPLAIN 执行计划可视化演练',
              desc: '亲手插入顺序键与随机键观察 16KB 数据页分裂过程，并实时模拟覆盖索引、ICP 下推与索引失效的执行路径。'
            }
          ]
        },
        {
          id: 'sec-18-3',
          heading: '三、最左前缀原则、范围截断与主键选型（自增 / UUIDv7 vs 随机 UUIDv4）',
          blocks: [
            {
              type: 'text',
              content: '联合索引 `(a, b, c)` 在 B+树叶子节点中按字典序排序：先按 `a` 排，`a` 相同按 `b` 排，`b` 相同按 `c` 排。因此查询必须遵循 **最左前缀匹配原则（Leftmost Prefix Rule）**：\n\n- **等值匹配无视 SQL 书写顺序**：`WHERE c=3 AND a=1 AND b=2` 会被优化器自动重排，完整命中 `(a, b, c)`。\n- **范围截断铁律**：`WHERE a=1 AND b>10 AND c=3` 中，`a` 和 `b` 可用于定位 B+树搜索范围，但因为 `b>10` 范围内 `c` 是**全局无序**的，`c=3` 无法用于 B+树范围定界（仅能触发 ICP 在引擎层过滤）；但若范围条件是 **`b >= 10`** 或 **`b BETWEEN 10 AND 20`**，InnoDB 在边界点 `b=10` 上仍可利用 `c` 进一步收窄起点！\n- **MySQL 8.0+/8.4 跳跃扫描（Index Skip Scan）**：若联合索引 `(gender, age)` 的前导列 `gender` 基数极低（仅男/女 2 个值），即使查询只写 `WHERE age = 25`，优化器也可能自动改写为 `(gender=\'M\' AND age=25) UNION ALL (gender=\'F\' AND age=25)` 利用索引（`Extra: Using index for skip scan`）。但前导列区分度高时不会触发，设计索引时绝不能依赖它偷懒。'
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 血泪教训：为什么严禁使用随机 UUIDv4 (CHAR(36)) 做 InnoDB 主键？',
              content: '聚簇索引按主键顺序物理存储。使用 `AUTO_INCREMENT` 或趋势递增 ID 写入时，只需在最右叶子页顺序追加，页填充率高达 **93%（15/16）**；而随机 **UUIDv4** 会带来三重毁灭性打击：\n1. **疯狂页分裂（Page Split）与内存颠簸**：新插入的随机 UUID 可能落到任意历史冷页中，不仅触发磁盘随机读，还会把已满的页一劈为二，产生大量 50% 空洞碎片，表体积暴涨 2~3 倍；\n2. **二级索引体积灾难**：所有二级索引叶子节点都要冗余存一份主键值！`CHAR(36)` UTF8MB4 占 36 字节（甚至更多），比 8 字节 `BIGINT` 大 4.5 倍，直接腰斩二级索引 B+树扇出度，导致树高从 3 层涨到 4 层；\n3. **正确替代方案**：单库首选 `BIGINT UNSIGNED AUTO_INCREMENT`；分布式系统首选 **64 位雪花算法（Snowflake）** 或 **RFC 9562 UUIDv7**（前 48 位毫秒时间戳单调递增，存为 `BINARY(16)` 或用 `UUID_TO_BIN(uuid, 1)` 重排时间位）。'
            },
            {
              type: 'table',
              title: '表 18-1：企业级主键选型方案多维横评',
              headers: ['主键方案', '存储字节', '写入顺序性 / 页分裂', '二级索引膨胀', '分布式与安全评估'],
              rows: [
                ['BIGINT AUTO_INCREMENT', '8 Bytes', '严格顺序追加，零分裂（最优）', '极小（最优）', '单库最佳；对外暴露易被遍历爬取订单量，需对客脱敏或配独立业务单号'],
                ['Snowflake 雪花 ID (BIGINT)', '8 Bytes', '趋势递增，几乎无分裂', '极小（最优）', '分布式/分库分表黄金标准；支持嵌入基因位，需防时钟回拨'],
                ['UUIDv7 (BINARY(16))', '16 Bytes', '时间有序，极低分裂', '中等（BIGINT 的 2 倍）', '无中心化时钟依赖、全球唯一且顺序友好，现代云原生优选'],
                ['随机 UUIDv4 (CHAR(36))', '36 Bytes', '完全随机，剧烈页分裂+碎片', '极大（严重拖垮缓存）', '❌ 生产严禁直接作 InnoDB 聚簇主键']
              ]
            }
          ]
        },
        {
          id: 'sec-18-4',
          heading: '四、企业级索引设计铁律与十大索引失效全解剖',
          blocks: [
            {
              type: 'table',
              title: '表 18-2：生产环境 Top 10 索引失效场景与改写指南',
              headers: ['#', '失效 SQL 示例', '底层失效原因', '生产正确改写方案'],
              rows: [
                ['1', '`WHERE YEAR(created_at) = 2025`', '对索引列施加函数，破坏 B+树有序性', '`WHERE created_at >= \'2025-01-01\' AND created_at < \'2026-01-01\'`'],
                ['2', '`WHERE amount + 100 = 500`', '索引列参与算术表达式计算', '`WHERE amount = 400`（计算移至等号右侧）'],
                ['3', '`WHERE mobile = 13800138000` (`VARCHAR`)', '隐式类型转换：MySQL 把字符串转为浮点 `CAST(mobile AS DOUBLE)`，等价于对索引列套函数！', '严格匹配类型加引号：`WHERE mobile = \'13800138000\'`'],
                ['4', '`JOIN` 两表关联列字符集/排序规则不同', '一侧为 `utf8mb4_0900_ai_ci`，另一侧为 `utf8mb4_general_ci`，触发隐式 `CONVERT()`', '全库强制统一 `utf8mb4` + `utf8mb4_0900_ai_ci`'],
                ['5', '`WHERE title LIKE \'%手机%\'`', '左通配符 `%` 无法确定 B+树起始前缀', '改用右前缀 `LIKE \'手机%\'`，全文检索走 Elasticsearch / 倒排索引'],
                ['6', '`WHERE b = 2 AND c = 3` (索引 `a,b,c`)', '违背最左前缀，缺少高基数前导列 `a`', '调整联合索引列顺序或补充高频入口索引'],
                ['7', '`WHERE user_id = 1 OR remark = \'vip\'`', '`OR` 右侧 `remark` 无索引，整句退化为全表扫描', '给 `remark` 补索引触发 `index_merge`，或拆为 `UNION ALL`'],
                ['8', '`WHERE status != 1` / `NOT IN` / `IS NOT NULL`', '命中行数占比过高，优化器估算回表成本超过全表扫描', '改写为正向枚举 `status IN (0, 2)`，或业务列强制 `NOT NULL DEFAULT`'],
                ['9', '`WHERE status = 1` (全表 40% 满足)', 'MySQL 基于代价模型（CBO）判定大量随机回表比顺序全表扫更慢（经验阈值约 20%~30%）', '改用覆盖索引消除回表，或联合更高区分度条件过滤'],
                ['10', '`ORDER BY a ASC, b DESC` (索引均为 ASC)', 'MySQL 5.7 混合升降序无法走索引触发 `Using filesort`', 'MySQL 8.0+/8.4 支持真正降序索引：`KEY idx_a_b (a ASC, b DESC)`']
              ]
            },
            {
              type: 'list',
              ordered: true,
              title: '企业级联合索引设计五大黄金铁律',
              items: [
                '**等值列放前面，范围列放最后**：如 `WHERE tenant_id=? AND status=? AND created_at BETWEEN ? AND ?` 建 `(tenant_id, status, created_at)`。',
                '**高频过滤与高区分度优先（同时兼顾最左复用）**：选择性 `COUNT(DISTINCT col) / COUNT(*)` 越接近 1 过滤越狠；但若业务常单独查 `tenant_id`，即便其区分度不如 `order_no` 也需放最左以复用索引。',
                '**用联合索引替代多个冗余单列索引**：MySQL 单表索引数控制在 5 个以内，避免每次 `INSERT/UPDATE` 维护过多 B+树和产生冗余前缀（有了 `(a, b)` 就绝不要再建 `(a)`）。',
                '**长字符串建前缀索引或倒排哈希列**：`VARCHAR(512)` 的 URL 可建 `url_crc32 BIGINT UNSIGNED` 哈希列索引（`WHERE url_crc32 = CRC32(?) AND url = ?`），或前缀索引 `KEY (email(16))`（注意前缀索引无法支持覆盖索引与 `ORDER BY`）。',
                '**利用 MySQL 8.0+/8.4 不可见索引安全下线冗余索引**：删老索引前先执行 `ALTER TABLE t ALTER INDEX idx_old INVISIBLE;`，观察一周慢日志无异常再彻底 `DROP`，实现零风险秒级回滚！'
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: 'MySQL 里 `WHERE int_col = \'123\'` 会导致索引失效吗？为什么 `WHERE varchar_col = 123` 会失效？',
                  a: '不会失效与会失效的本质在于 **MySQL 字符串与数字比较时，永远把字符串转换成浮点数（DOUBLE）**！当列是 `INT` 时，转换发生在常量侧（`\'123\'` 转成 `123`），等价于 `int_col = 123`，**索引完全有效**；而当列是 `VARCHAR` 时，转换发生在索引列侧，等价于 `CAST(varchar_col AS DOUBLE) = 123`，因为 `\'123\'`、`\'0123\'`、`\'123a\'` 都能转为 123，破坏了字符串 B+树的字典序，**必然导致全表扫描**！'
                },
                {
                  q: '为什么说 `SELECT COUNT(*)` 在 InnoDB 很慢，且 `COUNT(*)`、`COUNT(1)`、`COUNT(id)`、`COUNT(col)` 谁最快？',
                  a: 'InnoDB 支持 MVCC 多版本并发，不同事务同一时刻看到的行数可能不同，因此无法像 MyISAM 那样缓存固定总行数，必须扫树计数。性能排序：**`COUNT(*) ≈ COUNT(1) > COUNT(主键id) > COUNT(可空普通列)`**。优化器对 `COUNT(*)` 和 `COUNT(1)` 做了专门优化：自动挑选体积最小的二级索引树扫描且**不解析具体行字段**；`COUNT(id)` 需取值判空；`COUNT(col)` 不仅可能触发回表，还要逐行读取该列判断是否为 `NULL`。亿级表精确分页总数应改用 Redis 计数或取消精确总页数展示。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 19: Isolation Levels, MVCC ReadView & Gap Lock Deadlocks
    // =========================================================================
    {
      id: 'mysql-mvcc-locks',
      title: '19. 事务隔离级别、MVCC ReadView 与间隙锁死锁排查',
      difficulty: '专家',
      readTime: '35 分钟',
      summary: '深入源码级剖析 MVCC 隐藏列与 ReadView 精确可见性算法，推演 Next-Key Lock 加锁规则与线上死锁日志，揭示一线大厂将 RR 切为 RC 的架构权衡。',
      tags: ['MVCC', 'ReadView', '隔离级别', 'Next-Key Lock', 'Gap Lock', '死锁排查', 'RC vs RR'],
      books: ['《MySQL实战45讲》第3/8/20/21讲', '《MySQL技术内幕：InnoDB存储引擎 (第2版)》Ch.6', '《高性能MySQL (第4版)》Ch.1'],
      enterpriseContext: '秒杀扣库存或订单状态机流转时，线上突然爆发大量 `Deadlock found when trying to get lock`，但排查代码发现两个并发事务根本没有更新同一行数据！为什么删一条根本不存在的记录再插入竟会死锁？为什么阿里、字节、美团等一线大厂都把 MySQL 默认隔离级别从 RR 改为 RC？本章彻底揭开真相。',
      sections: [
        {
          id: 'sec-19-1',
          heading: '一、隔离级别全景与「快照读 vs 当前读」分水岭',
          blocks: [
            {
              type: 'text',
              content: '并发事务交织会引发三类经典读异常：**脏读**（读到未提交数据）、**不可重复读**（同一事务两次读同一行值被修改）与**幻读**（同一事务按相同条件范围查询，读到了其他事务新插入的行）。SQL-92 标准定义了四种隔离级别，而 InnoDB 在默认的 **Repeatable Read (RR)** 下借助 **MVCC + Next-Key Lock** 极大增强了幻读防护能力。'
            },
            {
              type: 'table',
              title: '表 19-1：ANSI SQL 四种隔离级别与 InnoDB 实际行为对比',
              headers: ['隔离级别', '脏读', '不可重复读', '幻读', 'InnoDB 并发机制与企业现状'],
              rows: [
                ['READ UNCOMMITTED (RU)', '可能', '可能', '可能', '直接读最新脏数据，几乎无隔离保障，生产严禁'],
                ['READ COMMITTED (RC)', '杜绝', '可能', '可能', '每条 SELECT 生成新 ReadView；**无普通 Gap Lock**；Oracle 默认、一线大厂 MySQL 首选'],
                ['REPEATABLE READ (RR, MySQL默认)', '杜绝', '杜绝', '快照读杜绝，混合当前读仍可能出现', '事务首次快照读生成并复用 ReadView；当前读加 **Next-Key Lock** 防幻读，但易引爆间隙锁死锁'],
                ['SERIALIZABLE', '杜绝', '杜绝', '杜绝', '普通 SELECT 自动隐式加 `FOR SHARE` 读锁，读写彻底串行化，吞吐极低']
              ]
            },
            {
              type: 'text',
              content: '理解 InnoDB 并发控制的第一道生死线，是严格区分 **快照读（Snapshot Read）** 与 **当前读（Current Read）**：\n\n- **快照读**：不加锁的普通 `SELECT ... FROM t WHERE ...`。它不走任何行锁/间隙锁，而是依赖 **MVCC + ReadView** 读取某个历史时间点的一致性快照，实现了「读不阻塞写、写不阻塞读」的极高吞吐。\n- **当前读**：`SELECT ... FOR UPDATE`、`SELECT ... FOR SHARE`（旧称 `LOCK IN SHARE MODE`），以及所有写操作 **`INSERT`、`UPDATE`、`DELETE`**。当前读永远读取数据的**最新已提交版本**，并对扫描到的记录和间隙施加排他/共享锁！'
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 面试高频陷阱：InnoDB 的 RR 隔离级别彻底解决幻读了吗？',
              content: '没有 100% 解决！当同一个 RR 事务中**混用快照读与当前读**时仍会出现幻读现象：\n1. 事务 T1 执行快照读 `SELECT * FROM t WHERE id > 10`（结果为空，创建 ReadView）；\n2. 事务 T2 插入 `id = 15` 并 `COMMIT`；\n3. 事务 T1 执行当前读 `UPDATE t SET name = \'hack\' WHERE id = 15` —— 这条更新会成功命中并把 `id = 15` 的 `DB_TRX_ID` 改写成 T1 自己！\n4. 随后 T1 再次执行快照读 `SELECT * FROM t WHERE id > 10`，**凭空多出了一行 `id = 15`！**\n因此若业务需要绝对杜绝幻读，必须在事务伊始就统一使用当前读（`SELECT ... FOR UPDATE`）抢先上锁。'
            }
          ]
        },
        {
          id: 'sec-19-2',
          heading: '二、MVCC 底层机制：隐藏列、Undo 版本链与 ReadView 精确可见性算法',
          blocks: [
            {
              type: 'text',
              content: 'InnoDB 聚簇索引的每一行数据末尾都隐藏着两个（无主键时为三个）系统字段：\n\n1. **`DB_TRX_ID`（6 字节）**：最近一次修改（插入或更新）该行数据的事务 ID（单调递增）。\n2. **`DB_ROLL_PTR`（7 字节）**：回滚指针，指向 Undo Log 中该行上一个历史版本的地址。\n3. **`DB_ROW_ID`（6 字节，可选）**：无显式主键和唯一非空索引时隐式生成的自增行 ID。\n\n每次对同一行执行 `UPDATE`，都会把旧值记入 Undo Log 并用 `DB_ROLL_PTR` 头插法串成一条 **Undo 版本链**。当事务执行快照读时，InnoDB 会生成一个 **ReadView（一致性读视图）**，包含 4 个核心快照字段：\n\n- **`creator_trx_id`**：创建该 ReadView 的当前事务 ID（只读事务未写数据时为 0）。\n- **`m_ids`**：生成 ReadView 瞬间，系统中所有**活跃（已开启但尚未提交）**的读写事务 ID 列表。\n- **`min_trx_id`（低水位 `m_up_limit_id`）**：`m_ids` 中的最小值。\n- **`max_trx_id`（高水位 `m_low_limit_id`）**：生成 ReadView 瞬间，系统即将分配给**下一个事务**的 ID（即当前最大已分配事务 ID + 1）。'
            },
            {
              type: 'diagram',
              title: '图 19-1：Undo Log 多版本链与 ReadView 事务 ID 区间可见性精确判定',
              content: `  聚簇索引最新行 (balance=300, DB_TRX_ID=102) ──▶ [Undo: balance=200, TRX_ID=101]
                                                       │
                                                       ▼
                                                  [Undo: balance=100, TRX_ID=98]

  ══════ ReadView (creator_trx_id=103, m_ids=[100, 102], min=100, max=104) ══════

  事务 ID 时间轴:
  ─────────┬──────────────────────────────┬────────────────────────────────▶ trx_id
        min=100                        max=104
  ◀── 绿色已提交区 ──▶◀───── 黄色混杂区 (查 m_ids) ─────▶◀── 红色未来区 ──▶
   trx_id < 100         100 <= trx_id < 104                trx_id >= 104
   【绝对可见】          • 在 m_ids 中 (如 100,102): 活跃未提交 → 【不可见】  【绝对不可见】
                        • 不在 m_ids 中 (如 101):    已提前提交 → 【可见!】

  ▶ 判定回溯推演：
    1. 查最新行 TRX_ID=102: 落在 [100, 104) 且 102 ∈ m_ids → 不可见，顺 DB_ROLL_PTR 向上找！
    2. 查旧版本 TRX_ID=101: 落在 [100, 104) 且 101 ∉ m_ids → 已提交，【可见】！返回 balance=200！`
            },
            {
              type: 'list',
              ordered: true,
              title: 'ReadView::changes_visible(trx_id) 源码级四步判断法',
              items: [
                '**Step 1**：若 `trx_id == creator_trx_id`，说明是当前事务自己修改的记录 -> **可见**。',
                '**Step 2**：若 `trx_id < min_trx_id`，说明生成 ReadView 前该事务早已提交 -> **可见**。',
                '**Step 3**：若 `trx_id >= max_trx_id`，说明生成 ReadView 后该事务才开启 -> **不可见**。',
                '**Step 4**：若 `min_trx_id <= trx_id < max_trx_id`，判断 `trx_id` 是否在 `m_ids` 中：若**在**（当时还活跃未提交）-> **不可见**；若**不在**（当时已提交）-> **可见**。若当前版本不可见，则沿 `DB_ROLL_PTR` 取上一个 Undo 版本重复上述 4 步。'
              ]
            },
            {
              type: 'text',
              content: '**RC 与 RR 的唯一底层差异就在 ReadView 的生成时机**：\n- **READ COMMITTED（RC）**：事务中**每一次执行快照读 `SELECT`** 都会重新生成一份最新的 ReadView，因此能立刻看到其他事务刚刚提交的最新值（导致不可重复读）。\n- **REPEATABLE READ（RR）**：仅在事务中**第一次执行快照读 `SELECT`** 时生成一份 ReadView，后续整个事务周期内始终复用这份视图，从而实现可重复读！'
            },
            {
              type: 'lab-link',
              labId: 'innodb-mvcc',
              title: '打开交互实验室：InnoDB MVCC ReadView 与事务隔离级别沙箱',
              desc: '单步执行多事务并发 `BEGIN/UPDATE/SELECT/COMMIT`，可视化追踪 Undo 版本链、`m_ids` 水位线以及 RC 与 RR 的读取结果分歧。'
            }
          ]
        },
        {
          id: 'sec-19-3',
          heading: '三、InnoDB 锁体系全解：Record、Gap、Next-Key 与插入意向锁',
          blocks: [
            {
              type: 'text',
              content: 'InnoDB 的行级锁实质上是**加在索引记录上的**！如果 `UPDATE/DELETE` 的 `WHERE` 条件没有命中任何索引，InnoDB 会扫描整个聚簇索引并对**全表所有记录及所有间隙加锁**，瞬间等价于锁表灾难。在 RR 隔离级别下，为了封堵其他事务在查询区间内插入“幻影行”，InnoDB 引入了四类行级锁：'
            },
            {
              type: 'table',
              title: '表 19-2：InnoDB 核心行级锁与表级意向锁分类矩阵',
              headers: ['锁类型', '锁定范围', '核心冲突规则与触发场景'],
              rows: [
                ['意向锁 (IS / IX)', '表级元数据标志', '事务加行锁前由 InnoDB 自动先加表级 IS/IX，让表级锁（如 `LOCK TABLES`）O(1) 判断表内是否有行锁；**IS/IX 之间完全兼容**，绝不阻塞行级 DML'],
                ['Record Lock (行锁)', '单条索引记录本身', 'S 锁与 S 锁兼容，X 锁与任何 S/X 锁互斥；**唯一索引等值命中**时退化为纯行锁'],
                ['Gap Lock (间隙锁)', '两条索引记录之间的开区间 `(a, b)`', '仅存在于 **RR 及以上级别**！**Gap 锁之间互不冲突**（T1 和 T2 可同时持有 `(10, 20)` 的 Gap Lock），唯一目的就是阻止其他事务往该间隙执行 `INSERT`'],
                ['Next-Key Lock (临键锁)', '前开后闭区间 `(a, b]`', 'Record Lock + Gap Lock 的组合，是 RR 级别当前读的**默认加锁基本单位**'],
                ['Insert Intention Lock (插入意向锁)', '待插入位置所在的间隙', '事务执行 `INSERT` 遇到已有 Gap Lock 时生成的特殊间隙锁，进入等待状态；**多个并发插入意向锁之间互不冲突**（只要插入主键不重复）']
              ]
            },
            {
              type: 'list',
              ordered: false,
              title: 'RR 级别 Next-Key Lock 精准加锁范围推导法则（MySQL 8.0+/8.4）',
              items: [
                '**法则 1（基本单位）**：加锁的基本单位是 Next-Key Lock `(prev, curr]`，且只有**实际被索引扫描访问到的对象**才会加锁。',
                '**法则 2（唯一索引等值命中）**：在主键或唯一索引上做等值查询且命中记录时，Next-Key Lock 退化为 **Record Lock（纯行锁）**，不锁前后间隙。',
                '**法则 3（唯一索引等值未命中）**：等值查询不存在的值（如表中有 10、20，查 `id = 15`），向右找到第一个不满足的记录 20，Next-Key Lock `(10, 20]` 退化为 **Gap Lock `(10, 20)`**（不锁行 20 本身）。',
                '**法则 4（非唯一普通索引等值查询）**：向右遍历直到第一个不满足条件的值停止，该边界值上的 Next-Key Lock 退化为 **Gap Lock**；命中记录上保持 Next-Key Lock；若需回表则仅对命中的聚簇主键加 Record Lock。'
              ]
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'MySQL 8.4 LTS 实时透视行锁、间隙锁与锁等待阻塞链',
              content: `-- 查看当前实例所有持有的行锁 / 间隙锁 / 临键锁（MySQL 8.0+ 已废弃 information_schema.INNODB_LOCKS）
SELECT
  ENGINE_TRANSACTION_ID AS trx_id,
  OBJECT_NAME           AS tbl,
  INDEX_NAME            AS idx,
  LOCK_TYPE,
  LOCK_MODE,            -- 如 X,REC_NOT_GAP(行锁) / X,GAP(间隙锁) / X(临键锁) / X,GAP,INSERT_INTENTION
  LOCK_STATUS,          -- GRANTED 或 WAITING
  LOCK_DATA             -- 锁定的索引键值（supremum pseudo-record 表示正无穷上界）
FROM performance_schema.data_locks
WHERE OBJECT_SCHEMA = DATABASE();

-- 一键定位谁阻塞了谁（锁等待拓扑）
SELECT
  r.trx_id              AS waiting_trx_id,
  r.trx_mysql_thread_id AS waiting_thread,
  LEFT(r.trx_query, 80) AS waiting_sql,
  b.trx_id              AS blocking_trx_id,
  b.trx_mysql_thread_id AS blocking_thread,
  LEFT(b.trx_query, 80) AS blocking_sql
FROM performance_schema.data_lock_waits w
JOIN information_schema.INNODB_TRX b ON b.trx_id = w.BLOCKING_ENGINE_TRANSACTION_ID
JOIN information_schema.INNODB_TRX r ON r.trx_id = w.REQUESTING_ENGINE_TRANSACTION_ID;`
            }
          ]
        },
        {
          id: 'sec-19-4',
          heading: '四、企业级死锁解剖实战与大厂将 RR 切为 RC 的深层逻辑',
          blocks: [
            {
              type: 'text',
              content: '线上最让人困惑的莫过于 **「Gap Lock + Insert Intention Lock 幽灵死锁」**——两笔业务明明操作的是完全不同的订单号，甚至目标行根本不存在，却在高并发下疯狂死锁！典型场景是**幂等写入前的先删后插**（`DELETE FROM t WHERE biz_id = ?; INSERT INTO t ...`）或并发 **`INSERT ... ON DUPLICATE KEY UPDATE`**。'
            },
            {
              type: 'diagram',
              title: '图 19-2：经典线上死锁时序解剖（Gap Lock 兼容 + Insert Intention 互斥）',
              content: `表 t_item 现有唯一索引记录: id = 10, 20  (RR 隔离级别)

  时刻      事务 T1 (处理不存在的 id=15)                 事务 T2 (处理不存在的 id=16)
  ─────  ──────────────────────────────────────      ──────────────────────────────────────
   t1    BEGIN;
         DELETE FROM t_item WHERE id = 15;
         ▶ 未命中，获取 Gap Lock: (10, 20) [GRANTED]
   t2                                                BEGIN;
                                                     DELETE FROM t_item WHERE id = 16;
                                                     ▶ Gap Lock 互不冲突! T2 也拿到 (10, 20) [GRANTED]
   t3    INSERT INTO t_item(id) VALUES (15);
         ▶ 申请 (10, 20) 上的 Insert Intention Lock
         ▶ 被 T2 的 Gap Lock 阻塞！进入 [WAITING]
   t4                                                INSERT INTO t_item(id) VALUES (16);
                                                     ▶ 申请 (10, 20) 上的 Insert Intention Lock
                                                     ▶ 被 T1 的 Gap Lock 阻塞！成环触发 DEADLOCK!
   t5    InnoDB 死锁检测秒级介入，回滚 Undo 较小的事务 → 抛出 Error 1213 (40001) Deadlock!`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 为什么阿里、字节、美团等一线大厂普遍将 MySQL 默认隔离级别由 RR 改为 RC？',
              content: '将 `transaction_isolation = READ-COMMITTED` 搭配 `binlog_format = ROW` 是国内互联网大厂的黄金标准配置，背后有四大硬核工程收益：\n1. **彻底消除普通间隙锁与临键锁**：RC 级别下除极少数外键与唯一键冲突校验外不再加 Gap Lock，**并发写吞吐暴涨，上述“幽灵死锁”直接清零**；\n2. **半一致性读（Semi-Consistent Read）**：RC 下执行无索引或非精准 `UPDATE` 时，InnoDB 会先读最新提交版本判断 `WHERE` 条件，若不匹配**立刻释放该行锁**，而不是像 RR 那样一路锁到事务结束；\n3. **历史包袱已彻底消失**：MySQL 早期默认 RR 是为了迁就 `STATEMENT` 格式 Binlog 防止主从不一致；全面切换为 `ROW` 格式后，RC 具备 **100% 复制安全性**；\n4. **缩短 Undo 留存窗口**：RC 的 ReadView 随每条语句结束即销毁，Undo Log 更早被 Purge 回收，大幅缓解 History List Length 膨胀。'
            },
            {
              type: 'list',
              ordered: false,
              title: '生产级死锁预防与排查五步规范',
              items: [
                '**排查现场第一命令**：执行 `SHOW ENGINE INNODB STATUS\\G` 查看 `LATEST DETECTED DEADLOCK` 段落，重点核对两个事务各自 `HOLDS THE LOCK(S)` 与 `WAITING FOR THIS LOCK TO BE GRANTED` 的 `lock_mode` 和索引名；生产建议开启 `innodb_print_all_deadlocks = ON` 将全部死锁记入错误日志。',
                '**固定多行加锁顺序**：批量更新账户余额（如 A 转账给 B、B 同时转账给 A）时，代码强制按 `account_id ASC` 排序后再加锁，从根源打破循环等待。',
                '**严禁大事务与外部 RPC 嵌套**：绝不要在 `@Transactional` 数据库事务内部调用 HTTP/RPC 接口，锁持有时间越长死锁概率呈平方级上升。',
                '**精准索引防锁膨胀**：确保所有 `UPDATE/DELETE` 走高区分度索引，杜绝全表扫锁死整表。',
                '**评估切换 RC + ROW**：除极少数强依赖「事务内多次汇总报表读完全冻结」的财务对账库外，高并发 OLTP 业务优先选用 `READ-COMMITTED` + `binlog_format=ROW`。'
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '开启 `innodb_deadlock_detect = ON`（默认）在热点行秒杀场景下有什么隐患？如何解决？',
                  a: '死锁检测的时间复杂度约为 **O(N)**（遍历等待图），当 1000 个并发线程同时抢扣同一件热门商品库存的同一行锁时，每个新来的线程都要扫一遍其余 999 个线程是否成环，产生 `1000 × 1000 = 100 万` 量级的无谓 CPU 空转，瞬间打满 CPU 但 TPS 掉到个位数！生产方案：热点行拆分（把 1 行库存拆成 10 行分桶库存）、应用层 Redis 预扣减削峰，或在业务可控前提下借助阿里内核/队列排队机制限制同热点行并发度。'
                },
                {
                  q: '在 RC 隔离级别下执行并发 `UPDATE t SET stock = stock - 1 WHERE id = 1 AND stock >= 1` 会超卖吗？',
                  a: '**绝对不会超卖！** 因为 `UPDATE` 属于**当前读**而非快照读，在 RC 和 RR 下都会对该主键记录加 **X 排他行锁** 并读取最新已提交的 `stock` 值，多个并发扣减会被严格串行化执行，且 `stock >= 1` 在持锁后校验，通过影响行数 `affected_rows == 1` 即可原子防超卖！切忌在事务中先普通 `SELECT stock` 到 Java 内存算完再 `UPDATE SET stock = newStock`（Lost Update 覆盖写必超卖）。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 20: EXPLAIN Tuning, Deep Pagination, Hash Join & Online DDL
    // =========================================================================
    {
      id: 'mysql-explain-tuning',
      title: '20. EXPLAIN 执行计划深度解读与亿级慢 SQL 优化',
      difficulty: '高级',
      readTime: '32 分钟',
      summary: '精通 EXPLAIN 与 MySQL 8.4 EXPLAIN ANALYZE 真实耗时剖析，攻克亿级深度分页、Hash Join 内存调优与超大表 Online DDL / gh-ost 无损变更。',
      tags: ['EXPLAIN ANALYZE', '深度分页', '延迟关联', 'Hash Join', 'filesort', 'Online DDL', 'gh-ost'],
      books: ['《高性能MySQL (第4版)》Ch.8', '《MySQL实战45讲》第16/34/35讲', '《MySQL技术内幕：InnoDB存储引擎 (第2版)》Ch.5'],
      enterpriseContext: '运营后台翻到第 50,000 页导出订单，一条 `LIMIT 1000000, 20` 瞬间拖垮从库；两张千万级大表关联跑出分钟级延迟；DBA 给 300GB 核心账务表加一个字段，竟然因为 MDL 锁把整个商城阻塞宕机 5 分钟——这些高频线上事故，正是高级后端工程师与架构师的分水岭。',
      sections: [
        {
          id: 'sec-20-1',
          heading: '一、EXPLAIN 与 MySQL 8.4 EXPLAIN ANALYZE 深度实战',
          blocks: [
            {
              type: 'text',
              content: '优化慢 SQL 的第一步绝不是瞎猜加索引，而是用 **`EXPLAIN`** 看懂优化器的预估执行路径，并在测试/只读库上用 MySQL 8.0.18+/8.4 利器 **`EXPLAIN ANALYZE`** 真正执行并打印每一层算子的**真实耗时（actual time）、真实扫描行数（rows）与循环次数（loops）**，一举揪出统计信息失真导致的烂计划。'
            },
            {
              type: 'table',
              title: '表 20-1：EXPLAIN `type` 访问类型性能光谱（由神级到灾难）',
              headers: ['type 值', '含义', '生产评级与优化指导'],
              rows: [
                ['system / const', '主键或唯一索引等值常量查询，最多命中 1 行', '🟢 极致最优（常数级）'],
                ['eq_ref', 'JOIN 中被驱动表通过主键或非空唯一索引关联，每行仅匹配 1 行', '🟢 关联查询最优级别'],
                ['ref', '普通非唯一二级索引或联合索引最左前缀等值匹配', '🟢 生产核心业务常规目标'],
                ['range', '索引范围扫描（`BETWEEN`、`>`、`<`、`IN`、右模糊 `LIKE \'abc%\'`）', '🟡 生产可接受下限（需严控范围跨度）'],
                ['index', 'Full Index Scan：扫描整棵二级索引树（未过滤前缀）', '🟠 需警惕！虽比全表小，但千万级表依然很慢'],
                ['ALL', 'Full Table Scan：全表扫描整棵聚簇索引树', '🔴 致命红牌！核心业务表严禁出现（除极小配置表外）']
              ]
            },
            {
              type: 'text',
              content: '读懂 **`key_len`** 能让你一眼识破联合索引到底用到了第几列！计算铁律（以 `utf8mb4` 编码、单字符占 **4 字节** 为例）：\n\n- **定长类型**：`TINYINT` = 1B，`INT` = 4B，`BIGINT` = 8B，`DATETIME` = 5B（5.6.4+），`CHAR(n)` = `4 * n`。\n- **变长类型**：`VARCHAR(n)` = `4 * n + 2`（额外 2 字节存储变长长度）。\n- **可空标记**：若字段允许 `NULL`，额外 **`+ 1 字节`**（这也是企业规范提倡 `NOT NULL` 的底层原因之一）。\n\n例如联合索引 `(code VARCHAR(20) NULL, status INT NOT NULL)`，若 `EXPLAIN` 显示 `key_len = 83`（`20*4 + 2 + 1 = 83`），说明只用到了 `code`；若显示 `key_len = 87`（`83 + 4`），说明两列全部命中！'
            },
            {
              type: 'table',
              title: '表 20-2：EXPLAIN `Extra` 核心信号旗速查表',
              headers: ['Extra 标志', '底层含义', '性能信号'],
              rows: [
                ['Using index', '触发**覆盖索引**，无需回表查聚簇索引', '🟢 极致理想'],
                ['Using index condition', '触发 **ICP 索引下推**，在引擎层过滤非前缀索引列减少回表', '🟢 良好优化'],
                ['Backward index scan', 'MySQL 8.0+/8.4 反向扫描 B+树完成 `ORDER BY DESC`', '🟢 避免 filesort'],
                ['Using where', 'Server 层对引擎返回行进行了二次过滤（未完全靠索引过滤）', '🟡 结合 `rows` 与 `filtered` 评估回表量'],
                ['Using filesort', '无法利用索引顺序排序，在 `sort_buffer` 内存或磁盘临时文件重排', '🟠 大结果集高危，优先调整联合索引消排序'],
                ['Using temporary', '需建立内存或磁盘临时表处理 `GROUP BY`/`DISTINCT`/`UNION`', '🔴 高危瓶颈，需优化索引避免临时表'],
                ['Using join buffer (hash join)', 'MySQL 8.4 无索引等值 JOIN 自动启用 **Hash Join**', '🟡 优于历史 BNL，但大表仍应优先建索引走 INLJ']
              ]
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'MySQL 8.4 EXPLAIN ANALYZE 真实输出剖析（对比预估与真实开销）',
              content: `-- EXPLAIN ANALYZE 会实际执行 SQL（慎用于写操作或超大表），精确暴露真实瓶颈算子
EXPLAIN ANALYZE
SELECT o.id, o.user_id, o.amount_cent
FROM t_order o
WHERE o.user_id = 10086 AND o.status = 1
ORDER BY o.created_at DESC
LIMIT 20;

/* MySQL 8.4 真实执行树输出示例：
-> Limit: 20 row(s)  (cost=12.4 rows=20) (actual time=0.085..0.112 rows=20 loops=1)
    -> Index lookup on o using idx_user_status_created (user_id=10086, status=1) (reverse)
       (cost=12.4 rows=185) (actual time=0.083..0.108 rows=20 loops=1)
*/
-- 关键解读:
-- 1. (reverse) 表示利用联合索引尾部 created_at 反向扫描，彻底消除 filesort！
-- 2. actual time=0.083..0.108 (单位毫秒): 首个元组 0.083ms，取满 20 行即提前终止，耗时仅 0.112ms！`
            },
            {
              type: 'lab-link',
              labId: 'btree-explain',
              title: '打开交互实验室：EXPLAIN 执行计划与深度分页性能对比沙箱',
              desc: '实时切换索引组合，直观对比 `ALL / ref / range / Using index / Using filesort` 下的扫描页数与查询耗时变化。'
            }
          ]
        },
        {
          id: 'sec-20-2',
          heading: '二、亿级表深度分页 (LIMIT 1000000, 20) 终极治理方案',
          blocks: [
            {
              type: 'text',
              content: '为什么 `SELECT * FROM t_order WHERE status = 1 ORDER BY created_at DESC LIMIT 1000000, 20` 在千万级表上需要耗时 **5~15 秒**？\n\n原因极为残酷：MySQL 根本无法直接“跳到”第 100 万行！它必须先通过二级索引扫出 1,000,020 条记录，**疯狂执行 1,000,020 次随机回表**取出完整行数据，然后把前 1,000,000 行全部扔进垃圾桶，只返回最后 20 行！下面给出生产环境三大根治方案：'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '深度分页治理三板斧：延迟关联 (Deferred Join) 与 游标分页 (Keyset Pagination)',
              content: `-- ❌ 反面教材：百万次无效回表，实测 1000 万行表耗时 ~6.8 秒
SELECT id, user_id, order_no, amount_cent, remark, created_at
FROM t_order
WHERE status = 1
ORDER BY created_at DESC, id DESC
LIMIT 1000000, 20;

-- ✅ 方案 1：延迟关联 (Deferred Join) — 适合运营后台必须支持“跳转任意第 N 页”的场景
-- 原理：内层子查询走覆盖索引 (status, created_at, id) 零回表扫出目标 20 个主键 ID，外层仅回表 20 次！
-- 实测 1000 万行表耗时从 6.8 秒降至 ~0.18 秒（提速 ~37 倍）
SELECT t.id, t.user_id, t.order_no, t.amount_cent, t.remark, t.created_at
FROM t_order t
INNER JOIN (
  SELECT id
  FROM t_order
  WHERE status = 1
  ORDER BY created_at DESC, id DESC
  LIMIT 1000000, 20
) sub ON t.id = sub.id
ORDER BY t.created_at DESC, t.id DESC;

-- 🚀 方案 2：游标/书签分页 (Keyset / Seek Pagination) — App 瀑布流/无限滚动/批量导出终极方案
-- 原理：携带上一页最后一条记录的 (last_created_at, last_id)，走 B+树范围精确定位，彻底消灭 OFFSET！
-- 实测无论翻到第 10 页还是第 500,000 页，恒定 O(log N)，耗时稳定 < 2 毫秒！
SELECT id, user_id, order_no, amount_cent, remark, created_at
FROM t_order
WHERE status = 1
  AND (created_at, id) < ('2025-05-01 12:30:00', 88991024)
ORDER BY created_at DESC, id DESC
LIMIT 20;`
            },
            {
              type: 'table',
              title: '表 20-3：千万级表深度分页方案工程权衡对比',
              headers: ['优化方案', '百万偏移耗时', '是否支持任意跳页', '最佳业务场景'],
              rows: [
                ['原始 OFFSET 回表', '5s ~ 15s (灾难)', '支持', '❌ 生产严禁超过 100 页'],
                ['延迟关联 (Deferred Join)', '150ms ~ 400ms', '支持', '运营管理后台有限深度跳页（配合上限如最多允许查前 500 页）'],
                ['游标分页 (Keyset Seek)', '< 2ms (恒定)', '仅支持上一页/下一页', 'C 端 Feed 流、订单无限滚动、数据迁移/离线导出任务首选'],
                ['产品约束 + ES 检索', '< 50ms', '支持深搜但限窗', 'Google/淘宝策略：禁止跳转超 100 页，引导加筛选条件或走 ES `search_after`']
              ]
            }
          ]
        },
        {
          id: 'sec-20-3',
          heading: '三、JOIN 执行引擎演进（INLJ / Hash Join / BKA）与排序内存调优',
          blocks: [
            {
              type: 'text',
              content: '多表关联的核心法则是 **「小结果集驱动大表」**（注意不是按表总行数，而是按 `WHERE` 条件过滤后的**有效驱动行数**！）。MySQL 8.4 LTS 提供了两种主流 JOIN 引擎：\n\n1. **INLJ（Index Nested-Loop Join，索引嵌套循环）**：被驱动表的关联列**有索引**时触发。遍历驱动表每一行（`N` 行），拿着关联键去被驱动表 B+树做一次 O(log M) 索引查找，总复杂度 `O(N · log M)`。因此驱动表 `N` 越小、被驱动表有索引，性能越逆天。\n2. **Hash Join（MySQL 8.0.18+ 引入，8.0.20 彻底取代低效的 BNL）**：当被驱动表关联列**无索引**且为等值关联时触发。优化器将较小的输入集（Build Table）在 `join_buffer_size` 内存中构建哈希表，再流式扫描大表（Probe Table）做 O(1) 哈希探测；若内存不足，自动切分分区溢写临时磁盘文件（Grace Hash Join），复杂度从老版本 BNL 的 `O(N × M)` 骤降至 `O(N + M)`！'
            },
            {
              type: 'diagram',
              title: '图 20-1：INLJ 索引嵌套循环 vs MySQL 8.4 Hash Join 执行模型对比',
              content: `[模型 A: INLJ - 被驱动表有索引]            [模型 B: MySQL 8.4 Hash Join - 无索引等值]
  小驱动表 (1000行)                          Build 端 (小结果集)
     │ 每取 1 行                                │ 一次性扫入内存 (join_buffer_size)
     ▼                                          ▼
  B+树精准查找大表 (O(log M))                 构建内存 Hash Table (超限溢写磁盘分片)
  总计 1000 次索引定位 → 毫秒级！               ▲
                                                │ Probe 端 (大表) 顺序流式探测 O(1)
                                            复杂度 O(N + M), 碾压历史 O(N×M) BNL！`
            },
            {
              type: 'callout',
              variant: 'info',
              title: '📘 `Using filesort` 底层双路排序 vs 全字段排序',
              content: '当必须触发 `filesort` 时，MySQL 根据返回行总宽度与 `max_length_for_sort_data`（默认 4096 字节）自动抉择：\n- **全字段排序（单路）**：把 `SELECT` 所需全部列连同排序键一并装入 `sort_buffer_size`（默认 256KB，可会话级适度调大），内存排完直接返回，免二次回表。\n- **Rowid 排序（双路）**：若查询列过多（如滥用 `SELECT *` 含大文本 `TEXT`），单行超限，排序缓存里只能装「排序键 + 主键 ID」，排完还要再按主键随机回表一次，且内存装不下时还会拆分多个临时文件做**磁盘外部归并排序（External Merge Sort）**！**拒绝 `SELECT *` 不仅省带宽，更能直接避免退化为磁盘双路排序！**'
            }
          ]
        },
        {
          id: 'sec-20-4',
          heading: '四、亿级大表 Online DDL：INSTANT / INPLACE 与 gh-ost / pt-osc 选型',
          blocks: [
            {
              type: 'text',
              content: '对一张 200GB 的核心交易表加字段或改索引，如果直接执行普通 DDL，极易引发灾难性的 **MDL（Metadata Lock，元数据锁）雪崩**——哪怕 DDL 本身支持 Online，开始和结束瞬间的 MDL 写锁也会被一个 10 秒的慢查询堵住，而排在 DDL 后的**全部普通 `SELECT/UPDATE` 都会被级联堵死**，3 秒内耗光应用连接池导致全站雪崩！'
            },
            {
              type: 'table',
              title: '表 20-4：MySQL 8.4 LTS 原生 DDL 算法演进与适用边界',
              headers: ['DDL 算法', '核心机制', 'MySQL 8.4 支持的典型操作', '线上风险'],
              rows: [
                ['INSTANT (秒级神技)', '仅修改数据字典元数据，不触碰任何数据页；8.0.29+ 引入 **Row Versions**（最多支持 64 次版本变更）', '表任意位置 `ADD COLUMN` / `DROP COLUMN`、改列默认值、增改 ENUM 末尾项', '极低（毫秒完成），但仍需防范长查询阻塞 MDL；满 64 版本后需重建表'],
                ['INPLACE (在线重建/不拷贝)', '在 InnoDB 引擎内部完成，期间写入变更记入 `innodb_online_alter_log_max_size` Row Log，不阻断常规 DML', '新建/删除二级索引、`VARCHAR` 在 255 边界内扩容、改列名', '中等！大表耗时长、引发**剧烈磁盘 I/O 与从库大延迟**，无法中途暂停限流'],
                ['COPY (锁表拷贝)', 'Server 层创建临时新表并逐行拷贝，期间**严禁写操作**（仅允许读）', '修改字段数据类型（如 `INT -> BIGINT`）、改字符集、改主键', '🔴 极高！大表严禁直接执行原生态 COPY DDL']
              ]
            },
            {
              type: 'table',
              title: '表 20-5：大表无锁变更工具 `gh-ost` vs `pt-online-schema-change` 选型',
              headers: ['维度', 'pt-online-schema-change (Percona)', 'gh-ost (GitHub, 现代大厂首选)'],
              rows: [
                ['增量捕获原理', '在原表建 3 个 **Trigger（触发器）** 同步增量到影子表', '无触发器！伪装成从库异步解析 **ROW Binlog** 回放到影子表'],
                ['对主库写性能影响', '高！每笔 DML 同步执行触发器，高并发写易死锁与抖动', '极低！写操作与增量同步完全解耦，零触发器开销'],
                ['可观测与动态限流', '支持基础 load 阈值，难以实时动态暂停/调速', '支持 Unix Socket 交互热指令：**随时暂停、动态调 chunk 速率、按从库延迟自动限流**'],
                ['原子切换 (Cut-over)', '最后瞬间 `RENAME TABLE`', '独创两步原子锁校验算法，支持先在从库演练试跑验证无误再切主库']
              ]
            },
            {
              type: 'code',
              lang: 'bash',
              title: '生产级安全 DDL：先试 INSTANT，需重建大表走 gh-ost 限流变更',
              content: `# 1. MySQL 8.4 加/删列：显式声明 ALGORITHM=INSTANT，若不支持立即报错退出而非偷偷锁表！
mysql -e "ALTER TABLE t_order ADD COLUMN channel_code VARCHAR(32) NOT NULL DEFAULT '' COMMENT '渠道码', ALGORITHM=INSTANT;"

# 2. 需要修改列类型或全表重建 200GB 大表：使用 gh-ost 在线无锁、从库延迟感知限流变更
gh-ost \\
  --host=10.0.1.10 --port=3306 --user=dba_ddl --password='***' \\
  --database=mall_trade --table=t_order \\
  --alter="MODIFY COLUMN amount_cent BIGINT UNSIGNED NOT NULL DEFAULT 0" \\
  --chunk-size=1000 \\
  --max-load="Threads_running=40" \\
  --critical-load="Threads_running=80" \\
  --max-lag-millis=1500 \\
  --throttle-control-replicas="10.0.1.11:3306,10.0.1.12:3306" \\
  --cut-over=atomic \\
  --exact-rowcount \\
  --execute`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么明明执行的是 `ALGORITHM=INSTANT` 毫秒级加字段，有时还是会把生产库打挂？',
                  a: '根因在于 **MDL（Metadata Lock）排他锁队列阻塞**！即使 INSTANT 只需 1 毫秒，获取 MDL 写锁前也必须等待当前正在该表上运行的任何未提交事务（哪怕只是一个 60 秒的只读报表查询）结束；更致命的是，一旦 DDL 进入 MDL 等待队列，**后续所有新来的普通 `SELECT` 申请 MDL 读锁都会被排在 DDL 后面堵死**！规范做法：DDL 前先查 `INNODB_TRX` 确保无长事务，并设置 `SET SESSION lock_wait_timeout = 3;`（3 秒拿不到 MDL 立即放弃重试，绝不拖垮业务！）。'
                },
                {
                  q: '为什么说 `IN (10000 个元素)` 在线上可能导致性能雪崩，而小集合 `IN` 没问题？',
                  a: '当 `IN` 列表超过 **`eq_range_index_dive_limit`**（MySQL 8.4 默认 200）时，优化器为节省索引探测开销，会放弃精准的 **Index Dive** 而改用粗略的索引统计估算（Index Statistics），极易误判选择全表扫描或选错索引！此外超大 `IN` 还会暴涨 SQL 解析内存与执行计划编译耗时。企业规范：单次 `IN` 元素个数控制在 **200~500 以内**，超大批量关联改为分批查询或写入临时表 `JOIN`。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 21: Replication, High Availability & Sharding Evolution
    // =========================================================================
    {
      id: 'mysql-ha-sharding',
      title: '21. MySQL 主从复制、高可用与分库分表架构演进',
      difficulty: '专家',
      readTime: '34 分钟',
      summary: '掌握 MySQL 8.4 GTID/WRITESET 并行复制、半同步与 MGR 选型，攻克主从延迟四大方案、分库分表评估标尺、订单基因法与 CDC 异构多维检索。',
      tags: ['主从复制', 'GTID', 'MGR', '主从延迟', '分库分表', '基因法', 'CDC', 'Elasticsearch'],
      books: ['《高性能MySQL (第4版)》Ch.9', '《MySQL实战45讲》第24-28讲', '《数据密集型应用系统设计 (DDIA)》Ch.5-Ch.6'],
      enterpriseContext: '用户刚支付完订单跳转详情页却提示“订单不存在”（读写分离主从延迟）；业务高速增长导致订单表突破 2 亿行，既要按 `user_id` 查个人订单，又要按 `order_id` 精准查单，还要满足商家后台 10 多个条件任意组合分页导出——本章构建从单机高可用到亿级分库分表的完整架构蓝图。',
      sections: [
        {
          id: 'sec-21-1',
          heading: '一、MySQL 8.4 主从复制内核、GTID 与高可用架构选型',
          blocks: [
            {
              type: 'text',
              content: 'MySQL 主从复制依托经典的 **「三线程 + 两日志」** 异步管道运转（注意：**MySQL 8.4 LTS 已彻底移除历史 `MASTER/SLAVE` 命令语法**，全面统一为 **`SOURCE / REPLICA`** 标准术语）：\n\n1. **Source 端 `Binlog Dump` 线程**：监听新落盘的 Binlog 事件并实时推送给从库。\n2. **Replica 端 `IO (Receiver)` 线程**：接收 Binlog 事件并顺序写入本地 **Relay Log（中继日志）**。\n3. **Replica 端 `SQL Coordinator + Applier Workers` 并行回放**：MySQL 8.0+/8.4 默认开启基于 **WRITESET** 的多线程并行复制（`replica_parallel_workers = 4~16`），通过计算每行变更主键/唯一键的哈希集合，只要两个事务修改的是**互不冲突的不同行**，即便在主库上前后提交也能在从库**高度并行回放**，彻底终结了早期单线程 SQL 回放导致延迟居高不下的时代！'
            },
            {
              type: 'diagram',
              title: '图 21-1：MySQL 8.4 GTID + WRITESET 并行复制与无损半同步 (AFTER_SYNC) 流程',
              content: `  ┌─────────────────── Source (主库) ───────────────────┐
  │  客户端 Commit                                       │
  │    ① 写 Redo Prepare ─▶ ② 写 Binlog(含 GTID) fsync   │
  │    ③ Binlog Dump 线程推送 ───────────────────────────┼──────┐
  │    ⑤ 收到至少 1 个从库 ACK 后，InnoDB 提交对客户端可见 ◀┼───┐  │
  │       (AFTER_SYNC 无损半同步：主库宕机不丢已确认事务)   │   │  │
  └─────────────────────────────────────────────────────┘   │  │
                                                    返回 ACK │  │ 网络传输
  ┌─────────────────── Replica (从库) ──────────────────┐   │  │
  │    ④ Receiver 线程写入 Relay Log 并 fsync ──────────┼───┘  │
  │    ⑥ Coordinator 基于 WRITESET 冲突检测分发事务 ◀────┼──────┘
  │         ├──▶ Applier Worker 1 (并行回放行 A)         │
  │         ├──▶ Applier Worker 2 (并行回放行 B)         │
  │         └──▶ Applier Worker N (并行回放行 C)         │
  └─────────────────────────────────────────────────────┘`
            },
            {
              type: 'table',
              title: '表 21-1：MySQL 三大复制高可用模式深度横评',
              headers: ['复制模式', '一致性与 RPO', '写入延迟', '故障切换与企业适用场景'],
              rows: [
                ['异步复制 (Async)', '主库提交即返回；主库彻底宕机可能丢未同步事务 (RPO > 0)', '最低（零网络 RTT 阻塞）', '适合只读分析从库、跨地域容灾从库或允许极少丢失的非核心日志业务'],
                ['无损半同步 (Semi-Sync AFTER_SYNC)', '至少 1 个从库写入 Relay Log 返回 ACK 后主库才 Commit；**杜绝幻读与已确认数据丢失**', '中等（多 1 次局域网 RTT，通常 < 1ms；超时自动降级异步）', '互联网核心业务（电商、社交、内容）性价比最高主力架构；配合 **Orchestrator** 自动选主切换'],
                ['MGR 组复制 (InnoDB Cluster)', '基于 Paxos/XCom 协议多数派共识落盘，**强一致金融级 RPO = 0**，自动防脑裂', '较高（需多数派节点网络共识确认，单主模式优于多主）', '金融账务、支付清结算、政企强一致核心系统（配合 **MySQL Router** 实现零人工干预高可用）']
              ]
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'MySQL 8.4 LTS 现代 GTID 复制配置与状态巡检（新版 SOURCE/REPLICA 语法）',
              content: `-- 1. 从库启用基于 GTID 的自动定位复制（MySQL 8.4 已移除 CHANGE MASTER TO）
CHANGE REPLICATION SOURCE TO
  SOURCE_HOST = '10.0.1.10',
  SOURCE_PORT = 3306,
  SOURCE_USER = 'repl_user',
  SOURCE_PASSWORD = 'StrongPassword!84',
  SOURCE_AUTO_POSITION = 1,
  GET_SOURCE_PUBLIC_KEY = 1;

START REPLICA;

-- 2. 查看主库当前 Binlog 位点与 Executed_Gtid_Set（替代旧版 SHOW MASTER STATUS）
SHOW BINARY LOG STATUS\\G

-- 3. 查看从库并行复制状态与延迟秒数（替代旧版 SHOW SLAVE STATUS）
SHOW REPLICA STATUS\\G
-- 重点关注: Replica_IO_Running=Yes, Replica_SQL_Running=Yes,
--           Seconds_Behind_Source=0, Retrieved_Gtid_Set vs Executed_Gtid_Set`
            }
          ]
        },
        {
          id: 'sec-21-2',
          heading: '二、读写分离「主从延迟」的四大企业级解决方案',
          blocks: [
            {
              type: 'text',
              content: '引入读写分离后，最经典的线上 Bug 就是 **“写后立刻读不到（Read-Your-Own-Writes 违背）”**：例如用户刚提交订单或修改头像，写请求走主库，毫秒级跳转详情页的读请求被路由到延迟了 300ms 的从库，结果查出旧头像甚至报 404！企业架构中需按业务等级精准组合以下四大治理方案：'
            },
            {
              type: 'table',
              title: '表 21-2：主从延迟治理四大企业级方案选型对比',
              headers: ['方案', '核心实现机制', '优点与代价', '典型适用场景'],
              rows: [
                ['1. 核心链路强制路由主库', '代码层通过注解 `@MasterRoute` / MyBatis 拦截器或 SQL Hint `/*FORCE_MASTER*/` 指定走主库', '实现最简单、绝对零延迟；代价是增加主库读压力，需严控滥用', '支付结果核验、订单创建后即时查单、鉴权/风控状态校验'],
                ['2. Redis 短窗口黏性路由 (推荐)', '用户写库成功后，在 Redis 写入标记 `rw:sticky:{userId} = 1`（TTL 设为 2~3 秒，覆盖常规主从延迟）；该用户 3 秒内读请求自动路由主库，过期回归从库', '只把刚写入的极少数热用户短暂导流主库，**99% 流量仍走从库**，主库压力极小', '用户修改资料、发帖后即时回显、个人订单中心等大多数 C 端交互场景'],
                ['3. Wait-for-GTID 同步等待', '主库写完返回本事务 `GTID`；从库查询前执行 `SELECT WAIT_FOR_EXECUTED_GTID_SET(gtid, 1)`，等待从库追平再查，超时降级查主库', '读从库也能获得强因果一致性，且精准按事务等待不盲目 `sleep`', '分布式中台需要严密因果一致且读吞吐极高的微服务'],
                ['4. 业务架构规避 / 缓存兜底', '创建接口直接返回新实体供前端渲染；或写库后同步更新 Redis 读缓存，读流量直打缓存', '彻底解耦从库延迟，吞吐最高', '商品发布、配置更新、高频读详情页']
              ]
            }
          ]
        },
        {
          id: 'sec-21-3',
          heading: '三、什么时候「不要」分库分表？架构演进判断标尺与分片键设计',
          blocks: [
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 首席架构师忠告：严防「过度设计型分库分表」！',
              content: '分库分表一旦落地，会永久引入**分布式事务、跨片 JOIN 失效、全局排序分页困难、扩容再平衡极其痛苦**等沉重技术债！在动刀水平分库分表前，请按顺序穷尽以下 5 道零侵入防线：\n1. **SQL 与索引治理**：90% 的“千万级表慢”靠覆盖索引、游标分页就能治好；\n2. **冷热数据分离与历史归档**：交易表只保留最近 6~12 个月在线订单，历史冷数据按月归档到历史库/对象存储/ClickHouse；\n3. **垂直拆分（表瘦身）**：把 `order_detail_json`、`snapshot_html` 等大字段拆成独立扩展表，让主订单单行缩至 200 字节，3 层 B+树容量瞬间翻 5 倍；\n4. **硬件垂直升级 + 读写分离 + Redis 抗读**：现代 NVMe SSD + 128GB RAM 轻松撑住单表 5000 万~1 亿行与数万 QPS；\n5. **评估分布式 NewSQL**：若业务天生海量写入且团队运维能力允许，直接评估 **TiDB / OceanBase / PolarDB-X** 替代手工分库分表。\n\n✅ **真正触发水平分库分表的硬阈值**：单表数据量持续突破 **5,000 万~1 亿行** 或单表体积 **> 50GB~100GB**（B+树逼近 4 层、DDL 与备份彻底失控），或单机主库**写入 TPS / 磁盘 IOPS 触及物理天花板**。'
            },
            {
              type: 'list',
              ordered: false,
              title: '水平分片策略与平滑扩容设计要点',
              items: [
                '**Range 范围分片（按时间/ID段）**：扩容零数据迁移，但存在致命**写热点**（所有新订单全打在最新分片上），仅适合日志/流水归档场景。',
                '**Hash 取模分片（推荐：2 的幂次方翻倍扩容）**：数据与写流量绝对均匀。规划初期采用 **「成倍扩容」** 策略（如起步 4 库 × 16 表 = 64 逻辑分片，物理上先部署在 2 台机器，未来单机扛不住时直接通过主从复制平滑一拆二成 4 台、8 台，无需重算哈希全量洗数据！）。',
                '**分片键（Sharding Key）黄金准则**：必须具备**高基数、均匀分布、永不变更**三大属性，并覆盖 **80% 以上核心高并发查询入口**（如电商订单选 `user_id`，SaaS 系统选 `tenant_id`）。'
              ]
            }
          ]
        },
        {
          id: 'sec-21-4',
          heading: '四、订单表「基因法 (Gene Method)」与跨分片异构多维检索 (ES / ClickHouse)',
          blocks: [
            {
              type: 'text',
              content: '电商分库分表有一个经典的 **双维路由死结**：订单表 `t_order` 拆成 64 张表，按 `user_id % 64` 路由后，C 端用户查“我的订单列表”可以 O(1) 直达单分片；但支付回调、客服与详情页往往只有 **`order_id`** 没有 `user_id`——难道要对 64 张表发起 **全分片广播（Scatter-Gather）** 吗？高并发下广播会把数据库连接池瞬间打穿！\n\n一线大厂的优雅解法叫做 **基因法（Gene Method）**：既然 `order_id` 是由发号器生成的 64 位雪花整数，只要在生成 `order_id` 时，**将 `user_id` 路由所需的低 `k` 位（基因位）直接嵌入 `order_id` 的最低 `k` 位**！\n\n假设总分片数 `N = 64 = 2⁶`（为了支撑未来平滑翻倍扩容至 1024 分片，生产通常直接预留 **10 位基因位** `user_id & 0x3FF`），由于 `order_id` 与 `user_id` 拥有完全相同的最低 10 个二进制位，数学上恒满足 **`(order_id % 64) == (user_id % 64)`**！无论按 `user_id` 还是按 `order_id` 查询，都能 O(1) 精准命中同一张物理表，零映射表存储、零跨分片广播！'
            },
            {
              type: 'diagram',
              title: '图 21-2：64 位雪花算法「基因法」order_id 位布局与双维 O(1) 路由',
              content: `  64 位分布式订单号 order_id 比特位精密排布 (预留 10 位基因，支持 16→64→256→1024 平滑扩容):
  ┌───┬───────────────────────────────┬──────────┬──────────┬──────────────────┐
  │ 0 │      41 bits 毫秒时间戳         │ 6b 机器ID │ 6b 序列号 │  10 bits 基因位   │
  │符号│      (可用 69 年)              │ (64节点)  │ (64/ms)  │ = user_id & 1023 │
  └───┴───────────────────────────────┴──────────┴──────────┴──────────────────┘
                                                                    ▲
                                                   直接拷贝 user_id 低 10 位二进制！

  ▶ 双维路由数学恒等式（当当前分片数 = 64 = 2^6 时）：
    • 按 user_id  路由：shard = user_id  & 63  ──┐
                                                 ├──▶ 100% 路由至同一分片！零广播！
    • 按 order_id 路由：shard = order_id & 63  ──┘`
            },
            {
              type: 'code',
              lang: 'java',
              title: '生产级基因法分布式订单号生成与双维分片路由核心代码',
              content: `public class OrderGeneRouter {
    // 预留 10 bit 基因位，支持未来分片数按 2 的幂次平滑扩容至最大 1024 分片
    private static final int GENE_BITS = 10;
    private static final long GENE_MASK = (1L << GENE_BITS) - 1; // 0x3FF (1023)

    /**
     * 将 Snowflake 高 54 位原始 ID 与 userId 低 10 位基因位拼装为 64 位 orderId
     */
    public static long generateOrderId(long snowflakePrefix54Bits, long userId) {
        long gene = userId & GENE_MASK;
        return (snowflakePrefix54Bits << GENE_BITS) | gene;
    }

    /**
     * 无论是 userId 还是 orderId，均可通过位运算 O(1) 路由至同一逻辑分片
     * @param shardingKey userId 或 orderId
     * @param totalShards 分片总数（必须是 2 的幂且 <= 1024，如 64）
     */
    public static int resolveShardIndex(long shardingKey, int totalShards) {
        if (Integer.bitCount(totalShards) != 1 || totalShards > (1 << GENE_BITS)) {
            throw new IllegalArgumentException("totalShards 必须是 <= 1024 的 2 的幂");
        }
        return (int) (shardingKey & (totalShards - 1));
    }
}`
            },
            {
              type: 'text',
              content: '基因法完美解决了 C 端 `user_id` 与 `order_id` 的双维点查，那**商家后台（按 `merchant_id` 查）、客服后台（按收货手机号 + 商品名 + 下单时间 + 订单状态任意组合分页）以及财务 BI 聚合报表**怎么办？\n\n千万不要在分库分表中间件（如 ShardingSphere）上硬扛 64 分片归并排序！企业级终极架构是 **CQRS（命令查询职责分离）+ Binlog 异构实时同步**：\n\n- **在线核心交易写库（MySQL 分库分表）**：只承接高并发、强一致的单分片写操作与精准点查（C 端主链路）。\n- **实时 CDC 流水线**：通过 **Canal / Debezium** 订阅各 MySQL 分片的 `ROW` Binlog，经由 **Kafka** 清洗宽表化后并行双写下游：\n  - **Elasticsearch**：承接运营/客服/商家后台的**任意多维组合条件检索与深度分页**（延迟 < 1 秒）；\n  - **ClickHouse / Apache Doris**：承接秒级千万行 **OLAP 聚合统计与经营大屏报表**。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '基因法嵌入 10 位基因后，单个并发热点大买家在同一毫秒下超过 64 单会不会冲突？如何调优？',
                  a: '极佳的工程追问！若将 Snowflake 原 12 位序列号压缩为 6 位（每毫秒每节点仅 64 个 ID），单节点吞吐会降至 6.4 万 TPS 且极端突发可能撞序列号。生产优化有两种做法：① 如果系统总分片规划上限为 64（6 位基因），可保留 **10 位序列号（1024/ms）+ 6 位机器位 + 6 位基因位**；② 若订单号用字符串（如 22 位定长数字串：`时间戳 + 节点序列 + 4位基因补零`），则完全不受 64 位整数比特数限制，单机轻松突破百万发号吞吐！'
                },
                {
                  q: '使用半同步复制时，为什么一定要选 `AFTER_SYNC`（MySQL 5.7.2+/8.4 默认）而不是老版本的 `AFTER_COMMIT`？',
                  a: '在老版本 `AFTER_COMMIT` 下，主库**先在 InnoDB 引擎提交事务**，再去等从库 ACK！这会引发致命的**幻读与数据倒退**：若主库提交后、等 ACK 期间，另一客户端立刻在主库读到了这笔已提交数据并触发发货，紧接着主库宕机且从库尚未收到该 Binlog，故障切换到新主库后，这笔已经发货的订单竟凭空消失了！而 **`AFTER_SYNC`（无损半同步）**先等从库将 Binlog 持久化到 Relay Log 返回 ACK，主库才执行 InnoDB 提交对外可见，彻底封死了这一致性漏洞。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],

  // ===========================================================================
  // 20 Deep Exercises (4 per chapter: single, multi, code, scenario)
  // ===========================================================================
  exercises: [
    // ---------------- Chapter 17: mysql-innodb-logs ----------------
    {
      id: 'ex-m5-01',
      chapterId: 'mysql-innodb-logs',
      type: 'single',
      difficulty: '中级',
      tags: ['Buffer Pool', 'LRU', '全表扫描'],
      source: '《MySQL技术内幕：InnoDB存储引擎》Ch.2 + 生产调优',
      question: '凌晨离线报表对 50GB 大表执行全表扫描时，InnoDB 依靠什么机制防止 Buffer Pool 中现有的高频核心热数据被冷数据大量挤出？',
      options: [
        '将全表扫描读入的数据页绕过 Buffer Pool，直接通过 Direct I/O 返回给客户端',
        '将 LRU 链表按 5:3 分为 Young 区和 Old 区（默认 37%），新加载页插入 Old 区头部，仅当停留超过 `innodb_old_blocks_time`（默认 1000ms）后再次被访问才晋升到 Young 区头部',
        '开启 Adaptive Hash Index（自适应哈希索引）锁定热数据页永不淘汰',
        '将全表扫描的页面优先放入 Change Buffer 中暂存，等待后台线程合并'
      ],
      answer: 1,
      hint: '回想 InnoDB 对标准 LRU 算法的改良：中点插入策略（Midpoint Insertion）以及时间窗口门槛。',
      explanation: 'InnoDB 采用中点插入 LRU 策略：新从磁盘加载的页进入占 37% 的 Old 区头部（`innodb_old_blocks_pct=37`）。全表扫描对同一冷页内的多行访问通常在几毫秒内完成且不再回访，无法满足停留超过 `innodb_old_blocks_time=1000ms` 后再次访问的晋升条件，因此很快从 Old 区尾部淘汰，有效保护了 Young 区的核心热数据。'
    },
    {
      id: 'ex-m5-02',
      chapterId: 'mysql-innodb-logs',
      type: 'multi',
      difficulty: '高级',
      tags: ['2PC', 'Doublewrite', 'Redo Log', 'MySQL 8.4'],
      source: '《MySQL实战45讲》第2/15讲 + MySQL 8.4 LTS 官方手册',
      question: '关于 InnoDB 崩溃恢复、两阶段提交（2PC）与 MySQL 8.4 LTS 日志特性，以下哪些说法是正确的？（多选）',
      options: [
        '事务提交时，若 Redo Log 已落盘处于 `PREPARE` 状态、Binlog 也已完整落盘，但在写 Redo `COMMIT` 标记前实例宕机，重启恢复时 InnoDB 会核对 XID 后自动提交该事务',
        'Doublewrite Buffer 的存在是为了防止 16KB 脏页刷入 `.ibd` 文件中途断电引发的 Partial Page Write（页写断裂），弥补 Redo Log 无法修复损坏基页的缺陷',
        '唯一索引的写入更新可以高效利用 Change Buffer 缓存，从而显著减少随机读盘 I/O',
        'MySQL 8.4 LTS 中，`innodb_redo_log_capacity` 支持在线动态调整 Redo 总容量，且 `innodb_change_buffering` 默认值已调整为 `none`'
      ],
      answer: [0, 1, 3],
      hint: '注意核查「唯一索引是否能用 Change Buffer」这一高频陷阱。',
      explanation: 'A 正确：2PC 恢复判断的核心是 Binlog 是否完整且匹配 XID，已落盘 Binlog 必须提交以防主从分歧；B 正确：Redo 是增量物理逻辑日志，必须依托完好基页重放，Doublewrite 保障基页不写断；C 错误：**唯一索引绝不能使用 Change Buffer**，因为必须将目标索引页读入内存校验唯一性约束；D 正确：这是 MySQL 8.4 LTS 两项非常关键的运维演进。'
    },
    {
      id: 'ex-m5-03',
      chapterId: 'mysql-innodb-logs',
      type: 'code',
      difficulty: '中级',
      tags: ['双一配置', 'Redo Log', 'Binlog', 'Crash-Safe'],
      source: '金融级 MySQL 生产规范',
      question: '某支付核心库要求最高级别的崩溃安全（宿主机突然掉电零丢数据，且主从强一致）。请补全以下 `my.cnf` 配置中缺失的两个“双一”核心参数赋值语句（写在一行内，用英文分号分隔）。',
      code: `[mysqld]
binlog_format = ROW
innodb_doublewrite = ON
# 请在下方填入确保 Redo Log 与 Binlog 每次事务提交均强制 fsync 落盘的两个核心参数：
____`,
      codeLang: 'bash',
      placeholder: 'innodb_flush_log_at_trx_commit = 1; sync_binlog = 1',
      acceptedAnswers: [
        'innodb_flush_log_at_trx_commit = 1; sync_binlog = 1',
        'innodb_flush_log_at_trx_commit=1; sync_binlog=1',
        'innodb_flush_log_at_trx_commit=1;sync_binlog=1',
        'sync_binlog = 1; innodb_flush_log_at_trx_commit = 1',
        'sync_binlog=1; innodb_flush_log_at_trx_commit=1',
        'sync_binlog=1;innodb_flush_log_at_trx_commit=1'
      ],
      solutionCode: `innodb_flush_log_at_trx_commit = 1
sync_binlog = 1`,
      hint: '回想生产环境常说的「双一配置」分别控制 Redo Log 和 Binlog 的刷盘策略。',
      explanation: '`innodb_flush_log_at_trx_commit = 1` 保证每次事务提交同步将 Redo Log `fsync()` 持久化到磁盘；`sync_binlog = 1` 保证每次事务提交同步将 Binlog `fsync()` 持久化到磁盘。两者配合内部两阶段提交与 Group Commit，是金融及核心交易系统防掉电丢数据的底线配置。'
    },
    {
      id: 'ex-m5-04',
      chapterId: 'mysql-innodb-logs',
      type: 'scenario',
      difficulty: '高级',
      tags: ['Undo Log', 'History List Length', '长事务排查'],
      source: '一线互联网生产故障复盘',
      question: '监控告警显示某核心 MySQL 8.4 实例的 `undo_001` 表空间在 6 小时内暴涨至 80GB，同时核心表普通 `SELECT` 耗时上涨 5 倍，但 QPS 并未明显增加。作为值班 DBA，以下哪些排查与处置动作是关键正确的？（勾选核心项）',
      checklist: [
        { text: '立即查询 `information_schema.INNODB_TRX` 与 `performance_schema.processlist`，排查是否存在长时间未提交的事务（包括只读长事务）', isKey: true },
        { text: '查询 `INNODB_METRICS` 中的 `trx_rseg_history_len`（History List Length），确认是否因长事务持有了极老的 ReadView 阻塞了 Purge 线程清理', isKey: true },
        { text: '确认阻塞源头的长事务（如挂起一整夜的 BI 导出或未关闭的客户端会话）并安全 `KILL` 后，观察 Purge 追平与 `innodb_undo_log_truncate` 自动截断回收空间', isKey: true },
        { text: '将 `innodb_flush_log_at_trx_commit` 临时改为 0 即可立刻释放 80GB 的 Undo 表空间', isKey: false },
        { text: '直接用操作系统 `rm -rf undo_001` 删除磁盘文件后再重启 MySQL 释放空间', isKey: false }
      ],
      hint: '思考 Undo 表空间无法回收且伴随快照读变慢的唯一元凶是什么，切勿破坏磁盘表空间文件。',
      explanation: '长事务持有极老的 ReadView 会阻断 InnoDB 后台 Purge 线程回收后续产生的所有历史版本，导致 Undo 表空间暴涨（History List Length 激增）且普通 `SELECT` 必须回溯超长版本链而急剧变慢。正确做法是定位并终止异常长事务让 Purge 追平回收；修改 Redo 刷盘参数与 Undo 清理无关，而手动 `rm` Undo 文件会直接毁掉整个数据库实例！'
    },

    // ---------------- Chapter 18: mysql-btree-indexing ----------------
    {
      id: 'ex-m5-05',
      chapterId: 'mysql-btree-indexing',
      type: 'single',
      difficulty: '高级',
      tags: ['联合索引', '最左前缀', 'ICP', '覆盖索引'],
      source: '《MySQL实战45讲》第5讲 + 大厂高频面试',
      question: '表 `t_order` 主键为 `id`，建有联合索引 `idx_u_s_c (user_id, status, created_at)`，另有非索引列 `remark`。在 MySQL 8.4 默认配置下，执行 `SELECT id, remark FROM t_order WHERE user_id = 100 AND status > 1 AND created_at = \'2025-05-01 00:00:00\'` 时，下列说法最准确的是？',
      options: [
        '触发覆盖索引（`Using index`），完全不需要回表查询聚簇索引',
        '`user_id` 和 `status` 用于 B+树索引定位，因 `status > 1` 是范围查询截断了有序性，`created_at` 无法用于树搜索定界，但会触发 **ICP（Using index condition）** 在引擎层过滤 `created_at` 以大幅减少回表次数',
        '因 `status > 1` 破坏了最左前缀，整条 SQL 索引完全失效退化为全表扫描（`type = ALL`）',
        '`user_id`、`status`、`created_at` 三列全部完整用于 B+树精准范围定界，`Extra` 为 `NULL`'
      ],
      answer: 1,
      hint: '注意 SQL 查询了非索引列 `remark`（必然需要回表），同时 `status > 1` 截断了 `created_at` 的树搜索，但 `created_at` 仍在联合索引内！',
      explanation: '查询包含非索引列 `remark` 故不能覆盖索引（排除 A）；`user_id = 100` 和 `status > 1` 都能走联合索引定位，不会全表扫描（排除 C）；`status > 1` 范围内 `created_at` 不有序，无法用于 B+树搜索定界（排除 D），但 InnoDB 会通过 **ICP 索引下推（`Using index condition`）** 先在二级索引叶子页中过滤掉不满足 `created_at` 的记录，仅对最终命中的行回表查 `remark`！'
    },
    {
      id: 'ex-m5-06',
      chapterId: 'mysql-btree-indexing',
      type: 'multi',
      difficulty: '中级',
      tags: ['索引失效', '隐式类型转换', '最左前缀'],
      source: '《高性能MySQL (第4版)》Ch.7',
      question: '表 `t_user` 定义了 `id BIGINT PRIMARY KEY`、`mobile VARCHAR(20)`（建有普通索引 `idx_mobile`）、`created_at DATETIME`（建有普通索引 `idx_created`）。以下哪些查询会导致对应索引**失效**（无法走索引范围/等值查找）？（多选）',
      options: [
        '`SELECT * FROM t_user WHERE mobile = 13800138000;`',
        '`SELECT * FROM t_user WHERE DATE(created_at) = \'2025-05-01\';`',
        '`SELECT * FROM t_user WHERE mobile LIKE \'138%\';`',
        '`SELECT * FROM t_user WHERE mobile LIKE \'%8000\';`',
        '`SELECT * FROM t_user WHERE id = \'10086\';`'
      ],
      answer: [0, 1, 3],
      hint: '牢记 MySQL 隐式类型转换规律：字符串与数字比较永远是把**字符串转为浮点数**！看转换发生在列侧还是常量侧。',
      explanation: 'A 失效：`mobile` 是 `VARCHAR` 与数字比较，等价于 `CAST(mobile AS DOUBLE) = 13800138000`，对索引列套函数；B 失效：对索引列调用 `DATE()` 函数；C **有效**：右模糊匹配走索引范围扫描；D 失效：左通配符 `%` 无法确定 B+树起始前缀；E **有效**：`id` 是 `BIGINT`，字符串常量 `\'10086\'` 在右侧被转换为整数 `10086`，不破坏主键 B+树！'
    },
    {
      id: 'ex-m5-07',
      chapterId: 'mysql-btree-indexing',
      type: 'code',
      difficulty: '中级',
      tags: ['覆盖索引', '消除排序', '联合索引设计'],
      source: '企业级高频 SQL 调优实战',
      question: '高频核心接口执行如下 SQL，请为 `t_order` 表设计一条**最优单条联合索引**（索引名命名为 `idx_u_s_c_a`），要求同时实现「等值过滤 + 消除 `Using filesort` + 覆盖索引零回表」。',
      code: `-- 核心高频查询（每秒 5000 QPS）：
SELECT id, amount_cent, created_at
FROM t_order
WHERE user_id = ? AND status = ?
ORDER BY created_at DESC
LIMIT 20;

-- 请写出最优的 CREATE INDEX 语句：
____`,
      codeLang: 'sql',
      placeholder: 'CREATE INDEX idx_u_s_c_a ON t_order (user_id, status, created_at, amount_cent);',
      acceptedAnswers: [
        'CREATE INDEX idx_u_s_c_a ON t_order (user_id, status, created_at, amount_cent);',
        'CREATE INDEX idx_u_s_c_a ON t_order (user_id, status, created_at, amount_cent)',
        'CREATE INDEX idx_u_s_c_a ON t_order(user_id, status, created_at, amount_cent);',
        'CREATE INDEX idx_u_s_c_a ON t_order(user_id, status, created_at, amount_cent)',
        'CREATE INDEX idx_u_s_c_a ON t_order (status, user_id, created_at, amount_cent);',
        'CREATE INDEX idx_u_s_c_a ON t_order (user_id, status, created_at DESC, amount_cent);'
      ],
      solutionCode: `CREATE INDEX idx_u_s_c_a ON t_order (user_id, status, created_at, amount_cent);`,
      hint: '遵循「等值过滤列前置 + 排序列居中 + 其余覆盖查询列末尾追加」（主键 `id` 会自动附带在二级索引叶子节点，无需显式写入）。',
      explanation: '将等值过滤列 `user_id`、`status` 放在最左（高区分度的 `user_id` 放第一列还可复用单查用户订单），紧跟排序列 `created_at` 使结果在 B+树中天然有序（通过 `Backward index scan` 消除 filesort），最后追加 `amount_cent` 实现覆盖索引（`id` 作为聚簇主键自动存于二级索引叶子页，无需写进索引定义）。'
    },
    {
      id: 'ex-m5-08',
      chapterId: 'mysql-btree-indexing',
      type: 'scenario',
      difficulty: '高级',
      tags: ['UUIDv4', 'UUIDv7', '页分裂', '聚簇索引'],
      source: '微服务架构演进真实踩坑案例',
      question: '某核心业务表早期使用 `CHAR(36)` 存储随机 **UUIDv4** 作为主键，且建有 4 个二级索引。当数据量涨到 4000 万行时，写入延迟飙升、磁盘空间占用异常翻倍。架构评审会上，以下哪些诊断与重构建议是正确的？（勾选核心项）',
      checklist: [
        { text: '随机 UUIDv4 插入导致 InnoDB 聚簇索引频繁随机定位历史冷页并发生剧烈页分裂（Page Split），留下大量 ~50% 空洞碎片，严重放大随机写 IOPS', isKey: true },
        { text: '表上 4 个二级索引的每个叶子记录都会冗余拷贝 36 字节的 UUID 主键，导致二级索引树体积极度膨胀、扇出度骤降、Buffer Pool 命中率恶化', isKey: true },
        { text: '重构时将聚簇主键替换为 8 字节趋势递增的 `BIGINT`（`AUTO_INCREMENT` 或 Snowflake 雪花 ID），若必须使用 UUID 则改用时间有序的 **UUIDv7** 并以 `BINARY(16)` 存储', isKey: true },
        { text: '只要给随机 UUIDv4 主键再额外建一个普通二级索引，就能彻底消除写入时的页分裂问题', isKey: false },
        { text: '将字段字符集从 `utf8mb4` 改成 `utf8mb3` 即可完全解决随机主键导致的页分裂和碎片问题', isKey: false }
      ],
      hint: '从聚簇索引物理顺序追加特性与二级索引冗余存主键两个底层原理切入分析。',
      explanation: '随机 UUIDv4 作主键同时触发「随机插入页分裂」和「二级索引严重膨胀」两大顽疾。治本方案是切换为单调/趋势递增且紧凑的主键（8B `BIGINT` 或 16B `BINARY(16)` UUIDv7）。加二级索引只会增加写放大，改字符集也无法改变 UUIDv4 完全随机的本质。'
    },

    // ---------------- Chapter 19: mysql-mvcc-locks ----------------
    {
      id: 'ex-m5-09',
      chapterId: 'mysql-mvcc-locks',
      type: 'single',
      difficulty: '专家',
      tags: ['MVCC', 'ReadView', '版本链'],
      source: '《MySQL实战45讲》第8讲 + 源码算法推导',
      question: '某时刻事务 `T_103` 执行快照读生成了 ReadView：`creator_trx_id = 103`，`m_ids = [100, 102]`，`min_trx_id = 100`，`max_trx_id = 104`。目标行最新聚簇记录及其 Undo 版本链依次为：`[v=400, trx_id=102] -> [v=300, trx_id=101] -> [v=200, trx_id=100] -> [v=100, trx_id=95]`。请问 `T_103` 最终读到的 `v` 是多少？',
      options: [
        '400（读取最新物理记录）',
        '300（`trx_id=101` 落在 `[100, 104)` 区间且不在活跃集合 `m_ids` 中，说明在 ReadView 创建前已提交）',
        '200（`trx_id=100` 等于 `min_trx_id` 低水位线）',
        '100（必须严格小于 `min_trx_id=100` 的版本才可见）'
      ],
      answer: 1,
      hint: '严格按 `ReadView::changes_visible` 四步法则逐个检查：`102 ∈ m_ids` 不可见 -> 下一个 `101` 呢？',
      explanation: '逐步推演：① `trx_id=102` 落在 `[100, 104)` 且 `102 ∈ m_ids`（活跃未提交）-> 不可见，顺 `DB_ROLL_PTR` 回溯；② `trx_id=101` 落在 `[100, 104)` 但 **`101 ∉ m_ids`**，说明在 `T_103` 创建 ReadView 瞬间，事务 101 已经提交完毕！因此该版本**直接可见**，停止回溯并返回 `v=300`！千万不要误以为只有 `< min_trx_id` 才可见。'
    },
    {
      id: 'ex-m5-10',
      chapterId: 'mysql-mvcc-locks',
      type: 'multi',
      difficulty: '高级',
      tags: ['RC vs RR', 'Gap Lock', '半一致性读', 'Binlog ROW'],
      source: '阿里/字节/美团数据库架构实践',
      question: '一线互联网大厂普遍将高并发 OLTP 业务的 MySQL 默认隔离级别从 `REPEATABLE-READ (RR)` 切换为 `READ-COMMITTED (RC)` 并搭配 `binlog_format = ROW`，其核心工程收益包括哪些？（多选）',
      options: [
        'RC 级别取消了常规当前读上的 Gap Lock 与 Next-Key Lock（仅在外键与唯一键冲突检查时短暂加间隙锁），大幅降低锁冲突与并发死锁概率',
        'RC 级别在 `UPDATE` 扫描未命中记录时支持半一致性读（Semi-Consistent Read），可提前释放不满足 `WHERE` 条件的行锁',
        '搭配 `binlog_format = ROW` 记录行镜像后，彻底解决了早期 `STATEMENT` 格式下 RC 导致主从数据不一致的历史隐患',
        'RC 级别下普通 `SELECT` 语句的 ReadView 在单条语句结束即释放，减少长事务阻塞 Undo Purge 的概率',
        'RC 级别能彻底杜绝并发 `UPDATE stock = stock - 1` 导致的超卖，而 RR 级别无法防超卖'
      ],
      answer: [0, 1, 2, 3],
      hint: '审视最后一个选项：当前读 `UPDATE` 在 RC 和 RR 下都会加 X 行锁！',
      explanation: 'A、B、C、D 均为大厂将 MySQL 默认级别切换为 `RC + ROW` 的核心底层收益。E 错误：无论 RC 还是 RR，`UPDATE` 均属于当前读，都会对目标行加排他锁并读取最新已提交数据，两者都能正确防止超卖。'
    },
    {
      id: 'ex-m5-11',
      chapterId: 'mysql-mvcc-locks',
      type: 'code',
      difficulty: '中级',
      tags: ['performance_schema', '锁排查', 'MySQL 8.4'],
      source: 'MySQL 8.4 LTS 故障应急排查手册',
      question: '线上怀疑发生行锁/间隙锁阻塞，在 MySQL 8.4 LTS 中，原先的 `information_schema.INNODB_LOCKS` 已被彻底移除。请补全以下 SQL 中的表名，以实时查询当前实例持有的所有行锁、间隙锁与临键锁详情（只填 `schema.table` 表名即可）。',
      code: `SELECT ENGINE_TRANSACTION_ID, OBJECT_NAME, INDEX_NAME, LOCK_MODE, LOCK_STATUS, LOCK_DATA
FROM ____
WHERE OBJECT_SCHEMA = 'mall_trade';`,
      codeLang: 'sql',
      placeholder: 'performance_schema.data_locks',
      acceptedAnswers: [
        'performance_schema.data_locks',
        'PERFORMANCE_SCHEMA.DATA_LOCKS'
      ],
      solutionCode: `SELECT ENGINE_TRANSACTION_ID, OBJECT_NAME, INDEX_NAME, LOCK_MODE, LOCK_STATUS, LOCK_DATA
FROM performance_schema.data_locks
WHERE OBJECT_SCHEMA = 'mall_trade';`,
      hint: 'MySQL 8.0+ 将锁视图与锁等待视图迁移到了 `performance_schema` 下的两张表：`data_locks` 与 `data_lock_waits`。',
      explanation: 'MySQL 8.0+/8.4 废弃并移除了 `information_schema.INNODB_LOCKS` 和 `INNODB_LOCK_WAITS`，统一由性能开销更低、锁粒度信息更细（明确标注 `REC_NOT_GAP`、`GAP`、`INSERT_INTENTION`）的 `performance_schema.data_locks` 与 `performance_schema.data_lock_waits` 替代。'
    },
    {
      id: 'ex-m5-12',
      chapterId: 'mysql-mvcc-locks',
      type: 'scenario',
      difficulty: '专家',
      tags: ['死锁排查', 'Gap Lock', 'Insert Intention Lock'],
      source: '高频真实生产死锁案例',
      question: '在 RR 隔离级别下，订单幂等写入接口采用「先 `DELETE FROM t_order WHERE biz_no = ?`（唯一索引，通常该记录尚不存在），紧接着 `INSERT INTO t_order(biz_no, ...)`」的逻辑。高并发压测时频繁爆出 `Deadlock found when trying to get lock`。以下哪些根因分析与治理措施是正确的？（勾选核心项）',
      checklist: [
        { text: '两个并发事务 `DELETE` 均未命中记录，分别获取了同一区间的 **Gap Lock**（间隙锁互不冲突），随后各自 `INSERT` 申请 **Insert Intention Lock** 被对方持有的 Gap Lock 阻塞，形成经典环形死锁', isKey: true },
        { text: '查阅 `SHOW ENGINE INNODB STATUS` 的 `LATEST DETECTED DEADLOCK` 段落，应重点确认锁模式是否包含 `lock_mode X gaps` 与 `insert intention waiting`', isKey: true },
        { text: '业务层应去除冗余的先删后插，改为直接 `INSERT` 捕获唯一键冲突幂等处理（或仅在存在时更新），并评估将数据库隔离级别切换为 `READ-COMMITTED` 消除常规间隙锁', isKey: true },
        { text: '调大 `innodb_lock_wait_timeout`（例如改为 300 秒）即可彻底消除该并发死锁', isKey: false },
        { text: '只要在 `DELETE` 和 `INSERT` 之间加上一条普通 `SELECT` 语句就能打破间隙锁死锁', isKey: false }
      ],
      hint: '死锁是“环形等待”，调大锁等待超时只能等更久而不能解环；普通 `SELECT` 是快照读不改变锁状态。',
      explanation: 'Gap Lock 之间兼容、但 Gap Lock 会阻塞 Insert Intention Lock，这是 RR 级别下「查/删不存在记录 + 插入」引发并发死锁的最经典范式。解决之道在于改写业务避免无意义空删，或采用 `READ-COMMITTED` 隔离级别彻底卸载常规间隙锁。调大锁超时对已被死锁检测算法立即识别的死锁毫无帮助。'
    },

    // ---------------- Chapter 20: mysql-explain-tuning ----------------
    {
      id: 'ex-m5-13',
      chapterId: 'mysql-explain-tuning',
      type: 'single',
      difficulty: '中级',
      tags: ['EXPLAIN', 'key_len', 'utf8mb4'],
      source: '《高性能MySQL (第4版)》Ch.8 + 字节/腾讯面试真题',
      question: '某表字符集为 `utf8mb4`，建有联合索引 `idx_code_status (code, status)`，其中 `code` 定义为 `VARCHAR(20) NULL`，`status` 定义为 `INT NOT NULL`。当 `EXPLAIN` 显示该查询完全命中了两列索引时，`key_len` 的精确值是多少？',
      options: [
        '67',
        '84',
        '87',
        '88'
      ],
      answer: 2,
      hint: '分项累加：`utf8mb4` 每字符 4 字节、`VARCHAR` 额外 +2 字节长度、`NULL` 额外 +1 字节、`INT NOT NULL` 占 4 字节。',
      explanation: '精确计算：`code VARCHAR(20) NULL` 占用 `20 × 4 (utf8mb4) + 2 (VARCHAR变长头) + 1 (NULL标记) = 83` 字节；`status INT NOT NULL` 占用 `4` 字节；两列全部命中时 `key_len = 83 + 4 = 87`。通过比对 `key_len` 是 83 还是 87，可以瞬间判断联合索引是否发生范围截断！'
    },
    {
      id: 'ex-m5-14',
      chapterId: 'mysql-explain-tuning',
      type: 'multi',
      difficulty: '高级',
      tags: ['EXPLAIN', 'Hash Join', 'filesort', 'Backward index scan'],
      source: 'MySQL 8.4 LTS 优化器实战',
      question: '在解读 MySQL 8.4 `EXPLAIN` 与 `EXPLAIN ANALYZE` 输出时，以下哪些判断是正确的？（多选）',
      options: [
        '`Extra` 出现 `Backward index scan; Using index` 代表利用联合索引反向扫描完成了 `DESC` 排序且零回表，属于极佳的执行计划',
        '`Extra` 出现 `Using join buffer (hash join)` 说明等值 JOIN 的被驱动表关联列缺少合适索引，MySQL 8.4 启用了 Hash Join，虽优于历史 BNL 但大表仍应优先评估补建关联索引转为 `eq_ref`/`ref`',
        '避免滥用 `SELECT *`（尤其是含大文本字段），可降低触发磁盘双路 Rowid 排序与外部归并排序（External Merge Sort）的风险',
        '`type = index` 代表该 SQL 性能与 `const` 一样好，因为用到了索引，绝对不需要优化'
      ],
      answer: [0, 1, 2],
      hint: '警惕 `type = index` 的真实含义：Full Index Scan（全索引树扫描）！',
      explanation: 'A、B、C 均准确揭示了 MySQL 8.4 优化器的核心机制。D 是最常见的面试/实战误区：`type = index` 是**全索引扫描**（遍历整棵二级索引树的所有叶子页），当千万级表命中 `type = index` 时依然非常耗时，必须区分 `type = index`（扫全索引）与 `Extra = Using index`（覆盖索引免回表）这两个完全不同的概念！'
    },
    {
      id: 'ex-m5-15',
      chapterId: 'mysql-explain-tuning',
      type: 'code',
      difficulty: '高级',
      tags: ['深度分页', '延迟关联', '游标分页'],
      source: '亿级订单系统慢 SQL 专项治理',
      question: '表 `t_order` 有 2000 万行，主键 `id`，联合索引 `idx_status_created (status, created_at)`。原 SQL `SELECT * FROM t_order WHERE status = 1 ORDER BY created_at DESC LIMIT 1000000, 20` 耗时 7 秒。请用 **延迟关联（Deferred Join）** 补全下方 SQL 的内层子查询，使其走覆盖索引只回表 20 次。',
      code: `SELECT t.*
FROM t_order t
INNER JOIN (
  ____
) sub ON t.id = sub.id
ORDER BY t.created_at DESC;`,
      codeLang: 'sql',
      placeholder: 'SELECT id FROM t_order WHERE status = 1 ORDER BY created_at DESC LIMIT 1000000, 20',
      acceptedAnswers: [
        'SELECT id FROM t_order WHERE status = 1 ORDER BY created_at DESC LIMIT 1000000, 20',
        'SELECT id FROM t_order WHERE status = 1 ORDER BY created_at DESC LIMIT 1000000, 20;',
        'SELECT id FROM t_order WHERE status=1 ORDER BY created_at DESC LIMIT 1000000, 20',
        'select id from t_order where status = 1 order by created_at desc limit 1000000, 20',
        'select id from t_order where status=1 order by created_at desc limit 1000000,20'
      ],
      solutionCode: `SELECT t.*
FROM t_order t
INNER JOIN (
  SELECT id
  FROM t_order
  WHERE status = 1
  ORDER BY created_at DESC
  LIMIT 1000000, 20
) sub ON t.id = sub.id
ORDER BY t.created_at DESC;`,
      hint: '内层子查询只需要选出哪个列，就能完全命中 `idx_status_created` 覆盖索引而零回表？',
      explanation: '二级索引 `idx_status_created (status, created_at)` 的叶子节点天然包含聚簇主键 `id`。内层子查询只查 `SELECT id` 时会触发 `Using index` 覆盖索引扫描，完全跳过 100 万次随机回表；拿到最终 20 个主键后再与外层 `t_order` 主键关联，仅需 20 次聚簇索引精准点查，性能提升数十倍！'
    },
    {
      id: 'ex-m5-16',
      chapterId: 'mysql-explain-tuning',
      type: 'scenario',
      difficulty: '高级',
      tags: ['Online DDL', 'INSTANT', 'MDL 锁', 'gh-ost'],
      source: '大厂 DBA 生产变更 SOP',
      question: '需要在一张 300GB 的核心订单表上执行两项变更：① 新增一个 `channel VARCHAR(32) NOT NULL DEFAULT \'\'` 字段；② 将历史字段 `amount INT` 扩容为 `BIGINT`。为保证白天零停服且不拖垮核心交易，以下哪些执行方案是专业且安全的？（勾选核心项）',
      checklist: [
        { text: '变更① 在 MySQL 8.4 LTS 上显式指定 `ALGORITHM=INSTANT` 秒级完成，且执行前设置会话 `lock_wait_timeout = 3` 并巡检 `INNODB_TRX` 防止长事务引发 MDL 锁等待雪崩', isKey: true },
        { text: '变更② 涉及修改字段数据类型，原生 DDL 会退化为锁表重建（COPY），必须采用 **`gh-ost`** 基于 Binlog 无触发器在线迁移，并开启从库延迟感知动态限流（`--max-lag-millis`）', isKey: true },
        { text: '使用 `gh-ost` 执行大表变更前，先确认磁盘剩余空间大于原表 1.5 倍（存放影子表及期间产生的 Binlog），且优先在业务低峰期执行原子切换（cut-over）', isKey: true },
        { text: '把变更①和变更②合并在一条原生 `ALTER TABLE ... ALGORITHM=COPY` 语句里直接跑完，省时省力', isKey: false },
        { text: '因为是 Online DDL，所以在执行前完全不需要检查长事务，也不会申请任何 MDL 元数据锁', isKey: false }
      ],
      hint: '区分 `INSTANT` 与 `COPY` 的支持范围，同时牢记任何 DDL 开始/结束瞬间都必须申请 MDL 写锁！',
      explanation: '加字段走 MySQL 8.4 `ALGORITHM=INSTANT` 毫秒级完成（并防 MDL 雪崩）；修改字段类型属于无法 INSTANT/INPLACE 的重型变更，300GB 大表必须借助 `gh-ost` 无触发器限流在线迁移，并预留足够磁盘空间。合并进单条 `ALTER` 会导致整个操作退化为长时间锁表拷贝，引发严重线上事故！'
    },

    // ---------------- Chapter 21: mysql-ha-sharding ----------------
    {
      id: 'ex-m5-17',
      chapterId: 'mysql-ha-sharding',
      type: 'single',
      difficulty: '高级',
      tags: ['半同步复制', 'AFTER_SYNC', '高可用'],
      source: '《MySQL实战45讲》第25讲 + 高可用架构设计',
      question: '在 MySQL 无损半同步复制中，默认策略 `rpl_semi_sync_source_wait_point = AFTER_SYNC` 相比旧版 `AFTER_COMMIT` 的核心架构优势是什么？',
      options: [
        '主库完全不用等待任何从库响应即可提交，写入延迟降为零',
        '主库先等待至少一个从库将 Binlog 写入 Relay Log 返回 ACK 后，再在主库 InnoDB 执行 Commit 对外可见，杜绝了主库先提交被读到、随后主库宕机导致切换后数据“凭空消失”的幻读漏洞',
        '从库必须把事务完全回放写入数据页后才返回 ACK，实现从库零延迟',
        '允许主库同时向多个从库并发写入不同的事务而无需 Binlog 顺序一致'
      ],
      answer: 1,
      hint: '对比「先本地 Commit 再等 ACK」与「先等 ACK 再本地 Commit」在主库瞬间宕机时的对外可见性差异。',
      explanation: '`AFTER_COMMIT` 先提交后等 ACK，会导致其他会话在主库读到尚未同步到从库的“已提交数据”，一旦主库此刻宕机切换从库，客户端已读到的记录凭空蒸发；`AFTER_SYNC`（无损半同步）在收到从库 Relay Log 落盘 ACK 后才在主库 Commit 对外可见，彻底封死了该一致性缺口（注意 ACK 只需从库写 Relay Log 即可，不需等 SQL 回放）。'
    },
    {
      id: 'ex-m5-18',
      chapterId: 'mysql-ha-sharding',
      type: 'multi',
      difficulty: '中级',
      tags: ['读写分离', '主从延迟', 'GTID'],
      source: '高并发读写分离企业实战',
      question: '针对 MySQL 读写分离架构下“用户刚下单或改完资料，紧接着查询却被路由到延迟从库读不到最新数据”的痛点，以下哪些属于成熟的企业级解决方案？（多选）',
      options: [
        '对支付核验、下单后即时查单等核心链路，通过注解或 SQL Hint 强制路由至主库（Force-Master）',
        '写库成功后在 Redis 中给该用户打上 2~3 秒短 TTL 的黏性标记，窗口期内该用户的读请求自动路由主库，过期回归从库',
        '在从库查询前执行 `WAIT_FOR_EXECUTED_GTID_SET(gtid, timeout)` 等待目标事务在从库追平，超时再降级查主库',
        '在业务 Java 代码中所有查询前统一强制 `Thread.sleep(3000)` 等待 3 秒从库同步完成'
      ],
      answer: [0, 1, 2],
      hint: '生产系统严禁通过硬编码 `sleep` 阻塞业务线程来赌从库同步完成。',
      explanation: 'A（核心链路强走主库）、B（Redis 短窗口黏性路由）、C（GTID 因果同步等待）均为生产级标准方案；D 方案硬编码 `Thread.sleep(3000)` 不仅极大拉长接口 RT、打满 Tomcat 线程池，而且大促延迟超过 3 秒时依然会失效！'
    },
    {
      id: 'ex-m5-19',
      chapterId: 'mysql-ha-sharding',
      type: 'code',
      difficulty: '高级',
      tags: ['分库分表', '基因法', '位运算', '雪花算法'],
      source: '亿级电商订单系统分库分表实战',
      question: '电商订单表分为 64 张分片表（`2⁶ = 64`），采用 **基因法（Gene Method）** 实现按 `userId` 和 `orderId` 双维 O(1) 路由至同一分片。已知高 58 位雪花前缀为 `rawPrefix58`，请补全以下 Java 表达式，将 `userId` 的**低 6 位基因**嵌入 `orderId` 的最低 6 位。',
      code: `public static long buildOrderIdWithGene6(long rawPrefix58, long userId) {
    // 返回 64 位 orderId，保证 (orderId & 63) == (userId & 63)
    return ____;
}`,
      codeLang: 'java',
      placeholder: '(rawPrefix58 << 6) | (userId & 63)',
      acceptedAnswers: [
        '(rawPrefix58 << 6) | (userId & 63)',
        '(rawPrefix58 << 6) | (userId & 0x3F)',
        '(rawPrefix58 << 6) | (userId & 0x3f)',
        '(rawPrefix58 << 6) | (userId & 63L)',
        '(rawPrefix58 << 6) | (userId & 0x3FL)',
        '(rawPrefix58 << 6) | (userId % 64)',
        '((rawPrefix58 << 6) | (userId & 63))'
      ],
      solutionCode: `public static long buildOrderIdWithGene6(long rawPrefix58, long userId) {
    return (rawPrefix58 << 6) | (userId & 63);
}`,
      hint: '先将 58 位前缀左移 6 位腾出最低 6 bit，再用按位或 `|` 拼入 `userId` 的低 6 位（`& 63` 或 `& 0x3F`）。',
      explanation: '左移 6 位 `(rawPrefix58 << 6)` 将低 6 位置零，随后提取 `userId & 63`（即 `0b111111` 低 6 位二进制基因）按位或拼入。由此构造的 `orderId` 与 `userId` 最低 6 位完全一致，无论拿谁对 64 取模（`& 63`）都 100% 路由至同一分片表！'
    },
    {
      id: 'ex-m5-20',
      chapterId: 'mysql-ha-sharding',
      type: 'scenario',
      difficulty: '专家',
      tags: ['分库分表演进', '基因法', 'CQRS', 'CDC', 'Elasticsearch'],
      source: '大型电商平台架构演进面试压轴题',
      question: '某电商订单表已达 1.8 亿行（160GB），写入 QPS 触及单机瓶颈。业务存在三大刚性诉求：① C 端按 `user_id` 查个人订单；② 支付回调与详情页仅凭 `order_id` 查单；③ 商家和客服后台按手机号、商品标题、下单时间、状态等十余个条件组合检索分页。作为主架构师，以下哪些演进方案是正确合理的？（勾选核心项）',
      checklist: [
        { text: '先评估归档 1 年以上冷订单至历史库以压缩在线表规模；针对在线热订单采用 2 的幂次分片（如 64 分片）按 `user_id` 水平分库分表', isKey: true },
        { text: '采用 **基因法（Gene Method）** 将 `user_id` 低位基因嵌入雪花 `order_id`，确保 C 端查列表与支付回调查单均实现 O(1) 单分片直达，零跨片广播', isKey: true },
        { text: '采用 **CQRS 异构同步架构**：通过 Canal/Debezium 采集各 MySQL 分片 `ROW` Binlog 经 Kafka 实时同步至 **Elasticsearch**，由 ES 承接商家/客服后台的多维复杂组合检索与分页', isKey: true },
        { text: '让商家后台直接把 10 个条件的 `LIKE` + `ORDER BY` 并发广播到 64 个 MySQL 分片表上，在微服务内存里做全量归并排序', isKey: false },
        { text: '在所有 64 张分片表上把主键改成随机 UUIDv4，并开启 `binlog_format = STATEMENT` 节省同步带宽', isKey: false }
      ],
      hint: '核心思路：冷热归档 + 基因法解决在线双维点查 + Binlog CDC 异构同步 ES 解决多维复杂检索！',
      explanation: '这是一套历经双 11 检验的工业级标准解法：通过归档压薄在线数据、基因法攻克双维 O(1) 路由、Binlog CDC (`ROW` 格式) -> Kafka -> Elasticsearch 实现读写检索彻底解耦。跨 64 分片做全表广播归并极易引发 OOM 与连接池耗尽，而随机 UUIDv4 和 `STATEMENT` Binlog 更是生产级反模式。'
    }
  ]
};
