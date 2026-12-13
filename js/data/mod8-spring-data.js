// Module 08: Java + Spring Boot 4 Enterprise Data Access Layer & Distributed Transactions
export default {
  id: 'mod8',
  number: '08',
  title: 'Java + Spring Boot 4 企业数据访问层与分布式事务',
  subtitle: '打通 HikariCP 连接池、MyBatis/JPA 治理、@Transactional 8 大坑、Outbox/CDC 与零停机变更',
  icon: '🌱',
  level: '企业实战',
  estimatedHours: 16,
  books: [
    { title: '微服务架构设计模式', author: 'Chris Richardson', chapters: 'Ch.3-Ch.4 Saga & Outbox' },
    { title: 'Spring Boot 4 / Framework 7 Docs', author: 'Spring Team', chapters: 'Data Access & Transactions' },
    { title: 'DDIA', author: 'Martin Kleppmann', chapters: 'Ch.11 CDC 流处理' }
  ],
  chapters: [
    // =========================================================================
    // CHAPTER 29
    // =========================================================================
    {
      id: 'jdbc-hikaricp-orm',
      title: '29. JDBC、HikariCP 连接池公式与 MyBatis / JPA 深度治理',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '从 HikariCP 字节码级优化与连接数公式出发，彻底攻克 JDBC 批量写入瓶颈、MyBatis 注入与缓存脏读，以及 JPA N+1 与 OSIV 生产顽疾。',
      tags: ['HikariCP', 'JDBC 批处理', 'MyBatis 治理', 'JPA N+1', 'OSIV'],
      books: [
        '《Spring Boot 4 / Framework 7 Docs》Data Access',
        '《高性能MySQL》Ch.6-Ch.8 驱动与连接治理',
        'HikariCP Wiki: About Pool Sizing'
      ],
      enterpriseContext: '大促峰值时研发将 HikariCP maximum-pool-size 盲目拉高到 200，结果 8 核 MySQL CPU 瞬间飙到 100%、接口 RT 从 15ms 暴涨至 3 秒；另一核心订单列表接口因默认开启 JPA OSIV 且存在 N+1 查询，单页 100 条订单打出 101 条 SQL，直接把全站连接池打干。',
      sections: [
        {
          id: 'sec-29-1',
          heading: '一、HikariCP 极致内核与连接池 Sizing 黄金公式',
          blocks: [
            {
              type: 'text',
              content: '在 Spring Boot 4 与 Java 21/25 生产架构中，**HikariCP** 依然是默认且性能最极致的 JDBC 连接池。它之所以在微基准与高并发生产压测中稳定领先 C3P0、DBCP2 乃至传统 Druid，核心并非“参数更花哨”，而是从数据结构、无锁并发到字节码生成的全方位减法：\n\n1. **`ConcurrentBag` 无锁借还队列**：连接优先保存在线程私有的 `ThreadLocal<List<Object>>`（`threadList`）中，同一线程再次借连接几乎零竞争；其次扫描无锁 `CopyOnWriteArrayList`（`sharedList`）窃取空闲连接；池满时通过 `SynchronousQueue`（`handoffQueue`）将归还连接直接“手递手”交给等待线程，避免粗粒度 `ReentrantLock` 争抢。\n2. **`FastList` 定制集合**：替代 `ArrayList` 跟踪打开的 `Statement`，移除越界检查并采用**从尾部逆序遍历移除**（LIFO 命中率极高），消除数组元素整体左移拷贝。\n3. **Javassist 预编译代理字节码**：在编译/初始化期直接生成精简的 `HikariProxyConnection`、`HikariProxyPreparedStatement`，字节码体积极小，更容易被 HotSpot C2 JIT 内联优化。'
            },
            {
              type: 'diagram',
              title: '图 29-1：HikariCP ConcurrentBag 借还链路与多实例连接数预算模型',
              content: `  Java 业务线程 / Virtual Thread 借连接 (HikariDataSource.getConnection)
     │
     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                    HikariCP ConcurrentBag.borrow()                  │
  │  ① 先查本线程 ThreadLocal (threadList) ──► CAS(NOT_IN_USE→IN_USE)   │
  │         │ 未命中                                                    │
  │  ② 扫描全局 sharedList (CopyOnWriteArrayList) ──► CAS 抢占空闲连接   │
  │         │ 全被占用                                                  │
  │  ③ 阻塞在 handoffQueue (SynchronousQueue, timeout=connectionTimeout)│
  │         ▲ 其他线程 close() 归还连接时直接 handoff 递交，零唤醒惊群    │
  └─────────────────────────────────────────────────────────────────────┘
                                    │
  ══════════════════════════════════╪════════════════════════════════════
     K8s 集群连接数总预算 (必须纳入 HPA 最大副本数计算!)
     ┌────────────┐ ┌────────────┐       ┌────────────┐
     │ Order Pod1 │ │ Order Pod2 │  ...  │ Order PodN │  (HPA max=10)
     │  pool = 10 │ │  pool = 10 │       │  pool = 10 │
     └─────┬──────┘ └─────┬──────┘       └─────┬──────┘
           └──────────────┴────────┬───────────┘
                                   ▼  峰值并发总连接 = 10 × 10 = 100
                    ┌──────────────────────────────┐
                    │  MySQL / PostgreSQL Primary  │
                    │  8 vCPU + NVMe SSD           │
                    │  最优并发活跃连接 ≈ 16~24     │
                    └──────────────────────────────┘`
            },
            {
              type: 'text',
              content: '生产故障中最经典的反直觉误区是：“连接池报错 `Connection is not available`，赶紧把 `maximum-pool-size` 从 20 调大到 200！”——这几乎必然导致**数据库雪崩**。\n\nPostgreSQL 与 HikariCP 官方团队经过大量基准测试总结出著名的**连接池容量公式**：\n\n`connections = (core_count * 2) + effective_spindle_count`\n\n对于一台 **8 核 CPU + NVMe SSD** 的数据库主库，`effective_spindle_count` 近似为 0~1（SSD 没有机械磁头寻道等待，且通常有多个并行队列，但核心瓶颈在 CPU 与内存锁），该实例的**最优并发活跃连接数仅在 16 ~ 24 左右**。强行配置 200 个活跃连接会导致三层性能退化：\n\n1. **OS 线程上下文切换风暴**：8 核 CPU 同一时刻只能运行 8 个线程，200 个并发执行 SQL 的工作线程迫使内核频繁抢占调度，CPU L1/L2 Cache 命中率断崖式下跌。\n2. **数据库内部锁竞争非线性恶化**：MySQL InnoDB 的 `trx_sys->mutex`、`lock_sys`、Buffer Pool LRU/Flush 链表锁，以及 PostgreSQL 的 `ProcArrayLock`、`LWLock` 在高并发下严格遵循**通用可扩展性定律（USL）**——超过拐点后，并发越高、总 TPS 反而越低。\n3. **排队的正确位置应在应用侧，而非数据库内部**：把多余请求挡在 HikariCP 的 `handoffQueue`（微秒级轻量排队）或网关限流层，远比让 200 个连接冲进数据库争抢锁与内存高效得多！'
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 高危事故警示：max-lifetime 与 Virtual Threads 两大隐藏深坑',
              content: '1. **云上环境 `Communications link failure`**：HikariCP 默认 `max-lifetime = 1800000`（30 分钟）。如果云厂商 SLB/NAT 网关空闲断连为 15 分钟，或 MySQL `wait_timeout = 600`，连接池里的连接已被静默掐断，应用借出即报错！**铁律**：`max-lifetime` 必须严格小于 `min(DB wait_timeout, SLB/NAT idle_timeout) - 60s`，并开启 `keepalive-time: 300000`。\n2. **Spring Boot 4 + Java 虚拟线程（Virtual Threads）陷阱**：开启 `spring.threads.virtual.enabled=true` 后，应用可以瞬间并发 10,000 个虚拟线程，但数据库连接池上限依然是 20！若不做并发背压（如 `Semaphore` 限流），大量虚拟线程堵死在 `connection-timeout` 上将耗尽堆内存。此外，若仍停留在 JDK 21，务必升级 HikariCP 5.1+ 与 PostgreSQL JDBC 42.7+（消除 `synchronized` 导致的 Carrier Thread Pinning；JDK 24+ JEP 491 已从 JVM 层面彻底消除 `synchronized` Pinning）。'
            },
            {
              type: 'code',
              lang: 'yaml',
              title: 'application-prod.yml — 企业生产级 HikariCP 黄金配置模板',
              content: `spring:
  datasource:
    url: jdbc:mysql://mysql-prod-rw.internal:3306/order_db?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&useSSL=true&connectTimeout=3000&socketTimeout=10000&rewriteBatchedStatements=true&cachePrepStmts=true&prepStmtCacheSize=250&prepStmtCacheSqlLimit=2048
    username: \${DB_USER}
    password: \${DB_PASS}
    hikari:
      pool-name: OrderServiceHikariPool
      # 单 Pod 连接数 = ceil(DB总连接预算 / HPA最大Pod数)，建议 8~20，严禁盲目设 100+
      maximum-pool-size: 16
      # HikariCP 官方强烈建议 minimum-idle == maximum-pool-size（固定池大小，避免流量突刺时临时建连抖动）
      minimum-idle: 16
      # 快速失败！默认 30s 太长会拖死 Tomcat/Jetty 线程池，核心交易建议 2000~3000ms
      connection-timeout: 3000
      # 必须比 DB wait_timeout 和云 NAT/SLB 空闲超时小至少 60 秒（此处假设下限为 10min -> 设 8min）
      max-lifetime: 480000
      # 定期发送探活（须 < max-lifetime 且 >= 30000ms），避免僵尸连接在业务请求时才暴露
      keepalive-time: 180000
      # 测试/灰度环境建议开启 5000ms，生产按需设 15000ms，自动打印疑似未关闭连接或超长事务堆栈
      leak-detection-threshold: 15000
      # 强制显式开启 autocommit，配合 Spring DataSourceTransactionManager 精确控制事务边界
      auto-commit: true`
            },
            {
              type: 'table',
              title: '表 29-1：HikariCP 核心参数生产基准与典型误配后果',
              headers: ['参数名', '默认值', '生产推荐值', '误配引发的典型故障'],
              rows: [
                ['`maximum-pool-size`', '10', '单 Pod 8~20（受 `DB核心*2 / HPA_Max` 约束）', '调至 100~200 引发 DB 锁争抢、上下文切换风暴，整体吞吐腰斩'],
                ['`minimum-idle`', '同 max', '与 `maximum-pool-size` 相等', '设得过小（如 2）导致秒杀冷启动瞬间大量 TCP+TLS 握手建连，RT 飙升'],
                ['`connection-timeout`', '30000ms', '2000~5000ms（核心交易快速失败）', '30s 超长等待把上游 HTTP 线程全部挂死，引发级联雪崩'],
                ['`max-lifetime`', '1800000ms', '`min(DB/SLB timeout) - 60s`', '大于 NAT/DB 超时导致频繁 `Broken pipe / Connection reset`'],
                ['`leak-detection-threshold`', '0 (关闭)', '灰度 5000ms / 生产 15000ms', '关闭后难以发现长事务或未释放 ResultSet/Connection 的代码位置']
              ]
            }
          ]
        },
        {
          id: 'sec-29-2',
          heading: '二、JDBC 协议底层与 MySQL / PostgreSQL 10 倍批量写入加速',
          blocks: [
            {
              type: 'text',
              content: '很多工程师调用了 `JdbcTemplate.batchUpdate()` 或 MyBatis `ExecutorType.BATCH`，却发现插入 10,000 条订单明细依然需要 4~6 秒，百思不得其解。\n\n根因藏在 **MySQL Connector/J 驱动的默认网络协议行为** 中：即使你在 Java 层调用了 `PreparedStatement.addBatch()` + `executeBatch()`，MySQL 驱动默认仍然把 10,000 条 `INSERT` 拆成 **10,000 次串行网络往返（RTT）** 逐条发送给服务端！假设应用与数据库机房内 RTT = 0.4ms，仅网络等待下限就是 `10,000 × 0.4ms = 4,000ms`。\n\n只要在 MySQL JDBC URL 中开启 **`rewriteBatchedStatements=true`**，驱动会在客户端将同一批次的 `INSERT INTO order_item(order_id, sku_id, qty) VALUES (?, ?, ?)` 自动重写拼装成单条多值 SQL：\n\n`INSERT INTO order_item(order_id, sku_id, qty) VALUES (1,101,2),(1,102,1),(1,103,5),...`\n\n10,000 次网络往返瞬间压缩为 10 次（每批 1,000 行），MySQL 解析器与 Binlog 刷盘开销大幅下降，**实测吞吐量直接暴涨 10~30 倍**（4,000ms 降至 ~120ms）！'
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 批量写入与百万行流式导出的 4 个驱动级细节',
              content: '1. **批次大小与 `max_allowed_packet`**：单批建议 `500 ~ 1,000` 行。批次过大（如 50,000 行）不仅可能撑爆 MySQL `max_allowed_packet`（默认 64MB）报错 `PacketTooBigException`，还会导致大事务 Undo/Binlog 暴涨及主从复制延迟抖动。\n2. **PostgreSQL JDBC 对应参数**：pgjdbc 对应参数是 **`reWriteBatchedInserts=true`**；若涉及 10 万行以上离线导入，优先使用 `CopyManager` 走 PostgreSQL 原生 `COPY FROM STDIN` 协议，单核轻松突破 10 万行/秒。\n3. **PreparedStatement 预编译缓存**：MySQL 开启 `cachePrepStmts=true&prepStmtCacheSize=250&prepStmtCacheSqlLimit=2048` 避免重复构建解析对象；是否开启 `useServerPrepStmts=true` 需实测（虽省服务端词法解析，但每条新 SQL 会多一次 `COM_STMT_PREPARE` 往返且占用服务端 `max_prepared_stmt_count` 限额）。\n4. **千万级数据导出防 OOM（流式读取）**：MySQL JDBC 默认把整个结果集一次性拉入 JVM 堆内存，导出 200 万行直接 `OutOfMemoryError`！必须改用游标流式拉取：MySQL 设 `useCursorFetch=true` + `statement.setFetchSize(1000)`（或流式 `setFetchSize(Integer.MIN_VALUE)`）；PostgreSQL 必须在 **`autoCommit = false` 的事务内** 设置 `setFetchSize(1000)` 才会启用服务端游标！'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Spring Boot 4 + JdbcTemplate 高性能分片批写入（配合 rewriteBatchedStatements=true）',
              content: `@Repository
@RequiredArgsConstructor
public class OrderItemBatchRepository {

    private static final int BATCH_SIZE = 1000;
    private static final String INSERT_SQL = """
            INSERT INTO order_item (order_id, sku_id, unit_price_cents, quantity, created_at)
            VALUES (?, ?, ?, ?, ?)
            """;

    private final JdbcTemplate jdbcTemplate;

    /**
     * 前提：MySQL URL 开启 rewriteBatchedStatements=true，或 PG URL 开启 reWriteBatchedInserts=true
     * 对比 JPA saveAll()：无 PersistenceContext 快照缓存开销，不触发单条 IDENTITY 回查阻塞批处理！
     */
    public void batchInsertItems(List<OrderItem> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        // Spring JdbcTemplate 会自动按 BATCH_SIZE 分块执行 executeBatch()
        jdbcTemplate.batchUpdate(INSERT_SQL, items, BATCH_SIZE, (ps, item) -> {
            ps.setLong(1, item.getOrderId());
            ps.setLong(2, item.getSkuId());
            ps.setLong(3, item.getUnitPriceCents());
            ps.setInt(4, item.getQuantity());
            ps.setTimestamp(5, Timestamp.from(item.getCreatedAt()));
        });
    }
}`
            },
            {
              type: 'table',
              title: '表 29-2：Java 批量插入 10,000 行数据耗时基准对比（千兆内网 RTT ≈ 0.4ms）',
              headers: ['实现方式', '网络往返次数', '典型耗时', '核心瓶颈与注意事项'],
              rows: [
                ['逐条 `jpaRepo.save()` / MyBatis 循环 `insert`', '10,000 次', '4,500 ~ 7,000 ms', 'N 次 RTT + N 次事务提交刷盘（若无外层事务）'],
                ['JPA `saveAll()` + `@GeneratedValue(IDENTITY)`', '10,000 次', '3,800 ~ 5,500 ms', 'Hibernate 遇到 MySQL 自增 `IDENTITY` 会**静默禁用 JDBC Batch**（因为必须立刻获取生成主键）！'],
                ['`JdbcTemplate.batchUpdate()`（未开 rewrite）', '10,000 次', '2,800 ~ 4,000 ms', 'MySQL 驱动仍逐条发 `COM_STMT_EXECUTE`，受限于 RTT'],
                ['`JdbcTemplate.batchUpdate()` + `rewriteBatchedStatements=true`', '10 次（每批 1000）', '110 ~ 220 ms', '重拼为多值 INSERT，性能跃升 15~30 倍，注意控制 `BATCH_SIZE`'],
                ['PostgreSQL `CopyManager` (`COPY FROM STDIN`)', '流式分包', '35 ~ 80 ms', '绕过 SQL 解析与常规执行器，批量导入/ETL 终极武器']
              ]
            }
          ]
        },
        {
          id: 'sec-29-3',
          heading: '三、MyBatis 生产深度治理：SQL 注入红线、缓存脏读与动态 SQL 隐患',
          blocks: [
            {
              type: 'text',
              content: '国内中大型 Java 后端体系中，MyBatis / MyBatis-Plus 凭借对 SQL 的完全掌控力占据半壁江山。但越灵活的工具，越容易在团队协作中埋下安全与一致性雷区。生产治理必须死守三条底线：\n\n**1. `#{}` vs `${}`：SQL 注入红线与白名单映射**\n- **`#{param}`**：MyBatis 通过 `ParameterMapping` 将其编译为 JDBC `PreparedStatement` 占位符 `?`，由数据库驱动按字段类型进行二进制绑定与转义，**从协议层免疫 SQL 注入**，且利于执行计划缓存复用。\n- **`${param}`**：由 `TextSqlNode` 在 SQL 发送给 JDBC 之前直接执行**纯字符串拼接**！一旦外部输入 `1; DROP TABLE orders--` 或 `\' OR \'1\'=\'1` 直接进入 `${}`，立刻构成高危 SQL 注入。\n- **唯一合法场景（动态表名、分表后缀、`ORDER BY` 列名）**：数据库协议不允许用 `?` 绑定列名或表名，此时**严禁直接透传前端字符串**，必须通过 Java **枚举 / 严格白名单 Map** 映射为受信常量后再传入。'
            },
            {
              type: 'text',
              content: '**2. MyBatis 一级缓存（L1）与二级缓存（L2）的脏读陷阱**\n- **一级缓存（`SqlSession` 级别，默认开启）**：在 Spring 集成下，非事务方法每次调用 Mapper 都会新建并关闭 `SqlSession`，L1 等同失效；但在 **`@Transactional` 事务方法内**，同一事务复用同一个 `SqlSession`！隐藏深坑在于：(a) 同一事务中你查出 `Order` 对象并修改了内存字段 `order.setAmount(0)`（未入库），随后同一事务再次查询该订单，L1 直接返回同一个**已被污染的 Java 对象引用**；(b) 若同一事务中通过 `JdbcTemplate`、存储过程或其他微服务更新了该行，MyBatis L1 毫不知情，持续返回旧缓存！金融/账务等强一致系统建议直接配置 `mybatis.configuration.local-cache-scope: statement` 关闭事务内会话级缓存。\n- **二级缓存（`Mapper Namespace` 级别，默认关闭）**：**企业级分布式微服务严禁开启！**原因有三：① 缓存存于单机 JVM 堆内，多 Pod 部署必然跨节点脏读；② 跨表 `JOIN` 致命脏读——`OrderMapper` 缓存了 `orders JOIN users`，当 `UserMapper` 更新了用户名，MyBatis 只清空 `UserMapper` 命名空间的缓存，`OrderMapper` 里的旧用户名永不失效；③ 大结果集极易撑爆老年代触发 Full GC。分布式缓存统一交由 **Redis Cache-Aside** 管理。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '安全动态排序白名单 + 生产级 MyBatis 配置（防注入 / 防 L1 脏引用 / 防超大 IN）',
              content: `// 1. 使用受控枚举替代前端直传排序字段，彻底杜绝 \${} SQL 注入
public enum OrderSortField {
    CREATED_AT("created_at"),
    TOTAL_AMOUNT("total_amount_cents"),
    PAID_AT("paid_at");

    private final String column;
    OrderSortField(String column) { this.column = column; }
    public String safeColumn() { return column; }
}

// 2. Mapper 接口与 Service 分片保护（避免 <foreach> 传入 50,000 个 ID 打爆解析器或空集合报语法错）
@Service
@RequiredArgsConstructor
public class OrderQueryService {
    private static final int MAX_IN_CLAUSE = 500;
    private final OrderMapper orderMapper;

    public List<Order> findByIdsSafely(List<Long> ids, OrderSortField sortField, boolean desc) {
        if (ids == null || ids.isEmpty()) {
            return List.of(); // 防止 MyBatis <foreach> 渲染出非法 SQL: WHERE id IN ()
        }
        String safeOrderBy = sortField.safeColumn() + (desc ? " DESC" : " ASC");
        // 按 500 个一批拆分 IN 查询，规避 MySQL eq_range_index_dive_limit 退化为全表扫描
        List<Order> result = new ArrayList<>(ids.size());
        for (int i = 0; i < ids.size(); i += MAX_IN_CLAUSE) {
            List<Long> chunk = ids.subList(i, Math.min(i + MAX_IN_CLAUSE, ids.size()));
            result.addAll(orderMapper.selectByIdBatch(chunk, safeOrderBy));
        }
        return result;
    }
}

/* application.yml 推荐关闭二级缓存并将一级缓存降级为 STATEMENT 级别：
mybatis:
  configuration:
    cache-enabled: false
    local-cache-scope: statement
    map-underscore-to-camel-case: true
    default-statement-timeout: 10
*/`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 动态 SQL 的隐形毁库炸弹：全为 false 的 <where> 更新',
              content: '在 MyBatis XML 中编写 `<update> UPDATE orders SET status = #{status} <where><if test="userId != null">user_id = #{userId}</if></where> </update>` 时，如果调用方 Bug 传入 `userId = null`，生成的 SQL 会变成不带 `WHERE` 条件的 **`UPDATE orders SET status = 0`**，瞬间覆盖全表几千万行数据！生产必须双保险：① 代码层对更新/删除条件做强非空校验；② 挂载 MyBatis 拦截器（如 `BlockAttackInnerInterceptor`）在执行前解析 AST，拦截一切无 `WHERE` 条件的全表 `UPDATE/DELETE`。'
            }
          ]
        },
        {
          id: 'sec-29-4',
          heading: '四、Spring Data JPA / Hibernate 深度治理：根治 N+1 与关闭 OSIV',
          blocks: [
            {
              type: 'text',
              content: 'Spring Data JPA 在 DDD 复杂聚合根建模与快速迭代中生产力极高，但如果你不理解 Hibernate 的持久化上下文（`PersistenceContext`）、延迟加载代理（ByteBuddy Proxy）与默认事务绑定行为，上线后最容易踩中两颗核弹：**N+1 查询风暴**与 **OSIV（Open Session In View）连接池耗尽**。\n\n**1. N+1 查询的本质与 4 种精准根治方案**\n假设 `Order` 与 `OrderItem` 是一对多关联。先执行 1 条 SQL 查出 100 条订单：`SELECT * FROM orders LIMIT 100`。随后在 `for` 循环中序列化 `order.getItems()`，Hibernate 为每条订单各发 1 条 SQL：`SELECT * FROM order_item WHERE order_id = ?`，最终总共打出 **1 + 100 = 101 条 SQL**！\n\n更隐蔽的是 JPA 规范默认将 `@ManyToOne` 和 `@OneToOne` 设为 **`FetchType.EAGER`**！当执行 JPQL `SELECT o FROM Order o` 时，Hibernate 不会自动改写为 `JOIN`，而是查出 N 条 Order 后立刻同步触发 N 条关联表查询。因此**企业铁律第一条：所有关联注解（包括 `@ManyToOne`）一律显式标注 `fetch = FetchType.LAZY`**，再按查询场景精确指定抓取策略：'
            },
            {
              type: 'table',
              title: '表 29-3：JPA N+1 四大治理方案适用场景与深坑对比',
              headers: ['治理方案', 'SQL 形态', '分页安全性', '适用场景与生产注意'],
              rows: [
                ['JPQL `JOIN FETCH`', '单条 `INNER/LEFT JOIN`', '`@ManyToOne` 安全；**`@OneToMany` 分页极度危险！**', '对集合使用 `JOIN FETCH` + `Pageable` 会触发 `HHH90003004`，Hibernate 把**全表拉入 JVM 内存分页**导致 OOM！必须改用两步法（先查分页 ID，再 `IN (:ids)` + `JOIN FETCH`）'],
                ['`@EntityGraph(attributePaths)`', '单条 `LEFT OUTER JOIN`', '同上（集合分页禁用）', '声明式按需关联抓取，无需污染实体全局 FetchType，代码最清爽'],
                ['`@BatchSize(size = 50)` / 全局 `default_batch_fetch_size`', 'N 条合并为 `N/50` 条 `IN (?,...)`', '**完全安全！**', '分页场景 + 多层一对多关联的绝佳兜底，101 条 SQL 降至 3 条，消除笛卡尔积膨胀'],
                ['DTO Projection (`record`) / Spring `JdbcClient`', '单条精准投影 SQL', '**完全安全！**', '只读列表/报表首选！绕过 Hibernate Dirty Checking 快照拷贝，内存与 CPU 开销降低 60%+']
              ]
            },
            {
              type: 'text',
              content: '**2. 关闭 OSIV（`spring.jpa.open-in-view: false`）——Spring Boot 生产必改第一配置**\nSpring Boot 为了让初学者在 Controller / Thymeleaf 模板中直接访问懒加载字段而不报 `LazyInitializationException`，默认开启了 `spring.jpa.open-in-view=true`！\n\n其底层注册了 `OpenEntityManagerInViewInterceptor`：HTTP 请求一进入 DispatcherServlet 就绑定一个 Hibernate `EntityManager`，直到整个视图渲染/JSON 序列化完毕、响应完全写出才关闭！如果在 Controller 中先调了一次 DB 查询，接着去调用一个耗时 800ms 的下游 HTTP 风控接口，或者在 JSON 序列化时触发了懒加载 SQL，**数据库连接会被死死占用整个 HTTP 生命周期（800ms+）**！在 200 QPS 下仅需 `200 × 0.8s = 160` 个并发连接，瞬间把 16 条连接的 HikariCP 池彻底打爆，而此时数据库 CPU 利用率可能连 10% 都不到！'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'JPA 生产最佳实践：关闭 OSIV + 两步法安全分页 JOIN FETCH + Java 21 Record DTO 投影',
              content: `// 1. application.yml 强制关闭 OSIV，并开启全局批量抓取与分页内存警告升级为报错！
/*
spring:
  jpa:
    open-in-view: false
    properties:
      hibernate:
        default_batch_fetch_size: 50
        query.fail_on_pagination_over_collection_fetch: true # 遇到集合 JOIN FETCH + 分页直接抛异常，扼杀 OOM！
        jdbc.batch_size: 500
        order_inserts: true
        order_updates: true
*/

// 2. Repository：区分只读 DTO 投影与聚合根两步法安全分页
public interface OrderRepository extends JpaRepository<OrderEntity, Long> {

    // 方案 A：列表页首选只读 Record 投影（无 Dirty Checking 快照内存开销）
    @Query("""
            SELECT new com.acme.order.dto.OrderSummaryDto(
                o.id, o.orderNo, u.nickname, o.totalAmountCents, o.status, o.createdAt
            )
            FROM OrderEntity o
            JOIN o.user u
            WHERE o.tenantId = :tenantId AND o.status = :status
            """)
    Page<OrderSummaryDto> findSummaries(Long tenantId, OrderStatus status, Pageable pageable);

    // 方案 B：若分页结果必须携带一对多明细，严格使用「两步法」杜绝内存分页 OOM
    @Query("SELECT o.id FROM OrderEntity o WHERE o.userId = :userId ORDER BY o.createdAt DESC")
    Page<Long> findOrderIdsByUser(Long userId, Pageable pageable);

    @EntityGraph(attributePaths = {"items", "shippingAddress"})
    @Query("SELECT o FROM OrderEntity o WHERE o.id IN :ids ORDER BY o.createdAt DESC")
    List<OrderEntity> findWithItemsByIdIn(@Param("ids") List<Long> ids);
}

// 3. Service 层显式在只读事务内组装完 DTO，返回 Controller 后彻底与数据库连接解耦
@Service
@RequiredArgsConstructor
public class OrderFacadeService {
    private final OrderRepository orderRepository;

    @Transactional(readOnly = true) // 开启只读提示：Hibernate 跳过 Dirty Checking 快照，MySQL 可路由只读从库
    public Page<OrderDetailResponse> listUserOrders(Long userId, Pageable pageable) {
        Page<Long> idPage = orderRepository.findOrderIdsByUser(userId, pageable);
        if (idPage.isEmpty()) {
            return Page.empty(pageable);
        }
        List<OrderEntity> loaded = orderRepository.findWithItemsByIdIn(idPage.getContent());
        List<OrderDetailResponse> dtos = loaded.stream().map(OrderDetailResponse::from).toList();
        return new PageImpl<>(dtos, pageable, idPage.getTotalElements());
    }
}`
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试/架构追问：为什么 HikariCP 官方文档建议 `minimum-idle` 设置为与 `maximum-pool-size` 相同？动态缩容不是更省资源吗？',
                  a: '数据库 TCP 连接 + TLS 握手 + 身份认证通常需要 10~50ms 甚至更长。如果 `minimum-idle` 设得很小（如 2），平时缩容后遇到突发流量（例如整点抢购或定时任务集中唤醒），HikariCP 不得不临时并发创建 14 条新连接，短时间造成应用 RT 毛刺与数据库 `max_connect_errors`/认证 CPU 尖峰。对于常驻在线微服务，固定维持 10~20 条长连接在数据库侧的内存开销极小（每条仅数 MB），换来的是极度平稳的 P99 延迟。只有极少数长尾低频批处理任务服务才考虑缩容。'
                },
                {
                  q: '生产排障追问：开启 `@Transactional(readOnly = true)` 在底层到底触发了哪些优化？',
                  a: '至少触发三层深度优化：① **Hibernate/JPA 层**：将 `FlushMode` 设为 `MANUAL`，加载实体时**不再创建用于脏检查（Dirty Checking）的深拷贝属性快照**，大幅降低 GC 压力与 CPU 消耗；② **JDBC / MySQL 驱动层**：向数据库发送 `SET SESSION TRANSACTION READ ONLY`，InnoDB 对只读事务跳过分配写事务 ID（`trx_id`），降低 `trx_sys` 内部锁争抢；③ **读写分离路由层**：配合自定义 `AbstractRoutingDataSource` 或 ShardingSphere，可自动将 `readOnly = true` 事务路由至只读从库。'
                },
                {
                  q: '如果项目使用 JPA 批量插入自增主键表，为什么配了 `hibernate.jdbc.batch_size=500` 依然一条一条插？',
                  a: '因为 JPA 实体在调用 `persist()` 后必须立即拥有非空主键以放入 `PersistenceContext` 的 Map 中。MySQL 的 `GenerationType.IDENTITY`（`AUTO_INCREMENT`）必须在执行 `INSERT` 后由数据库返回生成值，Hibernate 无法批量延迟发送，因此在底层直接静默关闭了该实体的 JDBC Batch！根治方案有三种：① 改用 `GenerationType.SEQUENCE`（PostgreSQL 原生支持，配合 `allocationSize = 50` 预取号段）；② 改用应用侧雪花算法/TSID/UUIDv7 分布式主键；③ 大批量写入场景直接绕过 JPA，使用 `JdbcTemplate.batchUpdate()` + `rewriteBatchedStatements=true`。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // CHAPTER 30
    // =========================================================================
    {
      id: 'spring-transactional-pitfalls',
      title: '30. Spring @Transactional 源码剖析与 8 大生产级踩坑',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '深入 Spring Framework 7 AOP 代理与 TransactionSynchronizationManager ThreadLocal 源码，逐一拆解事务静默失效、REQUIRES_NEW 连接池自死锁、长事务包裹 RPC 与提交前发 MQ/删缓存 8 大生产级事故。',
      tags: ['@Transactional', 'AOP 代理', '连接池自死锁', 'TransactionTemplate', 'afterCommit'],
      books: [
        '《Spring Boot 4 / Framework 7 Docs》Transaction Management',
        '《微服务架构设计模式》Ch.4 事务边界与事件发布'
      ],
      enterpriseContext: '某支付核心服务在 @Transactional 方法里同步调用第三方支付渠道 HTTP 接口，渠道抖动 8 秒直接拖死全部 32 条数据库连接导致全站 503；另一订单服务在事务提交前发送 Kafka 消息，下游履约服务查库竟频繁报“订单不存在”甚至发出已回滚的幽灵包裹！',
      sections: [
        {
          id: 'sec-30-1',
          heading: '一、@Transactional 底层源码全景：AOP 代理与 ThreadLocal 绑定',
          blocks: [
            {
              type: 'text',
              content: '生产中 90% 的 `@Transactional` 诡异 Bug，本质都是因为开发者把注解当成“黑盒魔法”，没有看透 Spring Framework 的两大底层支柱：**动态代理拦截（AOP Proxy）** 与 **线程绑定上下文（`TransactionSynchronizationManager`）**。\n\n当外部 Bean 调用标注了 `@Transactional` 的方法时，真实执行链路如下：\n1. **AOP 代理拦截**：Spring Boot 默认使用 CGLIB 生成目标类的子类代理（`OrderService$$SpringCGLIB$$0`），调用首先落入 `TransactionInterceptor.invoke()`。\n2. **解析事务属性**：`TransactionAspectSupport.invokeWithinTransaction()` 查询 `AnnotationTransactionAttributeSource`，读取传播行为（默认 `REQUIRED`）、隔离级别、超时时间、`rollbackFor` 规则。\n3. **开启物理事务（`DataSourceTransactionManager.doBegin()`）**：从 `HikariDataSource` 借出一条 `Connection`，将其 `autoCommit` 置为 `false`，包装为 `ConnectionHolder`。\n4. **绑定到当前线程 `ThreadLocal`**：调用 **`TransactionSynchronizationManager.bindResource(dataSource, conHolder)`**，将 `Map<DataSource, ConnectionHolder>` 存入当前执行线程的 `ThreadLocal`！\n5. **多框架共享同一事务的秘密**：随后方法内无论是执行 MyBatis Mapper（`SpringManagedTransaction`）、`JdbcTemplate`（`DataSourceUtils.getConnection()`）还是 JPA `EntityManager`，底层全部去查同一个 `ThreadLocal`，取出**同一条 JDBC Connection**，从而天然归属同一个数据库物理事务！\n6. **提交或回滚**：若业务正常返回则调用 `con.commit()`；若抛出异常，则调用 `completeTransactionAfterThrowing()` 判断 `txAttr.rollbackOn(ex)` 决定回滚或提交；最终在 `finally` 中恢复 `autoCommit=true`、解绑 `ThreadLocal` 并将连接归还 HikariCP。'
            },
            {
              type: 'diagram',
              title: '图 30-1：@Transactional AOP 拦截链路与 TransactionSynchronizationManager ThreadLocal 结构',
              content: `  Controller ──► OrderService$$SpringCGLIB (AOP 代理对象)
                        │
                        ▼
               TransactionInterceptor.invoke()
                        │
                        ▼
         DataSourceTransactionManager.getTransaction()
          ├── 1. HikariDataSource.getConnection() -> Conn#7
          ├── 2. Conn#7.setAutoCommit(false)
          └── 3. TransactionSynchronizationManager (ThreadLocal)
                 ┌────────────────────────────────────────────────┐
                 │ resources: Map<DataSource, ConnectionHolder>   │
                 │   └─► hikariDS ──► Conn#7 (rollbackOnly=false) │
                 │ synchronizations: Set<TransactionSynchronization>
                 │   └─► [AfterCommitMqCallback, CacheEvictHook]  │
                 │ currentTransactionActive: true                 │
                 └────────────────────────────────────────────────┘
                        │
                        ▼  调用真实目标对象 target.createOrder()
          ┌─────────────┴──────────────┐
          ▼                            ▼
    MyBatis Mapper               JdbcTemplate
   (从 ThreadLocal 取 Conn#7)   (从 ThreadLocal 取 Conn#7)
          └─────────────┬──────────────┘
                        ▼
      正常返回 -> Conn#7.commit() -> 触发 synchronizations.afterCommit()
      命中回滚 -> Conn#7.rollback() -> 触发 afterCompletion(STATUS_ROLLED_BACK)
      finally -> 解绑 ThreadLocal -> Conn#7.close() 归还 HikariCP`
            },
            {
              type: 'callout',
              variant: 'info',
              title: 'ℹ️ REQUIRES_NEW 挂起（Suspend）的底层机制',
              content: '当外层事务（持有 `Conn#7`）调用一个 `Propagation.REQUIRES_NEW` 的方法时，Spring 并不是在数据库里“暂停”了 `Conn#7`——数据库根本没有挂起概念！Spring 只是把 `ThreadLocal` 里的 `Conn#7` 和当前 `synchronizations` 临时取出打包进一个 Java 对象 **`SuspendedResourcesHolder`** 中，清空当前 `ThreadLocal`，再向 HikariCP **借出第二条连接 `Conn#8`** 执行内层事务；内层提交/回滚归还 `Conn#8` 后，Spring 再把 `SuspendedResourcesHolder` 中的 `Conn#7` 重新塞回 `ThreadLocal` 继续外层执行。**记住：整个内层执行期间，`Conn#7` 一直被当前线程牢牢占着不放！**这正是后文“坑 5：连接池自死锁”的物理根源。'
            }
          ]
        },
        {
          id: 'sec-30-2',
          heading: '二、事务静默失效的 4 大高频编码陷阱（坑 1 ~ 坑 4）',
          blocks: [
            {
              type: 'text',
              content: '以下 4 个陷阱最致命之处在于：**编译不报错、启动不警告、测试正常路径全绿，直到线上出现异常数据不一致才东窗事发！**\n\n- **坑 1：同类内部自调用（Self-Invocation `this.innerMethod()`）**\n  当 `OrderService.createOrder()`（无事务）直接调用同类的 `this.saveOrderAndDeduct()`（有 `@Transactional`）时，`this` 指向的是**未经代理的原始目标对象**，请求完全绕过了 CGLIB 代理和 `TransactionInterceptor`，注解形同虚设！同样，外层有 `REQUIRED` 事务，内部 `this.writeAuditLog()` 标了 `REQUIRES_NEW` 也会彻底失效（变成跟随外层一起回滚）。\n- **坑 2：受检异常（Checked Exception）默认不回滚！**\n  翻开 Spring 源码 `DefaultTransactionAttribute.rollbackOn(Throwable ex)`，只有一行核心逻辑：`return (ex instanceof RuntimeException || ex instanceof Error);`。一旦你的方法抛出了 `IOException`、`SQLException` 或自定义受检异常 `InsufficientBalanceException extends Exception`，Spring 竟会**静默提交（COMMIT）**前面已执行的 SQL！**生产铁律**：所有 `@Transactional` 必须显式书写 **`@Transactional(rollbackFor = Exception.class)`**。\n- **坑 3：异常被 `try-catch` 吞掉，或捕获内层异常引发 `UnexpectedRollbackException`**\n  (a) 在事务方法内 `catch (Exception e) { log.error(...); return Result.fail(); }`，异常没抛到代理层，`TransactionInterceptor` 认为执行成功，直接提交半截脏数据！\n  (b) 更隐蔽的坑：外层 `outer()` 和内层 `inner()` 都是默认 `REQUIRED`（共享同一个物理事务）。内层抛出 `RuntimeException` 经过内层代理时，Spring 已将该物理事务的 `ConnectionHolder` 标记为 **`rollbackOnly = true`**；外层 `try-catch` 吞掉这个异常并正常返回，外层代理尝试 `commit()` 时发现事务已被标红，瞬间抛出 **`UnexpectedRollbackException: Transaction rolled back because it has been marked as rollback-only`**！\n- **坑 4：非 `public` 方法、final 方法与多线程子线程丢失事务上下文**\n  (a) `AbstractFallbackTransactionAttributeSource` 默认显式跳过非 `public` 方法（`private`/`protected`/包私有注解静默无效），且 CGLIB 无法重写 `final` 方法。\n  (b) 在 `@Transactional` 方法中开启 `CompletableFuture.runAsync(...)`、`ExecutorService` 或 `@Async` 执行数据库写入：由于 `TransactionSynchronizationManager` 使用的是普通 `ThreadLocal`（且 JDBC `Connection` 本身不是线程安全的），**子线程拿不到父线程的 `ConnectionHolder`**，它会重新借一条独立连接自动提交！父线程回滚，子线程写入的数据依然留在库里成为孤儿数据。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '坑 1 ~ 坑 4 反面教材 vs 生产级修复写法对比',
              content: `@Service
@RequiredArgsConstructor
public class TransferService {

    private final AccountMapper accountMapper;
    private final TransactionTemplate transactionTemplate;
    private final TransferCoreService transferCoreService; // 修复坑1：拆分为独立 Bean

    // ❌ 反面教材：集齐坑1(自调用)、坑2(受检异常未设rollbackFor)、坑3(吞异常)、坑4(子线程脱离事务)
    public void badTransfer(Long fromId, Long toId, long amount) {
        this.doTransferInternal(fromId, toId, amount); // 坑1：绕过 AOP 代理！
    }

    @Transactional // 坑2：未声明 rollbackFor = Exception.class，抛出 IOException 不会回滚！
    protected void doTransferInternal(Long fromId, Long toId, long amount) { // 坑4：非 public 方法静默失效！
        try {
            accountMapper.debit(fromId, amount);
            // 坑4：子线程无法继承 ThreadLocal 事务，扣款回滚但入账已独立提交！
            CompletableFuture.runAsync(() -> accountMapper.credit(toId, amount));
        } catch (Exception e) {
            // 坑3：吞掉异常未重抛，也未手动标记回滚，导致事务提交！
            log.error("transfer failed", e);
        }
    }

    // ✅ 生产正确写法 A：独立 Bean + public + rollbackFor = Exception.class + 同步同线程原子执行
    public void transferViaBean(Long fromId, Long toId, long amount) throws BusinessCheckedException {
        transferCoreService.executeAtomicTransfer(fromId, toId, amount);
    }

    // ✅ 生产正确写法 B（强烈推荐）：编程式 TransactionTemplate，零代理自调用陷阱，事务边界肉眼可见！
    public void transferViaTemplate(Long fromId, Long toId, long amount) {
        transactionTemplate.executeWithoutResult(status -> {
            int debited = accountMapper.debitWithBalanceCheck(fromId, amount);
            if (debited == 0) {
                // 编程式回滚或抛出 RuntimeException
                status.setRollbackOnly();
                throw new IllegalStateException("余额不足，拒绝转账");
            }
            accountMapper.credit(toId, amount);
        });
    }
}`
            }
          ]
        },
        {
          id: 'sec-30-3',
          heading: '三、生产级雪崩杀手：REQUIRES_NEW 连接池自死锁与长事务包裹 RPC（坑 5 ~ 坑 6）',
          blocks: [
            {
              type: 'text',
              content: '前 4 个坑最多造成单笔业务数据错乱，而**坑 5 与坑 6 足以在几秒内把整个微服务集群和核心数据库一起拖入 P0 级雪崩**。\n\n**坑 5：`Propagation.REQUIRES_NEW` 引发 HikariCP 连接池自死锁（Self-Deadlock）**\n请做一道致命的并发算术题：假设你的服务 HikariCP `maximum-pool-size = 10`。某时刻同时进来 10 个下单请求，全部进入外层 `@Transactional`（`REQUIRED`）方法——**这 10 个线程立刻瓜分了池里全部 10 条连接（active=10, idle=0）**。\n\n紧接着，这 10 个线程都要调用 `auditService.saveAuditLog()`，该方法标了 **`@Transactional(propagation = Propagation.REQUIRES_NEW)`**！每个线程都在死死攥着自己第 1 条外层连接不放的同时，尝试向同一个 HikariCP 池申请**第 2 条连接**！\n\n结果形成教科书级的**循环等待死锁**：线程 1~10 都在等别人还连接，却没有任何一个线程能在拿到第 2 条连接前释放自己的第 1 条连接！整个服务 100% 假死，直到 `connection-timeout`（若默认 30 秒则全站卡死 30 秒）后全部抛出 `SQLTransientConnectionException: Connection is not available`！\n\n> **同类变体**：在 `@Transactional` 方法内用 `CompletableFuture.supplyAsync(() -> repo.query())` 异步查库并调用 `.join()` 等待结果，一样是“占着父连接等子连接”，并发数等于连接池大小时 100% 触发自死锁！'
            },
            {
              type: 'text',
              content: '**坑 6：长事务包裹 RPC / HTTP 调用 / OSS 上传 / 复杂计算（生产事故头号元凶）**\n在方法头部随手贴一个 `@Transactional`，然后方法里依次执行：① 查本地订单；② 调用第三方微信/支付宝 HTTP 下单（平时 150ms，抖动时 5,000ms）；③ 调用风控 gRPC；④ 更新订单状态。\n\n这一个注解会同时引爆 **4 重连环灾难**：\n1. **连接池吞吐量暴跌 400 倍**：纯 SQL 只需 5ms，加上 2,000ms 外部 HTTP 后单连接 QPS 从 200 暴跌至 0.5，20 条连接最多扛 10 QPS，上游稍微抖动直接全站 503。\n2. **数据库行锁/间隙锁长期不释放**：InnoDB 行锁直到事务 `COMMIT/ROLLBACK` 才释放！原本 2ms 的锁被拉长到 5 秒，热点商品/账户瞬间爆发大面积 `Lock wait timeout exceeded` 与死锁风暴。\n3. **InnoDB MVCC Undo Log 积压与 PostgreSQL 表膨胀**：长事务阻塞 Undo Purge 线程（History List Length 飙升）和 PostgreSQL `VACUUM` 回收死元组（`xmin` horizon 推进停滞），拖慢全库所有读请求。\n4. **网络超时的状态未知**：若 HTTP 超时抛出异常回滚了本地订单，但其实第三方支付已经扣款成功，直接酿成掉单客诉！\n\n**黄金重构法则**：**绝不在包含外部网络 I/O 的编排方法上加 `@Transactional`！**先做非事务前置校验与外部 RPC（配合幂等单号 + 状态机中间态 `PAYING`），再用 **`TransactionTemplate`** 将事务严格收缩到纯本地数据库读写（通常 `< 10ms`），并设置事务超时时间（如 5 秒）。'
            },
            {
              type: 'diagram',
              title: '图 30-2：REQUIRES_NEW 连接池自死锁机理 vs TransactionTemplate 事务瘦身架构',
              content: `  【左：REQUIRES_NEW 连接池自死锁 (Pool=10, 并发=10)】
   Thread 1..10 ──► 持有外层 Conn#1..10 (Pool 剩余=0!)
        │
        ▼ 调用 REQUIRES_NEW (挂起 Conn#1..10，但不释放!)
   申请第 2 条连接 ──► HikariCP handoffQueue 阻塞等待...
        ▲                                      │
        └──────── 无人能释放第 1 条连接 ◄───────┘  ==> 100% 自死锁超时！

  【右：TransactionTemplate 事务瘦身 (杜绝长事务包裹 RPC)】
   payOrder()  <-- 方法无 @Transactional!
    ├── Step 1: TransactionTemplate [3ms] -> 校验并置订单为 PAYING (释放连接&行锁!)
    ├── Step 2: 调用第三方支付 HTTP RPC [200~3000ms] (零 DB 连接占用! 零行锁!)
    └── Step 3: TransactionTemplate [4ms] -> CAS 更新 PAYING->PAID + 写 Outbox 表`
            },
            {
              type: 'code',
              lang: 'java',
              title: '生产级事务瘦身重构：用 TransactionTemplate 将 HTTP/RPC 彻底移出数据库事务',
              content: `@Service
@RequiredArgsConstructor
public class PaymentOrderService {

    private final OrderMapper orderMapper;
    private final OutboxEventRepository outboxRepo;
    private final PaymentGatewayClient gatewayClient;
    private final TransactionTemplate txTemplate;

    public PayResult payOrder(Long orderId, String idempotencyKey) {
        // 1. 极短事务 1（< 5ms）：CAS 将订单从 CREATED 推进为 PAYING（防并发重复发起支付）
        OrderSnapshot snapshot = txTemplate.execute(status -> {
            int updated = orderMapper.compareAndSetStatus(orderId, "CREATED", "PAYING");
            if (updated == 0) {
                throw new IllegalStateException("订单状态非法或正在支付中: " + orderId);
            }
            return orderMapper.selectSnapshotById(orderId);
        });

        // 2. 纯网络 I/O（完全处于事务之外！不占 HikariCP 连接，不持 InnoDB 行锁）
        GatewayResponse resp;
        try {
            resp = gatewayClient.charge(snapshot.orderNo(), snapshot.amountCents(), idempotencyKey);
        } catch (GatewayTimeoutException timeoutEx) {
            // 超时代表状态未知！保持 PAYING，交由后台定时对账任务向渠道查单推进最终态，严禁盲目改回 CREATED
            log.warn("支付渠道超时，等待异步查单对账 orderNo={}", snapshot.orderNo(), timeoutEx);
            return PayResult.pending(snapshot.orderNo());
        }

        // 3. 极短事务 2（< 5ms）：根据明确渠道结果推进终态，同事务落盘 Outbox 事件
        return txTemplate.execute(status -> {
            if (resp.isSuccess()) {
                orderMapper.markPaid(orderId, resp.channelTradeNo());
                outboxRepo.save(OutboxEvent.orderPaid(orderId, resp.channelTradeNo()));
                return PayResult.success(snapshot.orderNo());
            } else {
                orderMapper.compareAndSetStatus(orderId, "PAYING", "PAY_FAILED");
                return PayResult.failed(snapshot.orderNo(), resp.failReason());
            }
        });
    }
}`
            }
          ]
        },
        {
          id: 'sec-30-4',
          heading: '四、事务未提交就发 MQ / 删缓存的幽灵 Bug 与 8 大坑终极治理清单（坑 7 ~ 坑 8）',
          blocks: [
            {
              type: 'text',
              content: '**坑 7：事务未提交就发 Kafka / RocketMQ 消息（消费查不到数据 + 幽灵消息）**\n很多代码在 `@Transactional` 方法里先 `orderRepo.save(order)`，紧接着一行就 `kafkaTemplate.send("order-created", order.getId())`。这会触发两个极难复现的并发幽灵 Bug：\n1. **下游查库为空（`OrderNotFound`）**：Kafka 发送只要 1ms，履约消费者 2ms 就收到消息并去查数据库；而此时外层事务后面还有 10ms 逻辑或者数据库 `COMMIT` 刷 Redo/Binlog 需要 5ms！由于 MVCC 隔离性，消费者根本看不到未提交的订单！\n2. **回滚后的幽灵消息**：发完 MQ 后，事务方法最后一行抛出了 `RuntimeException`，数据库干净利落地回滚了订单，但发出去的 MQ 消息覆水难收——下游照常扣库存、发优惠券甚至发货！\n\n**坑 8：事务提交前更新或删除 Redis 缓存引发永久脏数据**\n如果在 `@Transactional` 内先更新 DB（未提交），紧接着 `redis.del("user:" + id)`：在 DB 真正 `COMMIT` 前的几毫秒窗口里，另一个并发读请求发现缓存未命中，立刻查数据库——通过 MVCC 读到的还是**修改前的旧值**，然后兴高采烈地把旧值重新写回 Redis！随后事务提交，数据库是新值、Redis 里却永久躺着旧值直到 TTL 过期！\n\n**标准解法**：利用 Spring 的 **`TransactionSynchronizationManager.registerSynchronization()`** 或更优雅的 **`@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)`**，确保发 MQ、删缓存、发短信等副作用动作**严格推迟到数据库 `COMMIT` 成功之后**才执行！'
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ @TransactionalEventListener(AFTER_COMMIT) 的两个必知边界',
              content: '1. **监听器内二次写库陷阱**：`AFTER_COMMIT` 回调执行时，原事务已提交，但 Spring 仍把原事务资源短暂绑定在线程上用于清理。如果监听器方法需要再写数据库，标注普通的 `@Transactional`（`REQUIRED`）将**不会真正提交**！必须显式标注 **`@Transactional(propagation = Propagation.REQUIRES_NEW)`**。\n2. **可靠投递边界**：`afterCommit()` 完美解决了“未提交先发消息”和“回滚发幽灵消息”，但如果数据库刚 `COMMIT` 成功、下一微秒 JVM 突然宕机或 Kafka 集群不可用，内存里的 `afterCommit` 回调依然会丢失消息！对于零容忍资损的核心交易事件，必须升级到第 31 章的 **Transactional Outbox + Debezium CDC** 架构。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '使用 @TransactionalEventListener(AFTER_COMMIT) 与 TransactionSynchronization 安全触发缓存失效/事件',
              content: `// 1. 领域服务：事务内仅发布 Spring ApplicationEvent，不直接调 Redis / MQ
@Service
@RequiredArgsConstructor
public class UserProfileService {
    private final UserMapper userMapper;
    private final ApplicationEventPublisher eventPublisher;

    @Transactional(rollbackFor = Exception.class)
    public void updateNickname(Long userId, String newNickname) {
        userMapper.updateNickname(userId, newNickname);
        // 仅在内存注册领域事件，等待事务 COMMIT 后才真正触发监听者
        eventPublisher.publishEvent(new UserProfileUpdatedEvent(userId, newNickname));
    }
}

// 2. 事务提交后监听者：安全清理 Redis 缓存（或触发非核心通知）
@Component
@RequiredArgsConstructor
public class UserCacheInvalidationListener {
    private final StringRedisTemplate redisTemplate;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onUserUpdated(UserProfileUpdatedEvent event) {
        // 此刻数据库已 100% COMMIT，并发读回源必然读到最新数据
        redisTemplate.delete("user:profile:" + event.userId());
    }
}

// 3. 工具封装：任意代码中兼容“有事务则提交后执行，无事务则立即执行”
public final class TxCallbacks {
    public static void runAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }
}`
            },
            {
              type: 'table',
              title: '表 30-1：Spring @Transactional 8 大生产级踩坑终极治理速查表',
              headers: ['编号与坑点', '底层根因', '生产故障现象', '企业标准根治方案'],
              rows: [
                ['**坑 1：同类自调用**', '`this.foo()` 绕过 AOP 代理对象', '事务或 `REQUIRES_NEW` 静默失效', '拆分为独立 Bean，或全面改用 `TransactionTemplate`'],
                ['**坑 2：受检异常未回滚**', '默认仅回滚 `RuntimeException / Error`', '抛出 `IOException`/业务受检异常竟静默提交', '全员强制 `@Transactional(rollbackFor = Exception.class)` + ArchUnit 门禁'],
                ['**坑 3：吞异常 / 内部回滚标记**', 'catch 吞掉异常；或内层标 `rollbackOnly=true` 外层捕获', '半截提交脏数据，或抛出 `UnexpectedRollbackException`', 'catch 后重抛或显式 `setRollbackOnly()`；内层可降级逻辑改 `NESTED`(Savepoint) 或拆出事务'],
                ['**坑 4：非 public / 多线程丢上下文**', 'AOP 仅拦截 `public`；`ThreadLocal` 不跨线程', '私有方法无效；子线程写入无法随父事务回滚', '仅修饰 `public` 非 `final` 方法；严禁在事务内启异步线程共享 DB 写事务'],
                ['**坑 5：`REQUIRES_NEW` 连接池自死锁**', '外层挂起但仍占 1 条连接，内层再争抢第 2 条', '并发 ≥ 连接池大小时 100% 假死至超时', '避免热路径嵌套 `REQUIRES_NEW`；必须使用时隔离独立数据源/连接池并限流'],
                ['**坑 6：长事务包裹 RPC/HTTP**', '长耗时 I/O 占用连接、行锁、Undo/WAL 窗口', '连接池瞬间打干、大面积锁等待、全站 503', '移除方法级 `@Transactional`，用 `TransactionTemplate` 只包纯 DB 写入（<10ms）'],
                ['**坑 7：提交前发 MQ 消息**', 'MQ 在 `COMMIT` 之前发出', '下游查不到订单；事务回滚后产生幽灵消息', '非核心用 `AFTER_COMMIT`；核心零丢消息用 **Outbox + Debezium CDC**'],
                ['**坑 8：提交前删/更 Redis**', '未提交时删缓存，并发读 MVCC 回填旧值', '缓存与数据库长期不一致', '将删缓存移至 `AFTER_COMMIT`（或走 Binlog CDC 异步精准淘汰）']
              ]
            },
            {
              type: 'lab-link',
              labId: 'innodb-mvcc',
              title: '打开交互实验室：InnoDB MVCC ReadView 演示器',
              desc: '亲眼验证“坑 7/坑 8”的物理成因：事务 A 执行 UPDATE 但尚未 COMMIT 时，事务 B（下游 MQ 消费者/缓存回源查询）为何通过 ReadView 只能看到旧版本或查无此记录。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试高频追问：`Propagation.NESTED` 和 `Propagation.REQUIRES_NEW` 在底层有什么本质区别？谁更不容易引发连接池自死锁？',
                  a: '`REQUIRES_NEW` 会挂起外层事务并**申请第二条独立数据库连接**，内外完全独立提交/回滚，极易在高并发下引爆 HikariCP 自死锁；而 `NESTED` **复用同一条物理数据库连接**，底层通过 JDBC `Connection.setSavepoint()` 创建数据库保存点！内层回滚仅执行 `ROLLBACK TO SAVEPOINT`，不会把外层标记为 `rollbackOnly`，外层捕获内层异常后仍可正常提交（但外层回滚会连带内层一起回滚）。`NESTED` 不消耗额外连接，从根本上避免连接池自死锁（注意：仅支持 JDBC/MyBatis，`JpaTransactionManager` 默认不支持 Savepoint）。'
                },
                {
                  q: '在微服务架构中，有没有办法在 CI 编译阶段自动拦截团队成员忘写 `rollbackFor = Exception.class` 或把 `@Transactional` 加在 Controller 上的问题？',
                  a: '完全可以！企业级最佳实践是引入 **ArchUnit** 架构单元测试，编写静态字节码规则并在 CI 流水线强制执行：① 扫描所有标注 `@Transactional` 的方法，断言 `rollbackFor` 必须包含 `Exception.class` 或 `Throwable.class`；② 断言 `@Transactional` 禁止出现在 `..controller..` 包中；③ 断言标注 `@Transactional` 的方法必须是 `public` 且非 `final`。将血泪教训沉淀为自动门禁，远比口头 Code Review 可靠。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // CHAPTER 31
    // =========================================================================
    {
      id: 'distributed-transactions-outbox',
      title: '31. 分布式事务与最终一致性：Outbox、CDC、TCC 与 Saga',
      difficulty: '专家',
      readTime: '32 分钟',
      summary: '基于 CAP/PACELC 定理权衡分布式一致性，彻底掌握企业生产首选的 Transactional Outbox + Debezium CDC 架构、RocketMQ 事务消息、Seata AT/TCC 异常三态与 Saga 编排/协同模式。',
      tags: ['Transactional Outbox', 'Debezium CDC', 'TCC 三态', 'Saga 模式', 'Seata AT', '幂等消费'],
      books: [
        '《微服务架构设计模式》Ch.3 进程间通信 & Ch.4 Saga 事务管理',
        '《DDIA》Ch.9 一致性与共识 & Ch.11 流处理'
      ],
      enterpriseContext: '电商下单需同时完成创建订单、扣减库存、核销优惠券并推送积分。团队曾强上 XA 两阶段提交导致峰值 TPS 腰斩且协调者宕机锁死热门 SKU；改回“写库后直接发 Kafka”的双写方案后，大促期间因网络抖动频繁出现“订单成了但库存没扣、款付了但消息丢了”的资损故障。',
      sections: [
        {
          id: 'sec-31-1',
          heading: '一、CAP / PACELC 权衡与 2PC / XA 同步阻塞之痛',
          blocks: [
            {
              type: 'text',
              content: '在微服务“每个服务独立数据库（Database-per-Service）”架构下，一次下单往往跨越订单库、库存库、账户库与消息中间件。根据 **CAP 定理** 与 Daniel Abadi 提出的更贴合工程实际的 **PACELC 定理**（发生网络分区 `P` 时权衡可用性 `A` 与一致性 `C`；**即使正常无分区 `E`，也必须在低延迟 `L` 与强一致性 `C` 之间做出权衡**），跨服务强一致必然伴随高昂的协调延迟与可用性折损。\n\n传统关系型数据库提供的跨库强一致协议是 **2PC / XA（Two-Phase Commit）**：\n- **Phase 1（Prepare 准备阶段）**：事务协调者（TM）向所有参与者（RM，如订单库、库存库）发送 `XA PREPARE`。各参与者写完 Undo/Redo 并刷盘，**持续锁住涉及的数据行**，回复 `VOTE_COMMIT`。\n- **Phase 2（Commit/Rollback 提交阶段）**：协调者将全局决议落盘后，向各参与者发送 `XA COMMIT`，参与者提交事务并释放行锁。\n\n**为什么高并发互联网微服务几乎全面淘汰了 XA？**\n1. **同步阻塞协议（Blocking Protocol）**：如果在 Phase 1 结束后、Phase 2 发出前协调者宕机或网络断连，参与者将陷入 `PREPARED` 悬挂态，**无限期占着 InnoDB 行锁**，阻塞全网对同一商品/账户的读写，往往需要 DBA 人工执行 `XA RECOVER` 介入！\n2. **锁持有时间放大 10 倍**：原本 2ms 的本地行锁被拉长到跨机房多轮网络 RPC 往返，热门库存行争抢下吞吐量断崖下跌。\n3. **异构资源无能为力**：Kafka、Redis、Elasticsearch 及支付宝/微信第三方 HTTP 网关根本不支持 XA 协议！\n\n既然不能用 XA，直接在本地事务里“写数据库 + 发 Kafka”行不行？绝对不行！这就是著名的 **双写问题（Dual-Write Problem）**：无论先写 DB 后发 MQ，还是先发 MQ 后写 DB，只要进程在两次 I/O 之间崩溃或发生网络超时，两个系统必定永久分叉。'
            },
            {
              type: 'table',
              title: '表 31-1：企业级 6 大分布式事务方案全景对比与选型矩阵',
              headers: ['方案', '一致性模型', '锁粒度与时长', '业务侵入性', '吞吐量', '典型生产适用场景'],
              rows: [
                ['**2PC / XA**', '强一致（理论）', '数据库物理行锁跨网络（极长）', '极低（驱动级）', '低', '低并发传统金融/ERP 跨同构数据库内部对账'],
                ['**Transactional Outbox + CDC**', '最终一致（零丢消息）', '仅本地短事务（毫秒级）', '低（同库加一张表）', '**极高**', '**企业微服务首选标准！** 订单、物流、通知、缓存同步、跨服务事件驱动'],
                ['**RocketMQ 事务半消息**', '最终一致', '仅本地短事务', '中（需实现回查接口）', '高', '已重度使用 RocketMQ 的国内电商/大厂异步解耦链路'],
                ['**Seata AT 模式**', '最终一致（默认读未提交）', '本地锁短 + TC 全局锁中等', '极低（代理数据源）', '中高', '并发适中、不想改业务代码的中后台/内部系统快速改造'],
                ['**TCC (Try-Confirm-Cancel)**', '强最终一致（资源预留）', '无 DB 长锁，业务冻结态', '极高（三阶段接口+三态防呆）', '**极高**', '核心支付清结算、资金账务、超高并发秒杀库存预扣'],
                ['**Saga（编排 / 协同）**', '最终一致（ACD 无 I）', '无全局锁，靠语义锁隔离', '中高（需写补偿逻辑）', '高', '长周期多步骤业务流程（机票+酒店+租车预订、跨行汇款、审批流）']
              ]
            }
          ]
        },
        {
          id: 'sec-31-2',
          heading: '二、企业最终一致性黄金标准：Transactional Outbox + Debezium CDC + 幂等消费',
          blocks: [
            {
              type: 'text',
              content: 'Chris Richardson 在《微服务架构设计模式》Ch.3 与 Martin Kleppmann 在《DDIA》Ch.11 中共同推崇的**现代分布式架构黄金标准**，就是 **Transactional Outbox（事务性发件箱）+ CDC 日志抓取 + 下游幂等消费**。它的核心思想极其优雅：**既然跨系统双写无法原子化，那就把“发事件”转化成同一个数据库里的 ACID 本地写表！**\n\n端到端链路分三步走：\n1. **生产者侧（本地 ACID 原子写）**：在同一个 `@Transactional`（或 `TransactionTemplate`）内，同时执行业务 SQL（如 `INSERT INTO orders ...`）和事件写入（`INSERT INTO outbox_event(event_id, aggregate_type, aggregate_id, payload) ...`）。借助关系型数据库原生的 ACID 保证：**业务成则事件必存，业务回滚则事件绝不存在**，100% 消除双写分裂！\n2. **事件中继层（Relay）**：将 `outbox_event` 可靠投递至 Kafka/Pulsar，有两种实现：\n   - *轮询发布者（Polling Publisher）*：定时任务执行 `SELECT ... FROM outbox_event WHERE status=\'NEW\' ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`，发完 MQ 标记已发。实现简单、零额外部件，但有 100ms~1s 延迟且增加数据库轮询写放大。\n   - ***交易日志拖尾（Transaction Log Tailing — Debezium CDC，生产首选）***：Debezium 直接消费 MySQL Binlog 或 PostgreSQL 逻辑 WAL，毫秒级捕获 `outbox_event` 的 `INSERT` 事件，通过内置 **`Outbox Event Router` SMT** 自动按 `aggregate_type` 路由到对应 Kafka Topic，并以 **`aggregate_id`（如 `order_id`）作为 Kafka Partition Key**，天然保证同一订单的所有事件严格保序！对主库零额外查询压力，甚至写入后可以直接定期 `DROP PARTITION` 或在事务内 `INSERT` 后立即 `DELETE`（Binlog/WAL 仍会完整记录该插入事件！）。\n3. **消费者侧（至少一次投递 + 幂等消费表）**：由于网络抖动或 Kafka Offset 提交前重启，下游必然面临**重复消费（At-Least-Once）**。因此下游服务必须在**与业务更新同一个本地 ACID 事务内**，先向 `processed_events(event_id PRIMARY KEY)` 插入消息 ID——若触发主键唯一冲突（`ON CONFLICT DO NOTHING` / `INSERT IGNORE`），说明该事件已处理，直接跳过业务并提交 Kafka Offset，从而实现端到端 **Effectively-Once（精确一次语义）**！'
            },
            {
              type: 'diagram',
              title: '图 31-1：Transactional Outbox + Debezium CDC + 下游幂等消费端到端架构',
              content: `  ┌─────────────────────── 订单服务 (Order Service) ────────────────────────┐
  │  TransactionTemplate (单库本地 ACID 事务，耗时 < 5ms)                    │
  │   ① INSERT INTO orders (id, user_id, amount, status) VALUES (...)      │
  │   ② INSERT INTO outbox_event (id, aggregate_type, aggregate_id, body)  │
  └───────────────────────────────┬────────────────────────────────────────┘
                                  ▼  原子落盘 + 写 Binlog / WAL
                  ┌───────────────────────────────┐
                  │  Order DB (MySQL / Postgres)  │
                  │  [orders]    [outbox_event]   │
                  └───────────────┬───────────────┘
                                  │ 毫秒级流式读取 Binlog / WAL (零 SQL 轮询压力)
                                  ▼
                  ┌───────────────────────────────┐
                  │  Debezium + Outbox EventRouter│ ──► Key = aggregate_id (单订单严格保序)
                  └───────────────┬───────────────┘
                                  ▼  Topic: outbox.event.Order
                  ┌───────────────────────────────┐
                  │         Apache Kafka          │
                  └───────────────┬───────────────┘
                                  │ At-Least-Once 投递 (可能重复!)
                                  ▼
  ┌─────────────────────── 库存服务 (Inventory Service) ────────────────────┐
  │  本地 ACID 事务 (Effectively-Once 幂等保障):                             │
  │   ① INSERT INTO processed_events(event_id) ON CONFLICT DO NOTHING      │
  │      └─► 影响行数 == 0 ? 重复消息，直接 Ack 跳过！                       │
  │   ② UPDATE inventory SET stock = stock - ? WHERE sku_id = ? AND stock>=│
  └────────────────────────────────────────────────────────────────────────┘`
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'Outbox 发件箱表与下游幂等去重表生产 DDL（PostgreSQL 示例）',
              content: `-- 1. 上游发件箱表（配合 Debezium EventRouter SMT 标准字段命名）
CREATE TABLE outbox_event (
    id              UUID PRIMARY KEY,                 -- 全局唯一事件 ID（建议 UUIDv7 保持索引顺序写入）
    aggregatetype   VARCHAR(64)  NOT NULL,            -- 聚合类型，如 'Order' -> 路由至 outbox.event.Order
    aggregateid     VARCHAR(64)  NOT NULL,            -- 聚合根 ID（如 order_id），用作 Kafka Partition Key 保序
    type            VARCHAR(64)  NOT NULL,            -- 事件类型，如 'OrderPaid'
    payload         JSONB        NOT NULL,            -- 领域事件 JSON 载荷（含 schema_version 与 traceparent）
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. 下游消费服务幂等控制表（与下游业务表在同一个物理库！）
CREATE TABLE processed_events (
    event_id        UUID PRIMARY KEY,                 -- 主键唯一约束即原子防重锁
    consumer_group  VARCHAR(64)  NOT NULL,
    processed_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
-- 定期清理 30 天前历史去重记录，避免单表无限膨胀
CREATE INDEX idx_processed_events_time ON processed_events (processed_at);`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Spring Boot 4 下游 Kafka 幂等消费者完整生产实现（手动 Ack + 同事务防重）',
              content: `@Component
@RequiredArgsConstructor
public class OrderPaidInventoryConsumer {

    private final JdbcTemplate jdbcTemplate;
    private final InventoryMapper inventoryMapper;
    private final TransactionTemplate txTemplate;

    @KafkaListener(topics = "outbox.event.Order", groupId = "inventory-deduct-group")
    public void onOrderEvent(
            @Header("id") String eventId,
            @Header("eventType") String eventType,
            String payloadJson,
            Acknowledgment ack) {

        if (!"OrderPaid".equals(eventType)) {
            ack.acknowledge();
            return;
        }
        OrderPaidEvent event = JsonUtils.parse(payloadJson, OrderPaidEvent.class);

        txTemplate.executeWithoutResult(status -> {
            // 1. 同事务原子去重：PostgreSQL 使用 ON CONFLICT DO NOTHING（MySQL 用 INSERT IGNORE）
            int inserted = jdbcTemplate.update("""
                    INSERT INTO processed_events (event_id, consumer_group)
                    VALUES (?::uuid, 'inventory-deduct-group')
                    ON CONFLICT (event_id) DO NOTHING
                    """, eventId);

            if (inserted == 0) {
                log.info("检测到重复投递事件，幂等跳过 eventId={}, orderId={}", eventId, event.orderId());
                return;
            }

            // 2. 扣减库存（带库存非负防超卖条件）
            for (OrderPaidEvent.LineItem item : event.items()) {
                int updated = inventoryMapper.deductStock(item.skuId(), item.quantity());
                if (updated == 0) {
                    // 业务不可恢复异常：应触发补偿/退款事件，而非无限重试毒丸阻塞分区！
                    throw new InsufficientStockCompensateException(event.orderId(), item.skuId());
                }
            }
        });

        // 3. 只有本地 DB 事务完全 COMMIT 后，才向 Kafka 提交 Offset！
        ack.acknowledge();
    }
}`
            }
          ]
        },
        {
          id: 'sec-31-3',
          heading: '三、RocketMQ 事务半消息、Seata AT 与 TCC 异常三态攻防',
          blocks: [
            {
              type: 'text',
              content: '除 Outbox + CDC 外，国内大厂与金融核心系统还广泛使用以下三种模式，架构师必须吃透它们的底层权衡与边界条件：\n\n**1. RocketMQ 事务半消息（Half-Message + Checkback）**\nRocketMQ 将发件箱协议下沉到了 Broker 侧：① 生产者先发一条对消费者不可见的 **Half Message**（写入系统内部 Topic `RMQ_SYS_TRANS_HALF_TOPIC`）；② Broker 回复成功后，生产者执行本地 DB 事务（并**在同一事务内写一条本地事务状态表记录**）；③ 生产者向 Broker 发送 `COMMIT` 或 `ROLLBACK`；④ 若生产者崩溃未发送二次确认，Broker 定时回调 `checkLocalTransaction()`——生产者查询刚才的本地事务状态表，给出 100% 确定的 `COMMIT`/`ROLLBACK` 回答！\n\n**2. Seata AT 模式（无侵入自动补偿）**\nSeata 通过代理 `DataSource` 自动完成两阶段：\n- **一阶段**：解析业务 SQL 的 AST，查询更新前镜像（`beforeImage`）→ 执行业务 SQL → 查询更新后镜像（`afterImage`）→ 将镜像写入本库 `undo_log` 表 → 向 Seata TC 申请**全局锁（Global Lock）** → 全部在同一本地事务提交（立即释放数据库物理行锁！）。\n- **二阶段**：全局提交时异步删除 `undo_log`；全局回滚时先校验当前数据是否等于 `afterImage`（防脏写！），一致则根据 `beforeImage` 生成反向 SQL 自动补偿。\n- **生产红线**：① 所有写操作必须经过 Seata 代理，若有绕过 Seata 的后台任务修改了行数据，二阶段回滚校验 `afterImage` 失败将直接报错需人工介入；② 高并发热点行争抢 TC 全局锁会产生显著排队延迟；③ 默认全局隔离级别为**读未提交**（如需防脏读，读操作需改用 `SELECT ... FOR UPDATE` 触发全局锁校验）。'
            },
            {
              type: 'text',
              content: '**3. TCC（Try - Confirm - Cancel）与必须攻克的“异常三态”**\n在支付清结算、高频交易账户等**既要极高并发、又要严格资源预留（绝不能超扣资金/库存）**的核心链路，TCC 是王牌方案：将业务拆分为资源冻结（`Try`：`available -= 100, frozen += 100`）、正式扣减（`Confirm`：`frozen -= 100`）、释放冻结（`Cancel`：`frozen -= 100, available += 100`）。\n\n但落地 TCC 如果不处理网络延迟、乱序与重试引发的**三大经典异常**，上线必出资损：\n1. **幂等性（Idempotency）**：网络超时导致协调者向参与者重复调用两次 `Confirm` 或 `Cancel` -> 必须保证绝不重复扣款或重复退还冻结资金！\n2. **空回滚（Empty Rollback）**：`Try` 请求在网络中丢包或拥堵超时，根本没到达参与者，协调者判定超时后直接下发 `Cancel`！参与者查不到任何 `Try` 冻结记录 -> **绝对不能盲目做 `frozen -= 100`**，也不能报错死循环重试，而必须记录一条状态为 `CANCELED` 的控制日志并直接返回回滚成功！\n3. **防悬挂（Anti-Suspension）**：紧接上一步“空回滚”之后，那条在网络中迟到的 `Try` 请求终于抵达参与者！如果此时傻傻执行 `Try`，资金就会被永久冻结且再也没人来 `Confirm`/`Cancel`（资源悬挂）！因此 `Try` 执行前必须检查事务控制表：一旦发现该 `(xid, branch_id)` 已存在 `CANCELED` 记录，**立刻拒绝执行 `Try`**！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '金融级 TCC 异常三态防御实现（基于 tcc_fence_log 本地控制表原子状态机）',
              content: `/* 本地事务控制表（与账户表在同一个数据库，靠本地 ACID + 唯一键防并发竞态）：
   CREATE TABLE tcc_fence_log (
       xid         VARCHAR(128) NOT NULL,
       branch_id   BIGINT       NOT NULL,
       status      TINYINT      NOT NULL, -- 1:TRIED, 2:COMMITTED, 3:ROLLBACKED, 4:SUSPENDED(空回滚占位)
       created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
       PRIMARY KEY (xid, branch_id)
   );
*/
@Service
@RequiredArgsConstructor
public class AccountTccService {

    private final TccFenceMapper fenceMapper;
    private final AccountMapper accountMapper;

    @Transactional(rollbackFor = Exception.class)
    public boolean prepareFreeze(String xid, long branchId, Long accountId, long amount) {
        // 1. 尝试原子插入 TRIED 控制记录（若已存在 SUSPENDED 记录 -> 唯一键冲突 -> 精准防悬挂！）
        int inserted = fenceMapper.insertIgnore(xid, branchId, FenceStatus.TRIED);
        if (inserted == 0) {
            FenceRecord existing = fenceMapper.selectForUpdate(xid, branchId);
            if (existing.getStatus() == FenceStatus.TRIED) {
                return true; // Try 幂等重试，直接返回成功
            }
            // 发现已被空回滚占位（SUSPENDED / ROLLBACKED），坚决拒绝迟到的 Try，彻底防悬挂！
            throw new TccSuspendedException("拒绝迟到的 Try 请求，防止资金永久冻结 xid=" + xid);
        }
        // 2. 执行资源预留：可用余额转冻结余额（WHERE available >= amount 防止透支）
        int updated = accountMapper.freezeBalance(accountId, amount);
        if (updated == 0) {
            throw new InsufficientBalanceException("可用余额不足 accountId=" + accountId);
        }
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean confirmDeduct(String xid, long branchId, Long accountId, long amount) {
        // 悲观锁查控制表，仅允许 TRIED -> COMMITTED 单向跃迁，天然实现 Confirm 幂等
        FenceRecord record = fenceMapper.selectForUpdate(xid, branchId);
        if (record == null) {
            throw new IllegalStateException("非法状态：未找到 Try 记录 xid=" + xid);
        }
        if (record.getStatus() == FenceStatus.COMMITTED) {
            return true; // 幂等返回
        }
        if (record.getStatus() != FenceStatus.TRIED) {
            throw new IllegalStateException("状态异常无法 Confirm: " + record.getStatus());
        }
        fenceMapper.updateStatus(xid, branchId, FenceStatus.COMMITTED);
        accountMapper.deductFrozen(accountId, amount);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean cancelUnfreeze(String xid, long branchId, Long accountId, long amount) {
        FenceRecord record = fenceMapper.selectForUpdate(xid, branchId);
        if (record == null) {
            // 空回滚处理：Try 尚未到达，插入 SUSPENDED 占位记录，拦截后续可能迟到的 Try！
            fenceMapper.insert(xid, branchId, FenceStatus.SUSPENDED);
            return true;
        }
        if (record.getStatus() == FenceStatus.ROLLBACKED || record.getStatus() == FenceStatus.SUSPENDED) {
            return true; // Cancel 幂等返回
        }
        if (record.getStatus() == FenceStatus.COMMITTED) {
            throw new IllegalStateException("严重告警：已 Confirm 事务收到 Cancel 请求 xid=" + xid);
        }
        fenceMapper.updateStatus(xid, branchId, FenceStatus.ROLLBACKED);
        accountMapper.unfreezeBalance(accountId, amount);
        return true;
    }
}`
            }
          ]
        },
        {
          id: 'sec-31-4',
          heading: '四、长流程分布式事务：Saga 编排 vs 协同与 ACD 隔离应对',
          blocks: [
            {
              type: 'text',
              content: '对于跨 4~8 个微服务、耗时数秒乃至数分钟的长业务链路（如商旅预订：订机票 → 订酒店 → 扣信用额度 → 通知出票），TCC 的开发成本过高且难以让外部航司接口配合改造。**Saga 模式** 将长事务拆解为一系列本地事务 `T1 → T2 → T3 → T4`，每个可回退步骤都配备一个语义补偿事务 `Ci`；一旦 `T3` 失败，反向依次执行 `C2 → C1` 撤销前面已提交的影响。\n\n在架构设计上，Saga 内部事务被严格划分为三类（《微服务架构设计模式》Ch.4）：\n1. **可补偿事务（Compensatable Transaction）**：如创建预订单、预留信用额度，失败后可通过补偿接口取消。\n2. **枢轴事务（Pivot Transaction）**：整个流程的“不归点（Go/No-Go Point）”，例如**最终支付扣款**。枢轴事务失败则向前回滚所有已执行的可补偿事务；一旦枢轴事务成功，整个 Saga 必须向前推进到底！\n3. **可重试事务（Retriable Transaction）**：位于枢轴事务之后的步骤（如增加积分、发送电子发票），在业务逻辑上不允许失败，只需通过幂等 + 指数退避重试保证最终成功。'
            },
            {
              type: 'diagram',
              title: '图 31-2：Saga 中心编排状态机（可补偿 -> 枢轴事务 -> 可重试）',
              content: `                ┌───────────────────────────────────────────────┐
                │   OrderSagaOrchestrator (状态机持久化 / Temporal)│
                └──────┬────────────────┬───────────────┬───────┘
                       │                │               │
       [可补偿事务 T1]  ▼   [可补偿 T2]  ▼   [枢轴 T3]   ▼     [可重试 T4]
      ┌──────────────┐   ┌──────────┐   ┌──────────┐   ┌─────────────┐
      │创建待审订单  │──►│预留库存  │──►│ 支付扣款 │──►│确认订单&发积分│
      │(PENDING态)   │   │          │   │ (不归点) │   │ (幂等重试必成)│
      └──────▲───────┘   └────▲─────┘   └────┬─────┘   └─────────────┘
             │                │              │ 扣款失败！触发反向补偿
      ┌──────┴───────┐   ┌────┴─────┐        │
      │C1:置订单REJECT│◄──│C2:释放库存│◄───────┘
      └──────────────┘   └──────────┘`
            },
            {
              type: 'text',
              content: '**协同式（Choreography）vs 编排式（Orchestration）如何抉择？**\n- **协同式（纯事件驱动）**：各服务监听上游 Kafka 事件并发布下游事件，无中心协调器。适合 **2~3 个服务** 的简单解耦链路；一旦超过 4 个步骤，流转逻辑散落在各个服务的监听器里，极易演变为“分布式意大利面条”与循环依赖，排障极其痛苦。\n- **编排式（中心编排器，如 Temporal / Camunda / 自研状态机表）**：由单一的 `OrderSagaOrchestrator` 集中维护流程状态机、下发命令并驱动超时补偿。步骤清晰、天然无循环依赖、监控审计一目了然，是**复杂中大型业务流程的首选**。\n\n**Saga 最大的短板——缺少隔离性（ACD，无 I）与 4 大应对策略**\n因为 `T1` 已经真正提交到了数据库，在 `T3` 完成前的窗口期内，其他并发请求可以看到 `T1` 的中间状态，从而引发**脏读（Dirty Read）**或**更新丢失（Lost Update）**。企业实战中通过应用层隔离对策化解：\n1. **语义锁（Semantic Lock）**：`T1` 创建订单时将状态置为 `APPROVAL_PENDING`（中间态），任何并发修改/取消请求看到该语义锁标记即直接拒绝或排队，直到 Saga 推进到 `APPROVED`。\n2. **可交换更新（Commutative Updates）**：将操作设计为满足交换律的增量变更（如账户 `+100` / `-100` 而非直接覆盖绝对余额 `SET balance = 500`），即使并发乱序执行最终结果依然正确。\n3. **悲观视图（Pessimistic View）**：重新编排步骤顺序，将资金风险最低的放前面、风险最高的补偿步骤推迟（如取消订单时先恢复商品库存最后才退还用户信用额度，避免并发超额消费）。\n4. **乐观锁版本号（Version Check）**：补偿前重新读取校验版本号，防止覆盖并发新写入。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '架构师深度追问：Transactional Outbox 里，如果在同一事务内执行 `INSERT INTO outbox_event` 后紧接着立刻 `DELETE FROM outbox_event WHERE id = ?`，Debezium 还能抓到这条消息吗？有什么好处？',
                  a: '完全可以！在 MySQL Row 格式 Binlog 和 PostgreSQL 逻辑 WAL 中，只要事务最终 `COMMIT`，事务内执行的 `INSERT` 和紧随其后的 `DELETE` 日志都会完整落盘。Debezium 配置过滤忽略 `DELETE`（`op == "d"`）事件、只转发 `INSERT`（`op == "c"`），既能 100% 毫秒级投递消息，又能让 `outbox_event` 物理表**永远保持 0 行体积**，彻底免去了定期清理历史发件箱表、表膨胀与 VACUUM 的运维负担！（注意：若需留存事件审计回放，建议改用按天分区表 + `DROP PARTITION`。）'
                },
                {
                  q: '生产排障追问：如果 Kafka 消费者消费 Outbox 事件时遇到一条格式损坏或库存永久不足的“毒丸消息（Poison Pill）”，无限重试会怎样？该如何处理？',
                  a: 'Kafka 单分区是严格按 Offset 顺序消费的。如果对业务不可恢复错误（如反序列化失败、商品已下架库存不足）采取无限原地重试，会**永久卡死整个 Partition**，导致同分区内成千上万个正常用户的订单全部积压！正确做法是区分**可重试瞬态错误**（DB 连接抖动、网络超时 -> 指数退避重试 3~5 次）与**不可恢复业务/数据错误**（立即发往 **DLQ 死信队列** + 告警 + 若属业务失败则发送补偿/自动退款事件，并推进当前 Offset）。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // CHAPTER 32
    // =========================================================================
    {
      id: 'cdc-observability-migrations',
      title: '32. CDC 数据管道、零停机 Schema 演进与全链路可观测性',
      difficulty: '高级',
      readTime: '26 分钟',
      summary: '构建基于 Debezium 的生产级多下游 CDC 异构同步管道，掌握 K8s 滚动发布下绝不中断业务的 Expand & Contract 零停机 Schema 演进法，以及 OpenTelemetry + Micrometer 全链路数据层可观测与 SQL 治理体系。',
      tags: ['Debezium CDC', 'Expand & Contract', 'Flyway/Liquibase', 'OpenTelemetry', 'HikariCP 指标', '慢 SQL 治理'],
      books: [
        '《DDIA》Ch.11 流处理与派生数据系统',
        '《Spring Boot 4 / Framework 7 Docs》Observability',
        '《Refactoring Databases》Evolutionary Database Design'
      ],
      enterpriseContext: '一次常规发版直接执行 ALTER TABLE orders RENAME COLUMN amount TO total_amount，K8s 滚动更新期间旧 Pod 尚未下线，15 秒内爆出上万条 Unknown column 报错导致交易瘫痪；另一大促中接口 P99 飙到 3 秒，慢查询日志里 SQL 却只耗时 4ms，耗时两天排查才发现是 HikariCP 等待借连接耗时高达 2,800ms。',
      sections: [
        {
          id: 'sec-32-1',
          heading: '一、生产级 CDC 数据管道：Debezium Binlog / WAL -> Kafka -> Multi-Sink',
          blocks: [
            {
              type: 'text',
              content: '在现代企业数据架构中，同一份核心交易数据往往要同时服务在线检索（Elasticsearch）、热点缓存失效（Redis）、实时经营大屏（ClickHouse / Doris）以及 AI RAG 向量知识库更新。正如《DDIA》第 11 章所揭示的：**不要在业务代码里同时双写 4 套存储，而应确立唯一事实源（System of Record，如 MySQL / PostgreSQL），通过 CDC（Change Data Capture）将数据库变更日志流式派生到所有异构读模型！**\n\n**Debezium 两大主流数据库底层接入机制**：\n- **MySQL Connector**：模拟从库连接主库（或专用只读备库），实时拉取 **`binlog_format=ROW` + `binlog_row_image=FULL` + `gtid_mode=ON`** 日志流。初始化存量快照时，生产务必启用 **Incremental Snapshot（增量信号表快照）**，避免传统全量快照触发 `FLUSH TABLES WITH READ LOCK` 锁死在线写入！\n- **PostgreSQL Connector**：基于 **`wal_level=logical`** + 原生 **`pgoutput`** 插件，在主库创建逻辑复制槽（Logical Replication Slot）与 Publication（`CREATE PUBLICATION dbz_pub FOR TABLE orders, outbox_event`）。每条变更携带有序 `LSN` 位置，下游重启可精准断点续传。'
            },
            {
              type: 'diagram',
              title: '图 32-1：Debezium Binlog / WAL -> Kafka -> 多模异构下游（ES / Redis / ClickHouse）CDC 管道',
              content: `  ┌──────────────────────────────────┐
  │  System of Record (MySQL 8 / PG) │  唯一写入事实源 (ACID 强一致)
  │   binlog_format=ROW / logical WAL│
  └─────────────────┬────────────────┘
                    │ 流式读取（毫秒级延迟，零业务侵入）
                    ▼
  ┌──────────────────────────────────┐
  │    Debezium Connect Cluster      │  + Schema Registry (Avro/Protobuf 演进校验)
  │  Envelope: {before, after, op, ts}  + Heartbeat 防 PG 复制槽 WAL 积压
  └─────────────────┬────────────────┘
                    ▼  Kafka Compacted Topics (按主键分片保序)
     ┌──────────────┼──────────────┬──────────────┐
     ▼              ▼              ▼              ▼
  ┌────────┐   ┌──────────┐   ┌──────────┐   ┌───────────┐
  │ES Sink │   │Redis 缓存 │   │ClickHouse│   │AI Embedding│
  │全文检索 │   │精准失效   │   │实时 OLAP │   │向量库增量 │
  └────────┘   └──────────┘   └──────────┘   └───────────┘`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 PostgreSQL CDC 头号线上炸弹：复制槽（Replication Slot）撑爆主库磁盘！',
              content: 'PostgreSQL 的 Logical Replication Slot 会强制主库保留尚未被消费者确认的 WAL 段文件。如果 Debezium 故障停机 12 小时，或者该库只监听了一张极低频变更的小表（导致 Slot 确认位点 `confirmed_flush_lsn` 长时间不推进），主库 `pg_wal` 目录将持续暴涨直至**磁盘 100% 写满、PostgreSQL 直接宕机**！\n\n**生产必备三道护栏**：\n1. 在 PostgreSQL 13+ 强制配置 **`max_slot_wal_keep_size = \'50GB\'`**，宁可让异常 Slot 失效重做快照，绝不允许拖垮主库！\n2. 在 Debezium 配置 **`heartbeat.interval.ms = 10000`** 与 `heartbeat.action.query` 定期写心跳表，推动低频库的 Slot LSN 持续前进。\n3. 对 `pg_replication_slot_lag_bytes` 配置 Prometheus 高优告警。'
            },
            {
              type: 'code',
              lang: 'json',
              title: 'Debezium PostgreSQL 生产级 Connector 配置（pgoutput + 心跳防撑爆 + Outbox 路由）',
              content: `{
  "name": "order-pg-outbox-connector",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "pg-order-primary.internal",
    "database.port": "5432",
    "database.user": "debezium_repl",
    "database.dbname": "order_db",
    "topic.prefix": "prod.order",
    "plugin.name": "pgoutput",
    "slot.name": "debezium_order_outbox_slot",
    "publication.name": "dbz_order_outbox_pub",
    "publication.autocreate.mode": "filtered",
    "table.include.list": "public.outbox_event,public.debezium_heartbeat",
    "heartbeat.interval.ms": "10000",
    "heartbeat.action.query": "INSERT INTO public.debezium_heartbeat(id, updated_at) VALUES (1, NOW()) ON CONFLICT (id) DO UPDATE SET updated_at = NOW()",
    "tombstones.on.delete": "false",
    "transforms": "outbox",
    "transforms.outbox.type": "io.debezium.transforms.outbox.EventRouter",
    "transforms.outbox.route.topic.replacement": "outbox.event.\${routedByValue}",
    "transforms.outbox.table.fields.additional.placement": "type:header:eventType"
  }
}`
            }
          ]
        },
        {
          id: 'sec-32-2',
          heading: '二、K8s 滚动发布下的零停机 Schema 演进：Expand & Contract（并行变更模式）',
          blocks: [
            {
              type: 'text',
              content: '在云原生 Kubernetes 滚动更新（RollingUpdate）或灰度发布期间，**旧版本 Java Pod（v1）与新版本 Java Pod（v2）会同时连接同一个物理数据库共存数分钟乃至数天（含回滚观察窗口）**。任何破坏向后兼容性的直接 DDL——例如 `RENAME COLUMN`、`DROP COLUMN`、直接修改字段类型、或添加无默认值的 `NOT NULL` 列——都会在发版瞬间让所有还在服役的 v1 Pod 批量抛出 `SQLSyntaxErrorException`，甚至导致线上故障时**彻底无法一键回滚到 v1**！\n\n企业级零停机变更的唯一正道是 **Expand & Contract（扩展-双写回填-切读-收缩）四阶段演进模式**：\n1. **Phase 1：Expand（向后兼容扩展）**——仅做增量变更！新增可为空的新列 `amount_cents BIGINT NULL`（MySQL 8 `ALGORITHM=INSTANT` 毫秒级完成；PostgreSQL 新增可空列/带常量默认值的列仅改系统目录元数据，毫秒级不重写表）。此时 v1 Pod 完全无感知。\n2. **Phase 2：Dual-Write & Throttled Backfill（双写与限流回填）**——发布 v2 应用：所有写入同时写旧列 `amount` 和新列 `amount_cents`；读取逻辑仍读旧列或 `COALESCE(amount_cents, amount * 100)`。同时运行**按主键分页限流**的离线回填脚本（每次 `LIMIT 1000` + `sleep 50ms`，严禁一条 `UPDATE orders SET ...` 锁全表导致主从延迟爆表！），完成后跑数据对账校验 100% 一致。\n3. **Phase 3：Switch Read & Safe Constraint（切读与非阻塞加约束）**——发布 v3 应用：读流量 100% 切到 `amount_cents`，进入回滚观察窗（保留旧列双写或先去掉旧列 `NOT NULL` 约束）。若需为 `amount_cents` 添加 `NOT NULL` 约束，PostgreSQL 绝不可直接 `SET NOT NULL`（全表扫描期间持 `ACCESS EXCLUSIVE` 锁死读写！），而必须采用 **两步非阻塞约束法**：先 `ADD CONSTRAINT ... CHECK (amount_cents IS NOT NULL) NOT VALID`（毫秒完成），再 `VALIDATE CONSTRAINT`（仅持 `SHARE UPDATE EXCLUSIVE`，不阻塞任何业务增删改查！），最后在 PG 12+ 执行 `SET NOT NULL` 会直接复用已校验约束瞬间完成！\n4. **Phase 4：Contract（清理旧列）**——待所有 v1/v2 Pod 彻底下线且度过回滚观察期，在下一个独立迭代中移除旧列 `amount`。'
            },
            {
              type: 'diagram',
              title: '图 32-2：Expand & Contract 四阶段零停机 Schema 演进与多版本共存矩阵',
              content: `  时间轴 ──────────────────────────────────────────────────────────────────►
   阶段      Phase 1: Expand     Phase 2: Dual-Write   Phase 3: Switch     Phase 4: Contract
   DB变更    ADD amount_cents    限流回填历史数据        NOT VALID->VALIDATE DROP COLUMN amount
            (NULL, INSTANT)     (1000行/批,无锁表)      (不阻塞读写!)       (独立发版清理)
   运行Pod   [v1 Pod]            [v1 Pod] + [v2 Pod]   [v2 Pod] + [v3 Pod] [v3/v4 Pod]
   写入行为  只写 amount          v2 双写两列            v3 写 amount_cents  只写 amount_cents
   读取行为  只读 amount          优先新列兜底旧列       100% 读新列         100% 读新列
   一键回滚  ✅ 随时可回滚        ✅ 随时回滚至 v1       ✅ 随时回滚至 v2     ✅ 历史包袱清零`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 PostgreSQL 锁队列放大灾难与 K8s Flyway 正确执行姿势',
              content: '1. **PostgreSQL `ACCESS EXCLUSIVE` 锁队列雪崩**：即使一条 `ALTER TABLE ADD COLUMN` 自身只需要 1 毫秒，但它需要申请 `ACCESS EXCLUSIVE` 表锁！如果此时表上正好有一条跑了 30 秒的慢报表 `SELECT`（持有 `ACCESS SHARE` 锁），`ALTER TABLE` 会被迫进入等锁队列——**而致命的是，排在 `ALTER TABLE` 后面的所有普通在线 `SELECT/INSERT/UPDATE` 全部会被堵塞！**整张表瞬间全网不可用！**铁律**：所有 Flyway/Liquibase 变更脚本首行必须强制设置 **`SET lock_timeout = \'3s\';`**，拿不到锁立刻快速失败重试，绝不阻塞在线业务！\n2. **严禁在 50 个应用 Pod 启动时并发执行 Flyway**：推荐通过 **K8s Job / ArgoCD PreSync Hook** 单实例先执行数据库迁移，校验通过后再滚动升级业务 Pod；亿级 MySQL 表涉及改列/删列重建时，使用 **`gh-ost`**（基于 Binlog 的无触发器在线改表工具）替代原生 `ALTER TABLE`。'
            },
            {
              type: 'code',
              lang: 'sql',
              title: 'Flyway 生产级零停机迁移脚本示例（PostgreSQL 并发建索引 + 非阻塞 NOT NULL + 锁超时护栏）',
              content: `-- ============================================================================
-- 脚本 1: V20260501_01__add_amount_cents_and_index.sql
-- 关键指令：PostgreSQL CREATE INDEX CONCURRENTLY 禁止运行在事务块内，必须声明！
-- ============================================================================
-- flyway:executeInTransaction=false

SET lock_timeout = '3s';
SET statement_timeout = '60s';

-- Phase 1: 毫秒级元数据扩展，完全兼容正在运行的旧版 Java Pod
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_cents BIGINT;

-- 并发建索引：全程不阻塞业务 INSERT / UPDATE / DELETE！
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_user_status
    ON orders (user_id, status)
    WHERE deleted_at IS NULL;

-- ============================================================================
-- 脚本 2: V20260515_02__enforce_amount_cents_not_null.sql（Phase 3 数据回填校验完毕后执行）
-- ============================================================================
SET lock_timeout = '3s';

-- 第一步：NOT VALID 仅对后续新写入生效，不扫描历史全表，毫秒级释放 ACCESS EXCLUSIVE 锁
ALTER TABLE orders
    ADD CONSTRAINT chk_orders_amount_cents_not_null
    CHECK (amount_cents IS NOT NULL) NOT VALID;

-- 第二步：后台扫描校验存量行，仅持 SHARE UPDATE EXCLUSIVE 锁，零阻塞在线读写！
ALTER TABLE orders VALIDATE CONSTRAINT chk_orders_amount_cents_not_null;

-- 第三步（PostgreSQL 12+）：检测到已生效的 NOT NULL CHECK 约束，直接改目录免扫描！
ALTER TABLE orders ALTER COLUMN amount_cents SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT chk_orders_amount_cents_not_null;`
            }
          ]
        },
        {
          id: 'sec-32-3',
          heading: '三、Spring Boot 4 + OpenTelemetry + Micrometer 全链路数据层可观测性',
          blocks: [
            {
              type: 'text',
              content: '线上最折磨人的性能悬案之一是：“接口 P99 飙升到 2,800ms，但翻遍 MySQL 慢查询日志，每条 SQL 执行时间都只有 3ms！”\n\n原因很简单：数据库慢日志只记录**SQL 到达数据库引擎后的执行时间**，对发生在 Java 侧的 **HikariCP 等待借连接时间（Connection Acquire Wait）**、DNS/TCP 建连抖动、结果集反序列化和 GC 停顿完全失明！\n\n在 **Spring Boot 4 / Spring Framework 7** 中，借助统一观测框架 **Micrometer Observation + OpenTelemetry + `datasource-micrometer`**，我们可以把一次请求的数据层耗时彻底白盒化：\n1. **双 Span 精准拆解**：自动在分布式链路（Grafana Tempo / Jaeger）中生成两个独立子 Span——**`jdbc.connection`**（精确量出在 HikariCP 排队等连接花了 2,750ms！）与 **`jdbc.query`**（脱敏后的 SQL、影响行数、实际执行 3ms），并与上游 HTTP Controller、下游 RPC 共享同一条 `traceId`。\n2. **SQL Commenter 跨栈打通**：开启 Hibernate `hibernate.use_sql_comments` 或接入 `datasource-micrometer` / Google `sqlcommenter`，自动在每条 SQL 末尾注入 W3C Trace 上下文注释：`/*traceparent=\'00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01\',action=\'OrderController#pay\'*/`。DBA 在 MySQL Slow Log 或 PostgreSQL `pg_stat_activity` 看到一条慢 SQL，一秒就能反查到对应的微服务、Controller 接口和完整分布式调用链！'
            },
            {
              type: 'table',
              title: '表 32-1：HikariCP 6 大黄金 Prometheus 告警指标与排障指向',
              headers: ['Micrometer / Prometheus 指标名', '健康基准', '告警红线', '异常飙升时的第一根因指向'],
              rows: [
                ['`hikaricp_connections_pending`', '0', '> 0 持续 10 秒（P1 告警）', '连接池已满出现线程排队！立刻排查长事务、慢 SQL 或 OSIV 未关'],
                ['`hikaricp_connections_acquire_seconds`', 'P99 < 5ms', 'P99 > 50ms', '借连接等待时间拉长，解释“SQL 快但接口慢”的直接铁证'],
                ['`hikaricp_connections_usage_seconds`', 'P99 < 50ms', 'P99 > 500ms', '单次借出连接持有过久！90% 是 `@Transactional` 包裹了 RPC/HTTP 或 OSIV'],
                ['`hikaricp_connections_active / max`', '< 60%', '> 80% 持续 1 分钟', '容量逼近饱和，需结合 DB CPU 判断扩容还是治理慢查询'],
                ['`hikaricp_connections_timeout_total`', '0', '任意增长 > 0（P0 告警）', '已发生业务请求借连接超时报错，线上开始出现 500/503'],
                ['`hikaricp_connections_creation_seconds`', 'P99 < 30ms', 'P99 > 200ms', '新建立物理连接缓慢：排查 DNS 解析、TLS 握手、MySQL `skip-name-resolve` 或 DB 满载']
              ]
            },
            {
              type: 'code',
              lang: 'yaml',
              title: 'Spring Boot 4 OpenTelemetry + Micrometer + Datasource 观测生产配置',
              content: `management:
  endpoints:
    web:
      exposure:
        include: health,info,prometheus,metrics
  tracing:
    sampling:
      probability: 0.1 # 生产常规 10% 采样，配合 Tail-based Sampling 对慢请求/报错 100% 留存
  otlp:
    tracing:
      endpoint: http://otel-collector.observability:4318/v1/traces
  metrics:
    distribution:
      # 开启 HikariCP 核心耗时的直方图桶，支持在 Grafana 精确计算 P95 / P99
      percentiles-histogram:
        hikaricp.connections.acquire: true
        hikaricp.connections.usage: true
        jdbc.query: true
jdbc:
  datasource-proxy:
    logging: slf4j
    query:
      enable-logging: false # 生产关闭全量 SQL 日志防 I/O 打爆，交由 OTel Span 与慢查询阈值触发
    slow-query:
      enable-logging: true
      threshold: 200        # 超过 200ms 自动打印带 traceId 的脱敏慢 SQL`
            }
          ]
        },
        {
          id: 'sec-32-4',
          heading: '四、企业级 SQL 审计、慢查询闭环治理与发布门禁',
          blocks: [
            {
              type: 'text',
              content: '优秀的数据库治理不是“半夜救火”，而是构建 **研发左移门禁（CI/CD）+ 运行时防爆护栏（Runtime）+ 持续度量闭环（Observability）** 的三道纵深防线：\n\n1. **左移门禁（CI/CD Shift-Left）**：在 Git PR 阶段接入 **Bytebase / Yearning / SQLFluff**，自动审查所有 DDL 与 Mapper SQL——阻断无主键表、无索引外键、不带 `CONCURRENTLY` 的 PG 大表建索引、`SELECT *` 以及 MyBatis XML 中的非法 `${}` 拼接。\n2. **运行时防爆护栏（Runtime Guardrails）**：\n   - **查询超时熔断**：绝不允许一条失控报表 SQL 跑 30 分钟拖垮主库！应用连接串强制配置 PostgreSQL `options=-c%20statement_timeout=10000` 或 MySQL `max_execution_time=10000`（10 秒自动中断），同时配置 JDBC `socketTimeout=15000` 兜底网络半开僵死。\n   - **读写隔离与分析分流**：所有运营后台导出、聚合报表、风控扫描强制路由至**只读分析从库（Analytics Replica）**，绝不与核心交易抢主库 Buffer Pool 与锁。\n3. **慢查询 Top-N 闭环治理**：排查数据库负载时，切忌只看“单次最慢 SQL”，而应优先按 **`总消耗时间占比（total_exec_time）`** 排序！一条每次仅耗 8ms、但每秒执行 5,000 次的无索引点查（每秒吃掉 40 核秒 CPU），对数据库的杀伤力远超一条每天跑一次、耗时 5 秒的离线查询！'
            },
            {
              type: 'code',
              lang: 'sql',
              title: '生产级数据库负载诊断 SQL：按总 CPU/耗时占比揪出 Top 10 隐形杀手',
              content: `-- 1. PostgreSQL (pg_stat_statements)：找出吃掉全库最多总耗时的 Top 10 SQL 模板
SELECT
    round((100.0 * total_exec_time / NULLIF(sum(total_exec_time) OVER (), 0))::numeric, 2) AS pct_total_time,
    calls,
    round(mean_exec_time::numeric, 2) AS avg_ms,
    round(max_exec_time::numeric, 2)  AS max_ms,
    shared_blks_read,                 -- 物理磁盘读页数（高则说明索引失效或 Buffer 不足）
    left(query, 140) AS sql_digest
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;

-- 2. MySQL 8 (performance_schema)：按总延迟占比排查高频“伪快 SQL”
SELECT
    SCHEMA_NAME,
    COUNT_STAR AS exec_count,
    ROUND(SUM_TIMER_WAIT / 1e9, 2) AS total_ms,
    ROUND(AVG_TIMER_WAIT / 1e9, 2) AS avg_ms,
    SUM_ROWS_EXAMINED AS total_rows_scanned,
    SUM_NO_INDEX_USED AS no_index_count,
    LEFT(DIGEST_TEXT, 140) AS sql_digest
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = 'order_db'
ORDER BY SUM_TIMER_WAIT DESC
LIMIT 10;`
            },
            {
              type: 'lab-link',
              labId: 'btree-explain',
              title: '打开交互实验室：B+树索引与 EXPLAIN 路径分析',
              desc: '将上面从 pg_stat_statements / performance_schema 揪出的高频全表扫描 SQL，放进索引与执行计划实验室演练覆盖索引与最左前缀治理。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试/生产深度追问：MySQL 8.0 已经支持 `ALGORITHM=INSTANT` 瞬间加列，为什么还需要 Expand & Contract 四阶段演进？',
                  a: '`ALGORITHM=INSTANT` 解决的是**数据库物理改表锁表时间长**的问题，但完全解决不了**应用多版本兼容与安全回滚**问题！例如：删除旧列、重命名列、拆列、改数据类型或增加 `NOT NULL` 约束时，哪怕数据库 1 毫秒改完，K8s 滚动发布中还没下线的旧版 Java Pod 依然在读写旧列名，立刻全线报错！Expand & Contract 是软件工程层面的向前/向后兼容发布协议，与数据库层的 Online DDL（`INSTANT`/`gh-ost`/`CONCURRENTLY`）是互补而非替代关系。'
                },
                {
                  q: '如果我们在 Grafana 看到 `hikaricp_connections_usage_seconds` P99 突然从 15ms 暴涨到 1,200ms，而同时 `jdbc.query` Span 耗时仍只有 4ms，应该立刻查什么？',
                  a: '这是最清晰的“连接被借出但没用来跑 SQL”的铁证！按概率从高到低立刻排查三件事：① 最近上线代码是否在 `@Transactional` 方法内新增了外部 HTTP / gRPC / Redis 慢调用或文件上传；② `spring.jpa.open-in-view` 是否误开启，导致 Controller 渲染/外部调用拖住数据库连接；③ 是否存在 JVM 长时间 STW GC 停顿或死锁线程在归还连接前被阻塞。结合开启 `leak-detection-threshold` 与 OpenTelemetry Trace 即可 5 分钟精准定位到具体代码行！'
                }
              ]
            }
          ]
        }
      ]
    }
  ],

  // ===========================================================================
  // EXERCISES: 16 Deep Production Questions (4 per Chapter, Mixed Types)
  // ===========================================================================
  exercises: [
    // --- Chapter 29: jdbc-hikaricp-orm (ex-m8-01 .. ex-m8-04) ---
    {
      id: 'ex-m8-01',
      chapterId: 'jdbc-hikaricp-orm',
      type: 'single',
      difficulty: '中级',
      tags: ['HikariCP', '连接池公式', '锁竞争'],
      source: 'HikariCP Pool Sizing Wiki + 生产调优',
      question: '一台 **8 vCPU + NVMe SSD** 的 MySQL 8.0 主库承载核心交易流量。压测期间研发发现偶发 `Connection is not available`，于是将 4 个微服务 Pod 的 HikariCP `maximum-pool-size` 从 10 盲目上调至 60（总连接 240），结果压测总 TPS 反而暴跌 45%，P99 RT 从 30ms 恶化到 1.8s。其最根本的底层原因是？',
      options: [
        'HikariCP 内部 `ConcurrentBag` 在连接数超过 50 后会自动降级为全局悲观锁，导致 JVM 侧排队变慢',
        '单台 8 核 SSD 数据库的最优并发活跃连接数仅约 `(8×2)+1 ≈ 17`，240 个并发连接冲入数据库导致严重的 OS 上下文切换风暴与 InnoDB 内部锁争抢，触发 USL 性能倒退',
        'MySQL 默认 `max_connections` 为 151，因此第 152~240 条连接被自动转为短连接频繁握手',
        'SSD 磁盘不支持并发 I/O，连接数超过 16 会强制串行化读写'
      ],
      answer: 1,
      hint: '回顾 HikariCP/PostgreSQL 官方连接池 sizing 公式 `(core_count * 2) + effective_spindle_count` 以及排队应该发生在应用侧还是数据库内部。',
      explanation: '数据库 CPU 同一时刻只能并行执行与核心数相当的线程。根据 `(core_count * 2) + effective_spindle_count`，8 核 SSD 实例的最优并发活跃连接大约在 16~24 左右。将大量连接放进数据库会导致剧烈的内核线程上下文切换、CPU 缓存失效以及 InnoDB 内部 `trx_sys`/`lock_sys`/Buffer Pool 锁竞争急剧恶化，整体吞吐量不升反降。正确做法是控制总活跃连接数，先排查慢 SQL 与长事务（缩短连接持有时间），必要时在应用侧轻量排队或限流。'
    },
    {
      id: 'ex-m8-02',
      chapterId: 'jdbc-hikaricp-orm',
      type: 'code',
      difficulty: '中级',
      tags: ['JDBC 批处理', 'MySQL Connector/J', '性能优化'],
      source: '《高性能MySQL》+ MySQL JDBC 实战',
      question: '下方代码使用 `JdbcTemplate.batchUpdate()` 批量插入 10,000 条订单明细，但实测耗时仍高达 3.2 秒。排查发现 MySQL 驱动默认逐条发送了 10,000 次网络往返。请填写需要在 **MySQL JDBC URL** 中追加的关键参数（格式 `key=value`），使驱动自动将其重写为多值批量 `INSERT` 实现 10 倍以上加速：',
      code: `// 当前低效的 JDBC URL（缺少批处理重写参数）
spring.datasource.url=jdbc:mysql://db-prod:3306/order_db?useUnicode=true&characterEncoding=utf8&_________

// Java 批写入代码
jdbcTemplate.batchUpdate(
    "INSERT INTO order_item(order_id, sku_id, qty) VALUES (?, ?, ?)",
    items, 1000,
    (ps, item) -> { ps.setLong(1, item.orderId()); ps.setLong(2, item.skuId()); ps.setInt(3, item.qty()); }
);`,
      codeLang: 'java',
      placeholder: '例如：rewriteBatchedStatements=true',
      acceptedAnswers: [
        'rewriteBatchedStatements=true',
        '&rewriteBatchedStatements=true'
      ],
      solutionCode: `spring.datasource.url=jdbc:mysql://db-prod:3306/order_db?useUnicode=true&characterEncoding=utf8&rewriteBatchedStatements=true&cachePrepStmts=true&prepStmtCacheSize=250&prepStmtCacheSqlLimit=2048`,
      hint: '该 MySQL Connector/J 参数字面含义为“重写批量语句”。',
      explanation: 'MySQL Connector/J 默认情况下即使调用了 JDBC `executeBatch()`，仍会按条串行发送 N 次网络包。追加 `rewriteBatchedStatements=true` 后，驱动会将同批 `INSERT` 重写合并为 `INSERT INTO order_item(...) VALUES (...),(...),...`，将 10,000 次 RTT 压缩至 10 次（每批 1000 条），吞吐量通常提升 10~30 倍。（PostgreSQL 对应参数为 `reWriteBatchedInserts=true`。）'
    },
    {
      id: 'ex-m8-03',
      chapterId: 'jdbc-hikaricp-orm',
      type: 'multi',
      difficulty: '高级',
      tags: ['MyBatis', 'JPA', 'N+1', 'OSIV'],
      source: '《Spring Boot 4 Docs》+ 企业代码审计规范',
      question: '关于企业生产环境中 MyBatis 与 Spring Data JPA / Hibernate 的底层机制与避坑规范，以下哪些说法是**正确**的？（多选）',
      options: [
        'MyBatis 中 `${}` 会在进入 JDBC 前执行纯字符串拼接，存在 SQL 注入风险；动态 `ORDER BY` 列名必须通过 Java 枚举或白名单映射后再拼接',
        '分布式微服务中应禁止开启 MyBatis 二级缓存，否则既存在多节点 JVM 内存不一致，也存在跨 Namespace `JOIN` 更新表 B 不失效表 A 缓存的致命脏读',
        'JPA 中对 `@OneToMany` 集合使用 `JOIN FETCH` 并同时传入 `Pageable` 分页参数时，Hibernate 会自动生成最优 `LIMIT/OFFSET` 子查询，不会产生内存风险',
        'Spring Boot 默认开启 `spring.jpa.open-in-view=true`，会让 `EntityManager` 与数据库连接横跨整个 HTTP 请求与外部 RPC 调用周期，高并发下极易耗尽连接池',
        'JPA 实体使用 MySQL `GenerationType.IDENTITY` 自增主键时，Hibernate 会静默禁用该实体的 JDBC Batch 批量插入优化'
      ],
      answer: [0, 1, 3, 4],
      hint: '仔细甄别选项 C：一对多 `JOIN` 会造成行数膨胀，SQL 的 `LIMIT 10` 截断的是明细行而非订单主表，Hibernate 为了保证聚合根完整只能怎么处理？',
      explanation: 'A、B、D、E 全部正确！选项 C 是 JPA 生产中最隐蔽的 OOM 杀手：对一对多集合使用 `JOIN FETCH` 叠加 `Pageable` 时，数据库无法按主表条数直接 `LIMIT`，Hibernate 只能去掉 SQL 里的 `LIMIT` 把**满足条件的全部数据拉入 JVM 堆内存中进行内存分页**（日志警告 `HHH90003004`），大表直接 OOM！正确做法是改用“两步法（先分页查 ID，再 `IN (:ids)` + `JOIN FETCH`）”或 `@BatchSize` / DTO 投影。'
    },
    {
      id: 'ex-m8-04',
      chapterId: 'jdbc-hikaricp-orm',
      type: 'scenario',
      difficulty: '高级',
      tags: ['JPA N+1', 'OSIV', 'HikariCP 排障'],
      source: '电商核心接口生产故障复盘',
      question: '【生产故障演练】某订单列表查询接口（Spring Data JPA，每页 50 条）上线后，在仅 150 QPS 流量下就频繁报 `HikariPool - Connection is not available`，但监控显示 MySQL 主库 CPU 仅 14%。抓包与慢日志发现：① 每次翻页请求打出 51 条 SQL（1 条查订单 + 50 条按订单查明细）；② Controller 在拿到 `Page<OrderEntity>` 后先同步调用耗时 350ms 的物流跟踪 HTTP 接口，最后在 Jackson 序列化 JSON 时触发了 `order.getItems()` 懒加载。请勾选正确的根因分析与有效根治方案：',
      checklist: [
        { text: '关闭 `spring.jpa.open-in-view=false`，阻断 `EntityManager` 在 Controller 的 350ms HTTP 物流调用及 JSON 序列化期间占用数据库连接', isKey: true },
        { text: '将所有关联默认设为 `LAZY`，并在 `@Transactional(readOnly = true)` 的 Service 内采用“两步法分页（先分页查 ID，再 `@EntityGraph`/`JOIN FETCH`）”或 `@BatchSize(size=50)` 根治 51 条 N+1 查询', isKey: true },
        { text: '在 Service 事务内将查询结果转换为不可变 DTO（`record`）后再返回 Controller，彻底解耦持久化上下文与外部 HTTP 编排', isKey: true },
        { text: '将 HikariCP `maximum-pool-size` 从 16 调大到 300 并将 `connection-timeout` 延长至 60 秒，先扛住 350ms 占用', isKey: false },
        { text: '保留 `open-in-view=true` 并开启 Hibernate 二级缓存与 MyBatis 一级缓存，让序列化懒加载直接命中内存', isKey: false }
      ],
      hint: '连接池耗尽但 DB CPU 极低，是典型的“连接被长时间闲置占用（OSIV + HTTP）”叠加“N+1 高频往返”复合病灶。',
      explanation: '正确措施为前 3 项：① 关闭 OSIV 彻底杜绝 Controller 阶段的 350ms HTTP 调用与序列化期间占连；② 用两步法分页 / `@BatchSize` / DTO 投影将 51 条 SQL 压缩为 2 条；③ 在只读事务内装配完 DTO 再执行外部物流 HTTP 聚合。盲目将连接池拉大到 300 与延长超时（项 4）只会加速打垮数据库与拖死 Tomcat 线程；保留 OSIV 与滥用二级缓存（项 5）更是治标不治本且引入跨节点脏读。'
    },

    // --- Chapter 30: spring-transactional-pitfalls (ex-m8-05 .. ex-m8-08) ---
    {
      id: 'ex-m8-05',
      chapterId: 'spring-transactional-pitfalls',
      type: 'single',
      difficulty: '中级',
      tags: ['@Transactional', '同类自调用', '受检异常'],
      source: '《Spring Framework 7 Docs》+ 面试高频源码题',
      question: '阅读下方 Spring Boot Service 代码。当 Controller 调用 `orderService.placeOrder(req)` 且 `writeInvoiceFile()` 抛出受检异常 `IOException` 时，数据库中 `orders` 表与 `stock` 表最终的状态是？',
      code: `@Service
@RequiredArgsConstructor
public class OrderService {
    private final OrderMapper orderMapper;
    private final StockMapper stockMapper;

    public void placeOrder(OrderReq req) throws IOException {
        this.saveAndDeduct(req); // 同类内部调用
    }

    @Transactional // 未指定 rollbackFor
    public void saveAndDeduct(OrderReq req) throws IOException {
        orderMapper.insert(req.toOrder());
        stockMapper.deduct(req.skuId(), req.qty());
        writeInvoiceFile(req); // 此处抛出 java.io.IOException！
    }
}`,
      codeLang: 'java',
      options: [
        '`orders` 插入回滚、`stock` 扣减回滚，两张表数据完全一致',
        '`orders` 已插入提交、`stock` 已扣减提交——事务根本未开启（同类自调用绕过代理），且即便通过代理调用，默认 `@Transactional` 遇到受检异常 `IOException` 也不会回滚！',
        '`orders` 已提交但 `stock` 回滚，因为异常发生在 `stockMapper.deduct()` 之后',
        'Spring 启动阶段会直接报错 `BeanCreationException`，拒绝启动应用'
      ],
      answer: 1,
      hint: '注意代码里同时踩中了“坑 1（同类自调用）”和“坑 2（受检异常默认不回滚）”双重陷阱！',
      explanation: '这段代码精准踩中了双重坑：① `placeOrder()` 直接通过 `this.saveAndDeduct()` 调用同类方法，完全绕过了 Spring CGLIB 代理与 `TransactionInterceptor`，两条 SQL 各自走默认 `autoCommit=true` 立即提交；② 退一步讲，哪怕外部直接调用 `saveAndDeduct()` 经过了代理，由于 `@Transactional` 未显式声明 `rollbackFor = Exception.class`，而 `IOException` 是受检异常（非 `RuntimeException`/`Error`），Spring 依然会静默提交事务！'
    },
    {
      id: 'ex-m8-06',
      chapterId: 'spring-transactional-pitfalls',
      type: 'code',
      difficulty: '中级',
      tags: ['@Transactional', 'rollbackFor', '受检异常'],
      source: 'Spring 事务源码与企业编码规范',
      question: '请填写下方 `@Transactional` 括号内的精确属性配置，确保当方法抛出自定义受检异常 `PaymentGatewayCheckedException`（直接继承 `java.lang.Exception`）或任意运行时异常时，Spring 都会自动回滚事务：',
      code: `@Transactional(______________________________)
public void settleAccount(Long orderId) throws PaymentGatewayCheckedException {
    ledgerMapper.debit(orderId);
    verifySettlementRule(orderId); // 可能抛出 PaymentGatewayCheckedException
}`,
      codeLang: 'java',
      placeholder: '请输入 @Transactional 注解参数，如 rollbackFor = ...',
      acceptedAnswers: [
        'rollbackFor = Exception.class',
        'rollbackFor=Exception.class',
        'rollbackFor = Throwable.class',
        'rollbackFor=Throwable.class',
        'rollbackFor = {Exception.class}',
        'rollbackFor = PaymentGatewayCheckedException.class'
      ],
      solutionCode: `@Transactional(rollbackFor = Exception.class)
public void settleAccount(Long orderId) throws PaymentGatewayCheckedException {
    ledgerMapper.debit(orderId);
    verifySettlementRule(orderId);
}`,
      hint: 'Spring `@Transactional` 用于覆盖默认只回滚 `RuntimeException` 策略的属性名是什么？',
      explanation: 'Spring `DefaultTransactionAttribute.rollbackOn(Throwable)` 默认仅对 `RuntimeException` 和 `Error` 返回 `true`。企业开发规范要求统一显式声明 `@Transactional(rollbackFor = Exception.class)`（或 `Throwable.class`），从源头杜绝受检异常导致事务静默提交。'
    },
    {
      id: 'ex-m8-07',
      chapterId: 'spring-transactional-pitfalls',
      type: 'multi',
      difficulty: '专家',
      tags: ['REQUIRES_NEW', '连接池自死锁', 'UnexpectedRollbackException', 'ThreadLocal'],
      source: 'Spring Framework 7 `TransactionAspectSupport` 源码分析',
      question: '深入分析 Spring 事务传播机制与源码实现，下列关于 `REQUIRES_NEW`、`REQUIRED`、`NESTED` 及 `AFTER_COMMIT` 的论断中，哪些是**完全正确**的？（多选）',
      options: [
        '外层 `REQUIRED` 事务调用同数据源的 `REQUIRES_NEW` 子事务时，外层连接仅从 `ThreadLocal` 挂起但**并未归还连接池**；当并发请求数 ≥ HikariCP `maximum-pool-size` 时必然触发连接池自死锁',
        '外层与内层均为 `REQUIRED` 时共享同一物理事务：若内层抛出 `RuntimeException` 经内层代理标红 `rollbackOnly=true`，即使外层 `try-catch` 吞掉异常，外层提交时仍会抛出 `UnexpectedRollbackException`',
        '在 `@Transactional` 方法中用 `CompletableFuture.runAsync()` 异步写库时，Spring 会自动通过 `InheritableThreadLocal` 将 JDBC 连接传递给子线程实现协同回滚',
        '在 `@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)` 监听方法中若需要再次执行数据库写入，必须标注 `@Transactional(propagation = Propagation.REQUIRES_NEW)` 才能确保新写入正常提交',
        '在 JDBC/MyBatis 场景下，`Propagation.NESTED` 复用同一条物理连接并通过 `Savepoint` 实现局部回滚，不会引发类似 `REQUIRES_NEW` 的双连接自死锁'
      ],
      answer: [0, 1, 3, 4],
      hint: '仔细检查选项 C：JDBC Connection 本身是否线程安全？Spring `TransactionSynchronizationManager` 用的是普通 `ThreadLocal` 还是 `InheritableThreadLocal`？',
      explanation: 'A、B、D、E 均精准命中 Spring 事务源码核心！选项 C 错误：`TransactionSynchronizationManager` 使用的是普通 `NamedThreadLocal`（刻意不用 `InheritableThreadLocal`），且 JDBC `Connection` 规范明确不是线程安全的，两个线程并发操作同一 Connection 会导致协议包错乱。因此子线程完全脱离父事务，无法协同回滚。'
    },
    {
      id: 'ex-m8-08',
      chapterId: 'spring-transactional-pitfalls',
      type: 'scenario',
      difficulty: '专家',
      tags: ['长事务 RPC', 'TransactionTemplate', 'afterCommit', '事务瘦身'],
      source: '大促支付核心链路 P0 故障演练',
      question: '【企业事故演练】大促零点，某核心下单接口的 `@Transactional` 方法内顺序执行：① 扣减本地余额；② 同步调用风控中心 HTTP 接口（峰值抖动达 4 秒）；③ 直接调用 `kafkaTemplate.send("order-paid", orderId)` 发消息；④ 更新订单状态。零点后 30 秒内全站连接池打满报 503，同时下游履约服务偶发“收到消息但查不到订单”甚至给已回滚的失败订单发了货！请勾选有效的架构重构治理项：',
      checklist: [
        { text: '移除编排方法上的 `@Transactional`，将风控中心 HTTP 调用彻底移出数据库事务之外，改用编程式 `TransactionTemplate` 仅包裹毫秒级纯本地 DB 写入', isKey: true },
        { text: '采用“中间状态（`RISK_CHECKING`）+ 状态机 CAS”拆分为前置极短事务、外部风控 RPC、后置终态短事务，消除长达 4 秒的连接与行锁占用', isKey: true },
        { text: '禁止在事务提交前直发 Kafka：改为同事务写入 `outbox_event` 表由 Debezium CDC 投递（核心零丢消息），或非核心事件通过 `TransactionSynchronization.afterCommit()` 发送', isKey: true },
        { text: '保持方法级 `@Transactional` 不变，仅把 `kafkaTemplate.send()` 放到 `@Async` 线程池里异步执行，即可避免回滚产生幽灵消息', isKey: false },
        { text: '将 HikariCP `connection-timeout` 调大到 120 秒、InnoDB `innodb_lock_wait_timeout` 调大到 120 秒以容忍风控 4 秒抖动', isKey: false }
      ],
      hint: '拆解两个独立病根：① 长事务包裹 4s HTTP 耗尽连接与行锁；② 事务未提交就发 MQ 引发可见性竞态与回滚幽灵消息。',
      explanation: '前 3 项构成完整的生产级根治方案：通过 `TransactionTemplate` + 状态机把 4 秒 HTTP I/O 彻底移出事务，释放连接池与行锁压力；通过 Transactional Outbox + CDC（或 `afterCommit`）确保消息绝不在提交前发出、绝不随回滚泄露。项 4 极其危险：在事务提交前丢给 `@Async` 线程发消息，异步线程照样可能在 `COMMIT` 前或回滚前把消息发出去；项 5 拉长超时只会让雪崩阻塞持续更久。'
    },

    // --- Chapter 31: distributed-transactions-outbox (ex-m8-09 .. ex-m8-12) ---
    {
      id: 'ex-m8-09',
      chapterId: 'distributed-transactions-outbox',
      type: 'single',
      difficulty: '高级',
      tags: ['2PC/XA', 'Transactional Outbox', '分布式事务'],
      source: '《微服务架构设计模式》Ch.3-Ch.4 + 《DDIA》Ch.9',
      question: '在高并发互联网微服务架构中，为什么普遍采用 **Transactional Outbox + CDC** 替代传统的 **2PC / XA 分布式事务**？以下解释最全面且精准的是？',
      options: [
        '2PC/XA 不支持关系型数据库 MySQL 和 PostgreSQL，只支持古老的 Oracle 数据库',
        '2PC/XA 属于同步阻塞协议，协调者宕机会导致参与者长期卡在 `PREPARED` 态死持行锁、跨网锁周期拉长导致 TPS 暴跌，且无法涵盖 Kafka/Redis/第三方 HTTP 等非 XA 资源；而 Outbox 将跨系统双写收敛为单库本地 ACID 原子写',
        'Transactional Outbox 可以提供跨多个微服务的全局线性强一致性（Linearizability），隔离级别高于 2PC',
        '使用 Debezium CDC 读取 Outbox 表可以保证 Kafka 下游天然做到“精确一次投递”，下游消费者无需做任何幂等设计'
      ],
      answer: 1,
      hint: '从 2PC 的阻塞性、锁时长、异构资源局限，以及 Outbox 的单库本地 ACID + 最终一致本质入手判断。',
      explanation: '选项 B 准确概括了架构选型的底层本质。纠偏其余干扰项：MySQL/PG 均支持 XA（排除 A）；Outbox + CDC 提供的是**最终一致性**而非跨服务线性强一致（排除 C）；Debezium + Kafka 在网络重试和位移提交崩溃场景下提供的是 **At-Least-Once（至少一次）**，因此下游消费者**必须**结合 `processed_events` 唯一表实现幂等消费（排除 D）。'
    },
    {
      id: 'ex-m8-10',
      chapterId: 'distributed-transactions-outbox',
      type: 'multi',
      difficulty: '专家',
      tags: ['TCC', '空回滚', '防悬挂', '幂等'],
      source: '金融核心清结算 TCC 实战',
      question: '在金融资金扣减的 **TCC（Try-Confirm-Cancel）** 落地实现中，针对网络超时、重试与乱序引发的“异常三态（幂等、空回滚、防悬挂）”，以下基于本地 `tcc_fence_log(xid, branch_id, status)` 控制表的处理逻辑哪些是**正确**的？（多选）',
      options: [
        '**空回滚**：当 `Cancel` 到达但控制表中查不到对应 `(xid, branch_id)` 的 `TRIED` 记录时，不修改资金余额，向控制表插入状态为 `SUSPENDED/CANCELED` 的占位记录并返回回滚成功',
        '**防悬挂**：当因网络拥堵迟到的 `Try` 请求到达并尝试插入 `TRIED` 记录时，发现控制表已存在 `SUSPENDED/CANCELED` 记录，必须立即拒绝执行冻结，防止资金永久悬挂',
        '**幂等控制**：当 `Confirm` 收到重试请求时，悲观锁查控制表发现状态已是 `COMMITTED`，直接返回成功，绝不重复扣减冻结余额',
        '**空回滚**：当 `Cancel` 查不到 `Try` 记录时，必须直接抛出异常要求协调者持续重试，直到迟到的 `Try` 到达完成冻结后再回滚',
        '`tcc_fence_log` 表必须与账户资金表位于**同一个物理数据库**，以便依靠本地 ACID 事务保证状态更新与余额变更原子生效'
      ],
      answer: [0, 1, 2, 4],
      hint: '思考选项 D：如果 `Try` 压根因为网络丢包或服务重启永远不会到达，`Cancel` 一直报错重试会发生什么？',
      explanation: 'A、B、C、E 是金融级 TCC 防御三态的标准架构规范（也是 Seata TCC Fence 的核心原理）。选项 D 错误：如果 `Try` 请求在发往参与者的半路上彻底丢包，它永远不会到达！若 `Cancel` 一直报错等待，整个全局事务将陷入死循环重试。因此必须立刻执行“空回滚 + 写入 `SUSPENDED` 占位记录”，既让全局回滚闭环，又为万一迟到的 `Try` 筑好“防悬挂”屏障。'
    },
    {
      id: 'ex-m8-11',
      chapterId: 'distributed-transactions-outbox',
      type: 'code',
      difficulty: '高级',
      tags: ['幂等消费', 'Outbox', 'PostgreSQL'],
      source: '《微服务架构设计模式》Ch.3 Idempotent Consumer',
      question: '在 PostgreSQL 下游库存服务中消费 Kafka Outbox 事件时，需要在与扣减库存同一个本地 ACID 事务内插入幂等表 `processed_events(event_id UUID PRIMARY KEY)`。如果使用普通 `INSERT` 遇到重复消息会抛出异常并中止当前 PostgreSQL 事务块！请补全下方的 PostgreSQL SQL 冲突子句，使其在 `event_id` 重复时不抛错且返回影响行数 `0`：',
      code: `INSERT INTO processed_events (event_id, consumer_group)
VALUES (:eventId, 'inventory-group')
_______________________________;`,
      codeLang: 'sql',
      placeholder: '请输入 PostgreSQL 冲突忽略子句，如 ON CONFLICT ...',
      acceptedAnswers: [
        'ON CONFLICT (event_id) DO NOTHING',
        'ON CONFLICT DO NOTHING',
        'on conflict (event_id) do nothing',
        'on conflict do nothing'
      ],
      solutionCode: `INSERT INTO processed_events (event_id, consumer_group)
VALUES (:eventId, 'inventory-group')
ON CONFLICT (event_id) DO NOTHING;`,
      hint: 'PostgreSQL 用来处理唯一键冲突并静默忽略的标准 UPSERT 语法是 `ON CONFLICT ... DO NOTHING`。',
      explanation: 'PostgreSQL 的一个关键特性是：**事务块内任何一条 SQL 报错（包括唯一键冲突异常），都会让整个当前事务进入 `ABORTED` 态，后续 SQL 无法继续执行（除非预先建了 Savepoint）**。使用 `ON CONFLICT (event_id) DO NOTHING` 可以在原子抢占唯一锁的同时避免触发事务报错：首次插入返回 `1` 继续扣库存；重复事件返回 `0` 直接幂等跳过并提交 Offset！（MySQL 对应写法为 `INSERT IGNORE INTO ...`。）'
    },
    {
      id: 'ex-m8-12',
      chapterId: 'distributed-transactions-outbox',
      type: 'scenario',
      difficulty: '专家',
      tags: ['Outbox + CDC', 'Saga 语义锁', '保序与幂等'],
      source: '大型电商订单-库存-支付跨服务架构设计',
      question: '【架构设计演练】你需要设计一个高并发跨服务电商链路：订单服务创建订单 → 库存服务预留库存 → 支付服务扣款 → 订单确认并发放积分。要求峰值 5,000 TPS、绝不丢失已支付订单的事件、同一订单状态变更严格保序，且防止“审批中订单被并发误修改”。请勾选合理的生产级架构设计：',
      checklist: [
        { text: '订单服务在同一本地 ACID 事务内同时写入 `orders` 表和 `outbox_event` 表，通过 Debezium 消费 Binlog/WAL 路由至 Kafka，彻底消灭双写不一致', isKey: true },
        { text: 'Debezium Outbox Router 必须指定 `aggregate_id`（即 `order_id`）作为 Kafka Partition Key，确保同一订单的 `Created -> Paid -> Cancelled` 事件落入同一分区严格保序', isKey: true },
        { text: '所有下游消费者（库存、积分）都在本地业务事务内原子维护 `processed_events` 去重表，将 At-Least-Once 投递提升为业务层 Effectively-Once', isKey: true },
        { text: '在 Saga 长流程中为订单引入语义锁状态（如 `APPROVAL_PENDING`），拒绝并发修改/重复支付，并以“支付扣款”作为枢轴事务（Pivot），其后“发积分”设计为可重试事务', isKey: true },
        { text: '为保证强一致，在订单、库存、支付库和 Kafka 之间启用 JTA/XA 全局两阶段提交协议', isKey: false }
      ],
      hint: 'Kafka 不支持 XA 且 5,000 TPS 下 XA 会严重阻塞；结合 Outbox 保序、幂等消费和 Saga 语义锁四件套评估。',
      explanation: '前 4 项共同构成了大厂高并发微服务最终一致性标杆架构：Outbox + CDC 保证上游零丢事件；`order_id` 分区键保证单聚合根因果保序；下游 `processed_events` 同事务去重保证精确一次业务效果；Saga 语义锁 + 枢轴/可重试划分解决无全局隔离性问题。项 5 错误：Kafka 根本不支持跨库 JTA/XA，且 5,000 TPS 下 XA 阻塞锁会直接打崩数据库。'
    },

    // --- Chapter 32: cdc-observability-migrations (ex-m8-13 .. ex-m8-16) ---
    {
      id: 'ex-m8-13',
      chapterId: 'cdc-observability-migrations',
      type: 'single',
      difficulty: '高级',
      tags: ['Debezium', 'PostgreSQL WAL', 'Replication Slot'],
      source: '《DDIA》Ch.11 + PostgreSQL CDC 生产故障复盘',
      question: '生产环境使用 Debezium 通过 `pgoutput` 监听 PostgreSQL 16 主库的 `outbox_event` 表。某晚 Kafka Connect 集群意外宕机 14 小时且告警漏配，数据库也没有配置 `max_slot_wal_keep_size`。请问这 14 小时内对 PostgreSQL 主库最致命的后果是？',
      options: [
        'PostgreSQL 发现 Debezium 断连 5 分钟后会自动删除该逻辑复制槽，主库不受任何影响',
        '由于不活跃的 Logical Replication Slot 会阻止主库回收尚未确认的 WAL 日志段，`pg_wal` 目录将持续暴涨直至撑爆磁盘 100%，直接导致主库宕机不可用！',
        '所有向 `outbox_event` 表执行的 `INSERT` 语句都会被阻塞，直到 Debezium 恢复重连',
        'PostgreSQL 自动将 `wal_level` 降级为 `replica`，导致数据损坏'
      ],
      answer: 1,
      hint: '回想逻辑复制槽（Logical Replication Slot）为了保证消费者重启不丢变更，对主库 `pg_wal` 回收机制做了什么硬性约束。',
      explanation: '这是 PostgreSQL CDC 生产中排名第一的致命事故！Logical Replication Slot 承诺只要消费者没确认，主库就绝不清理从 `restart_lsn` 往后的 WAL 日志文件。若消费者长时间宕机（或监听极低频表却没配 `heartbeat.interval.ms` 推动位点），哪怕业务写入的是别的表，所有 WAL 文件也都会积压在 `pg_wal` 中直到磁盘写满触发主库崩溃。必须配置 `max_slot_wal_keep_size` + 心跳表 + 复制槽延迟告警！'
    },
    {
      id: 'ex-m8-14',
      chapterId: 'cdc-observability-migrations',
      type: 'code',
      difficulty: '高级',
      tags: ['PostgreSQL', '零停机 DDL', 'Flyway'],
      source: '《Refactoring Databases》+ PostgreSQL 生产运维',
      question: '你需要在 Flyway 迁移脚本中为线上 5,000 万行的 PostgreSQL `orders` 表新增一个联合索引，且要求**建索引全程绝不阻塞业务的 `INSERT / UPDATE / DELETE` 写入**。请填写下方 DDL 缺失的 PostgreSQL 关键修饰词（提示：同时别忘在脚本顶部加 `-- flyway:executeInTransaction=false`）：',
      code: `-- flyway:executeInTransaction=false
CREATE INDEX ______________ idx_orders_user_status
    ON orders (user_id, status);`,
      codeLang: 'sql',
      placeholder: '请输入 PostgreSQL 非阻塞建索引关键字',
      acceptedAnswers: [
        'CONCURRENTLY',
        'concurrently',
        'CONCURRENTLY IF NOT EXISTS',
        'concurrently if not exists'
      ],
      solutionCode: `-- flyway:executeInTransaction=false
SET lock_timeout = '3s';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_user_status
    ON orders (user_id, status);`,
      hint: 'PostgreSQL 提供了“并发”创建索引的关键字，避免获取阻塞写入的 `SHARE` 锁。',
      explanation: 'PostgreSQL 普通的 `CREATE INDEX` 会持有 `SHARE` 锁，虽允许 `SELECT`，但会**彻底阻塞全表的所有 `INSERT/UPDATE/DELETE` 写入**直至建索引完成（大表可能耗时数十分钟）！加上 `CONCURRENTLY` 后，PG 仅持有 `SHARE UPDATE EXCLUSIVE` 锁，允许在线并发读写；且因其不能运行在事务块内，在 Flyway 中必须配合 `-- flyway:executeInTransaction=false`（或在 Liquibase 中设 `runInTransaction="false"`）。'
    },
    {
      id: 'ex-m8-15',
      chapterId: 'cdc-observability-migrations',
      type: 'multi',
      difficulty: '高级',
      tags: ['Expand & Contract', 'OpenTelemetry', 'HikariCP 指标'],
      source: '《Spring Boot 4 Docs》Observability + 零停机变更规范',
      question: '关于 K8s 滚动更新下的零停机 Schema 演进与 Spring Boot 4 全链路数据层可观测性，以下哪些实践是**正确且推荐**的？（多选）',
      options: [
        '将 `amount` 列演进为 `amount_cents` 时，应走 Expand（加新可空列）→ Dual-Write & 限流回填 → Switch Read → Contract（独立迭代删旧列）四阶段，保障旧版 Pod 兼容与随时一键回滚',
        'PostgreSQL 为存量大表新增 `NOT NULL` 约束时，应先 `ADD CONSTRAINT ... CHECK (col IS NOT NULL) NOT VALID`，再 `VALIDATE CONSTRAINT`，避免全表扫描期间持 `ACCESS EXCLUSIVE` 阻塞业务',
        '通过 OpenTelemetry + `datasource-micrometer` 将 `jdbc.connection`（连接获取）与 `jdbc.query`（SQL 执行）拆分为独立 Span，并监控 `hikaricp_connections_acquire_seconds` 与 `usage_seconds`，可秒级区分“SQL 慢”还是“连接池排队/长事务”',
        '开启 `sqlcommenter` 将 W3C `traceparent` 注入 SQL 注释，能够把 MySQL Slow Query Log / PG `pg_stat_activity` 与分布式链路 Trace 无缝打通',
        '只要 MySQL 8.0 支持在线 DDL，就可以直接在 K8s 滚动发布前执行 `ALTER TABLE orders RENAME COLUMN amount TO amount_cents`，不会影响正在处理的旧版 Pod 请求'
      ],
      answer: [0, 1, 2, 3],
      hint: '仔细思考选项 E：数据库本身改名再快，还没重启下线的旧版 Java Pod 发的 SQL 里写的还是老列名 `amount`，结果会怎样？',
      explanation: 'A、B、C、D 全部是云原生企业数据治理的标杆实践！选项 E 是极其典型的认知盲区：Online DDL 解决的是“改表不锁表”，但改名或删列破坏了**应用协议向后兼容性**，只要集群中还有旧版 Pod 在服役（或者新版本出 Bug 需要回滚），立刻会爆出大规模 `Unknown column` 生产事故。'
    },
    {
      id: 'ex-m8-16',
      chapterId: 'cdc-observability-migrations',
      type: 'scenario',
      difficulty: '专家',
      tags: ['PG 锁队列雪崩', 'lock_timeout', 'Flyway K8s', 'SQL 治理'],
      source: 'K8s 生产发版引发全站交易雪崩事故复盘',
      question: '【P0 事故复盘演练】某晚 20:00 滚动发布订单服务时，30 个新 Pod 同时启动并自动运行 Flyway，执行一条在 PostgreSQL 16 中原本仅需 1ms 的 `ALTER TABLE orders ADD COLUMN vip_level INT DEFAULT 0;`。但恰逢运营后台在主库跑一条耗时 35 秒的统计报表 `SELECT`，结果瞬间导致全站所有订单 `SELECT/INSERT` 全部卡死，`hikaricp_connections_pending` 飙升到 200，K8s 探针失败引发连锁重启！请勾选准确的根因判断与长期治本措施：',
      checklist: [
        { text: '根因是 PostgreSQL 锁队列放大：`ALTER TABLE` 申请 `ACCESS EXCLUSIVE` 锁被 35 秒报表 `SELECT` 阻塞进入等锁队列，进而堵塞了排在它后面的**所有**在线读写请求', isKey: true },
        { text: '所有 Flyway/Liquibase 迁移脚本强制首行设置 `SET lock_timeout = \'3s\';`，拿不到元数据锁立刻快速失败退出队列并自动重试，绝不阻塞在线流量', isKey: true },
        { text: '关闭业务 Pod 启动期自动跑 Flyway，改为通过 K8s PreSync Job 单实例串行执行迁移，成功后再滚动升级应用 Pod', isKey: true },
        { text: '将运营报表等重分析查询强制分流至只读从库，并为主库应用角色配置全局 `statement_timeout`（如 10 秒）熔断失控慢 SQL', isKey: true },
        { text: '将所有业务 Pod 的 HikariCP `maximum-pool-size` 扩大至 300 并将 K8s Liveness Probe 超时延长至 120 秒，等待 35 秒报表自然结束即可根治', isKey: false }
      ],
      hint: '抓住三大核心治理点：PostgreSQL `lock_timeout` 防锁队列阻塞、K8s 单实例 PreSync 迁移、主库分析隔离与 `statement_timeout`。',
      explanation: '前 4 项精准命中了 PostgreSQL 云原生发版雪崩的机理与全套防御体系：锁队列放大是 PG DDL 事故头号杀手，必须靠 `lock_timeout` 快速失败、主从读写隔离 + `statement_timeout` 兜底，以及 K8s PreSync Job 避免多 Pod 并发抢锁与探针风暴。项 5 治标不治本，放任 35 秒阻塞只会导致核心交易不可用 35 秒且更大连接池会加重主库雪崩恢复期冲击。'
    }
  ]
};
