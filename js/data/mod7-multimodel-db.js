export default {
  id: 'mod7',
  number: '07',
  title: '多模数据库全景：Redis、MongoDB、ES、OLAP 与 NewSQL',
  subtitle: '理解 B-Tree/LSM-Tree/倒排/列存/Raft 边界，掌握企业级混合存储架构选型',
  icon: '🗄️',
  level: '企业实战',
  estimatedHours: 18,
  books: [
    { title: '数据密集型应用系统设计 (DDIA)', author: 'Martin Kleppmann', chapters: 'Ch.3, Ch.5-Ch.9' },
    { title: 'Redis设计与实现', author: '黄健宏', chapters: 'Ch.2-Ch.11' },
    { title: 'Database Internals', author: 'Alex Petrov', chapters: 'Part I & II' }
  ],
  chapters: [
    {
      id: 'redis-internals-caching',
      title: '25. Redis 底层数据结构、持久化与企业缓存架构',
      difficulty: '高级',
      readTime: '32 分钟',
      summary: '穿透 Redis 内存数据结构、I/O 线程模型与持久化 COW 陷阱，构建高并发场景下强可控的企业级缓存架构。',
      tags: ['Redis', 'Listpack', '渐进式Rehash', 'COW', '缓存一致性', 'HotKey'],
      books: ['《Redis设计与实现》Ch.2-Ch.11', '《DDIA》Ch.3 & Ch.5'],
      enterpriseContext: '大促秒杀场景下，Redis 承担着 95% 以上的读流量，但一次未经评估的 RDB fork 内存膨胀、一个未拆分的 50MB BigKey 或一次并发缓存双写竞态，都可能在数秒内引爆接口超时雪崩与脏数据事故。',
      sections: [
        {
          id: 'sec-25-1',
          heading: '一、底层数据结构演进：SDS、Listpack、Dict 与 SkipList',
          blocks: [
            {
              type: 'text',
              content: 'Redis 之所以能在单机达到 **10 万级 QPS**，不仅因为数据驻留在纯内存中，更核心的是它针对不同数据规模设计了极致紧凑、缓存友好的底层编码结构（`redisObject.encoding`）。理解这些结构的内存布局，是排查 Redis 内存飙升、RT 抖动与 BigKey 问题的根本钥匙。\n\n在字符串层，Redis 弃用了 C 语言以 `\\0` 结尾的原生字符串，自研了 **SDS（Simple Dynamic String）**。Redis 3.2 之后按长度细分了 `sdshdr5/8/16/32/64` 五种头部，通过 `__attribute__((__packed__))` 取消字节对齐以节省内存。SDS 将 `len`（已用长度）与 `alloc`（已分配总容量）直接存储在头部，使得 `STRLEN` 降至 **O(1)**，天然支持**二进制安全**（可存 Protobuf、图片字节流，不被中间 `\\0` 截断），并通过**空间预分配**（小于 1MB 翻倍扩容，超过 1MB 每次多分配 1MB）和**惰性空间释放**消除了高频 `realloc` 与缓冲区溢出风险。'
            },
            {
              type: 'text',
              content: '在紧凑列表编码上，Redis 7.0 彻底用 **Listpack** 取代了历史遗留的 **Ziplist（压缩列表）**。Ziplist 的致命缺陷在于每个节点头部保存了前驱节点长度 `prevlen`（小于 254 字节占 1 字节，大于等于 254 字节占 5 字节）：一旦在头部插入或修改一个超过 254 字节的元素，后续所有原本 250~253 字节的节点都会被迫把 `prevlen` 从 1 字节扩为 5 字节，引发最坏 **O(N²)** 的**连锁更新（Cascade Update）**。Listpack 的破局极其优雅——每个节点改为 `[encoding | content | backlen]`，**只记录当前节点自身的长度 `backlen` 并放在节点末尾**，逆序遍历时依然可以通过解析当前节点的 `backlen` 跳到前一个节点末尾，而修改任意节点都绝对不会影响相邻节点，彻底根除连锁更新。'
            },
            {
              type: 'diagram',
              title: '图 25-1：Ziplist 连锁更新隐患 vs Listpack 节点自描述布局 & Dict 渐进式 Rehash',
              content: `┌──────────────────────────────────────────────────────────────────────┐
│ 1. Ziplist (旧) vs Listpack (Redis 7.0+ 全面替代)                     │
├──────────────────────────────────────────────────────────────────────┤
│ Ziplist Entry: [ prevlen (1B/5B) | encoding | content ]              │
│   └─ 危险: 修改前节点长度跨 254B 阈值 ─► 后继 prevlen 扩张 ─► 连锁更新! │
│                                                                      │
│ Listpack Entry: [ encoding | content | element-tot-len (backlen) ]   │
│   └─ 安全: 只记录自身长度放尾部，互不依赖，向前遍历解析 backlen 即可   │
├──────────────────────────────────────────────────────────────────────┤
│ 2. Dict 渐进式 Rehash (避免大哈希表一次性迁移阻塞单线程事件循环)       │
├──────────────────────────────────────────────────────────────────────┤
│   dict {                                                             │
│     ht[0] (旧表, size=N)  ─── rehashidx 指针逐步推进 ───► ht[1] (2N)  │
│     • 读/删/改: 同时检查 ht[0] 和 ht[1]                               │
│     • 新增写入: 一律只写入 ht[1] (保证 ht[0] 只减不增)                │
│     • 推进时机: 每次增删改查顺带迁移 1 个 bucket + serverCron 定时迁移 │
│   }                                                                  │
└──────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '对于 Hash / Set / 全局键空间使用的 **Dict（哈希表）**，如果表内有千万级 Key，扩容时一次性搬迁所有桶会导致主线程卡死数秒。因此 Redis 采用**渐进式 Rehash**：维护 `ht[0]` 和 `ht[1]` 两张哈希表及游标 `rehashidx`，在扩容（常规负载因子 `used/size >= 1`；若正在执行 `BGSAVE`/`BGREWRITEAOF` 则提高阈值至 `>= 5` 以减少子进程 COW 写时复制页分裂）或缩容（负载因子 `< 0.1`）期间，将迁移成本分摊到后续每一次客户端命令和后台 `serverCron` 时间片中。\n\n而 **ZSet（有序集合）** 在元素数量超过 `zset-max-listpack-entries`（默认 128）或单元素大于 64 字节时，会从 Listpack 转为 **`SkipList（跳表） + Dict（哈希表）`** 双结构组合（二者通过指针共享 `sds` 成员对象，不重复拷贝字符串）：Dict 提供 **O(1)** 的 `ZSCORE` 单点分数查询，SkipList 提供 **O(log N)** 的排名定位与极高效的 `ZRANGEBYSCORE` 范围顺序遍历。'
            },
            {
              type: 'table',
              title: '表 25-1：Redis 核心数据类型底层编码演进与选型权衡',
              headers: ['逻辑类型', '小规模紧凑编码', '大规模标准编码', '转换阈值（默认）', '核心工程特性'],
              rows: [
                ['String', 'int / embstr (<=44B)', 'raw (SDS)', '44 字节（64B jemalloc 块）', 'embstr 一次 malloc 连续分配对象头与 SDS，减少内存碎片'],
                ['Hash', 'listpack (7.0+)', 'hashtable (Dict)', '512 项 / 64B', '电商 SKU 属性按小 Hash 分桶存储可节省 40%~60% 内存'],
                ['List', 'listpack (单节点)', 'quicklist (双链表+listpack)', '单节点 8KB (`-2`)', '兼顾头尾 O(1) 插入与内存紧凑，支持中间节点 LZF 压缩'],
                ['Set', 'intset / listpack', 'hashtable (Dict)', '512 整数 / 128 字符串', 'intset 按升序数组二分查找，遇到非整数自动升级'],
                ['ZSet', 'listpack', 'skiplist + dict', '128 项 / 64B', '跳表每层晋升概率 P=0.25，平均指针数 1.33，范围扫描优于红黑树']
              ]
            },
            {
              type: 'callout',
              variant: 'book',
              title: '📚 架构溯源：为什么 ZSet 选择 SkipList 而不是平衡树（红黑树 / AVL）或 B+Tree？',
              content: 'Redis 作者 Antirez 曾明确给出三大工程原因：① **范围查询实现简单且高效**：跳表底层是双向链表，定位区间起点后直接线性向后扫描即可，而红黑树需频繁中序回溯；② **内存占用可控**：通过调节随机层高概率 `P=0.25`，跳表每个节点平均仅需 `1 / (1 - 0.25) = 1.33` 个前向指针，低于红黑树固定的 2 个指针；③ **代码复杂度与锁粒度优势**：跳表插入删除仅修改局部相邻节点指针，无需红黑树复杂的旋转再平衡，维护成本极低。至于为何不用 B+Tree，是因为 Redis 全数据在内存中，不存在磁盘 4KB 页读取开销，无需高扇出树来压缩磁盘 I/O 次数。'
            }
          ]
        },
        {
          id: 'sec-25-2',
          heading: '二、单线程 epoll 事件循环、多线程网络 I/O 与持久化 COW 陷阱',
          blocks: [
            {
              type: 'text',
              content: '“Redis 是单线程的”这一说法在 Redis 6.0 之后必须精确限定为：**命令执行核心引擎（内存读写与数据结构操作）依然是严格单线程的**，但网络协议解析、Socket 读写、大 Key 异步释放（`UNLINK`/`lazyfree`）、AOF 刷盘（`bio_aof_fsync`）早已多线程化。\n\n在经典单线程模型下，Redis 通过 `epoll`（Linux）/ `kqueue`（macOS）多路复用机制监听成千上万个客户端连接。随着万兆网卡普及，单核处理 TCP Socket `read()`、RESP 协议反序列化和 `write()` 成为了新的 CPU 瓶颈。因此 **Redis 6.0 引入了多线程网络 I/O（`io-threads`）**：主线程 `epoll_wait` 收集就绪连接后，将读/解析和写/刷回任务分发给固定数量的 I/O 线程池并行处理，随后主线程自旋等待 I/O 线程完成，再由**主线程单线程串行执行所有命令**。这一设计既吃满了多核网络吞吐（性能提升可达 2x），又完全保留了命令执行的**无锁原子性**。'
            },
            {
              type: 'diagram',
              title: '图 25-2：Redis 6.0+ 多线程网络 I/O 与单线程命令执行协作流',
              content: `  客户端请求 (万级并发连接)
         │
         ▼
 ┌─────────────────── 主线程 (Main Thread / epoll_wait) ───────────────────┐
 │ 1. Accept 新连接 & 收集所有可读 Socket 放入 clients_pending_read 队列    │
 └──────────────────────────────┬─────────────────────────────────────────┘
                                │ 分发任务 (Round-Robin)
          ┌─────────────────────┼─────────────────────┐
          ▼                     ▼                     ▼
   [ I/O Thread 1 ]      [ I/O Thread 2 ]      [ I/O Thread 3 ]   (并行 read & RESP 解析)
          └─────────────────────┼─────────────────────┘
                                │ 主线程自旋等待全部解析完成
                                ▼
 ┌─────────────────── 主线程 (单线程无锁串行执行命令) ─────────────────────┐
 │ 2. 逐条执行内存中 SDS / Dict / SkipList 命令，将响应写入客户端输出缓冲   │
 │ 3. 将待写回的客户端放入 clients_pending_write 队列                       │
 └──────────────────────────────┬─────────────────────────────────────────┘
                                │ 分发写回任务
          ┌─────────────────────┼─────────────────────┐
          ▼                     ▼                     ▼
   [ I/O Thread 1 ]      [ I/O Thread 2 ]      [ I/O Thread 3 ]   (并行 write 发送至网卡)
          └─────────────────────┴─────────────────────┘`
            },
            {
              type: 'text',
              content: '持久化是 Redis 线上最容易触发 **RT 毛刺（Latency Spike）甚至 OOM** 的重灾区。Redis 提供 RDB（二进制快照）、AOF（追加写日志）与 Redis 4.0+ 推出的**混合持久化（`aof-use-rdb-preamble yes`）**。\n\n执行 `BGSAVE`（RDB）或 `BGREWRITEAOF`（AOF 重写）时，主进程会调用操作系统 `fork()` 创建子进程。虽然 `fork()` 利用 Linux 的**写时复制（Copy-on-Write, COW）**机制，父子进程初始共享物理内存页，仅复制页表（Page Table），但这里暗藏两大生产杀手：\n1. **fork() 本身阻塞主线程**：若实例内存高达 32GB，按 4KB 页计算页表大小高达 64MB，拷贝页表可能导致主线程 STW 停顿数百毫秒；在虚拟机/容器环境下尤为明显。\n2. **COW 内存翻倍与 THP 放大灾难**：在子进程持久化期间，主线程仍在承接大量写流量，每次修改共享内存页都会触发缺页中断并复制新物理页。如果 Linux 内核开启了 **THP（Transparent Huge Pages，默认 2MB 大页）**，哪怕主线程只改了一个 10 字节的 Key，内核也必须拷贝整整 **2MB** 的物理内存页，瞬间造成延迟飙升与内存耗尽被 OOM Killer 击杀！'
            },
            {
              type: 'table',
              title: '表 25-2：RDB、AOF 与混合持久化生产特性对比',
              headers: ['持久化机制', '数据丢失窗口', '恢复速度', '性能与内存隐患', '企业推荐配置'],
              rows: [
                ['RDB (`BGSAVE`)', '分钟级（取决于 save 策略）', '极快（直接加载紧凑二进制）', 'fork 阻塞 + COW 写放大内存峰值', '仅用于冷备/灾备演练，切忌高频触发'],
                ['AOF `always`', '0 丢失（每条写命令 fsync）', '慢（重放海量命令）', '磁盘 IOPS 成为硬瓶颈，QPS 暴跌至数千', '金融极少数强可靠场景（通常不该用 Redis）'],
                ['AOF `everysec`', '最多丢 1~2 秒数据', '中等（受 AOF 体积影响）', '若重写期间磁盘 IO 打满，主线程会因同步等待上一秒 fsync 而阻塞', '默认推荐；配合 `no-appendfsync-on-rewrite yes` 权衡'],
                ['混合持久化 (4.0+)', '最多丢 1~2 秒数据', '快（前半段 RDB + 后半段增量 AOF）', '依赖 AOF 重写触发，仍需关注 fork 内存余量', '生产绝对首选：`aof-use-rdb-preamble yes`']
              ]
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 生产环境铁律：Redis 宿主机必须关闭 THP 并控制单实例内存上限',
              content: '上线 Redis 物理机或容器宿主机前，必须执行 `echo never > /sys/kernel/mm/transparent_hugepage/enabled` 并持久化到启动脚本；同时设置 `vm.overcommit_memory = 1` 防止内存未用完却 `fork` 失败。更重要的是，**严格限制单 Redis 实例内存不超过 8GB~16GB**（宁可用 Redis Cluster 横向拆多片，也不要养 64GB 巨无霸实例），并预留至少 30%~40% 宿主机空闲内存给 COW 缓冲。'
            }
          ]
        },
        {
          id: 'sec-25-3',
          heading: '三、企业级缓存架构：一致性闭环与并发治理',
          blocks: [
            {
              type: 'text',
              content: '在“数据库（MySQL/PG）+ 缓存（Redis）”双存储架构中，**如何保证缓存与数据库最终一致**是后端架构的经典难题。企业界经过十年血泪验证，已形成共识：读路径采用 **Cache-Aside（旁路缓存）**，写路径绝对不要盲目“更新缓存”（并发写容易导致旧值覆盖新值，且对冷数据浪费写带宽），也不要“先删缓存再更新 DB”（在 DB 事务提交前，并发读请求会把旧值重新回填进缓存造成长期脏数据）。\n\n标准解是 **先提交数据库事务，再删除缓存（Update DB -> Delete Cache）**。即便如此，在极端微观时序下（缓存刚好失效 -> 线程 A 读 DB 旧值 -> 线程 B 更新 DB 并删缓存 -> 线程 A 把旧值回写缓存）或“DB 提交成功但删除 Redis 网络超时”时，仍可能残留脏数据。为此，大型互联网系统演进出了**基于 Binlog/CDC（Canal / Debezium）的异步删缓存架构**，把删缓存动作从业务主链路彻底解耦，并利用消息队列的重试与死信队列保证缓存最终必然失效。'
            },
            {
              type: 'diagram',
              title: '图 25-3：企业级 Binlog/Canal 异步缓存失效闭环架构',
              content: `  [业务写请求] ──► (1) Spring 事务提交 ──► [ MySQL Primary ]
                                                  │
                                      (2) 顺序写入 Binlog (ROW 模式)
                                                  ▼
                                        [ Canal / Debezium ] (伪装成 Slave 拉取)
                                                  │
                                      (3) 过滤目标表 & 解析主键 ID
                                                  ▼
                                         [ Kafka / RocketMQ ] (按 entity_id 分区保序)
                                                  │
                                      (4) 独立缓存清理消费者
                                                  ▼
                                        [ Redis Cluster DEL ]
                                         ├── 成功: 提交 MQ Offset (端到端延迟 < 50ms)
                                         └── 失败: 指数退避重试 ──► 死信队列告警补偿`
            },
            {
              type: 'text',
              content: '除一致性之外，高并发缓存必须构建抵御三大经典故障与两大隐形炸弹的立体防线：\n1. **缓存穿透（Penetration）**：恶意爬虫或非法 ID 查询 DB 和缓存都不存在的数据，流量直击数据库。解法：**布隆过滤器（Bloom Filter / RedisBloom）前置拦截** + 对空结果缓存短 TTL 空占位符（如 `""` 设 60s），避免无效流量穿透。\n2. **缓存击穿（Breakdown）**：某个超高频热点 Key（如爆款商品详情）在失效瞬间被数万并发同时打穿到 DB。解法：**分布式互斥锁（SingleFlight / Redisson 锁）只放行一个线程回源重建**，或者采用**逻辑过期（Logical Expiration）**——Redis 永不设置物理 TTL，在 Value 中封装 `expireTime`，读到过期数据时直接返回旧值并异步单线程刷新。\n3. **缓存雪崩（Avalanche）**：大量 Key 在同一秒集体过期，或 Redis 集群整片宕机。解法：所有 TTL 强制附加随机抖动（`baseTTL + random(0, 300s)`）、搭建 **Caffeine 本地 L1 + Redis 分布式 L2** 多级缓存，并配置 Sentinel/Resilience4j 熔断降级。'
            },
            {
              type: 'code',
              lang: 'lua',
              title: '生产级 Redis Lua 脚本：原子化安全解锁 + 令牌桶限流（规避非原子竞态）',
              content: `-- 1. 分布式锁安全释放脚本 (严格校验锁持有者 token，防止误删他人锁)
-- KEYS[1]: lock_key (如 "lock:sku:10086")
-- ARGV[1]: owner_token (UUID + threadId)
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
else
    return 0
end

-- 2. 高并发防击穿/防刷：原子化令牌桶限流脚本 (毫秒级精度)
-- KEYS[1]: rate_limit_key
-- ARGV[1]: capacity (桶容量, 如 100)
-- ARGV[2]: refill_rate_per_ms (每毫秒补充令牌数, 如 0.1 表示 100 QPS)
-- ARGV[3]: now_ms (当前时间戳毫秒)
-- ARGV[4]: requested (本次扣减数, 默认 1)
local capacity = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

local bucket = redis.call("HMGET", KEYS[1], "tokens", "last_refill")
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

if tokens == nil then
    tokens = capacity
    last_refill = now
else
    local elapsed = math.max(0, now - last_refill)
    tokens = math.min(capacity, tokens + elapsed * rate)
    last_refill = now
end

if tokens < requested then
    redis.call("HMSET", KEYS[1], "tokens", tokens, "last_refill", last_refill)
    redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / rate) * 2)
    return 0 -- 触发限流拒绝
else
    tokens = tokens - requested
    redis.call("HMSET", KEYS[1], "tokens", tokens, "last_refill", last_refill)
    redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / rate) * 2)
    return 1 -- 放行
end`
            }
          ]
        },
        {
          id: 'sec-25-4',
          heading: '四、BigKey 与 HotKey 生产治理全景',
          blocks: [
            {
              type: 'text',
              content: '即便没有缓存穿透和雪崩，线上 Redis 集群依然经常出现**单分片 CPU 100%、网卡跑满、客户端大量 ReadTimeout**，罪魁祸首 90% 是 **BigKey（大 Key）** 或 **HotKey（热 Key）**。\n\n**BigKey** 通常指 String 超过 10KB，或 Hash/List/Set/ZSet 元素超过 5,000 个（或整体序列化超过 10MB）。由于 Redis 命令执行单线程，一次 `HGETALL big_hash` 会瞬间占满网卡出口带宽，而一次直接 `DEL big_key` 会同步释放数百万个内存节点，阻塞主线程长达数百毫秒。**HotKey** 则是单个 Key 承受了超过单分片极限的 QPS（如明星官宣微博、头部主播直播间单品 QPS > 5 万），导致 Redis Cluster 流量极度倾斜，单个节点被打死进而引发整个集群故障切换风暴。'
            },
            {
              type: 'table',
              title: '表 25-3：BigKey 与 HotKey 的发现手段与根治方案矩阵',
              headers: ['治理对象', '精准探测手段', '紧急止血方案', '架构根治策略'],
              rows: [
                ['BigKey', '离线解析 RDB（`rdbtools`）；低峰期 `redis-cli --bigkeys`；单键查 `MEMORY USAGE key`', '严禁直接 `DEL`！改用 `UNLINK` 异步释放，或用 `HSCAN`/`SSCAN` 分批 `HDEL`/`SREM`；开启 `lazyfree-lazy-expire yes`', '业务拆分：大 Hash 按 `hash(field) % 100` 拆成 100 个子 Hash；大 JSON 压缩（LZ4/Gzip）或只存核心摘要字段'],
                ['HotKey', '代理层（Twemproxy/Codis/Proxy）实时 TopK 统计；Redis 4.0+ `redis-cli --hotkeys`（需开启 LFU 策略）；京东 `hotkey` 探测框架', '应用侧动态推送该 Key 至 JVM 本地缓存（Caffeine + 短 TTL 2~5s）直接拦截 99% 流量', 'Key 加盐多副本分散：`hotkey_{0..N}` 随机读，把单分片 QPS 均匀打散到整个 Cluster 的 N 个节点']
              ]
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业实战视角：多级缓存与 Lua 脚本的隐蔽坑点',
              content: '① 在使用 `Caffeine + Redis` 二级缓存时，切忌给热点本地缓存设置过长 TTL，必须配合 **Redis Pub/Sub 或 MQ 广播** 实现集群内各应用节点本地缓存主动失效；② 在 Redis Cluster 模式下执行 Lua 脚本或 `MGET`，所有涉及的 Key 必须落在同一个 Slot（槽位），否则会报错 `CROSSSLOT Keys in request don\'t hash to the same slot`——需使用 **Hash Tag** 语法如 `{order:1001}:detail` 与 `{order:1001}:items` 强制相同 Slot 路由。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么不能用 `KEYS *` 扫描大 Key，而 `SCAN` 迭代时如果刚好发生 Rehash 会怎样？',
                  a: '`KEYS *` 是一次性遍历整个全局哈希表，千万级 Key 会阻塞单线程数秒直接导致线上雪崩。`SCAN` 使用**高位进位加法（Reverse Binary Iteration）**遍历桶游标：即便在遍历过程中哈希表发生 2 倍扩容或 1/2 缩容，高位进位序保证扩容后拆分到新桶的槽位仍能被后续扫描访问到，**绝不会漏掉遍历期间一直存在的 Key**；代价是缩容或并发修改期间可能返回少量重复 Key，客户端需做好幂等去重。'
                },
                {
                  q: 'Redis 为什么默认推荐用 `allkeys-lfu` 替代传统的 `allkeys-lru` 淘汰策略？',
                  a: '传统近似 LRU 只看“最近一次访问时间”，如果后台离线任务突发扫过一批冷数据，会把真正的高频热点挤出缓存（缓存污染）。Redis 4.0 引入的 **LFU（Least Frequently Used）** 将 24 位 `lru` 字段拆为 16 位分钟级衰减时间戳（`ldt`）+ 8 位对数访问频次计数器（`logc`），结合衰减因子 `lfu-decay-time`，既能精准保护长期高频热点，又能在热点过气后自然衰减淘汰。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'mongodb-document-store',
      title: '26. MongoDB 文档存储、WiredTiger 与数据建模权衡',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '深入 WiredTiger B-Tree 与文档级 MVCC 并发引擎，掌握嵌套 vs 引用建模范式、副本集多数派语义与分片键设计。',
      tags: ['MongoDB', 'WiredTiger', '文档建模', 'ReplicaSet', 'Sharding'],
      books: ['《DDIA》Ch.2, Ch.3 & Ch.6', '《Database Internals》Part I & II'],
      enterpriseContext: '在电商多形态商品目录（SKU 动态属性）、内容发布系统（CMS）和车联网 IoT 遥测场景中，关系型数据库频繁 `ALTER TABLE` 加列或 7 张表 `JOIN` 会拖垮研发与查询效率；而盲目把 MongoDB 当 MySQL 用，滥用无界数组或分布式跨分片事务，同样会引发灾难性性能坍塌。',
      sections: [
        {
          id: 'sec-26-1',
          heading: '一、WiredTiger 存储引擎：B-Tree、MVCC 与文档级并发控制',
          blocks: [
            {
              type: 'text',
              content: '早期的 MongoDB（MMAPv1 引擎）因为只有库级/集合级粗粒度锁且无压缩，落下了“写并发差、吃磁盘”的恶名。自 MongoDB 3.2 全面切换至 **WiredTiger** 默认存储引擎后，其底层架构已进化为极具竞争力的现代事务型存储内核。\n\nWiredTiger 内部默认采用**面向内存优化的 B-Tree（区别于 InnoDB 聚簇索引，WiredTiger 集合数据文件本身按隐藏的 64 位 `RecordId` 组织成 B-Tree，`_id` 索引和其他二级索引都是独立 B-Tree 映射到 `RecordId`）**。写操作不再原地覆写磁盘页，而是采用 **MVCC（多版本并发控制）** 在内存更新链表中创建新版本，并在读取时基于快照（Snapshot）实现读写完全无锁阻塞。写-写并发控制下沉到了**文档级乐观并发控制（Document-Level Concurrency）**：在库/集合层级仅施加意向锁（Intent Lock `IS`/`IX`），只有当两个写操作同时修改同一篇文档时，后者才会检测到写冲突并在存储引擎内部自动透明重试。'
            },
            {
              type: 'diagram',
              title: '图 26-1：WiredTiger 写入路径、Checkpoint 与 Journal 持久化机制',
              content: `  应用写请求 (insert / update / delete)
         │
         ▼
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ WiredTiger Cache (默认物理内存的 50% - 1GB，保存解压后的 B-Tree 热页)    │
 │  • 文档级乐观锁 + MVCC 更新链 (读快照无锁穿透)                           │
 │  • 淘汰线程 (Eviction Worker): 脏页超 20% 阻塞应用线程强刷!              │
 └──────────────┬────────────────────────────────────────┬────────────────┘
                │ (1) 顺序追加 WAL 日志 (压缩)            │ (2) 每 60s 或 2GB 触发
                ▼                                        ▼
 ┌──────────────────────────────┐         ┌────────────────────────────────┐
 │ Journal (预写日志，每 100ms   │         │ Checkpoint (一致性数据快照)     │
 │ 或 j:true 时立即 fsync 落盘)  │         │  • 将脏页经 Snappy/Zstd 压缩    │
 │  -> 宕机重放最后一次         │         │    写入数据文件新空闲块 (COW)   │
 │     Checkpoint 之后的增量    │         │  • 原子切换 Root 元数据指针     │
 └──────────────────────────────┘         └────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '在存储效率上，WiredTiger 对数据块默认启用 **Snappy**（高吞吐低 CPU）或可选 **Zstd**（极高压缩比，可节省 60%~80% 磁盘）块压缩，并对所有 B-Tree 索引默认启用**前缀压缩（Prefix Compression）**。这带来了一个关键的内存计算认知：MongoDB 实例内存由 **WiredTiger Internal Cache（存储解压后的热页面）+ OS Filesystem Cache（存储磁盘上的压缩块）** 共同组成，切勿将 WiredTiger Cache 手动调大到物理内存的 80% 以上，否则会挤压 OS 文件缓存并引发 Swap 抖动。'
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 性能悬崖警告：WiredTiger Cache 脏页率与 Eviction 阻塞',
              content: 'WiredTiger 默认规定：当内存缓存总占比达到 **80%** 或脏页比例达到 **5%** 时，后台驱逐线程开始清理；一旦写入风暴导致脏页比例飙升至 **20%** 或总缓存达到 **95%**，**应用工作线程本身会被强制阻塞去协助淘汰脏页**，线上表现为所有读写 RT 从 2ms 突然飙升到数秒！监控面板中必须紧盯 `wiredTiger.cache.tracked dirty bytes` 与 `pages evicted by application threads`。'
            }
          ]
        },
        {
          id: 'sec-26-2',
          heading: '二、文档数据建模权衡：嵌套（Embedding）vs 引用（Referencing）',
          blocks: [
            {
              type: 'text',
              content: '关系型数据库建模遵循“第三范式（3NF）消除冗余”，而 MongoDB 建模的第一性原则是：**一起被高频读取的数据，尽量存放在同一篇文档里（Data that is accessed together should be stored together）**。单文档写操作天然满足 **ACID 原子性**，无需开启昂贵的分布式多文档事务，且一次磁盘随机 I/O 就能拿到完整业务聚合根。\n\n然而，MongoDB 有一条硬性红线：**单篇 BSON 文档大小绝对不能超过 16MB**。如果把“一篇爆款文章的所有评论”或“一个 IoT 设备一年的每秒传感器点位”全部用 `$push` 塞进同一篇文档的数组里，就会酿成经典的**无界数组反模式（Unbounded Array Anti-Pattern）**——不仅很快触碰 16MB 崩溃上限，而且文档每次膨胀扩容都伴随大量的内存拷贝、索引重写和全文档网络传输。'
            },
            {
              type: 'table',
              title: '表 26-1：MongoDB 企业级核心建模模式与关系基数选型指南',
              headers: ['关联基数', '推荐模式', '典型场景', '优势与核心限制'],
              rows: [
                ['1 : Few (1 ~ 数十)', '直接嵌套 (Embedding)', '用户收货地址、订单明细行（Order Items）', '单次 IO 读完、单文档天然 ACID；忌冗余频繁变更的大对象'],
                ['1 : Many (数百 ~ 数千)', '子集模式 (Subset Pattern) + 扩展引用', '电商商品页只内嵌最新 10 条精选评论，全量评论放独立集合', '把热文档压缩在 KB 级，大幅提高 WiredTiger 缓存命中率'],
                ['1 : Millions (百万级)', '父引用 (Parent-Referencing)', '系统审计日志、海量粉丝关注关系、超大规模评论区', '绝不在父文档保存子 ID 数组；由子文档存 `parent_id` 并建索引'],
                ['高频时序点位', '分桶模式 (Bucket Pattern)', 'IoT 设备温度采集（每小时/每 200 条打包成 1 篇文档）', '将文档数与索引体积压缩 100 倍，同时维护 `sum`/`count` 预聚合'],
                ['极少数超级大户', '离群值模式 (Outlier Pattern)', '普通人关注 50 人直接内嵌，大 V 设 `has_overflow: true` 外挂溢出集合', '防止 0.01% 的极端数据绑架 99.99% 普通文档的 Schema 设计']
              ]
            },
            {
              type: 'code',
              lang: 'json',
              title: '生产级建模实例：IoT 分桶模式 (Bucket Pattern) 与电商扩展引用 (Extended Reference)',
              content: `// 1. IoT 传感器分桶文档 (每小时/最多 200 个采样点打包，避免海量小文档撑爆内存索引)
{
  "_id": "sensor_8842_2026121310",
  "sensor_id": "sensor_8842",
  "bucket_start": { "$date": "2026-12-13T10:00:00Z" },
  "bucket_end":   { "$date": "2026-12-13T11:00:00Z" },
  "count": 180,
  "temp_sum": 4212.5,
  "temp_max": 26.8,
  "measurements": [
    { "ts": { "$date": "2026-12-13T10:00:05Z" }, "temp": 23.4, "humidity": 55 },
    { "ts": { "$date": "2026-12-13T10:00:25Z" }, "temp": 23.5, "humidity": 54 }
  ]
}

// 2. 订单文档采用 Extended Reference (只冗余高频读取、极少变更的快照字段，避免 $lookup)
{
  "_id": "ORD-20261213-9001",
  "customer": {
    "customer_id": "U-7712",
    "name": "张明",           // 冗余快照：展示订单列表无需 JOIN users 集合
    "tier": "VIP_GOLD"
  },
  "items": [                  // 1:Few 嵌套：单订单通常 < 20 件 SKU，天然支持单文档原子扣减/退款标记
    { "sku_id": "SKU-101", "title": "机械键盘 Pro", "qty": 1, "unit_price_cents": 89900 }
  ],
  "total_cents": 89900,
  "status": "PAID",
  "created_at": { "$date": "2026-12-13T10:15:30Z" }
}`
            }
          ]
        },
        {
          id: 'sec-26-3',
          heading: '三、Replica Set 多数派一致协议与 Sharded Cluster 分片键艺术',
          blocks: [
            {
              type: 'text',
              content: 'MongoDB 高可用基石是 **Replica Set（副本集，生产至少 3 节点 PSS 架构）**。其底层选举协议（PV1）高度借鉴了 **Raft 算法**（带心跳、任期 `term` 和基于 `optime` 新鲜度的多数派投票）。主节点（Primary）将所有写操作记录到幂等的固定大小集合 **`local.oplog.rs`** 中，从节点（Secondary）通过长轮询异步拉取并重放 Oplog。\n\n在分布式容错语境下，**Write Concern（写关注）与 Read Concern（读关注）的组合**决定了业务是否会遭遇“已确认写入丢失”或“脏读已回滚数据”：\n- 若仅配置 `w: 1`，主节点落内存即返回成功；若此时主节点断电，未同步到从节点的写入在选出新主后会发生 **Rollback（回滚丢失）**。\n- 生产核心业务必须配置 **`w: "majority"` + `j: true`**（大多数节点持久化写入 Journal 才返回成功）配合 **`readConcern: "majority"`**（只读取已被多数派确认的数据快照，绝不读到未来可能回滚的脏数据）。需要严格线性一致性时才按需对个别查询指定 `readConcern: "linearizable"`（主节点需与多数派再做一轮心跳确认自己仍是合法主）。'
            },
            {
              type: 'diagram',
              title: '图 26-2：MongoDB Sharded Cluster 路由与分片键数据分布对比',
              content: `                  [ 业务应用 Driver ]
                           │
                           ▼
               [ mongos 路由层 (无状态) ] ◄── 缓存路由表 ── [ Config Server RS (CSRS 3节点) ]
                 ┌─────────┴─────────┐
                 ▼                   ▼
        [ Shard 1 (PSS) ]    [ Shard 2 (PSS) ]  ...  [ Shard N (PSS) ]
        Chunk [A..M]         Chunk [M..Z]       (Balancer 后台均衡 Chunk 128MB)

  ┌──────────────────────────────┬──────────────────────────────────────────┐
  │ Ranged 范围分片 (如 createdAt) │ Hashed 哈希分片 (如 { userId: "hashed" }) │
  ├──────────────────────────────┼──────────────────────────────────────────┤
  │ + 范围查询定向路由到少量分片   │ + 写流量绝对均匀打散到全部 N 个分片       │
  │ - 单调递增键导致所有新写入     │ - 范围查询必须广播到全部分片              │
  │   全部砸在最后 1 个热分片上!   │   (Scatter-Gather 广播风暴!)              │
  └──────────────────────────────┴──────────────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '当单副本集写入吞吐或磁盘容量见顶（通常超过 2~4TB 或单机 IOPS 瓶颈），需要部署 **Sharded Cluster（分片集群）**。分片集群成败的 80% 取决于 **Shard Key（分片键）** 的选择。一个优秀的分片键必须同时权衡**高基数（High Cardinality，避免 Jumbo Chunk 无法分裂）**、**低写入聚集（避免单调递增键如 `ObjectId`/`timestamp` 造成写热点）**以及**查询隔离性（Query Isolation，常见查询条件必须包含分片键前缀，避免 `mongos` 向所有分片发起 Scatter-Gather 广播）**。\n\n在多租户 SaaS 或大型电商订单中，最佳实践往往不是单纯的 Hashed 或 Ranged，而是**复合分片键（Compound Shard Key）**，例如 `{ tenant_id: "hashed", created_at: 1 }` 或 `{ user_id: 1, order_id: 1 }`：前者靠租户/用户维度把海量并发写入均匀打散，后者保留同一用户时间序的局部性，使得“查某用户近 3 个月订单”精准命单个分片！'
            },
            {
              type: 'code',
              lang: 'javascript',
              title: 'MongoDB 生产级分片初始化与强一致读写会话 (mongosh / Driver 模式)',
              content: `// 1. 启用分片并配置复合分片键 (规避单调热点，同时保证按租户查询精准路由)
sh.enableSharding("saas_orders");
db.getSiblingDB("saas_orders").orders.createIndex({ tenant_id: "hashed", created_at: 1 });
sh.shardCollection("saas_orders.orders", { tenant_id: "hashed", created_at: 1 });

// 2. 带因果一致 (Causal Consistency) + 多数派读写的会话操作
const session = db.getMongo().startSession({ causalConsistency: true });
const ordersCol = session.getDatabase("saas_orders").orders;

// 写入：多数派落盘 Journal 才确认，杜绝主节点故障回滚丢数据
ordersCol.insertOne(
  {
    tenant_id: "T-2099",
    order_no: "ORD-88921",
    amount_cents: 19900,
    status: "CREATED",
    created_at: new Date()
  },
  { writeConcern: { w: "majority", j: true, wtimeout: 5000 } }
);

// 紧接着从 Secondary 读自己的写 (依托 session clusterTime 与 majority 快照)
const doc = ordersCol.findOne(
  { tenant_id: "T-2099", order_no: "ORD-88921" },
  {
    readConcern: { level: "majority" },
    readPreference: "secondaryPreferred"
  }
);
session.endSession();`
            }
          ]
        },
        {
          id: 'sec-26-4',
          heading: '四、企业级甜蜜区与反模式红线',
          blocks: [
            {
              type: 'text',
              content: '尽管 MongoDB 4.0 支持了副本集多文档 ACID 事务、4.2 支持了分布式跨分片 2PC 事务，但这绝不意味着应该把 MongoDB 当作关系型核心账务库使用。分布式事务在 MongoDB 中会显著拉长锁持有时间、放大 WiredTiger Cache 压力并受限于 60 秒默认事务超时和 Oplog 条目大小限制。\n\n架构师必须清晰划定 MongoDB 的**甜蜜区（Sweet Spot）**与**禁用红线（Anti-Patterns）**。'
            },
            {
              type: 'list',
              ordered: false,
              title: 'MongoDB 企业选型黄金守则',
              items: [
                '**✅ 极佳甜蜜区——多态商品目录（Product Catalog）与 CMS**：手机有 CPU/屏幕参数，服装有尺码/面料，用 BSON 文档天然表达异构属性，无需 EAV 实体属性表或频繁 DDL 锁表。',
                '**✅ 极佳甜蜜区——用户画像、活动流水与高吞吐 IoT 遥测**：单文档聚合根 + 分桶模式，轻松支撑十万级写 TPS 与低延迟按主键/时间范围回查。',
                '**✅ 极佳甜蜜区——业务快照归档与订单宽表**：下单瞬间将商品、促销、用户地址完整固化为不可变文档，天然隔离后续上游信息修改。',
                '**🚫 严格反模式——核心金融总账与多表强一致资金清算**：涉及账户表、流水表、冻结表、额度表跨实体严格借贷平衡与复杂多表 JOIN 核对，应坚决交给 PostgreSQL / MySQL / TiDB。',
                '**🚫 严格反模式——重度 `$lookup` 联表分析与全文分词检索**：频繁跨集合 `$lookup`（特别是分片集合）性能断崖下跌；模糊分词检索请交由 Elasticsearch，海量聚合报表请交由 ClickHouse/Doris。'
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '副本集部署 3 节点时，为了省钱把第 3 个节点换成仅投票不存数据的 Arbiter（PSA 架构）有什么致命隐患？',
                  a: '在 **PSA（Primary-Secondary-Arbiter）** 架构下，一旦唯一的 Secondary 数据节点宕机维护，集群虽然还能靠 Primary + Arbiter 保持主节点存活（2/3 票），但 **`w: "majority"` 写操作会永久阻塞卡死**，因为需要 2 个数据节点确认才算多数派落盘！更糟的是，Primary 无法推进 `majority commit point`，导致 WiredTiger 内存里的脏页和快照无法释放，最终触发 Cache 写满雪崩。生产强一致场景严禁使用 PSA，必须部署完整的 3 数据节点 **PSS**。'
                },
                {
                  q: 'MongoDB 索引和 MySQL InnoDB 的聚簇索引有什么本质差异？对覆盖查询有何影响？',
                  a: 'MySQL InnoDB 表数据直接挂在主键 B+Tree 叶子节点上（聚簇索引），二级索引叶子存主键值；而 MongoDB WiredTiger 默认表集合按内部隐式 `RecordId` 组织，连 `_id` 主键索引本身也是一棵独立二级索引。如果查询字段全部包含在某个复合索引内，且显式排除 `_id`（如 `{ _id: 0, status: 1, amount: 1 }`），MongoDB 可实现 **Covered Query（覆盖索引，`totalDocsExamined: 0`）**，完全不回查主数据文件，性能可提升 5~10 倍。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'elasticsearch-search-sync',
      title: '27. Elasticsearch 倒排索引、近实时检索与异构数据同步',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '吃透 Lucene 倒排索引与 FST 内存加速原理、NRT Refresh/Translog 写入链路、深度分页 OOM 治理与企业级 CQRS 异构同步方案。',
      tags: ['Elasticsearch', 'Lucene', 'FST', 'NRT', '深度分页', 'CQRS'],
      books: ['《DDIA》Ch.3 & Ch.11', '《Elasticsearch 权威指南》'],
      enterpriseContext: '在亿级商品多条件筛选、日志链路检索与订单多维模糊查询中，MySQL 的 `LIKE \'%keyword%\'` 会直接退化为全表扫描并拖垮核心交易库。Elasticsearch 成为标配检索引擎，但架构师常因滥用 `from=100000` 深度分页打爆 JVM 堆内存，或采用“代码双写 MySQL + ES”引发灾难性的索引数据不一致。',
      sections: [
        {
          id: 'sec-27-1',
          heading: '一、Lucene 底层解剖：倒排索引、FST、Roaring Bitmap 与 Doc Values',
          blocks: [
            {
              type: 'text',
              content: 'Elasticsearch 的每个分片（Shard）底层都是一个独立的 **Apache Lucene** 实例。为什么 ES 能在十亿篇文档中 20ms 内完成多关键词组合检索，而 B+Tree 做不到？秘诀在于 **倒排索引（Inverted Index）** 与面向检索/聚合分离的混合存储布局。\n\n当一篇文本写入 ES 时，首先经过 **Analyzer（分析器）**：`Character Filter`（去 HTML 标签） -> `Tokenizer`（分词器，中文生产常用 `ik_max_word` 写入、`ik_smart` 查询） -> `Token Filter`（转小写、去停用词、同义词扩展），产出词项列表（Terms）。Lucene 将所有词项按字典序排列写入磁盘文件 **Term Dictionary（`.tim`）**，每个 Term 指向对应的 **Posting List（倒排链，`.doc`/`.pos`）**，记录包含该词的有序 DocID 集合、词频（TF）与词偏移位置（Positions）。\n\n如果直接二分查找磁盘上的 Term Dictionary，面对数千万个词项仍需要多次磁盘寻道。因此 Lucene 引入了常驻内存的 **Term Index（`.tip`）——采用 FST（Finite State Transducer，有限状态转换器）数据结构**。FST 将所有词项的公共前缀和后缀极致压缩成有向无环图，仅占原词典极小内存，输入一个词即可在内存 O(词长) 时间内直接定位它在 `.tim` 磁盘块上的精确偏移量，最多 **1 次磁盘 I/O** 完成检索！'
            },
            {
              type: 'diagram',
              title: '图 27-1：Lucene 倒排索引 (FST + Posting List) 与列存 Doc Values 协同结构',
              content: `  查询词: "分布式"
      │
      ▼
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ 1. Term Index (.tip) — FST 有向无环状态机 (常驻 OS Cache / 堆外内存)     │
 │    [分] ─► [布] ─► [式] ──► 直接输出磁盘块偏移 Offset = 0x4A20           │
 └──────────────────────────────────────┬──────────────────────────────────┘
                                        │ 仅需 1 次磁盘顺序读
                                        ▼
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ 2. Term Dictionary (.tim) — 按前缀块压缩的词项字典 (磁盘)                │
 │    "分布式" ─► 指向 Posting List 偏移 ──┐                               │
 └─────────────────────────────────────────┼───────────────────────────────┘
                                           ▼
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ 3. Posting List (.doc) — 有序 DocID 集合 + 跳表 (SkipList)               │
 │    • 磁盘存储: 增量编码 (Delta) + FOR (Frame of Reference) 按 256 整数分块│
 │    • 热门 Filter 缓存: Roaring Bitmap (按高 16 位分桶: Array/Bitset/Run) │
 │    • 多条件 AND/OR 交并集: 跳表跳过无效块 / CPU 位运算极速求交!           │
 └─────────────────────────────────────────────────────────────────────────┘

 ┌─────────────────────────────────────────────────────────────────────────┐
 │ 4. 正排列存 Doc Values (.dvd) — 为 sort / aggs / script 专属设计         │
 │    DocID -> price / category_id / create_time (磁盘列存, 靠 OS Cache 加速)│
 │    ⚠️ Text 分词字段默认无 Doc Values，禁止对其开 Fielddata (必引发 OOM!) │
 └─────────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'text',
              content: '对于多个 `filter` 过滤条件（如 `status=PAID AND city=SHANGHAI AND price>=500`）求交集，Lucene 将高频过滤器的 Posting List 缓存为 **Roaring Bitmap**。它把 32 位整型 DocID 拆成高 16 位（最多 65536 个 Container 桶）和低 16 位：桶内元素少于 4096 时用有序 `short[]` 数组（最多 8KB），超过 4096 时自动转为 `Bitmap`（固定 8KB），连续区间转为 `RunContainer`，既将内存压缩了一个数量级，又能利用 CPU `AND/OR` 位运算在微秒级完成百万文档交并集。\n\n而当业务需要执行 `sort`（排序）或 `aggs`（聚合统计）时，倒排索引（Term -> DocID）无能为力，必须根据 DocID 快速取出字段值。Lucene 在写入时额外构建了一份面向磁盘的列式正排结构 **Doc Values**（对 `keyword`/`long`/`date` 默认开启），完全依赖操作系统 Filesystem Cache 零堆内存加载；唯有 `text` 分词字段无法建 Doc Values，若错误地给 `text` 开启 `fielddata: true`，ES 会将全量词项倒排反解加载进 JVM Heap，极易瞬间打爆 GC 引发节点离线！'
            }
          ]
        },
        {
          id: 'sec-27-2',
          heading: '二、近实时（NRT）写入路径：Buffer、Refresh、Translog 与 Merge',
          blocks: [
            {
              type: 'text',
              content: '为什么文档写入 ES 成功返回后，立刻搜索可能查不到，必须等待约 1 秒后才可见？这源于 ES 的 **近实时（Near Real-Time, NRT）** 设计权衡。Lucene 倒排索引文件（Segment）一旦生成便是**严格不可变（Immutable）**的，这带来了天然无锁并发读、OS Cache 高效缓存以及极高压缩比，但也意味着不能每来一条写入就同步 `fsync` 刷盘生成新 Segment，否则磁盘 IOPS 会瞬间归零。'
            },
            {
              type: 'diagram',
              title: '图 27-2：Elasticsearch NRT 写入链路（Indexing Buffer -> Refresh -> Translog -> Flush）',
              content: `  客户端写入 (PUT /orders/_doc/101)
         │  Routing: hash(_routing or _id) % num_primary_shards
         ▼
 ┌───────────────────────── Primary Shard ─────────────────────────────────┐
 │                                                                         │
 │  (1) 双写内存与预写日志:                                                 │
 │      ├──► [ In-Memory Indexing Buffer ]  (不可搜索)                      │
 │      └──► [ Translog (磁盘 WAL) ] ──► 默认每请求 fsync (保证不丢数据!)    │
 │                     │                                                   │
 │  (2) Refresh (默认每 1s 触发，写入吞吐场景可调至 30s)                     │
 │                     ▼                                                   │
 │      [ OS Filesystem Cache 中的新 Segment ] ◄── 此刻起【近实时可搜索】!   │
 │                     │                                                   │
 │  (3) Flush (默认每 30min 或 Translog 达 512MB)                           │
 │                     ▼                                                   │
 │      触发 Lucene Commit ──► 所有缓存 Segment fsync 落盘 + 清空旧 Translog │
 │                     │                                                   │
 │  (4) 后台 Segment Merge (后台持续合并小 Segment 成大 Segment)             │
 │      • 物理剔除 .del 墓碑标记的已删除/旧版本文档                          │
 │      • ⚠️ 频繁 UPDATE/DELETE 会导致大量 .del 与重度 Merge IO 风暴!        │
 └─────────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 写入吞吐翻倍调优秘籍（日志/离线灌数场景）',
              content: '对于日志采集或全量重索引（Reindex）等非即时搜索场景，可通过动态调整三大参数让写入吞吐提升 **3~5 倍**：① 将 `index.refresh_interval` 从 `1s` 调大到 `30s` 或灌数期临时设为 `-1`（减少小 Segment 生成与 Merge 压力）；② 将 `index.translog.durability` 设为 `async` 并配合 `sync_interval: 5s`（牺牲至多 5 秒宕机容忍换取摆脱单请求 `fsync` 瓶颈）；③ 全量灌数阶段临时设置 `number_of_replicas: 0`，灌完后再恢复副本数。'
            }
          ]
        },
        {
          id: 'sec-27-3',
          heading: '三、深度分页 OOM 陷阱与 `search_after` + PIT 终极解法',
          blocks: [
            {
              type: 'text',
              content: '在分布式 ES 集群中，一个索引往往分布在多个主分片（例如 10 个分片）上。当业务请求第 10,000 页（`from: 100000, size: 10`）时，协调节点（Coordinating Node）并不知道全局第 100,001~100,010 条文档分别落在哪几个分片。因此，它必须向 **10 个分片同时下发查询，要求每个分片都在本地排好序并返回前 `from + size = 100,010` 条元数据**！协调节点收到 `10 × 100,010 = 1,000,100` 条记录后在 JVM 堆内存里建堆归并排序，最后丢弃前 100 万条只返回 10 条！\n\n这会导致协调节点 CPU 与 JVM Heap 呈 `O(shards × (from + size))` 爆炸式膨胀，极易引发 Full GC 甚至整节点 OOM 宕机。因此 ES 默认强制限制 `index.max_result_window = 10000`，**生产绝对禁止盲目调大该参数**。'
            },
            {
              type: 'table',
              title: '表 27-1：Elasticsearch 三种分页方案对比与生产适用边界',
              headers: ['分页方案', '底层原理', '支持随机跳页', '内存/资源开销', '生产推荐场景'],
              rows: [
                ['`from + size`', '各分片取前 `from+size` 条回协调节点全局归并', '是', '随页深线性爆炸（严禁超 10,000）', '常规 C 端搜索前 50~100 页（配合产品限制最大页码）'],
                ['`Scroll API`', '在各分片保存历史 Segment 快照上下文游标', '否（仅向后滚）', '长期持有旧 Segment 阻止 Merge，极其吃文件句柄与内存', '已官方弃用于实时检索，仅用于离线全量导出/Reindex'],
                ['`search_after + PIT`', '用上一页最后一条的排序值做过滤下推 + Point in Time 轻量快照', '否（支持流式翻页）', '极低（各分片每页只返回 `size` 条，内存恒定 O(size)）', '实时业务无限滚动下拉列表、大数据集稳定深度遍历（首选！）']
              ]
            },
            {
              type: 'code',
              lang: 'json',
              title: '生产级 ES DSL：Filter 缓存加速 + PIT 配合 search_after 无痛深度分页',
              content: `// Step 1: 创建 Point in Time (PIT) 轻量快照，防止翻页期间因新写入导致数据重复或漂移
POST /orders_v2/_pit?keep_alive=2m
// 响应返回: { "id": "46ToAwMDaWR5BXV1aWQy..." }

// Step 2: 结合 bool.filter (走 Roaring Bitmap 缓存，不算相关度 _score) + search_after 查询
POST /_search
{
  "size": 20,
  "pit": {
    "id": "46ToAwMDaWR5BXV1aWQy...",
    "keep_alive": "2m"
  },
  "query": {
    "bool": {
      "must": [
        { "match": { "item_title": { "query": "降噪耳机", "operator": "and" } } }
      ],
      "filter": [
        { "term": { "merchant_id": "M-9901" } },
        { "range": { "created_at": { "gte": "2026-11-01T00:00:00Z" } } }
      ]
    }
  },
  "sort": [
    { "created_at": "desc" },
    { "_shard_doc": "desc" }      // PIT 自动附加的唯一 tie-breaker，杜绝同时间戳丢数据
  ],
  "search_after": [1765612800000, 4294967299],  // 填入上一页最后一条文档的 sort 数组
  "track_total_hits": false       // 不需要精确统计百万总数时关闭，可提速 30%~60%
}

// Step 3: 翻页结束后显式释放 PIT，避免残留快照资源
DELETE /_pit
{ "id": "46ToAwMDaWR5BXV1aWQy..." }`
            }
          ]
        },
        {
          id: 'sec-27-4',
          heading: '四、企业级 CQRS 异构数据同步与零停机 Mapping 演进',
          blocks: [
            {
              type: 'text',
              content: '在企业实战中，MySQL/PostgreSQL 是事务真相源（Source of Truth），Elasticsearch 是面向查询的读视图（CQRS Read Model）。新手最容易犯的架构级错误是在业务代码里直接**双写（写完 MySQL 调 ES REST API）**：一旦 MySQL 事务最终回滚、或 ES 网络抖动超时、或两个并发线程对同一订单的修改乱序到达 ES（T1 写入晚于 T2 到达），就会留下**永久性数据错乱**。\n\n工业界标准解法是构建 **`MySQL/PG -> Debezium/Canal -> Kafka -> Bulk Consumer -> ES`** 异步 CDC 同步管道，并叠加**三大工程保底机制**：\n1. **分区保序**：Kafka 生产者严格以聚合主键（如 `order_id`）作为 Partition Key，确保同一实体的变更严格落入同一分区顺序消费。\n2. **乐观外部版本号防乱序（`version_type=external`）**：写入 ES 时附带数据库单调递增的 `version` 列（或毫秒级时间戳/Binlog LSN）。ES 仅当新传入的版本号 **严格大于** 当前索引文档版本时才接受覆盖；若因网络重传或并发补偿发来旧版本，ES 自动返回 `409 Version Conflict` 并由消费者安全忽略！\n3. **Index Alias 零停机切换**：ES 的字段类型（如把 `keyword` 改成 `text`）与主分片数不可原地修改。生产环境应用代码永远只访问**索引别名（Alias，如 `orders_read`）**，变更 Mapping 时新建 `orders_v2` -> 双写/Reindex 增量追平 -> 原子 API 瞬间切换 Alias 指向新索引。'
            },
            {
              type: 'diagram',
              title: '图 27-3：MySQL -> ES 企业级 CQRS 异构同步与外部版本防乱序管道',
              content: `  [ 交易系统 ] ──► [ MySQL (真相源) ] (字段含单调递增 row_version)
                         │
              Binlog ROW 实时捕获 (零业务代码侵入)
                         ▼
                 [ Debezium / Canal ]
                         │
              Key = order_id 哈希分区 (单实体严格保序)
                         ▼
                   [ Apache Kafka ]
                         │
              批量拉取 (如 500 条/批 或 200ms 攒批)
                         ▼
              [ ES Sync Worker (聚合宽表拼装) ]
                         │
              _bulk API: { index: { _index: "orders_write", _id: "1001",
                                    version: 15, version_type: "external" } }
                         ▼
              [ Elasticsearch Cluster ]
               ├── 当前文档 version < 15 ──► 200 OK 写入成功
               └── 当前文档 version >= 15 ──► 409 Conflict (旧消息安全丢弃!)`
            },
            {
              type: 'code',
              lang: 'json',
              title: 'Bulk API 外部版本控制防乱序覆写 + Index Alias 原子无缝切换',
              content: `// 1. ES Bulk 写入请求体 (NDJSON 格式：每行结尾必须有换行符，附带 external 版本号防旧消息覆写)
POST /orders_write/_bulk
{ "index": { "_id": "ORD-9001", "version": 12, "version_type": "external" } }
{ "order_id": "ORD-9001", "status": "SHIPPED", "amount_cents": 89900, "updated_at": "2026-12-13T10:30:00Z" }
{ "delete": { "_id": "ORD-9002", "version": 7, "version_type": "external" } }

// 2. 零停机重建索引后的原子别名切换 (单次调用原子完成解绑旧索引 + 绑定新索引，无瞬间断流)
POST /_aliases
{
  "actions": [
    { "remove": { "index": "orders_v1", "alias": "orders_read" } },
    { "add":    { "index": "orders_v2", "alias": "orders_read" } }
  ]
}`
            },
            {
              type: 'qa',
              items: [
                {
                  q: 'ES 中 `must` 和 `filter` 都能过滤数据，为什么生产上非全文匹配条件一律强烈建议放进 `filter`？',
                  a: '两者有两大天壤之别：① **`must` 会计算每篇命中文档的 BM25 相关性得分 `_score`**，涉及大量浮点对数运算；而 `filter` 完全跳过算分（仅判断 Yes/No），CPU 开销剧降；② **`filter` 自动享受 Lucene Node Query Cache（基于 Roaring Bitmap）缓存**，重复命中的精确过滤条件（如 `status="ACTIVE"`、`tenant_id=100`）可直接内存位图复用，性能往往相差 5~10 倍。'
                },
                {
                  q: '单分片（Shard）应该规划多大？分片越多查询就一定越快吗？',
                  a: '绝对不是！分片过多会带来灾难性的 **Oversharding（分片爆炸）**：每个分片都是一个完整的 Lucene 实例，会占用固定 JVM Heap 元数据、文件句柄和线程队列，同时拖慢 Master 集群状态（Cluster State）广播。Elastic 官方及大型生产实践的黄金经验是：**单个分片大小控制在 10GB~50GB 之间**（检索型偏 20~30GB，日志型偏 40~50GB），单节点每 GB JVM Heap 承载的分片数不超过 20 个，且 JVM Heap 切勿超过 **31GB**（超过 32GB 会导致 JVM 指针压缩 `CompressedOops` 失效，实际可用对象反而变少）。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'olap-newsql-landscape',
      title: '28. OLAP 列式数仓 (ClickHouse/Doris)、NewSQL (TiDB) 与选型全景',
      difficulty: '专家',
      readTime: '35 分钟',
      summary: '从行存 vs 列存与 SIMD 向量化切入，透视 ClickHouse、Doris/StarRocks、TiDB NewSQL 与专用图/时序库边界，构建企业混合存储决策模型。',
      tags: ['ClickHouse', 'Apache Doris', 'TiDB', '列式存储', 'Multi-Raft', '选型矩阵'],
      books: ['《DDIA》Ch.3, Ch.7 & Ch.9', '《Database Internals》Part II'],
      enterpriseContext: '业务增长到日增十亿级埋点与百亿级历史订单后，MySQL 分库分表运维苦不堪言，且无法在秒级跑出“近 30 天各渠道转化漏斗”。现代后端架构必须超越单一关系库，精准组合 OLTP、OLAP 列存数仓、分布式 NewSQL 以及图/时序专精引擎。',
      sections: [
        {
          id: 'sec-28-1',
          heading: '一、行存 vs 列存与向量化 SIMD：为什么 OLAP 能快 100 倍？',
          blocks: [
            {
              type: 'text',
              content: '一张包含 100 个字段、10 亿行的宽表，若要执行 `SELECT region, SUM(amount) FROM orders WHERE dt >= \'2026-11-01\' GROUP BY region`，为什么 MySQL/PG 要跑数分钟甚至把磁盘打死，而 ClickHouse/Doris 只需 **0.3 秒**？核心差距来自**存储布局与 CPU 执行引擎的代差**：\n\n1. **极致的列裁剪（Projection Pruning）**：行存（OLTP）把一整行的 100 个列连续存放在磁盘页中，为了算 3 个字段必须把另外 97 个无关列（含大文本 JSON）全部读入内存，I/O 浪费高达 97%。列存（OLAP）将每一列独立存成连续文件，查询只读取 `dt`、`region`、`amount` 三个列文件，**I/O 直接缩减 1~2 个数量级**。\n2. **超高列压缩比**：同一列的数据类型一致且高度重复（如 `region` 只有 34 个省市、时间戳相邻差值极小）。列存可以施加 **字典编码（Dictionary）+ RLE（游程编码）+ Delta 编码 + LZ4/ZSTD**，轻松实现 **5x~20x** 的压缩率，进一步降低磁盘与内存带宽瓶颈。\n3. **向量化执行与 SIMD 指令集**：传统火山模型（Volcano Model）逐行调用 `next()` 虚函数，CPU 分支预测失败率高且无法利用指令流水线。现代列存引擎将每列数据按 **列块（Block / Vector，如 4096~65536 行连续数组）** 塞入 CPU L1/L2 缓存，在紧凑 `for` 循环中触发 **SIMD（AVX2 / AVX-512）单指令多数据流**，单个时钟周期同时对 8~16 个整数做比较或累加，计算吞吐暴增 10 倍以上！'
            },
            {
              type: 'diagram',
              title: '图 28-1：OLTP 行式存储 vs OLAP 列式存储与 SIMD 向量化计算对比',
              content: `  逻辑表 (10 亿行 × 100 列):  [id | dt | region | amount | ...96个冗余宽列...]

  ┌── OLTP 行存 (MySQL/PG) ────────────────────────────────────────────────┐
  │ Page 1: [Row1 全100列][Row2 全100列][Row3 全100列]  (整行加载，I/O 爆炸) │
  │ 执行引擎: 逐行 next() 虚函数调度 -> CPU L1 Cache 极易失效                │
  └────────────────────────────────────────────────────────────────────────┘

  ┌── OLAP 列存 (ClickHouse / Doris / StarRocks) ──────────────────────────┐
  │ dt.bin:     [20261101, 20261101, ...] ─► Delta + RLE 压缩 15x          │
  │ region.bin: [BJ, BJ, SH, SH, SZ, ...] ─► 字典编码 + ZSTD 压缩 12x       │
  │ amount.bin: [120, 350, 80, 990, ...]  ─► 仅读此 3 列，跳过其余 97 列!    │
  │ 执行引擎: 按 8192 行整列数组送入 AVX-512 SIMD 寄存器单周期并行累加!       │
  └────────────────────────────────────────────────────────────────────────┘`
            }
          ]
        },
        {
          id: 'sec-28-2',
          heading: '二、ClickHouse MergeTree 哲学与 Apache Doris / StarRocks 实时数仓',
          blocks: [
            {
              type: 'text',
              content: '**ClickHouse** 是单表极速分析的王者，其核心引擎族 **`MergeTree`** 采用了类似 LSM-Tree 的不可变数据分片哲学：每次 `INSERT` 都会按 `PARTITION BY` 和 `ORDER BY` 排序后，在磁盘生成一个全新的、不可变的有序目录称为 **Data Part**，后台线程持续将多个小 Part 异步合并（Merge）成大 Part。为省去庞大主键内存，MergeTree 采用**稀疏主键索引（Sparse Primary Index）**——默认每 `8192` 行（1 个 Granule 粒度）才抽样记录 1 条索引项进内存 `primary.idx`，十亿行表主键索引仅占几 MB，查询时用二分定位 Granule 区间后再并行顺序扫描。\n\n然而，使用 ClickHouse 必须敬畏两大铁律：\n1. **批量写入哲学（Batch-Write）**：每次插入至少攒批 **10,000 ~ 100,000 行**（每秒不超过 1 次 `INSERT`）。如果像 MySQL 一样逐行高频 `INSERT`，瞬间会制造数万个小 Part，压垮后台 Merge 线程并直接抛异常 `Too many parts (300)` 拒绝写入！\n2. **单行 UPDATE/DELETE 是性能毒药**：ClickHouse 的 `ALTER TABLE ... UPDATE/DELETE`（称为 Mutation）并非原地改一行，而是**异步重写命中的整个 Data Part 磁盘文件**！对高频变更数据（如订单状态流转），应使用 **`ReplacingMergeTree`** 追加新版本行，但需牢记：**去重仅在后台不定时的 Merge 时才真正执行**，查询时必须使用 `FINAL` 关键字或 `argMax(col, version)` 聚合才能保证严格去重视图。'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'ClickHouse ReplacingMergeTree 生产建表 + 精准去重查询 (规避单行 UPDATE 陷阱)',
              content: `-- 1. 建表：按月分区 + 按高频过滤/低基数在前排序 (极大压缩稀疏索引扫描范围)
CREATE TABLE analytics.order_events (
    tenant_id   UInt32,
    event_date  Date,
    order_id    UInt64,
    status      LowCardinality(String),   -- 低基数字符串自动字典编码，提速且省空间
    amount_cent Int64,
    version     UInt64,                   -- 单调递增版本号 (如更新时间戳毫秒)
    is_deleted  UInt8 DEFAULT 0           -- 逻辑删除标记，彻底避免 ALTER DELETE Mutation
)
ENGINE = ReplacingMergeTree(version)
PARTITION BY toYYYYMM(event_date)
ORDER BY (tenant_id, event_date, order_id)
SETTINGS index_granularity = 8192;

-- 2. 正确查询方式：使用 argMax 替代昂贵的 FINAL (在多核并行聚合下性能比 FINAL 高 3~5 倍)
SELECT
    status,
    count()               AS order_cnt,
    sum(latest_amount)    AS gmv_cents
FROM (
    SELECT
        order_id,
        argMax(status, version)      AS status,
        argMax(amount_cent, version) AS latest_amount,
        argMax(is_deleted, version)  AS deleted
    FROM analytics.order_events
    WHERE tenant_id = 10086
      AND event_date BETWEEN '2026-11-01' AND '2026-11-30'
    GROUP BY order_id
    HAVING deleted = 0
)
GROUP BY status;`
            },
            {
              type: 'text',
              content: '正是由于 ClickHouse 在**高并发点查、实时行级 UPSERT 更新、多表复杂 JOIN（缺乏完善的分布式 Shuffle CBO 优化器）**和运维扩缩容（加节点不自动重平衡历史数据）上的短板，新一代 MPP 实时分析引擎 **Apache Doris / StarRocks** 在国内中大型企业迅速崛起。\n\nDoris / StarRocks 采用极简的 **FE（Frontend，基于 BDBJE/Raft 维护元数据与 CBO 成本优化器）+ BE（Backend，全向量化 C++ 列存计算与存储节点）** 架构，原生兼容 MySQL 协议；不仅支持 **Unique Key Merge-on-Write（写时标记删除位图，读时零去重开销、完美支持实时 Flink CDC Upsert）**，还内置了 **Colocate Join（同分布本地关联）**、智能同步/异步物化视图与上千 QPS 的高并发联邦查询能力，成为构建“湖仓一体 + 实时报表”的首选底座。'
            }
          ]
        },
        {
          id: 'sec-28-3',
          heading: '三、NewSQL（TiDB / CockroachDB）与专用图/时序数据库边界',
          blocks: [
            {
              type: 'text',
              content: '当核心 OLTP 业务突破单机 MySQL 极限（单表超 1 亿行或写入超 3 万 TPS），传统做法是引入 ShardingSphere/MyCat 手动**分库分表**，但这会瞬间丧失跨分片 ACID 事务、跨分片聚合排序，且未来二次扩缩容（Resharding）堪称架构师噩梦。**NewSQL（以 TiDB、CockroachDB、Google Spanner 为代表）** 的历史使命就是：**对外提供标准 SQL 与分布式强一致 ACID 事务，对内实现完全自动化的弹性水平分片与高可用自愈**。'
            },
            {
              type: 'diagram',
              title: '图 28-2：TiDB 存算分离、Multi-Raft 与 HTAP (TiKV + TiFlash) 核心架构',
              content: `                   [ 业务应用 (标准 MySQL 协议无感知连接) ]
                                       │
                                       ▼
           ┌───────────────────────────────────────────────────────┐
           │ TiDB Server (无状态 SQL 解析 / CBO 优化 / 分布式执行)   │◄── 获取全局单调
           └───────────┬───────────────────────────────┬───────────┘    时间戳 TSO & 路由
                       │ OLTP 事务行存读/写              │ OLAP 列存分析       │
                       ▼                               ▼                     ▼
      ┌──────────────────────────────────┐   ┌──────────────────┐   ┌────────────────┐
      │ TiKV 集群 (分布式事务 KV 存储引擎) │   │ TiFlash (列存引擎)│   │ PD (Placement  │
      │ • 底层: RocksDB (LSM-Tree)        │══►│ • 作为 Raft      │   │  Driver 集群)   │
      │ • 按 Key Range 自动分裂 96MB Region│Raft│   Learner 毫秒级 │   │ • etcd Raft 选主│
      │ • 每个 Region 独立组成 Multi-Raft  │同步│   实时异步复制   │   │ • 授时中心 TSO  │
      │   3 副本组，Leader 散落各节点     │   │ • 真正资源隔离   │   │ • 自动均衡调度  │
      │ • 事务: Google Percolator 2PC     │   │   HTAP 混合负载! │   └────────────────┘
      └──────────────────────────────────┘   └──────────────────┘`
            },
            {
              type: 'text',
              content: '拆解 TiDB 的四大核心引擎协作机制：\n1. **自动切片与 Multi-Raft**：TiKV 底层基于 **RocksDB（LSM-Tree）** 将所有表行编码为有序 Key-Value，按 Key 区间自动切分为默认 **96MB 的 Region**。每个 Region 组成一个 3 副本 **Raft 一致性组**，成千上万个 Region 并发运行形成 **Multi-Raft**；单台物理机宕机时，PD 自动指挥其余节点在数秒内完成选主并补齐副本，业务无感知。\n2. **Percolator 分布式事务 + TSO**：PD 集群作为全局授时中心颁发严格单调递增的 **TSO（物理时间 + 逻辑计数器）**。TiDB 采用 Google **Percolator 乐观/悲观两阶段提交（Prewrite 写锁与数据 -> 获取 CommitTS -> 提交 Primary Key 原子生效 -> 异步清理 Secondary 锁）** 实现分布式 **Snapshot Isolation（SI）**；并引入 **Async Commit（异步提交）** 和 **1PC（单 Region 事务优化）** 把常规写入网络 RTT 压缩到极致。\n3. **HTAP 实时分析（TiFlash）**：通过 Raft Learner 协议把 TiKV 的行存变更毫秒级流式同步到列存节点 **TiFlash**，同一套 SQL 引擎由 CBO 智能判断走 TiKV（点查）还是 TiFlash（大表分析），彻底免去复杂的 ETL 同步延迟。'
            },
            {
              type: 'callout',
              variant: 'info',
              title: 'ℹ️ 两大专用细分模型：图数据库（Neo4j）与时序数据库（TimescaleDB）',
              content: '• **图数据库（Neo4j / NebulaGraph）**：在金融反欺诈资金穿透（6 度环路识别）、知识图谱与实时推荐中，关系库 5 层递归 `SELF JOIN` 会产生千万级笛卡尔积导致超时。Neo4j 原生采用 **Index-Free Adjacency（免索引邻接）**，每个顶点直接保存指向相邻边的物理指针，多跳遍历复杂度只与局部相邻边数成正比 `O(k)`，与全库总节点数完全无关。\n• **时序数据库（TimescaleDB / InfluxDB / TDengine）**：针对监控指标与传感器高频顺序写（无随机更新、按时间窗口降采样），TimescaleDB 基于 PostgreSQL 扩展 **Hypertable** 自动按时间切片 Chunk，并采用 **Gorilla（浮点异或）+ Delta-of-Delta（时间戳二阶差分）** 压缩算法，将百亿级监控指标存储压缩 90% 以上同时完全保留完整 SQL 生态。'
            }
          ]
        },
        {
          id: 'sec-28-4',
          heading: '四、企业多模数据库全景对比与混合持久化架构选型',
          blocks: [
            {
              type: 'text',
              content: '现代大型系统早已告别“一个数据库打天下”的时代，而是遵循 **Polyglot Persistence（多模混合持久化）** 原则：让最擅长的存储引擎只做它底层数据结构天生擅长的事，并通过 CDC 事件总线（Binlog/WAL -> Kafka）将数据流无缝编织成统一的数据网格。'
            },
            {
              type: 'table',
              title: '表 28-1：企业主流多模数据库核心能力与选型边界全景矩阵',
              headers: ['数据库引擎', '底层核心结构', '事务与一致性', '典型读写特性', '核心甜蜜区', '严禁触碰的红线'],
              rows: [
                ['MySQL / PostgreSQL', 'B+Tree 行存 + WAL', '单机强 ACID (MVCC)', '低延迟高并发短事务', '核心交易账务、资金、主数据真相源', '亿级宽表模糊搜、复杂多跳图分析、百亿 OLAP 聚合'],
                ['Redis', '纯内存 SDS/Listpack/Dict/SkipList', '单命令原子 / Lua 原子 / 异步主从', '亚毫秒级 10W+ QPS', '热点缓存、分布式锁、排行榜、限流计数', '当作唯一不可丢主存、存放 50MB BigKey'],
                ['MongoDB', 'WiredTiger B-Tree + 文档级 MVCC', '单文档 ACID / 副本集 majority / 跨分片 2PC', '高吞吐文档读写、Schema 灵活', '多态商品库、CMS、订单快照、IoT 分桶', '重度多表金融清算、无界数组超 16MB'],
                ['Elasticsearch', 'Lucene 倒排 + FST + Doc Values', '近实时 NRT (1s)、无跨文档事务', '极速全文检索与多维聚合筛选', '商品搜索、日志分析、亿级多条件组合查询', '当作交易真相源、高频单行更新、`from=100000` 深度分页'],
                ['ClickHouse', '列存 MergeTree + 稀疏索引 + SIMD', '最终一致（Merge 后去重）', '超高速批量写 + 单表亿级秒算', '用户行为埋点、大宽表离线/准实时报表', '逐行高频小 INSERT、高频单行 UPDATE/DELETE、高并发复杂多表 JOIN'],
                ['Doris / StarRocks', '列存 MPP + CBO + Merge-on-Write', '导入原子性 + 实时 Upsert', '高并发多表 JOIN + 毫秒级分析', '企业实时数仓、湖仓一体、多维即时 BI 看板', '超低延迟核心交易支付（OLTP 事务）'],
                ['TiDB (NewSQL)', 'RocksDB LSM + Multi-Raft + Percolator', '分布式强一致 ACID (SI) + TSO', '自动弹性扩缩容 + HTAP (TiFlash)', '替代海量 MySQL 分库分表、超大规模核心交易', '单机几百 GB 小业务（跨网 Raft 2PC 延迟高于本地 MySQL）'],
                ['Neo4j / TimescaleDB', '免索引邻接图 / 时序 Hypertable', '图 ACID / PG 完整 ACID', '极速多跳遍历 / 高压缩时序窗口', '金融反欺诈资金环路 / 指标监控遥测', '当作通用业务 CRUD 事务主库']
              ]
            },
            {
              type: 'lab-link',
              labId: 'db-advisor',
              title: '打开交互实验室：企业多模数据库选型决策矩阵',
              desc: '按一致性、QPS、检索与分析负载智能评估最佳数据库组合'
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 架构师决策心法：警惕“为了炫技引入多余组件”的复杂度税',
              content: '每引入一套新的分布式数据库，都意味着额外的集群运维、监控告警、跨库同步延迟与数据对账成本。**中小规模业务（数据量 < 500GB、QPS < 5,000）用好一套 PostgreSQL（支持 JSONB 文档 + GIN 倒排 + pgvector + TimescaleDB 扩展）+ Redis 即可解决 90% 的需求**；唯有当单一引擎在吞吐、存储成本或查询延迟上触碰到物理架构天花板时，才果断按职责拆分出 ES、ClickHouse/Doris 或 TiDB。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '既然 TiDB 兼容 MySQL 又能无限水平扩展，为什么不是所有新项目第一天就直接上 TiDB？',
                  a: '分布式强一致架构存在不可消除的物理税（Latency Tax）：在本地 MySQL 里，一次短事务提交只需 1 次本地盘 WAL `fsync`（约 0.5ms）；而在 TiDB 中，每一次提交都必须跨网络向 PD 拿两次 TSO（`startTS` + `commitTS`），并经过 Multi-Raft 多数派跨节点网络复制以及 Percolator 2PC 的 Prewrite 与 Commit。因此在单机能轻松搞定的中小流量业务中，TiDB 的单次事务 RT 通常高于单机 MySQL（约 3~10ms），且最小生产集群需要至少 6~9 台高配节点，硬件与运维成本远超单机主从 MySQL。'
                },
                {
                  q: '如果企业需要实时分析 MySQL 里持续 UPDATE 的交易订单表，选 ClickHouse 还是 Apache Doris / StarRocks？',
                  a: '优先选 **Apache Doris / StarRocks**。因为交易订单表存在大量状态更新（创建 -> 支付 -> 发货 -> 退款）和与用户表/商品表的多表关联。ClickHouse 强项是“只追加（Append-Only）的大宽表”，遇到实时 CDC 更新必须靠 `ReplacingMergeTree` + `argMax/FINAL` 绕路且多表 JOIN 性能弱；而 Doris / StarRocks 的 **Unique Key Merge-on-Write** 模型配合 Flink CDC 能原生毫秒级承接海量 `UPSERT` 与 `DELETE`，查询无需额外去重代价，且 CBO 多表 JOIN 与高并发点查能力全面占优。'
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
      id: 'ex-m7-01',
      chapterId: 'redis-internals-caching',
      type: 'single',
      difficulty: '高级',
      tags: ['Redis', 'Listpack', '数据结构'],
      source: '《Redis设计与实现》+ Redis 7.0 源码',
      question: 'Redis 7.0 全面用 `Listpack` 替代历史上的 `Ziplist`，其根本解决的核心底层隐患是什么？',
      options: [
        'Ziplist 不支持逆序遍历，而 Listpack 通过增加前后双指针实现了 O(1) 双向查找',
        'Ziplist 每个节点保存前驱长度 `prevlen`，在跨 254 字节阈值修改时可能触发最坏 O(N²) 的连锁更新（Cascade Update），而 Listpack 改为仅在节点尾部记录自身长度 `backlen` 彻底消除了节点间依赖',
        'Ziplist 无法存储二进制安全数据，遇到 `\\0` 字节会提前截断，而 Listpack 引入了 SDS 编码头部',
        'Ziplist 在多线程 I/O 读写时存在内存可见性竞态，Listpack 通过无锁 CAS 解决了并发写入问题'
      ],
      answer: 1,
      hint: '回想 Ziplist Entry 中哪个字段依赖了“前一个节点”的大小？Listpack 把长度信息放到了哪里？',
      explanation: 'Ziplist 的节点格式为 `[prevlen | encoding | content]`，其中 `prevlen` 在前驱节点 `< 254B` 时占 1 字节，`>= 254B` 时占 5 字节，修改头部节点可能触发后继连续节点空间重分配的连锁更新（最坏 O(N²)）。Listpack 改为 `[encoding | content | backlen]`，每个节点只自描述自身总长度并置于末尾，既保留逆序遍历能力，又彻底根除连锁更新。'
    },
    {
      id: 'ex-m7-02',
      chapterId: 'redis-internals-caching',
      type: 'multi',
      difficulty: '高级',
      tags: ['Redis', 'COW', '持久化', '缓存治理'],
      source: '企业高并发生产故障复盘',
      question: '关于 Redis 生产环境持久化、内存管理与缓存治理，以下哪些表述是**正确**的？（多选）',
      options: [
        '在 Linux 宿主机关闭 THP（Transparent Huge Pages），可避免 `BGSAVE` fork 期间主线程修改少量字节触发 2MB 大页 COW 拷贝导致的延迟毛刺与内存翻倍',
        '执行 `BGSAVE` 或 `BGREWRITEAOF` 期间，Redis Dict 会把扩容负载因子阈值从 1 提高到 5，以尽量减少子进程存活期间的哈希表 Rehash 写时复制开销',
        '发现线上存在 200 万元素的 BigKey Hash 时，应第一时间执行 `DEL big_hash` 立刻腾出内存，避免继续占用空间',
        '采用 Cache-Aside 时，“先更新数据库，提交后再删除缓存”配合基于 Binlog/Canal 的异步重试失效机制，能有效解决“更新 DB 成功但删缓存失败”导致的脏数据残留'
      ],
      answer: [0, 1, 3],
      hint: '排查一下直接执行 `DEL` 释放百万级元素的大 Key 会对单线程事件循环造成什么灾难。',
      explanation: '选项 A、B、D 均完全正确。选项 C 是典型生产事故操作：直接 `DEL` 含有 200 万元素的 Hash 会在主线程同步释放所有节点内存，导致 Redis 阻塞卡死数百毫秒甚至触发主从切换；正确做法是使用 `UNLINK` 异步释放（需开启 lazyfree），或通过 `HSCAN` 分批渐进 `HDEL`。'
    },
    {
      id: 'ex-m7-03',
      chapterId: 'redis-internals-caching',
      type: 'code',
      difficulty: '中级',
      tags: ['Redis', 'Lua', '分布式锁'],
      source: '企业分布式并发实战',
      question: '补全以下 Redis Lua 分布式锁安全释放脚本中的缺失代码：只有当锁对应的 Value 等于当前持有者传入的 `ARGV[1]` 时，才原子执行删除操作，否则返回 `0`（避免误删其他线程持有的锁）。',
      code: `-- KEYS[1]: 分布式锁 Key
-- ARGV[1]: 当前锁持有者唯一标识 Token
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return ___________________________
else
    return 0
end`,
      codeLang: 'lua',
      placeholder: '请输入调用 Redis DEL 命令的 Lua 表达式...',
      acceptedAnswers: [
        'redis.call("DEL", KEYS[1])',
        "redis.call('DEL', KEYS[1])",
        'redis.call("del", KEYS[1])',
        "redis.call('del', KEYS[1])"
      ],
      solutionCode: `if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
else
    return 0
end`,
      hint: '使用 `redis.call(...)` 执行删除命令，参数为 `KEYS[1]`。',
      explanation: '将 `GET` 校验与 `DEL` 封装在同一段 Lua 脚本中，利用 Redis 单线程执行 Lua 脚本的原子性，杜绝了“客户端 A 刚 GET 判断相等 -> 锁恰好 TTL 过期被客户端 B 抢到 -> 客户端 A 接着发 DEL 把 B 的锁误删”的经典竞态 Bug。'
    },
    {
      id: 'ex-m7-04',
      chapterId: 'redis-internals-caching',
      type: 'scenario',
      difficulty: '专家',
      tags: ['Redis', 'HotKey', '缓存架构', '高并发'],
      source: '大促秒杀架构实战',
      question: '某电商大促期间，直播间单品详情接口突增 25 万 QPS，监控显示 Redis Cluster 中**某一个分片 CPU 飙至 100%、网卡打满**，其余 15 个分片 CPU 不足 15%，同时每逢整点定时 `BGSAVE` 还会触发接口 P99 超时飙升。请勾选最核心、治本的架构应对措施：',
      checklist: [
        { text: '引入热 Key 实时探测并在应用节点动态下发至 JVM 本地缓存（Caffeine + 2~5s 短 TTL + 广播主动失效），就地拦截 95%+ 单品读流量', isKey: true },
        { text: '对极热只读/准静态 Key 实施加盐多副本策略（如 `item:10086:{0..15}`），在客户端随机路由读取，将单分片压力均匀分散到集群所有分片', isKey: true },
        { text: '关闭线上主节点的定时 `BGSAVE`（改为在独立从节点执行冷备）并检查宿主机关闭 THP、控制单分片内存不超过 16GB，消除整点 fork/COW 抖动', isKey: true },
        { text: '将 Redis Cluster 16 个分片直接翻倍扩容至 32 个分片，就能自动把该爆款单品的 25 万 QPS 均分到 32 台机器上', isKey: false },
        { text: '把该爆款商品的所有评论（80 万条）连同商品详情全部打包成一个大 String 缓存，减少前端请求次数', isKey: false }
      ],
      hint: '思考单 Key 的哈希槽路由特性：单纯加分片能打散单个 HotKey 吗？把 80 万评论塞进一个 Key 会制造什么新灾难？',
      explanation: '单个 Key 经 `CRC16(key) % 16384` 计算永远只落在唯一一个 Slot（单个分片）上，单纯扩容集群分片数量完全无法解决单 HotKey 倾斜问题；而把 80 万条评论塞进一个 Key 会制造超级 BigKey，瞬间打爆网卡带宽和主线程！正确根治方案是“本地二级缓存抗热读 + Key 多副本打散分片 + 从节点备份并关 THP 消除 fork 抖动”。'
    },
    {
      id: 'ex-m7-05',
      chapterId: 'mongodb-document-store',
      type: 'single',
      difficulty: '高级',
      tags: ['MongoDB', 'ReplicaSet', '一致性'],
      source: '《DDIA》Ch.5 & Ch.9 + MongoDB 官方架构指南',
      question: '某金融风控档案系统使用 3 节点 MongoDB Replica Set（PSS），为彻底防止“客户端收到写入成功响应后因 Primary 瞬间断电导致数据回滚丢失”，且保证读请求绝不读到未来可能回滚的脏数据，应采用哪组读写关注配置？',
      options: [
        'writeConcern: `{ w: 1, j: false }` + readConcern: `"local"`',
        'writeConcern: `{ w: "majority", j: true }` + readConcern: `"majority"`',
        'writeConcern: `{ w: 1, j: true }` + readConcern: `"available"`',
        'writeConcern: `{ w: "majority", j: false }` + readConcern: `"local"`'
      ],
      answer: 1,
      hint: '写入必须被多数派持久化落盘（防 Rollback），读取必须只可见多数派已确认的快照（防脏读）。',
      explanation: '仅有 `w: 1` 时，哪怕主节点落了 Journal（`j: true`），只要尚未复制到从节点就发生永久宕机，新选出的 Primary 会丢弃该写入（原主恢复后发生 Rollback）。只有同时配置 `w: "majority", j: true` 确保多数派持久确认，并配合 `readConcern: "majority"` 仅读取多数派已提交点之前的数据快照，才能闭环杜绝回滚丢失与脏读。'
    },
    {
      id: 'ex-m7-06',
      chapterId: 'mongodb-document-store',
      type: 'multi',
      difficulty: '高级',
      tags: ['MongoDB', 'Sharding', '数据建模'],
      source: 'MongoDB 分布式集群实战',
      question: '在设计 MongoDB Sharded Cluster 分片键与集合文档模型时，以下哪些实践是**正确**的？（多选）',
      options: [
        '使用单调递增的 `_id (ObjectId)` 或 `created_at` 作为 Ranged（范围）分片键，会导致所有新写入集中砸向最后一个 Chunk 所在分片，造成严重写热点',
        '纯 Hashed 分片键虽然写入分布极度均匀，但在执行按时间范围查询时会退化为 `mongos` 向所有分片广播的 Scatter-Gather 查询',
        '面对高频 IoT 传感器每秒上报数据，采用分桶模式（Bucket Pattern，每小时打包成一篇文档）比每秒存一篇独立小文档能大幅减少文档数与索引内存占用',
        '对于 1 对 百万级关系的文章评论系统，最佳建模方式是在文章主文档中内嵌一个 `comments: []` 数组不断 `$push` 追加，确保单次查询拿到全部评论'
      ],
      answer: [0, 1, 2],
      hint: '想一想 MongoDB 单篇 BSON 文档的硬性大小上限是多少？无界数组会引发什么问题？',
      explanation: '选项 A、B、C 准确指出了范围分片热点、哈希分片范围广播及分桶模式的核心价值。选项 D 踩中了经典的“无界数组反模式”：MongoDB 单篇 BSON 文档硬性上限为 16MB，百万条评论必定撑爆上限且引发严重写入放大，正确做法是独立 `comments` 集合做父引用（Parent-Referencing），文章文档仅按子集模式（Subset Pattern）内嵌最新精选几条。'
    },
    {
      id: 'ex-m7-07',
      chapterId: 'mongodb-document-store',
      type: 'code',
      difficulty: '中级',
      tags: ['MongoDB', 'Sharding', '复合分片键'],
      source: 'MongoDB 生产运维实战',
      question: '某多租户 SaaS 订单集合 `saas_db.orders` 并发写入量极大，且 95% 的查询都带有 `tenant_id` 并按 `created_at` 范围排序。请补全 `mongosh` 分片命令，为集合配置 `{ tenant_id: "hashed", created_at: 1 }` 复合分片键：',
      code: `sh.enableSharding("saas_db");
db.getSiblingDB("saas_db").orders.createIndex({ tenant_id: "hashed", created_at: 1 });
sh.shardCollection("saas_db.orders", ____________________________________);`,
      codeLang: 'javascript',
      placeholder: '请输入复合分片键 JSON 定义对象...',
      acceptedAnswers: [
        '{ tenant_id: "hashed", created_at: 1 }',
        "{ tenant_id: 'hashed', created_at: 1 }",
        '{"tenant_id":"hashed","created_at":1}',
        '{tenant_id: "hashed", created_at: 1}',
        "{tenant_id: 'hashed', created_at: 1}"
      ],
      solutionCode: `sh.shardCollection("saas_db.orders", { tenant_id: "hashed", created_at: 1 });`,
      hint: 'MongoDB 4.4+ 支持在复合分片键的任意位置包含单个 hashed 字段，直接传入与索引一致的键定义即可。',
      explanation: '使用复合分片键 `{ tenant_id: "hashed", created_at: 1 }` 兼顾了两者的优点：前缀 `tenant_id: "hashed"` 将不同租户的海量并发写入均匀打散到所有分片避免单点热点；同时按 `tenant_id` 精确查某租户某时间段订单时，`mongos` 可以精准定向路由而非全集群广播，且同租户数据按时间有序聚合。'
    },
    {
      id: 'ex-m7-08',
      chapterId: 'mongodb-document-store',
      type: 'scenario',
      difficulty: '高级',
      tags: ['MongoDB', 'WiredTiger', '高可用', '建模'],
      source: '企业架构评审实战',
      question: '架构团队计划用 MongoDB 承载“全国车联网 200 万辆车每秒遥测轨迹数据（写多读少，按车牌+时间段回查）”，并希望容忍单机房内任意 1 台数据库节点宕机且不丢已确认写入。评审其落地方案时，请勾选关键正确的架构决策：',
      checklist: [
        { text: '每个 Shard 采用完整的 3 数据节点 PSS 副本集（绝不使用 PSA 仲裁者架构），配合 `w: "majority"` 保障容错且避免单从节点宕机阻塞多数派写入', isKey: true },
        { text: '采用 Bucket Pattern 分桶建模（例如按单车每 5 分钟或 300 个轨迹点归并为 1 篇文档），避免百亿级独立小文档撑爆 WiredTiger 内存与索引', isKey: true },
        { text: '采用 `{ vehicle_id: "hashed", bucket_start: 1 }` 复合分片键，防止时间单调递增写热点并保证按单车查询定向路由', isKey: true },
        { text: '为了提高写入速度，将 WiredTiger Cache 手动调大至宿主机物理内存的 90%，彻底关闭 Journal 预写日志', isKey: false },
        { text: '把每辆车全年历史轨迹全部 `$push` 到 `vehicles` 集合中该车对应文档的 `tracks` 数组里，方便一次读取', isKey: false }
      ],
      hint: '回顾 WiredTiger 缓存占比红线、PSA 架构隐患、16MB 文档限制与分桶模式。',
      explanation: '将 WiredTiger Cache 调至 90% 会挤占 OS Filesystem Cache（压缩块缓存）引发 OOM/Swap，关闭 Journal 会在主机掉电时直接丢失最近 60 秒 Checkpoint 之间的所有数据；而单文档存全年轨迹会迅速触碰 16MB BSON 上限。PSS 副本集 + 分桶建模 + 复合哈希分片键是车联网遥测场景的教科书级标准架构。'
    },
    {
      id: 'ex-m7-09',
      chapterId: 'elasticsearch-search-sync',
      type: 'single',
      difficulty: '高级',
      tags: ['Elasticsearch', 'Lucene', 'FST', 'DocValues'],
      source: 'Lucene 内核与 ES 性能调优',
      question: '在 Elasticsearch / Lucene 底层存储中，关于 **Term Index (FST)** 与 **Doc Values** 的职责描述，以下哪一项最准确？',
      options: [
        'FST 将全量文档原始 `_source` 缓存在 JVM Heap 中以加速全文高亮；Doc Values 用于存储倒排 Posting List',
        'FST 是驻留内存的有限状态转换器，将词项前缀映射到磁盘 Term Dictionary 偏移实现最多 1 次磁盘寻道；Doc Values 是磁盘上的列式正排结构，支撑 `sort` 与 `aggs` 而避免占用昂贵的 JVM Heap',
        'FST 仅在写入 `Translog` 时起压缩作用；Doc Values 默认对 `text` 分词字段开启，因此可直接对 `text` 字段做 `terms` 聚合',
        'FST 负责维护分片路由表；Doc Values 负责在 `refresh` 期间物理删除 `.del` 标记文档'
      ],
      answer: 1,
      hint: '区分“通过词找文档（倒排）”与“通过文档找字段值做排序/聚合（正排）”分别依赖什么结构。',
      explanation: 'Lucene 使用内存 FST（Term Index）压缩词项前缀，定位磁盘 Term Dictionary 偏移，大幅削减检索磁盘 I/O；而 `sort`/`aggs` 需要正排访问，由磁盘列存结构的 Doc Values 借 OS Cache 完成。注意 `text` 分词字段默认**不支持** Doc Values，对其强开 `fielddata: true` 会把倒排加载进 JVM Heap 导致 OOM。'
    },
    {
      id: 'ex-m7-10',
      chapterId: 'elasticsearch-search-sync',
      type: 'multi',
      difficulty: '高级',
      tags: ['Elasticsearch', 'NRT', '深度分页', '查询优化'],
      source: 'ES 生产稳定性实战',
      question: '关于 Elasticsearch 近实时（NRT）写入机制、深度分页与查询性能调优，以下哪些说法是**正确**的？（多选）',
      options: [
        '文档写入 Indexing Buffer 后尚未立即可搜，默认每 1 秒执行一次 `refresh` 生成内存 OS Cache 中的新 Segment 后才近实时可见',
        '请求 `from=100000, size=10` 时，每个目标分片都必须返回前 100,010 条排序结果给协调节点归并，极易打爆堆内存；流式深度遍历应改用 `search_after` 配合 `PIT`（Point in Time）',
        '将无需相关性算分的精确条件（如 `tenant_id`、时间区间、枚举状态）放入 `bool.filter` 而非 `bool.must`，可跳过 BM25 算分并命中 Roaring Bitmap 过滤器缓存',
        '在 ES 节点物理内存高达 128GB 时，应将 JVM Heap 设置为 `-Xms64g -Xmx64g` 以尽可能扩大堆内存容量'
      ],
      answer: [0, 1, 2],
      hint: '回忆 JVM 32GB 指针压缩（CompressedOops）红线以及 OS Filesystem Cache 对 Lucene 的重要性。',
      explanation: '选项 A、B、C 均为 ES 底层与调优黄金准则。选项 D 犯了严重运维错误：ES 节点 JVM Heap 建议不超过物理内存的一半且**绝对不要超过 31GB**，一旦超过 ~32GB 阈值，JVM 无法启用压缩普通对象指针（CompressedOops），指针从 4 字节变 8 字节，且把宝贵的物理内存从 OS Filesystem Cache（Lucene Segment 与 Doc Values 极度依赖）中抢走，同时拉长 GC 停顿。'
    },
    {
      id: 'ex-m7-11',
      chapterId: 'elasticsearch-search-sync',
      type: 'code',
      difficulty: '中级',
      tags: ['Elasticsearch', 'CQRS', '乐观锁', 'Bulk'],
      source: '企业异构数据同步实战',
      question: '在 `MySQL -> Debezium -> Kafka -> ES` 异步同步管道中，为了防止因重试或并发补偿导致的旧版本消息乱序覆盖 ES 中的新状态，请补全以下 ES `_bulk` 索引指令中的版本号控制类型参数（要求仅当传入的 `version` 严格大于 ES 现有版本时才覆盖）：',
      code: `POST /orders_write/_bulk
{ "index": { "_id": "ORD-20261213-01", "version": 42, "version_type": "________" } }
{ "order_id": "ORD-20261213-01", "status": "COMPLETED", "amount_cents": 29900 }`,
      codeLang: 'json',
      placeholder: '请输入 version_type 取值（英文单词）...',
      acceptedAnswers: [
        'external',
        'external_gt'
      ],
      solutionCode: `POST /orders_write/_bulk
{ "index": { "_id": "ORD-20261213-01", "version": 42, "version_type": "external" } }
{ "order_id": "ORD-20261213-01", "status": "COMPLETED", "amount_cents": 29900 }`,
      hint: 'ES 允许使用外部系统（如 MySQL）维护的单调递增版本号，关键字表示“外部版本且严格大于”。',
      explanation: 'ES 支持 `version_type: "external"`（等价于 `external_gt`）：只有当请求携带的外部版本号**严格大于** ES 当前文档版本号时才会执行索引覆盖；若乱序到达的旧消息版本号小于或等于当前版本，ES 直接拒绝并返回 `409 Version Conflict`，消费者捕获 409 视为幂等忽略即可完美保障最终一致。'
    },
    {
      id: 'ex-m7-12',
      chapterId: 'elasticsearch-search-sync',
      type: 'scenario',
      difficulty: '高级',
      tags: ['Elasticsearch', 'CQRS', 'Canal', '零停机切换'],
      source: '亿级订单检索架构演进',
      question: '某 B2B 交易平台有 2 亿条订单存储在 MySQL 分库中，此前采用“业务代码写完 MySQL 后直接同步调 ES API”导致频繁丢数据、乱序覆写，且现在需要新增字段类型变更（从 `keyword` 改为 `text`）但不能停服。请勾选正确的重构方案要点：',
      checklist: [
        { text: '废除业务代码直写 ES，改为通过 Canal/Debezium 订阅 MySQL Binlog 写入 Kafka（按 `order_id` 分区保序），由独立消费者批量 `_bulk` 写入 ES', isKey: true },
        { text: '利用数据库单调递增的 `row_version`（或 `update_time_ms`）结合 ES `version_type: "external"`，彻底杜绝重试与补数引起的旧数据覆盖新状态', isKey: true },
        { text: '对应用层统一暴露索引别名（Alias，如 `orders_read`），新建目标 Mapping 的 `orders_v2` 索引并在全量+增量追平后通过 `/_aliases` API 原子切换实现零停机演进', isKey: true },
        { text: '把订单表的 `index.max_result_window` 调大到 `5000000` 并在每个分片上给 `text` 字段开启 `fielddata: true` 方便客户任意跳页和按商品标题排序', isKey: false },
        { text: '为了省掉 Kafka 组件，继续保留应用代码双写，但把写 ES 放到 MySQL `@Transactional` 事务内部最末尾一行就能保证绝对一致', isKey: false }
      ],
      hint: '思考 `@Transactional` 末尾调用外部 HTTP 接口（ES）如果 ES 成功但 MySQL commit 网络断开或死锁回滚会发生什么？',
      explanation: '把 ES HTTP 写放进 MySQL 事务末尾不仅会拉长数据库连接占用拖垮连接池，而且一旦 ES 写入成功而后续事务回滚或 Commit 失败，依然会产生脏数据；调大 `max_result_window` 到 500 万与开启 `fielddata` 则是经典的 OOM 炸弹。基于 CDC+Kafka+外部版本号+Index Alias 原子切换才是企业级标准 CQRS 闭环。'
    },
    {
      id: 'ex-m7-13',
      chapterId: 'olap-newsql-landscape',
      type: 'single',
      difficulty: '高级',
      tags: ['ClickHouse', 'MergeTree', 'OLAP'],
      source: 'ClickHouse 内核与生产踩坑总结',
      question: '在生产环境中使用 ClickHouse `MergeTree` 引擎时，以下哪种做法最容易引发 `Too many parts` 写拒绝崩溃或磁盘 IOPS 彻底打满？',
      options: [
        '通过 Kafka / Flink 攒批，每 2 秒一次性 `INSERT` 50,000 行数据',
        '业务服务每产生 1 条用户订单变更，就立刻向 ClickHouse 发起单行 `INSERT` 以及 `ALTER TABLE ... UPDATE` 修改历史状态',
        '对基数只有 20 个枚举值的状态列声明为 `LowCardinality(String)`',
        '将高频等值过滤列 `tenant_id` 与日期列 `event_date` 放在 `ORDER BY` 排序键的最前面'
      ],
      answer: 1,
      hint: '回想 MergeTree 每次 INSERT 生成不可变 Data Part 以及 Mutation 更新的磁盘代价。',
      explanation: 'ClickHouse MergeTree 每次 `INSERT` 都会生成一个独立的磁盘 Data Part 目录，高频逐行写入会瞬间堆积海量小 Part，压垮后台合并线程触发 `Too many parts` 报错；而 `ALTER TABLE UPDATE`（Mutation）会异步重写命中的整个 Data Part 文件，单行高频更新会直接打死磁盘 IOPS。正确做法是批量写入（1万~10万行/批）+ `ReplacingMergeTree` 追加版本行。'
    },
    {
      id: 'ex-m7-14',
      chapterId: 'olap-newsql-landscape',
      type: 'multi',
      difficulty: '专家',
      tags: ['TiDB', 'NewSQL', 'Multi-Raft', 'Doris', 'HTAP'],
      source: '《DDIA》Ch.7 & Ch.9 + TiDB/Doris 架构白皮书',
      question: '关于分布式 NewSQL（TiDB）与实时 MPP 数仓（Apache Doris / StarRocks）的底层架构特性，以下哪些判断是**正确**的？（多选）',
      options: [
        'TiDB 将数据按 Key Range 自动拆分为 96MB 的 Region，每个 Region 底层存储在 RocksDB 并组成独立 Multi-Raft 副本组，从而彻底免除了人工分库分表与 Resharding 运维',
        'TiDB 借助 PD 集群颁发的全局单调递增时间戳 TSO 以及 Google Percolator 两阶段提交协议，实现了跨分片的分布式 Snapshot Isolation（快照隔离）事务',
        'TiFlash 作为 TiKV Region 的 Raft Learner 实时异步同步行存变更并转为列存，使 TiDB 能在同一集群中实现资源隔离的 HTAP 混合分析',
        '相比 ClickHouse，Apache Doris / StarRocks 通过 Unique Key Merge-on-Write 模型与 CBO 分布式优化器，在实时高频 CDC Upsert 更新与多表复杂 JOIN 场景下具有显著工程优势'
      ],
      answer: [0, 1, 2, 3],
      hint: '逐一核对 TiDB 四大核心组件（TiKV/PD/Percolator/TiFlash）以及 Doris Merge-on-Write 与 CBO 的设计目标。',
      explanation: '四个选项全部精准命中现代分布式数据库的核心演进逻辑：TiDB 通过 RocksDB + Multi-Raft + PD TSO + Percolator 解决了大规模 OLTP 弹性水平扩展与分布式强一致难题，并借 TiFlash 打通 HTAP；而 Doris/StarRocks 的 Merge-on-Write + 向量化 CBO 补齐了 ClickHouse 在实时行级更新与复杂多表 JOIN 方面的核心短板。'
    },
    {
      id: 'ex-m7-15',
      chapterId: 'olap-newsql-landscape',
      type: 'code',
      difficulty: '高级',
      tags: ['ClickHouse', 'ReplacingMergeTree', 'SQL'],
      source: 'ClickHouse 实时数仓实战',
      question: 'ClickHouse 的 `ReplacingMergeTree(version)` 仅在后台异步 Merge 时才物理去重。为了在不触发昂贵全量 `FINAL` 合并的前提下，按 `order_id` 高效取每个订单最大 `version` 对应的最新 `status`，请补全以下 ClickHouse 聚合函数调用：',
      code: `SELECT
    order_id,
    ________________________ AS latest_status
FROM analytics.order_events
WHERE event_date = '2026-12-13'
GROUP BY order_id;`,
      codeLang: 'sql',
      placeholder: '请输入 ClickHouse 按版本号取最新状态列的聚合函数...',
      acceptedAnswers: [
        'argMax(status, version)',
        'argMax(status,version)',
        'argmax(status, version)',
        'argmax(status,version)'
      ],
      solutionCode: `SELECT
    order_id,
    argMax(status, version) AS latest_status
FROM analytics.order_events
WHERE event_date = '2026-12-13'
GROUP BY order_id;`,
      hint: 'ClickHouse 提供了 `argMax(arg, val)` 聚合函数，意为“返回 `val` 取最大值时对应的 `arg` 值”。',
      explanation: '`argMax(status, version)` 能在多线程向量化分组聚合时直接算出每个 `order_id` 在 `version` 最大那一行的 `status`，既保证了严格去重语义，又避免了 `FINAL` 强制单线程/重度合并带来的严重性能退化。'
    },
    {
      id: 'ex-m7-16',
      chapterId: 'olap-newsql-landscape',
      type: 'scenario',
      difficulty: '专家',
      tags: ['架构选型', '多模数据库', 'PolyglotPersistence'],
      source: '大型互联网首席架构师实战题',
      question: '某头部跨境电商平台日订单量 2,000 万，需要重构整体数据存储架构，需同时支撑：① 核心支付与账户资金强一致 ACID 交易；② 10 万+ QPS 爆款商品详情与秒杀库存防超卖；③ 5 亿 SKU 多条件模糊分词检索；④ 运营大盘秒级分析实时多表转化漏斗（含订单状态实时变更）；⑤ 金融反欺诈 6 跳关联账户环路识别。请勾选合理的企业级多模混合存储（Polyglot Persistence）选型组合：',
      checklist: [
        { text: '核心交易账务采用 TiDB（或分片 MySQL/PG 集群）作为强一致 OLTP 真相源，并通过 CDC（Debezium/TiCDC）-> Kafka 驱动下游异构数据流', isKey: true },
        { text: '高频读热点与秒杀防超卖采用 Caffeine + Redis Cluster（Lua 原子扣减库存 + HotKey 探测治理）承载 10 万+ QPS', isKey: true },
        { text: '5 亿 SKU 全文分词与多维筛选采用 Elasticsearch（Filter 缓存 + `search_after`/PIT + 外部版本同步），实时多表运营分析采用 Apache Doris / StarRocks（Merge-on-Write 承接实时订单状态变更）', isKey: true },
        { text: '反欺诈 6 跳资金关联环路识别引入图数据库（如 Neo4j / NebulaGraph），利用免索引邻接规避关系型数据库多层递归 JOIN 爆炸', isKey: true },
        { text: '为了统一技术栈减少运维成本，直接用单个 Elasticsearch 集群同时充当资金支付主库、秒杀扣库存引擎、反欺诈图计算和 BI 报表数仓', isKey: false }
      ],
      hint: '把 5 个业务负载逐一映射到最契合底层存储引擎的甜蜜区，警惕“单一存储通吃所有反模式负载”。',
      explanation: '没有任何单一数据库能在存储引擎层面同时满足“分布式强 ACID 交易 + 亚毫秒 10 万级原子计数 + 倒排全文分词 + 列存向量化多表实时分析 + 6 跳图遍历”。Elasticsearch 不具备事务与高并发强一致扣库存能力，强行让它当支付主库必然引发资金灾难。按负载物理特性进行清晰的 Polyglot Persistence 分工，并以 CDC 事件流串联，才是大型高并发系统的架构正道。'
    }
  ]
};
