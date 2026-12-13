// Module 03: Java 高并发编程与分布式同步实战
export default {
  id: 'mod3',
  number: '03',
  title: 'Java 高并发编程与分布式同步实战',
  subtitle: '吃透 JMM、AQS、线程池治理、虚拟线程与分布式防超卖核心架构',
  icon: '⚡',
  level: '核心突破',
  estimatedHours: 16,
  books: [
    { title: 'Java并发编程实战 (JCIP)', author: 'Brian Goetz et al.', chapters: 'Ch.3, Ch.6-Ch.8, Ch.10, Ch.15-Ch.16' },
    { title: 'Java并发编程的艺术', author: '方腾飞等', chapters: 'Ch.3-Ch.9' },
    { title: '数据密集型应用系统设计 (DDIA)', author: 'Martin Kleppmann', chapters: 'Ch.8 Fencing Token' }
  ],
  chapters: [
    // =========================================================================
    // Chapter 9: JMM 内存模型、Happens-Before 与无锁 CAS
    // =========================================================================
    {
      id: 'jmm-volatile-cas',
      title: '9. JMM 内存模型、Happens-Before 与无锁 CAS',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '从 CPU Store Buffer 与 MESI 硬件缓存架构出发，彻底吃透 JMM 内存模型、Happens-Before 偏序规则、volatile 内存屏障、伪共享 @Contended 与无锁 CAS/LongAdder 核心原理。',
      tags: ['JMM', 'Happens-Before', 'volatile', 'CAS', 'False Sharing', 'LongAdder'],
      books: ['《Java并发编程实战 (JCIP)》Ch.3, Ch.15-Ch.16', '《Java并发编程的艺术》Ch.3'],
      enterpriseContext: '高并发撮合交易、实时风控计数与动态配置热更新中，一个遗漏的 volatile、隐蔽的缓存行伪共享，或高竞争场景下误用 AtomicLong，都可能引发偶发空指针、脏读，甚至让 64 核服务器吞吐暴跌数倍。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、硬件缓存架构（MESI / Store Buffer）与 JMM 抽象',
          blocks: [
            {
              type: 'text',
              content: '现代多核 CPU 的运算速度比主内存（DRAM）访问快 **200 倍以上**（L1 Cache 约 1ns，主内存约 60~100ns）。为了填平速度鸿沟，每个 CPU 核心都配备了独占的 **L1/L2 Cache** 与共享的 **L3 Cache**，并通过 **MESI 缓存一致性协议**（Modified / Exclusive / Shared / Invalid）保证多核间同一缓存行（Cache Line，通常 64 字节）的最终一致性。\n\n然而，严格的 MESI 同步等待会拖慢流水线：当 Core 0 修改一个处于 `Shared` 状态的缓存行时，必须先向总线广播 `Invalidate` 消息，并阻塞等待所有其他核心返回 `Invalidate Ack` 才能写入。为了消除这种同步停顿，CPU 硬件工程师引入了两个关键异步缓冲区：**Store Buffer（写缓冲）** 与 **Invalidate Queue（失效队列）**。正是这两个硬件优化，直接催生了多核编程的**可见性**与**有序性（写读重排序）**难题。'
            },
            {
              type: 'diagram',
              title: '图 9-1：多核 CPU 缓存异步缓冲结构 vs JMM 抽象模型',
              content: `  物理硬件层（多核 CPU 缓存架构）                     JMM 规范抽象层（JVM 跨平台契约）
  +-------------------+    +-------------------+     +-----------------+    +-----------------+
  |     CPU Core 0    |    |     CPU Core 1    |     |    Thread A     |    |    Thread B     |
  |   [ Registers ]   |    |   [ Registers ]   |     |  +-----------+  |    |  +-----------+  |
  | [ Store Buffer ]  |    | [ Store Buffer ]  |     |  | Working   |  |    |  | Working   |  |
  |    (异步缓冲写)    |    |    (异步缓冲写)    |     |  | Memory    |  |    |  | Memory    |  |
  |  [ L1/L2 Cache ]  |    |  [ L1/L2 Cache ]  |     |  | (副本抽象) |  |    |  | (副本抽象) |  |
  | [Invalidate Queue]|    | [Invalidate Queue]|     |  +-----+-----+  |    |  +-----+-----+  |
  +---------+---------+    +---------+---------+     +--------|--------+    +--------|--------+
            |    MESI Cache Bus      |                        |    JMM 控制协议       |
            +-----------+------------+                        +----------+-----------+
                        |                                                |
              +---------v---------+                            +---------v---------+
              |  Shared L3 Cache  |                            |    Main Memory    |
              |   & Main Memory   |                            | (堆内存共享变量)   |
              +-------------------+                            +-------------------+`
            },
            {
              type: 'text',
              content: '当 Core 0 执行 `a = 1; int r1 = b;` 时，写操作 `a = 1` 会先落入 Core 0 私有的 **Store Buffer**（无需等待其他核回执），Core 0 立即执行后续读指令 `r1 = b`（可能从旧缓存读到 `0`）；此时从 Core 1 的视角看，`r1 = b` 仿佛排在了 `a = 1` 之前——这就是 x86-TSO 架构下唯一允许的硬件重排：**Store-Load 重排序**。而在 ARM64（如 AWS Graviton、Apple Silicon）弱内存模型下，连 Load-Load、Load-Store、Store-Store 都可能发生乱序。\n\n**Java 内存模型（JMM，JSR-133）** 并不是物理内存区域的划分（别与 JVM 运行时数据区混淆！），而是一套**屏蔽不同 CPU 架构（x86/ARM/PowerPC）与 JIT 编译器重排差异的跨平台规范**。它规定所有共享变量逻辑上存储于主内存，每个线程拥有抽象的“工作内存”（对应寄存器、L1/L2 缓存与 Store Buffer），并通过 `volatile`、`synchronized`、`final` 与 `VarHandle` 精确控制何时必须插入**内存屏障（Memory Barrier）**来刷新缓冲区、禁止特定重排序。'
            },
            {
              type: 'table',
              title: '表 9-1：并发编程三大核心问题与底层成因对照',
              headers: ['并发问题', '本质表现', '底层根因', 'Java 核心保障手段'],
              rows: [
                ['原子性 (Atomicity)', '复合操作（如 i++）被线程切换打断导致丢失更新', '单条高级语句对应多条字节码与 CPU 指令，操作系统基于时间片抢占调度', 'synchronized、ReentrantLock、CAS / Atomic*、LongAdder'],
                ['可见性 (Visibility)', '线程 A 修改了共享变量，线程 B 迟迟读不到最新值', 'CPU Store Buffer 延迟刷写、Invalidate Queue 延迟失效、JIT 将变量提升至寄存器循环缓存', 'volatile、synchronized、Lock、final（初始化安全）'],
                ['有序性 (Ordering)', '代码执行效果与源码书写顺序不一致（如 DCL 读到半初始化对象）', 'javac/JIT 编译器重排、CPU 指令级乱序发射、Store Buffer 导致的内存系统重排', 'volatile 内存屏障、Happens-Before 规则、VarHandle Acquire/Release']
              ]
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 面试高频陷阱：既然硬件有 MESI 缓存一致性协议，为什么还需要 volatile？',
              content: '这是一个能立刻区分“背八股”与“懂底层”的问题。**MESI 只保证缓存行本身在总线上的一致性，但管不了 Store Buffer 和 Invalidate Queue 的异步延迟，更管不了 JIT 编译器的优化！** 在 HotSpot Server 模式下，对于非 `volatile` 的循环标记 `while (!stop) {}`，JIT（C2）会直接执行**循环外提（Hoisting）**把 `stop` 缓存在寄存器中，编译为 `if (!stop) { while(true){} }`，即便其他核通过 MESI 刷写了主内存，当前线程也永远不会再去读内存，直接死循环！'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、Happens-Before 偏序规则与 volatile 内存屏障底层',
          blocks: [
            {
              type: 'text',
              content: '如果让业务开发者去记忆复杂的 CPU 屏障和重排序矩阵，并发程序将几乎无法编写。因此 JSR-133 提出了面向程序员的顶层契约——**Happens-Before（先行发生）规则（JLS §17.4.5）**。\n\n切记：`A happens-before B` **并不代表物理时钟上 A 必须先于 B 执行**，而是 JMM 给出的**可见性与语义顺序承诺**：只要满足 `A hb B`，操作 A 的全部写入结果对操作 B **保证可见**；只要不违背这一结果（as-if-serial），编译器和处理器依然可以自由重排以追求极致性能。'
            },
            {
              type: 'table',
              title: '表 9-2：JMM 核心 Happens-Before 偏序规则实战速查',
              headers: ['规则名称', '精确语义', '典型工程落地场景'],
              rows: [
                ['程序次序规则', '同一线程内，按控制流顺序书写在前的操作 hb 书写在后的操作', '单线程内允许无数据依赖重排，但对外表现严格遵循 as-if-serial'],
                ['监视器锁规则', '对同一个锁的 unlock 操作 hb 随后对该锁的 lock 操作', 'synchronized / ReentrantLock 临界区内所有修改对下一个抢到锁的线程全部可见'],
                ['volatile 变量规则', '对一个 volatile 变量的写操作 hb 随后对该变量的读操作', '状态标记开关、配置对象引用安全发布（发布-订阅内存屏障）'],
                ['线程启动规则', '主线程调用 t.start() 之前的所有写操作 hb 线程 t 内的任意操作', '主线程初始化好上下文对象后再启动子线程，无需额外同步即可安全读取'],
                ['线程终止规则', '线程 t 内的所有操作 hb 其他线程从 t.join() 返回后的所有操作', '多线程分片计算完成后，主线程 join() 汇总结果无需额外加锁'],
                ['传递性规则', '若 A hb B 且 B hb C，则必然有 A hb C', '最核心组合技：普通变量写入 -> volatile 写 -> volatile 读 -> 读取普通变量（Piggybacking 搭便车同步）']
              ]
            },
            {
              type: 'text',
              content: '为了实现 `volatile` 的可见性与有序性，JMM 采用**保守策略**在字节码/机器码生成阶段插入 4 类逻辑内存屏障：\n1. **volatile 写之前**插入 `StoreStore` 屏障（确保前面所有普通写已刷新，禁止与 volatile 写重排）；\n2. **volatile 写之后**插入 `StoreLoad` 屏障（全能屏障，禁止 volatile 写与后续任何读写重排，**开销最大**）；\n3. **volatile 读之后**插入 `LoadLoad` 屏障与 `LoadStore` 屏障（禁止后续普通读写越过 volatile 读提前执行）。\n\n落地到具体硬件上：在 **x86-64**（强内存模型 TSO）中，天然不会发生 LoadLoad、LoadStore、StoreStore 重排，因此这三者全部退化为空操作（仅阻止编译器重排），只有 `StoreLoad` 会生成带 `lock` 前缀的汇编指令——HotSpot 使用的是 **`lock addl $0x0, (%rsp)`**（对栈顶加 0 的空操作，借助 `lock` 前缀强制排空 Store Buffer 并触发缓存行一致性广播，比 `mfence` 延迟更低）。而在 **ARM64** 架构上，JIT 会生成 `stlr`（Store-Release）和 `ldar`（Load-Acquire）指令来提供精确的单向屏障。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 9-1：volatile++ 非原子性剖析 & 生产级 DCL 单例模式',
              content: `// 1. 为什么 volatile 无法保证 count++ 的原子性？
public class VolatileNotAtomicDemo {
    // volatile 只能保证每次读取到最新值、写入后立即刷出，但无法把“读-改-写”锁成一个不可分割的动作
    private volatile int count = 0;

    public void increment() {
        // 对应 4 条字节码：
        //   getfield count  (线程 A 读到 10，线程 B 也读到 10)
        //   iconst_1
        //   iadd            (各自在操作数栈算出 11)
        //   putfield count  (A 写回 11，B 也写回 11 -> 丢了一次自增！)
        count++;
    }
}

// 2. 双重检查锁定（DCL）单例：为什么必须加 volatile？
public final class ConfigCenterClient {
    // 【核心】若去掉 volatile，对象创建可能发生指令重排，导致其他线程拿到“半初始化对象”！
    private static volatile ConfigCenterClient instance;

    private final String endpoint;
    private final int timeoutMs;

    private ConfigCenterClient() {
        this.endpoint = "https://cfg.internal.example.com";
        this.timeoutMs = 3000;
    }

    public static ConfigCenterClient getInstance() {
        // 局部变量缓存一次 volatile 读，减少重复内存屏障开销（Effective Java #83 推荐技巧）
        ConfigCenterClient localRef = instance;
        if (localRef == null) {
            synchronized (ConfigCenterClient.class) {
                localRef = instance;
                if (localRef == null) {
                    // new ConfigCenterClient() 在底层分为 3 步：
                    //   1) 分配堆内存空间 (memory = allocate())
                    //   2) 执行构造方法初始化字段 (ctorInstance(memory))
                    //   3) 将 instance 引用指向该内存地址 (instance = memory)
                    // 无 volatile 时步骤 2 和 3 可能重排：线程 A 执行完 1->3 后，
                    // 线程 B 在外层判空看到 localRef != null，直接返回尚未初始化完的对象（endpoint == null）！
                    instance = localRef = new ConfigCenterClient();
                }
            }
        }
        return localRef;
    }
}`
            },
            {
              type: 'callout',
              variant: 'book',
              title: '📚 《JCIP》Ch.16.2.4 安全发布与 final 域的 Freeze 魔法',
              content: '除了 `volatile` 与锁，JMM 对 **`final` 域**提供了特殊的**初始化安全性（Initialization Safety）**保证：编译器会在构造函数返回前插入 `StoreStore` 屏障（Freeze），确保只要 `this` 引用没有在构造过程中“逸出（Escape）”，任意线程读到该对象引用时，其所有 `final` 字段（以及通过 `final` 引用的对象初始状态）都必然已经构造完成且立即可见，甚至不需要额外同步！这也是 `String` 和不可变配置快照在并发场景下绝对线程安全的底层基石。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、伪共享（False Sharing）与 @Contended 缓存行填充',
          blocks: [
            {
              type: 'text',
              content: 'CPU 缓存与主内存交换数据的最小单位不是 1 个字节或 1 个 `long`，而是 **缓存行（Cache Line，主流 x86/ARM64 为 64 字节，Apple M 系列部分缓存高达 128 字节）**。\n\n**伪共享（False Sharing）** 是高并发低延迟系统里最隐蔽的性能杀手：两个逻辑上毫无关系的 `volatile` 热点变量 `varA` 和 `varB`（比如环形队列的 `head` 和 `tail` 指针，或者数组中相邻的两个计数器），仅仅因为内存地址挨在一起，**被加载到了同一个 64 字节缓存行中**。当 Core 0 频繁修改 `varA` 时，MESI 协议会将整个 64 字节缓存行置为 `Modified` 并使 Core 1 的副本 `Invalid`；Core 1 读取或修改 `varB` 时被迫触发 L1/L2 Cache Miss 重新拉取缓存行，反过来又让 Core 0 失效——两个核心在总线上演**缓存行乒乓（Cache Line Ping-Pong）**，吞吐量往往断崖式下跌 **5~10 倍**！'
            },
            {
              type: 'diagram',
              title: '图 9-2：伪共享（Cache Line Ping-Pong）vs 缓存行填充隔离',
              content: `  【伪共享灾难：varA 与 varB 同处一个 64B Cache Line】
  +-------------------------------------------------------------------+
  |  64-Byte Cache Line: [ header(12B) | varA(8B) | varB(8B) | ... ]  |
  +-----------------------------------+----------+--------------------+
                 ^                                       ^
                 | Core 0 写 varA -> 整行置 M             | Core 1 写 varB -> 被迫 Miss，
                 | 广播 Invalidate 令 Core 1 失效!        | 重新拉取整行并令 Core 0 失效!
                 +============= 总线乒乓风暴 (5x~10x 退化) =============+

  【@Contended / 缓存行填充隔离：独立占据不同 Cache Line】
  +-------------------------------+     +-------------------------------+
  | Cache Line #1 (64B)           |     | Cache Line #2/3 (隔离 128B)    |
  | [ 128B Padding | varA(8B) ]   |     | [ 128B Padding | varB(8B) ]   |
  +---------------+---------------+     +---------------+---------------+
                  ^                                     ^
             Core 0 独占 (E/M)                     Core 1 独占 (E/M)
             零总线失效！零 Cache Miss！`
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 9-2：伪共享隔离实战（手工 Padding 与 JDK @Contended）',
              content: `import jdk.internal.vm.annotation.Contended; // JDK 9+ 内部路径（JDK 8 为 sun.misc.Contended）

public class FalseSharingMitigation {

    // 方式 1：Disruptor / Netty 经典的类继承手工填充（避免被 JIT 无用字段消除）
    // 为什么通常前后填充 128 字节而不是 64 字节？
    // 因为 Intel CPU L2 空间预取器（Adjacent Cache-Line Prefetcher）会自动把相邻一对 64B 行一起预取！
    static class LhsPadding {
        protected long p1, p2, p3, p4, p5, p6, p7;
        protected long p8, p9, p10, p11, p12, p13, p14, p15;
    }

    static class PaddedCounter extends LhsPadding {
        public volatile long value; // 独占缓存行
    }

    static class RhsPadding extends PaddedCounter {
        protected long p16, p17, p18, p19, p20, p21, p22;
        protected long p23, p24, p25, p26, p27, p28, p29, p30;
    }

    // 方式 2：JDK 内置 @Contended 注解（自动在字段前后各填充 128 字节）
    // 注意：业务代码使用需加 JVM 参数：
    //   -XX:-RestrictContended --add-exports java.base/jdk.internal.vm.annotation=ALL-UNNAMED
    public static class ContendedMetrics {
        @Contended("order")
        public volatile long orderSuccessCount;

        @Contended("payment")
        public volatile long paymentSuccessCount;
    }
}`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业级开源框架中的真实应用',
              content: '你可以直接在源码中看到伪共享治理的身影：JDK 的 `Thread` 类中用于 `ThreadLocalRandom` 的 `threadLocalRandomSeed`、`threadLocalRandomProbe`、`threadLocalRandomSecondarySeed` 三个字段统一标注了 `@Contended("tlr")`；`ConcurrentHashMap` 和 `LongAdder` 的内部类 `CounterCell` / `Cell` 均标注了 `@Contended`；高频金融撮合引擎 **LMAX Disruptor** 的 `RingBuffer` 游标与 **JCTools/Netty** 的 `MpscArrayQueue` 生产者/消费者索引则通过 128B 类层次填充把单机吞吐推向千万级 TPS。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、无锁 CAS、ABA 问题与 LongAdder 分段累加架构',
          blocks: [
            {
              type: 'text',
              content: '**CAS（Compare-And-Swap，比较并交换）** 是整个 `java.util.concurrent`（JUC）无锁算法与 AQS 队列的底层原语。它包含三个操作数：内存地址 `V`、预期旧值 `A`、目标新值 `B`——仅当 `*V == A` 时，原子性地将 `*V` 更新为 `B` 并返回 `true`，否则不做修改返回 `false`。\n\n在 HotSpot 底层，`AtomicInteger.compareAndSet()`（JDK 9+ 推荐通过 `VarHandle` 替代 `Unsafe`）会调用 C++ `Atomic::cmpxchg`，最终编译为 x86 指令 **`lock cmpxchg`**。现代 CPU 执行 `lock` 前缀时，并非直接锁死整个系统总线（Bus Lock，开销极大），而是优先采用**缓存锁（Cache Lock）**：若操作数完整位于单个缓存行且已被缓存在本地 L1/L2 中，CPU 只需借助 MESI 协议独占该缓存行即可完成原子修改，不阻塞其他核心访问无关内存。'
            },
            {
              type: 'text',
              content: '尽管 CAS 避免了线程上下文切换，但在工程落地中存在三大经典挑战：\n1. **ABA 问题**：线程 1 读到地址值为 `A`，准备 CAS 改为 `C`；期间线程 2 将值从 `A -> B -> A`。线程 1 的 CAS 误以为从未变动而成功提交。在简单计数中无害，但在**无锁链表/无锁栈（Treiber Stack）** 中会导致指针悬垂或链表断裂！解法是使用带版本号的 **`AtomicStampedReference`**（或带布尔标记位的 `AtomicMarkableReference`）。\n2. **高并发单点自旋风暴**：当 64 个线程同时对同一个 `AtomicLong` 执行 `incrementAndGet()` 时，每轮只有一个线程 CAS 成功，其余 63 个线程全部失败自旋重试并引发剧烈缓存行失效。\n3. **多变量复合原子性受限**：单次 CAS 只能保护一个变量，多字段联合更新需封装为不可变对象配合 `AtomicReference`，或退回到锁机制。'
            },
            {
              type: 'diagram',
              title: '图 9-3：AtomicLong 单点 CAS 竞争 vs LongAdder (Striped64) 分段无锁架构',
              content: `  【AtomicLong：高并发单点自旋风暴】              【LongAdder (Striped64)：化整为零分段累加】
  Thread 1 ──┐                                    Thread 1 ──(hash probe)──> Cell[0] (@Contended)
  Thread 2 ──┼──> [ 单一 volatile long value ]    Thread 2 ──(hash probe)──> Cell[1] (@Contended)
  Thread 3 ──┤     (64 线程同时 CAS 争抢同一行)    Thread 3 ──(hash probe)──> Cell[2] (@Contended)
  ...        │     98% 失败空转，CPU 打满          Thread 4 ──(无竞争快路径)─> base (volatile long)
  Thread 64 ─┘                                    ────────────────────────────────────────────────
                                                  读取时 sum() = base + Cell[0] + Cell[1] + Cell[2]`
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 9-3：AtomicStampedReference 防 ABA + VarHandle 现代无锁写法',
              content: `import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.util.concurrent.atomic.AtomicStampedReference;
import java.util.concurrent.atomic.LongAdder;

public class LockFreePatterns {

    // 1. AtomicStampedReference：引入单调递增版本号彻底根治 ABA
    private final AtomicStampedReference<String> accountState =
            new AtomicStampedReference<>("ACTIVE", 1);

    public boolean freezeAccountSafely() {
        int[] stampHolder = new int[1];
        String current = accountState.get(stampHolder); // 一次原子读取引用与版本号
        int expectedStamp = stampHolder[0];
        if (!"ACTIVE".equals(current)) {
            return false;
        }
        // 只有引用为 "ACTIVE" 且版本号精确等于 expectedStamp 才允许变更为 "FROZEN"
        return accountState.compareAndSet("ACTIVE", "FROZEN", expectedStamp, expectedStamp + 1);
    }

    // 2. JDK 9+ VarHandle：替代 Unsafe 与 Atomic*FieldUpdater，零反射装箱开销且支持精细内存序
    private volatile int status = 0;
    private static final VarHandle STATUS_VH;

    static {
        try {
            STATUS_VH = MethodHandles.lookup()
                    .findVarHandle(LockFreePatterns.class, "status", int.class);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    public boolean casStatus(int expect, int update) {
        return STATUS_VH.compareAndSet(this, expect, update);
    }

    // 3. 高并发写多读少统计（如网关 QPS、限流计数）：首选 LongAdder
    private final LongAdder requestCounter = new LongAdder();

    public void onRequest() {
        requestCounter.increment(); // 低竞争改 base，高竞争分散到 @Contended Cell[]
    }

    public long approxTotalRequests() {
        // 注意：sum() 遍历 cells 时未加全局锁，返回的是弱一致性近似快照
        return requestCounter.sum();
    }
}`
            },
            {
              type: 'table',
              title: '表 9-3：高并发计数/原子更新组件选型矩阵',
              headers: ['组件', '底层原理', '强一致性读取', '高竞争写入吞吐', '最佳适用场景'],
              rows: [
                ['AtomicLong', '单一 volatile long + CAS 自旋', '强一致', '差（并发 > 8 核剧烈退化）', '全局唯一序列号发号器、强一致库存/余额扣减'],
                ['LongAdder', 'base + 动态扩容 @Contended Cell[]', '弱一致（sum 非原子快照）', '极高（10x+ 优于 AtomicLong）', 'Prometheus 监控指标、网关 QPS 统计、限流计数'],
                ['LongAccumulator', 'Striped64 通用化，支持自定义二元函数（如 max/min）', '弱一致', '极高', '实时追踪最大延迟（max RT）、自定义归约统计'],
                ['VarHandle', 'JVM 内联方法句柄，支持 Plain/Opaque/Release-Acquire/Volatile 内存序', '按需精确控制', '极高（无对象包装头开销）', '高性能框架/并发数据结构底层（替代 Unsafe）']
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么在 x86 平台上反汇编 volatile 写操作，看到的是 `lock addl $0x0, (%rsp)` 而不是标准全屏障指令 `mfence`？',
                  a: '这是 HotSpot C2 编译器的经典微架构优化。在 Intel/AMD 处理器上，`mfence` 是非常沉重的串行化指令，会阻塞流水线；而 `lock addl $0x0, (%rsp)` 对当前线程私有栈顶地址做加 0 操作（几乎 100% 命中 L1 Cache 且无跨核争用），借用 `lock` 前缀自带的全内存屏障语义（排空 Store Buffer 并阻止重排），实测延迟显著低于 `mfence`（约 15~20 个时钟周期 vs 30+ 周期）。'
                },
                {
                  q: '既然 LongAdder 这么快，为什么不能用它来生成全局唯一递增 ID 或做严格配额扣减？',
                  a: '因为 `LongAdder` 的设计哲学是**写优先、最终一致**。`increment()` 没有返回值，而 `sum()` 方法在遍历累加 `base + cells[i]` 的过程中并没有加全局锁——在遍历到 `cells[3]` 时 `cells[0]` 可能又被其他线程修改了，因此 `sum()` 不是线性一致性的精确快照，无法实现 `getAndIncrement()` 级别的唯一性分配或精确边界拦截。这类场景必须用 `AtomicLong` 或分段发号（如每次从 `AtomicLong` 批量预分配 1000 个号段）。'
                },
                {
                  q: '相比旧版的 `AtomicIntegerFieldUpdater`，JDK 9+ 引入的 `VarHandle` 有哪些压倒性优势？',
                  a: '第一，性能更好：`VarHandle` 直接由 JVM MethodHandle 体系深度内联，避免了反射字段校验开销，且支持原生数组元素和 `ByteBuffer` 视图的原子操作；第二，内存语义更精细：除强一致的 `volatile` 模式外，还提供类似 C++11 的 `getOpaque/setOpaque`、`getAcquire/setRelease`、`weakCompareAndSetPlain`，在 ARM64 平台上可以省略多余的昂贵全屏障，显著提升无锁数据结构性能。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 10: AQS 源码深度剖析与锁升级机制
    // =========================================================================
    {
      id: 'aqs-locks-internals',
      title: '10. AQS 源码深度剖析与锁升级机制',
      difficulty: '专家',
      readTime: '32 分钟',
      summary: '深入 HotSpot ObjectMonitor 与锁升级演进（含 JEP 374 废弃偏向锁），逐行拆解 AQS 的 state、CLH 队列与 LockSupport 机制，并掌握 ReentrantLock、读写锁与 StampedLock 实战边界。',
      tags: ['synchronized', 'ObjectMonitor', 'AQS', 'ReentrantLock', 'ReentrantReadWriteLock', 'StampedLock'],
      books: ['《Java并发编程的艺术》Ch.2, Ch.5', '《Java并发编程实战 (JCIP)》Ch.13-Ch.14'],
      enterpriseContext: '高并发缓存重建、规则引擎热刷新与核心账务同步中，不理解锁升级撤销 STW、AQS 队列调度或误踩 StampedLock 不可重入与读写锁升级死锁陷阱，往往会在流量洪峰时引发全服线程 BLOCKED/WAITING 级联雪崩。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、synchronized 底层 ObjectMonitor、锁升级与 JEP 374 演进',
          blocks: [
            {
              type: 'text',
              content: 'Java 中任意对象都可以作为 `synchronized` 的监视器锁，秘密藏在 HotSpot 对象头的 **Mark Word（64 位 JVM 占 8 字节）** 中。在字节码层面，同步代码块由 `monitorenter` 与成对的 `monitorexit`（含异常退出路径）指令实现，同步方法则通过方法访问标志 `ACC_SYNCHRONIZED` 隐式触发。\n\nJDK 6 引入了著名的**锁升级机制（无锁 -> 偏向锁 -> 轻量级锁 -> 重量级锁）**，但请务必更新认知：**从 JDK 15 起，JEP 374 已默认禁用并废弃偏向锁（`-XX:-UseBiasedLocking`），并在后续 JDK 18+ 中逐步移除了偏向锁实现！** 为什么当年风光无限的偏向锁会被淘汰？因为偏向锁原本是为 JDK 1.0 时代 `Vector`/`Hashtable` 等单线程误用同步集合设计的；在现代高并发微服务中，锁往往被线程池多线程交替访问，**偏向锁撤销（Revocation）必须触发全局 Safepoint（STW）** 暂停所有业务线程检查栈帧，造成的尾延迟毛刺（P999 抖动）远大于省下的那点 CAS 开销，且极大地复杂化了 HotSpot 同步子系统维护。'
            },
            {
              type: 'table',
              title: '表 10-1：64-bit HotSpot 对象头 Mark Word 位结构（含 JEP 374 演进说明）',
              headers: ['锁状态', '高位存储内容（61 / 62 bit）', '偏向位', '锁标志位', '核心机理与 JDK 演进'],
              rows: [
                ['无锁 (Unlocked)', 'unused(25) | identity_hashCode(31) | unused(1) | age(4)', '0', '01', '调用 Object.hashCode() 后写入 31 位哈希值；对象进入轻量级锁时会被暂存'],
                ['偏向锁 (Biased，已废弃)', 'Thread ID(54) | Epoch(2) | unused(1) | age(4)', '1', '01', 'JDK 15 (JEP 374) 默认关闭；撤销需全局 Safepoint STW，已退出历史舞台'],
                ['轻量级锁 (Lightweight)', '指向当前线程栈帧中 Lock Record 的指针 (62 bit)（JDK 22+ 改为每线程 Lock Stack）', '—', '00', '无竞争交替执行时通过 CAS 将 Mark Word 拷贝至栈帧 Displaced Mark Word，零内核态切换'],
                ['重量级锁 (Heavyweight)', '指向堆外 C++ ObjectMonitor 结构体的指针 (62 bit)', '—', '10', '发生多线程真正竞争时膨胀（Inflate），未抢到锁的线程通过 OS mutex 挂起进入 BLOCKED 状态'],
                ['GC 标记 (Marked)', '空 / GC 转发指针 (Forwarding Pointer)', '—', '11', '垃圾回收期用于标记存活或记录对象搬迁后的新地址']
              ]
            },
            {
              type: 'diagram',
              title: '图 10-1：HotSpot ObjectMonitor 重量级锁内部队列流转全景',
              content: `  竞争线程抢锁失败 (CAS 失败)
            │
            v
  +-------------------+    (解锁时若 _EntryList 为空，按策略迁移)    +-------------------+
  |   _cxq (LIFO 栈)  | ─────────────────────────────────────────> |   _EntryList      |
  | (Contention List) |                                            | (候选竞争双向链表) |
  +-------------------+                                            +---------+---------+
                                                                             │ 唤醒出队争抢
                                                                             v
  +-------------------+   调用 obj.wait() 释放锁并挂起             +-------------------+
  |    _WaitSet       | <───────────────────────────────────────── |     _owner        |
  | (WAITING 等待池)  | ─────────────────────────────────────────> | (_recursions 重入) |
  +-------------------+   notify()/notifyAll() 移回 _cxq/_EntryList +-------------------+
                          (注意：唤醒后仍需重新竞争 _owner，非立即执行！)`
            },
            {
              type: 'callout',
              variant: 'info',
              title: '💡 现代 JVM 对 synchronized 的深层优化（含 JDK 24 JEP 491）',
              content: '不要再迷信“synchronized 一定比 ReentrantLock 慢”。HotSpot 对 `synchronized` 做了大量编译器与运行时优化：① **锁消除**（基于逃逸分析，发现 `StringBuffer` 局部对象未逃逸直接干掉锁）；② **锁粗化**（将循环体内连续加解锁合并到循环外）；③ **自适应自旋**（根据上次自旋成功率动态决定空转次数）；④ **JDK 22+ 轻量级锁重构（Lock Stack）与 JDK 24 JEP 491** 彻底解除了 `synchronized` 对虚拟线程的 Carrier Pinning 限制，让 `synchronized` 重新成为高性能简洁首选之一。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、AQS 核心源码剖析：state、CLH 队列与 LockSupport',
          blocks: [
            {
              type: 'text',
              content: '`AbstractQueuedSynchronizer`（AQS，由并发大师 Doug Lea 操刀）是 `ReentrantLock`、`ReentrantReadWriteLock`、`Semaphore`、`CountDownLatch` 以及 `ThreadPoolExecutor.Worker` 的统一底层框架。它运用**模板方法模式**，将极其复杂的并发队列排队、阻塞唤醒、中断与超时取消逻辑封装在父类中，子类只需通过 CAS 操作一个 **`private volatile int state`** 变量，并按需重写 `tryAcquire`/`tryRelease`（独占模式）或 `tryAcquireShared`/`tryReleaseShared`（共享模式）即可构建出工业级同步器。\n\nAQS 内部维护了一个 **CLH 变体双向链表 FIFO 同步队列**（带有虚拟哨兵头节点 `head` 与尾指针 `tail`）以及零到多个 **ConditionObject 单向条件等待队列**。线程挂起与唤醒不再依赖重量级 monitor，而是直接调用 **`LockSupport.park()` / `LockSupport.unpark(thread)`**（底层对应 Linux `pthread_mutex` + `pthread_cond` 实现的 0/1 二元许可 `permit`）。`LockSupport` 最精妙之处在于**许可可预支**：即使线程 B 在线程 A 调用 `park()` 之前先执行了 `unpark(A)`，线程 A 后续调用 `park()` 也会消费该许可立即返回，绝不会发生传统 `wait/notify` 顺序颠倒导致的永久死等（Lost Wakeup）。'
            },
            {
              type: 'diagram',
              title: '图 10-2：AQS CLH 同步队列与 Condition 等待队列双轨流转',
              content: `  ================== CLH 双向同步队列 (抢锁队列) ==================
  head (哨兵/当前持有锁节点)                     tail
  +-----------+   next    +-----------+   next    +-----------+
  |  Dummy    | --------> |  Node(T2) | --------> |  Node(T3) |
  | status=0  | <-------- |  WAITING  | <-------- |  WAITING  |
  +-----------+   prev    +-----------+   prev    +-----------+
       │                                                ^
       │ T1 调用 cond.await():                          │ T4 调用 cond.signal():
       │ 1. 完全释放 state (保存重入次数)                 │ 将 firstWaiter 摘下，
       │ 2. 包装为 ConditionNode 挂到 Condition 队尾      │ CAS 追加到 CLH tail，等待重新抢锁！
       v                                                │
  ================== ConditionObject 单向条件队列 ==================
  firstWaiter                                     lastWaiter
  +----------------+   nextWaiter   +----------------+
  | CondNode (T1)  | -------------> | CondNode (T5)  |
  +----------------+                +----------------+`
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '🔍 灵魂拷问：为什么 AQS 唤醒后继节点与清理取消节点时，必须从 tail 沿 prev 指针向前遍历？',
              content: '翻开 AQS 入队源码就会恍然大悟！当节点通过 CAS 追加到 `tail` 时，步骤严格是：① `node.prev = oldTail;` ② `CAS(tail, oldTail, node)` ③ `oldTail.next = node;`。**步骤 ② 和 ③ 之间并不是原子的！** 某一瞬间，新节点已经成功成为 `tail`，其 `prev` 指针 100% 已经安全指向前驱，但前驱的 `next` 指针可能尚未赋值仍为 `null`！如果从 `head` 顺着 `next` 向后找，就会漏掉刚入队的新节点导致线程永久无法唤醒；而**从 `tail` 沿着 `prev` 反向回溯，永远能遍历到每一个已入队的节点**（同样在 JDK 17+ 重构后的 `signalNext` / `cleanQueue` 中依然严格遵循 `prev` 强一致拓扑）。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 10-1：基于 AQS 模板方法手写生产规范独占锁（剖析核心契约）',
              content: `import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.AbstractQueuedSynchronizer;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.Lock;

/**
 * 极简不可重入互斥锁（演示 AQS 独占模式标准扩展姿势，类似 ThreadPoolExecutor.Worker）
 */
public class SimpleMutex implements Lock {

    private static final class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean isHeldExclusively() {
            return getState() == 1 && getExclusiveOwnerThread() == Thread.currentThread();
        }

        @Override
        protected boolean tryAcquire(int acquires) {
            assert acquires == 1;
            // 通过 CAS 将 state 从 0 原子变更为 1，成功即获得独占权
            if (compareAndSetState(0, 1)) {
                setExclusiveOwnerThread(Thread.currentThread());
                return true;
            }
            return false; // 返回 false 后，AQS 自动将当前线程包装为 Node 入 CLH 队列并 park()
        }

        @Override
        protected boolean tryRelease(int releases) {
            assert releases == 1;
            if (!isHeldExclusively()) {
                throw new IllegalMonitorStateException("Current thread does not hold the lock");
            }
            setExclusiveOwnerThread(null);
            // 释放锁只需普通 volatile 写 setState(0)，因为当前线程独占锁，且 volatile 写
            // 与后续线程的 CAS/读 state 构成 Happens-Before！
            setState(0);
            return true; // 返回 true 后，AQS 自动 unpark 后继等待节点
        }

        Condition newCondition() {
            return new ConditionObject();
        }
    }

    private final Sync sync = new Sync();

    @Override public void lock() { sync.acquire(1); }
    @Override public void lockInterruptibly() throws InterruptedException { sync.acquireInterruptibly(1); }
    @Override public boolean tryLock() { return sync.tryAcquire(1); }
    @Override public boolean tryLock(long time, TimeUnit unit) throws InterruptedException {
        return sync.tryAcquireNanos(1, unit.toNanos(time));
    }
    @Override public void unlock() { sync.release(1); }
    @Override public Condition newCondition() { return sync.newCondition(); }
}`
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、ReentrantLock 公平锁 vs 非公平锁与生产规范',
          blocks: [
            {
              type: 'text',
              content: '`ReentrantLock` 是 AQS 独占可重入模式的标杆实现：同一线程再次加锁时只需将 `state` 加 1（释放时减 1，减到 0 才真正归还锁）。它的构造器 `new ReentrantLock(boolean fair)` 决定了内部使用 `NonfairSync`（默认）还是 `FairSync`。\n\n两者核心源码差异**仅仅在于抢锁前是否多做一次 `!hasQueuedPredecessors()` 检查**：\n- **非公平锁（NonfairSync）**：新来的线程不管队列里有没有人排队，上来先直接插队 CAS 抢一次 `state`（0 -> 1），抢不到再乖乖入队排队；\n- **公平锁（FairSync）**：严格遵循 FIFO 先来后到，只要 CLH 队列里前面还有等待线程，就绝不插队直接入队。\n\n**为什么 Doug Lea 把非公平锁设为默认？** 因为**唤醒一个被 OS 挂起的线程存在数微秒到数十微秒的上下文切换延迟**。假设线程 A 释放锁并 `unpark` 队列头部的线程 B，就在 B 刚被 OS 调度器唤醒的窗口期内，活跃在 CPU 上的线程 C 刚好进来请求锁：非公平模式下 C 直接拿到锁、飞快执行完几十纳秒的临界区并释放，B 醒来时锁正好又空出来了——**既没多耽误 B，又白赚了一次吞吐，避免了严重的“护航效应（Convoy Effect）”**。只有在对尾延迟公平性有硬要求（严防饥饿）且锁持有时间较长的场景下，才考虑开启公平锁。'
            },
            {
              type: 'table',
              title: '表 10-2：synchronized vs ReentrantLock 企业选型全景对比',
              headers: ['对比维度', 'synchronized', 'ReentrantLock'],
              rows: [
                ['底层实现', 'JVM 字节码指令 + C++ ObjectMonitor（原生语义）', '纯 Java AQS（volatile state + CLH 队列 + LockSupport）'],
                ['锁释放方式', '异常退出代码块时由 JVM 自动释放，绝不会忘解锁', '必须在 finally 块中显式调用 unlock()，遗漏会导致永久死锁'],
                ['公平性选择', '仅支持非公平锁', '默认非公平，支持构造参数切换为严格公平锁'],
                ['可中断与超时', '不可中断，无限阻塞（容易形成无法恢复的死锁）', '支持 lockInterruptibly() 响应中断、tryLock(timeout) 超时放弃防死锁'],
                ['条件等待队列', '单对象仅一个 _WaitSet，notify() 随机唤醒易惊群', '支持创建多个独立 Condition（如 ArrayBlockingQueue 的 notEmpty/notFull 精准唤醒）'],
                ['虚拟线程兼容性', 'JDK 21 存在 Carrier Pinning；JDK 24+ (JEP 491) 已彻底解除', '全版本天然友好，park() 自动卸载虚拟线程不阻塞 Carrier']
              ]
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 生产编码铁律：lock() 必须写在 try 块之外！',
              content: '严禁把 `lock.lock()` 或 `lock.lockInterruptibly()` 写进 `try { ... } finally { lock.unlock(); }` 的 `try` 块第一行！一旦加锁前抛出异常（例如 `InterruptedException` 或 `Error`），当前线程**根本没有拿到锁**，但 `finally` 块依然会被执行并调用 `lock.unlock()`，抛出 `IllegalMonitorStateException` 彻底掩盖原始异常。正确姿势永远是：\n`lock.lock(); try { /* 临界区 */ } finally { lock.unlock(); }`。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、ReentrantReadWriteLock 状态位拆分与 StampedLock 乐观读陷阱',
          blocks: [
            {
              type: 'text',
              content: '在读多写少场景（如本地缓存、路由表、权限树）下，独占锁会让读线程之间互相阻塞。**`ReentrantReadWriteLock`** 极其巧妙地将 AQS 单个 32 位 `int state` **按位一分为二**：\n- **高 16 位（`state >>> 16`）**：记录所有线程持有**读锁（共享锁）**的总次数；\n- **低 16 位（`state & 0x0000FFFF`）**：记录当前独占线程持有**写锁（独占锁）**的重入次数。\n- 每个读线程的重入次数则记录在各自的 `ThreadLocal<HoldCounter>` 中。这也意味着读锁和写锁各自的最大计数上限是 `65535`（`2^16 - 1`）。\n\n**锁降级（支持）vs 锁升级（严禁死锁）**：\n- **锁降级（Write -> Read -> Release Write）**：线程持有写锁修改数据后，**先获取读锁，再释放写锁**。这样在释放写锁瞬间，其他等待写锁的线程仍被挡在外面，确保当前线程能安全读到自己刚写的数据而不被中途篡改。\n- **锁升级（Read -> Write）**：线程持有读锁时直接申请写锁会**立即自死锁**！因为写锁要求“没有任何线程持有读锁（包括自己）”，当前线程既不释放读锁又死等写锁，永无出头之日。'
            },
            {
              type: 'text',
              content: '尽管读写锁允许并发读，但它在高并发读取时仍有隐蔽瓶颈：每个读线程获取/释放读锁时都需要 **CAS 修改共享变量 `state` 的高 16 位**，导致 `state` 所在缓存行在多核间剧烈乒乓，且大量连续读线程容易令写线程**饥饿**。\n\n为此，JDK 8 引入了性能王者 **`StampedLock`**。它在传统写锁、悲观读锁之外，新增了革命性的**乐观读（Optimistic Read）**模式：调用 `long stamp = lock.tryOptimisticRead()` 时**完全不做任何 CAS 写操作**，仅执行一次轻量级 `volatile` 读拿到当前版本号 `stamp`；随后把目标共享字段拷贝到局部变量，再调用 `lock.validate(stamp)` 校验期间是否有写线程修改过版本（插入 `LoadLoad` 屏障）。如果没有写冲突，整个读过程**零锁竞争、零缓存行写入**；一旦校验失败，再优雅降级为悲观读锁重新读取！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 10-2：StampedLock 生产级乐观读降级模板与写锁更新',
              content: `import java.util.concurrent.locks.StampedLock;

/**
 * 高频行情/定价快照容器：99.9% 读，0.1% 写
 */
public class MarketQuoteSnapshot {
    private final StampedLock lock = new StampedLock();
    private double bidPrice;
    private double askPrice;

    public void updateQuote(double newBid, double newAsk) {
        // 注意：StampedLock 不可重入！严禁在此方法内再次调用获取锁的方法
        long stamp = lock.writeLock();
        try {
            this.bidPrice = newBid;
            this.askPrice = newAsk;
        } finally {
            lock.unlockWrite(stamp);
        }
    }

    public double calcSpread() {
        // 1. 尝试乐观读：无锁、无 CAS 写开销
        long stamp = lock.tryOptimisticRead();
        // 2. 必须先把共享字段拷贝到方法栈局部变量（防止校验后再次读到不一致值）
        double currentBid = this.bidPrice;
        double currentAsk = this.askPrice;

        // 3. 校验期间是否有写操作发生（validate 内部包含 LoadLoad 屏障）
        if (!lock.validate(stamp)) {
            // 4. 发生写冲突：降级为悲观读锁（务必使用可中断版本防 JDK 8 interrupt CPU 100% 坑，或升级 JDK 11+）
            stamp = lock.readLock();
            try {
                currentBid = this.bidPrice;
                currentAsk = this.askPrice;
            } finally {
                lock.unlockRead(stamp);
            }
        }
        return currentAsk - currentBid;
    }
}`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 StampedLock 线上 3 大致命陷阱（踩中即 P0 事故）',
              content: '1. **绝对不可重入**：`StampedLock` 不记录持有线程 ID，同一线程连续两次调用 `writeLock()`（哪怕是通过嵌套子方法间接调用）会**当场死锁**！\n2. **不支持 `Condition`**：无法执行 `await()`/`signal()` 条件等待。\n3. **JDK 8 `interrupt()` CPU 100% 飙升 Bug**：在 JDK 8 中，如果线程正阻塞在不可中断的 `readLock()`/`writeLock()` 上，外部调用 `thread.interrupt()` 会唤醒 `Unsafe.park()`，但循环条件因未消费中断标志反复空转，瞬间打满单核 CPU 100%！生产环境要么升级 JDK 11+（已修复），要么始终使用 `readLockInterruptibly()` / `writeLockInterruptibly()`。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '`ReentrantReadWriteLock` 在非公平模式下，是如何防止写线程被源源不断的读线程“饿死”的？',
                  a: '在 `ReentrantReadWriteLock.NonfairSync` 中重写了 `readerShouldBlock()` 方法：它调用 `apparentlyFirstQueuedIsExclusive()` 检查 CLH 同步队列的**第一个真正等待节点（`head.next`）是否是独占写线程**。如果是，新来的读线程即使在非公平模式下也会主动让步进入队列排队（除非该线程本身已持有读锁属于读重入），从而避免写线程被持续插队的读请求永久饥饿。'
                },
                {
                  q: '为什么 `ArrayBlockingQueue` 内部要用 `ReentrantLock` 配两个 `Condition`（`notEmpty` 与 `notFull`），而不是直接用 `synchronized` + `notifyAll()`？',
                  a: '使用单一监视器时，队列满时阻塞的生产者和队列空时阻塞的消费者混在同一个 `_WaitSet` 中。调用 `notify()` 可能误唤醒同类线程导致死锁，调用 `notifyAll()` 又会把全部生产者+消费者一起唤醒引发严重的“惊群效应”与无效上下文切换。拆分出 `notEmpty` 和 `notFull` 两个条件队列后，入队只精准唤醒一个消费者（`notEmpty.signal()`），出队只精准唤醒一个生产者（`notFull.signal()`），彻底消除无效竞争。'
                },
                {
                  q: '锁降级（Write -> Read -> Release Write）过程中，为什么不能先释放写锁再获取读锁？',
                  a: '如果先释放写锁，在“释放写锁”到“获取读锁”的间隙内，另一个写线程 T2 可能抢先获得写锁并把数据改成新值；此时原线程 T1 再获取读锁读到的就是 T2 改过的数据，不再是自己刚刚写入的数据，破坏了业务期望的数据一致性视图。先获取读锁（此时因 T1 持有写锁，必然立刻成功）再释放写锁，能无缝把 T2 拦在门外直到 T1 读完释放读锁。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 11: 线程池生产治理、CompletableFuture 与虚拟线程
    // =========================================================================
    {
      id: 'threadpool-async-loom',
      title: '11. 线程池生产治理、CompletableFuture 与虚拟线程',
      difficulty: '高级',
      readTime: '32 分钟',
      summary: '吃透 ThreadPoolExecutor 执行链路与动态调优、破解 CompletableFuture 父子同池死锁、根治 ThreadLocal 内存泄漏，并系统落地 Java 21/25 虚拟线程与 ScopedValue 新范式。',
      tags: ['ThreadPoolExecutor', 'CompletableFuture', 'ThreadLocal', 'Virtual Threads', 'ScopedValue'],
      books: ['《Java并发编程实战 (JCIP)》Ch.6-Ch.8', '《Java并发编程的艺术》Ch.9'],
      enterpriseContext: '大促洪峰下 Executors 无界队列引发 OOM、CompletableFuture 父子任务共用线程池导致服务全线假死、以及容器复用线程引发的 ThreadLocal 租户串号与内存泄漏，是 Java 后端生产故障率 TOP 3 并发重灾区。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、ThreadPoolExecutor 7 大参数、提交顺序与动态调优',
          blocks: [
            {
              type: 'text',
              content: '`ThreadPoolExecutor` 内部使用一个精巧的 32 位原子变量 `ctl` 同时维护两个状态：**高 3 位表示线程池运行状态**（`RUNNING` -> `SHUTDOWN` -> `STOP` -> `TIDYING` -> `TERMINATED`），**低 29 位表示当前工作线程数 `workerCount`**（最多约 5.36 亿个）。理解线程池的一切行为，核心在于死记它的 **7 大构造参数** 与 **严格四阶段任务流转顺序**。\n\n许多工程师的第一个认知误区，就是以为任务超过 `corePoolSize` 后会立刻扩容到 `maximumPoolSize`——**错！标准 JDK 线程池会先把任务塞进 `workQueue`，只有当队列彻底满溢时，才会创建非核心线程扩容至 `maximumPoolSize`！**（提示：Tomcat 的 `TaskQueue` 和 Dubbo 的 `EagerThreadPoolExecutor` 针对 I/O 密集型低延迟诉求，特意重写了队列 `offer()` 方法，在未达 `maxPoolSize` 前故意返回 `false` 来反转顺序、实现“优先扩容再排队”。）'
            },
            {
              type: 'diagram',
              title: '图 11-1：ThreadPoolExecutor.execute() 严格四阶段流转图',
              content: `                       提交新任务 execute(Runnable)
                                   │
                     ┌─────────────v─────────────┐
                     │ 1. workerCount < coreSize? │
                     └──────┬──────────────┬──────┘
                         是 │              │ 否
                            v              v
                  [ 创建核心 Worker ]  ┌─────────────────────────┐
                                      │ 2. workQueue.offer(cmd) │
                                      └────┬───────────────┬────┘
                                      成功 │               │ 失败(队列已满)
                                           v               v
                                   [ 入队排队等待 ]  ┌─────────────────────────┐
                                   (二次校验 RUNNING) │ 3. workerCount < maxSize│
                                                    └────┬──────────────┬────┘
                                                      是 │              │ 否
                                                         v              v
                                              [ 创建非核心 Worker ] [ 4. 触发拒绝策略 ]
                                                                   (Abort/Discard/CallerRuns)`
            },
            {
              type: 'table',
              title: '表 11-1：阿里巴巴开发手册明令禁用 Executors 工厂的底层 OOM 真相',
              headers: ['Executors 工厂方法', '内部核心配置缺陷', '真实生产灾难后果', '正确替代方案'],
              rows: [
                ['newFixedThreadPool(n)', 'workQueue 为无界 LinkedBlockingQueue (capacity = Integer.MAX_VALUE)', '下游变慢时任务无限堆积在堆内存，引发 Full GC 风暴直至 Java Heap Space OOM', '手写 ThreadPoolExecutor + 有界 ArrayBlockingQueue'],
                ['newSingleThreadExecutor()', '同样使用无界 LinkedBlockingQueue', '单线程一旦阻塞，队列无限膨胀打爆堆内存', '手写单线程有界线程池 + 显式拒绝告警'],
                ['newCachedThreadPool()', 'maximumPoolSize = Integer.MAX_VALUE，配合 SynchronousQueue', '突发流量瞬间创建成千上万 OS 线程，耗尽栈内存/内核 PID 上限报错 unable to create native thread', '限定合理 maximumPoolSize + 有界缓冲队列'],
                ['newScheduledThreadPool(n)', 'DelayedWorkQueue 初始 16 但可无界扩容至 Integer.MAX_VALUE', '周期任务执行慢于调度周期时任务无限堆积引发 OOM', '使用有界任务防重入控制或分布式调度中心（XXL-JOB）']
              ]
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 11-1：生产级规范线程池构建、异常治理与优雅停机',
              content: `import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class ProductionExecutorFactory {

    public static ThreadPoolExecutor buildOrderExecutor(int core, int max, int queueCapacity) {
        AtomicInteger seq = new AtomicInteger(1);

        // 1. 必须自定义带业务标识的 ThreadFactory + UncaughtExceptionHandler
        ThreadFactory namedFactory = r -> {
            Thread t = new Thread(r, "biz-order-pool-" + seq.getAndIncrement());
            t.setDaemon(false);
            // 注意：只有 execute() 抛出的未捕获异常会进入此回调；
            // submit() 会把异常吞进 FutureTask 内部，直到调用 future.get() 才会抛出！
            t.setUncaughtExceptionHandler((thread, ex) ->
                    System.err.printf("[ALERT] Uncaught exception in %s: %s%n", thread.getName(), ex));
            return t;
        };

        // 2. 自定义拒绝策略：打点监控 + 记录日志 + 明确抛出异常快速失败（保护上游）
        // 慎用 CallerRunsPolicy：若提交方是 Tomcat HTTP 线程，阻塞回压可能拖垮整个 Web 容器健康检查！
        RejectedExecutionHandler alertAbortHandler = (r, executor) -> {
            // metrics.increment("threadpool.rejected", "pool", "biz-order-pool");
            throw new RejectedExecutionException(
                    String.format("OrderPool saturated! active=%d, queue=%d, completed=%d",
                            executor.getActiveCount(), executor.getQueue().size(), executor.getCompletedTaskCount()));
        };

        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                core, max,
                60L, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(queueCapacity), // 严格有界队列
                namedFactory,
                alertAbortHandler
        );
        // 可选：启动时预热核心线程，消除冷启动首波毛刺
        pool.prestartAllCoreThreads();
        return pool;
    }

    // 3. 优雅停机标准两阶段模板（JCIP Ch.7）
    public static void gracefulShutdown(ExecutorService pool, long timeoutSec) {
        pool.shutdown(); // 阶段 1：停止接收新任务，继续跑完已提交任务
        try {
            if (!pool.awaitTermination(timeoutSec, TimeUnit.SECONDS)) {
                pool.shutdownNow(); // 阶段 2：超时强制中断工作线程
                if (!pool.awaitTermination(10, TimeUnit.SECONDS)) {
                    System.err.println("Pool did not terminate cleanly");
                }
            }
        } catch (InterruptedException ie) {
            pool.shutdownNow();
            Thread.currentThread().interrupt(); // 恢复中断标志位！
        }
    }
}`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 美团动态线程池实践：公式只是起点，动态调参才是终局',
              content: '教科书公式（CPU 密集型 `N_cpu + 1`，I/O 密集型 `N_cpu * (1 + WT/ST)`）在真实微服务中往往失灵——下游接口 RT 会随流量动态漂移，容器 CPU 还会被 CFS Quota 限流。业界成熟方案（如 **DynamicTP / Hippo4j**）利用 `ThreadPoolExecutor` 原生暴露的 `setCorePoolSize()`、`setMaximumPoolSize()` 与自定义可变容量队列（复制 `LinkedBlockingQueue` 并去掉 `capacity` 的 `final` 修饰符），结合 Prometheus 监控 **活跃度（activeCount / maxPoolSize）** 与 **队列积压率（queueSize / queueCapacity）**，实现通过 Nacos/Apollo **无需重启秒级热调线程池参数**！（注意 JDK 8 中动态调大 `corePoolSize` 超过原 `maximumPoolSize` 时，需先调大 `max` 再调大 `core`。）'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、CompletableFuture 异步编排与父子同池饥饿死锁',
          blocks: [
            {
              type: 'text',
              content: '`CompletableFuture` 是 Java 微服务聚合查询（如商品详情页并行拉取 SKU、价格、库存、优惠券、推荐）的核心利器。然而，线上至少一半与 `CompletableFuture` 相关的 P1 故障，都源于以下两大极易忽视的深坑：\n\n1. **裸奔使用默认 `ForkJoinPool.commonPool()`**：不传自定义 `Executor` 时，`supplyAsync()` 默认使用全局公共池，其并行度仅为 `CPU核数 - 1`（在常见的 **2 核 Kubernetes Pod** 里竟然只有 **1 个线程**！），且与 `parallelStream()` 共享。一旦某个慢 RPC 卡住公共池，整台机器的异步任务全线瘫痪。\n2. **父子任务共用同一线程池引发线程饥饿死锁（Thread Starvation Deadlock）**：这是最隐蔽、最致命的并发死锁！当父任务占满线程池的全部 N 个核心/最大线程，并在父任务体内向**同一个线程池**提交子任务并调用 `.join()`/`.get()` 同步等待结果时——所有 N 个工作线程全部 `WAITING` 在 `join()` 上，而所有子任务都静静躺在队列里等待空闲线程来消费，**没有任何一个线程能推进，系统 100% 永久假死！**（更阴险的是：低并发开发测试时因为线程没占满，永远复现不了，一到线上流量高峰瞬间爆发！）'
            },
            {
              type: 'diagram',
              title: '图 11-2：CompletableFuture 父子任务共用同一线程池引发饥饿死锁',
              content: `  【死锁现场：core=max=4 的单一 bizPool】
  Worker-1 [跑父任务 P1] ──> 提交子任务 C1 入队列 ──> 阻塞等待 C1.join() ──┐
  Worker-2 [跑父任务 P2] ──> 提交子任务 C2 入队列 ──> 阻塞等待 C2.join() ──┼──> 全部线程 WAITING！
  Worker-3 [跑父任务 P3] ──> 提交子任务 C3 入队列 ──> 阻塞等待 C3.join() ──┤    无线程消费队列！
  Worker-4 [跑父任务 P4] ──> 提交子任务 C4 入队列 ──> 阻塞等待 C4.join() ──┘
                                                        │
                     WorkQueue: [ C1, C2, C3, C4, ... ] ┘ (永无出头之日)

  【根治架构：线程池按层级隔离 + 非阻塞回调 + 强制超时】
  parentPool (编排层) ──> 仅做轻量编排，不阻塞或使用 thenCombine 异步回调
  childPool  (下游IO) ──> 独立线程池专职执行下游 RPC，配备 orTimeout(300ms)`
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 11-2：CompletableFuture 生产级防死锁聚合编排模板',
              content: `import java.util.concurrent.*;

public class ProductDetailAggregator {

    // 【铁律】父编排池与子调用池严格物理隔离，严禁共用同一 Executor！
    private final ExecutorService skuExecutor;
    private final ExecutorService couponExecutor;

    public ProductDetailAggregator(ExecutorService skuExecutor, ExecutorService couponExecutor) {
        this.skuExecutor = skuExecutor;
        this.couponExecutor = couponExecutor;
    }

    public ProductDetailVO loadDetail(long skuId, long userId) {
        // 1. 强依赖核心数据（SKU 基本信息）：指定独立线程池 + 显式超时控制（JDK 9+ orTimeout）
        CompletableFuture<SkuInfo> skuFuture = CompletableFuture
                .supplyAsync(() -> querySkuRpc(skuId), skuExecutor)
                .orTimeout(300, TimeUnit.MILLISECONDS);

        // 2. 弱依赖降级数据（优惠券）：超时或异常时自动降级返回空券，不拖垮主流程！
        CompletableFuture<CouponInfo> couponFuture = CompletableFuture
                .supplyAsync(() -> queryCouponRpc(userId, skuId), couponExecutor)
                .completeOnTimeout(CouponInfo.EMPTY, 150, TimeUnit.MILLISECONDS)
                .exceptionally(ex -> {
                    // log.warn("Coupon RPC degraded for user={}", userId, ex);
                    return CouponInfo.EMPTY;
                });

        // 3. 使用 thenCombine 非阻塞合成结果，避免在工作线程内嵌套阻塞等待
        return skuFuture.thenCombine(couponFuture, ProductDetailVO::new)
                .orTimeout(500, TimeUnit.MILLISECONDS)
                .join(); // 仅在最外层调用线程等待最终汇总结果
    }

    private SkuInfo querySkuRpc(long skuId) { return new SkuInfo(skuId); }
    private CouponInfo queryCouponRpc(long userId, long skuId) { return new CouponInfo(); }
    record SkuInfo(long id) {}
    record CouponInfo() { static final CouponInfo EMPTY = new CouponInfo(); }
    record ProductDetailVO(SkuInfo sku, CouponInfo coupon) {}
}`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 隐蔽细节：thenApply 与 thenApplyAsync 的线程漂移陷阱',
              content: '很多人以为 `cf.thenApply(fn)` 一定在执行 `cf` 的子线程池里运行——**错！** 如果在注册 `thenApply` 的那一刻，前置任务 `cf` **已经执行完成了**，那么 `thenApply` 会直接在**当前调用线程（例如 Tomcat 主线程）同步执行**！一旦 `fn` 内部包含耗时 I/O，就会意外卡死 Web 容器线程。需要严格保证线程归属时，必须使用指定执行器的 `thenApplyAsync(fn, targetExecutor)`。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、ThreadLocal 底层引用链、内存泄漏与跨线程透传',
          blocks: [
            {
              type: 'text',
              content: '`ThreadLocal` 并非一个集中存储所有线程数据的全局 Map，恰恰相反：**数据真正存放在每个 `Thread` 实例内部的 `ThreadLocal.ThreadLocalMap threadLocals` 字段里**，`ThreadLocal` 对象本身只是作为存取这本“线程私密账本”的 **Key**。`ThreadLocalMap` 采用**开放地址法（线性探测）**解决哈希冲突，而非 `HashMap` 的拉链法，哈希步长采用黄金分割魔数 `0x61c88647` 以保证槽位分布极度均匀。\n\n为了降低内存泄漏风险，`ThreadLocalMap.Entry` 继承了 `WeakReference<ThreadLocal<?>>`：**Key 是弱引用，而 Value 是强引用！** 仔细推演如下灾难链路：当业务代码中不再持有 `ThreadLocal` 实例（例如局部创建的 `ThreadLocal` 栈帧弹出），下一次 GC 就会把 `Entry` 中的 **Key 回收成 `null`**；但是，在 Tomcat 或业务线程池中，**核心工作线程永远存活且被复用**，于是存在一条完整的强引用链：\n`GC Root (存活 Worker Thread) -> threadLocals (ThreadLocalMap) -> Entry[] -> Entry(key=null, value=大对象)`。\n只要该线程一直没有再次调用 `get()`/`set()`/`remove()` 触发惰性清理（`expungeStaleEntry`），这个 **Value 对象就会永久滞留老年代直至 OOM**！更致命的是，就算你用 `static final ThreadLocal`（Key 永不回收），如果请求结束后忘记调用 `remove()`，**下一个复用了该 Tomcat 线程的陌生用户就会读到上一个用户的租户 ID / 登录态，酿成严重数据串号安全事故！**'
            },
            {
              type: 'diagram',
              title: '图 11-3：ThreadLocalMap 引用链全景（为何 Key 弱引用仍会泄漏 Value）',
              content: `  Stack (调用栈)                               Heap (堆内存)
  +------------------+          强引用          +----------------------+
  | ThreadLocal Ref  | ───────────────────────> | ThreadLocal Instance | <─┐
  +------------------+  (断开后 GC 回收 Key!)    +----------------------+   │ 弱引用 (WeakReference)
                                                                           │ (GC后 key 变 null)
  +------------------+          强引用          +----------------------+   │
  | CurrentThread Ref| ────> Thread 对象 ─────> |   ThreadLocalMap     |   │
  +------------------+   (线程池核心线程长存活!)  |  table: Entry[]      |   │
                                                |   └─ Entry ──────────┼───┘
                                                |       └─ value ──────┼───> [ 大对象 / 租户上下文 ]
                                                +----------------------+       (强引用！永不释放！)`
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 11-3：生产级 ThreadLocal 上下文治理（try-finally 铁律）',
              content: `public final class TenantContext {
    // 1. 尽量声明为 private static final，避免反复创建 ThreadLocal 实例
    private static final ThreadLocal<String> TENANT_ID = new ThreadLocal<>();

    private TenantContext() {}

    public static void set(String tenantId) {
        TENANT_ID.set(tenantId);
    }

    public static String get() {
        return TENANT_ID.get();
    }

    // 2. 必须暴露显式清理入口
    public static void clear() {
        TENANT_ID.remove(); // 从 ThreadLocalMap 彻底摘除 Entry 并顺带清理邻近 stale Entry
    }

    // 3. 在 Servlet Filter / RPC Interceptor / 切面中使用标准 try-finally 守护
    public static void executeWithTenant(String tenantId, Runnable action) {
        set(tenantId);
        try {
            action.run();
        } finally {
            clear(); // 无论正常返回还是抛出异常，100% 清理，彻底杜绝内存泄漏与线程复用串号！
        }
    }
}`
            },
            {
              type: 'callout',
              variant: 'info',
              title: '💡 跨线程池透传上下文：为什么 InheritableThreadLocal 在线程池中会彻底失效？',
              content: '`InheritableThreadLocal` 仅在 **`new Thread()` 创建子线程那一瞬间**把父线程的 Map 浅拷贝给子线程。而线程池里的工作线程是**预先创建并长期复用的**，后续提交的任务根本不会触发 `new Thread()`，因此父线程最新的 TraceId / 灰度标 / 租户 ID 根本传不进去，甚至会残留旧任务的上下文！在传统线程池体系中，生产标配是阿里开源的 **TransmittableThreadLocal（TTL）**（通过装饰 `Runnable`/`Executor` 在提交时 Capture、执行前 Replay、执行后 Restore）；而在 Java 21/25 新时代，更优雅的官方终极方案是下文将介绍的 **`ScopedValue` + `StructuredTaskScope`**。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Java 21/25 虚拟线程（Project Loom）与 ScopedValue 新范式',
          blocks: [
            {
              type: 'text',
              content: '传统 Java 平台线程（Platform Thread）与操作系统内核线程是 **1:1 绑定**的，每条线程默认独占约 **1MB 堆外栈内存**，上下文切换涉及内核态开销，单机通常只能创建数千条线程。为了突破高并发 I/O 瓶颈，过去业界被迫转向 Netty/WebFlux 响应式异步编程，但代价是代码可读性崩溃、调试堆栈支离破碎、无法复用海量阻塞式 JDBC 生态。\n\n**Java 21 正式发布的虚拟线程（Virtual Threads，JEP 444）** 彻底改写了游戏规则！虚拟线程是由 JVM 在用户态调度的 **M:N 轻量级协程（Continuation）**：\n- 它的调用栈不再固定占用 1MB 操作系统栈，而是按需动态伸缩（初始仅几百字节）并**存储在 Java 堆内存**中，单机轻松承载 **百万级并发虚拟线程**；\n- 底层仅挂载在极少数被称为 **载体线程（Carrier Thread）** 的平台线程池（FIFO 模式 `ForkJoinPool`，默认数量等于 CPU 核数）上执行；\n- 当虚拟线程遇到 JDK 重写过的阻塞 I/O 操作（Socket 读写、JDBC 网络等待、`LockSupport.park()`、`Thread.sleep()`、`BlockingQueue.take()`）时，JVM 会自动执行 **卸载（Unmount）**，把栈帧快照冻存到堆上，立刻把载体线程让给其他就绪的虚拟线程继续运行；待 I/O 就绪（epoll 回调）再重新 **挂载（Mount）** 恢复执行——**让你用最简单直观的同步 Thread-Per-Request 代码，获得媲美异步非阻塞的高并发吞吐！**'
            },
            {
              type: 'diagram',
              title: '图 11-4：虚拟线程 M:N Continuation 调度（Mount / Unmount）原理',
              content: `  百万级虚拟线程 (堆内存 Continuation 栈帧，KB 级)
  [VT-1]  [VT-2]  [VT-3]  ...  [VT-100000]
     │       │
     │ Mount │ (VT-1 触发 JDBC Socket 读阻塞 -> JVM 自动 Unmount 栈帧回堆!)
     v       v (Carrier 零阻塞，立刻切换 Mount VT-2 运行!)
  +-------------------------------------------------------+
  |  JVM ForkJoinPool (Carrier 平台线程池，数量 = CPU 核数) |
  |   [ Carrier-1 ]   [ Carrier-2 ]  ...  [ Carrier-8 ]   |
  +---------+---------------+-------------------+---------+
            │ 1:1           │ 1:1               │ 1:1
  +---------v---------------v-------------------v---------+
  |        Linux OS Kernel Threads + epoll 调度器          |
  +-------------------------------------------------------+`
            },
            {
              type: 'text',
              content: '落地虚拟线程必须掌握 **3 条架构铁律** 与 **2 项现代进化**：\n1. **严禁池化虚拟线程！** 虚拟线程创建成本堪比普通对象，不要放进 `ThreadPoolExecutor`，直接每次请求新建一条（`Executors.newVirtualThreadPerTaskExecutor()`）。如果要限制对下游数据库/微服务的并发访问量（如数据库连接池只有 50 个连接），请使用 **`Semaphore(50)`** 做资源限流，而不是用线程池大小变相限流！\n2. **警惕 Pinning（载体固定）及其在 JDK 24/25 的终结**：在 **JDK 21** 中，如果在 `synchronized` 代码块内部执行阻塞 I/O，虚拟线程会被“钉死（Pinned）”在载体线程上无法卸载，高并发下可能耗尽全部载体线程导致吞吐暴跌（排查参数 `-Djdk.tracePinnedThreads=short`，JDK 21 临时方案是用 `ReentrantLock` 替换包裹 I/O 的 `synchronized`）。喜讯是：**JDK 24/25（JEP 491: Synchronize Virtual Threads without Pinning）已在 JVM 底层重构对象监视器，`synchronized` 内部阻塞也能自由卸载，不再发生 Pinning！**（注：Native JNI 调用内部阻塞目前仍会 Pinning）。\n3. **用 `ScopedValue`（JEP 506，JDK 25 正式转正）替代 `ThreadLocal`**：在百万虚拟线程场景下，传统的 `ThreadLocal` 可变且每个线程都要复制一份 Map 副本，内存开销巨大且极易忘记 `remove()`。`ScopedValue` 是**不可变、词法作用域自动绑定与释放**的现代上下文容器，配合结构化并发 **`StructuredTaskScope`**，子虚拟线程可以 **O(1) 零拷贝** 继承父线程上下文，走出作用域自动销毁，从根源消灭内存泄漏！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 11-4：Java 21/25 虚拟线程 + Semaphore 下游限流 + ScopedValue 上下文实战',
              content: `import java.util.concurrent.*;

public class VirtualThreadService {

    // 1. 下游数据库连接池仅 32 个连接：用 Semaphore 精准控制并发度，而非池化虚拟线程！
    private final Semaphore dbPermit = new Semaphore(32);

    // 2. Java 21+(预览) / Java 25(正式 JEP 506) ScopedValue：不可变、零泄漏、O(1) 子线程共享
    private static final ScopedValue<String> TRACE_ID = ScopedValue.newInstance();

    public void handleBatchRequests(int count) {
        // 每个任务直接创建一条虚拟线程（try-with-resources 会自动等待所有子虚拟线程完成并关闭）
        try (ExecutorService vExecutor = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < count; i++) {
                final String trace = "trace-" + i;
                vExecutor.submit(() ->
                        // 绑定不可变上下文：仅在 run() 动态作用域内有效，退出自动销毁！
                        ScopedValue.where(TRACE_ID, trace).run(this::queryDownstreamSafely)
                );
            }
        }
    }

    private void queryDownstreamSafely() {
        try {
            // Semaphore.acquire() 在虚拟线程上会触发温和 Unmount，绝不浪费 OS 载体线程！
            dbPermit.acquire();
            try {
                String currentTrace = TRACE_ID.get();
                // 模拟阻塞式 JDBC / HTTP I/O（自动 Unmount 释放 Carrier 线程）
                Thread.sleep(20);
                // executeSqlWithTrace(currentTrace);
            } finally {
                dbPermit.release();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}`
            },
            {
              type: 'table',
              title: '表 11-2：传统线程池 vs WebFlux 响应式 vs Java 虚拟线程选型对比',
              headers: ['评估维度', '传统线程池 (Platform Thread)', 'Reactor / WebFlux 响应式', 'Java 21/25 虚拟线程 (Loom)'],
              rows: [
                ['单机并发连接能力', '数千级（受限于 1MB/线程栈与 OS 调度）', '数十万~百万级（极少 EventLoop 线程）', '数十万~百万级（堆内轻量栈，按需增长）'],
                ['代码风格与心智负担', '直观同步代码，极易调试与追踪异常堆栈', '强侵入式链式回调，排障堆栈割裂，学习曲线陡峭', '回归原生同步代码！完整堆栈、完美支持断点调试'],
                ['生态兼容性', '100% 兼容传统 JDBC/Spring MVC', '必须全链路非阻塞（R2DBC/WebClient），混入阻塞即瘫痪', '近乎无缝兼容 Spring Boot 3.2+/4 与标准 JDBC 驱动（升级新版本防 Pinning）'],
                ['适用工作负载', 'CPU 密集型计算、固定并发任务', '极致低延迟网关（Spring Cloud Gateway/Netty）', '绝大多数 I/O 密集型微服务、高并发扇出聚合接口']
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么不能把 `ThreadPoolExecutor.CallerRunsPolicy` 无脑用在核心 Web 网关的异步线程池上？',
                  a: '`CallerRunsPolicy` 的机制是当队列满且达到最大线程数时，让**提交任务的调用者线程**亲自同步执行该耗时任务。如果调用者是 Tomcat/Netty 的 I/O 线程，一旦异步任务下游慢查询拖垮队列，所有 Tomcat 请求接收线程甚至健康检查接口 `/actuator/health` 都会被迫去跑慢任务而彻底卡死，导致 K8s 探针超时误杀 Pod，将局部慢依赖放大为全局雪崩！核心链路通常更推荐 `AbortPolicy` 快速失败+降级，或通过 MQ 削峰解耦。'
                },
                {
                  q: '虚拟线程能让 CPU 密集型计算（如视频转码、矩阵乘法、加密签名）跑得更快吗？',
                  a: '**绝对不能，甚至可能略慢！** 虚拟线程的本质是**在等待 I/O 期间释放 CPU 给其他虚拟线程**，提升的是并发吞吐量（Throughput）而非单个核心的算力上限。纯 CPU 密集型任务不会触发 I/O Unmount，无论开 10 万条虚拟线程还是 8 条平台线程，物理上最多同时只能跑满 8 个 CPU 核心，反而平添额外调度开销。CPU 密集型任务依然应当使用固定大小（约等于 CPU 核数）的平台线程池。'
                },
                {
                  q: '为什么在虚拟线程时代，用 `ThreadLocal` 缓存重型对象（如 `SimpleDateFormat` 或 64KB 复用 `byte[]` 缓冲）是严重反模式？',
                  a: '在传统线程池时代，工作线程最多几十上百条，用 `ThreadLocal` 缓存一个 64KB Buffer 总共只占几 MB 内存，借由线程复用省去了重复创建成本。但虚拟线程的设计理念是**不池化、用完即弃、同时存在数十万条**！如果给每条虚拟线程都在 `ThreadLocal` 里缓存重型对象，既完全享受不到复用收益，还会瞬间把堆内存打爆引发 OOM。应改用线程安全的无状态工具（如 `DateTimeFormatter`）或有限容量的对象池。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 12: 分布式锁、幂等性与高并发防超卖架构
    // =========================================================================
    {
      id: 'distributed-lock-idempotency',
      title: '12. 分布式锁、幂等性与高并发防超卖架构',
      difficulty: '专家',
      readTime: '34 分钟',
      summary: '从 Redis SET NX PX、Lua 原子解锁与 Redisson Watchdog 切入，深入 Martin Kleppmann 对 Redlock 的质疑与 DDIA Fencing Token 终极防线，彻底掌握幂等键表、状态机 CAS 与秒杀防超卖全链路架构。',
      tags: ['分布式锁', 'Redisson', 'Fencing Token', '幂等性', '防超卖', '状态机 CAS'],
      books: ['《数据密集型应用系统设计 (DDIA)》Ch.8', '《Java并发编程实战 (JCIP)》Ch.15'],
      enterpriseContext: '秒杀活动超卖、弱网重试引发双倍扣款、以及 Full GC 停顿导致分布式锁提前过期进而覆写最新账户余额，是分布式交易系统中造成真实资损的最常见根因。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、Redis 分布式锁演进：SET NX PX、Lua 解锁与 Redisson Watchdog',
          blocks: [
            {
              type: 'text',
              content: '在微服务多节点部署下，JVM 单机锁（`synchronized` / `ReentrantLock`）彻底失效，跨进程互斥必须引入分布式锁。以工程中最常用的 Redis 分布式锁为例，写出一个**没有致命缺陷**的实现必须跨过 4 道关卡：\n\n1. **原子加锁 + 超时兜底**：早期先 `SETNX` 再 `EXPIRE` 两条命令非原子，若进程在两者间崩溃会导致永久死锁；必须合并为单条原子命令 **`SET lock:order:1001 <unique_token> NX PX 30000`**。\n2. **防误删他人锁（Token + Lua 原子校验）**：如果线程 A 执行业务耗时 35 秒超过 30 秒 TTL，锁自动释放，线程 B 抢到了新锁；此时线程 A 苏醒若直接执行 `DEL lock:order:1001`，就会**一把删掉线程 B 正在持有的锁**，引发连环击穿！解法是加锁时存入全局唯一标识（如 `UUID:threadId`），解锁时必须通过 **Lua 脚本**在 Redis 单线程内原子完成“判断值相等 -> 删除”。\n3. **锁续期与可重入（Redisson Watchdog）**：业务执行时间难以精确预估，TTL 设短了容易提前过期，设长了节点宕机恢复太慢。**Redisson** 采用 Redis **Hash 结构**（Key 为锁名，Field 为 `UUID:threadId`，Value 为重入次数）实现可重入锁，并在客户端启动一个 Netty `HashedWheelTimer` 后台看门狗（Watchdog）：默认 `lockWatchdogTimeout = 30s`，只要持有锁的客户端还活着，每隔 **10 秒（1/3 TTL）** 自动把锁续期回 30 秒；一旦客户端宕机，定时任务停止，30 秒后锁自动安全释放。\n4. **致命参数陷阱**：调用 `lock.tryLock(waitTime, leaseTime, unit)` 或 `lock.lock(leaseTime, unit)` 时，**只要你显式传入了大于 0 的 `leaseTime`，Redisson 就会认为你手动接管过期时间，从而完全关闭 Watchdog 自动续期！** 想启用 Watchdog，必须使用无 `leaseTime` 重载（`lock.lock()`）或传 `leaseTime = -1`。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 12-1：Redis 原生 Lua 原子解锁 + Redisson Watchdog 正确使用姿势',
              content: `// ====== 1. 原生 Redis 解锁 Lua 脚本（严禁先 GET 再在 Java 判断后 DEL！）======
/*
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
else
    return 0
end
*/

// ====== 2. Redisson 生产级加锁/解锁范式 ======
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import java.util.concurrent.TimeUnit;

public class DistributedLockService {
    private final RedissonClient redissonClient;

    public DistributedLockService(RedissonClient redissonClient) {
        this.redissonClient = redissonClient;
    }

    public void processOrderSafely(String orderId) {
        RLock lock = redissonClient.getLock("lock:order:" + orderId);
        boolean acquired = false;
        try {
            // 【核心要点】第 2 个参数 leaseTime 传 -1（或不传该参数的重载），
            // 才会激活 Redisson Watchdog（默认 30s TTL，每 10s 自动续期）！
            // 如果误传 tryLock(3, 10, SECONDS)，Watchdog 会被彻底关闭！
            acquired = lock.tryLock(3, -1, TimeUnit.SECONDS);
            if (!acquired) {
                throw new IllegalStateException("系统繁忙，订单正在处理中，请稍后重试");
            }
            // 执行核心业务（注意：如果内部有 @Transactional，分布式锁必须在事务外层！）
            doBusinessWork(orderId);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("获取分布式锁被中断", e);
        } finally {
            // 仅当当前线程确实持有锁时才释放，防止超时或未获取时误抛 IllegalMonitorStateException
            if (acquired && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    private void doBusinessWork(String orderId) { /* ... */ }
}`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 Redis 主从异步复制的锁丢失软肋（AP 架构天性）',
              content: 'Redis 哨兵/Cluster 架构默认采用**主从异步复制**。试想极端故障：Client A 在 Master 节点 `SET NX` 加锁成功并收到 `OK`，但该写命令尚未同步给 Replica，Master 瞬间断电宕机！Sentinel 将 Replica 选举提升为新 Master，此时新 Master 里根本没有这把锁，Client B 发起加锁同样成功——**同一时刻两个客户端同时进入了临界区！** 这引出了分布式系统领域最著名的争论：Redlock 与 Fencing Token。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、Redlock 争议与 DDIA Fencing Token 终极防线',
          blocks: [
            {
              type: 'text',
              content: '为了解决单 Master 异步复制丢锁问题，Redis 作者 Antirez 提出了 **Redlock 算法**：部署 `N` 个（通常 5 个）**完全独立、无主从复制关系**的 Redis 实例，客户端依次向所有节点申请加锁，只有当在半数以上节点（>= 3 个）成功加锁，且总耗时小于锁有效时间（TTL - 耗时 - 时钟漂移）时才算加锁成功。\n\n然而，分布式系统权威学者 **Martin Kleppmann（《DDIA》作者）** 在《DDIA》第 8 章及著名论文《How to do distributed locking》中对 Redlock 给出了振聋发聩的批判，直接将分布式锁划分为了两个泾渭分明的层次：\n1. **为了效率（Efficiency）**：避免重复计算、减少对下游的重复请求（偶发双执行不会造成数据损坏）。这种场景用**单实例 Redis + Watchdog** 足矣，完全没必要折腾复杂且运维昂贵的 Redlock。\n2. **为了正确性（Correctness）**：防止资金双扣、覆盖写入、库存超卖等绝不容许损坏数据的场景。Kleppmann 深刻指出：**在这种场景下，不仅 Redlock 不安全（强依赖各节点物理时钟不发生 NTP 跳变），甚至连基于 ZooKeeper/etcd Raft 共识协议的强一致 CP 分布式锁，单靠锁本身也无法保证绝对正确性！**\n\n原因很简单——**进程停顿（GC STW Pause）与网络延迟是不可控的**！设想 Client 1 拿到了绝对强一致的锁，紧接着突发 35 秒 Full GC 停顿；停顿期间锁租约到期被回收，Client 2 合法拿到锁并将最新数据写入存储；随后 Client 1 从 GC 中苏醒，它对刚刚过去 35 秒浑然不知，自以为还拿着锁，把旧数据发给存储引擎——**直接覆盖销毁了 Client 2 的提交！**'
            },
            {
              type: 'diagram',
              title: '图 12-1：DDIA Ch.8 经典 GC 停顿击穿分布式锁 & Fencing Token 终极拦截',
              content: `  Client 1              Lock Service (ZK/etcd/DB)            Storage / MySQL
     │                            │                                 │
     ├── acquire lock ───────────>│                                 │
     │<─ OK (Fencing Token = 33) ─┤                                 │
     │                            │                                 │
     ▓▓▓ Full GC STW 停顿 35s ▓▓▓ │ (锁租约过期失效!)                 │
     ▓▓▓ (Client 1 毫无察觉!)  ▓▓▓ │<─── acquire lock ─── Client 2   │
     ▓▓▓                          ├─── OK (Token = 34) -> Client 2  │
     │                            │                      ├── write(token=34) ──> [接受! max_token=34]
     │  (GC 结束苏醒，继续写入!)    │                                 │
     ├── write(token=33, 旧数据) ──────────────────────────────────> │
     │                                                              │ 校验: 33 < max_token(34)
     │<───────────────────────── REJECTED! (栅栏令牌拦截过时写!) ─────┤ [完美守住正确性底线！]`
            },
            {
              type: 'text',
              content: '这就是《DDIA》第 8 章给出的分布式并发正确性终极架构模式——**Fencing Token（单调递增栅栏令牌）**：锁服务（如 ZooKeeper 的 `zxid`、etcd 的 `revision` 或数据库自增序列）在每次颁发锁时，附带一个**全局严格单调递增的数字令牌**；客户端向数据库或存储层发起写入时必须携带该令牌，**由存储服务端原子校验 `WHERE fencing_token < :newToken`**（类似数据库乐观版本号），直接拒绝一切迟到的过时写入请求！'
            },
            {
              type: 'table',
              title: '表 12-1：主流分布式互斥与正确性保障方案选型矩阵',
              headers: ['方案', '一致性模型', '抗主从切换丢锁', '抗客户端 GC STW 脏写', '典型生产定位'],
              rows: [
                ['Redis 单主从 + Redisson Watchdog', 'AP（异步复制）', '弱（极端切主可能丢锁）', '不能（需下游兜底）', '性能极高，90% 互联网限流/防重/定时任务互斥（效率型）'],
                ['Redis Redlock (5 独立节点)', '依赖同步时钟假设', '较强（仍惧 NTP 跳变）', '不能', '架构复杂、性价比低，业界大厂极少在核心交易落地'],
                ['ZooKeeper / etcd (Raft CP 锁)', 'CP（强一致共识）', '强（多数派持久化）', '不能（仅靠锁不行）', 'Leader 选举、配置中心主控抢占，可原生提供递增 zxid/revision'],
                ['锁服务 + Fencing Token / DB 原子 CAS', '端到端正确性保证', '强', '100% 根治！', '金融账务、库存扣减、订单状态机等资损零容忍核心链路']
              ]
            },
            {
              type: 'lab-link',
              labId: 'jvm-gc',
              title: '前往交互实验室：JVM 分代内存与 GC 模拟器',
              desc: '切身体验 Full GC STW 停顿的产生机制，理解为何客户端长暂停会直接击穿分布式锁的租约边界。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、金融级接口幂等性架构：幂等键表与状态机 CAS',
          blocks: [
            {
              type: 'text',
              content: '在不可靠网络中，**重试是常态而非异常**：用户手抖连点支付、Nginx/Feign 读超时自动重试、RocketMQ/Kafka 的 At-Least-Once 重复投递、第三方支付网关多次异步回调……如果后端写接口不具备**幂等性（Idempotency：`f(f(x)) == f(x)`）**，一次普通的网络抖动就会直接演变成双倍扣款、重复发券、重复出库。\n\n生产架构中，根据业务形态通常组合落地以下 **4 套核心幂等防线**：\n1. **唯一业务键 + 数据库唯一索引（最强 ACID）**：以全局唯一 `idempotency_key`（如订单号 + 动作类型 `PAY:ORD20261213001`）建立数据库 `UNIQUE KEY`。在**同一个本地数据库事务**中先 `INSERT INTO idempotency_record` 再执行资金/业务变更；并发重入直接触发 `DuplicateKeyException`，捕获后查出首次处理结果原样返回。\n2. **状态机乐观 CAS（零额外表开销）**：对于有严格单向流转的业务（如订单 `UNPAID -> PAID -> SHIPPED -> COMPLETED`），更新 SQL 必须附带前置状态断言：`UPDATE orders SET status = \'PAID\', version = version + 1 WHERE order_id = ? AND status = \'UNPAID\'`。即使回调并发到达 10 次，MySQL 行锁保证只有第 1 次更新返回 `affected_rows == 1`，其余 9 次安全返回 `0`。\n3. **防重表三态控制（处理中 / 成功 / 失败）**：针对耗时较长的跨系统扣款，首请求插入 `PROCESSING` 记录；并发二请求撞击唯一索引后查见 `PROCESSING`，明确返回“处理中，请稍后查询”而不是盲目重试或误报失败。\n4. **防重提交 Token（前端表单/下单页）**：进入下单页前后端预签发一次性 UUID Token 存入 Redis，提交时通过 Lua 脚本 `DEL` 原子消费（仅当返回 `1` 才放行）。'
            },
            {
              type: 'diagram',
              title: '图 12-2：金融级支付回调幂等控制与状态机 CAS 执行流',
              content: `  支付回调请求 (idemKey = "PAY:ORD8899", orderId = 8899)
                          │
              ┌───────────v───────────┐
              │ 开启本地 DB 事务       │
              └───────────┬───────────┘
                          │
     ┌────────────────────v────────────────────┐
     │ 1. INSERT INTO pay_idem_log(idem_key)   │ ── 触发 DuplicateKeyException ──> [ 幂等拦截：直接返回已处理成功! ]
     │    VALUES ('PAY:ORD8899')  [UNIQUE KEY] │
     └────────────────────┬────────────────────┘
                     插入成功
                          │
     ┌────────────────────v────────────────────┐
     │ 2. 状态机原子 CAS 更新订单状态：          │
     │    UPDATE orders SET status='PAID'      │ ── affected_rows == 0 ──> [ 状态已变更/已关单，回滚并告警! ]
     │    WHERE id=8899 AND status='UNPAID'    │
     └────────────────────┬────────────────────┘
                  affected_rows == 1
                          │
              ┌───────────v───────────┐
              │ 3. 写入 Outbox 事件表  │ -> 提交事务 -> 异步触发发货/积分
              └───────────────────────┘`
            },
            {
              type: 'code',
              lang: 'java',
              title: '代码 12-2：唯一幂等表 + 状态机 CAS 金融支付回调落地实现',
              content: `import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PaymentCallbackService {

    private final IdempotencyMapper idemMapper;
    private final OrderMapper orderMapper;

    public PaymentCallbackService(IdempotencyMapper idemMapper, OrderMapper orderMapper) {
        this.idemMapper = idemMapper;
        this.orderMapper = orderMapper;
    }

    /**
     * 支付渠道可能并发回调多次：通过“唯一幂等索引 + 订单状态机 CAS”实现双重强一致兜底
     */
    @Transactional(rollbackFor = Exception.class)
    public CallbackResult handlePaySuccess(String channelTradeNo, long orderId, long paidCents) {
        String idemKey = "PAY_CB:" + channelTradeNo;
        try {
            // 第一道防线：利用数据库 UNIQUE KEY (idem_key) 实现原子去重占位
            idemMapper.insertProcessing(idemKey, orderId, paidCents);
        } catch (DuplicateKeyException ex) {
            // 并发或历史重试请求：安全吞并，直接返回成功避免渠道无限重试
            return CallbackResult.ALREADY_PROCESSED;
        }

        // 第二道防线：状态机 CAS（依赖 InnoDB 行级写锁，严格限制只能从 UNPAID -> PAID）
        // SQL: UPDATE t_order SET status = 'PAID', paid_cents = #{paidCents}, version = version + 1
        //      WHERE id = #{orderId} AND status = 'UNPAID'
        int updated = orderMapper.casMarkPaid(orderId, paidCents);
        if (updated == 0) {
            // 可能订单已超时关闭，需转人工/自动原路退款流程，抛出异常回滚幂等占位或落异常工单
            throw new IllegalStateException("Order state transition rejected, orderId=" + orderId);
        }

        idemMapper.markSucceeded(idemKey);
        return CallbackResult.SUCCESS;
    }

    enum CallbackResult { SUCCESS, ALREADY_PROCESSED }
    interface IdempotencyMapper {
        void insertProcessing(String idemKey, long orderId, long paidCents);
        void markSucceeded(String idemKey);
    }
    interface OrderMapper {
        int casMarkPaid(long orderId, long paidCents);
    }
}`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、高并发防超卖全链路：DB 原子更新 vs 乐观锁 vs Redis Lua 分段库存',
          blocks: [
            {
              type: 'text',
              content: '库存防超卖是并发控制与数据库内核交汇的经典战场。很多初级代码写成“先 `SELECT stock` 查出剩余 5 件 -> Java 代码判断 `5 >= 1` -> 再 `UPDATE stock = stock - 1`”，这在并发下会 **100% 超卖成负数**——即便 MySQL 处于默认的 `REPEATABLE READ` 隔离级别，普通的 `SELECT` 属于**快照读（MVCC Snapshot Read）**，100 个并发事务可以同时读到 `stock = 5` 并同时通过 Java 校验！\n\n进阶方案里最容易选错的是**无脑上版本号乐观锁（`WHERE sku_id = ? AND version = ?`）**：在普通低冲突业务里版本号乐观锁很优雅，但放到**秒杀热点 SKU** 上简直是灾难！设想 1000 个请求同一毫秒争抢 `version = 10` 的 100 件商品，只有 1 个线程更新成功把 `version` 改成 `11`，其余 **999 个请求全部因为 `version` 失配而失败**——不仅白白消耗巨量数据库 CPU，还导致**“库存明明还剩 99 件，用户却大量报错抢光了（严重少卖）”**！\n\n**数据库层面的最优解是原子条件更新（Atomic Conditional Update）**：\n`UPDATE sku_stock SET available = available - :qty WHERE sku_id = :skuId AND available >= :qty`\n为什么它吊打版本号乐观锁？因为 `UPDATE` 语句在 InnoDB 中执行的是**当前读（Current Read）**，自动对目标行加短暂的排他行锁（X Lock），并直接在最新提交值上原子校验 `available >= :qty`！100 个并发请求会逐个排队无冲突扣减，**既绝对不可能扣成负数，又不会因为无关的 `version` 变更误杀合法扣减（零少卖）**！再叠加数据库字段 `UNSIGNED` 或 `CHECK (available >= 0)` 约束作为最后一道物理防线，万无一失。'
            },
            {
              type: 'text',
              content: '当瞬时并发达到 **10 万~百万 QPS**（如双 11 头部秒杀单品）时，单行 MySQL 行锁吞吐极限大约在 **2000~5000 TPS** 左右，此时必须采用**多级削峰 + Redis Lua 原子预扣减 + 异步落库**架构：\n1. **静态化与前置限流**：CDN 静态页面 + 网关令牌桶限流 + 前端防抖，滤掉 95% 无效流量；\n2. **Redis Lua 原子预扣减**：提前将热卖 SKU 库存预热到 Redis，利用 Redis 单线程执行 Lua 脚本一次性原子完成 **防重复下单校验 + 单人限购校验 + 库存充裕校验 + 扣减库存**（对于百万级超热单品，还可将库存拆分为 `stock:{skuId}:0..15` **分段桶库存**打散到不同 Redis Cluster Slot，消除单分片热点）；\n3. **MQ 异步削峰 + DB 幂等原子落库**：Redis 预扣成功后发送下单消息到 RocketMQ/Kafka，消费端平滑批量落库，在 MySQL 侧执行**订单唯一键幂等 + 原子条件扣减**完成最终账实一致；\n4. **超时未支付回补与对账修复**：通过延迟队列取消 15 分钟未支付订单并原子回补 MySQL 与 Redis 库存，同时通过定时对账任务兜底极端宕机导致的 Redis/DB 偏差。'
            },
            {
              type: 'code',
              lang: 'lua',
              title: '代码 12-3：秒杀防超卖 Redis Lua 原子预扣减脚本（幂等 + 限购 + 扣库存一步原子完成）',
              content: `-- KEYS[1] = "seckill:stock:{skuId}"          (String: 剩余可售库存)
-- KEYS[2] = "seckill:bought:{skuId}"         (Hash: userId -> 已购数量，防重与限购)
-- KEYS[3] = "seckill:req:{skuId}"            (Set: requestId 集合，防接口重试重复扣减)
-- ARGV[1] = userId
-- ARGV[2] = buyQty (本次购买件数)
-- ARGV[3] = userLimit (单人限购上限)
-- ARGV[4] = requestId (全局唯一幂等请求号)

-- 1. 请求级幂等校验：防止网络超时重试导致同一请求扣两遍库存
if redis.call('SISMEMBER', KEYS[3], ARGV[4]) == 1 then
    return 2 -- 2 表示重复请求（幂等放行/查单）
end

local qty = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
if not qty or qty <= 0 then
    return -3 -- 非法参数
end

-- 2. 单人限购校验
local bought = tonumber(redis.call('HGET', KEYS[2], ARGV[1]) or '0')
if bought + qty > limit then
    return -2 -- 超出单人限购
end

-- 3. 库存充裕校验与原子扣减（绝不超卖！）
local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
if stock < qty then
    return -1 -- 库存不足
end

redis.call('DECRBY', KEYS[1], qty)
redis.call('HINCRBY', KEYS[2], ARGV[1], qty)
redis.call('SADD', KEYS[3], ARGV[4])
return 1 -- 1 表示预扣库存成功，可投递 MQ 异步建单`
            },
            {
              type: 'table',
              title: '表 12-2：5 种库存防超卖方案全方位对比',
              headers: ['防超卖方案', '防超卖安全性', '单 SKU 并发 QPS', '少卖/冲突风险', '最佳适用场景'],
              rows: [
                ['先 SELECT 再 UPDATE', '❌ 必超卖', '无意义', '—', '绝对禁止用于生产！'],
                ['悲观锁 SELECT FOR UPDATE', '✅ 强一致', '低（~200~800 TPS）', '无少卖，但易锁等待超时', '长事务资金账户、复杂多表强一致扣减'],
                ['版本号乐观锁 WHERE version=?', '✅ 强一致', '中低（高竞争大量失败）', '极高（严重少卖 + 无效重试风暴）', '低并发编辑冲突检测（如 CMS 文档、工单修改）'],
                ['DB 原子条件更新 WHERE stock>=?', '✅ 强一致', '中高（~2000~5000 TPS）', '无少卖（InnoDB 行锁排队逐个扣减）', '90% 常规电商下单、异步消费者最终落库兜底'],
                ['Redis Lua 预扣 + 分桶 + MQ 落库', '✅ 最终一致+不超卖', '极高（10万~百万级 QPS）', '极低（需做好异步对账与超时回补）', '大促秒杀、抢券、限量盲盒等极端热点洪峰']
              ]
            },
            {
              type: 'lab-link',
              labId: 'innodb-mvcc',
              title: '前往交互实验室：InnoDB MVCC ReadView 演示器',
              desc: '直观验证为何普通 SELECT（快照读）在并发下会读到旧库存导致超卖，而 UPDATE（当前读）能读取最新提交版本。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '在 Spring 业务方法上同时使用 `@Transactional` 和 Redisson 分布式锁时，为什么锁必须加在事务外层，绝不能写在 `@Transactional` 方法内部？',
                  a: '这是 Spring 并发开发第一大经典坑！如果把 `lock.lock() ... lock.unlock()` 写在 `@Transactional` 方法体内，执行顺序变成：`开启事务 -> 加锁 -> 修改 DB -> 解锁 -> 提交事务`。在**“解锁”之后、“提交事务”之前**的毫秒级窗口内，线程 B 抢到分布式锁开启新事务，在 InnoDB `REPEATABLE READ` / `READ COMMITTED` 下**读不到线程 A 尚未提交的数据**，直接读到旧值覆盖写，分布式锁形同虚设！正确做法是通过外层代理/AOP（设置分布式锁切面 `@Order` 优先级高于事务切面）或 `TransactionTemplate` 编程式事务，确保顺序严格为：`加锁 -> 开启事务 -> 修改 DB -> 提交事务 -> 解锁`。'
                },
                {
                  q: 'Redis Lua 预扣库存成功后，在发送 MQ 消息前应用节点突然断电宕机，导致 Redis 扣了库存但 DB 没建单（少卖），怎么优雅兜底？',
                  a: '工程上不追求 Redis 与 MQ 的昂贵分布式两阶段提交，而是采用**“预扣流水 + 异步对账回补”**：在 Lua 脚本预扣成功的同时，把 `(requestId, skuId, qty, timestamp)` 写入一个带时间戳的 Redis ZSet（如 `seckill:pending:{skuId}`）；当 MQ 消费者成功在 MySQL 创建订单后，再从该 ZSet 移除对应 `requestId`。后台定时巡检任务扫描 ZSet 中超过 60 秒仍未被确认消费的记录，反查 MySQL 订单表：若订单确实不存在，说明发生了“预扣成功但发 MQ 失败”，自动原子回补 Redis 库存并删除 pending 记录！'
                },
                {
                  q: '为什么说高并发秒杀下，MySQL 的 `UPDATE ... WHERE stock >= ?` 在单行热点极高时仍可能拖垮整个数据库实例？如何优化？',
                  a: '因为所有更新同一热点行 `sku_id = 1001` 的事务都在争抢同一把 InnoDB 行锁，大量并发连接会阻塞在锁等待队列中，**瞬间耗尽数据库连接池（如 HikariCP）甚至打满 MySQL 的 `max_connections` 与工作线程**，导致无关业务 SQL 也拿不到连接而全库雪崩！数据库层面有三大进阶武器：① 在应用/MQ 消费端对热点 SKU 做**合并批量扣减**或限流；② 对库存表做**逻辑分桶拆分**（把 1 个 SKU 拆成 10 行子库存随机路由扣减，行锁并发度立刻提升 10 倍）；③ 借助云数据库内核特性（如 AliSQL 的 `Inventory Hint` 热点行排队并发优化）。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],

  // ===========================================================================
  // 16 道高含金量练习题（每章 4 题，覆盖 single / multi / code / scenario）
  // ===========================================================================
  exercises: [
    // -------- Chapter 9: jmm-volatile-cas (ex-m3-01 ~ ex-m3-04) --------
    {
      id: 'ex-m3-01',
      chapterId: 'jmm-volatile-cas',
      type: 'single',
      difficulty: '高级',
      tags: ['DCL', 'volatile', '指令重排序'],
      source: '《Java并发编程实战 (JCIP)》Ch.16 + 生产实战',
      question: '在双重检查锁定（DCL）单例模式中，如果不给静态字段 `instance` 加上 `volatile` 修饰符，高并发下最可能导致什么严重缺陷？',
      code: `public class BadSingleton {
    private static BadSingleton instance; // 缺少 volatile！
    private final Map<String, String> config;

    private BadSingleton() {
        this.config = loadHeavyConfig();
    }

    public static BadSingleton getInstance() {
        if (instance == null) {
            synchronized (BadSingleton.class) {
                if (instance == null) {
                    instance = new BadSingleton();
                }
            }
        }
        return instance;
    }
}`,
      codeLang: 'java',
      options: [
        '多个线程会同时进入 `synchronized` 代码块，导致创建出多个单例对象',
        '`new BadSingleton()` 的对象初始化与引用赋值可能发生重排序，导致其他线程在外层判空时拿到未初始化完成的“半初始化对象”，访问 `config` 时抛出空指针异常',
        '不加 `volatile` 会导致 `synchronized` 锁失效，触发死锁',
        '在 x86 处理器上因为有 MESI 协议保证，不加 `volatile` 也绝对安全，只是性能更低'
      ],
      answer: 1,
      hint: '把 `instance = new BadSingleton();` 拆解为“分配内存 -> 执行构造器 -> 赋值给引用”三步，思考编译器或 CPU 对后两步重排序的后果。',
      explanation: '`synchronized` 能确保临界区内只有一个线程执行构造，但它无法阻止外部无锁判空 `if (instance == null)` 观察到指令重排的结果。`new BadSingleton()` 分为 1.分配内存、2.初始化对象字段、3.把 `instance` 指向该内存地址。缺少 `volatile` 时步骤 2 和 3 可能重排序（甚至编译器优化重排在 x86 上也会发生！），线程 B 在外层看到 `instance != null` 后直接返回，此时 `config` 尚未完成赋值，引发难以复现的 `NullPointerException` 或脏数据。加上 `volatile` 后，`StoreStore` + `StoreLoad` 屏障会严格禁止重排。'
    },
    {
      id: 'ex-m3-02',
      chapterId: 'jmm-volatile-cas',
      type: 'multi',
      difficulty: '高级',
      tags: ['JMM', 'MESI', 'Happens-Before', 'LongAdder'],
      source: '《Java并发编程的艺术》Ch.3 + 《JCIP》Ch.15',
      question: '关于硬件缓存架构、JMM、Happens-Before 与无锁原子类，以下哪些说法是**正确**的？',
      options: [
        '即使多核 CPU 具备 MESI 缓存一致性协议，由于存在 Store Buffer、Invalidate Queue 以及 JIT 寄存器提升优化，共享变量依然存在可见性与有序性问题',
        '若操作 A Happens-Before 操作 B，意味着 A 对共享变量的写结果对 B 保证可见，且在语义上表现为 A 排在 B 之前',
        '将计数器声明为 `volatile int count` 后，`count++` 操作即可保证多线程下的严格原子性',
        '`LongAdder` 通过 `base` 加 `@Contended` 修饰的 `Cell[]` 数组分散并发热点，写入吞吐远高于 `AtomicLong`，但其 `sum()` 返回的并非强一致性原子快照'
      ],
      answer: [0, 1, 3],
      hint: '仔细区分 `volatile` 能否保证“读-改-写”复合操作的原子性，以及 `LongAdder.sum()` 是否加全局锁。',
      explanation: 'A 正确：MESI 管的是缓存行一致性，异步 Store Buffer / Invalidate Queue 以及 JIT 循环外提优化仍会导致可见性与重排问题。B 正确：Happens-Before 定义的是可见性与语义顺序契约。C 错误：`count++` 包含读、加一、写回三步复合指令，`volatile` 不保证复合操作的原子性，高并发下会丢失更新。D 正确：`LongAdder`（Striped64）用空间换时间消除了单点 CAS 自旋风暴，但 `sum()` 遍历累加期间未加锁，属于弱一致快照。'
    },
    {
      id: 'ex-m3-03',
      chapterId: 'jmm-volatile-cas',
      type: 'code',
      difficulty: '中级',
      tags: ['CAS', 'ABA', 'AtomicStampedReference'],
      source: '《Java并发编程实战 (JCIP)》Ch.15',
      question: '下面的无锁版本控制代码使用 `AtomicStampedReference` 防止 ABA 问题。请在横线处补全原子更新语句（将引用从 `expected` 改为 `newVal`，并将版本号原子递增 1）：',
      code: `AtomicStampedReference<String> ref = new AtomicStampedReference<>("INIT", 1);

public boolean safeUpdate(String expected, String newVal) {
    int[] stampHolder = new int[1];
    String current = ref.get(stampHolder);
    int stamp = stampHolder[0];
    if (!expected.equals(current)) {
        return false;
    }
    return _____; // 请补全此处表达式（不要包含 return 和分号也可）
}`,
      codeLang: 'java',
      placeholder: '例如：ref.compareAndSet(...)',
      acceptedAnswers: [
        'ref.compareAndSet(expected, newVal, stamp, stamp + 1)',
        'ref.compareAndSet(expected, newVal, stamp, stamp + 1);',
        'ref.compareAndSet(current, newVal, stamp, stamp + 1)',
        'ref.compareAndSet(current, newVal, stamp, stamp + 1);',
        'return ref.compareAndSet(expected, newVal, stamp, stamp + 1);',
        'return ref.compareAndSet(current, newVal, stamp, stamp + 1);'
      ],
      solutionCode: `return ref.compareAndSet(expected, newVal, stamp, stamp + 1);`,
      hint: '`AtomicStampedReference.compareAndSet` 接收 4 个参数：`(expectedReference, newReference, expectedStamp, newStamp)`。',
      explanation: '`AtomicStampedReference` 内部将对象引用和整型 `stamp` 打包为一个不可变 `Pair` 对象进行原子替换。通过同时比对引用值和单调递增的版本号 `stamp`，即使引用经历过 `A -> B -> A` 的变更，版本号也已经改变，从而 100% 识别并拦截 ABA 并发修改。'
    },
    {
      id: 'ex-m3-04',
      chapterId: 'jmm-volatile-cas',
      type: 'scenario',
      difficulty: '专家',
      tags: ['False Sharing', 'CAS', 'LongAdder', '性能优化'],
      source: '高频撮合引擎真实生产排障案例',
      question: '某高频交易网关从 8 核迁移至 64 核物理机后，核心打点模块的 QPS 不升反降。`perf stat` 观测到 L1d-cache-load-misses 飙升 8 倍，且代码将 4 个热点 `AtomicLong` 字段连续声明在同一指标对象中，64 个线程高频并发递增。请勾选属于**正确根因分析或有效生产治理措施**的项：',
      checklist: [
        { text: '多个连续声明的 `AtomicLong` 或其内部 `value` 落入同一 64 字节缓存行，引发多核间严重的伪共享（False Sharing）缓存行乒乓', isKey: true },
        { text: '64 线程同时对单个 `AtomicLong` 执行 CAS 自旋导致大量失败重试风暴，应将监控打点计数替换为分段累加的 `LongAdder`', isKey: true },
        { text: '对独立的高频写入 `volatile` 字段使用 `@Contended`（配合 `-XX:-RestrictContended`）或 128 字节手工填充将其隔离到不同缓存行', isKey: true },
        { text: '将所有计数器的 `AtomicLong` 统一替换为全局 `synchronized` 同步方法即可彻底消除多核缓存行失效开销', isKey: false },
        { text: '调大 JVM 堆内存 `-Xmx` 并把新生代调大 4 倍即可直接解决 CPU L1 缓存行失效问题', isKey: false }
      ],
      hint: '从“单点 CAS 自旋竞争”与“64B 缓存行伪共享”两个硬件微架构根因切入思考，排除无法改善缓存行争用的误导做法。',
      explanation: '64 核机器上性能反降是典型的**缓存一致性流量放大（Coherence Bottleneck）**现象：① 多个 `AtomicLong` 内部 `value` 在内存中相邻（特别在 TLAB 顺序分配下），极易落入同一 64B Cache Line 触发伪共享；② 单点 `AtomicLong` 在 64 核争抢下 CAS 失败率超 95%；改用 `LongAdder`（内部 `Cell` 已标注 `@Contended`）或对热点字段执行 128B 缓存行隔离可立竿见影提升 5~10 倍吞吐。全局 `synchronized` 会串行化 64 核更慢，而调整 `-Xmx` 完全无法解决 CPU L1 Cache Line 乒乓。'
    },

    // -------- Chapter 10: aqs-locks-internals (ex-m3-05 ~ ex-m3-08) --------
    {
      id: 'ex-m3-05',
      chapterId: 'aqs-locks-internals',
      type: 'single',
      difficulty: '高级',
      tags: ['AQS', 'CLH队列', '源码剖析'],
      source: '《Java并发编程的艺术》Ch.5 + OpenJDK AQS 源码',
      question: '在 AQS 释放独占锁唤醒后继节点（`unparkSuccessor`）时，若 `head.next` 为 `null` 或处于已取消状态，源码为什么要**从 `tail` 节点沿着 `prev` 指针反向向前遍历**查找最靠前的有效等待节点，而不是从 `head` 顺着 `next` 向后找？',
      options: [
        '因为 CLH 队列底层实现是一个单向链表，节点中根本没有 `next` 指针',
        '因为新节点入队时先设置 `node.prev = oldTail` 并 CAS 更新 `tail`，最后才回填 `oldTail.next = node`，这两步非原子导致 `next` 指针可能瞬时为 `null`，而从 `tail` 沿 `prev` 回溯永远强一致',
        '因为 AQS 是 LIFO 后进先出栈结构，从 `tail` 遍历是为了优先唤醒最后入队的线程',
        '因为从 `tail` 遍历可以利用 CPU 硬件逆向预取提升 2 倍速度'
      ],
      answer: 1,
      hint: '回忆 AQS 尾插法 `addWaiter()` / `enq()` 的三行指针赋值顺序，哪一步才是入队成功的原子 CAS 分界线？',
      explanation: 'AQS 节点入队严格按三步执行：① `node.prev = pred;` ② `compareAndSetTail(pred, node)` ③ `pred.next = node;`。由于步骤 ② 和 ③ 之间存在并发窗口，刚通过 CAS 成功挂到队尾的节点，其前驱的 `next` 指针可能暂时还是 `null`；同时取消节点时 `next` 也可能被指向自身（自环）。而 `prev` 指针在 CAS 之前就已经稳定建立，因此从 `tail` 沿着 `prev` 反向查找能够 100% 保证不会漏掉任何有效等待线程，避免线程永久挂死。'
    },
    {
      id: 'ex-m3-06',
      chapterId: 'aqs-locks-internals',
      type: 'multi',
      difficulty: '专家',
      tags: ['synchronized', 'JEP 374', 'ReentrantReadWriteLock', 'StampedLock'],
      source: 'OpenJDK JEP 374 + 《Java并发编程的艺术》Ch.2 & Ch.5',
      question: '关于 Java 锁体系的演进与实现细节，以下哪些陈述是**正确**的？',
      options: [
        'JDK 15（JEP 374）默认禁用了偏向锁，核心原因之一是偏向锁撤销需触发全局 Safepoint（STW），在现代多线程并发微服务中带来的尾延迟代价得不偿失',
        '`ReentrantReadWriteLock` 将 AQS 的 32 位 `int state` 拆分为高 16 位（读锁总计数）和低 16 位（写锁重入次数），允许从写锁降级为读锁',
        '`ReentrantLock` 默认采用非公平锁，是因为新到达的线程有机会在被唤醒线程完成 OS 上下文切换前直接完成临界区执行，从而获得更高的整体吞吐量',
        '`StampedLock` 支持可重入加锁，且可以通过 `newCondition()` 创建多个等待条件队列'
      ],
      answer: [0, 1, 2],
      hint: '回想 `StampedLock` 最臭名昭著的两大功能限制是什么。',
      explanation: 'A、B、C 全部正确。D 错误：`StampedLock` 为了极致性能和精简状态位，**既不支持重入**（同一线程连续 `writeLock()` 会直接自死锁），**也不支持 `Condition` 条件变量**。'
    },
    {
      id: 'ex-m3-07',
      chapterId: 'aqs-locks-internals',
      type: 'code',
      difficulty: '高级',
      tags: ['StampedLock', '乐观读'],
      source: 'JDK java.util.concurrent.locks.StampedLock Javadoc',
      question: '以下是 `StampedLock` 乐观读坐标距离的标准生产模板。请补全 `if (_____)` 中的布尔条件表达式，用于检测在拷贝共享字段期间是否发生了写操作冲突（若发生冲突则进入 `if` 块降级为悲观读锁）：',
      code: `double distanceFromOrigin() {
    long stamp = sl.tryOptimisticRead();
    double currentX = x, currentY = y;
    if (_____) { // 请仅填写括号内的条件表达式
        stamp = sl.readLock();
        try {
            currentX = x;
            currentY = y;
        } finally {
            sl.unlockRead(stamp);
        }
    }
    return Math.hypot(currentX, currentY);
}`,
      codeLang: 'java',
      placeholder: '例如：!sl.validate(stamp)',
      acceptedAnswers: [
        '!sl.validate(stamp)',
        'sl.validate(stamp) == false',
        'false == sl.validate(stamp)',
        'if (!sl.validate(stamp))'
      ],
      solutionCode: `if (!sl.validate(stamp))`,
      hint: '`StampedLock` 提供一个接收 `long stamp` 并返回 `boolean` 的校验方法，当期间没有写锁介入时返回 `true`。',
      explanation: '`sl.validate(stamp)` 会先执行一个内存屏障（LoadLoad），再比对传入的 `stamp` 与当前锁状态的高位写版本号是否一致：返回 `true` 说明期间没有写线程干扰，局部变量快照有效，直接无锁返回；返回 `false`（即 `!sl.validate(stamp)`）说明数据可能已被写线程改写，必须降级获取悲观读锁 `sl.readLock()` 重新读取。'
    },
    {
      id: 'ex-m3-08',
      chapterId: 'aqs-locks-internals',
      type: 'scenario',
      difficulty: '专家',
      tags: ['读写锁死锁', 'StampedLock陷阱', '线上故障排查'],
      source: '金融风控缓存服务真实故障复盘',
      question: '某运行在 JDK 8 上的高并发风控规则引擎接连爆发两起线上 P1 故障：① 规则刷新逻辑中某线程在持有 `ReentrantReadWriteLock` 读锁期间，发现缓存过期于是直接申请写锁重建缓存，随后该线程永久卡死；② 另一模块使用 `StampedLock.readLock()` 阻塞等待时，超时监控线程对其调用了 `thread.interrupt()`，导致服务器单核 CPU 瞬间打满 100%。请勾选正确的根因与修复措施：',
      checklist: [
        { text: '故障 ① 根因是尝试执行“读锁升级为写锁”：`ReentrantReadWriteLock` 严禁锁升级，写锁会死等当前线程自己释放读锁从而自死锁', isKey: true },
        { text: '修复故障 ① 应先释放读锁，再申请写锁并在获取写锁后执行二次检查（Double-Check），重建完毕后再通过锁降级（持写锁获取读锁 -> 释放写锁）安全读取', isKey: true },
        { text: '故障 ② 触发了 JDK 8 `StampedLock` 不可中断阻塞被 `interrupt()` 唤醒后空转自旋导致 CPU 100% 的经典 Bug，应改用 `readLockInterruptibly()` 或升级至 JDK 11+', isKey: true },
        { text: '在 `ReentrantReadWriteLock` 构造参数传入 `fair = true` 即可自动支持读锁直接升级为写锁', isKey: false },
        { text: '在故障 ① 中把 `lock.lock()` 移入 `try` 块内部第一行即可避免自死锁', isKey: false }
      ],
      hint: '对照《读写锁降级 vs 升级》与《StampedLock JDK 8 中断 CPU 100% 陷阱》逐项排除干扰项。',
      explanation: '`ReentrantReadWriteLock` 无论公平还是非公平模式都**严禁读锁升级写锁**，必须“释放读锁 -> 抢写锁 -> 二次判空 -> 写入 ->（可选）锁降级”。而 JDK 8 中 `StampedLock` 内部的 `acquireRead()`/`acquireWrite()` 在 `Unsafe.park()` 响应中断返回后未清除中断标志且不退出循环，会导致死循环打满 CPU 100%，在 JDK 8 下必须改用可中断方法 `readLockInterruptibly()`/`writeLockInterruptibly()`，或升级 JDK 11+。另外把 `lock()` 放进 `try` 块反而会带来未获锁却误解锁的严重 Bug。'
    },

    // -------- Chapter 11: threadpool-async-loom (ex-m3-09 ~ ex-m3-12) --------
    {
      id: 'ex-m3-09',
      chapterId: 'threadpool-async-loom',
      type: 'single',
      difficulty: '中级',
      tags: ['ThreadPoolExecutor', '任务调度顺序'],
      source: '《Java并发编程实战 (JCIP)》Ch.8',
      question: '创建一个标准 JDK 线程池：`new ThreadPoolExecutor(4, 8, 60L, TimeUnit.SECONDS, new ArrayBlockingQueue<>(100))`。初始为空闲状态，瞬间并发提交 **10 个**各耗时 5 秒的任务，以下关于线程池状态的描述哪项是正确的？',
      options: [
        '立即创建 8 个工作线程并发执行其中 8 个任务，剩余 2 个进入队列等待',
        '创建 4 个核心工作线程执行前 4 个任务，其余 6 个任务全部进入 `ArrayBlockingQueue` 排队，此时不会创建非核心线程',
        '创建 4 个核心工作线程，其余 6 个任务直接触发默认的 `AbortPolicy` 拒绝策略抛出异常',
        '因为任务数小于队列容量 100，全部 10 个任务都先进入队列，等待定时器唤醒后再创建核心线程'
      ],
      answer: 1,
      hint: '牢记标准 `ThreadPoolExecutor` 的四阶段流转顺序：核心线程 -> 有界队列 -> 最大线程 -> 拒绝策略。',
      explanation: '标准 JDK `ThreadPoolExecutor.execute()` 严格按照以下顺序处理任务：前 4 个任务因 `workerCount < corePoolSize(4)` 直接创建 4 条核心线程执行；第 5~10 个任务尝试入队，由于 `ArrayBlockingQueue(100)` 远未满，全部顺利入队排队。只有当队列里塞满 100 个任务后，第 105 个任务到达时才会触发扩容创建第 5~8 条非核心线程。'
    },
    {
      id: 'ex-m3-10',
      chapterId: 'threadpool-async-loom',
      type: 'multi',
      difficulty: '高级',
      tags: ['ThreadLocal', 'Virtual Threads', 'ScopedValue', '异常处理'],
      source: '《JCIP》Ch.6-8 + OpenJDK JEP 444 / 491 / 506',
      question: '关于线程池异常处理、`ThreadLocal` 与 Java 21/25 虚拟线程，以下哪些说法是**正确**的？',
      options: [
        '通过 `executor.submit(Runnable)` 提交的任务如果内部抛出未捕获异常，默认会被吞并封装在 `FutureTask` 中，直到调用 `future.get()` 才会重新抛出，不会触发 `UncaughtExceptionHandler`',
        '虚拟线程轻量且廉价，不应放进线程池进行池化复用；当需要限制对下游数据库的并发访问数时，应使用 `Semaphore` 控流而非限制线程池大小',
        '在 JDK 21 环境下，虚拟线程如果在 `synchronized` 块内执行阻塞 I/O 会导致载体线程 Pinning；而 JDK 24/25（JEP 491）已从 JVM 底层消除了 `synchronized` 的 Pinning 问题',
        '为了让虚拟线程跑得更快，应当给每条虚拟线程通过 `ThreadLocal` 缓存大尺寸 `byte[]` 缓冲，并将虚拟线程大规模用于纯 CPU 密集型矩阵计算'
      ],
      answer: [0, 1, 2],
      hint: '虚拟线程的核心适用场景是高并发 I/O 还是 CPU 密集型计算？百万虚拟线程配合 ThreadLocal 缓存大对象会发生什么？',
      explanation: 'A、B、C 全部正确且是架构师级必知细节。D 包含两个典型反模式：① 虚拟线程不池化且数量可达数十万，在 `ThreadLocal` 缓存大对象会直接打爆堆内存（现代替代是不可变 `ScopedValue`）；② 虚拟线程无法突破物理 CPU 核数限制，纯 CPU 密集型计算不会触发 I/O Unmount，不适合用海量虚拟线程。'
    },
    {
      id: 'ex-m3-11',
      chapterId: 'threadpool-async-loom',
      type: 'code',
      difficulty: '中级',
      tags: ['ThreadLocal', '内存泄漏', '线程复用串号'],
      source: '企业级多租户 SaaS 生产防串号规范',
      question: '某多租户系统在 Tomcat Filter 中使用 `TENANT_CTX` 绑定当前请求的租户信息，线上偶发“用户 A 看到用户 B 账单”的严重串号事故，且老年代持续增长。请在 `finally` 块中补全根治串号与内存泄漏的关键清理语句：',
      code: `public class TenantFilter implements Filter {
    private static final ThreadLocal<TenantInfo> TENANT_CTX = new ThreadLocal<>();

    @Override
    public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        TENANT_CTX.set(resolveTenant(req));
        try {
            chain.doFilter(req, res);
        } finally {
            _____; // 请补全彻底清理 ThreadLocal 的语句
        }
    }
}`,
      codeLang: 'java',
      placeholder: '例如：TENANT_CTX.remove();',
      acceptedAnswers: [
        'TENANT_CTX.remove();',
        'TENANT_CTX.remove()'
      ],
      solutionCode: `TENANT_CTX.remove();`,
      hint: '注意不能用 `TENANT_CTX.set(null)`，虽然能置空 Value 但 Entry 槽位依然残留；请调用彻底摘除 Entry 的标准方法。',
      explanation: 'Tomcat 工作线程长期复用，必须在 `finally` 块中无条件调用 `TENANT_CTX.remove()`。`remove()` 会精准定位当前 `ThreadLocalMap` 中的 Entry，将 Key 弱引用与 Value 强引用一并清除并触发 `expungeStaleEntry` 压缩哈希表，彻底根治租户上下文串号与内存泄漏。切忌用 `set(null)` 替代 `remove()`。'
    },
    {
      id: 'ex-m3-12',
      chapterId: 'threadpool-async-loom',
      type: 'scenario',
      difficulty: '专家',
      tags: ['CompletableFuture', '线程池死锁', '故障排查'],
      source: '大厂电商商品详情页压测真实 P0 假死案例',
      question: '某商品详情聚合服务配置了一个固定大小 `core=max=32, queue=5000` 的 `bizPool`。父请求进入 `bizPool` 后，内部又通过 `CompletableFuture.supplyAsync(..., bizPool)` 并行提交 3 个子查询任务并调用 `.join()` 等待结果。日常流量正常，大促压测到 300 QPS 时接口 100% 超时假死，线程 dump 显示 `bizPool` 全部 32 条线程都 `WAITING` 在 `CompletableFuture.join()`，队列积压满子任务。请勾选正确的根因分析与治理措施：',
      checklist: [
        { text: '根因是典型“父子任务共用同一线程池引发的线程饥饿死锁（Thread Starvation Deadlock）”：32 个父任务占满全部工作线程并阻塞等待队列里的子任务，无人消费队列导致永久死锁', isKey: true },
        { text: '严格拆分父编排线程池与子下游调用线程池（物理隔离），禁止存在依赖等待关系的任务共用同一个有界线程池', isKey: true },
        { text: '为下游 `CompletableFuture` 补充 `orTimeout()` / `completeOnTimeout()` 超时降级控制，尽量使用 `thenCombine` 等非阻塞组合避免工作线程同步卡死', isKey: true },
        { text: '只需把 `bizPool` 的队列容量从 5000 调大为无界队列 `Integer.MAX_VALUE`，即可彻底消除死锁', isKey: false },
        { text: '去掉自定义 `bizPool`，全部改用默认的 `ForkJoinPool.commonPool()` 即可在高并发阻塞 I/O 下永不阻塞', isKey: false }
      ],
      hint: '想一想队列容量变大能不能让已经被 `join()` 占满的 32 条线程空出来？公共 `ForkJoinPool` 适合跑慢速阻塞 I/O 吗？',
      explanation: '这是 `CompletableFuture` 生产实践中最经典的隐蔽死锁：只要有 >= 32 个父任务同时涌入 `bizPool`，全部工作线程都在等子任务，而全部子任务都在队列里等线程，**把队列调到无限大只会让更多任务积压直至 OOM，丝毫无法解开死锁**！同样，默认 `ForkJoinPool.commonPool()` 线程数极少（2 核容器仅 1 线程）且全局共享，跑阻塞 I/O 会拖垮整台 JVM。根治之道永远是**父子线程池严格隔离 + 强制超时降级 +（在 JDK 21+ 场景下）拥抱虚拟线程消除线程数瓶颈**。'
    },

    // -------- Chapter 12: distributed-lock-idempotency (ex-m3-13 ~ ex-m3-16) --------
    {
      id: 'ex-m3-13',
      chapterId: 'distributed-lock-idempotency',
      type: 'single',
      difficulty: '高级',
      tags: ['Redisson', 'Watchdog', 'Redis分布式锁'],
      source: 'Redisson 源码 + 企业实战',
      question: '某工程师使用 Redisson 分布式锁保护一段可能耗时 25 秒的复杂对账业务，写下了 `boolean ok = lock.tryLock(3, 10, TimeUnit.SECONDS);`。关于该代码的运行行为，以下说法哪项是**正确**的？',
      options: [
        'Redisson 会自动开启 Watchdog，每隔 3.3 秒将锁自动续期至 10 秒，直到业务 25 秒后执行 `unlock()`',
        '因为显式传入了大于 0 的 `leaseTime = 10`，**Redisson Watchdog 自动续期机制会被完全关闭**！业务跑到第 10 秒时锁就会提前过期，引发并发重入与后续解锁异常',
        'Redisson 会因为业务超时自动回滚数据库事务并强制终止当前线程',
        '该写法只在 Redis Cluster 下关闭 Watchdog，单机 Redis 下依然会自动续期'
      ],
      answer: 1,
      hint: '检查 Redisson `tryAcquireAsync(waitTime, leaseTime, unit, threadId)` 源码中 `if (leaseTime > 0)` 分支是否调用 `scheduleExpirationRenewal()`。',
      explanation: '这是 Redisson 最容易踩中的线上大坑！Redisson 源码中只有当 `leaseTime == -1`（或调用无 `leaseTime` 参数的 `lock.lock()` / `lock.tryLock(3, TimeUnit.SECONDS)` 重载）时，才会使用默认的 `lockWatchdogTimeout`（30 秒）并启动 `HashedWheelTimer` 每 10 秒自动续期。一旦显式传入了正数 `leaseTime`，Redisson 认为开发者自行掌控锁生命周期，**彻底禁用 Watchdog**！正确启用续期的写法是 `lock.tryLock(3, -1, TimeUnit.SECONDS)`。'
    },
    {
      id: 'ex-m3-14',
      chapterId: 'distributed-lock-idempotency',
      type: 'multi',
      difficulty: '专家',
      tags: ['DDIA', 'Redlock', 'Fencing Token', '防超卖'],
      source: '《数据密集型应用系统设计 (DDIA)》Ch.8',
      question: '结合 Martin Kleppmann 在《DDIA》第 8 章关于分布式锁与并发正确性的论述，以下哪些结论是**正确**的？',
      options: [
        '如果分布式锁仅用于“提升效率”（如避免重复执行某项耗时的缓存预热），单节点/主从 Redis 配合 Watchdog 往往已足够，不必过度设计复杂的 Redlock',
        '如果系统要求严格的“正确性”（如防资金双扣、防覆盖最新状态），即使使用 ZooKeeper/etcd 强一致 CP 分布式锁，客户端的 Full GC STW 长停顿仍可能导致锁过期后的延迟写入破坏数据',
        '引入单调递增的 **Fencing Token（栅栏令牌）** 并由**存储服务端（如数据库）原子校验拒绝小于已见最大令牌的写入**，是防御进程停顿引发过时写入的根本机制',
        '在高并发热点秒杀扣库存场景下，数据库版本号乐观锁（`WHERE id=? AND version=?`）吞吐量显著高于原子条件更新（`WHERE id=? AND stock>=?`）且不会出现少卖'
      ],
      answer: [0, 1, 2],
      hint: '回顾 DDIA Ch.8 的“Efficiency vs Correctness”区分，并对比秒杀热点下版本号乐观锁与原子条件更新的表现。',
      explanation: 'A、B、C 完整准确地概括了《DDIA》Ch.8 的精髓：分布式锁本身只是客户端侧的协作建议，无法对抗 GC STW 或网络延迟，正确性底线必须由存储层借助 Fencing Token 或原子 CAS 校验来守住。D 恰恰说反了：高并发热点下版本号乐观锁会导致海量 `version` 冲突失败与严重“少卖”，而原子条件更新 `WHERE id=? AND stock>=?` 借助 InnoDB 当前读排队扣减，吞吐更高且零少卖。'
    },
    {
      id: 'ex-m3-15',
      chapterId: 'distributed-lock-idempotency',
      type: 'code',
      difficulty: '高级',
      tags: ['防超卖', 'MySQL原子更新', '当前读'],
      source: '高并发电商交易架构实战',
      question: '为防止并发扣减库存出现超卖（扣成负数），同时避免版本号乐观锁在高并发热点下引发严重“少卖”，请补全以下 MySQL 原子条件扣减 SQL 的 `WHERE` 过滤条件（已知主键列为 `sku_id`，可用库存列为 `available_stock`，参数占位符用 `?`）：',
      code: `UPDATE t_sku_stock
SET available_stock = available_stock - ?
WHERE _____; -- 请补全 WHERE 之后的两个原子条件（如 sku_id = ? AND ...）`,
      codeLang: 'sql',
      placeholder: '例如：sku_id = ? AND available_stock >= ?',
      acceptedAnswers: [
        'sku_id = ? AND available_stock >= ?',
        'sku_id = ? AND available_stock >= ?;',
        'available_stock >= ? AND sku_id = ?',
        'available_stock >= ? AND sku_id = ?;',
        'sku_id = ? and available_stock >= ?'
      ],
      solutionCode: `UPDATE t_sku_stock
SET available_stock = available_stock - ?
WHERE sku_id = ? AND available_stock >= ?;`,
      hint: '用 `AND` 同时定位目标 `sku_id` 并原子断言剩余库存 `available_stock` 大于等于本次扣减数量。',
      explanation: '在 InnoDB 引擎中，`UPDATE` 语句触发的是**当前读（Current Read）**，会自动获取匹配行的排他行锁（X Lock），并基于最新已提交版本判断 `available_stock >= ?`。该方案把“校验库存 + 扣减库存”合并为单条原子 SQL：若返回受影响行数 `affected_rows == 1` 则扣减成功，返回 `0` 则库存不足，既绝不会扣成负数，也避免了版本号冲突导致的“少卖”问题。'
    },
    {
      id: 'ex-m3-16',
      chapterId: 'distributed-lock-idempotency',
      type: 'scenario',
      difficulty: '专家',
      tags: ['分布式锁与事务顺序', 'Fencing Token', '幂等性', '资损排查'],
      source: '支付核心链路 P0 资损事故复盘',
      question: '某核心支付系统发生两起严重资损：① 工程师在 Spring `@Transactional` 事务方法内部用 Redisson 加锁/解锁，高并发下同一订单仍被重复入账；② 某结算节点因突发 45 秒 Full GC 停顿导致锁租约过期，苏醒后把旧余额写入数据库，覆写了另一节点刚刚提交的新余额。请勾选正确的根因分析与架构修复方案：',
      checklist: [
        { text: '事故 ① 根因是锁在事务提交前就提前释放：线程 B 拿到锁时线程 A 的事务尚未提交，B 读不到 A 的未提交修改导致重复入账；必须将分布式锁移至 `@Transactional` 事务外层（确保“先提交事务、后释放锁”）', isKey: true },
        { text: '在支付入账本地事务中落地“唯一业务键幂等表（UNIQUE KEY）+ 订单状态机 CAS（`WHERE id=? AND status=\'UNPAID\'`）”，即使分布式锁失效也能在数据库层守住绝不重复入账底线', isKey: true },
        { text: '针对事故 ② 的 GC 停顿过时写，在存储层引入单调递增的 Fencing Token（或强制基于乐观版本/余额增量更新 `balance = balance + delta`），由数据库原子拒绝过时令牌的覆写请求', isKey: true },
        { text: '只要把 Redisson 的 `leaseTime` 从 30 秒硬编码调大到 10 分钟，就能从数学上 100% 保证不会再发生任何过时写与双扣问题', isKey: false },
        { text: '将 MySQL 事务隔离级别降级为 `READ UNCOMMITTED`（读未提交）即可彻底解决事故 ① 中分布式锁在事务内提前释放的问题', isKey: false }
      ],
      hint: '牢记两条金融级架构铁律：① 锁必须在事务提交之后释放；② 正确性绝不能仅靠客户端锁的超时长度来赌，必须有存储层幂等与令牌/CAS 兜底。',
      explanation: '事故 ① 揭示了经典陷阱：**锁范围必须严格包裹事务范围**（`lock -> begin tx -> write -> commit tx -> unlock`），否则解锁与提交之间的时间窗会击穿互斥性；切忌将数据库降级为 `READ UNCOMMITTED`（会引发脏读与回滚污染）。事故 ② 印证了《DDIA》Ch.8 的铁律：无论把 `leaseTime` 调到 10 分钟还是 1 小时，异步网络延迟与极端 STW 停顿理论上都可能超期（而且调大 `leaseTime` 还会关闭 Watchdog 并在宕机后造成长时间不可用），唯有在存储层叠加**唯一幂等约束 + 状态机 CAS + Fencing Token / 增量更新**，才能构筑金融级零资损防线。'
    }
  ]
};
