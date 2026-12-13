// 18 Hands-On Enterprise Project Implementations for Java + Computer Networks + Multi-Model Databases
export default [
  // ==================== Module 01: Java Core & Modern LTS ====================
  {
    id: 'proj-m1-01',
    moduleId: 'mod1',
    chapterId: 'java-collections-internals',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3~4 小时',
    source: '手写核心集合与高并发缓存实战',
    title: '项目 01：从零手写线程安全、带 TTL 过期与 LRU 淘汰的高性能本地缓存引擎',
    techStack: ['Java 21/25', 'ConcurrentHashMap', 'ReentrantReadWriteLock', 'JUnit 5', 'JMH'],
    background: '企业生产中 Caffeine / Guava Cache 是本地缓存标配。要求你不依赖任何第三方缓存库，从零实现一个支持 **分段锁/无锁读、O(1) LRU 淘汰、惰性+定时双重 TTL 过期、防缓存击穿 `computeIfAbsent` 合并回源（Singleflight）** 的本地缓存引擎，并用 64 线程压测验证零死锁与高吞吐。',
    milestones: [
      '定义泛型接口 `LocalCache<K, V>`（支持 `get`、`put(k, v, ttlMs)`、`getOrLoad(k, loader, ttlMs)`、`invalidate` 与命中率统计 `CacheStats`）',
      '基于 16 个分片（Segment）+ 双向链表实现 O(1) LRU 淘汰，避免全局单锁成为并发瓶颈',
      '实现「惰性读取过期检查 + ScheduledExecutorService 后台随机采样清理」双机制，防止已过期冷 Key 导致内存泄漏',
      '实现 Singleflight 回源合并：同一热点 Key 失效时，100 个并发线程只触发 1 次数据库回源 `loader`，其余 99 个线程共享结果',
      '使用 `CompletableFuture` 编写 64 线程混合读写 + 淘汰 + 击穿压测用例，并输出与 `Collections.synchronizedMap(LinkedHashMap)` 的 QPS 对比报告'
    ],
    starterLang: 'java',
    starterCode: `import java.util.concurrent.*;
import java.util.function.Supplier;

public class MiniCaffeine<K, V> {
    private static final int SEGMENTS = 16;
    private final Segment<K, V>[] segments;

    @SuppressWarnings("unchecked")
    public MiniCaffeine(int maxCapacity) {
        int capPerSeg = Math.max(16, maxCapacity / SEGMENTS);
        this.segments = new Segment[SEGMENTS];
        for (int i = 0; i < SEGMENTS; i++) {
            segments[i] = new Segment<>(capPerSeg);
        }
        // TODO 1: 启动守护线程定时采样清理过期 Entry
    }

    private Segment<K, V> segmentFor(K key) {
        int h = key.hashCode();
        h ^= (h >>> 16); // 参考 HashMap 扰动函数
        return segments[h & (SEGMENTS - 1)];
    }

    public V getOrLoad(K key, Supplier<V> loader, long ttlMs) {
        // TODO 2: 先查 Segment LRU 缓存；未命中或已过期则通过 inFlight Future 合并并发回源
        throw new UnsupportedOperationException("请实现 getOrLoad 与 Singleflight");
    }

    static final class Segment<K, V> {
        // TODO 3: 实现双向链表 Node + HashMap + ReentrantLock 分段 LRU 淘汰与统计
        Segment(int capacity) {}
    }
}`,
    verificationCriteria: [
      '单元测试验证：插入超过 `maxCapacity` 条记录后，最久未访问的 Key 被精确淘汰，且内存占用恒定不增长',
      '并发击穿测试：用 `CountDownLatch` 让 100 线程同时调用 `getOrLoad("hot-sku", dbLoader, 5000)`，断言 `dbLoader` 的 `AtomicInteger` 执行次数严格等于 `1`',
      '性能达标：64 线程 90% 读 10% 写下，吞吐量比 `synchronized LinkedHashMap` 提升至少 5 倍'
    ],
    explanation: '真实企业本地缓存设计的核心矛盾在于「LRU 每次 `get` 都要修改链表指针，属于写操作」。工业级 Caffeine 通过 RingBuffer 异步记录读事件 + W-TinyLFU 提升命中率；本项目采用 16 分片 + `ConcurrentHashMap<K, CompletableFuture<V>>` 实现 Singleflight，能在几百行代码内彻底吃透分段锁、Hash 扰动、防击穿与内存回收的全部精髓。',
    solutionCode: `// 核心 Singleflight 防击穿实现参考（生产需注意 loader 异常时务必清理 inFlight）
private final ConcurrentHashMap<K, CompletableFuture<V>> inFlight = new ConcurrentHashMap<>();

public V getOrLoad(K key, Supplier<V> loader, long ttlMs) {
    V cached = segmentFor(key).getIfValid(key);
    if (cached != null) return cached;

    CompletableFuture<V> newFuture = new CompletableFuture<>();
    CompletableFuture<V> existing = inFlight.putIfAbsent(key, newFuture);
    if (existing != null) {
        return existing.join(); // 其余并发线程等待唯一回源结果
    }
    try {
        V loaded = loader.get();
        if (loaded != null) {
            segmentFor(key).put(key, loaded, System.currentTimeMillis() + ttlMs);
        }
        newFuture.complete(loaded);
        return loaded;
    } catch (Throwable ex) {
        newFuture.completeExceptionally(ex);
        throw ex;
    } finally {
        inFlight.remove(key, newFuture); // 无论成败必须移除，防止异常 Future 永久卡死
    }
}`
  },
  {
    id: 'proj-m1-02',
    moduleId: 'mod1',
    chapterId: 'java-modern-lts',
    type: 'project',
    difficulty: '中级',
    estimatedTime: '2~3 小时',
    source: 'Java 21/25 LTS 领域建模与虚拟线程实战',
    title: '项目 02：使用 Sealed Classes + Pattern Matching + Virtual Threads 构建订单履约状态机与并发网关聚合器',
    techStack: ['Java 21/25 LTS', 'Sealed Interfaces', 'Records', 'Virtual Threads', 'StructuredTaskScope'],
    background: '传统电商订单状态流转充斥着脆弱的 `if/else` 与字符串状态码，且详情页聚合（商品+库存+优惠券+物流）在平台线程池下极易线程耗尽。要求用现代 Java 特性实现**编译期完备校验的领域状态机**，并用虚拟线程实现超时熔断的并行聚合服务。',
    milestones: [
      '用 `sealed interface OrderState permits Created, Paid, Shipped, Cancelled, Refunded` 建模不可变状态与携带载荷（如 `Paid(String txId, Instant paidAt)`）',
      '用 `switch` 模式匹配 + `when` 守卫实现 `transition(OrderState current, OrderEvent event)`，确保非法状态流转在编译期或领域层严格拦截',
      '使用 `Executors.newVirtualThreadPerTaskExecutor()` 模拟同时发起 5,000 个慢 I/O（200ms 延迟）并发请求，对比固定 200 线程平台池的吞吐与内存差异',
      '故意在虚拟线程内引入 `synchronized` 块执行阻塞 I/O，并用 `-Djdk.tracePinnedThreads=full` 复现 Pinning（Java 21）与替换为 `ReentrantLock` 修复',
      '使用 `StructuredTaskScope.ShutdownOnFailure` 聚合 4 个下游服务，任一核心服务失败立即取消其余子任务并释放资源'
    ],
    starterLang: 'java',
    starterCode: `import java.time.Instant;

public sealed interface OrderState permits OrderState.Created, OrderState.Paid, OrderState.Shipped, OrderState.Cancelled {
    record Created(long orderId, long amountFen) implements OrderState {}
    record Paid(long orderId, String payTxId, Instant paidAt) implements OrderState {}
    record Shipped(long orderId, String trackingNo) implements OrderState {}
    record Cancelled(long orderId, String reason) implements OrderState {}

    // TODO 1: 定义 OrderEvent sealed interface (Pay, Ship, Cancel)
    // TODO 2: 实现 switch 表达式完备状态流转，不需要 default 分支！
    // TODO 3: 编写 5000 并发虚拟线程聚合压测与 ReentrantLock 替代 synchronized 防 Pinning
}`,
    verificationCriteria: [
      '新增一种 `OrderState` 子类后，不修改 `switch` 语句会直接触发 Java 编译错误（证明完备性检查生效）',
      '5,000 并发 200ms 模拟 I/O 请求在虚拟线程下总耗时 < 1.5 秒，堆外线程栈占用远低于平台线程池',
      '核心聚合任务中下游抛出异常时，其余正在等待的慢查询子任务在 50ms 内被中断取消'
    ],
    explanation: '代数数据类型（ADT = Sealed Interface + Record）让非法状态在类型系统中"无法被表达"，大幅降低线上状态错乱事故；而虚拟线程让后端彻底告别复杂的响应式回调地狱，用同步直白的代码获得百万级 I/O 并发能力。',
    solutionCode: `public static OrderState transition(OrderState state, OrderEvent event) {
    return switch (state) {
        case OrderState.Created c when event instanceof OrderEvent.Pay p ->
            new OrderState.Paid(c.orderId(), p.payTxId(), Instant.now());
        case OrderState.Created c when event instanceof OrderEvent.Cancel x ->
            new OrderState.Cancelled(c.orderId(), x.reason());
        case OrderState.Paid p when event instanceof OrderEvent.Ship s ->
            new OrderState.Shipped(p.orderId(), s.trackingNo());
        case OrderState.Paid p when event instanceof OrderEvent.Cancel x ->
            new OrderState.Cancelled(p.orderId(), "需先原路退款:" + x.reason());
        case OrderState.Shipped s ->
            throw new IllegalStateException("已发货订单不可直接流转: " + event);
        case OrderState.Cancelled c ->
            throw new IllegalStateException("已取消订单为终态: " + c.reason());
        default -> throw new IllegalStateException("非法状态迁移: " + state + " -> " + event);
    };
}`
  },

  // ==================== Module 02: JVM & Tuning ====================
  {
    id: 'proj-m2-01',
    moduleId: 'mod2',
    chapterId: 'jvm-prod-troubleshooting',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3~4 小时',
    source: '真实生产 JVM 故障复现与排障靶场',
    title: '项目 03：亲手搭建 JVM 4 大生产故障靶场并使用 Arthas / JFR / MAT 完成全链路根因定位',
    techStack: ['Java 21', 'Spring Boot', 'Arthas', 'JDK Flight Recorder (JFR)', 'Eclipse MAT', 'Docker'],
    background: '纸上看懂 GC 原理不等于凌晨 3 点能救活线上服务。要求你亲手编写一个包含 **4 类真实线上毒瘤接口** 的 Spring Boot 靶场应用，在限定 512MB 内存的 Docker 容器内逐一引爆故障，并输出完整的诊断报告与修复 PR。',
    milestones: [
      '编写毒瘤接口 `/bug/heap-leak`（静态 Map 缓存未限流 + `ThreadLocal` 未 `remove()`）与 `/bug/humongous-gc`（高频分配 4MB `byte[]` 触发 G1 Humongous 分配失败）',
      '编写毒瘤接口 `/bug/cpu-spin`（正则灾难性回溯或死循环）与 `/bug/direct-oom`（`ByteBuffer.allocateDirect` 堆外内存泄漏导致 K8s Exit 137）',
      '配置生产标准 JVM 参数：`-XX:MaxRAMPercentage=75.0 -XX:+HeapDumpOnOutOfMemoryError -XX:NativeMemoryTracking=summary -Xlog:gc*:file=/tmp/gc.log`',
      '使用 `jcmd <pid> JFR.start` 与 Arthas `thread -n 3` / `profiler start` 定位 `/bug/cpu-spin` 的精确代码行号',
      '导出 Heap Dump 用 Eclipse MAT 分析 Dominator Tree 找到 GC Roots 引用链，并对比修复前后的 GC 停顿 P99 与 RSS 内存曲线'
    ],
    starterLang: 'bash',
    starterCode: `# 1. 限制容器内存 512m 启动你的故障靶场（模拟真实 K8s Pod）
docker run --rm -m 512m --memory-swap 512m -p 8080:8080 \\
  -e JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70.0 -XX:+UseG1GC -XX:G1HeapRegionSize=4m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/tmp/heap.hprof -XX:NativeMemoryTracking=summary -Xlog:gc*:file=/tmp/gc.log:time,uptime,level,tags" \\
  jvm-lab-app:latest

# 2. TODO: 触发故障后执行排障四连击：
# jcmd 1 VM.native_memory summary
# jcmd 1 JFR.start name=cpu duration=30s filename=/tmp/cpu.jfr
# java -jar arthas-boot.jar  --> 执行 thread -n 3 / dashboard / memory` ,
    verificationCriteria: [
      '成功复现 `OutOfMemoryError: Java heap space` 与 `Direct buffer memory`，并抓到 `.hprof` 文件',
      '能在 MAT Dominator Tree 中截图标注出 Retained Heap 占比 > 80% 的罪魁祸首对象及其 GC Root',
      '对比 G1 Region=2m vs 8m 下分配 4MB 数组的 Full GC 次数，验证 Humongous (>50% Region) 机制'
    ],
    explanation: '容器环境下最隐蔽的故障是「堆内内存很健康，但 Pod 依然被 Linux OOMKiller 以 Exit Code 137 杀掉」——往往是因为直接内存、Metaspace、线程栈（线程数×1MB）或 JNI 堆外内存叠加超过了 cgroup limit。亲手做完这个靶场后，你会对 JVM 内存账本了如指掌。',
    solutionCode: `// 修复清单示例：
// 1. ThreadLocal 必须配对 try-finally remove()
try {
    RequestContextHolder.set(ctx);
    return handle(req);
} finally {
    RequestContextHolder.clear();
}
// 2. 大对象流式分块读写（如 EasyExcel 分批写 OutputStream），绝不在堆内一次性拼装 50MB byte[]
// 3. K8s 内存预留：Limit 2Gi 时，-XX:MaxRAMPercentage=65~70，为 Metaspace(256m) + DirectMemory(256m) + CodeCache + Thread Stacks 留出安全缓冲！`
  },
  {
    id: 'proj-m2-02',
    moduleId: 'mod2',
    chapterId: 'jvm-classloading',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3 小时',
    source: '类加载隔离与热插拔架构实战',
    title: '项目 04：实现企业级插件隔离热加载容器（自定义打破双亲委派 ClassLoader）',
    techStack: ['Java 21', 'URLClassLoader', 'SPI', 'ClassLoader Isolation'],
    background: '类似 Tomcat WebApp 隔离、Flink 插件与阿里 SOFAArk，当主程序依赖 `fastjson 2.x` 而外部计费插件依赖 `fastjson 1.x` 时，直接加载会导致 `NoSuchMethodError`。请实现一个可热卸载、依赖互不冲突的插件容器。',
    milestones: [
      '定义主框架公共接口模块 `plugin-api`（如 `PricingPlugin`）供主程序与所有插件共享',
      '编写 `PluginClassLoader extends URLClassLoader`，重写 `loadClass()` 实现「子优先加载（Child-First）」，但对 `java.*` 和 `com.demo.api.*` 委派父加载器',
      '打两个不同版本的插件 JAR（依赖不同版本工具类），同一 JVM 内并发调用并验证类隔离成功（两个同名类的 `Class` 对象 `!=`）',
      '实现插件热更新与卸载（丢弃 `PluginClassLoader` 引用 + `close()` + 触发 GC 验证 Metaspace 中旧类成功卸载，无 ClassLoader 泄漏！）'
    ],
    starterLang: 'java',
    starterCode: `import java.net.*;

public class PluginClassLoader extends URLClassLoader {
    public PluginClassLoader(URL[] urls, ClassLoader parent) {
        super(urls, parent);
    }

    @Override
    protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
        synchronized (getClassLoadingLock(name)) {
            Class<?> c = findLoadedClass(name);
            if (c != null) return c;
            // TODO: JDK 核心类与共享 API 走父委派；其余插件内部类优先调用 findClass(name) 加载！
            return super.loadClass(name, resolve);
        }
    }
}`,
    verificationCriteria: [
      '插件 A 与插件 B 各自加载同名但不同实现的工具类，输出结果互不干扰',
      '调用插件卸载后，通过 `-Xlog:class+unload` 日志确认旧插件类被成功卸载，反复热部署 50 次不发生 Metaspace OOM'
    ],
    explanation: 'ClassLoader 卸载的铁律是「三无条件」：该类所有实例已被回收、加载该类的 ClassLoader 已被回收、该类的 `java.lang.Class` 对象没有任何外部引用（小心 `ThreadLocal`、JDBC `DriverManager` 或静态缓存持有插件类引用导致永久泄漏！）。',
    solutionCode: `@Override
protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
    synchronized (getClassLoadingLock(name)) {
        Class<?> c = findLoadedClass(name);
        if (c == null) {
            if (name.startsWith("java.") || name.startsWith("javax.") || name.startsWith("com.demo.plugin.api.")) {
                c = getParent().loadClass(name);
            } else {
                try {
                    c = findClass(name); // Child-First 打破双亲委派
                } catch (ClassNotFoundException e) {
                    c = super.loadClass(name, false); // 兜底委派父加载器
                }
            }
        }
        if (resolve) resolveClass(c);
        return c;
    }
}`
  },

  // ==================== Module 03: Concurrency ====================
  {
    id: 'proj-m3-01',
    moduleId: 'mod3',
    chapterId: 'threadpool-async-loom',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3~4 小时',
    source: '生产级动态线程池与监控治理实战',
    title: '项目 05：手写企业级可动态调参、防静默丢任务且带 Micrometer 告警的线程池治理组件',
    techStack: ['Java 21', 'ThreadPoolExecutor', 'Micrometer', 'BlockingQueue', 'Spring Boot'],
    background: '大厂线上无数雪崩来自固定写死的线程池配置。要求你实现一个类似 DynamicTp / Hippo4j 的轻量级动态线程池治理框架：支持运行时不重启修改 `corePoolSize`/`maxPoolSize` 与**可动态调整容量的阻塞队列**，支持任务拒绝告警与父子线程链路追踪 `TraceId` 透传。',
    milestones: [
      '实现 `ResizableCapacityLinkedBlockingQueue`（支持运行时安全修改队列 `capacity`，解决 JDK 原生 `LinkedBlockingQueue` 容量为 `final` 的痛点）',
      '封装 `ManagedThreadPoolExecutor`，在 `setCorePoolSize` / `setMaximumPoolSize` 时正确处理顺序（调大先改 max 再改 core，调小先改 core 再改 max）',
      '编写上下文装饰器 `TaskDecorator` 自动捕获主线程 MDC `traceId`，在工作线程执行完后 `finally` 清理防止线程池污染',
      '自定义 `AlertingAbortPolicy`：触发拒绝策略时记录拒绝计数、异步推送告警并按业务分级执行降级落盘',
      '暴露 `/ops/threadpools` REST 接口支持实时查看活跃线程、队列负载率，并在线动态调参压测验证'
    ],
    starterLang: 'java',
    starterCode: `public class DynamicPoolManager {
    public void resize(ThreadPoolExecutor pool, int newCore, int newMax, int newQueueCap) {
        // TODO 1: 注意 JDK ThreadPoolExecutor 校验逻辑：若 newCore > oldMax 直接设 core 会异常！
        // TODO 2: 若队列是 ResizableCapacityLinkedBlockingQueue，同步更新其容量
        // TODO 3: 开启 prestartAllCoreThreads 或记录变更审计日志
    }
}`,
    verificationCriteria: [
      '运行压测时通过 HTTP POST 动态将核心线程从 4 扩容到 16、队列从 100 扩到 500，P99 耗时立刻下降且零任务丢失',
      '日志中所有异步任务 100% 携带上游请求 `traceId`，且复用线程后不会残留上一个请求的旧 `traceId`'
    ],
    explanation: 'JDK 原生 `ThreadPoolExecutor` 在 `newCore > currentMax` 时，若先调 `setCorePoolSize` 会导致扩容不生效或违反约束，因此生产动态调参必须判断大小方向决定调用顺序。同时必须配合 `MDC` 透传与清理，否则微服务异步日志全线断裂。',
    solutionCode: `public synchronized void resize(ThreadPoolExecutor pool, int newCore, int newMax) {
    if (newCore <= 0 || newMax < newCore) throw new IllegalArgumentException("Invalid pool sizes");
    if (newCore > pool.getMaximumPoolSize()) {
        pool.setMaximumPoolSize(newMax);
        pool.setCorePoolSize(newCore);
    } else {
        pool.setCorePoolSize(newCore);
        pool.setMaximumPoolSize(newMax);
    }
}`
  },
  {
    id: 'proj-m3-02',
    moduleId: 'mod3',
    chapterId: 'distributed-lock-idempotency',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '4 小时',
    source: 'DDIA Ch.8 Fencing Token + Redis Lua 实战',
    title: '项目 06：实现带 Watchdog 续期与数据库 Fencing Token 防护的真·强一致分布式锁',
    techStack: ['Java 21', 'Redis', 'Lua', 'MySQL/PostgreSQL', 'Docker'],
    background: '普通 Redis `SET NX PX` 锁在 Java 发生长达 15 秒 Full GC 停顿后，锁过期被客户端 B 抢走，此时客户端 A 苏醒继续写库会直接覆盖 B 的数据（DDIA 第 8 章经典反例）。要求你实现一套 **Redis 互斥 + Watchdog 自动续期 + DB Fencing Token 单调递增校验** 的工业级安全分布式锁。',
    milestones: [
      '用 Redis Lua 脚本实现原子加锁并同时 `INCR lock_fencing_token` 返回单调递增令牌 `token`（而非仅返回 boolean）',
      '用 Lua 脚本实现原子释放锁（校验 `ownerId` 匹配才 `DEL`，杜绝误删他人锁）',
      '实现后台守护续期 Watchdog（每 `ttl / 3` 检查本地锁仍持有时通过 Lua `PEXPIRE` 续期）',
      '在 MySQL/PG 业务表中增加 `last_fencing_token BIGINT` 列，所有受锁保护的更新强制带上 `WHERE id = ? AND last_fencing_token < :token`',
      '编写混沌测试：人为让持有旧 token=1 的线程 `Thread.sleep(ttl + 2000)` 模拟 GC STW，验证客户端 B (token=2) 写入后，苏醒的 A (token=1) 被数据库安全拒之门外！'
    ],
    starterLang: 'lua',
    starterCode: `-- TODO: 补全 Redis 原子加锁并返回 Fencing Token 的 Lua 脚本
-- KEYS[1]: lockKey, KEYS[2]: tokenSeqKey
-- ARGV[1]: ownerUuid, ARGV[2]: ttlMs
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
    -- TODO: 自增 KEYS[2] 并返回 token
end
return 0`,
    verificationCriteria: [
      '混沌测试中，线程 A 发生超长 STW 后尝试写库，SQL `UPDATE` 影响行数严格等于 `0`，抛出 `StaleLockTokenException`，零数据覆盖',
      '线程持有锁执行 3 倍 TTL 时长的慢业务期间，Watchdog 自动续期成功，其他线程无法抢锁'
    ],
    explanation: 'Martin Kleppmann 在 DDIA 中一针见血地指出：仅靠客户端持有分布式锁无法保证互斥写入的绝对安全，因为进程停顿、网络延迟随时可能发生。只有把「单调递增的 Fencing Token 校验」下沉到最终存储层（MySQL/PG/HBase），才构成端到端的正确性闭环。',
    solutionCode: `-- 原子加锁 + 颁发单调递增 Fencing Token
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
    return redis.call('INCR', KEYS[2])
end
return 0

-- 原子解锁（防止误删他人锁）
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0

-- 存储层终极防线 SQL（MySQL / PostgreSQL 通用）：
-- UPDATE inventory_task
-- SET status = 'DONE', last_fencing_token = ?
-- WHERE task_id = ? AND last_fencing_token < ?;`
  },

  // ==================== Module 04: Computer Networks ====================
  {
    id: 'proj-m4-01',
    moduleId: 'mod4',
    chapterId: 'net-linux-io-netty',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '5~6 小时',
    source: '《Netty实战》+ 企业级 RPC 框架底层实现',
    title: '项目 07：基于 Java Netty + 自定义二进制协议从零手写轻量级高性能 RPC 框架',
    techStack: ['Java 21', 'Netty 4.1', 'Custom Binary Protocol', 'TCP_NODELAY', 'Heartbeat'],
    background: 'Dubbo、gRPC 与 RocketMQ 的底层都离不开 Netty 网络通信。要求你不依赖任何 RPC 框架，基于 Netty 从零实现一套支持**自定义定长头防粘包/拆包、全双工多路复用（RequestId 映射 CompletableFuture）、IdleStateHandler 心跳保活、连接池复用与动态代理透明调用**的微型 RPC 框架。',
    milestones: [
      '设计 16 字节固定协议头：`Magic(2B) | Version(1B) | MsgType(1B: Req/Resp/Ping/Pong) | Serializer(1B) | RequestId(8B) | BodyLength(4B)`',
      '使用 `LengthFieldBasedFrameDecoder` 彻底解决 TCP 粘包/半包，确保释放每一个 `ByteBuf`（开启 `-Dio.netty.leakDetection.level=PARANOID` 零泄漏）',
      '服务端配置 `BossGroup(1)` + `WorkerGroup(CPU*2)` + 独立业务线程池，避免慢业务阻塞 Netty I/O EventLoop',
      '客户端开启 `ChannelOption.TCP_NODELAY = true` 禁用 Nagle 消除 40ms 延迟，并利用 `ConcurrentHashMap<Long, CompletableFuture<RpcResponse>>` 实现单连接高并发多路复用',
      '添加 `IdleStateHandler` 空闲心跳检测与断线自动重连，编写压测验证单 TCP 长连接并发 20,000 QPS 零错包'
    ],
    starterLang: 'java',
    starterCode: `// 自定义协议解码器骨架
public class RpcFrameDecoder extends LengthFieldBasedFrameDecoder {
    // Magic(2) + Ver(1) + Type(1) + Ser(1) + ReqId(8) = 13 bytes before Length(4)
    public RpcFrameDecoder() {
        super(8 * 1024 * 1024, 13, 4, 0, 0);
    }

    @Override
    protected Object decode(ChannelHandlerContext ctx, ByteBuf in) throws Exception {
        ByteBuf frame = (ByteBuf) super.decode(ctx, in);
        if (frame == null) return null;
        try {
            // TODO: 校验 Magic 0xCAFE，读取 header 与 payload 反序列化为 RpcMessage
            return null;
        } finally {
            frame.release(); // 极其关键：防堆外 DirectByteBuf 内存泄漏！
        }
    }
}`,
    verificationCriteria: [
      '在 `-Dio.netty.leakDetection.level=PARANOID` 下连续发送 10 万次大小随机（10B ~ 256KB）的请求，日志中零 `LEAK: ByteBuf.release() was not called` 报错',
      '使用 `tcpdump -i lo0 port 9090` 抓包验证：并发 500 个请求仅复用 1 条 TCP 长连接，且无 40ms Nagle 延迟毛刺',
      '模拟服务端进程挂起超过心跳超时时间，客户端自动断开死连接并触发重连'
    ],
    explanation: '自己手写一遍 Netty RPC 后，你对 TCP 字节流边界、堆外内存引用计数、Reactor 线程隔离、连接多路复用以及 HTTP/2 为何需要 Stream ID 都会产生降维打击级的理解。',
    solutionCode: `// 客户端多路复用核心发送逻辑
public CompletableFuture<RpcResponse> sendAsync(Channel ch, RpcRequest req) {
    long reqId = idGen.incrementAndGet();
    req.setRequestId(reqId);
    CompletableFuture<RpcResponse> future = new CompletableFuture<>();
    pendingRequests.put(reqId, future);

    // 超时兜底清理，防止服务端丢包导致 pendingRequests 内存泄漏
    scheduler.schedule(() -> {
        CompletableFuture<RpcResponse> f = pendingRequests.remove(reqId);
        if (f != null && !f.isDone()) f.completeExceptionally(new TimeoutException("RPC timeout: " + reqId));
    }, 3, TimeUnit.SECONDS);

    ch.writeAndFlush(req).addListener((ChannelFutureListener) cf -> {
        if (!cf.isSuccess()) {
            pendingRequests.remove(reqId);
            future.completeExceptionally(cf.cause());
        }
    });
    return future;
}`
  },
  {
    id: 'proj-m4-02',
    moduleId: 'mod4',
    chapterId: 'net-enterprise-gateway-troubleshoot',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3 小时',
    source: 'Linux 网络排障与 L7 网关调优实战',
    title: '项目 08：搭建 Nginx + Java 微服务网络故障靶场：复现并根治 CLOSE_WAIT、TIME_WAIT 耗尽与 HTTP/2 负载倾斜',
    techStack: ['Nginx', 'Java HttpClient', 'gRPC', 'Docker Compose', 'ss / tcpdump / curl'],
    background: '企业生产中「接口偶发 502 / Connection reset / 大量 CLOSE_WAIT / gRPC 所有流量全打到同一台 Pod」是最令后端头疼的网络幽灵。请用 Docker Compose 搭建 1 台 Nginx + 2 台 Java 后端实例，逐一复现并根治这 4 类网络故障。',
    milestones: [
      '复现 `CLOSE_WAIT` 泄漏：在 Java 客户端用 `HttpURLConnection` 或未关闭的 Apache HttpClient 发起 500 请求，用 `ss -antp | grep CLOSE-WAIT` 抓出元凶并用 try-with-resources + 连接池修复',
      '复现 `TIME_WAIT` 暴涨：Nginx 默认 `proxy_http_version 1.0` 短连接压测，观察数千 `TIME_WAIT`；开启 `upstream keepalive 64;` + `proxy_http_version 1.1` + `proxy_set_header Connection "";` 对比 QPS 提升',
      '验证 `curl -w` 分阶段耗时（DNS / TCP Connect / TLS Handshake / TTFB）并测试开启 TLS 1.3 vs TLS 1.2 的握手延迟差',
      '用 `tcpdump` 抓取一次完整 HTTP 请求并导出 `.pcap`，在 Wireshark 中追踪 TCP Stream 定位 `RST` 复位包是由客户端还是服务端发出'
    ],
    starterLang: 'bash',
    starterCode: `# 1. 用 curl -w 精准定位网络慢在哪一层（DNS / TCP / TLS / 后端计算）
curl -o /dev/null -s -w "\\
  DNS解析:   %{time_namelookup}s\\n\\
  TCP建连:   %{time_connect}s\\n\\
  TLS握手:   %{time_appconnect}s\\n\\
  首字节TTFB:%{time_starttransfer}s\\n\\
  总耗时:    %{time_total}s\\n" https://example.com

# 2. TODO: 在 Nginx 压测前后运行以下统计命令对比连接状态分布：
# ss -tan | awk 'NR>1 {++S[$1]} END {for (a in S) print a, S[a]}'
# ss -lnt  # 检查 Listen 状态的 Recv-Q 是否接近 Send-Q (Accept Queue 溢出检测)` ,
    verificationCriteria: [
      'Nginx 开启 upstream keepalive 前后，相同压测并发下 `TIME_WAIT` 连接数下降 95% 以上，P99 延迟明显下降',
      '提交一份 `ss` + `tcpdump` 诊断笔记，准确解释 `CLOSE_WAIT` 与 `TIME_WAIT` 分别出现在主动关闭方还是被动关闭方'
    ],
    explanation: '记住口诀：「谁调 `close()` 谁可能进入 `TIME_WAIT`，谁收到对方 `FIN` 却死活不调 `close()` 谁就堆满 `CLOSE_WAIT`」。Nginx 反向代理漏配 `proxy_http_version 1.1` 和 `Connection ""` 是线上最常见的 `TIME_WAIT` 端口耗尽元凶。',
    solutionCode: `# Nginx 高性能 Upstream Keep-Alive 生产标准配置
upstream java_backend {
    server app1:8080 max_fails=3 fail_timeout=10s;
    server app2:8080 max_fails=3 fail_timeout=10s;
    keepalive 64;          # 每个 worker 保持的长连接池大小
    keepalive_requests 10000;
    keepalive_timeout 60s;
}

server {
    listen 443 ssl http2;
    ssl_protocols TLSv1.2 TLSv1.3;
    location /api/ {
        proxy_pass http://java_backend;
        proxy_http_version 1.1;            # 必须！默认 1.0 不支持长连接
        proxy_set_header Connection "";    # 必须！清除默认的 Connection: close
    }
}`
  },

  // ==================== Module 05: MySQL 8.4 ====================
  {
    id: 'proj-m5-01',
    moduleId: 'mod5',
    chapterId: 'mysql-explain-tuning',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3~4 小时',
    source: '《高性能MySQL》千万级订单表慢 SQL 调优实战',
    title: '项目 09：在千万行真实 MySQL 8.4 订单表上完成 6 大慢 SQL 优化实战（从 12 秒降至 8 毫秒）',
    techStack: ['MySQL 8.4 LTS', 'Docker', 'EXPLAIN ANALYZE', 'Covering Index', 'Keyset Pagination'],
    background: '理论看懂 B+ 树不如亲手造 500 万~1000 万行数据体验一次全表扫描的绝望与索引命中的丝滑！请用脚本向 MySQL 8.4 灌入 500 万条订单数据，针对 6 类典型线上慢查询，用 `EXPLAIN ANALYZE` 实测优化前后的实际耗时与扫描行数。',
    milestones: [
      '建表 `t_orders`（含 `id`, `order_no`, `user_id`, `merchant_id`, `status`, `amount`, `created_at`, `ext_json`）并用批量 JDBC (`rewriteBatchedStatements=true`) 或存储过程 2 分钟内灌入 500 万行数据',
      '优化 Case 1（深分页灾难）：对比 `ORDER BY id LIMIT 4000000, 20` vs 延迟关联（Deferred Join）vs 游标分页（`WHERE id > last_id LIMIT 20`）的实测毫秒数',
      "优化 Case 2（索引失效三连）：对比 `WHERE DATE(created_at)='2026-12-01'`、`WHERE order_no = 20261201001`（隐式类型转换）、`WHERE merchant_id=10 OR status=2` 的修复前后执行计划",
      '优化 Case 3（回表与 Filesort 消除）：设计联合索引 `(user_id, status, created_at)` 让高频查询同时达成覆盖索引（`Using index`）且消除 `Using filesort`',
      '使用 `EXPLAIN ANALYZE` 导出 6 组优化前后对比报告表（`actual time`、`rows`、Buffer Pool 读页数）'
    ],
    starterLang: 'sql',
    starterCode: `CREATE TABLE t_orders (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_no VARCHAR(32) NOT NULL,
  user_id BIGINT NOT NULL,
  merchant_id INT NOT NULL,
  status TINYINT NOT NULL COMMENT '0待付 1已付 2已发 3完成 4取消',
  amount BIGINT NOT NULL,
  created_at DATETIME NOT NULL,
  remark VARCHAR(255) DEFAULT '',
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TODO 1: 写入 500 万测试数据后，分别执行 EXPLAIN ANALYZE 对比以下慢查询并逐一优化：
-- 慢SQL-A: SELECT * FROM t_orders ORDER BY id LIMIT 4000000, 20;
-- 慢SQL-B: SELECT * FROM t_orders WHERE user_id = 8888 AND status = 1 ORDER BY created_at DESC LIMIT 20;
-- 慢SQL-C: SELECT * FROM t_orders WHERE YEAR(created_at) = 2026 AND MONTH(created_at) = 12;` ,
    verificationCriteria: [
      '500 万行表下深分页从 > 3,000ms 优化至游标分页 < 5ms（或延迟关联 < 300ms）',
      '`EXPLAIN ANALYZE` 明确显示 `Using filesort` 消失，索引扫描行数从百万级降至 < 50 行'
    ],
    explanation: '真正的 SQL 调优永远基于 `EXPLAIN ANALYZE` 的真实耗时数据而非猜测。牢记联合索引黄金排序：等值列放最左（选择性高的优先）→ 排序/范围列放右侧 → 高频查询字段尽量纳入构成覆盖索引。',
    solutionCode: `-- 1. 深分页 -> 延迟关联（仍支持跳页）或游标分页（无限滚动首选）
SELECT o.* FROM t_orders o
INNER JOIN (SELECT id FROM t_orders ORDER BY id LIMIT 4000000, 20) t ON o.id = t.id;

-- 游标分页（O(logN) 恒定毫秒级）
SELECT * FROM t_orders WHERE id > 4000000 ORDER BY id ASC LIMIT 20;

-- 2. 消除 Filesort 的联合索引：等值(user_id, status) + 排序(created_at)
ALTER TABLE t_orders ADD INDEX idx_user_status_ctime (user_id, status, created_at);

-- 3. 函数改范围查询恢复索引有序性
SELECT * FROM t_orders
WHERE created_at >= '2026-12-01 00:00:00' AND created_at < '2027-01-01 00:00:00';`
  },
  {
    id: 'proj-m5-02',
    moduleId: 'mod5',
    chapterId: 'mysql-mvcc-locks',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '2~3 小时',
    source: 'InnoDB 间隙锁死锁复现与源码级诊断实战',
    title: '项目 10：双终端亲手复现 InnoDB 经典 RR 间隙锁死锁并用 `SHOW ENGINE INNODB STATUS` 完成锁链解析',
    techStack: ['MySQL 8.4', 'InnoDB Locking', 'performance_schema.data_locks', 'MVCC'],
    background: '许多后端开发背过 Gap Lock 定义，却从没亲眼看过 `performance_schema.data_locks` 里的 `X,GAP`、`X,REC_NOT_GAP` 和 `INSERT_INTENTION`。本实验让你亲手制造并解剖 2 个真实大厂高发死锁！',
    milestones: [
      '准备实验表（主键 `id` = 1, 5, 10, 15；普通索引 `biz_no`），在 RR 隔离级别下开启两个 MySQL 会话 T1 与 T2',
      '复现死锁 1（并发防重插入死锁）：T1 与 T2 均先执行 `SELECT ... WHERE id = 7 FOR UPDATE`（均拿到 `(5,10)` 间隙锁，间隙锁彼此兼容！），随后双方依次 `INSERT (id=7)`（申请插入意向锁互相等待 -> 立刻触发 Deadlock！）',
      '复现死锁 2（非唯一二级索引范围更新死锁）：交叉更新不同区间并观察 `SELECT * FROM performance_schema.data_locks` 输出的精确锁模式',
      '执行 `SHOW ENGINE INNODB STATUS\\G` 提取 `LATEST DETECTED DEADLOCK` 日志，逐行标注 Transaction 1/2 各自 `HOLDS THE LOCK(S)` 与 `WAITING FOR THIS LOCK`',
      '将隔离级别切换为 `READ COMMITTED` 重复实验 1，验证为何大厂普遍选择 `RC + binlog_format=ROW` 大幅降低间隙锁死锁概率'
    ],
    starterLang: 'sql',
    starterCode: `CREATE TABLE t_lock_lab (
  id INT PRIMARY KEY,
  biz_no INT NOT NULL,
  val VARCHAR(32),
  KEY idx_biz (biz_no)
) ENGINE=InnoDB;
INSERT INTO t_lock_lab VALUES (1,10,'a'), (5,50,'b'), (10,100,'c'), (15,150,'d');

-- TODO: 开启 Session A 和 Session B（默认 REPEATABLE READ）：
-- Step 1 (Session A): BEGIN; SELECT * FROM t_lock_lab WHERE id = 7 FOR UPDATE;
-- Step 2 (Session B): BEGIN; SELECT * FROM t_lock_lab WHERE id = 7 FOR UPDATE; -- 注意：不会被阻塞！
-- Step 3 (Session A): INSERT INTO t_lock_lab VALUES (7, 70, 'x'); -- 阻塞等待 B 的间隙锁
-- Step 4 (Session B): INSERT INTO t_lock_lab VALUES (7, 70, 'y'); -- ERROR 1213 Deadlock!
-- Step 5: 执行 SHOW ENGINE INNODB STATUS\\G 与 SELECT * FROM performance_schema.data_locks;` ,
    verificationCriteria: [
      '成功复现 ERROR 1213 (40001): Deadlock found when trying to get lock',
      '通过 `performance_schema.data_locks` 清晰看到 `LOCK_MODE = X,GAP` 与 `X,GAP,INSERT_INTENTION`',
      '采用「直接 `INSERT ... ON DUPLICATE KEY UPDATE` 或唯一约束捕获冲突，不再先 `SELECT FOR UPDATE` 不存在的行」成功根除该死锁'
    ],
    explanation: '间隙锁最反直觉的特性是「共享的互斥」：两个事务可以同时对 `(5,10)` 加上 X 间隙锁互不冲突，但一旦谁想往这个间隙里插数据（申请插入意向锁），就会被对方的间隙锁挡住，瞬间形成经典 AB-BA 死锁。',
    solutionCode: `-- 生产根治方案：
-- 1. 业务防重不要用 "SELECT不存在的行 FOR UPDATE + INSERT"，改用唯一索引 + INSERT IGNORE / ON DUPLICATE KEY UPDATE
INSERT INTO t_lock_lab (id, biz_no, val) VALUES (7, 70, 'x')
ON DUPLICATE KEY UPDATE val = VALUES(val);

-- 2. 监控当前所有行锁/间隙锁的万能排障 SQL (MySQL 8.0/8.4):
SELECT ENGINE_TRANSACTION_ID AS trx_id, OBJECT_NAME, INDEX_NAME,
       LOCK_TYPE, LOCK_MODE, LOCK_STATUS, LOCK_DATA
FROM performance_schema.data_locks;`
  },

  // ==================== Module 06: PostgreSQL ====================
  {
    id: 'proj-m6-01',
    moduleId: 'mod6',
    chapterId: 'pg-enterprise-multimodel',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '4 小时',
    source: 'PostgreSQL 一库多模（关系+JSONB+全文+AI向量）企业实战',
    title: '项目 11：基于 PostgreSQL 17/18 + pgvector + GIN 构建企业「结构化过滤 + 模糊搜索 + AI 语义检索」混合引擎',
    techStack: ['PostgreSQL 17/18', 'pgvector (HNSW)', 'GIN + pg_trgm', 'JSONB', 'Java Spring JDBC'],
    background: '许多初创及中型企业为了做"带权限过滤的商品/知识库语义搜索"，维护了 MySQL + ES + Pinecone 三套数据库，数据同步痛苦不堪。本实战让你用 **单一 PostgreSQL** 在同一个 ACID 事务内搞定关系过滤、JSONB 动态属性、中文/英文模糊搜索与向量 HNSW 语义检索！',
    milestones: [
      '通过 Docker 启动 `pgvector/pgvector:pg17`（或 pg18），启用 `CREATE EXTENSION vector; CREATE EXTENSION pg_trgm;`',
      '设计知识文档表 `kb_docs`：包含 `tenant_id`、`category`、`attrs JSONB`、`content TEXT`、`embedding vector(384)`',
      '分别创建 3 类 PG 专属索引：部分索引（只索引 `is_deleted = false`）、JSONB GIN 索引（`jsonb_path_ops`）、`pg_trgm` GIN 模糊索引与 `pgvector` HNSW 余弦索引',
      '编写 RRF（Reciprocal Rank Fusion）单条 SQL CTE，将关键词/JSONB 召回与向量语义召回融合排序，并结合 `tenant_id` 强过滤',
      '灌入 20 万条数据，用 `EXPLAIN (ANALYZE, BUFFERS)` 对比有无 HNSW / GIN 索引下的耗时与 `Shared Hit Blocks`'
    ],
    starterLang: 'sql',
    starterCode: `CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE kb_docs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id INT NOT NULL,
  title TEXT NOT NULL,
  attrs JSONB NOT NULL DEFAULT '{}',
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  embedding vector(384)
);

-- TODO 1: 创建 JSONB jsonb_path_ops GIN 索引、title pg_trgm GIN 索引、HNSW 向量索引（带 WHERE NOT is_deleted 部分索引）
-- TODO 2: 编写一条 SQL 利用 CTE 实现「向量 Top-20 + 模糊匹配 Top-20」的 RRF 混合排序查询` ,
    verificationCriteria: [
      '20 万条数据下，`attrs @> \'{"region":"cn","tier":"vip"}\'` 与 `title ILIKE \'%微服务%\'` 均走 GIN Bitmap Index Scan，耗时 < 15ms',
      '单条混合 RRF SQL 在 `tenant_id = 42` 隔离条件下稳定在 30ms 内返回 Top-10，无需跨库同步'
    ],
    explanation: 'PostgreSQL 被称为"数据库界的瑞士军刀"，其可扩展索引框架（AM）让 GIN、GiST、BRIN 和 HNSW 全部享有统一的 WAL 日志、主从复制和 ACID 事务保护，大幅降低架构复杂度。',
    solutionCode: `CREATE INDEX idx_kb_attrs_gin ON kb_docs USING GIN (attrs jsonb_path_ops) WHERE NOT is_deleted;
CREATE INDEX idx_kb_title_trgm ON kb_docs USING GIN (title gin_trgm_ops) WHERE NOT is_deleted;
CREATE INDEX idx_kb_emb_hnsw ON kb_docs USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- 向量 + 关键词 RRF 混合检索 SQL
WITH vec_hits AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $1::vector) AS rk
  FROM kb_docs WHERE tenant_id = $2 AND NOT is_deleted
  ORDER BY embedding <=> $1::vector LIMIT 30
),
kw_hits AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY similarity(title, $3) DESC) AS rk
  FROM kb_docs WHERE tenant_id = $2 AND NOT is_deleted AND title % $3
  LIMIT 30
)
SELECT d.id, d.title,
       COALESCE(1.0 / (60 + v.rk), 0) + COALESCE(1.0 / (60 + k.rk), 0) AS rrf_score
FROM kb_docs d
LEFT JOIN vec_hits v ON d.id = v.id
LEFT JOIN kw_hits k ON d.id = k.id
WHERE v.id IS NOT NULL OR k.id IS NOT NULL
ORDER BY rrf_score DESC LIMIT 10;`
  },
  {
    id: 'proj-m6-02',
    moduleId: 'mod6',
    chapterId: 'pg-mvcc-vacuum',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '2~3 小时',
    source: 'PostgreSQL 生产表膨胀诊断与 HOT/Autovacuum 调优',
    title: '项目 12：亲手制造 PostgreSQL 高频更新表膨胀事故并用 fillfactor + HOT + Autovacuum 完成线上救火',
    techStack: ['PostgreSQL 17/18', 'pgstattuple', 'pg_stat_user_tables', 'HOT Update'],
    background: '由于 PG MVCC 在堆表上追加写入新 Tuple，很多从 MySQL 转 PG 的团队把账户余额/计数器表高频 UPDATE 后，50MB 有效数据膨胀到 5GB 且查询雪崩。本实验带你亲眼观察表膨胀并量化验证 HOT 优化的威力。',
    milestones: [
      '安装 `pgstattuple` 扩展，创建 10 万行测试表并先关闭该表 autovacuum，对所有行高频 `UPDATE` 20 轮',
      '用 `pg_total_relation_size` 与 `pgstattuple()` 观测 Dead Tuples 占比飙升到 > 85%、表体积暴增 10 倍',
      '开启 `fillfactor = 70` 且保证更新列不建索引，再次压测 20 轮，观察 `pg_stat_user_tables.n_tup_hot_upd` 占比跃升至 > 90%，体积几乎零膨胀！',
      '针对高频更新表单独配置激进的 table-level autovacuum 参数（`autovacuum_vacuum_scale_factor = 0.02`）并执行 `VACUUM (VERBOSE, ANALYZE)` 观察空间复用'
    ],
    starterLang: 'sql',
    starterCode: `CREATE EXTENSION IF NOT EXISTS pgstattuple;

-- 实验组 A：默认 fillfactor=100 + 更新被索引列（无法触发 HOT）
CREATE TABLE t_bloat_bad (id INT PRIMARY KEY, counter INT, note TEXT);
CREATE INDEX idx_bad_counter ON t_bloat_bad(counter);

-- 实验组 B：fillfactor=70 + 仅更新非索引列（触发 HOT Heap-Only Tuple）
CREATE TABLE t_bloat_hot (id INT PRIMARY KEY, counter INT, note TEXT) WITH (fillfactor = 70);

-- TODO: 各插 10 万行并循环 UPDATE counter = counter + 1 共 10 次，对比两张表的：
-- SELECT relname, n_tup_upd, n_tup_hot_upd, n_dead_tup FROM pg_stat_user_tables;
-- SELECT * FROM pgstattuple('t_bloat_bad');` ,
    verificationCriteria: [
      '清楚观测到 `t_bloat_bad` 体积膨胀数倍，而 `t_bloat_hot` 的 `n_tup_hot_upd / n_tup_upd > 90%` 且无索引膨胀',
      '学会用 `SELECT datname, age(datfrozenxid) FROM pg_database;` 巡检事务 ID 回卷风险'
    ],
    explanation: '理解 PG 与 MySQL 在 MVCC 上的根本分叉（追加写 Heap Tuple vs 原地改写+Undo Log），是从"会写 PG SQL"跃迁到"敢运维百万 QPS PG 核心库"的分水岭。',
    solutionCode: `-- 生产高频更新表专属 Autovacuum 调优（不必等到默认 20% 死元组才清理）
ALTER TABLE t_bloat_hot SET (
  fillfactor = 75,
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_threshold = 1000,
  autovacuum_analyze_scale_factor = 0.01
);

-- 巡检 Top 10 死元组与事务回卷水位
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
       n_live_tup, n_dead_tup,
       ROUND(100.0 * n_tup_hot_upd / NULLIF(n_tup_upd, 0), 1) AS hot_pct
FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 10;`
  },

  // ==================== Module 07: Multi-Model DB ====================
  {
    id: 'proj-m7-01',
    moduleId: 'mod7',
    chapterId: 'elasticsearch-search-sync',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '5~6 小时',
    source: '企业级 CQRS 读写异构同步架构实战',
    title: '项目 13：从零搭建 MySQL → Debezium CDC → Kafka → Elasticsearch 零侵入近实时搜索同步管道',
    techStack: ['Docker Compose', 'MySQL 8.4', 'Debezium', 'Kafka', 'Elasticsearch 8', 'Java Consumer'],
    background: '企业严禁在业务代码里「写完 MySQL 再双写 ES」（一旦进程崩溃或网络抖动必然永久不一致）。标准大厂架构是用 **CDC 监听 Binlog 异步解耦同步**。请亲手搭建整条数据链路，并解决消费乱序覆盖与 ES 深度分页！',
    milestones: [
      '用 Docker Compose 启动 MySQL 8.4（开启 `binlog_format=ROW`）、Kafka、Debezium Connect 与 Elasticsearch 8',
      '向 Debezium 注册 MySQL Connector，验证在 MySQL 中 `INSERT/UPDATE/DELETE` 商品后，Kafka Topic 秒级收到完整变更 JSON',
      '编写 Java Kafka Consumer，按批次（如每 500 条或 200ms）调用 ES `_bulk` API 写入索引，并携带 `version = source.ts_ms & version_type = external` 防止乱序消息把新数据覆写成旧数据！',
      '针对 ES 百万商品实现「多条件筛选 + 关键词高亮 + `search_after` + PIT（Point in Time）」无 OOM 深度翻页接口',
      '做断网混沌测试：停掉 ES 30 秒期间持续更新 MySQL 1000 条商品，恢复 ES 后验证数据 100% 最终一致且零丢失'
    ],
    starterLang: 'json',
    starterCode: `// 1. Debezium MySQL Connector 注册配置（POST http://localhost:8083/connectors）
{
  "name": "product-mysql-cdc",
  "config": {
    "connector.class": "io.debezium.connector.mysql.MySqlConnector",
    "database.hostname": "mysql",
    "database.port": "3306",
    "database.user": "debezium",
    "database.password": "dbz_pass",
    "database.server.id": "184054",
    "topic.prefix": "shop_cdc",
    "table.include.list": "shop.products",
    "schema.history.internal.kafka.bootstrap.servers": "kafka:9092",
    "schema.history.internal.kafka.topic": "schemahistory.shop"
  }
}
// TODO: 在 Java 消费者中用 ES BulkRequest + versionType(External) 消费 shop_cdc.shop.products`,
    verificationCriteria: [
      'MySQL 更新商品价格后，2 秒内 ES 检索返回最新价格，业务 Java 服务代码完全不耦合 ES SDK',
      '刻意将两条不同时间戳的 Kafka 消息乱序重放，ES `version_type=external` 成功拒掉旧版本（返回 409 Conflict 并安全跳过）',
      '深度翻页至第 5000 页采用 `search_after + PIT`，ES 堆内存稳定无波动'
    ],
    explanation: '这套「OLTP 主库 + CDC 日志捕获 + 消息队列削峰 + 多 Sink 异构存储（ES/ClickHouse/Redis）」正是 DDIA 第 11 章推崇的现代企业数据骨干网。亲手跑通一遍，你就掌握了大厂中台架构的灵魂。',
    solutionCode: `// ES search_after + Point in Time (PIT) 零 OOM 深度分页 DSL
POST /products/_search
{
  "size": 20,
  "pit": { "id": "46ToAwMDaWR5BXV1...", "keep_alive": "2m" },
  "query": { "match": { "title": "机械键盘" } },
  "sort": [
    { "sales_count": "desc" },
    { "id": "asc" }          // 必须追加唯一 tie-breaker 保证排序稳定！
  ],
  "search_after": [12500, 998120]
}`
  },
  {
    id: 'proj-m7-02',
    moduleId: 'mod7',
    chapterId: 'olap-newsql-landscape',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3~4 小时',
    source: 'ClickHouse 亿级实时 OLAP 与 Redis 缓存防雪崩实战',
    title: '项目 14：基于 ClickHouse MergeTree 构建千万级用户行为实时分析看板（对比 MySQL 100 倍加速实测）',
    techStack: ['ClickHouse', 'ReplacingMergeTree', 'Materialized View', 'MySQL', 'Docker'],
    background: '老板要在后台实时看「过去 30 天各渠道漏斗转化率、DAU 与每小时 GMV 趋势」，千万不要在 MySQL 业务库跑 `GROUP BY` 把线上交易拖垮！请用 ClickHouse 建表、建预聚合 `Materialized View`，并与 MySQL 实测百倍查询速度差距。',
    milestones: [
      '在 ClickHouse 中设计 `user_events` 表：按 `toYYYYMM(event_time)` 分区，按 `(tenant_id, event_type, toDate(event_time), user_id)` 设计 `ORDER BY` 稀疏主键索引',
      '用脚本批量（每批 5 万行，严禁逐行 INSERT！）写入 2000 万条模拟点击/下单行为日志，观察 ClickHouse 列式压缩率（原始体积 vs 磁盘实际占用）',
      '创建 `AggregatingMergeTree` + `MATERIALIZED VIEW` 对每小时 DAU（使用 `uniqState` / `uniqMerge` HyperLogLog）与 GMV 自动增量预聚合',
      '同时在 MySQL 8.4 与 ClickHouse 中执行相同 30 天多维 `GROUP BY + COUNT(DISTINCT user_id)` 查询，记录并对比耗时与磁盘 I/O'
    ],
    starterLang: 'sql',
    starterCode: `CREATE TABLE user_events (
    tenant_id UInt32,
    event_time DateTime,
    event_type LowCardinality(String),
    channel LowCardinality(String),
    user_id UInt64,
    amount_fen UInt64
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(event_time)
ORDER BY (tenant_id, event_type, toDate(event_time), user_id);

-- TODO: 编写 AggregatingMergeTree 目标表 + MATERIALIZED VIEW 预聚合每日每渠道 DAU(uniqState) 与总成交额(sumState)` ,
    verificationCriteria: [
      '2000 万行数据磁盘压缩比达到 4x~10x，复杂多维聚合查询 < 150ms（MySQL 同查询需数十秒）',
      '通过 `Materialized View` 查 30 天 DAU 仅需 < 10ms，真正体会列式存储 + 增量预聚合的威力'
    ],
    explanation: 'ClickHouse 的高性能源于三驾马车：列式存储极高压缩率（少读 90% 无关列）+ 稀疏索引（每 8192 行 1 个标记）+ SIMD 向量化执行。牢记生产铁律：必须大批量写入（>=1万行/批），并用 `LowCardinality(String)` 压缩低基数枚举列。',
    solutionCode: `CREATE TABLE daily_channel_metrics (
    tenant_id UInt32,
    dt Date,
    channel LowCardinality(String),
    dau_state AggregateFunction(uniq, UInt64),
    gmv_state AggregateFunction(sum, UInt64)
) ENGINE = AggregatingMergeTree()
PARTITION BY toYYYYMM(dt)
ORDER BY (tenant_id, dt, channel);

CREATE MATERIALIZED VIEW mv_daily_channel TO daily_channel_metrics AS
SELECT tenant_id, toDate(event_time) AS dt, channel,
       uniqState(user_id) AS dau_state,
       sumState(amount_fen) AS gmv_state
FROM user_events GROUP BY tenant_id, dt, channel;

-- 毫秒级查询 30 天精准趋势：
SELECT dt, channel, uniqMerge(dau_state) AS dau, sumMerge(gmv_state)/100.0 AS gmv_yuan
FROM daily_channel_metrics WHERE tenant_id = 1 AND dt >= today() - 30
GROUP BY dt, channel ORDER BY dt;`
  },

  // ==================== Module 08: Spring Boot & Data Access ====================
  {
    id: 'proj-m8-01',
    moduleId: 'mod8',
    chapterId: 'distributed-transactions-outbox',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '4~5 小时',
    source: '《微服务架构设计模式》Transactional Outbox 工业落地',
    title: '项目 15：在 Spring Boot 中实现完整的 Transactional Outbox + 幂等消费者分布式事务系统',
    techStack: ['Java 21', 'Spring Boot 3/4', 'MySQL/PG', 'Kafka', 'TransactionTemplate'],
    background: '下单成功后需要扣减积分、发送优惠券并通知物流。为了绝对避免「订单落库了但发 MQ 失败」或「MQ 发了但数据库回滚了」，请用 **Transactional Outbox（本地消息表）+ 编程式精细事务 + 下游幂等去重表** 落地工业界最稳的最终一致性方案！',
    milestones: [
      '设计 `outbox_event` 表（`event_id`, `aggregate_id`, `topic`, `payload`, `status`, `retry_count`, `next_retry_at`）与下游 `consumed_event(event_id PK)` 幂等表',
      '在下单服务中拒绝大 `@Transactional` 包裹外部 RPC！改为先做风控 RPC 校验，再通过 `TransactionTemplate` 在极短本地事务内原子写入 `orders` + `outbox_event`',
      '实现高并发 Relay 投递器：利用 MySQL 8 / PG 的 `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 100` 让多实例 Relay 并发安全拉取待投递事件（零锁冲突、零重复拉取！）',
      '实现指数退避重试 + 死信告警，在下游积分服务同一事务内插入 `consumed_event` 主键防重 + 加积分，确保即使 Kafka 重复投递 10 次积分也只加 1 次',
      '编写故障注入测试：下单后强行断开 Kafka 10 秒再恢复，验证订单与积分最终 100% 精准一致'
    ],
    starterLang: 'java',
    starterCode: `@Service
public class OrderOutboxService {
    private final TransactionTemplate txTemplate;
    // TODO 1: 注入 OrderRepo, OutboxRepo, RiskRpcClient

    public Order createOrder(CreateOrderCmd cmd) {
        // Step 1: 外部风控 RPC 必须在事务之外执行，绝不占着 DB 连接等网络！
        riskRpcClient.verify(cmd);

        // Step 2: 极短本地事务原子落库订单 + Outbox 事件
        return txTemplate.execute(status -> {
            // TODO 2: insert orders + insert outbox_event(status='NEW')
            return null;
        });
    }
}`,
    verificationCriteria: [
      '启动 3 个 Relay 实例并发扫描 `outbox_event`，通过 `FOR UPDATE SKIP LOCKED` 确认无锁阻塞、无重复投递',
      '人为向 Kafka 重复发送同一条 `event_id` 消息 5 次，下游用户积分表严格只增加一次，无异常堆积'
    ],
    explanation: '为什么大厂更偏爱 Transactional Outbox 而非 XA/Seata？因为它把分布式一致性难题降维成了「本地 ACID 事务 + 至少一次投递 + 消费端幂等」，零全局锁阻塞、吞吐量极高且故障恢复极其简单清晰。',
    solutionCode: `-- 多实例 Relay 无锁竞争抢占待发消息的黄金 SQL (MySQL 8+ / PostgreSQL 9.5+):
SELECT id, event_id, topic, payload
FROM outbox_event
WHERE status = 'NEW' AND next_retry_at <= NOW()
ORDER BY id ASC
LIMIT 100
FOR UPDATE SKIP LOCKED;

-- 消费端绝对幂等写法（与业务更新在同一本地事务内）：
INSERT INTO consumed_event (event_id, consumed_at) VALUES (:eventId, NOW())
ON CONFLICT (event_id) DO NOTHING; -- MySQL 用 INSERT IGNORE
-- 若影响行数 == 0，说明已处理过，直接 COMMIT 并 ACK Kafka！`
  },
  {
    id: 'proj-m8-02',
    moduleId: 'mod8',
    chapterId: 'spring-transactional-pitfalls',
    type: 'project',
    difficulty: '高级',
    estimatedTime: '3 小时',
    source: 'Spring 事务踩坑与 HikariCP 死锁修复靶场',
    title: '项目 16：修复一份潜伏着 6 大生产毒瘤的 Spring Boot + JPA/MyBatis 订单服务（N+1、连接池死锁、自调用失效）',
    techStack: ['Spring Boot 3/4', 'HikariCP', 'JPA / MyBatis', 'JUnit 5', 'Testcontainers'],
    background: '你接手了一个线上频繁报 `HikariPool-1 - Connection is not available, request timed out` 且偶发脏数据的遗留订单模块。请搭建该模块并编写自动化集成测试，逐一复现并根治全部 6 个经典坑点！',
    milestones: [
      '复现并修复 Bug 1：外层 `REQUIRED` 事务调用内层 `REQUIRES_NEW` 审计日志写入，当 `HikariCP maximumPoolSize = 5` 且 5 个并发请求同时进入时触发 100% 连接池自死锁！',
      '复现并修复 Bug 2：类内部 `this.saveOrder()` 自调用导致 `@Transactional` 静默失效，以及 `throws IOException` 受检异常未配 `rollbackFor = Exception.class` 导致部分提交',
      '复现并修复 Bug 3：Spring Data JPA 开启默认 `open-in-view=true` 并在 Controller 渲染时触发 1+100 次 `N+1` 查询——改为 `open-in-view=false` + `JOIN FETCH` DTO 投影',
      '复现并修复 Bug 4：在事务未提交时就发 Kafka 消息 / 删 Redis 缓存，导致消费者读不到刚插入的行——改为 `TransactionSynchronizationManager.registerSynchronization(afterCommit)`'
    ],
    starterLang: 'java',
    starterCode: `// 潜伏 4 个经典生产 Bug 的反面教材代码，请逐一重构修复：
@Service
public class LegacyOrderService {
    @Transactional // Bug A: 默认只回滚 RuntimeException
    public void placeOrder(OrderReq req) throws IOException {
        saveOrder(req);
        auditService.writeLogInNewTx(req); // Bug B: REQUIRES_NEW 挂起外层连接再借新连接 -> 小连接池必死锁！
        kafkaTemplate.send("order-created", req.orderId()); // Bug C: 事务还没提交就发 MQ！
        if (req.needExport()) throw new IOException("disk full");
    }
}`,
    verificationCriteria: [
      '集成测试在 `maximumPoolSize=5`、并发 20 线程下 100% 通过无连接池超时',
      '开启 SQL 日志统计：查询 50 条订单及其明细的 SQL 执行条数从 51 条降为严格 1 条（彻底消灭 N+1）'
    ],
    explanation: '`REQUIRES_NEW` 的连接池自死锁是无数中高级 Java 工程师栽过跟头的经典隐蔽 Bug：当池大小 = N 且 N 个请求都占着 1 条连接并同时请求第 2 条 `REQUIRES_NEW` 连接时，全员互相卡死直到 30s 超时雪崩！',
    solutionCode: `// 修复要点：
// 1. 审计日志改为异步解耦或外层事务外执行，绝不在持有连接时嵌套 REQUIRES_NEW 抢同池连接
// 2. 必须声明 rollbackFor = Exception.class
// 3. 事务提交后再执行外部副作用：
TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
    @Override
    public void afterCommit() {
        eventPublisher.publishAsync(orderId);
    }
});`
  },

  // ==================== Module 09: Enterprise End-to-End Cases ====================
  {
    id: 'proj-m9-01',
    moduleId: 'mod9',
    chapterId: 'case-ecommerce-seckill',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '6~8 小时',
    source: '亿级电商高并发秒杀全链路项目实战',
    title: '项目 17：从零实现端到端高并发秒杀系统（Redis Lua 原子预扣 + MQ 削峰 + MySQL 分桶库存 + 压测报告）',
    techStack: ['Java 21', 'Spring Boot', 'Redis Lua', 'Kafka', 'MySQL 8.4', 'wrk / JMeter'],
    background: '把 Java 并发、网络限流、Redis Lua、消息队列与 MySQL 索引行锁全部串联起来！要求实现一个支持 **10,000 并发抢购 100 件爆款商品** 的完整秒杀系统，做到 **绝对零超卖、绝对零少卖、同一用户绝对防重、MySQL CPU 稳如泰山**。',
    milestones: [
      '库存预热：将爆款 SKU 库存拆分为 10 个 MySQL 子桶（`sku_stock_bucket` `bucket_no = 0..9`）消除单行热点锁竞争，并同步预热至 Redis Hash',
      '编写 Redis Lua 原子脚本：单次 RTT 内完成「校验用户是否已购 (`SISMEMBER`) → 校验库存 `>= qty` → `DECRBY` 扣减 → `SADD` 标记已购」，彻底杜绝超卖与重复下单',
      '异步化削峰：Lua 预扣成功后立即投递秒杀订单消息到 Kafka（以 `sku_id` 或 `bucket_no` 为 Key），接口 10ms 内返回「排队中」',
      '消费者幂等落库：建唯一索引 `UNIQUE(activity_id, user_id)` 防重复消费，使用 `UPDATE sku_stock_bucket SET stock = stock - 1 WHERE sku_id=? AND bucket_no=? AND stock >= 1` 兜底',
      '实现 15 分钟未支付自动关单回补（MySQL 库存回加 + Redis 库存与已购集合回滚）+ 定时对账脚本，并用 `wrk` / JMeter 进行 1 万并发压测输出完整报告'
    ],
    starterLang: 'lua',
    starterCode: `-- 秒杀原子预扣减 Lua 脚本骨架
-- KEYS[1]: stockKey (e.g. seckill:stock:1001)
-- KEYS[2]: boughtSetKey (e.g. seckill:bought:1001)
-- ARGV[1]: userId, ARGV[2]: qty
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then
    return -1 -- 重复抢购
end
-- TODO: 读取当前库存，若不足返回 -2；否则 DECRBY 扣减并 SADD 写入已购集合返回 1`,
    verificationCriteria: [
      '10,000 并发线程（含 2,000 个恶意重复 UserId）争抢 100 件库存，压测结束后：MySQL `orders` 表严格等于 100 条、无重复 `user_id`、所有桶剩余库存之和严格等于 0、Redis 剩余库存等于 0',
      '对比单行库存 vs 10 分桶库存下的 MySQL 落库 TPS，验证热点行锁拆分带来的数倍吞吐提升'
    ],
    explanation: '秒杀架构的精髓是「漏斗层层拦截 + 读多写少内存化 + 写少落库异步化 + 终态对账兜底」。这个项目完成后，足以作为你后端简历上最硬核的架构作品之一！',
    solutionCode: `-- 完整秒杀原子预扣减 Lua 脚本
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then
    return -1
end
local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
local qty = tonumber(ARGV[2])
if stock < qty then
    return -2
end
redis.call('DECRBY', KEYS[1], qty)
redis.call('SADD', KEYS[2], ARGV[1])
return 1`
  },
  {
    id: 'proj-m9-02',
    moduleId: 'mod9',
    chapterId: 'case-fintech-ledger',
    type: 'project',
    difficulty: '专家',
    estimatedTime: '6~8 小时',
    source: '金融级复式记账与 SaaS RLS 多租户双核项目',
    title: '项目 18：实现零误差复式记账转账引擎（防 AB-BA 死锁 + 热点子户分桶 + PG RLS 租户隔离）',
    techStack: ['Java 21', 'PostgreSQL 17/18', 'Row-Level Security', 'Double-Entry Ledger', 'JUnit 5'],
    background: '金融级系统最核心的两大底线是「每一分钱必须有借必有贷、借贷必相等」和「任何代码 Bug 都绝不能泄露其他租户的账务数据」。请基于 PostgreSQL 实现一个企业级复式记账 + 多租户隔离核心账务引擎。',
    milestones: [
      '设计复式记账三表：`accounts(id, tenant_id, balance_fen BIGINT CHECK (balance_fen >= 0))`、`journal_tx(id, tenant_id, idempotency_key UNIQUE)`、`ledger_entries(tx_id, account_id, direction DEBIT/CREDIT, amount_fen BIGINT)`（全程用 `BIGINT` 分单位，禁用 `FLOAT/DOUBLE`）',
      '实现无死锁并发转账：无论外部传入 `(A→B)` 还是 `(B→A)`，服务端严格按 `Math.min(fromId, toId)` 先锁小 ID 再锁大 ID（`SELECT ... FOR UPDATE ORDER BY id ASC`）',
      '启用 PostgreSQL Row-Level Security (RLS) 策略 `CREATE POLICY tenant_isolation ON accounts USING (tenant_id = current_setting(\'app.tenant_id\')::int)`，并在 Spring 事务开始时绑定 `SET LOCAL app.tenant_id`',
      '编写日终对账引擎 SQL：校验「所有历史 `ledger_entries` 按 `account_id` 借贷净额汇总 === `accounts.balance_fen`」且「每笔 `journal_tx` 借方总额 === 贷方总额」',
      '压力测试：500 并发线程在 10 个账户间随机互相高频转账 10,000 笔（含双向对冲与重复幂等请求），验证零死锁、零负余额、全系统总资金分毫不差！'
    ],
    starterLang: 'sql',
    starterCode: `CREATE TABLE accounts (
  id BIGINT PRIMARY KEY,
  tenant_id INT NOT NULL,
  balance_fen BIGINT NOT NULL CHECK (balance_fen >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- TODO 1: 在 accounts 上开启 ENABLE/FORCE ROW LEVEL SECURITY 并定义 tenant_id 隔离策略
-- TODO 2: 在 Java 转账方法内按 account_id 升序加排他锁，写入一借一贷两条 ledger_entries 并更新 balance_fen`,
    verificationCriteria: [
      '500 并发双向随机转账 10,000 次：零死锁异常、系统总余额始终与初始资金分毫不差',
      '故意写一条忘记带 `WHERE tenant_id = ?` 的 `SELECT * FROM accounts` 查询，PG RLS 依然严格只返回当前会话租户的数据（零越权！）'
    ],
    explanation: '有序加锁从数学上打破死锁四个必要条件中的「循环等待」，复式记账让账目具备不可篡改的审计追溯能力，而 PostgreSQL RLS 把多租户数据安全从"依赖程序员自觉"升级为"数据库内核强制执法的最后防线"。',
    solutionCode: `-- PostgreSQL 强制多租户隔离（即使表 Owner 也受限需 FORCE）
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_policy ON accounts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::INT)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::INT);

-- 借贷绝对平衡 + 余额实时对账核验 SQL（结果集为空即代表账务 100% 平账！）
SELECT a.id, a.balance_fen,
       COALESCE(SUM(CASE WHEN e.direction='CREDIT' THEN e.amount_fen ELSE -e.amount_fen END), 0) AS ledger_sum
FROM accounts a LEFT JOIN ledger_entries e ON a.id = e.account_id
GROUP BY a.id, a.balance_fen
HAVING a.balance_fen <> COALESCE(SUM(CASE WHEN e.direction='CREDIT' THEN e.amount_fen ELSE -e.amount_fen END), 0);`
  }
];
