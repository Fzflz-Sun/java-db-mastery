export default {
  id: 'mod9',
  number: '09',
  title: '企业级端到端后端、网络与数据库架构案例',
  subtitle: '融会贯通 Java + 网络 + 多模 DB：电商秒杀、金融账务热账户与千万级多租户 SaaS 拆解',
  icon: '🏗️',
  level: '架构精通',
  estimatedHours: 14,
  books: [
    { title: 'DDIA', author: 'Martin Kleppmann', chapters: 'Ch.12 数据系统的未来' },
    { title: '高并发系统设计40问', author: '唐扬', chapters: '秒杀/交易/高可用' },
    { title: '大规模分布式存储系统', author: '杨传辉', chapters: '金融级高一致架构' }
  ],
  chapters: [
    // =========================================================================
    // Chapter 33: 亿级电商订单与高并发秒杀库存系统全链路架构
    // =========================================================================
    {
      id: 'case-ecommerce-seckill',
      title: '33. 亿级电商订单与高并发秒杀库存系统全链路架构',
      difficulty: '专家',
      readTime: '35 分钟',
      summary: '打通 CDN/L7 限流、Redis Lua 原子预扣减、MQ 削峰、InnoDB 库存分桶与延迟关单对账，构建抗百万 QPS 且零超卖的秒杀闭环。',
      tags: ['秒杀架构', 'Redis Lua', '库存分桶', 'MQ削峰', '幂等与对账'],
      books: ['《高并发系统设计40问》秒杀系统专栏', '《DDIA》Ch.7 & Ch.12', '《MySQL 技术内幕：InnoDB 存储引擎》Ch.6'],
      enterpriseContext: '头部电商大促整点秒杀场景中，单一爆款 SKU（如 1000 台半价旗舰机）会在 1 秒内涌入 50 万~200 万并发请求。若直接打穿到 MySQL 单行扣减，InnoDB 行锁争用与连接池耗尽会在 3 秒内拖垮整个交易链路；而盲目引入缓存又极易引发超卖、少卖或黄牛脚本刷单。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、全链路分层漏斗与网络边缘抗峰',
          blocks: [
            {
              type: 'text',
              content: '秒杀系统的第一设计原则不是"把 MySQL 优化到抗 100 万 QPS"，而是**分层漏斗（Funnel Architecture）**：把 99.9% 的无效、恶意与超额流量拦截在距离用户最近、单位算力最廉价的网络边缘层与内存层，只放行极少数真正具备购买资格的请求抵达数据库写链路。\n\n在网络与接入侧，秒杀流量天然呈现**极度读多写少、瞬时尖刺、热点集中**三大特征：开抢前 10 分钟商品详情页 QPS 飙升（读风暴），开抢后 500ms 内下单接口瞬时打满带宽与 CPU（写风暴）。因此必须严格执行**动静分离 + 边缘缓存 + L4/L7 分级限流 + 动态下单令牌**四道防线。'
            },
            {
              type: 'diagram',
              title: '图 33-1：亿级秒杀系统全链路分层漏斗架构',
              content: `  [ 百万并发用户 / 黄牛脚本 (1,000,000 QPS) ]
                      │
          ┌───────────┴───────────┐
          ▼  静态详情页(HTML/CSS)  ▼  动态秒杀请求 (带动态Path/Token)
  ┌──────────────────┐    ┌────────────────────────────────────┐
  │ CDN 边缘节点缓存  │    │ L4 LVS/DPDK (SYN Flood清洗/ECMP)   │
  │ 扛住 95% 读流量   │    └─────────────────┬──────────────────┘
  └──────────────────┘                      ▼ (~300,000 QPS)
                          ┌────────────────────────────────────┐
                          │ L7 OpenResty/Nginx 网关集群         │
                          │ • 设备指纹/IP/UID 令牌桶限流        │
                          │ • 本地共享内存(shared_dict)售罄短路 │
                          │ • 动态盐值 Signature & 验证码校验   │
                          └─────────────────┬──────────────────┘
                                            ▼ (~80,000 QPS 合法抢购)
                          ┌────────────────────────────────────┐
                          │ Redis Cluster (库存分片 + Lua原子)  │
                          │ • 校验重复购买 Set / BloomFilter    │
                          │ • Lua 原子判断 stock >= qty 并扣减  │
                          │ • 返回 token，98% 售罄请求毫秒失败  │
                          └─────────────────┬──────────────────┘
                                            ▼ (~1,000 笔中签请求 = 真实库存)
                          ┌────────────────────────────────────┐
                          │ Kafka / RocketMQ 削峰填谷队列       │
                          │ • 按 sku_id+bucket_no 分区有序投递  │
                          │ • 保护下游交易 DB 恒定平滑消费      │
                          └─────────────────┬──────────────────┘
                                            ▼ (平滑 2,000 TPS 落库)
                          ┌────────────────────────────────────┐
                          │ Java 订单消费者 + MySQL 分桶库存表  │
                          │ • UNIQUE(user_id, activity_id)幂等  │
                          │ • sku_stock_bucket 0..9 消除行锁    │
                          └─────────┬───────────────┬──────────┘
                                    ▼               ▼
                          ┌────────────────┐ ┌──────────────────┐
                          │ 延迟队列关单    │ │ Redis-MySQL 对账 │
                          │ 15min未付回补  │ │ 准实时修复幽灵库存│
                          └────────────────┘ └──────────────────┘`
            },
            {
              type: 'table',
              title: '表 33-1：秒杀全链路各层流量削减与职责矩阵',
              headers: ['架构层级', '入口量级 (QPS)', '核心拦截/治理手段', '单次耗时目标', '防御核心故障'],
              rows: [
                ['客户端 + CDN', '1,000,000+', '按钮防抖置灰、服务端校时倒计时、详情页整页静态化推送 CDN', '< 10 ms', '开抢前刷新打垮商品详情集群'],
                ['L4 负载均衡', '300,000', 'LVS DR 模式 / DPDK、SYN Cookie 防护、黑名单 IP 硬件丢弃', '< 1 ms', '网络带宽打满与半连接队列溢出'],
                ['L7 OpenResty 网关', '300,000 → 80,000', 'Lua `limit_req` 单 UID/IP 限流、动态 URL Path 隐藏、本地 `shared_dict` 售罄熔断标记', '1~3 ms', '黄牛脚本提前抓包与售罄后的无效穿透'],
                ['Redis Cluster', '80,000 → 1,000', 'Lua 脚本原子防重 + 分段库存预扣减（单分片可抗 8~10 万 QPS）', '1~2 ms', '高并发超卖与数据库写击穿'],
                ['MQ + MySQL 终态层', '1,000 TPS 平滑', '异步创单、唯一索引防重、库存水平分桶、延迟队列超时释放', '15~50 ms', 'InnoDB 热点行锁雪崩与少卖']
              ]
            },
            {
              type: 'code',
              lang: 'lua',
              title: 'OpenResty L7 网关层：售罄本地缓存短路 + 动态限流脚本',
              content: `-- /etc/nginx/lua/seckill_gate.lua
local limit_req = require "resty.limit.req"
local sold_out_cache = ngx.shared.seckill_sold_out -- worker间共享内存

local sku_id = ngx.var.arg_sku_id
local user_id = ngx.req.get_headers()["X-User-Id"]

-- 1. 最高优先级：检查本地共享内存售罄标记（0 网络 IO，直接微秒级拦截）
if sold_out_cache:get("sold_out:" .. sku_id) then
    ngx.status = 200
    ngx.say('{"code":40010,"msg":"活动已抢光"}')
    return ngx.exit(200)
end

-- 2. 单用户维度漏桶限流（1 req/s，突发容量 2），拦截高频刷单脚本
local lim, err = limit_req.new("seckill_limit_store", 1, 2)
local delay, lerr = lim:incoming("uid:" .. (user_id or ngx.var.remote_addr), true)
if not delay then
    if lerr == "rejected" then
        ngx.status = 429
        ngx.say('{"code":42900,"msg":"请求过于频繁，请稍后再试"}')
        return ngx.exit(429)
    end
end

-- 3. 校验动态抢购 URL 签名（开抢前 1 秒才由服务端下发 salt，防止提前暴露下单接口）
local dynamic_token = ngx.var.arg_token
local expected = ngx.md5(sku_id .. ":" .. user_id .. ":" .. ngx.shared.seckill_salt:get(sku_id))
if dynamic_token ~= expected then
    ngx.status = 403
    ngx.say('{"code":40301,"msg":"非法抢购凭证"}')
    return ngx.exit(403)
end`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业实战视角：为什么 L7 本地 `shared_dict` 售罄标记价值连城？',
              content: '当 1000 件秒杀商品在开抢后 150ms 被抢光，后面仍有 99.8 万个请求在 1~3 秒内源源不断涌来。若每次售罄判断都去查 Redis，Redis 网卡与单线程 CPU 仍会承受极大压力。一旦 Redis Lua 返回"库存归零"，应用层立刻通过 Redis Pub/Sub 或配置中心向所有 Nginx 节点广播 `sold_out:{skuId}=1`（设置 3 秒短 TTL 防止回补误杀），直接将后续 99% 的尾流在接入层微秒级消化。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、Redis Cluster Lua 原子预扣减与防超卖防重购',
          blocks: [
            {
              type: 'text',
              content: '越过网关的合法请求会进入 Redis 库存预扣减层。千万不要在 Java 代码中写 `if (redis.get(key) > 0) { redis.decr(key); }`——这在分布式高并发下是典型的 **Check-Then-Act 竞态漏洞**，两次网络 RTT 之间可能有数百个线程同时读到 `stock = 1` 并同时扣成负数。\n\n正确的做法是将**用户资格去重（一人一单）**、**库存余额校验**、**原子扣减**、**记录中签流水**全部打包进一段 **Redis Lua 脚本**。由于 Redis 执行 Lua 脚本具备单线程原子语义（脚本执行期间不会插入任何其他客户端命令），整个判断与扣减过程天然线性化（Linearizable）。\n\n更进一步，若单个爆款 SKU 抢购并发超过单 Redis 分片上限（约 8~10 万 QPS），必须采用**Redis 库存分片（Inventory Sharding）**：将 1000 件总库存拆分为 10 个子 Key（`seckill:stock:{skuId}:0` ~ `seckill:stock:{skuId}:9`，每个 100 件），通过不同 hash tag 路由到 Redis Cluster 的 10 个不同 Master 节点，将单品抗并发能力线性放大 10 倍。'
            },
            {
              type: 'code',
              lang: 'lua',
              title: 'Redis 原子预扣减 Lua 脚本（防重购 + 防超卖 + 支持按桶扣减）',
              content: `-- KEYS[1]: 分桶库存 Key，如 seckill:stock:{act1001:sku88:b3}
-- KEYS[2]: 活动已购用户集合（注意: 使用相同 hash tag 或独立节点防重，跨 slot 场景可拆成两步或放同 slot）
--          为保证 Redis Cluster 同 Slot 原子执行，若按桶分片则用户防重可按 {act1001:sku88:b3} 或前置独立防重
-- ARGV[1]: userId
-- ARGV[2]: buyQty (本次扣减件数，通常为 1)
-- ARGV[3]: maxPerUser (每人限购件数)
-- ARGV[4]: reqId (幂等流水号)

local stockKey = KEYS[1]
local userBoughtKey = KEYS[2]
local userId = ARGV[1]
local buyQty = tonumber(ARGV[2])
local maxPerUser = tonumber(ARGV[3])

-- 1. 校验库存是否存在
local currentStock = tonumber(redis.call('GET', stockKey))
if (not currentStock) then
    return -1 -- 活动未预热或已下架
end

-- 2. 校验用户已购数量（防重购 / 超限购）
local bought = tonumber(redis.call('HGET', userBoughtKey, userId) or '0')
if (bought + buyQty > maxPerUser) then
    return -2 -- 超出单用户限购额度
end

-- 3. 校验库存是否充足
if (currentStock < buyQty) then
    return -3 -- 当前分桶库存不足（上层可尝试路由下一非空分桶）
end

-- 4. 原子扣减库存并登记用户已购记录
local remain = redis.call('DECRBY', stockKey, buyQty)
redis.call('HINCRBY', userBoughtKey, userId, buyQty)

return remain -- >= 0 表示预扣减成功，返回桶内剩余库存`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Java 秒杀预扣减服务：分桶轮询退避 + MQ 可靠投递',
              content: `@Service
@RequiredArgsConstructor
public class SeckillPreDeductService {

    private static final int BUCKET_COUNT = 10;
    private final StringRedisTemplate redisTemplate;
    private final DefaultRedisScript<Long> deductScript;
    private final RocketMQTemplate rocketMQTemplate;

    public SeckillResult trySeckill(Long activityId, Long skuId, Long userId, int qty) {
        // 1. 跨桶全局防重（使用 SET NX EX 确保即便分桶跨 Redis Slot 也不会一人多单）
        String userLockKey = String.format("seckill:u:%d:%d:%d", activityId, skuId, userId);
        Boolean acquired = redisTemplate.opsForValue()
                .setIfAbsent(userLockKey, "1", Duration.ofHours(2));
        if (Boolean.FALSE.equals(acquired)) {
            return SeckillResult.fail("您已参与过本次秒杀，每人限购一件");
        }

        // 2. 基于 userId 哈希确定起始分桶，若当前桶耗尽则线性探测其余桶，避免"局部少卖"
        int startBucket = Math.floorMod(userId.hashCode(), BUCKET_COUNT);
        int deductedBucket = -1;
        for (int i = 0; i < BUCKET_COUNT; i++) {
            int bucketNo = (startBucket + i) % BUCKET_COUNT;
            String stockKey = String.format("seckill:stock:{%d:%d:b%d}", activityId, skuId, bucketNo);
            String bucketUserKey = String.format("seckill:bu:{%d:%d:b%d}", activityId, skuId, bucketNo);

            Long res = redisTemplate.execute(
                    deductScript,
                    List.of(stockKey, bucketUserKey),
                    String.valueOf(userId), String.valueOf(qty), "1"
            );
            if (res != null && res >= 0) {
                deductedBucket = bucketNo;
                break;
            }
            if (res != null && res == -2) {
                return SeckillResult.fail("超出限购数量");
            }
        }

        if (deductedBucket == -1) {
            // 全部桶售罄，释放防重锁并异步广播本地缓存售罄标记
            redisTemplate.delete(userLockKey);
            publishSoldOutEvent(activityId, skuId);
            return SeckillResult.fail("手慢了，商品已抢光");
        }

        // 3. 预扣减成功 -> 生成全局唯一订单号，同步发 MQ（发 MQ 失败则立即补偿回滚 Redis）
        long orderId = SnowflakeIdGenerator.nextId();
        SeckillOrderMsg msg = new SeckillOrderMsg(orderId, activityId, skuId, deductedBucket, userId, qty);
        try {
            // 按 skuId + bucketNo 路由至同一 Queue，降低下游消费者行锁冲突
            SendResult sendResult = rocketMQTemplate.syncSendOrderly(
                    "TOPIC_SECKILL_ORDER", msg, skuId + "_" + deductedBucket, 2000);
            if (sendResult.getSendStatus() != SendStatus.SEND_OK) {
                throw new IllegalStateException("MQ send status: " + sendResult.getSendStatus());
            }
            return SeckillResult.queued(orderId);
        } catch (Exception ex) {
            // 关键补偿：MQ 投递失败必须回补 Redis 库存与用户资格，防止"幽灵少卖"
            rollbackRedisStock(activityId, skuId, deductedBucket, userId, qty, userLockKey);
            throw new SeckillBusyException("系统繁忙，请重试", ex);
        }
    }
}`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '⚠️ 架构深水区：Redis Master 宕机导致主从异步复制丢数据会超卖吗？',
              content: 'Redis Cluster 默认采用异步主从复制。极端情况下，Master 执行完 Lua 扣减并向业务返回成功后瞬间宕机，该笔扣减命令尚未同步给 Slave，Slave 升主后库存变回扣减前的较大值，从而导致 Redis 层多放行少量请求！**绝不能把 Redis 当作唯一防超卖账本**——Redis 的核心职责是"挡住 99.9% 的流量"，最终是否超卖的铁律必须由 **MySQL 事务 + `WHERE stock >= qty` 行级原子扣减** 兜底！少量多放行的请求抵达 MySQL 后会因为 `affected_rows == 0` 被安全拒绝并返回"抢购失败"。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、MQ 削峰填谷与 MySQL 终态落库：幂等与热点行锁破局',
          blocks: [
            {
              type: 'text',
              content: '消息队列（Kafka / RocketMQ）把前端 100ms 内的尖刺流量拉平为下游消费端可承受的匀速水位（例如 2000 TPS），但即便只放行真实中签请求，如果某爆款一次性放出 5 万件库存，几千个并发消费者同时执行 `UPDATE sku_stock SET stock = stock - 1 WHERE sku_id = 88 AND stock >= 1`，InnoDB 会发生灾难性的**单行热点写锁争用（Single-Row Hot Lock Contention）**。\n\n在 InnoDB 中，对同一行执行 `UPDATE` 必须获取该行的排他锁（X Lock），且锁必须持有到整个事务 `COMMIT` 之后才释放。若一个创建订单事务包含"扣库存 + 插订单 + 插订单明细 + 扣优惠券"耗时 15ms，那么单行理论吞吐上限仅为 `1000ms / 15ms ≈ 66 TPS`！更致命的是大量线程挂起在行锁等待队列上，会触发 InnoDB 死锁检测（`O(N)` 遍历等待图）消耗掉 100% CPU。\n\n**工业界标准解法是双管齐下**：\n1. **库存水平分桶（Inventory Bucketing）**：将 `sku_id = 88` 的 50,000 件库存拆为 10 行（`bucket_no = 0..9`，每行 5,000 件），将同一商品的锁粒度拆分 10 倍，并发上限立刻提升 10 倍；配合"扣库存放在事务最后一步执行"，进一步把持锁时间从 15ms 压缩到 < 1ms。\n2. **数据库唯一约束防重（DB Idempotency）**：RocketMQ/Kafka 在网络抖动或消费者 Rebalance 时遵循 At-Least-Once 语义，可能重复投递同一条中签消息。在 `seckill_order` 表建立 `UNIQUE KEY uk_user_activity (user_id, activity_id)`，结合同一事务内的库存扣减，从数据库内核层彻底杜绝重复下单与重复扣库存。'
            },
            {
              type: 'diagram',
              title: '图 33-2：单行热点锁瓶颈 vs 库存水平分桶（0..9）锁分散机制',
              content: `  [ 传统单行设计：全部事务串行排队抢 1 把行锁 ]
  Tx1(扣sku88) ──► [ X-Lock on row(sku=88, stock=50000) ] ◄── Tx2, Tx3 ... Tx500 全部阻塞！
  (单行持锁 10ms => 最大仅 ~100 TPS，锁等待超时/死锁检测 CPU 飙高)

  [ 库存水平分桶设计：10 个独立物理行并发执行 ]
  Tx(bucket=0) ──► row(sku=88, bucket=0, stock=5000)  ──┐
  Tx(bucket=1) ──► row(sku=88, bucket=1, stock=5000)    │ 10 条记录物理隔离
  Tx(bucket=2) ──► row(sku=88, bucket=2, stock=5000)    ├─► 锁竞争降为 1/10，吞吐提升 ~10x！
  ...                                                   │   (单桶归零时自动切换至其他非空桶)
  Tx(bucket=9) ──► row(sku=88, bucket=9, stock=5000)  ──┘`
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'MySQL 8.0 秒杀核心表 DDL（库存分桶表 + 唯一索引幂等订单表 + 库存流水表）',
              content: `-- 1. SKU 分桶库存表：将单一热行拆分为 0..9 十个物理分桶
CREATE TABLE sku_stock_bucket (
    id           BIGINT       NOT NULL AUTO_INCREMENT,
    activity_id  BIGINT       NOT NULL COMMENT '秒杀活动ID',
    sku_id       BIGINT       NOT NULL COMMENT '商品SKU ID',
    bucket_no    TINYINT      NOT NULL COMMENT '分桶编号 0..9',
    total_stock  INT          NOT NULL COMMENT '分桶初始库存',
    avail_stock  INT          NOT NULL COMMENT '分桶当前可用库存',
    frozen_stock INT          NOT NULL DEFAULT 0 COMMENT '待支付冻结库存',
    version      INT          NOT NULL DEFAULT 0 COMMENT '版本号(用于对账排查)',
    updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_act_sku_bucket (activity_id, sku_id, bucket_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀SKU分桶库存表';

-- 2. 秒杀订单表：uk_user_activity 是防重购/防MQ重复消费的终极铁闸
CREATE TABLE seckill_order (
    order_id     BIGINT       NOT NULL COMMENT '雪花算法全局订单ID',
    activity_id  BIGINT       NOT NULL,
    sku_id       BIGINT       NOT NULL,
    bucket_no    TINYINT      NOT NULL COMMENT '实际扣减的库存分桶号，关单回补用',
    user_id      BIGINT       NOT NULL,
    buy_qty      INT          NOT NULL DEFAULT 1,
    pay_amount   BIGINT       NOT NULL COMMENT '应付金额(分)',
    status       TINYINT      NOT NULL DEFAULT 0 COMMENT '0=待支付,1=已支付,2=超时取消,3=已退款',
    expire_at    DATETIME(3)  NOT NULL COMMENT '支付截止时间',
    created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (order_id),
    UNIQUE KEY uk_user_activity (user_id, activity_id, sku_id),
    KEY idx_status_expire (status, expire_at) COMMENT '兜底定时扫描超时未支付订单'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀订单表';

-- 3. 库存变更明细日志（支持精准幂等回滚与对账）
CREATE TABLE stock_deduct_log (
    id           BIGINT       NOT NULL AUTO_INCREMENT,
    order_id     BIGINT       NOT NULL,
    activity_id  BIGINT       NOT NULL,
    sku_id       BIGINT       NOT NULL,
    bucket_no    TINYINT      NOT NULL,
    change_qty   INT          NOT NULL COMMENT '正数=回补, 负数=扣减',
    op_type      TINYINT      NOT NULL COMMENT '1=下单扣减, 2=超时关单回补',
    created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_order_op (order_id, op_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='库存扣减与回补流水表';`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Java 消费端：幂等落单 + 热点扣减置底（最短持锁）+ 跨桶容错',
              content: `@Service
@RequiredArgsConstructor
public class SeckillOrderConsumerService {

    private final SeckillOrderMapper orderMapper;
    private final SkuStockBucketMapper bucketMapper;
    private final StockDeductLogMapper logMapper;
    private final RocketMQTemplate rocketMQTemplate;

    @Transactional(rollbackFor = Exception.class)
    public void createOrderIdempotently(SeckillOrderMsg msg) {
        // 1. 先插入订单：利用 UNIQUE KEY(user_id, activity_id, sku_id) 拦截 MQ 重复投递
        //    先插订单再扣库存的好处：大幅缩短热点库存行 X-Lock 的持有时长（紧贴 COMMIT）
        SeckillOrder order = SeckillOrder.builder()
                .orderId(msg.getOrderId())
                .activityId(msg.getActivityId())
                .skuId(msg.getSkuId())
                .bucketNo(msg.getBucketNo())
                .userId(msg.getUserId())
                .buyQty(msg.getQty())
                .status(OrderStatus.UNPAID)
                .expireAt(LocalDateTime.now().plusMinutes(15))
                .build();
        try {
            orderMapper.insert(order);
        } catch (DuplicateKeyException dup) {
            // 幂等消费：该用户订单已落地，直接 ACK 不重试、不重复扣库存
            log.info("Duplicate seckill message ignored, orderId={}", msg.getOrderId());
            return;
        }

        // 2. 原子扣减目标分桶库存（无 SELECT FOR UPDATE，单条 UPDATE 校验并扣减）
        // SQL: UPDATE sku_stock_bucket
        //      SET avail_stock = avail_stock - #{qty}, frozen_stock = frozen_stock + #{qty}
        //      WHERE activity_id = #{actId} AND sku_id = #{skuId}
        //        AND bucket_no = #{bucketNo} AND avail_stock >= #{qty}
        int updated = bucketMapper.deductStock(
                msg.getActivityId(), msg.getSkuId(), msg.getBucketNo(), msg.getQty());

        // 3. 若目标桶因对账偏差或 Redis 切换导致不足，尝试跨桶寻找可用库存兜底
        if (updated == 0) {
            Integer fallbackBucket = findAndDeductFallbackBucket(msg);
            if (fallbackBucket == null) {
                // 真实库存已耗尽，抛出自定义异常触发整个事务回滚（连同刚插入的订单一起回滚）
                throw new InsufficientDbStockException("MySQL终态库存不足，兜底拦截超卖");
            }
            orderMapper.updateBucketNo(msg.getOrderId(), fallbackBucket);
            msg.setBucketNo(fallbackBucket);
        }

        // 4. 写入扣减流水（uk_order_op 保障后续关单回补严格只发生一次）
        logMapper.insert(StockDeductLog.deduct(msg));

        // 5. 注册事务提交后钩子：投递 15 分钟延迟关单消息（避免事务未提交先发消息）
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                rocketMQTemplate.syncSendDelayTimeSeconds(
                        "TOPIC_SECKILL_ORDER_TIMEOUT", msg.getOrderId(), 900);
            }
        });
    }
}`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、延迟关单、状态机防并发与 Redis-MySQL 对账自愈',
          blocks: [
            {
              type: 'text',
              content: '秒杀场景普遍存在大量恶意占单与未支付弃单（弃单率常达 20%~40%）。若不及时释放冻结库存，不仅造成**少卖（商品明明没人付款却显示售罄）**，还会影响活动 GMV。工程上通常采用 **MQ 延迟消息为主（精准 15 分钟触达）+ 定时任务扫表兜底（按 `idx_status_expire` 扫描漏网订单）**的双保险关闭机制。\n\n关闭订单时最隐蔽的并发陷阱是**临界点支付与关单撞车**：用户在第 14 分 59.9 秒完成微信/支付宝付款，异步支付回调几乎与第 15 分钟的延迟关单消息同时到达应用服务器。必须通过**数据库乐观状态机 CAS 更新**解决——无论是"支付成功"还是"超时关单"，都必须携带前置状态条件 `WHERE order_id = ? AND status = 0 (UNPAID)`，由 InnoDB 行锁裁决谁先成功：\n- 若支付先胜出：关单 SQL 返回 `affected_rows = 0`，放弃回补库存。\n- 若关单先胜出：支付回调发现订单已 `CANCELLED`，自动转入**原路退款补偿流程**，绝不让用户"扣了钱却没订单"。\n\n最后，由于 Redis 与 MySQL 之间通过异步链路协作，网络分区或进程崩溃可能导致 Redis 剩余库存与 MySQL 可用库存出现微小漂移。必须运行**准实时库存对账任务**（每隔 30 秒对比 `SUM(MySQL avail_stock)` 与 `SUM(Redis bucket stock)` + `MQ 在途堆积量`），发现长期偏差自动告警并定向校准。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '状态机 CAS 关单与双端库存回补（严格防并发重复回补）',
              content: `@Transactional(rollbackFor = Exception.class)
public void cancelExpiredOrder(Long orderId) {
    // 1. 状态机原子 CAS：仅当订单仍为 UNPAID(0) 时才允许转为 CANCELLED(2)
    // SQL: UPDATE seckill_order SET status = 2 WHERE order_id = #{orderId} AND status = 0
    int changed = orderMapper.casUpdateStatus(orderId, OrderStatus.UNPAID, OrderStatus.CANCELLED);
    if (changed == 0) {
        // 说明订单已被支付或已被其他线程关闭，安全幂等退出
        return;
    }

    SeckillOrder order = orderMapper.selectById(orderId);

    // 2. 插入回补流水（利用 uk_order_op=(order_id, 2) 物理防止同一订单被重复加库存）
    logMapper.insert(StockDeductLog.restore(order));

    // 3. 归还 MySQL 对应分桶库存
    // SQL: UPDATE sku_stock_bucket
    //      SET avail_stock = avail_stock + #{qty}, frozen_stock = frozen_stock - #{qty}
    //      WHERE activity_id = #{actId} AND sku_id = #{skuId} AND bucket_no = #{bucketNo}
    bucketMapper.restoreStock(
            order.getActivityId(), order.getSkuId(), order.getBucketNo(), order.getBuyQty());

    // 4. 事务提交后再回补 Redis 分桶库存并清理本地售罄缓存（允许二轮捡漏）
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
            String stockKey = String.format("seckill:stock:{%d:%d:b%d}",
                    order.getActivityId(), order.getSkuId(), order.getBucketNo());
            String userLockKey = String.format("seckill:u:%d:%d:%d",
                    order.getActivityId(), order.getSkuId(), order.getUserId());
            redisTemplate.opsForValue().increment(stockKey, order.getBuyQty());
            redisTemplate.delete(userLockKey);
            clearSoldOutLocalFlag(order.getActivityId(), order.getSkuId());
        }
    });
}`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '如果库存拆了 10 个分桶，单次请求恰好路由到已空的分桶，是否会出现"明明其他桶还有货，用户却抢不到"的少卖现象？',
                  a: '会，这正是库存分桶必须解决的"长尾倾斜"问题。工程上有两层解法：第一，如本章 Java 代码所示，从 `hash(userId) % N` 出发向后**环形线性探测**其他非空桶，配合一个维护非空桶集合的 Redis Bitmap/Bitset，跳过已归零的桶；第二，当总剩余库存低于阈值（例如总库存的 5%）时，后台调度任务自动触发**余量合并（Bucket Rebalance）**，将零散剩余库存归集到少数几个桶中并关闭空桶，避免尾盘请求反复空转。'
                },
                {
                  q: '下单减库存、付款减库存、预扣减库存（拍下锁单）三种策略各有什么致命缺点？秒杀为什么选预扣减？',
                  a: '**付款减库存**会导致 1000 件货被 10 万人同时拍下、付款时 9.9 万人报错退款，体验极差且支付通道被打爆；**直接落库下单减库存**会瞬间打死 MySQL 且被脚本恶意锁光所有库存；**预扣减库存（Redis 预扣 + MQ 异步落单冻结 + 15 分钟不付款释放）**兼顾了高并发抗峰、良好的下单确定性体验以及防恶意占单，是当前电商秒杀的事实标准。'
                },
                {
                  q: '如果消费者在扣完 MySQL 库存但事务提交后、回调 `afterCommit` 发延迟关单消息前恰好宕机（进程被 kill -9），这笔订单岂不是永远不释放库存？',
                  a: '非常经典的分布式临界故障！这就是为什么必须存在**定时扫描兜底任务（Reaper Job）**：每隔 1 分钟通过复合索引 `idx_status_expire(status, expire_at)` 扫描 `status = 0 AND expire_at < NOW() - INTERVAL 10 SECOND` 的订单，复用完全相同的幂等 `cancelExpiredOrder(orderId)` 方法。MQ 延迟消息负责 99.99% 场景下的秒级精准关单，DB 兜底扫描保证 100% 不漏单。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 34: 高并发金融账务与清结算系统：强一致、防死锁与热账户
    // =========================================================================
    {
      id: 'case-fintech-ledger',
      title: '34. 高并发金融账务与清结算系统：强一致、防死锁与热账户',
      difficulty: '专家',
      readTime: '38 分钟',
      summary: '掌握复式记账不可变账本模型、确定性升序加锁彻底消灭转账死锁、子账户分桶与缓冲批处理攻克超级热账户，以及 T+1 清结算对账体系。',
      tags: ['复式记账', '防死锁排序', '热账户', '缓冲入账', '金融对账'],
      books: ['《大规模分布式存储系统》金融级高一致架构', '《DDIA》Ch.7 事务与线性化', '《会计学原理》复式记账法'],
      enterpriseContext: '第三方支付、消费金融与电商清结算核心账务系统要求“一分钱都不能错、绝不可资损”。在大促红包雨或聚合收单高峰期，不仅面临并发双向转账频繁触发数据库死锁的顽疾，更面临平台收单过渡户、营销补贴户等“超级热账户”每秒数万笔并发入账瞬间击穿数据库单行行锁的致命挑战。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、复式记账（Double-Entry Bookkeeping）数据模型与精度铁律',
          blocks: [
            {
              type: 'text',
              content: '普通业务系统常犯的架构错误是只维护一张 `user_wallet(user_id, balance)` 表，直接对余额做加减。一旦出现网络重试、并发覆盖或 Bug 导致余额莫名多了 100 元，你完全无法追溯钱从哪里来、流向了哪里，也无法在财务审计中自证清白。\n\n现代银行与支付核心（如支付宝账务中心、Stripe Ledger、TigerBeetle）一律采用拥有 500 年历史、经受过数学检验的**复式记账法（Double-Entry Bookkeeping）**：\n1. **有借必有贷，借贷必相等**：任何一笔资金变动都不是孤立修改一个账户，而是至少产生两条对称的**分录（Ledger Entry）**——一条借方（Debit）与一条贷方（Credit），且同一笔会计凭证内 `SUM(debit_amount) == SUM(credit_amount)` 恒成立。\n2. **不可变追加账本（Append-Only Immutable Ledger）**：历史会计分录永远只能 `INSERT` 禁止 `UPDATE`/`DELETE`。若记账发生差错，绝不改写历史行，而是追加一笔相反方向的**红字冲正（Reversal）**凭证。账本记录了资金的完整时空轨迹。\n3. **余额快照只是分录的物化视图**：`account_balance` 表之所以存在，是为了避免每次校验余额时都要对几千万条历史分录做 `SUM()`；任何时刻，账户余额必须严格等于该账户历史所有分录的累计净额。'
            },
            {
              type: 'diagram',
              title: '图 34-1：复式记账模型与资金守恒不变量',
              content: `  业务事件：用户 Alice 向商户 Bob 支付 100.00 元（平台收取 1.00 元手续费）
  ================================================================================
  [ ledger_tx (会计凭证头) ]  tx_id = TX202612130001 | biz_seq = PAY_998877 (幂等键)
            │
            ├──► Entry #1 (借 Debit ) | 账户: Alice_Wallet    | 金额: -10000 分 (负债减少)
            ├──► Entry #2 (贷 Credit) | 账户: Bob_Merchant    | 金额:  +9900 分 (负债增加)
            └──► Entry #3 (贷 Credit) | 账户: Platform_Fee    | 金额:   +100 分 (收入增加)
  ================================================================================
  守恒校验不变量 (Invariant):
    借方总额 (10000) === 贷方总额 (9900 + 100)  => 差额恒为 0！
    若某次 Bug 漏写 Entry #3，事务提交前的试算校验直接报错回滚，绝不允许不平账落库。`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚫 金融精度红线：严禁在数据库和 Java 中使用 DOUBLE / FLOAT 存储金额！',
              content: 'IEEE 754 二进制浮点数无法精确表示十进制小数（例如 `0.1 + 0.2 = 0.30000000000000004`）。在日均亿笔清结算中，微小的浮点舍入误差会累积成数万元无法平账的幽灵差额！\n**强制规范**：\n- **单币种国内支付/账务**：优先使用 **`BIGINT`（Java `long`）存储最小货币单位**（如人民币“分”，100.50 元存为 `10050`，若是外汇/利率计息场景存至“厘/毫”即 `1/10000` 元）。整数加减无精度丢失、存储紧凑（8 字节）、CPU 运算速度比 `BigDecimal` 快 10 倍以上。\n- **多币种/跨境清算/复杂费率**：数据库使用 **`NUMERIC(19, 4)` / `DECIMAL(19, 4)`**，Java 层统一使用 **`BigDecimal`（务必用 `String` 构造器如 `new BigDecimal("0.1")`，严禁 `new BigDecimal(0.1)`）**，并显式指定 `RoundingMode.HALF_EVEN`（银行家舍入法）以消除大样本系统性偏差。'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '金融核心复式记账 DDL（PostgreSQL / MySQL 通用标准设计）',
              content: `-- 1. 账务账户主表（余额快照表）
CREATE TABLE ledger_account (
    account_id        BIGINT        NOT NULL PRIMARY KEY,
    account_no        VARCHAR(32)   NOT NULL UNIQUE,       -- 如 2001_USER_10086
    account_type      SMALLINT      NOT NULL,              -- 1=资产, 2=负债(客户备付金), 3=收入, 4=费用
    currency          CHAR(3)       NOT NULL DEFAULT 'CNY',
    available_balance BIGINT        NOT NULL DEFAULT 0,    -- 可用余额（单位：分）
    frozen_balance    BIGINT        NOT NULL DEFAULT 0,    -- 冻结余额（单位：分）
    allow_overdraft   BOOLEAN       NOT NULL DEFAULT FALSE,-- 是否允许透支（平台过渡户可为true，用户户必须false）
    status            SMALLINT      NOT NULL DEFAULT 1,    -- 1=正常, 2=止付(只进不出), 3=全冻结
    version           BIGINT        NOT NULL DEFAULT 0,
    updated_at        TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. 记账凭证头表（全局幂等闸门）
CREATE TABLE ledger_tx (
    tx_id             BIGINT        NOT NULL PRIMARY KEY,
    biz_seq_no        VARCHAR(64)   NOT NULL,              -- 上游业务唯一流水号（幂等键）
    biz_type          VARCHAR(32)   NOT NULL,              -- TRANSFER / PAY / REFUND / SETTLE
    total_amount      BIGINT        NOT NULL,              -- 凭证发生额（分，恒 > 0）
    currency          CHAR(3)       NOT NULL DEFAULT 'CNY',
    accounting_date   DATE          NOT NULL,              -- 会计日（T+1 清结算切日基准）
    status            SMALLINT      NOT NULL DEFAULT 1,    -- 1=已入账, 2=已冲正
    created_at        TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_ledger_biz_seq UNIQUE (biz_seq_no, biz_type)
);

-- 3. 不可变会计分录明细表（Append-Only，严禁 UPDATE/DELETE）
CREATE TABLE ledger_entry (
    entry_id          BIGINT        NOT NULL PRIMARY KEY,
    tx_id             BIGINT        NOT NULL,
    account_id        BIGINT        NOT NULL,
    direction         SMALLINT      NOT NULL,              -- 1=DEBIT(借), 2=CREDIT(贷)
    amount            BIGINT        NOT NULL CHECK (amount > 0), -- 恒为正数，方向由 direction 决定
    balance_before    BIGINT        NOT NULL,              -- 动账前余额快照（对账铁证）
    balance_after     BIGINT        NOT NULL,              -- 动账后余额快照
    accounting_date   DATE          NOT NULL,
    created_at        TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_entry_account_date ON ledger_entry (account_id, accounting_date, entry_id);
CREATE INDEX idx_entry_tx ON ledger_entry (tx_id);`
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、并发转账死锁的数学根因与确定性升序加锁',
          blocks: [
            {
              type: 'text',
              content: '在并发转账场景中，最常触发数据库死锁报警（MySQL `Error 1213: Deadlock found` / PostgreSQL `40P01: deadlock detected`）的经典场景就是**双向并发转账**：事务 T1 执行 `Alice(101) -> Bob(202)`，几乎同时事务 T2 执行 `Bob(202) -> Alice(101)`。\n\n如果业务代码按“先锁转出方、再锁转入方”的自然顺序执行 `SELECT ... FOR UPDATE`，就会完美满足操作系统 Coffman 死锁四条件中的**循环等待（Circular Wait）**：T1 持有 `101` 的排他锁并等待 `202`，T2 持有 `202` 的排他锁并等待 `101`。死锁爆发后数据库被迫回滚其中一个事务，导致支付失败、上游重试风暴与吞吐量暴跌。\n\n**数学级终极解法：确定性全序加锁（Deterministic Lock Ordering）**。\n对任何一笔涉及多账户（2 个或 N 个账户）的复式记账交易，在执行 `SELECT ... FOR UPDATE` 之前，先对所有参与动账的 `account_id` 进行**去重并严格按升序排序**，强制所有事务以完全一致的全局顺序（如永远先锁 `101`，再锁 `202`）获取行锁。由于全序关系是严格偏序（传递、反对称），锁等待图中**数学上不可能出现任何有向环（Cycle）**，从而彻底消灭 AB-BA 型死锁！'
            },
            {
              type: 'diagram',
              title: '图 34-2：无序加锁 AB-BA 死锁时序 vs 确定性升序加锁彻底免疫死锁',
              content: `  [ ❌ 危险：按业务"先转出后转入"顺序加锁 -> 必发死锁 ]
  时间   事务 T1 (101 -> 202)                   事务 T2 (202 -> 101)
  t1    LOCK account 101 (成功持有)             LOCK account 202 (成功持有)
  t2    尝试 LOCK account 202 (阻塞等待 T2!)    尝试 LOCK account 101 (阻塞等待 T1!)
  t3    ═════════════► 💥 DEADLOCK! 数据库杀掉其中一个事务回滚 ◄═════════════

  [ ✅ 数学免疫：所有事务强制按 account_id 升序加锁 (101 -> 202) ]
  时间   事务 T1 (101 -> 202)                   事务 T2 (202 -> 101)
  t1    LOCK account 101 (成功持有)             尝试 LOCK account 101 (安全排队等待)
  t2    LOCK account 202 (立即可得)             (继续排队等待 101)
  t3    校验余额 + 写分录 + COMMIT (释放101,202) 获得 LOCK account 101
  t4    完成                                    获得 LOCK account 202 -> 写分录 -> COMMIT
  结论：锁等待图永远是一棵有向无环图 (DAG)，循环等待条件被永久破坏！`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Java 金融核心记账引擎：幂等拦截 + 试算平衡校验 + 升序批量加锁',
              content: `@Service
@RequiredArgsConstructor
public class CoreAccountingEngine {

    private final LedgerTxMapper txMapper;
    private final LedgerAccountMapper accountMapper;
    private final LedgerEntryMapper entryMapper;

    @Transactional(isolation = Isolation.READ_COMMITTED, rollbackFor = Exception.class)
    public AccountingReceipt postEntries(PostingCommand cmd) {
        // 1. 复式记账试算平衡校验：借方总额必须严格等于贷方总额（内存零IO快速失败）
        long debitSum = cmd.getLegs().stream()
                .filter(l -> l.getDirection() == Direction.DEBIT)
                .mapToLong(PostingLeg::getAmount).sum();
        long creditSum = cmd.getLegs().stream()
                .filter(l -> l.getDirection() == Direction.CREDIT)
                .mapToLong(PostingLeg::getAmount).sum();
        if (debitSum <= 0 || debitSum != creditSum) {
            throw new UnbalancedLedgerException("借贷不平! debit=" + debitSum + ", credit=" + creditSum);
        }

        // 2. 插入凭证头表：利用 UNIQUE(biz_seq_no, biz_type) 实现强幂等防重入账
        long txId = SnowflakeIdGenerator.nextId();
        try {
            txMapper.insert(LedgerTx.of(txId, cmd, debitSum));
        } catch (DuplicateKeyException dup) {
            LedgerTx existing = txMapper.selectByBizSeq(cmd.getBizSeqNo(), cmd.getBizType());
            return AccountingReceipt.idempotentSuccess(existing.getTxId());
        }

        // 3. 核心防死锁：提取所有参与账户ID，去重并严格升序排列！
        List<Long> sortedAccountIds = cmd.getLegs().stream()
                .map(PostingLeg::getAccountId)
                .distinct()
                .sorted()
                .toList();

        // 4. SQL 内同样显式 ORDER BY account_id ASC FOR UPDATE，确保内核执行计划严格按序加锁
        // SQL: SELECT * FROM ledger_account WHERE account_id IN (...) ORDER BY account_id ASC FOR UPDATE
        Map<Long, LedgerAccount> lockedAccounts = accountMapper
                .selectForUpdateOrdered(sortedAccountIds)
                .stream()
                .collect(Collectors.toMap(LedgerAccount::getAccountId, Function.identity()));

        if (lockedAccounts.size() != sortedAccountIds.size()) {
            throw new AccountNotFoundException("部分记账账户不存在");
        }

        // 5. 按序演进余额快照、校验账户状态与透支红线，生成不可变分录
        List<LedgerEntry> entries = new ArrayList<>(cmd.getLegs().size());
        for (PostingLeg leg : cmd.getLegs()) {
            LedgerAccount acc = lockedAccounts.get(leg.getAccountId());
            long delta = acc.calculateSignedDelta(leg.getDirection(), leg.getAmount());
            long before = acc.getAvailableBalance();
            long after = before + delta;

            if (delta < 0 && acc.isDebitFrozen()) {
                throw new AccountFrozenException("账户已止付，禁止扣款: " + acc.getAccountNo());
            }
            if (!acc.isAllowOverdraft() && after < 0) {
                throw new InsufficientBalanceException("余额不足: acc=" + acc.getAccountNo());
            }

            acc.setAvailableBalance(after);
            entries.add(LedgerEntry.builder()
                    .entryId(SnowflakeIdGenerator.nextId())
                    .txId(txId)
                    .accountId(acc.getAccountId())
                    .direction(leg.getDirection().code())
                    .amount(leg.getAmount())
                    .balanceBefore(before)
                    .balanceAfter(after)
                    .accountingDate(cmd.getAccountingDate())
                    .build());
        }

        // 6. 批量落盘不可变分录 + 按升序更新余额快照
        entryMapper.batchInsert(entries);
        for (Long accId : sortedAccountIds) {
            LedgerAccount acc = lockedAccounts.get(accId);
            accountMapper.updateBalance(accId, acc.getAvailableBalance(), acc.getVersion());
        }
        return AccountingReceipt.success(txId);
    }
}`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚡ 数据库内核细节：为何必须同时使用 `READ COMMITTED` + `ORDER BY account_id ASC FOR UPDATE`？',
              content: '第一，在 SQL 的 `IN (...)` 查询中，即使 Java 传参排好序，查询优化器若走了不同扫描路径仍可能乱序加锁，因此 SQL 语句**必须显式声明 `ORDER BY account_id ASC FOR UPDATE`**（`account_id` 为主键聚簇索引，走索引有序范围扫描且无 Extra filesort）。\n第二，金融账务推荐 MySQL 使用 **`READ COMMITTED`** 隔离级别：在默认的 `REPEATABLE READ` 下，InnoDB 会加 Gap Lock / Next-Key Lock 防止幻读，这会大幅扩大锁范围并引入意想不到的间隙锁死锁；而在 `READ COMMITTED` 下，主键精确等值锁定仅锁记录本身（Record Lock），吞吐与死锁免疫能力显著更优。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、热点账户（Hot Account）破局：子账户分桶与缓冲批量入账',
          blocks: [
            {
              type: 'text',
              content: '确定性升序加锁消灭了双向死锁，但遇到了金融系统真正的终极 BOSS——**超级热账户（Hot Account）**。\n\n设想春晚发红包或双十一大促零点：100 万个普通用户的余额分散在 100 万行中，互不冲突；但是每一笔支付都要同时贷记**平台收单过渡户**（或平台手续费收入户、品牌营销出资户），这 100 万笔交易全都要争夺**同一个 `account_id` 对应的唯一一行锁**！结果就是：单行锁彻底串行化，账务库 TPS 跌至 200~500，连接池被锁等待线程打爆，引发全站支付超时雪崩。\n\n工业界针对不同性质的热账户，沉淀出两大核心破局架构：\n1. **物理子账户分桶（Sub-Account Sharding / Bucketing）**：特别适合**热扣款（出资户，如营销红包出资户）**与大商户入账户。将 1 个逻辑总账户拆分为 `N`（如 64 或 128）个物理子账户，预先把预算余额切分到各子账户。交易时按 `hash(user_id) % N` 路由到对应子账户扣款，锁冲突直接稀释 N 倍；若某子账户余量不足，触发路由探测或定时资金调拨归集。\n2. **缓冲批量入账（Buffered / Deferred Batch Accounting）**：特别适合**只进不出或允许短暂余额延迟可见的热入账账户（如平台手续费户、收单过渡户、头部商户待结算户）**。同步交易阶段，只实时锁扣普通用户账户并插入一条 `PENDING` 状态的缓冲明细表 `hot_account_buffer`（纯 Append-Only `INSERT`，**零行锁竞争！**）；后台异步批处理线程每隔 100ms~500ms 将该热账户的几百条缓冲记录在内存中聚合为一笔净额（`SUM(amount)`），执行**一次** `UPDATE ledger_account SET available_balance = available_balance + :batchNetAmount`！'
            },
            {
              type: 'diagram',
              title: '图 34-3：缓冲批量入账（Buffered Accounting）将 10,000 次热行争抢压缩为 10 次批量写',
              content: `  10,000 笔并发支付交易 (用户 U1..U10000 -> 平台收单热户 H1)
       │
       ▼ [ 同步事务阶段：毫秒级提交，完全不锁热户 H1！ ]
  ┌──────────────────────────────────────────────────────────┐
  │ 1. LOCK & 扣减普通用户账户 U_i (10,000 行完全分散，无冲突)  │
  │ 2. INSERT ledger_entry (用户借方分录，纯追加写)             │
  │ 3. INSERT hot_account_buffer (热户 H1 待汇总流水，纯追加!)  │
  │    -> COMMIT! (单笔事务 < 3ms，吞吐轻松破万 TPS)            │
  └──────────────────────────┬───────────────────────────────┘
                             │ (每 200ms 触发一次汇总批次)
                             ▼
  ┌──────────────────────────────────────────────────────────┐
  │ [ 异步批处理聚合 Worker (单线程/按 account_id 分区独占) ]   │
  │ 1. 批量拉取 H1 未汇总的 1,000 条 buffer 记录 (batch_id)     │
  │ 2. 内存合并净额: netDelta = SUM(credit) - SUM(debit)       │
  │ 3. 1 次锁定 H1 并更新余额: balance = balance + netDelta    │
  │ 4. 写入 H1 正式分录 / 标记 buffer 记录 status = SETTLED     │
  └──────────────────────────────────────────────────────────┘
  效果：对热户 H1 的锁争抢次数从 10,000 次骤降至 10 次 (1000x 压缩！)`
            },
            {
              type: 'table',
              title: '表 34-1：热账户治理核心方案选型对比',
              headers: ['治理方案', '适用账户特征', '余额实时可见性', '防透支能力', '架构复杂度与注意点'],
              rows: [
                ['物理子账户分桶 (N 桶)', '高频扣款户（红包营销户、积分池）', '汇总查询需 `SUM(N 桶)`', '强（每桶独立校验不透支）', '中；需处理单桶枯竭探测与夜间归集'],
                ['缓冲批量入账 (Buffered)', '高频入账户（收单户、手续费户、主播打赏户）', '准实时（延迟 200ms~1s）', '弱（仅适用于入账或允许短期缓冲出账）', '中；必须保证缓冲表与用户扣款在同一本地事务内，防丢流水'],
                ['内存排队批合并 (Disruptor/Raft)', '超高并发核心清算（如支付宝/交易所撮合）', '毫秒级实时', '极强（单线程内存严格校验）', '极高；需 WAL 顺序日志 + 主备状态机复制（如 TigerBeetle）']
              ]
            },
            {
              type: 'code',
              lang: 'java',
              title: '缓冲批量入账后台聚合 Worker（单批次安全合并更新热账户余额）',
              content: `@Component
@RequiredArgsConstructor
public class HotAccountBufferAggregator {

    private final HotBufferMapper bufferMapper;
    private final LedgerAccountMapper accountMapper;
    private final LedgerEntryMapper entryMapper;

    /**
     * 按 hotAccountId 分片调度，每 200ms 执行一次，每次最多聚合 500 条未入账缓冲记录
     */
    @Transactional(rollbackFor = Exception.class)
    public int aggregateBatch(Long hotAccountId) {
        // 1. 拉取待处理缓冲明细（FOR UPDATE SKIP LOCKED 防止多 Worker 并发重复捞取）
        // SQL: SELECT * FROM hot_account_buffer
        //      WHERE account_id = #{accId} AND status = 0
        //      ORDER BY id ASC LIMIT 500 FOR UPDATE SKIP LOCKED
        List<HotAccountBuffer> pendingList = bufferMapper.lockPendingBatch(hotAccountId, 500);
        if (pendingList.isEmpty()) {
            return 0;
        }

        // 2. 锁定热账户唯一行（500 笔交易合并为 1 次锁竞争！）
        LedgerAccount hotAcc = accountMapper.selectForUpdate(hotAccountId);
        long runningBalance = hotAcc.getAvailableBalance();

        List<LedgerEntry> formalEntries = new ArrayList<>(pendingList.size());
        List<Long> bufferIds = new ArrayList<>(pendingList.size());

        // 3. 逐条推演精确余额轨迹（保持每一笔分录的 balance_before/after 连续可审计！）
        for (HotAccountBuffer buf : pendingList) {
            long delta = hotAcc.calculateSignedDelta(buf.getDirection(), buf.getAmount());
            long before = runningBalance;
            long after = before + delta;
            if (!hotAcc.isAllowOverdraft() && after < 0) {
                // 极罕见缓冲出账不足场景：跳过或转异常挂账，不阻塞整批入账
                continue;
            }
            runningBalance = after;
            bufferIds.add(buf.getId());
            formalEntries.add(LedgerEntry.fromBuffer(buf, before, after));
        }

        if (bufferIds.isEmpty()) {
            return 0;
        }

        // 4. 一次性批量插入正式分录、更新热账户最新余额、标记缓冲记录已入账
        entryMapper.batchInsert(formalEntries);
        accountMapper.updateBalance(hotAccountId, runningBalance, hotAcc.getVersion());
        bufferMapper.markSettled(bufferIds);
        return bufferIds.size();
    }
}`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、分布式幂等、资金核对与 T+1 清结算对账体系',
          blocks: [
            {
              type: 'text',
              content: '在金融系统中，**记账引擎追求的是“事中强一致”，而对账系统（Reconciliation）追求的是“事后 100% 可验证的确定性”**。即使内部账务数据库本身遵循严格 ACID，一旦跨出单一数据库边界——例如对接银联、网联、微信/支付宝或商业银行渠道——就必然面临网络超时、回调丢失、银行切日时间差等外部不确定性。\n\n成熟的金融清结算平台每日凌晨（T+1）都会自动执行三层对账：\n1. **内部账试算平衡（Internal Ledger Proof）**：\n   - **借贷平衡校验**：校验当日所有 `ledger_entry` 的 `SUM(debit) == SUM(credit)`。\n   - **账实/账分核对**：校验每个活跃账户 `昨日日终余额 + 当日分录净发生额 == 今日日终余额`（`account_balance` 核对 `ledger_entry`）。\n2. **业务单据 vs 内部账务核对（Biz-to-Ledger）**：校验交易系统每一笔 `PAID` 订单在账务层都有且仅有一笔对应的 `ledger_tx`，不多记、不漏记。\n3. **外部渠道 T+1 对账（External Channel Recon）**：下载银行/三方支付的对账单文件，以渠道订单号为核心键进行全外连接比对，自动识别四类典型差错：\n   - **我方有、渠道无（短款/掉单）**：可能是超时未查明即误标成功，需立即告警并暂停相关商户结算。\n   - **渠道有、我方无（长款/单边账）**：用户已扣款但我方未收到回调，自动触发**补单入账**或**原路退款**。\n   - **金额不一致**：重大 P0 资损事故，立刻冻结差错资金并触发人工审计。\n   - **跨日时间差（Timing Difference）**：我方 23:59:59 记账在 T 日，银行 00:00:01 记账在 T+1 日。对账引擎会将这类差错先挂入**暂记缓冲池（Suspense Pool）**，待 T+2 日对账单到达后自动核销，避免每日凌晨大量误报警！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'T+1 内部账每日自动化日终平衡稽核 SQL',
              content: `-- 稽核 1：当日全局借贷试算平衡检查（结果必须为空或 diff = 0）
SELECT accounting_date,
       SUM(CASE WHEN direction = 1 THEN amount ELSE 0 END) AS total_debit,
       SUM(CASE WHEN direction = 2 THEN amount ELSE 0 END) AS total_credit,
       SUM(CASE WHEN direction = 1 THEN amount ELSE -amount END) AS diff_amount
FROM ledger_entry
WHERE accounting_date = CURRENT_DATE - INTERVAL '1 day'
GROUP BY accounting_date
HAVING SUM(CASE WHEN direction = 1 THEN amount ELSE -amount END) <> 0;

-- 稽核 2：账户期初 + 发生额 = 期末 余额连续性校验（定位任何被非法绕过账务引擎直接 UPDATE 的脏数据）
WITH daily_agg AS (
    SELECT account_id,
           SUM(CASE WHEN direction = 2 THEN amount ELSE -amount END) AS net_change
    FROM ledger_entry
    WHERE accounting_date = DATE '2026-12-12'
    GROUP BY account_id
)
SELECT s_today.account_id,
       s_yest.closing_balance  AS opening_bal,
       COALESCE(d.net_change, 0) AS net_change,
       s_today.closing_balance AS actual_closing_bal
FROM account_daily_snapshot s_today
JOIN account_daily_snapshot s_yest
  ON s_today.account_id = s_yest.account_id
 AND s_yest.snapshot_date = DATE '2026-12-11'
LEFT JOIN daily_agg d ON d.account_id = s_today.account_id
WHERE s_today.snapshot_date = DATE '2026-12-12'
  AND (s_yest.closing_balance + COALESCE(d.net_change, 0)) <> s_today.closing_balance;`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '缓冲批量入账时，普通用户已经扣完款提交事务，如果异步聚合 Worker 还没把钱加到商户热账户，此时商户立刻发起提现导致余额不足怎么办？',
                  a: '工程上通过**逻辑可用余额视图**或**强制触发即时聚合（Flush-on-Read）**解决。对于高频入账但极少提现的账户（商户一天通常只在 T+1 提现一次），当商户发起提现或查询实时可提现余额时，代码先检查 `hot_account_buffer` 中是否存在该商户未结算记录，若有则同步执行一次 `aggregateBatch(merchantAccountId)` 将缓冲余额立即冲入主表后再校验提现，既保住了高频入账的万级 TPS，又不影响低频提现的强一致体验。'
                },
                {
                  q: '如果已经入账的凭证发现金额错了，为什么绝对禁止运维执行 `UPDATE ledger_entry` 修改金额？',
                  a: '第一，直接改写历史分录会破坏下游余额快照链条（后续每一条分录的 `balance_before`/`balance_after` 全部失真断裂）；第二，违背金融监管与审计合规要求（账本必须可追溯、防篡改）；第三，破坏 T+1 已归档的会计日终试算报表。唯一合规的方式是在当前会计日追加一笔**红字冲正（Reversal）凭证**冲销原错账，再重新入一笔正确凭证。'
                },
                {
                  q: '在分布式微服务中，订单服务调用账务服务发生 ReadTimeout，订单服务不知账务是否已扣款成功，该如何安全处理？',
                  a: '绝不能直接认为失败而放任不管，也绝不能换一个新的流水号重试（否则双倍扣款）。正确做法是**携带完全相同的全局幂等键 `biz_seq_no` 进行查询或幂等重试**：账务层依靠 `UNIQUE(biz_seq_no, biz_type)` 保证同一笔请求无论重试多少次最多只入账一次，并直接返回原凭证的 `tx_id` 与结果；若确认原请求因网络丢失未到达，则本次重试刚好完成扣款。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 35: 千万级 SaaS 多租户与混合检索平台数据架构
    // =========================================================================
    {
      id: 'case-multitenant-saas',
      title: '35. 千万级 SaaS 多租户与混合检索平台数据架构',
      difficulty: '专家',
      readTime: '36 分钟',
      summary: '深入对比 Silo/Bridge/Pool 隔离模型，用 PostgreSQL RLS 筑牢零泄漏数据边界，编排 PG+pgvector+Redis+CDC+ES+ClickHouse 多模架构并治理噪声邻居。',
      tags: ['多租户SaaS', 'PostgreSQL RLS', 'Polyglot多模', 'Debezium CDC', '冷热分层'],
      books: ['《DDIA》Ch.11 流处理 & Ch.12 数据系统的未来', '《PostgreSQL 实战》行级安全策略', '《AWS SaaS Architecture Fundamentals》'],
      enterpriseContext: 'B2B 企业级 SaaS 平台（如 CRM、工单客服、AI 知识库协同平台）往往同时承载数万家中小型免费/标准客户与数百家对合规审计要求严苛的世界 500 强 VIP 客户。平台不仅要以极低单租户边际成本支撑千万级记录与 AI 混合检索/实时 BI，更绝不允许发生"程序员漏写一个 WHERE tenant_id = ? 导致竞争对手互相看光商业机密"的致命事故。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、多租户隔离范式演进：Silo vs Bridge vs Pool 深度权衡',
          blocks: [
            {
              type: 'text',
              content: '设计多租户 SaaS 数据层，首要架构决策是在**数据隔离强度（合规/性能稳定）**与**单位租户成本（资源密度/运维效率）**之间寻找最优平衡点。业界公认存在三种经典隔离模型：\n- **Silo（独立实例 / 独立数据库）**：每个租户独享专属数据库实例或独立 Database。隔离度最高、备份恢复与性能互不干扰，但当租户数达到 10,000+ 时，数据库连接池爆炸、闲置算力浪费惊人，且一次 DDL 发版可能持续数小时。\n- **Bridge（共享实例、独立 Schema）**：所有租户共享同一物理实例，但各自拥有独立 Schema（如 `tenant_a.orders`、`tenant_b.orders`）。在 PostgreSQL 中，Schema 超过数千个会导致系统目录（`pg_class`、`pg_attribute`）极度膨胀，连接级元数据缓存占用数十 GB 内存，且跨租户汇总分析困难。\n- **Pool（共享实例、共享表，行级逻辑隔离）**：所有租户共享同一套表结构，通过每张业务表强制携带 `tenant_id` 列实现逻辑隔离。单集群可轻松承载数万~数十万租户，基础设施成本最低，但面临两大核心挑战：**跨租户数据泄漏风险**与**噪声邻居（Noisy Neighbor）性能争抢**。\n\n**头部 SaaS 平台的终极答案：分层混合路由（Tiered Hybrid Multi-Tenancy）**——95% 的标准版/免费版长尾租户落入 **Pool 共享集群（按 `tenant_id` 哈希分片）** 吃尽规模经济红利；5% 付费高昂、数据量巨大或有金融/政务等保合规要求的头部 VIP 租户，通过统一控制面的 **Tenant Metadata Router** 无感路由至专属 **Silo 集群**。'
            },
            {
              type: 'table',
              title: '表 35-1：Silo / Bridge / Pool 多租户隔离模型全维度架构对比',
              headers: ['对比维度', 'Silo (独立库/实例)', 'Bridge (独立 Schema)', 'Pool (共享表 + tenant_id)', '混合分层模式 (推荐)'],
              rows: [
                ['安全与合规隔离', '物理/库级强隔离（满足金融/医疗合规）', '逻辑 Schema 隔离（防误查较强）', '行级隔离（必须叠加 PG RLS 兜底）', 'VIP 走 Silo，长尾走 Pool + RLS'],
                ['单租户边际成本', '极高（每租户独占基础算力与连接）', '中（Schema 过多导致元数据膨胀）', '极低（极致资源池化与弹性复用）', '整体最优（按 ARPU 匹配成本）'],
                ['噪声邻居影响', '无（物理隔离）', '高（共享 CPU/IO/Buffer Pool）', '极高（需限流、索引前缀与配额治理）', '大租户溢出时一键平滑迁移至 Silo'],
                ['Schema DDL 演进', '极难（万级库自动化灰度和回滚极慢）', '较难（逐 Schema 迁移锁表风险高）', '极简（单套表一次变更覆盖全量租户）', '统一 Flyway/Liquibase 编排器分级执行'],
                ['单租户备份恢复', '极易（直接库级 PITR 回档）', '较易（`pg_dump -n schema`）', '较难（需从逻辑快照抽取单租户数据）', '核心大客户原生支持独立快照']
              ]
            },
            {
              type: 'diagram',
              title: '图 35-1：商业分层混合多租户路由架构（Control Plane + Data Plane）',
              content: `  [ HTTP / gRPC 请求携带 JWT (tenant_id, plan_tier) ]
                         │
                         ▼
  ┌──────────────────────────────────────────────────────────┐
  │ API 网关 & TenantContext Filter (解析 JWT 绑定租户上下文) │
  └──────────────────────┬───────────────────────────────────┘
                         │ 查询本地缓存 + Control Plane 元数据
                         ▼
  ┌──────────────────────────────────────────────────────────┐
  │ Spring TenantAwareRoutingDataSource (动态数据源路由层)    │
  └───┬──────────────────────────┬───────────────────────────┘
      │ tier = STANDARD/FREE     │ tier = ENTERPRISE_VIP
      ▼                          ▼
  ┌────────────────────────┐  ┌────────────────────────────┐
  │ Pool 共享分片集群       │  │ VIP 专属 Silo 物理集群      │
  │ (PG Shard 0..N + RLS)  │  │ (租户独占 CPU/SSD/加密KMS)  │
  │ 承载 95% 中小微租户     │  │ 承载 5% 世界 500 强大客户   │
  └────────────────────────┘  └────────────────────────────┘`
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、数据库内核级防泄漏：PostgreSQL RLS 与 Spring 透明上下文',
          blocks: [
            {
              type: 'text',
              content: '在 Pool 共享表模式下，最令 CTO 夜不能寐的事故就是**跨租户越权数据泄漏**。许多团队依赖 MyBatis-Plus 租户拦截器在应用层自动拼接 `AND tenant_id = ?`，但这道防线极其脆弱：只要某个工程师为了优化复杂报表手写了原生 SQL（Native Query）、复杂子查询、多表 `LEFT JOIN`，或者 BI 导出脚本、AI Agent 生成的 SQL 漏掉一个 `tenant_id` 过滤条件，A 公司就会在屏幕上直接看到竞争对手 B 公司的客户合同与报价单！\n\n**真正无懈可击的防御必须下沉到数据库内核——PostgreSQL 行级安全策略（Row-Level Security, RLS）**。\n开启 RLS 后，数据库引擎会自动向每一条针对该表的 `SELECT`、`INSERT`、`UPDATE`、`DELETE` 语句强制注入安全谓词策略。哪怕开发者写了 `SELECT * FROM crm_contract;`（完全不带 `WHERE` 子句），PostgreSQL 也会在执行计划层自动重写为仅返回当前会话变量 `app.current_tenant` 对应的行；哪怕试图插入一条伪造其他租户 ID 的记录，也会被 `WITH CHECK` 策略当场拦截报错！\n\n在 Java + HikariCP 连接池落地 RLS 时，有一条**生死攸关的黄金法则**：设置会话变量时必须使用事务级指令 **`SET LOCAL app.current_tenant = \'...\'`**（配合 `@Transactional`），**严禁使用连接级 `SET`！** 因为连接池会复用物理 TCP 连接，一旦使用连接级 `SET`，若某次异常跳过清理步骤，下一个借用该连接的 B 租户请求就会继承 A 租户的会话上下文，酿成灾难性的“连接池串租户”事故。而 `SET LOCAL` 由 PostgreSQL 内核保证在当前事务 `COMMIT` 或 `ROLLBACK` 时自动重置清空，零泄漏可能！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'PostgreSQL Row-Level Security (RLS) 防泄漏铁桶配置 DDL',
              content: `-- 1. 严禁应用连接使用 superuser 或表 Owner！创建最小权限应用角色
--    注意：PostgreSQL 的 superuser 与默认情况下的 table owner 会绕过 RLS！
CREATE ROLE app_runtime NOINHERIT LOGIN PASSWORD 'strong_secret_rotated_via_vault';

-- 2. 创建共享多租户业务表（所有联合索引必须将 tenant_id 置于最左前缀！）
CREATE TABLE crm_ticket (
    tenant_id   BIGINT       NOT NULL,
    ticket_id   BIGINT       NOT NULL,
    customer_id BIGINT       NOT NULL,
    title       TEXT         NOT NULL,
    status      SMALLINT     NOT NULL DEFAULT 1,
    embedding   vector(1536),                       -- pgvector 语义向量列
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, ticket_id)
) PARTITION BY HASH (tenant_id);                    -- 按租户哈希分区，避免单表无限膨胀

-- 创建哈希分区（示例建 4 个，千万级生产常建 32~128 个）
CREATE TABLE crm_ticket_p0 PARTITION OF crm_ticket FOR VALUES WITH (MODULUS 4, REMAINDER 0);
CREATE TABLE crm_ticket_p1 PARTITION OF crm_ticket FOR VALUES WITH (MODULUS 4, REMAINDER 1);
CREATE TABLE crm_ticket_p2 PARTITION OF crm_ticket FOR VALUES WITH (MODULUS 4, REMAINDER 2);
CREATE TABLE crm_ticket_p3 PARTITION OF crm_ticket FOR VALUES WITH (MODULUS 4, REMAINDER 3);

CREATE INDEX idx_ticket_tenant_status ON crm_ticket (tenant_id, status, created_at DESC);

-- 3. 授权给应用角色
GRANT SELECT, INSERT, UPDATE, DELETE ON crm_ticket TO app_runtime;

-- 4. 启用并强制执行 RLS（FORCE 确保即便偶发以表 Owner 执行也同样受限）
ALTER TABLE crm_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_ticket FORCE ROW LEVEL SECURITY;

-- 5. 定义双向安全策略：
--    USING 控制 SELECT/UPDATE/DELETE 可见行；
--    WITH CHECK 控制 INSERT/UPDATE 写入行归属；
--    current_setting(..., true) 在未设置变量时返回 NULL -> 强转比较返回 false（默认零信任拒绝全部行！）
CREATE POLICY tenant_isolation_policy ON crm_ticket
    AS PERMISSIVE
    FOR ALL
    TO app_runtime
    USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT);`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Spring DataSource / Transaction 拦截层：事务边界自动注入 `SET LOCAL`',
              content: `/**
 * 自定义 DataSource 事务管理器：每次开启 DB 事务瞬间注入 PostgreSQL 事务级租户上下文。
 * 配合连接池 (HikariCP) 使用 SET LOCAL，事务结束即自动销毁，杜绝连接复用串租户！
 */
@Component
public class TenantRlsTransactionManager extends DataSourceTransactionManager {

    public TenantRlsTransactionManager(DataSource dataSource) {
        super(dataSource);
    }

    @Override
    protected void doBegin(Object transaction, TransactionDefinition definition) {
        super.doBegin(transaction, definition);

        Long tenantId = TenantContextHolder.getRequiredTenantId();
        if (tenantId == null || tenantId <= 0) {
            throw new SecurityException("缺失合法租户上下文，拒绝开启数据库事务");
        }

        // 获取当前事务已绑定的物理连接
        ConnectionHolder conHolder = (ConnectionHolder)
                TransactionSynchronizationManager.getResource(obtainDataSource());
        Connection conn = Objects.requireNonNull(conHolder).getConnection();

        // 使用参数化 set_config(..., is_local => true) 等价于 SET LOCAL，同时杜绝 SQL 注入！
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT set_config('app.current_tenant', ?, true)")) {
            ps.setString(1, String.valueOf(tenantId));
            ps.execute();
        } catch (SQLException ex) {
            // 绑定失败必须立刻回滚并中断，绝不允许裸连接继续执行业务 SQL
            super.doRollback(new DefaultTransactionStatus(
                    transaction, true, false, definition.isReadOnly(), false, null));
            throw new DataAccessResourceFailureException("注入 PG RLS 租户上下文失败", ex);
        }
    }
}`
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 RLS 性能优化关键：为什么所有二级索引必须以 `tenant_id` 打头？',
              content: '开启 RLS 后，PostgreSQL 相当于给每条查询自动附带 `AND tenant_id = X`。如果你的索引建在 `(status, created_at)` 上而非 `(tenant_id, status, created_at)`，优化器就可能先扫描全平台所有租户的 `status=1` 记录，再逐行回表过滤 `tenant_id`，性能雪崩！将 `tenant_id` 永远放在 B-Tree 复合索引最左列，不仅让单租户数据在索引页上物理聚簇（大幅提升 Buffer Pool 缓存命中率），更能实现真正的 `Index Only Scan`。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、Polyglot 多模混合检索与 CDC 实时同步编排架构',
          blocks: [
            {
              type: 'text',
              content: '现代企业级 SaaS 早已不是简单的 CRUD 表单系统。单一租户往往同时需要四类截然不同的数据访问形态：\n1. **高可靠核心交易（OLTP）**：工单流转、合同审批、权限变更——需要严格 ACID 与 RLS 安全边界（**PostgreSQL**）。\n2. **高频配置与配额限流**：租户套餐权限、热点字典、API 令牌桶——需要亚毫秒内存访问（**Redis**，强制 Key 前缀 `t:{tenantId}:...`）。\n3. **全文模糊检索 + AI 语义混合搜索**：按关键字高亮检索百万工单，同时结合 RAG 大模型语义相似度检索知识库（**Elasticsearch** + **PostgreSQL `pgvector`**）。\n4. **租户级实时 BI 大屏分析**：老板随时拖拽查询过去一年各销售团队的转化率漏斗与同比趋势（**ClickHouse**）。\n\n千万不要在 Java 业务代码里用“双写/四写”（写完 PG 再同步调用 ES API 和 ClickHouse API）——任何下游抖动或部分失败都会造成长期数据不一致。遵循 Martin Kleppmann 在《DDIA》第 12 章提出的 **“围绕不可变日志解耦单一事实源（Source of Truth）与派生数据系统（Derived Data）”** 思想，应以 **PostgreSQL WAL 逻辑复制 + Debezium CDC + Kafka** 作为中枢神经，将数据以亚秒级延迟、严格按租户有序地扇出至下游各异构引擎！'
            },
            {
              type: 'diagram',
              title: '图 35-2：SaaS 多模混合架构（PG 单一事实源 + Debezium CDC 扇出异构引擎）',
              content: `                         ┌──────────────────────────────┐
                         │    Java SaaS 业务微服务群     │
                         └──┬──────────┬─────────────┬──┘
              热缓存/配额读写 │          │ ACID写 + RLS │ 混合检索 / BI 查询
                            ▼          ▼             ├──────────────────┐
                ┌────────────────┐ ┌──────────────────────┐             │
                │ Redis Cluster  │ │ PostgreSQL 16 (SoT)  │             │
                │ Key: t:{tid}:* │ │ • ACID 业务表 + RLS  │             │
                │ 租户配额/热缓存 │ │ • pgvector HNSW 向量 │             │
                └────────────────┘ └──────────┬───────────┘             │
                                              │ WAL 逻辑复制 (pgoutput)  │
                                              ▼                         │
                                   ┌──────────────────────┐             │
                                   │   Debezium Connect   │             │
                                   └──────────┬───────────┘             │
                                              │ Kafka Topic (Key = tenant_id:doc_id)
                          ┌───────────────────┴───────────────────┐     │
                          ▼                                       ▼     ▼
             ┌─────────────────────────┐             ┌─────────────────────────┐
             │  Elasticsearch 8 集群    │             │    ClickHouse 集群       │
             │ • routing = tenant_id   │             │ • ReplacingMergeTree    │
             │ • BM25 全文检索 + 高亮   │             │ • ORDER BY (tenant_id,  │
             │ • 过滤查询强制注入租户   │             │   created_date, id)     │
             └─────────────────────────┘             └─────────────────────────┘`
            },
            {
              type: 'code',
              lang: 'sql',
              title: '多模检索关键配置：pgvector 租户向量检索优化 + ClickHouse 幂等去重表',
              content: `-- [1] PostgreSQL + pgvector 0.8+：结合分区与迭代扫描实现租户级高精度向量检索
--     注意：全局单张大表建 HNSW 索引时，带 WHERE tenant_id = ? 的过滤可能导致 Top-K 召回不足！
--     解法：按租户哈希分区 + pgvector 0.8 开启 hnsw.iterative_scan = strict_order
SET LOCAL hnsw.iterative_scan = 'strict_order';
SET LOCAL hnsw.ef_search = 100;

SELECT ticket_id, title, 1 - (embedding <=> $1::vector) AS cosine_sim
FROM crm_ticket
-- RLS 会自动附加 tenant_id = current_setting('app.current_tenant')::bigint
WHERE status = 1
ORDER BY embedding <=> $1::vector
LIMIT 10;

-- [2] ClickHouse 租户实时分析表：使用 ReplacingMergeTree 优雅处理 CDC 乱序/重放更新
CREATE TABLE saas_bi.crm_ticket_analytics (
    tenant_id    Int64,
    ticket_id    Int64,
    status       Int8,
    amount_cents Int64,
    created_date Date,
    updated_ms   Int64,       -- 来自 PG CDC 的事务时间戳/LSN，用于判定最新记录
    is_deleted   UInt8        -- 软删标记：CDC 收到 DELETE 事件写入 is_deleted = 1
) ENGINE = ReplacingMergeTree(updated_ms)
PARTITION BY toYYYYMM(created_date)
ORDER BY (tenant_id, created_date, ticket_id);
-- 查询时按 tenant_id 前缀跳过 99.9% 不相干租户数据块（Granules），配合 FINAL 或 argMax 去重`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Kafka CDC 消费者：Elasticsearch 按 `tenant_id` 自定义路由与乐观版本防乱序',
              content: `@Service
@RequiredArgsConstructor
public class EsTenantCdcIndexer {

    private final ElasticsearchClient esClient;

    /**
     * 批量消费 Debezium PG WAL 变更事件并同步至 Elasticsearch。
     * 关键技巧：
     * 1. routing = tenantId：确保同一租户全部文档落入同一 ES Shard，查询只打 1 个分片！
     * 2. version = pgLsn & EXTERNAL：即使重试乱序，旧 LSN 事件绝不会覆盖新版本文档！
     */
    @KafkaListener(topics = "pg.public.crm_ticket", containerFactory = "batchFactory")
    public void onTicketChanges(List<CdcEnvelope<TicketRecord>> events) throws IOException {
        BulkRequest.Builder bulk = new BulkRequest.Builder();

        for (CdcEnvelope<TicketRecord> ev : events) {
            long lsnVersion = ev.getSource().getLsn();
            String tenantRouting = String.valueOf(ev.getTenantId());
            String docId = ev.getTenantId() + "_" + ev.getRecordId();

            if (ev.isDelete()) {
                bulk.operations(op -> op.delete(d -> d
                        .index("saas_crm_tickets_v1")
                        .id(docId)
                        .routing(tenantRouting)
                        .version(lsnVersion)
                        .versionType(VersionType.External)
                ));
            } else {
                bulk.operations(op -> op.index(idx -> idx
                        .index("saas_crm_tickets_v1")
                        .id(docId)
                        .routing(tenantRouting)
                        .version(lsnVersion)
                        .versionType(VersionType.External)
                        .document(ev.getAfter())
                ));
            }
        }

        BulkResponse response = esClient.bulk(bulk.build());
        if (response.errors()) {
            // 忽略 409 version_conflict_engine_exception（说明更新的 LSN 已落盘），其余错误抛出重试
            handleNonVersionConflictErrors(response);
        }
    }
}`
            },
            {
              type: 'lab-link',
              labId: 'db-advisor',
              title: '打开交互实验室：企业级多模数据库架构选型顾问',
              desc: '输入你的业务并发、一致性、多租户隔离与混合检索诉求，在线推演 PostgreSQL / MySQL / Redis / ES / ClickHouse / pgvector 最优组合方案。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、噪声邻居治理、冷热分层与 VIP 租户无停机迁移',
          blocks: [
            {
              type: 'text',
              content: '当 Pool 集群运行 1~2 年后，SaaS 平台必然遭遇两大运维硬骨头：\n\n**1. 噪声邻居（Noisy Neighbor）治理**：某个租户突然导入 500 万条历史线索或运行复杂导出 SQL，把整个共享库的磁盘 IOPS、CPU 和连接池吃干抹净，导致同一分片上的其他 5000 家无辜客户全部页面卡死。必须建立三道隔离舱壁（Bulkhead）：\n- **租户级连接数配额与令牌桶限流**：网关按 `tenant_id + plan_tier` 限制 QPS 与并发在途请求数（如免费版最多占用 5 个并发 DB 槽位），避免单租户耗尽 HikariCP 连接池。\n- **租户级查询超时熔断**：通过 `SET LOCAL statement_timeout = \'3000ms\'` 在事务级截杀长尾慢 SQL；重型导出与 BI 报表强制路由至只读从库或 ClickHouse。\n- **ES 路由分片隔离与大租户独立索引**：在 ES 中，如果某个超级租户数据量超过 50GB，单一 `routing=tenant_id` 分片会变热点巨无霸，此时应通过租户路由映射表为该大租户分配专属索引（如 `saas_tickets_vip_8899`），实现透明升级。\n\n**2. 冷热数据分层与 VIP 无停机“破壳升舱”（Pool -> Silo）**：\n- **冷热分层**：SaaS 90% 的查询集中在最近 90 天活跃数据。通过 PostgreSQL 按时间分区 + 归档作业，将超过 1 年的已完结工单自动转为压缩列存 **Apache Parquet / Iceberg** 归档至对象存储（S3/OSS），存储成本直降 85%，历史查询通过 DuckDB/Trino 联邦查询按需拉取。\n- **VIP 租户无停机迁移（Pool -> Silo）**：当中型客户成长为世界 500 强并采购私有化/专属 Silo 套餐时，执行四步平滑升舱：① 为其创建目标 Silo 库；② 启动基于 Debezium/pglogical 的单租户历史全量拷贝 + 增量 CDC 实时追平；③ 校验源库与目标库该租户行级 Checksum 100% 一致；④ 在控制面短暂对该租户开启 500ms 写冻结，待最后一条 WAL 追平后切换 `TenantRoutingDataSource` 路由表，实现业务无感知迁移！'
            },
            {
              type: 'list',
              ordered: true,
              title: 'VIP 租户从 Pool 无痛迁移至 Silo 生产四步 Checklist',
              items: [
                '**阶段一（全量 + 增量双跑）**：基于目标 `tenant_id` 过滤条件，通过逻辑复制或 CDC 槽捕获该租户所有增量写入，同步初始化目标 Silo 库，源 Pool 集群业务零中断。',
                '**阶段二（增量追平与校验）**：监控复制延迟降至 < 100ms，运行影子读流量比对与分块 `MD5/COUNT` 校验工具，确保主表、向量表与关联明细完全一致。',
                '**阶段三（短停写原子切流）**：仅针对该单一 `tenant_id` 在网关开启 300~500ms 写请求暂停（排队缓冲而非报错），确认最后一笔事务 LSN 已在 Silo 落盘后，原子刷新租户路由元数据，流量切至 Silo。',
                '**阶段四（观察回滚窗与清理）**：保留反向同步 48 小时作为紧急回滚逃生舱；确认无异常后，在原 Pool 库分批低峰物理清理该租户历史数据并释放空间。'
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '开启 PostgreSQL RLS 后，如果运维人员需要做跨租户全局统计，或者定时清理脚本需要扫全表，被 RLS 挡住了怎么办？',
                  a: '可以通过最小权限角色隔离解决：日常业务微服务使用严格受 RLS 约束的 `app_runtime` 账号；而内部可信后台报表/归档任务使用单独申请审计的只读或特权角色（被授予 `BYPASSRLS` 属性，且仅允许从内网堡垒机/调度机 IP 访问），从身份鉴权层将“面向用户的多租户路径”与“平台全局运维路径”彻底物理解耦。'
                },
                {
                  q: '在 Elasticsearch 中使用 `routing = tenant_id` 有什么优缺点？遇到千万文档的超级租户如何避免单分片过热？',
                  a: '**优点**：写入和查询只命中 1 个 Shard，无需广播全部 30 个分片做 Scatter-Gather，CPU 开销暴降 95%，查询 P99 极稳。**缺点**：若出现特大租户（如数据占全平台 30%），其所在单分片体积膨胀、写入与查询全打在一台数据节点上。**破局方案**：ES 支持 `index.routing_partition_size` 参数（允许单个租户路由分散到 M 个分片子集，如 4 个分片），或直接通过租户索引路由器把 VIP 租户映射到独立 Index，小租户继续共享大索引。'
                },
                {
                  q: '如果某个租户在 Pool 共享表里用 `pgvector` 做 HNSW 近似最近邻检索，为什么经常返回不到 10 条结果（召回塌陷）？',
                  a: '这是因为 HNSW 索引是在检索阶段“先找全局最相近的 `ef_search` 个点，再做后置过滤（Post-Filtering）”！如果某小租户数据只占全表 0.1%，全局最近的 40 个向量里可能只有 2 条属于该租户，过滤后就只剩 2 条。**解法有三种**：① 升级到 `pgvector 0.8+` 并开启 `hnsw.iterative_scan = strict_order`，让内核自动扩大图遍历范围直到凑齐 Limit；② 对头部大租户建局部索引（Partial Index: `WHERE tenant_id = 8899`）或独立分区；③ 中小租户走按 `tenant_id` 哈希分区，大幅缩小单个 HNSW 图内的租户基数。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],

  // ===========================================================================
  // 15 Deep Exercises (5 per chapter, mixing single, multi, code, scenario)
  // ===========================================================================
  exercises: [
    // ---------- Chapter 33: 电商秒杀 (ex-m9-01 ~ ex-m9-05) ----------
    {
      id: 'ex-m9-01',
      chapterId: 'case-ecommerce-seckill',
      type: 'single',
      difficulty: '高级',
      tags: ['秒杀架构', 'Redis主从异步', '防超卖'],
      source: '《高并发系统设计40问》+ 一线电商大促复盘',
      question: '在采用“Redis Cluster Lua 原子预扣减 + MQ 异步削峰 + MySQL 落库”的秒杀架构中，若某个 Redis Master 节点执行完 Lua 扣减并向应用返回成功，但在异步同步给 Slave 前瞬间宕机，Slave 升主导致 Redis 库存短暂回退并多放行了 5 个请求。此时系统靠什么机制保证最终**绝对不超卖**？',
      options: [
        '靠 Nginx OpenResty 网关层的令牌桶限流自动拦截这 5 个多余请求',
        '靠 RocketMQ / Kafka 的 Exact-Once 语义自动丢弃超出库存的消息',
        '靠 MySQL 事务终态层的原子条件更新 `UPDATE sku_stock_bucket SET avail_stock = avail_stock - 1 WHERE ... AND avail_stock >= 1`，余量不足时返回 0 行影响并回滚订单',
        '靠 Redis 的 AOF `appendfsync everysec` 持久化策略彻底杜绝主从切换丢数据'
      ],
      answer: 2,
      hint: '区分“挡流量的缓存层”与“保证最终一致与资金/库存准确性的持久化终态层”。',
      explanation: 'Redis 主从复制默认异步，且 AOF `everysec` 仍可能丢失 1 秒数据，因此 Redis 预扣减的核心职责是拦截 99.9% 的无效流量，而**最终零超卖的铁律必须由关系型数据库（MySQL InnoDB 行锁 + `WHERE avail_stock >= qty` 原子条件扣减）兜底**。多放行的 5 条消息进入消费端扣减 MySQL 时，`affected_rows == 0`，事务回滚订单并返回抢购失败，绝不超卖。'
    },
    {
      id: 'ex-m9-02',
      chapterId: 'case-ecommerce-seckill',
      type: 'multi',
      difficulty: '专家',
      tags: ['库存分桶', 'InnoDB热点锁', '幂等消费'],
      source: '大促高并发交易架构实战',
      question: '针对热点 SKU 在 MySQL 落库阶段面临的 InnoDB 单行写锁竞争瓶颈与 MQ 重复消费风险，以下哪些架构优化措施是正确且有效的？（多选）',
      options: [
        '将单个爆款 SKU 的库存水平拆分为 `bucket_no = 0..9` 共 10 行物理记录，将单行锁竞争稀释为 1/10',
        '在事务内尽量将“扣减热点库存”的 `UPDATE` 放在“插入订单记录”之后、紧贴 `COMMIT` 执行，以最大限度压缩排他锁（X-Lock）持有时间',
        '在 `seckill_order` 表建立 `UNIQUE KEY(user_id, activity_id, sku_id)`，利用数据库唯一约束保证 MQ 重复投递时不会重复建单和重复扣库存',
        '将事务隔离级别提高到 `SERIALIZABLE`，通过串行化锁彻底消除单行更新冲突'
      ],
      answer: [0, 1, 2],
      hint: '思考行锁粒度、持锁时长、数据库幂等约束，以及 `SERIALIZABLE` 对高并发吞吐的影响。',
      explanation: 'A 正确：水平分桶直接把单点锁拆散到多行，吞吐线性提升。B 正确：先插无锁冲突的新订单行，最后再锁热点库存行并立刻提交，可将热点持锁时长从十几毫秒压至 1ms 以内。C 正确：唯一索引是应对 MQ At-Least-Once 重复消费最可靠的幂等防线。D 错误：`SERIALIZABLE` 会引入大规模共享读锁与严格串行阻塞，在高并发秒杀下会直接拖垮吞吐量。'
    },
    {
      id: 'ex-m9-03',
      chapterId: 'case-ecommerce-seckill',
      type: 'code',
      difficulty: '高级',
      tags: ['Redis Lua', '原子预扣减'],
      source: '秒杀缓存原子扣减实战',
      question: '请补全下方 Redis Lua 秒杀原子预扣减脚本的关键两行代码：判断当前库存是否充足（不足返回 `-3`），以及使用 `DECRBY` 原子扣减库存并返回剩余库存。',
      code: `local stockKey = KEYS[1]
local userKey = KEYS[2]
local userId = ARGV[1]
local buyQty = tonumber(ARGV[2])

local stock = tonumber(redis.call('GET', stockKey))
if (not stock) then return -1 end
if (redis.call('SISMEMBER', userKey, userId) == 1) then return -2 end

-- 请补全库存校验与原子扣减逻辑：
__BLANK__

redis.call('SADD', userKey, userId)
return remain`,
      codeLang: 'lua',
      placeholder: "if (stock < buyQty) then return -3 end\nlocal remain = redis.call('DECRBY', stockKey, buyQty)",
      acceptedAnswers: [
        "if (stock < buyQty) then return -3 end\nlocal remain = redis.call('DECRBY', stockKey, buyQty)",
        "if stock < buyQty then return -3 end\nlocal remain = redis.call('DECRBY', stockKey, buyQty)",
        "if (stock < buyQty) then return -3 end; local remain = redis.call('DECRBY', stockKey, buyQty)",
        "if stock < buyQty then\n    return -3\nend\nlocal remain = redis.call('DECRBY', stockKey, buyQty)"
      ],
      solutionCode: `if (stock < buyQty) then return -3 end
local remain = redis.call('DECRBY', stockKey, buyQty)`,
      hint: '先比较 `stock < buyQty` 返回 `-3`，再调用 `redis.call(\'DECRBY\', stockKey, buyQty)` 将结果赋给 `remain`。',
      explanation: 'Lua 脚本在 Redis 主线程中原子执行。必须先校验 `stock < buyQty` 拒绝超扣，再通过 `DECRBY` 扣减指定件数并赋值给 `remain`，随后在脚本内将用户加入 `SADD` 已购集合，全流程无竞态窗口。'
    },
    {
      id: 'ex-m9-04',
      chapterId: 'case-ecommerce-seckill',
      type: 'single',
      difficulty: '中级',
      tags: ['状态机CAS', '延迟关单', '并发控制'],
      source: '交易系统订单生命周期管理',
      question: '秒杀订单设置 15 分钟未支付自动关单释放库存。若用户在第 14 分 59.9 秒完成付款，第三方支付异步回调线程与超时关单线程几乎同时抵达后端服务。下列哪种处理方式最严谨可靠？',
      options: [
        '在内存中先 `SELECT status` 判断订单是否为未支付，若是则再执行 `UPDATE` 改状态',
        '支付回调和超时关单均执行带前置状态条件的数据库 CAS 更新 `WHERE order_id = ? AND status = 0`；若关单先成功，支付回调收到 0 行影响后自动触发原路退款',
        '为超时关单增加 30 秒缓冲期不执行数据库更新，仅依赖前端倒计时控制',
        '不管状态如何，超时关单直接执行库存 `+1`，再由用户联系客服手工处理异常订单'
      ],
      answer: 1,
      hint: '利用数据库行级排他锁与条件 `WHERE status = 0` 实现状态机原子流转。',
      explanation: '先 `SELECT` 再 `UPDATE` 存在典型竞态窗口，可能出现“订单被标记为已支付的同时库存却被关单线程释放”的严重资损。采用乐观状态机 CAS（`WHERE order_id = ? AND status = 0`）后，InnoDB 行锁保证两个写操作严格串行且仅有一个返回 `affected_rows == 1`：若支付先胜出，关单直接幂等退出不释放库存；若关单先胜出，支付回调识别冲突并自动原路退款，彻底避免“钱货两空”或“一货两卖”。'
    },
    {
      id: 'ex-m9-05',
      chapterId: 'case-ecommerce-seckill',
      type: 'scenario',
      difficulty: '专家',
      tags: ['秒杀架构评审', '全链路高可用'],
      source: '架构师评审实战模拟',
      question: '你正在主持公司双十一“1000 台半价手机、预计 80 万 QPS 涌入”秒杀专场上线前架构评审，请从以下 5 项设计提案中勾选**必须采纳的核心正确措施**（剔除存在严重隐患的反模式）：',
      checklist: [
        { text: '商品静态详情页推送至 CDN，并在 L7 OpenResty 网关层增加单 UID/IP 限流及 `shared_dict` 售罄本地缓存短路', isKey: true },
        { text: 'Redis Lua 预扣减成功但 RocketMQ 同步投递失败时，立即回滚 Redis 扣减的库存与用户防重标记，防止出现“幽灵少卖”', isKey: true },
        { text: '除了投递 15 分钟 MQ 延迟消息关单外，配合基于 `(status, expire_at)` 索引的定时扫表任务兜底，防止事务提交后宕机漏发延迟消息', isKey: true },
        { text: '为了防止少卖，在 Redis 中设置 1000 件库存，等用户真正完成微信支付回调后再去扣减 Redis 和 MySQL 库存', isKey: false },
        { text: '为了确保 Redis 和 MySQL 强一致，在 Redis 扣减后采用分布式 2PC（Seata XA）同步锁住 Redis 与 MySQL 完成下单', isKey: false }
      ],
      hint: '识别哪两项分别是“付款减库存踩坑”和“在百万并发热点链路引入重型 XA 锁导致雪崩”。',
      explanation: '前三项构成了高可用秒杀闭环：边缘漏斗抗峰、MQ 失败精准回补防少卖、延迟消息+扫表双保险释放库存。第四项“付款减库存”会让 80 万人全部创单涌入支付网关引发大面积退款灾难；第五项在秒杀高并发写链路引入分布式 XA 两阶段锁会将吞吐压垮至个位数，完全背离削峰填谷原则。'
    },

    // ---------- Chapter 34: 金融账务与热账户 (ex-m9-06 ~ ex-m9-10) ----------
    {
      id: 'ex-m9-06',
      chapterId: 'case-fintech-ledger',
      type: 'single',
      difficulty: '入门',
      tags: ['金融精度', '数据结构', '复式记账'],
      source: '金融核心账务开发规范',
      question: '在设计金融账务与清结算核心表时，以下关于金额字段类型与 Java 运算类型的选型，哪一项是**完全合规且工业界推荐**的？',
      options: [
        '数据库使用 `DOUBLE(16,2)`，Java 使用 `double` 以获得最高 CPU 浮点运算性能',
        '数据库使用 `DECIMAL(19,4)`，Java 使用 `new BigDecimal(doubleVal)` 构造对象做计算',
        '数据库使用 `BIGINT` 存储最小货币单位（如人民币“分”）配合 Java `long`，或多币种场景使用 `NUMERIC(19,4)` 配合 `new BigDecimal(String)` 与银行家舍入法',
        '数据库使用 `VARCHAR(32)` 存明文小数，每次对账在 SQL 中直接 `CAST(amount AS FLOAT)` 求和'
      ],
      answer: 2,
      hint: 'IEEE 754 二进制浮点数无法精确表示 `0.1`，且 `new BigDecimal(0.1)` 会将浮点误差直接带入 `BigDecimal`！',
      explanation: '选项 A 和 D 使用二进制浮点数必现精度丢失；选项 B 是极其隐蔽的 Java 经典坑：`new BigDecimal(0.1)` 实际构造出的值是 `0.100000000000000005551115123...`！正确做法是采用 `BIGINT`（分/厘）+ `long` 或 `NUMERIC(19,4)` + `BigDecimal(String)`，零舍入隐患。'
    },
    {
      id: 'ex-m9-07',
      chapterId: 'case-fintech-ledger',
      type: 'single',
      difficulty: '高级',
      tags: ['死锁免疫', '转账事务', '行锁顺序'],
      source: '《DDIA》Ch.7 + 支付核心并发控制',
      question: '账户 A (`id=1001`) 与账户 B (`id=2002`) 并发互相转账（T1: A->B，T2: B->A）。若账务引擎对所有参与动账的账户强制执行“去重并按 `account_id` 严格升序加排他锁 (`ORDER BY account_id ASC FOR UPDATE`)”，这从原理上打破了 Coffman 死锁四条件中的哪一项？',
      options: [
        '互斥条件（Mutual Exclusion）',
        '不可剥夺条件（No Preemption）',
        '循环等待条件（Circular Wait）',
        '占有且等待条件（Hold and Wait）'
      ],
      answer: 2,
      hint: '全序加锁并没有取消排他锁互斥，也没有一次性原子释放已有锁，而是让等待图变成有向无环图（DAG）。',
      explanation: '数据库行级排他锁仍满足互斥、不可剥夺以及先锁 1001 再锁 2002 的占有且等待；但由于所有事务都必须严格按 `1001 -> 2002` 的全局升序申请资源，不可能出现“T1 占 1001 等 2002 且 T2 占 2002 等 1001”的等待闭环，因此从数学上永久打破了**循环等待（Circular Wait）**条件。'
    },
    {
      id: 'ex-m9-08',
      chapterId: 'case-fintech-ledger',
      type: 'code',
      difficulty: '高级',
      tags: ['防死锁SQL', '行级锁排序'],
      source: '支付核心账务引擎实现',
      question: '在金融转账事务中，需要在 PostgreSQL/MySQL 中批量锁定涉及的多个账户行并确保数据库执行计划严格按 `account_id` 升序加排他锁（防止 AB-BA 死锁）。请补全下方 SQL 语句的末尾子句：',
      code: `SELECT account_id, available_balance, allow_overdraft, status, version
FROM ledger_account
WHERE account_id IN (1001, 2002)
__BLANK__;`,
      codeLang: 'sql',
      placeholder: 'ORDER BY account_id ASC FOR UPDATE',
      acceptedAnswers: [
        'ORDER BY account_id ASC FOR UPDATE',
        'ORDER BY account_id FOR UPDATE',
        'order by account_id asc for update',
        'order by account_id for update'
      ],
      solutionCode: 'ORDER BY account_id ASC FOR UPDATE',
      hint: '显式按主键升序排序并加排他行锁。',
      explanation: '即便应用层传入 `IN (1001, 2002)` 已排序，数据库优化器仍可能改变访问顺序。显式声明 `ORDER BY account_id ASC FOR UPDATE`（`account_id` 为主键索引）可强制存储引擎按主键升序逐行获取排他锁，根除并发双向转账死锁。'
    },
    {
      id: 'ex-m9-09',
      chapterId: 'case-fintech-ledger',
      type: 'multi',
      difficulty: '专家',
      tags: ['热账户', '子账户分桶', '缓冲批量入账'],
      source: '支付宝/第三方支付热账户架构实战',
      question: '在春晚发红包与双十一大促收单场景中，为了攻克“平台营销出资户”和“平台收单过渡户”的超级热账户单行锁争用瓶颈，以下哪些设计方案及适用边界判断是正确的？（多选）',
      options: [
        '对于高频扣款且需严格防透支的“平台红包出资户”，适合采用**物理子账户分桶**（拆成 64~128 个子户并预分配预算），将行锁冲突稀释 N 倍',
        '对于高频只进不出的“平台手续费收入户 / 收单过渡户”，适合采用**缓冲批量入账**：同步事务纯追加写 `hot_account_buffer`（不锁热户），后台每 200ms 聚合数百条流水一次更新余额',
        '缓冲批量入账时，写入普通用户扣款与写入热账户缓冲明细 `hot_account_buffer` 必须放在**同一个本地数据库事务**中，防止扣完用户钱却丢失热户入账流水',
        '缓冲批量入账可以直接把热账户加款请求扔进 Redis 异步队列，即便 Redis 宕机丢几条收入流水也没关系，第二天改一下 `ledger_entry` 历史记录补上即可'
      ],
      answer: [0, 1, 2],
      hint: '金融账务严禁丢流水、严禁篡改历史不可变分录，务必关注原子性与不可变账本红线。',
      explanation: 'A 正确：出资热户需要强防透支校验，物理子账户分桶可兼顾高并发与实时余额防透支。B 正确：入账热户通过缓冲批合并可将万级锁竞争压缩上千倍。C 正确：同事务写缓冲表是保证“借贷最终必然守恒、不丢半边账”的底线。D 严重错误：把未落盘的资金流水托管给易失缓存且篡改历史分录，触犯了金融账务两大绝对红线。'
    },
    {
      id: 'ex-m9-10',
      chapterId: 'case-fintech-ledger',
      type: 'scenario',
      difficulty: '专家',
      tags: ['复式记账', 'T+1对账', '幂等与差错处理'],
      source: '金融清结算架构评审实战',
      question: '作为支付核心架构师，你正在评审新上线的跨境清结算与 T+1 对账系统方案。请勾选出以下 5 条设计中**符合金融级强一致与可审计标准的正确实践**：',
      checklist: [
        { text: '每笔业务记账必须遵循复式记账，在事务提交前校验 `SUM(debit) == SUM(credit)`，且 `ledger_entry` 设为 Append-Only 不可变账本，差错只能通过红字冲正修正', isKey: true },
        { text: '记账凭证表建立 `UNIQUE(biz_seq_no, biz_type)` 唯一索引，确保上游超时重试携带同一业务流水号时严格幂等不重复动账', isKey: true },
        { text: 'T+1 外部渠道对账引入“跨日暂记缓冲池（Suspense Pool）”，将 23:59:59 跨日时间差单边账暂挂待 T+2 自动核销，避免误报资损', isKey: true },
        { text: '为了提升对账速度，发现银行长款（渠道已扣款但我方无记录）时，由对账脚本直接 `UPDATE` 用户的 `available_balance` 字段加钱，无需补写记账凭证和分录', isKey: false },
        { text: '在 MySQL 账务库中将隔离级别设为 `READ UNCOMMITTED`，以减少锁开销提升转账并发度', isKey: false }
      ],
      hint: '检查是否破坏复式记账守恒（账实不符）或引入脏读资损。',
      explanation: '前三项是金融账务与清结算体系的三大支柱：不可变复式账本、全局幂等防重、跨日时间差暂记缓冲。第四项绕过记账引擎直接改余额快照会导致“余额与分录汇总不平”，日终稽核必炸；第五项 `READ UNCOMMITTED` 会读到其他未提交甚至随后回滚的转账余额（脏读），可能导致用户把空气钱提现，属于致命资损漏洞。'
    },

    // ---------- Chapter 35: 千万级多租户 SaaS 架构 (ex-m9-11 ~ ex-m9-15) ----------
    {
      id: 'ex-m9-11',
      chapterId: 'case-multitenant-saas',
      type: 'single',
      difficulty: '专家',
      tags: ['PostgreSQL RLS', 'HikariCP', '连接池隔离'],
      source: '多租户 SaaS 安全事故复盘',
      question: '在 Java Spring + HikariCP 连接池架构下接入 PostgreSQL 行级安全策略（RLS）时，必须在数据库事务内执行 `SET LOCAL app.current_tenant = ?`（或 `set_config(..., true)`），而**绝对不能**使用普通会话级 `SET app.current_tenant = ?`。其根本原因是什么？',
      options: [
        '普通 `SET` 语法在 PostgreSQL 16 中已经被彻底废弃不支持',
        '普通 `SET` 会让 PostgreSQL 的 B-Tree 索引全部失效退化为全表扫描',
        'HikariCP 会复用物理连接；若使用会话级 `SET`，一旦请求异常跳过手工清理，下一个复用该连接的 B 租户将继承 A 租户上下文，导致严重跨租户数据泄漏；而 `SET LOCAL` 在事务结束时由 PG 内核自动清空',
        '`SET LOCAL` 会把租户 ID 写入 WAL 日志同步给从库，而普通 `SET` 不会'
      ],
      answer: 2,
      hint: '从物理连接池复用生命周期与事务边界自动重置机制的角度思考。',
      explanation: '连接池中的物理连接会被不同租户的请求交替借用。会话级 `SET` 会把变量残留在物理 Session 上直到连接关闭；只要某处 `finally` 漏清理或网络异常，就会引发灾难性的“串租户”泄漏。`SET LOCAL`（等价 `set_config(..., is_local => true)`）由 PostgreSQL 内核保证随事务 `COMMIT/ROLLBACK` 自动复原，配合 `NULLIF(current_setting(..., true), \'\')` 实现默认零信任拒绝，是连接池+RLS 的黄金法则。'
    },
    {
      id: 'ex-m9-12',
      chapterId: 'case-multitenant-saas',
      type: 'multi',
      difficulty: '高级',
      tags: ['多租户隔离', 'Silo/Bridge/Pool', 'RLS优化'],
      source: '《AWS SaaS Architecture Fundamentals》+ PostgreSQL 实战',
      question: '关于多租户 SaaS 数据库隔离模型与 PostgreSQL RLS 工程落地，以下哪些论述是正确的？（多选）',
      options: [
        '在 PostgreSQL 中，Bridge（独立 Schema）模式当租户规模突破数万级时，极易引发系统目录表（`pg_class`/`pg_attribute`）膨胀与连接元数据内存暴涨',
        'Pool（共享表）模式开启 PostgreSQL RLS 时，应用程序连接数据库必须使用**非 Superuser 且受 `FORCE ROW LEVEL SECURITY` 约束的最小权限角色**，否则 RLS 策略可能被绕过',
        'Pool 共享表中的所有高频业务二级索引都应将 `tenant_id` 置于联合索引最左前缀，以配合 RLS 自动注入的 `tenant_id = ?` 谓词实现高效索引扫描与数据页聚簇',
        '商业分层混合架构下，免费/标准中小租户入驻 Pool 共享集群，头部 VIP 大客户路由至专属 Silo 集群，可兼顾长尾低成本与头部强合规'
      ],
      answer: [0, 1, 2, 3],
      hint: '逐一核对系统目录限制、PG RLS 权限绕过陷阱、联合索引最左前缀原则及混合路由架构优势。',
      explanation: '四项全部正确！Bridge 模式受限于 PG Catalog 膨胀不适于十万级租户；PG 中 Superuser 默认绕过 RLS，表 Owner 在未加 `FORCE` 时也会绕过 RLS，因此必须独立低权角色 + `FORCE`；`tenant_id` 做索引最左列是 RLS 下高性能查询的生命线；Pool + Silo 混合路由是成熟商业 SaaS 的标准终态架构。'
    },
    {
      id: 'ex-m9-13',
      chapterId: 'case-multitenant-saas',
      type: 'code',
      difficulty: '高级',
      tags: ['PostgreSQL RLS', 'SQL安全策略'],
      source: 'PostgreSQL 内核安全实战',
      question: '请编写针对多租户共享表 `crm_ticket` 的 PostgreSQL RLS 策略语句：创建名为 `tenant_isolation_policy` 的策略，作用于 `app_runtime` 角色，要求查询与写入行的 `tenant_id` 必须等于 `current_setting(\'app.current_tenant\', true)::BIGINT`。',
      code: `ALTER TABLE crm_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_ticket FORCE ROW LEVEL SECURITY;

-- 请补全 CREATE POLICY 语句中的 USING 与 WITH CHECK 子句：
CREATE POLICY tenant_isolation_policy ON crm_ticket
    FOR ALL TO app_runtime
    __BLANK__;`,
      codeLang: 'sql',
      placeholder: "USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT)",
      acceptedAnswers: [
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT)",
        "USING (tenant_id = current_setting('app.current_tenant', true)::BIGINT) WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::BIGINT)",
        "USING (tenant_id = current_setting('app.current_tenant', true)::bigint) WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::bigint)",
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint)"
      ],
      solutionCode: `USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT)
WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::BIGINT)`,
      hint: '`USING` 校验现有行读取/修改权限，`WITH CHECK` 校验新插入/更新后的数据归属；别忘了 `current_setting` 第二个参数传 `true` 防止变量未设置时报错。',
      explanation: '在 PostgreSQL RLS 中，仅写 `USING` 只能保护读/删，必须配合 `WITH CHECK` 才能防止应用代码恶意或误操作向当前租户会话中 `INSERT` 属于其他租户的 `tenant_id` 记录；配合 `NULLIF(..., \'\')` 更可防止空字符串强转 `BIGINT` 抛出转换异常。'
    },
    {
      id: 'ex-m9-14',
      chapterId: 'case-multitenant-saas',
      type: 'single',
      difficulty: '高级',
      tags: ['Debezium CDC', 'Elasticsearch', 'ClickHouse', '最终一致'],
      source: '《DDIA》Ch.11 & Ch.12 派生数据架构',
      question: '在 SaaS 多模架构中，使用 Debezium 监听 PostgreSQL WAL 经 Kafka 异步同步到 Elasticsearch 与 ClickHouse。在网络抖动或消费者 Rebalance 重试场景下，如何保证同一条工单记录的**旧状态不会覆盖新状态**？',
      options: [
        '在业务 Java 代码中放弃 CDC，改为每次 `UPDATE` PostgreSQL 后同步调用 ES 和 ClickHouse 的 HTTP 接口',
        'Kafka 生产端按 `tenant_id:doc_id` 作为 Partition Key 保证同记录局部有序；同时 ES 写入传入 PG WAL LSN 作为外部版本号（`version_type=external`），ClickHouse 使用 `ReplacingMergeTree(updated_ms)` 按版本自动保留最新状态',
        '关闭 Kafka 的重试机制并将 ES 分片数固定设为 1，牺牲可用性换取绝对有序',
        '每天晚上把 ES 索引和 ClickHouse 表全部 `DROP` 掉，从 PostgreSQL 重新全量导入一次'
      ],
      answer: 1,
      hint: '结合 Kafka 同 Key 分区保序 + 下游搜索引擎/列存引擎自带的乐观单调版本机制。',
      explanation: '多模派生数据防乱序需要双层保险：传输层通过 `tenant_id:doc_id` 路由到同一 Kafka 分区确保正常流转有序；存储端利用 PostgreSQL 天然单调递增的 WAL LSN 或事务时间戳作为版本号——ES 的 `version_type=external` 会自动拒绝版本号更小的过期写请求（409 忽略即可），ClickHouse 的 `ReplacingMergeTree` 同样按版本列去重，实现高吞吐且严格最终一致。'
    },
    {
      id: 'ex-m9-15',
      chapterId: 'case-multitenant-saas',
      type: 'scenario',
      difficulty: '专家',
      tags: ['噪声邻居治理', '多模检索', '无停机迁移'],
      source: '千万级 SaaS 架构治理评审',
      question: '某 B2B SaaS 平台近期频发两起线上事故：① 某头部大客户执行复杂报表导出拖垮整片 Pool 集群；② 新上线 AI 向量检索模块后，中小租户反馈在共享大表上用 `pgvector` HNSW 检索经常只返回 1~2 条结果（期望 Top-10）。请勾选出**直击根因的正确整改措施**：',
      checklist: [
        { text: '在网关与事务层落地租户级并发配额限流与 `SET LOCAL statement_timeout`，将重型报表导出迁移至只读从库或 ClickHouse', isKey: true },
        { text: '针对数据量与查询量超标的大租户，基于 CDC 全量+增量同步与短暂写冻结切流方案，将其无停机升舱至独立 Silo 集群与专属 ES 索引', isKey: true },
        { text: '将 `pgvector` 升级至 0.8+ 并启用 `hnsw.iterative_scan = strict_order`，配合按 `tenant_id` 哈希分区，解决 HNSW 后置过滤导致的低基数租户召回塌陷', isKey: true },
        { text: '为了防止跨租户数据泄漏并加速查询，彻底删除所有表的 `tenant_id` 字段，让全平台 10 万个免费租户每人各自新建一套独立的 PostgreSQL Schema', isKey: false },
        { text: '直接把 PostgreSQL 的 `max_connections` 从 500 调大到 50,000，让噪声邻居和普通租户各自建立无限连接来消除排队等待', isKey: false }
      ],
      hint: '评估十万级 Schema 对 PG 目录的冲击，以及 50,000 个后端进程对 OS 内存与上下文切换的灾难性后果。',
      explanation: '前三项精准治理了噪声邻居、VIP 升舱和 `pgvector` 租户过滤召回塌陷三大痛点。第四项十万级 Schema 会直接打爆 PostgreSQL 系统目录与内存缓存；第五项 PostgreSQL 是多进程模型，强行将 `max_connections` 调至 50,000 会引发巨量内存 OOM 与严重 CPU 上下文切换抖动，让整台数据库瞬间雪崩。'
    }
  ]
};
