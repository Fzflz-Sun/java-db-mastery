export default {
  id: 'mod1',
  number: '01',
  title: 'Java 核心底层与现代 LTS 特性',
  subtitle: '从 JVM 对象内存布局、集合源码到 Java 17/21/25 现代企业后端实战',
  icon: '☕',
  level: '夯实底层',
  estimatedHours: 14,
  books: [
    { title: 'Effective Java (第3版)', author: 'Joshua Bloch', chapters: 'Item 10-17, 28-33, 45-48' },
    { title: 'Java核心技术·卷I (第12版)', author: 'Cay S. Horstmann', chapters: 'Ch.4-Ch.9' },
    { title: 'OpenJDK JEP Specs (Java 21/25 LTS)', author: 'OpenJDK', chapters: 'JEP 409, 441, 444, 491' }
  ],
  chapters: [
    // =========================================================================
    // Chapter 1: 对象内存布局、值传递与不可变设计
    // =========================================================================
    {
      id: 'java-object-memory',
      title: '1. 对象内存布局、值传递与不可变设计',
      difficulty: '高级',
      readTime: '26 分钟',
      summary: '穿透 HotSpot 64 位对象头与字段对齐细节，规避 32GB 指针压缩失效陷阱，掌握严格值传递与不可变领域模型工程实践。',
      tags: ['HotSpot对象头', 'CompressedOops', 'JOL', 'Record不可变设计'],
      books: ['《Effective Java》Item 15-17', '《Java核心技术·卷I》Ch.4', 'OpenJDK JEP 450/519'],
      enterpriseContext: '大型电商与风控系统常在 JVM 堆内缓存千万级 DTO/订单快照，若忽视对象头膨胀、>32GB 堆内存指针压缩失效以及浅不可变集合暴露，会直接引发 OOM、GC 停顿飙升与并发脏写事故。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、HotSpot 64 位对象内存布局与 JOL 实测剖析',
          blocks: [
            {
              type: 'text',
              content: '在 64 位 HotSpot JVM 中，堆内存里的每一个普通对象都由三部分连续字节构成：**对象头（Object Header）**、**实例数据（Instance Data）** 与 **对齐填充（Alignment Padding）**。理解这三部分的精确字节数，是做亿级缓存容量规划与内存瘦身的基本功。\n\n在默认开启指针压缩（`-XX:+UseCompressedOops` 与 `-XX:+UseCompressedClassPointers`）的 64 位 JVM 中，普通对象的对象头固定占用 **12 字节**：其中 **Mark Word** 占 8 字节（存储哈希码、GC 分代年龄、锁状态标志、线程持有的锁指针等），**压缩类型指针（Klass Pointer）** 占 4 字节（指向 Metaspace 中的类元数据 `InstanceKlass`）。若是数组对象，对象头末尾还会额外增加 **4 字节数组长度（Array Length）**，总计 16 字节。'
            },
            {
              type: 'diagram',
              title: '图 1-1：64 位 HotSpot JVM 对象内存布局与 Mark Word 状态位分布（开启指针压缩）',
              content: `+--------------------------------------------------------------------------------+
|                        64-bit HotSpot Object Layout                            |
+-------------------------------+-----------------------+------------------------+
|  Mark Word (8 Bytes / 64 bit) | Klass Ptr (4 Bytes)   | [Array Len: 4B, 数组]  |
+-------------------------------+-----------------------+------------------------+
|  Instance Data (按字段宽度重排: long/double -> int/float -> short/char -> byte) |
+-------------------------------------------------------+------------------------+
|  Alignment Padding (补齐至 8 字节整数倍，由 -XX:ObjectAlignmentInBytes=8 控制)  |
+-------------------------------------------------------+------------------------+

Mark Word 64-bit 复用位结构（最低 2~3 bit 决定当前状态）:
+--------------------------------------------------+--------+------+------+------+
| 无锁 Normal   | unused(25) | identity_hash(31)   | unused | age4 | 0    | 01   |
| 轻量级锁      | ptr_to_lock_record (62 bit, 指向栈帧 Lock Record)        | 00   |
| 重量级锁      | ptr_to_heavyweight_monitor (62 bit, 指向 ObjectMonitor)  | 10   |
| GC 标记中     | (GC 阶段复用，如转发指针 Forwarding Pointer)             | 11   |
+--------------------------------------------------+--------+------+------+------+
注：偏向锁（101）自 JDK 15 (JEP 374) 起默认禁用，Java 21+ 已进入废弃移除阶段。`
            },
            {
              type: 'text',
              content: 'HotSpot 并**不会**严格按照源码声明顺序排布实例字段，而是执行**字段重排序（Field Reordering）**以减少内部空洞：默认策略下，宽字段优先（`long`/`double` 8B → `int`/`float` 4B → `short`/`char` 2B → `byte`/`boolean` 1B → 对象引用 `oop` 4B），同时满足**父类字段永远排在子类字段之前**（且在父类与子类边界可能产生间隙，新版 HotSpot 支持将子类的窄字段填入对象头或父类的对齐空隙中，即 Gap Filling）。\n\n最后，整个对象的总大小必须向上补齐为 **8 字节的整数倍**。这是因为 CPU 缓存行与对齐访问需要边界对齐，更是为了支撑后文核心的 32GB 指针压缩机制。顺带一提，Java 24（实验特性 JEP 450）及 **Java 25 LTS（JEP 519, Compact Object Headers）** 引入了 `-XX:+UseCompactObjectHeaders`，将 Klass Pointer 折叠进 64 位 Mark Word，把对象头从 **12 字节压缩到 8 字节**，对小对象密集型微服务可直接降低 10%～22% 堆内存占用与 GC 压力。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '使用 OpenJDK JOL (Java Object Layout) 透视真实对象字节布局',
              content: `import org.openjdk.jol.info.ClassLayout;

public class ObjectLayoutDemo {
    static class OrderItem {
        private boolean refunded; // 1 byte (声明在最前，但会被重排)
        private long orderId;     // 8 bytes
        private int quantity;     // 4 bytes
        private String skuCode;   // 4 bytes (CompressedOops 开启)
    }

    public static void main(String[] args) {
        OrderItem item = new OrderItem();
        System.out.println(ClassLayout.parseInstance(item).toPrintable());
    }
}
/* 64-bit JVM (-XX:+UseCompressedOops) 实际输出解读：
OFFSET  SIZE               TYPE DESCRIPTION
     0     4                    (object header: mark)      // Mark Word 低 4B
     4     4                    (object header: mark)      // Mark Word 高 4B
     8     4                    (object header: class)     // Compressed Klass 4B
    12     4                int OrderItem.quantity         // 巧妙填入 12..16 空隙！
    16     8               long OrderItem.orderId          // 8B 对齐起点 16
    24     1            boolean OrderItem.refunded         // 1B
    25     3                    (alignment/padding gap)    // 为引用 4B 对齐补空 3B
    28     4   java.lang.String OrderItem.skuCode          // 4B 压缩引用
Instance size: 32 bytes  (恰好为 8 的倍数，尾部无需额外 Padding)
*/`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业实战视角：警惕 CPU 缓存行伪共享（False Sharing）',
              content: '现代 x86/ARM64 CPU 的 L1/L2 Cache Line 大小通常为 **64 字节**。若两个被不同核心高频并发修改的 `volatile long` 计数器恰好落在同一个 32B/64B 对象布局或相邻数组中，即使它们逻辑完全独立，MESI 缓存一致性协议也会让两个核心的缓存行反复失效（Cache Ping-Pong），吞吐暴跌 5～10 倍。\n\nJDK 内部（如 `LongAdder` 的 `Cell`、`Thread` 的随机种子、`ConcurrentHashMap.CounterCell`）通过 `@jdk.internal.vm.annotation.Contended` 注解在字段前后自动填充 **128 字节**空白来隔绝伪共享（业务代码如需启用需加 JVM 参数 `-XX:-RestrictContended`，或采用 Disruptor 经典的 `long p1, p2, ..., p7` 继承填充手法）。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、>32GB 堆内存悬崖：CompressedOops 指针压缩失效陷阱',
          blocks: [
            {
              type: 'text',
              content: '为什么资深 Java 架构师在生产环境配置堆内存时，常宁可给 **`-Xmx30g` 或 `-Xmx31g`**，也绝不轻易设为 **`-Xmx32g` 或 `-Xmx34g`**？答案就在 **CompressedOops（普通对象指针压缩）** 的寻址数学原理中。\n\n在 64 位操作系统中，原生指针宽 8 字节，但对象引用占据了业务对象内存的极大比例（例如 `HashMap.Node`、`String`、`ArrayList`）。HotSpot 利用了“**所有 Java 对象都按 8 字节对齐**”这一铁律：任何合法对象的真实内存地址，其最低 3 个二进制位必然恒为 `000`。因此 JVM 只需在对象内部存储 32 位压缩指针，寻址时左移 3 位（`oop << 3`），就能表达 `2³² × 8B = 32GB` 的堆地址空间！'
            },
            {
              type: 'diagram',
              title: '图 1-2：CompressedOops 位移解码与 32GB 悬崖效应',
              content: `32-bit Compressed Oop (存储在堆对象字段中，仅占 4 字节):
[ 31 ............... 0 ]  <-- 最多表示 2^32 (约 42.9 亿) 个对象槽位
           |
           v  (CPU 硬件指令左移 3 位: LEA reg, [base + reg*8])
64-bit Real Heap Address:
[ 34 ...... 3 | 0 0 0 ]   <-- 最低 3 位恒为 000（8 字节对齐红利）
最大可寻址堆空间 = 2^32 * 8 Bytes = 34,359,738,368 Bytes = 32 GB

【生产容量悬崖效应】
-Xmx31g (CompressedOops ON)  : 引用 4B | 31GB 堆可用有效对象数 ≈ 100% 基准
-Xmx33g (CompressedOops OFF) : 引用 8B | 对象整体膨胀 20%~40%，L3 Cache 命中率骤降
                               实际能装下的业务对象数量反而少于 31GB 堆！
-Xmx48g (CompressedOops OFF) : 直到 ~46GB~48GB，有效容量才重新追平 31GB！`
            },
            {
              type: 'table',
              title: '不同堆内存区间下的 CompressedOops 工作模式与性能影响',
              headers: ['堆大小区间 (-Xmx)', '指针压缩模式', '解码成本', '工程评估与建议'],
              rows: [
                ['< 4 GB', 'Unscaled (32-bit 直接寻址)', '零额外位移指令，极致性能', '最理想的中小微服务规格，优先水平扩 Pod'],
                ['4 GB ~ ~31.5 GB', 'Zero-based CompressedOops (base=0, shift=3)', '单条位移指令，无需堆基址寄存器', '单机大堆黄金甜点区，推荐上限设为 30g~31g'],
                ['~31.5 GB ~ 32 GB', 'Heap-based 或直接关闭（视 OS 保留区而定）', '需基址加法或完全失效', '高危灰色边界！必须通过 JVM 启动日志确认实际状态'],
                ['> 32 GB（默认 8B 对齐）', 'CompressedOops 自动关闭（引用翻倍至 8B）', '对象膨胀、内存带宽压力飙升、GC 扫描变慢', '除非业务确实需要 >= 48GB 堆，否则绝不跨过 32GB 线']
              ]
            },
            {
              type: 'code',
              lang: 'bash',
              title: '生产上线前必做校验：精确探测当前堆配置是否启用了 Zero-based CompressedOops',
              content: `# 1. 启动前快速探测不同 -Xmx 下的指针压缩模式（JDK 11/17/21/25 通用）
java -Xmx31g -Xlog:gc+heap+coops=info -version
# 期望输出: Heap address: 0x0000000080000000, size: 31744 MB, Compressed Oops mode: Zero based, Oop shift amount: 3

java -Xmx32g -Xlog:gc+heap+coops=info -version
# 警示：在多数 Linux 内核上 -Xmx32g 即会失去 Zero-based 甚至完全关闭 CompressedOops！

# 2. 对线上运行中的 JVM 进程检查真实生效参数
jcmd <PID> VM.flags | tr ' ' '\n' | grep -E 'UseCompressedOops|ObjectAlignmentInBytes|MaxHeapSize'`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 生产避坑指南：慎用 -XX:ObjectAlignmentInBytes=16 强行突破 32GB',
              content: '理论上把对齐粒度调大到 `-XX:ObjectAlignmentInBytes=16`，可以让 32 位指针左移 4 位从而寻址 **64GB** 堆。但代价是**所有对象的填充空洞都会向 16 字节对齐**（一个 20 字节对象会被撑大到 32 字节），对包含大量小对象的业务往往得不偿失，启用前必须通过生产流量压测对比真实堆占用与 P99 GC 停顿。'
            },
            {
              type: 'lab-link',
              labId: 'jvm-gc',
              title: '打开交互实验室：JVM 分代内存与 GC 模拟器',
              desc: '直观观察不同对象大小在 Eden/Survivor/Old 区的分配、晋升与压缩回收全过程。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、Java 严格值传递（Pass-by-Value）与 JIT 逃逸分析视角',
          blocks: [
            {
              type: 'text',
              content: '《Java核心技术·卷I》Ch.4 用极其笃定的措辞强调：**Java 程序设计语言总是采用按值调用（Call by Value），绝不存在“对象按引用传递（Call by Reference）”**。所有围绕参数传递的困惑，根源都在于混淆了“对象本身”与“指向对象的引用变量”。\n\n当方法被调用时，JVM 会在新压入的虚拟机栈帧（Stack Frame）的局部变量表中，为每个形参创建一份**实参比特位的完整副本**：对于基本类型（`int`、`long`），拷贝的是数值本身；对于引用类型（`Order`、`String`），拷贝的是**4 字节或 8 字节的对象地址（Reference Value）**。因此，方法体内重新给形参赋值（`order = new Order()`）只会改写当前栈帧里的指针副本，对调用方的原始变量毫发无损；但通过该指针副本去修改堆内对象的可变字段（`order.setAmount(...)`），由于实参和形参指向同一块堆内存，修改对调用方可见。'
            },
            {
              type: 'diagram',
              title: '图 1-3：方法调用栈帧中的“引用值拷贝”机制',
              content: `  Caller 栈帧 (main)                 Callee 栈帧 (reassignAndMutate)
 +-------------------+              +--------------------------------+
 | Order a = 0x7A01  | ===拷贝值==> | Order param = 0x7A01           |
 +---------+---------+              +---------------+----------------+
           |                                        | (1) param.setStatus("PAID") -> 修改 0x7A01
           |                                        | (2) param = 0x9F88          -> 仅改写形参槽位!
           v                                        v
     +------------------+                     +------------------+
     | Heap @ 0x7A01    |                     | Heap @ 0x9F88    |
     | status: "PAID"   |                     | status: "CANCEL" |
     +------------------+                     +------------------+
 结果：调用方变量 a 依然牢牢指向 0x7A01，永远不可能被 callee 改成 0x9F88！`
            },
            {
              type: 'code',
              lang: 'java',
              title: '值传递语义、包装类缓存陷阱与短生命周期值对象演示',
              content: `public class PassByValueAndCacheTrap {
    static class Account {
        long balance;
        Account(long balance) { this.balance = balance; }
    }

    static void trySwap(Account x, Account y) {
        Account tmp = x;
        x = y;      // 仅交换了栈帧内形参副本，调用方无感知
        y = tmp;
    }

    static void deduct(Account acc, long delta) {
        acc.balance -= delta; // 通过指针副本修改了堆上同一对象的状态
    }

    public static void main(String[] args) {
        Account a = new Account(100);
        Account b = new Account(200);
        trySwap(a, b);
        // a.balance 仍是 100，b.balance 仍是 200
        deduct(a, 30);
        // a.balance 变为 70

        // 经典陷阱：Integer 享元缓存 (-128 ~ 127) 与 == 比较指针值
        Integer n1 = 127, n2 = 127;
        Integer m1 = 128, m2 = 128;
        System.out.println(n1 == n2);      // true  (命中 IntegerCache 同一对象地址)
        System.out.println(m1 == m2);      // false (堆上新建两个对象，值传递的指针不同！)
        System.out.println(m1.equals(m2)); // true  (业务比较包装类必须用 equals 或 Objects.equals)
    }
}`
            },
            {
              type: 'callout',
              variant: 'info',
              title: 'ℹ️ 深度原理：不可变值对象会带来严重 GC 压力吗？JIT 逃逸分析的魔法',
              content: '很多工程师为了避免 `new` 出大量短生命周期小对象（如 `Money`、`Coordinate`），宁愿复用可变 DTO。但在现代 HotSpot C2 编译器下，这往往是**过早优化**：当 C2 通过**逃逸分析（Escape Analysis）**证明某个新创建对象不会逃逸出当前方法或线程时，会触发**标量替换（Scalar Replacement）**——根本不在堆上分配该对象，而是直接把它的字段拆散成 CPU 寄存器或栈上的原始标量变量，实现**零堆分配、零 GC 压力**！'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、不可变设计（Effective Java Item 17）、Java record 与防御性拷贝',
          blocks: [
            {
              type: 'text',
              content: 'Joshua Bloch 在《Effective Java》Item 17 中提出了贯穿高并发后端的铁律：**使可变性最小化（Minimize Mutability）**。真正的不可变对象（Immutable Object）在构造完成后的整个生命周期内状态恒定，天然具备**无锁线程安全**、**可自由跨线程/缓存共享**、**异常失败原子性**以及**绝不会破坏 `HashMap` 哈希桶一致性**四大工程红利。\n\n自 Java 16 正式定稿的 **`record`** 语法极大地降低了编写不可变值对象（Value Object）与 DTO 的样板代码：编译器自动生成 `final` 类（继承自 `java.lang.Record`）、全 `private final` 字段、全参构造器、访问器以及语义一致的 `equals`/`hashCode`/`toString`。但生产环境最常踩的坑在于：**`record` 只提供浅不可变（Shallow Immutability）！**只要组件中包含 `List`、`Map`、`Set`、数组或 `java.util.Date` 等可变引用，外部调用者仍可通过原始集合引用或 `record.items().add(...)` 悄无声息地篡改内部状态！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '企业级深度不可变领域快照：record + 紧凑构造器 + List.copyOf 防御性拷贝',
              content: `import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Objects;

/**
 * 订单风控与结算不可变快照（Value Object）
 * 遵循 Effective Java Item 17 & Item 50 防御性拷贝原则
 */
public record OrderSnapshot(
        String orderId,
        BigDecimal totalAmount,
        Instant createdAt,
        List<OrderLine> lines
) {
    public record OrderLine(String skuId, int quantity, BigDecimal unitPrice) {
        public OrderLine {
            Objects.requireNonNull(skuId, "skuId must not be null");
            if (quantity <= 0) {
                throw new IllegalArgumentException("quantity must be positive: " + quantity);
            }
            Objects.requireNonNull(unitPrice, "unitPrice must not be null");
            if (unitPrice.signum() < 0) {
                throw new IllegalArgumentException("unitPrice cannot be negative");
            }
        }
    }

    // 紧凑构造器（Compact Constructor）：参数校验 + 深度防御性拷贝
    public OrderSnapshot {
        Objects.requireNonNull(orderId, "orderId must not be null");
        Objects.requireNonNull(totalAmount, "totalAmount must not be null");
        Objects.requireNonNull(createdAt, "createdAt must not be null");
        Objects.requireNonNull(lines, "lines must not be null");
        if (lines.isEmpty()) {
            throw new IllegalArgumentException("order must contain at least one line");
        }
        // 关键防御：List.copyOf 会复制可变 List 并返回真正不可变集合；
        // 且若入参本身已是 List.of/copyOf 产物，它会自动跳过二次拷贝（O(1) 零开销）！
        // 同时它天然拒绝 null 元素，阻断空指针向核心域渗透。
        lines = List.copyOf(lines);
    }

    // 领域演进采用“with”风格返回新快照，绝不原地修改
    public OrderSnapshot withDiscountedAmount(BigDecimal discounted) {
        return new OrderSnapshot(orderId, discounted, createdAt, lines);
    }
}`
            },
            {
              type: 'table',
              title: '企业 DTO / 值对象实现方案横向对比',
              headers: ['实现方式', '不可变保证', '序列化兼容 (Jackson/MyBatis)', '典型陷阱与适用场景'],
              rows: [
                ['传统可变 POJO (Getter/Setter)', '无（任何线程随时可篡改）', '全生态开箱即用', '仅适合强依赖无参构造与延迟代理的 JPA `@Entity`'],
                ['Lombok `@Value`', '浅不可变（需手动配合防御性拷贝）', '需 `@Jacksonized` 或构造器配置', '强耦合编译器插件，升级新 JDK 版本偶发 APT 兼容风险'],
                ['Java `record` + 紧凑构造器防御拷贝', '语言级深度不可变 + 构造期不变量守卫', 'Jackson 2.12+、Spring 6、MyBatis 3.5.10+ 原生支持', '禁止继承其他类；数组组件需手动 `clone()` 并重写 `equals/hashCode`']
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试高频追问：在开启指针压缩的 64 位 JVM 中，`new Object()` 和 `new Object[0]` 各占多少字节？',
                  a: '两者竟然**都是 16 字节**！`new Object()` 的对象头为 8B(Mark Word) + 4B(Klass) = 12B，无实例字段，按 8 字节对齐填充 4B，总计 **16B**。而 `new Object[0]` 是数组对象，对象头为 8B(Mark Word) + 4B(Klass) + 4B(Array Length) = 16B，0 个元素且天然满足 8 字节对齐，总计也是 **16B**。'
                },
                {
                  q: '为什么把 `Collections.unmodifiableList(list)` 放在 `record` 构造器里依然不安全？',
                  a: '`Collections.unmodifiableList` 只是在原 `List` 外面套了一层只读视图包装器（View），**并没有拷贝底层数组**！调用方如果保留了传进去的那个 `ArrayList` 外部引用，随后执行 `originList.add(evilItem)`，会导致 `record` 内部的数据神不知鬼不觉地发生变化。必须使用 `List.copyOf(list)`（Java 10+）执行防御性拷贝。'
                },
                {
                  q: '如果 `record` 里有一个 `byte[] payload` 字段，为什么直接用默认 `equals`/`hashCode` 会有严重 Bug？',
                  a: 'Java 数组没有重写 `equals` 和 `hashCode`，默认比较的是**内存引用地址**！编译器为 `record` 生成的 `equals` 会对数组直接调用 `Objects.equals(a, b)`（本质仍是 `==`），导致两个内容完全相同的 `byte[]` 判为不相等；同时调用方拿到 `record.payload()` 还能直接修改数组元素。生产中应优先用 `ByteString`/不可变封装类，或手动在构造器与访问器中 `payload.clone()` 并重写 `Arrays.equals`/`Arrays.hashCode`。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 2: 集合框架源码与企业高并发选型陷阱
    // =========================================================================
    {
      id: 'java-collections-internals',
      title: '2. 集合框架源码与企业高并发选型陷阱',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '深入 HashMap 与 ConcurrentHashMap 的 JDK 8+ 位运算、红黑树化、协同扩容与分片计数源码，根除高并发集合写放大与内存泄漏隐患。',
      tags: ['HashMap源码', 'ConcurrentHashMap', 'LinkedHashMap LRU', 'CopyOnWrite陷阱'],
      books: ['《Effective Java》Item 10-11, 81', '《Java核心技术·卷I》Ch.9', 'JDK 8/21 java.util.concurrent 源码'],
      enterpriseContext: '集合类是业务代码调用频率最高的基础设施：一次错误的初始容量设置会导致反复扩容抖动，在高并发写路径误用 CopyOnWriteArrayList 会引爆 GC 风暴，而把可变 DTO 塞进 HashMap 当 Key 则会造成无法回收的幽灵内存泄漏。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、HashMap (JDK 8+) 源码剖析：扰动函数、2 的幂次与红黑树化阈值',
          blocks: [
            {
              type: 'text',
              content: 'JDK 8 的 `HashMap` 底层采用 **数组（`Node<K,V>[] table`）+ 单向链表 + 红黑树（`TreeNode`）** 的混合结构。它有四项精妙绝伦的工程设计，每一项都直接对应吞吐量与防攻击安全：\n\n1. **容量恒为 2 的幂次（`tableSizeFor`）**：当数组长度 `n = 2ᵏ` 时，`n - 1` 的二进制低 `k` 位全为 `1`，因此取模寻址 `hash % n` 可等价替换为单周期位运算 **`(n - 1) & hash`**。\n2. **高低 16 位异或扰动函数**：`hash(key)` 计算 `(h = key.hashCode()) ^ (h >>> 16)`。由于初期桶数组较短（如 16、64），直接取低位掩码会完全丢弃 `hashCode` 高 16 位的熵，异或扰动把高位特征混合进低位，大幅降低哈希碰撞率。\n3. **红黑树化双条件门槛**：很多人只记得链表长度达到 `TREEIFY_THRESHOLD = 8` 会转红黑树，却漏掉了 `treeifyBin()` 入口的硬性判断——**只有当 `table.length >= MIN_TREEIFY_CAPACITY (64)` 时才会真正树化**；若数组长度小于 64（如 16 或 32），`HashMap` 会优先执行 `resize()` 扩容来打散冲突，而非过早构建体积更大的 `TreeNode`！此外退化阈值为 `UNTREEIFY_THRESHOLD = 6`，留出 6 与 8 之间的滞后缓冲带，防止在阈值边缘反复插入/删除引发树链震荡。'
            },
            {
              type: 'diagram',
              title: '图 2-1：HashMap JDK 8 桶结构演化与扩容高低位链表拆分（e.hash & oldCap）',
              content: `【桶演化状态机】
  Empty Bin ──(put)──> Linked List (O(n)) ──(binCount>=7 即第9个节点 且 table.length>=64)──> Red-Black Tree (O(log n))
                             ^                                                                       |
                             +───────────────(扩容拆分后或 remove 节点数 <= 6)───────────────────────+

【JDK 8 扩容无需重新 hash 的位拆分黑科技（以 oldCap = 16 -> newCap = 32 为例）】
  oldCap   = 16 = 0001 0000    oldMask = 15 = 0000 1111
  newCap   = 32 = 0010 0000    newMask = 31 = 0001 1111  <-- 仅多关注了第 5 位 (bit 4)！

  原桶 idx = 5 (0101) 上的链表节点：
   - 节点 A: hash = ...0 0101  ──> (A.hash & 16) == 0  ──> 放入 loHead/loTail ──> 新桶 idx = 5 (原位不动)
   - 节点 B: hash = ...1 0101  ──> (B.hash & 16) != 0  ──> 放入 hiHead/hiTail ──> 新桶 idx = 5 + 16 = 21

  尾插法保持原链表顺序，彻底根除 JDK 7 并发扩容头插法导致的环形链表 CPU 100% 死循环！`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'JDK 8+ HashMap 核心源码提炼与企业级精准预容量写法',
              content: `// 1. 扰动函数：高位参与低位运算，仅需 2 条 CPU 指令
static final int hash(Object key) {
    int h;
    return (key == null) ? 0 : (h = key.hashCode()) ^ (h >>> 16);
}

// 2. JDK 8 putVal 树化触发片段（注意循环计数细节）
// for (int binCount = 0; ; ++binCount) {
//     if ((e = p.next) == null) {
//         p.next = newNode(hash, key, value, null);
//         // binCount 从 0 开始，当 binCount == 7 时，新插入的是该桶第 9 个元素
//         if (binCount >= TREEIFY_THRESHOLD - 1) // 8 - 1 = 7
//             treeifyBin(tab, hash); // 内部还会校验 tab.length < 64 则改为 resize()!
//         break;
//     }
// }

// 3. 企业生产实践：已知需存入 expectedSize=1000 个元素，切忌写 new HashMap<>(1000)！
// 反例：new HashMap<>(1000) -> tableSizeFor 向上取整为 1024 -> 阈值 1024*0.75 = 768 -> 存到第 769 个必触发扩容！
// 正例 A（Java 19+ / Java 21 LTS 推荐标准 API）：
Map<String, Object> modernMap = HashMap.newHashMap(1000); // 内部自动按 ceil(1000 / 0.75) 计算为 2048

// 正例 B（Java 8~17 通用公式）：
int initialCap = (int) Math.ceil(1000 / 0.75d) + 1;
Map<String, Object> legacyMap = new HashMap<>(initialCap);`
            },
            {
              type: 'callout',
              variant: 'book',
              title: '📚 源码注释中的数学之美：为什么红黑树化阈值定为 8？',
              content: 'Doug Lea 在 `HashMap` 源码头部注释中给出了解释：在默认负载因子 `0.75` 且 `hashCode()` 服从良好随机分布的前提下，单个哈希桶的链表长度近似服从 `λ = 0.5` 的**泊松分布（Poisson Distribution）**。链表长度达到 8 的概率为 `P(k=8) = e⁻⁰·⁵ × 0.5⁸ / 8! ≈ 0.00000006`（不到千万分之一）。正常业务几乎永远不会触发昂贵的 `TreeNode`（单个节点体积是普通 `Node` 的约 2 倍），只有遭遇极端糟糕的 `hashCode()` 或恶意 HashDoS 碰撞攻击时，红黑树才会作为 `O(log n)` 兜底防线启动。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、ConcurrentHashMap (JDK 8+) 高并发内核：桶头锁、协同扩容与分片计数',
          blocks: [
            {
              type: 'text',
              content: 'JDK 7 的 `ConcurrentHashMap` 使用固定并发度（默认 16 个）的 `Segment` 分段锁（继承自 `ReentrantLock`），一旦桶数组扩容到几万，16 把粗粒度锁依然会产生严重争抢。JDK 8 进行了彻底重构，锁粒度细化至**单个哈希桶的头节点**，并融合了三项大师级无锁/低争用并发设计：\n\n1. **写路径“CAS + 桶头 `synchronized`”**：`putVal()` 遇到空桶时，直接通过 **`casTabAt`** 无锁 CAS 写入首个节点；只有发生哈希冲突时，才对桶头节点 `f` 加 **`synchronized (f)`** 锁（JVM 现代轻量级/自适应自旋锁在低竞争下比 `ReentrantLock` 省内存且无 `AQS` 节点开销）。\n2. **`ForwardingNode`（`hash = MOVED = -1`）与多线程协同扩容**：当某个线程触发 `transfer()` 扩容并迁移完一个旧桶后，会在原桶放一个 `ForwardingNode` 占位指针指向新表 `nextTable`。其他线程执行 `get()` 遇到 `ForwardingNode` 会透明路由到新表；执行 `put()` 遇到它则**不会傻等**，而是调用 `helpTransfer()` 主动认领一块连续桶步长（`stride >= 16`）**一起帮忙搬数据**，让多核 CPU 并发吞掉扩容耗时！\n3. **分片计数（`baseCount` + `CounterCell[]`）**：如果每次 `put`/`remove` 都对同一个 `AtomicLong` 做 CAS 累加，64 核机器下缓存行争用会彻底拖垮写性能。`ConcurrentHashMap` 借用了 `LongAdder` 的思想：无竞争时 CAS 更新 `baseCount`，一旦发生 CAS 失败则将增量分散到带有 `@Contended` 隔离的 `CounterCell[]` 数组中，`mappingCount()` 汇总所有分片值即可。'
            },
            {
              type: 'diagram',
              title: '图 2-2：ConcurrentHashMap (JDK 8+) 并发写、协同扩容与分片计数架构',
              content: `                         putVal(key, val)
                                |
          +---------------------+---------------------+
          |                     |                     |
    [桶为 null]          [头节点 hash == -1]     [普通链表/红黑树头]
          |              (ForwardingNode)             |
          v                     |                     v
   casTabAt() 无锁插入          v              synchronized (head)
          |             helpTransfer()         桶内局部串行写入/树化
          |             认领 stride 桶协同迁移        |
          +---------------------+---------------------+
                                |
                                v
                       addCount(1L, binCount)
                 +--------------+--------------+
                 | 无争用                      | CAS 竞争失败
                 v                             v
         CAS 更新 baseCount        哈希映射到 @Contended CounterCell[i]
                                   (彻底消除多核单点缓存行争抢)`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'ConcurrentHashMap 生产高危陷阱：computeIfAbsent 递归死锁与阻塞 I/O',
              content: `import java.util.concurrent.ConcurrentHashMap;

public class ConcurrentHashMapPitfalls {
    private final ConcurrentHashMap<String, String> cache = new ConcurrentHashMap<>();

    // ❌ 致命反例 1（JDK 8 经典线上死锁）：在 computeIfAbsent lambda 内再次更新同一个 Map！
    // 若 keyA 与 keyB 恰好落入同一哈希桶（甚至跨桶触发 ReservationNode），JDK 8 会直接死循环/死锁；
    // JDK 9+ 虽然会主动抛出 IllegalStateException: Recursive update，但依然会击穿业务。
    public String recursiveDeadlock(String key) {
        return cache.computeIfAbsent(key, k -> {
            // 严禁在回调内嵌套调用同一 map 的 put/computeIfAbsent！
            return cache.computeIfAbsent("prefix:" + k, p -> "value");
        });
    }

    // ❌ 致命反例 2：在 computeIfAbsent 内执行慢速 DB/RPC I/O！
    // 由于 computeIfAbsent 持有当前哈希桶的 synchronized 锁，所有哈希冲突落到同一桶的
    // 完全不相关的 key 读写/写入都会被阻塞整整 500ms（甚至在 Java 21 虚拟线程下引发 Pinning）！
    public String blockingIoInsideBucketLock(String skuId) {
        return cache.computeIfAbsent(skuId, this::slowRpcQuery); // 高并发下极易雪崩
    }

    // ✅ 生产正例：用 CompletableFuture 占位（单飞模式 SingleFlight），秒级释放桶锁！
    private final ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<String>> inflight =
            new ConcurrentHashMap<>();

    public String safeSingleFlightLoad(String skuId) {
        var future = inflight.computeIfAbsent(skuId,
                k -> java.util.concurrent.CompletableFuture.supplyAsync(() -> slowRpcQuery(k)));
        try {
            return future.join();
        } catch (RuntimeException ex) {
            inflight.remove(skuId, future); // 失败立即清理，避免缓存永久性异常 Future
            throw ex;
        }
    }

    private String slowRpcQuery(String skuId) { return "sku-detail:" + skuId; }
}`
            },
            {
              type: 'callout',
              variant: 'info',
              title: 'ℹ️ 为什么 ConcurrentHashMap 严格禁止 null Key 和 null Value？',
              content: 'Doug Lea 亲自解释过这个经典的**二义性问题（Ambiguity Problem）**：在单线程 `HashMap` 中，`map.get(k) == null` 后可以再调 `map.containsKey(k)` 来区分“键不存在”还是“键对应的值就是 `null`”。但在并发场景下，两次调用之间并非原子操作——其他线程可能已经插入或删除了该键！因此 `ConcurrentHashMap`（以及 `ConcurrentSkipListMap`）在源头直接抛出 `NullPointerException` 杜绝二义性。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、LinkedHashMap 实现 LRU 缓存与 CopyOnWriteArrayList 写放大灾难',
          blocks: [
            {
              type: 'text',
              content: '`LinkedHashMap` 继承自 `HashMap`，它在每个哈希节点上额外维护了 `before` 和 `after` 两个指针，将所有条目串成一条**全局双向链表**。构造时若将第 3 个参数 `accessOrder` 设为 **`true`**，每次 `get()` 或更新都会触发钩子 `afterNodeAccess()` 把节点移动到链表尾部（最近访问）；再重写 `removeEldestEntry(Map.Entry<K,V> eldest)`，当 `size() > capacity` 时返回 `true`，即可在 `O(1)` 时间复杂度下自动淘汰表头最久未使用的元素——这就是最简洁的 **LRU（Least Recently Used）缓存**实现。\n\n另一个在企业项目中频频引发故障的并发容器是 **`CopyOnWriteArrayList`**。它的设计哲学是“读写分离、写时全量拷贝”：每次 `add`、`set`、`remove` 都会加锁并通过 `Arrays.copyOf` 复制**整份底层数组**，修改完毕后原子替换 `volatile` 数组引用。读操作完全无锁且不会抛出 `ConcurrentModificationException`，但它存在惊人的**写放大（Write Amplification）**与**弱一致性（快照读）**：如果列表里有 2 万个元素且每秒写入 500 次，仅数组拷贝就会产生数十至数百 MB/s 的短命垃圾（甚至触发 G1 GC 的 Humongous 大对象分配），瞬间把服务打成 Full GC 风暴！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '基于 LinkedHashMap 的有界 LRU 缓存与企业级选型提示',
              content: `import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.locks.ReentrantReadWriteLock;

/**
 * 教学/轻量级有界 LRU 缓存（注意：LinkedHashMap 在 accessOrder=true 下，
 * 连 get() 都会修改双向链表指针，因此读写都必须加互斥锁，不能用 ReadLock！）
 */
public class BoundedLruCache<K, V> {
    private final int maxCapacity;
    private final LinkedHashMap<K, V> map;

    public BoundedLruCache(int maxCapacity) {
        if (maxCapacity <= 0) throw new IllegalArgumentException("maxCapacity must be > 0");
        this.maxCapacity = maxCapacity;
        // 关键：第 3 参数 accessOrder = true 开启按访问顺序维护双向链表
        int initialCap = (int) Math.ceil(maxCapacity / 0.75d) + 1;
        this.map = new LinkedHashMap<>(initialCap, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
                return size() > BoundedLruCache.this.maxCapacity;
            }
        };
    }

    public synchronized V get(K key) {
        return map.get(key); // 注意：accessOrder=true 会移动节点，属于写结构操作！
    }

    public synchronized void put(K key, V value) {
        map.put(key, value);
    }

    public synchronized int size() {
        return map.size();
    }
}
// 生产高并发建议：单把 synchronized 全局锁在多核高 QPS 下会成为瓶颈；
// 生产本地缓存请优先使用 Caffeine（W-TinyLFU 命中率远高于 LRU + 分片环形缓冲异步驱逐）。`
            },
            {
              type: 'table',
              title: '企业高并发 Java 集合选型决策矩阵',
              headers: ['集合类型', '底层结构与并发机制', '核心性能特征', '推荐场景 / 绝对禁区'],
              rows: [
                ['`HashMap`', '数组 + 链表 + 红黑树（非线程安全）', '读写均摊 `O(1)`', '单线程局部变量、只读静态配置；严禁多线程并发写入'],
                ['`ConcurrentHashMap`', 'CAS + 桶头 `synchronized` + `CounterCell`', '高并发极佳，弱一致迭代器', '高并发缓存、计数器、注册表；禁止在 `compute*` 中做阻塞 I/O'],
                ['`ConcurrentSkipListMap`', '无锁跳表（CAS 多层索引链表）', '读写 `O(log n)`，按键有序', '需要高并发范围查询（`subMap`）、时间窗口排行榜'],
                ['`CopyOnWriteArrayList`', '写时全量 `Arrays.copyOf` + `volatile` 引用', '读 `O(1)` 无锁，写 `O(n)` 拷贝', '仅限**极少写、海量读、小容量**（监听器列表、路由快照）；严禁高频写/大列表'],
                ['`ArrayDeque`', '循环动态数组（优于过时的 `Stack`/`LinkedList`）', '头尾操作均摊 `O(1)`，缓存局部性极佳', '替代 `LinkedList` 做单线程队列与栈（`LinkedList` 节点分散，Cache Miss 严重）'],
                ['`ConcurrentLinkedQueue`', 'Michael-Scott 无锁 CAS 链表队列', '无界非阻塞高吞吐', '注意 `.size()` 是 `O(n)` 遍历！高并发限流/生产消费请用有界 `ArrayBlockingQueue`']
              ]
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Mutable Key 陷阱：equals/hashCode 契约破坏引发的隐蔽内存泄漏',
          blocks: [
            {
              type: 'text',
              content: '《Effective Java》Item 10 与 Item 11 定义了 `equals` 与 `hashCode` 不可违背的数学契约：若 `a.equals(b)` 为 `true`，则 `a.hashCode()` 必须等于 `b.hashCode()`。但在企业生产中，比“忘了重写 `hashCode`”更隐蔽、杀伤力更大的是 **Mutable Key（可变键）篡改陷阱**。\n\n假设你把一个可变对象 `OrderKey(orderId=1001, status="INIT")` 作为 Key 放入 `HashMap` 或 `HashSet`，此时它按 `hashCode()` 落入了第 7 号哈希桶。随后业务代码修改了 `key.setStatus("PAID")`（而 `status` 恰好参与了 `hashCode()` 计算）。灾难立刻发生：当你再调用 `map.get(key)` 时，重新计算的哈希值指向了第 12 号桶，返回 **`null`**；当你调用 `map.remove(key)` 试图清理它时，同样找不到它！这个对象永远滞留在第 7 号桶中既无法读取也无法删除，直到整个 `Map` 被销毁——形成极其隐蔽的**逻辑内存泄漏**！'
            },
            {
              type: 'code',
              lang: 'java',
              title: '可变 Key 导致 HashMap 幽灵内存泄漏 + BigDecimal equals/compareTo 经典暗坑',
              content: `import java.math.BigDecimal;
import java.util.*;

public class MutableKeyMemoryLeakDemo {
    static class MutableKey {
        String id;
        String status; // ❌ 危险：可变字段参与了 hashCode 和 equals！

        MutableKey(String id, String status) { this.id = id; this.status = status; }

        @Override public int hashCode() { return Objects.hash(id, status); }
        @Override public boolean equals(Object o) {
            return o instanceof MutableKey other
                    && Objects.equals(id, other.id) && Objects.equals(status, other.status);
        }
    }

    public static void main(String[] args) {
        Map<MutableKey, byte[]> sessionCache = new HashMap<>();
        MutableKey key = new MutableKey("ORD-99", "INIT");
        sessionCache.put(key, new byte[1024 * 1024]); // 占用 1MB 内存

        // 业务流程中无意修改了 key 的内部字段
        key.status = "PAID";

        System.out.println("get(key) = " + sessionCache.get(key));        // null！（找不到）
        System.out.println("remove(key) = " + sessionCache.remove(key));  // null！（删不掉！）
        System.out.println("map.size() = " + sessionCache.size());        // 依然是 1！1MB 彻底泄漏！

        // 附加暗坑：BigDecimal 的 equals 比较标度(scale)，而 compareTo 仅比较数值
        Set<BigDecimal> hashSet = new HashSet<>();
        hashSet.add(new BigDecimal("1.0"));
        hashSet.add(new BigDecimal("1.00"));
        System.out.println("HashSet size = " + hashSet.size()); // 2（equals 为 false！）

        Set<BigDecimal> treeSet = new TreeSet<>();
        treeSet.add(new BigDecimal("1.0"));
        treeSet.add(new BigDecimal("1.00"));
        System.out.println("TreeSet size = " + treeSet.size()); // 1（compareTo 为 0！）
    }
}`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 高危事故警示：集合 Key 铁律',
              content: '凡是作为 `HashMap`/`ConcurrentHashMap`/`HashSet`/`TreeMap` 的 Key，**100% 必须采用不可变类型**（如 `String`、`Long`、`UUID`、或仅由不可变组件构成的 Java `record`）。若因历史原因必须用可变对象做 Key，其 `equals`/`hashCode` 只能依赖构造后永不改变的 `final` 业务主键（如 `id`）。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '为什么说 `Arrays.asList(...)` 和 `List.of(...)` 在生产中极易混用导致 `UnsupportedOperationException`？',
                  a: '`Arrays.asList(arr)` 返回的是 `Arrays$ArrayList` 固定长度视图：允许 `set()` 修改元素、允许包含 `null`，且修改会同步穿透到底层原数组，但调用 `add()`/`remove()` 会直接抛 `UnsupportedOperationException`；而 Java 9+ 的 `List.of(...)` 返回彻底不可变集合，不仅禁止增删改，还**严禁包含 `null` 元素**（传入 `null` 立刻抛 `NullPointerException`）。需要可扩容列表时应显式写 `new ArrayList<>(List.of(...))`。'
                },
                {
                  q: '如果把 `LinkedHashMap`（`accessOrder=true`）放进 `Collections.synchronizedMap` 或 `ReentrantReadWriteLock`，可以用读锁保护 `get()` 吗？',
                  a: '**绝对不行！** `accessOrder=true` 时，即便是纯粹的 `get(key)` 操作也会调用 `afterNodeAccess()` 修改内部双向链表的 `before`/`after` 指针，属于典型的**结构性写操作**。若错误使用 `ReadLock` 并发调用 `get()`，会导致双向链表指针断链甚至形成死循环！必须使用独占互斥锁（或升级为 Caffeine）。'
                },
                {
                  q: 'JDK 8 `HashMap` 既然改用尾插法消灭了死循环，是不是就能在多线程里用了？',
                  a: '**绝不允许！** 多线程并发 `put` 依然会导致严重的**数据覆盖丢失**（两个线程同时判定某桶为空并先后写入）、**`size` 计数不准**、以及扩容期间读到不完整映射甚至树节点结构损坏（`ClassCastException` 或死循环）。并发读写必须使用 `ConcurrentHashMap`。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 3: 泛型擦除、反射性能与动态代理底层
    // =========================================================================
    {
      id: 'java-generics-proxy',
      title: '3. 泛型擦除、反射性能与动态代理底层',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '揭开 javac 类型擦除与桥接方法字节码真相，打通 Jackson TypeReference、MethodHandles 零开销调用，以及 Spring AOP / MyBatis 动态代理与失效陷阱。',
      tags: ['泛型擦除', 'PECS', 'MethodHandles', 'JDK动态代理', 'ByteBuddy/CGLIB'],
      books: ['《Effective Java》Item 28-33', '《Java核心技术·卷I》Ch.8', 'OpenJDK JEP 416 (MethodHandle Reflection)'],
      enterpriseContext: '几乎所有 Java 企业框架（Spring AOP、MyBatis、Jackson、RPC、APM 探针）都构建在泛型元数据、反射与动态代理之上；不懂底层原理，就会在 @Transactional 莫名失效、泛型反序列化 ClassCastException、以及高 QPS 反射 CPU 飙高中束手无策。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、类型擦除（Type Erasure）、合成桥接方法与 PECS 黄金法则',
          blocks: [
            {
              type: 'text',
              content: 'Java 5 引入泛型时，为了保证与海量存量 JDK 1.4 字节码 100% 二进制向后兼容，选择了**伪泛型（类型擦除, Type Erasure）**方案：泛型类型参数只在 `javac` 编译期做静态类型检查，编译生成 `.class` 字节码后会被擦除为裸类型（Raw Type）——无界 `<T>` 擦除为 `Object`，有界 `<T extends Comparable<T>>` 擦除为第一个上界 `Comparable`，同时编译器在取值处自动插入 `checkcast` 强转指令。\n\n类型擦除立刻带来了一个多态冲突：假设 `class StringBox extends Box<String>` 重写了 `void set(String val)`，擦除后父类方法是 `void set(Object val)`，子类方法则是 `void set(String val)`——在字节码层面它们签名不同，变成了**重载而非重写**！为保全多态语义，`javac` 会悄悄在子类字节码中生成一个 `synthetic bridge` 标记的**合成桥接方法（Bridge Method）**：`void set(Object x) { this.set((String) x); }`。这就是为什么框架在扫描类方法时，必须通过 `!method.isBridge()` 过滤掉幽灵重复方法！'
            },
            {
              type: 'diagram',
              title: '图 3-1：类型擦除、合成桥接方法与 Super Type Token 字节码元数据保留原理',
              content: `【1. 类型擦除与合成桥接方法 (javap -c -p 可见)】
  源码: class StringBox extends Box<String> { public void set(String v) {...} }
  字节码:
    public void set(java.lang.String);           // 业务真实方法
    public synthetic bridge void set(Object x) { // javac 自动生成以维持父类多态分派!
      checkcast java/lang/String
      invokevirtual StringBox.set:(Ljava/lang/String;)V
    }

【2. 为什么 Jackson TypeReference<ApiResponse<List<OrderDTO>>> 能“突破”擦除？】
  new ArrayList<String>()            -> 运行时只剩 ArrayList.class（局部变量泛型已彻底抹除）
  new TypeReference<List<Order>>() {} -> 构造了一个【匿名子类】 Foo$1 extends TypeReference<List<Order>>
  .class 常量池 Signature 属性完整保留父类的泛型实参！
  运行时调用: getClass().getGenericSuperclass()
           -> ParameterizedType.getActualTypeArguments()[0]
           -> 精确拿到完整嵌套类型树 List<Order>！`
            },
            {
              type: 'text',
              content: '在设计通用工具方法或集合 API 时，由于 Java 泛型默认是**不变的（Invariant）**（即 `List<Integer>` 不是 `List<Number>` 的子类型），我们必须牢记 Joshua Bloch 总结的 **PECS 黄金法则（Producer Extends, Consumer Super）**：\n- 如果参数是**生产者**（你只从中读取 `T` 数据），声明为 **`? extends T`**（协变），但严禁向其写入除 `null` 外的任何元素；\n- 如果参数是**消费者**（你只向其写入 `T` 数据），声明为 **`? super T`**（逆变），读出时只能视为 `Object`；\n- 如果既读又写，则必须使用精确类型 `<T>`，不要用通配符。'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'PECS 经典范式与手写 Super Type Token (Jackson TypeReference 核心原理)',
              content: `import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.*;

public class GenericsDeepDive {
    // 1. PECS 黄金法则：从 src 生产元素，写入 dest 消费（兼容 List<Integer> -> List<Number>）
    public static <T> void copyAll(List<? extends T> src, List<? super T> dest) {
        for (T item : src) {
            dest.add(item);
        }
    }

    // 2. 极简版 Super Type Token（Jackson TypeReference / Spring ParameterizedTypeReference 底层源码原型）
    public abstract static class TypeToken<T> {
        private final Type capturedType;

        protected TypeToken() {
            Type superClass = getClass().getGenericSuperclass();
            if (superClass instanceof ParameterizedType pt) {
                this.capturedType = pt.getActualTypeArguments()[0];
            } else {
                throw new IllegalArgumentException("必须通过匿名子类指定泛型实参！");
            }
        }

        public Type getType() { return capturedType; }
    }

    public static void main(String[] args) {
        List<Integer> ints = List.of(10, 20, 30);
        List<Number> nums = new ArrayList<>();
        copyAll(ints, nums); // 编译完美通过

        // 注意末尾的 {} 创建了匿名子类，将嵌套泛型写入了 .class Signature 元数据
        TypeToken<Map<String, List<Integer>>> token = new TypeToken<>() {};
        System.out.println("运行时捕获完整泛型树: " + token.getType());
        // 输出: java.util.Map<java.lang.String, java.util.List<java.lang.Integer>>
    }
}`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 生产避坑：泛型可变参数（Varargs）引发的堆污染（Heap Pollution）',
              content: 'Java 不允许直接创建泛型数组 `new List<String>[10]`，但 `void merge(List<String>... lists)` 会在底层偷偷创建一个 `Object[]` 数组。若方法体内把 `List<Integer>` 塞进这个数组，调用方取元素时会在完全无辜的代码行爆出 `ClassCastException`！仅当你确保方法体既不向该 varargs 数组存入元素、也不对外暴露数组引用时，才可标注 `@SafeVarargs`（Effective Java Item 32）。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、反射性能瓶颈剖析与 MethodHandles / VarHandle 现代高性能替代',
          blocks: [
            {
              type: 'text',
              content: '在企业 RPC 框架（Dubbo、gRPC 扩展）和序列化库（Fastjson2、Jackson、MapStruct）中，传统 `java.lang.reflect.Method.invoke()` 常成为高 QPS 下的 CPU 火焰图热点。反射慢的核心原因有四点：**元数据线性查找**（若未缓存 `Method` 对象）、**安全访问检查**（每次调用校验可见性，除非 `setAccessible(true)`）、**基本类型装箱与 `Object[]` 变长参数数组分配**（造成海量 Young GC 垃圾），以及最致命的 **JIT 内联屏障**——多态反射调用难以被 HotSpot C2 编译器内联，连带阻断了逃逸分析与死代码消除。\n\n值得注意的是 JDK 内部实现的重大演进：在 JDK 8～17 中，反射采用 Inflation 机制——前 15 次调用走 JNI `NativeMethodAccessorImpl`，第 16 次起动态生成 `GeneratedMethodAccessorN` 字节码类以提速；而自 **JDK 18（JEP 416）** 起，OpenJDK 彻底用底层的 **`MethodHandles`** 重写了核心反射实现，消除了动态生成大量反射类带来的 Metaspace 膨胀与启动开销。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '使用 static final MethodHandle 实现接近直接调用的 JIT 常量折叠与 VarHandle 无锁更新',
              content: `import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.invoke.VarHandle;

public class ModernInvokeDemo {
    static class PaymentAccount {
        private volatile long balance;
        public PaymentAccount(long init) { this.balance = init; }
        public long addBonus(long delta) { return this.balance + delta; }
    }

    // 关键优化：必须声明为 static final！HotSpot C2 可对其进行常量折叠与方法内联，
    // 让 invokeExact 的吞吐量几乎 100% 追平直接 Java 方法调用！
    private static final MethodHandle ADD_BONUS_MH;
    private static final VarHandle BALANCE_VH;

    static {
        try {
            MethodHandles.Lookup lookup = MethodHandles.lookup();
            ADD_BONUS_MH = lookup.findVirtual(
                    PaymentAccount.class,
                    "addBonus",
                    MethodType.methodType(long.class, long.class) // (返回值, 参数列表)
            );
            // VarHandle (Java 9+)：完全替代已废弃的 sun.misc.Unsafe 与 AtomicLongFieldUpdater
            BALANCE_VH = MethodHandles.privateLookupIn(PaymentAccount.class, lookup)
                    .findVarHandle(PaymentAccount.class, "balance", long.class);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    public static void main(String[] args) throws Throwable {
        PaymentAccount acc = new PaymentAccount(1000L);
        // invokeExact 要求静态参数与返回值类型严格精确匹配，零装箱、无 Object[] 分配！
        long preview = (long) ADD_BONUS_MH.invokeExact(acc, 250L);
        // 无锁 CAS 更新字段，支持 compareAndSet / getAcquire / setRelease 等细粒度内存屏障
        boolean updated = BALANCE_VH.compareAndSet(acc, 1000L, preview);
        System.out.println("CAS updated=" + updated + ", newBalance=" + BALANCE_VH.getVolatile(acc));
    }
}`
            },
            {
              type: 'table',
              title: 'Java 动态调用技术栈性能与适用边界对比（JMH 基准数量级参考）',
              headers: ['调用方式', '相对开销 (Direct = 1x)', '装箱 / 数组分配', '典型框架应用'],
              rows: [
                ['直接调用 / MapStruct 编译期代码生成', '1x（基准，完全内联）', '无', '高频 DTO 转换、核心业务链路'],
                ['`static final MethodHandle.invokeExact`', '1.0x ~ 1.2x（C2 常量折叠内联）', '无（签名多态）', 'JVM `invokedynamic`、Lambda、高性能编解码器'],
                ['`LambdaMetafactory` 动态生成函数接口', '1.1x ~ 1.5x', '可针对基本类型特化', 'Jackson/Fastjson2 字段 Getter 加速'],
                ['缓存 `Method` + `setAccessible(true)`', '3x ~ 8x（JDK 21 JEP 416 已显著提速）', '有（`Object[]` + 基本类型装箱）', '低频路由分发、Spring 控制器参数绑定'],
                ['未缓存 `getDeclaredMethod` + 反射', '50x ~ 200x+', '严重', '严禁出现在热路径循环中！']
              ]
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、JDK 动态代理 vs CGLIB / ByteBuddy：Spring AOP 与 MyBatis 底层揭秘',
          blocks: [
            {
              type: 'text',
              content: '动态代理是在运行期动态生成字节码类、在不修改原业务代码前提下织入横切逻辑（事务、鉴权、日志、RPC 远程转发）的基石。企业后端两大主流技术路线泾渭分明：\n\n- **JDK 动态代理（`java.lang.reflect.Proxy`）**：基于**接口委托**。运行期在内存中生成 `$Proxy0 extends Proxy implements TargetInterface`，所有接口方法调用均路由给 `InvocationHandler.invoke(proxy, method, args)`。因为 Java 单继承且代理类已继承 `Proxy`，所以**目标必须实现至少一个接口**。\n- **CGLIB / ByteBuddy 子类代理**：基于**继承重写**（底层操纵 ASM 字节码）。运行期生成 `OrderService$$SpringCGLIB$$0 extends OrderService`，拦截所有非 `final` 的可覆盖方法并委托给 `MethodInterceptor`。由于 CGLIB 通过 `FastClass` 索引表直接调用目标方法（省去反射）且无需定义接口，**Spring Boot 2.x/3.x 默认开启 `spring.aop.proxy-target-class=true`** 全面优先采用子类代理；而新一代 **ByteBuddy** 凭借更优雅的流式 API 与对 Java 17/21+ 强模块封装（JPMS）的完善支持，已成为 Hibernate、Mockito 与 OpenTelemetry/SkyWalking Java Agent 的绝对霸主。'
            },
            {
              type: 'diagram',
              title: '图 3-2：JDK 动态代理、CGLIB 子类代理与 MyBatis 无实现类 MapperProxy 调用链路',
              content: `【A. JDK 动态代理 (接口委托)】                 【B. CGLIB / ByteBuddy (子类重写)】
  Caller ──> $Proxy0 implements OrderApi         Caller ──> OrderService$$CGLIB extends OrderService
                 |                                              |
                 v                                              v
       InvocationHandler.invoke()                     MethodInterceptor.intercept()
                 |                                              |
                 v                                              v
       Real OrderServiceImpl                          super.createOrder() (FastClass直调)

【C. MyBatis MapperProxy 的奥秘：为何只需写接口无需写 Impl 类？】
  Service 注入 UserMapper (实际是 Proxy.newProxyInstance 生成的 $Proxy 代理对象)
     ──> 调用 userMapper.selectById(42L)
     ──> 拦截进入 MapperProxy.invoke()
     ──> 定位 MapperMethod ("com.acme.mapper.UserMapper.selectById")
     ──> 直接委派 SqlSession.selectOne(statementId, 42L) -> JDBC -> MySQL！`
            },
            {
              type: 'code',
              lang: 'java',
              title: '手写极简 MyBatis 风格接口代理（无需任何实现类，直接将接口调用路由至 SQL 执行器）',
              content: `import java.lang.annotation.*;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;

public class MiniMyBatisProxyDemo {
    @Retention(RetentionPolicy.RUNTIME)
    @Target(ElementType.METHOD)
    @interface Select { String value(); }

    // 业务方只定义接口，完全不需要编写实现类！
    interface UserMapper {
        @Select("SELECT id, username FROM t_user WHERE id = ?")
        String findUsernameById(Long id);
    }

    static class MapperProxy implements InvocationHandler {
        @Override
        public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            // 放行 Object 基类方法（toString / hashCode / equals）
            if (Object.class.equals(method.getDeclaringClass())) {
                return method.invoke(this, args);
            }
            Select sqlAnn = method.getAnnotation(Select.class);
            if (sqlAnn == null) {
                throw new IllegalStateException("Missing @Select on " + method.getName());
            }
            // 真实 MyBatis 在此通过 MappedStatement 交给 Executor -> JDBC 执行
            return "[MockSQL] Execute: " + sqlAnn.value() + " | params=" + java.util.Arrays.toString(args);
        }
    }

    @SuppressWarnings("unchecked")
    public static <T> T createMapper(Class<T> mapperInterface) {
        return (T) Proxy.newProxyInstance(
                mapperInterface.getClassLoader(),
                new Class<?>[]{ mapperInterface },
                new MapperProxy()
        );
    }

    public static void main(String[] args) {
        UserMapper mapper = createMapper(UserMapper.class);
        System.out.println(mapper.findUsernameById(10086L));
    }
}`
            },
            {
              type: 'table',
              title: 'JDK 动态代理 vs CGLIB vs ByteBuddy 架构对比',
              headers: ['维度', 'JDK Dynamic Proxy', 'CGLIB (Spring 内置重打包)', 'ByteBuddy'],
              rows: [
                ['生成机制', '实现目标接口 (`$ProxyN`)', 'ASM 生成目标类子类', '现代字节码生成/重定义引擎'],
                ['`final` 限制', '仅需接口，不关心实现类是否 `final`', '无法代理 `final` 类，无法拦截 `final`/`private` 方法', '子类代理同受 `final` 限制；Java Agent 模式可字节码插桩修改任意类'],
                ['JDK 17/21+ 兼容性', 'JDK 原生零兼容问题', '独立开源版已停更，Spring 6 内部自维护适配版本', '原生一等公民支持 Java 17/21/25 与 JPMS'],
                ['代表生态', 'MyBatis Mapper、Feign Client、JDK Proxy AOP', 'Spring Framework 6 AOP 默认代理引擎', 'Hibernate 6、Mockito 5、SkyWalking / OTel APM']
              ]
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Spring AOP 生产五大代理失效陷阱（@Transactional / @Async 避坑）',
          blocks: [
            {
              type: 'text',
              content: '理解了动态代理本质是“**外部调用必须经过代理外壳对象**”，Spring 生产事故排行榜常年霸榜第一的 **`@Transactional` / `@Async` / `@Cacheable` 神秘失效问题**便迎刃而解。以下是高并发交易系统中最隐蔽的四大代理失效场景：\n\n1. **同类内部自调用（Self-Invocation）**：`placeOrder()` 内部直接写 `this.deductInventory()`。此处的 `this` 指向的是**未经代理的原始 Target 对象**，调用完全绕过了外层的 Spring AOP 代理壳，导致 `deductInventory()` 上的 `@Transactional(propagation = REQUIRES_NEW)` 或 `@Async` 形同虚设！\n2. **`final` 方法与 `final` 类陷阱（CGLIB 致命暗坑）**：给 CGLIB 代理 Bean 的方法加上 `final` 后，代理子类**无法重写该方法**！调用直接穿透到了父类实现上，不仅事务拦截器完全不会执行，更可怕的是——如果该 Bean 采用字段注入，CGLIB 代理对象本身的字段全为 `null`（依赖仅注入在 Target 对象中），调用 `final` 方法访问成员变量会直接炸出离奇的 **`NullPointerException`**！\n3. **`private` / 包级私有方法**：CGLIB 无法重写 `private` 方法，且 Spring 事务属性源默认只扫描 `public` 方法。\n4. **异常被 `try-catch` 吞掉或抛出受检异常（Checked Exception）**：`@Transactional` 默认只对 `RuntimeException` 与 `Error` 回滚；抛出 `IOException` 等受检异常时默认**直接提交事务**，必须显式声明 `@Transactional(rollbackFor = Exception.class)`。'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Spring AOP 自调用与 final 方法失效陷阱及三大企业级修复方案',
              content: `import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderFacadeService {
    private final AuditLogService auditLogService; // ✅ 方案 1（最佳实践）：拆分为独立协作 Bean
    private final ObjectProvider<OrderFacadeService> selfProvider; // ✅ 方案 2：延迟获取自身代理

    public OrderFacadeService(AuditLogService auditLogService,
                              ObjectProvider<OrderFacadeService> selfProvider) {
        this.auditLogService = auditLogService;
        this.selfProvider = selfProvider;
    }

    @Transactional(rollbackFor = Exception.class)
    public void createOrder(String orderId) {
        // ❌ 致命错误：this.saveAuditLog(orderId) 绕过代理，REQUIRES_NEW 彻底失效！
        // ✅ 推荐修复 1：调用独立 Bean，天然走代理链路，且职责内聚无循环依赖风险
        auditLogService.recordIndependentAudit(orderId);

        // ✅ 备选修复 2：确需留在本类时，通过 ObjectProvider 获取容器中的代理对象调用
        selfProvider.getObject().saveAuditLogInNewTx(orderId);
    }

    // ⚠️ 严禁加 final 或 private！否则 CGLIB 无法拦截且易触发代理空字段 NPE
    @Transactional(propagation = Propagation.REQUIRES_NEW, rollbackFor = Exception.class)
    public void saveAuditLogInNewTx(String orderId) {
        // 独立新事务写入审计流水
    }
}

@Service
class AuditLogService {
    @Transactional(propagation = Propagation.REQUIRES_NEW, rollbackFor = Exception.class)
    public void recordIndependentAudit(String orderId) { /* 独立事务提交 */ }
}`
            },
            {
              type: 'qa',
              items: [
                {
                  q: 'Spring Boot 2.x/3.x 为什么放弃 JDK 动态代理，改为默认开启 CGLIB（`proxyTargetClass=true`）？',
                  a: '核心原因是**避免类型注入崩溃与架构解耦**。使用 JDK 动态代理时，生成的代理类只实现接口而非实现类的子类，一旦业务代码中某处直接 `@Autowired OrderServiceImpl`（或某个 Service 根本没抽无意义的单实现接口），应用启动就会直接抛出 `BeanNotOfRequiredTypeException`。默认 CGLIB 后无论按接口还是按类注入都 100% 兼容，且避免了“为了 AOP 被迫写大量单实现接口”的过度设计。'
                },
                {
                  q: '如果一定要在 `@Transactional` 方法中通过 `AopContext.currentProxy()` 解决自调用，有什么隐患？',
                  a: '需要显式开启 `@EnableAspectJAutoProxy(exposeProxy = true)`，底层会为每次代理调用额外绑定一个 `ThreadLocal` 存储当前代理对象，既有轻微性能开销，又让业务代码强耦合 Spring AOP API（且在单元测试直接 `new Service()` 时会直接抛出 `IllegalStateException: Cannot find current proxy`）。因此**优先拆分协作 Bean** 永远是最干净的架构解。'
                },
                {
                  q: 'Kotlin 的类和方法默认都是 `final` 的，在 Spring Boot 中为何不会全线崩溃？',
                  a: '因为 Spring Initializr 为 Kotlin 项目默认配置了官方编译插件 **`kotlin-spring`（all-open）**，它会在编译阶段自动把标注了 `@Service`、`@Component`、`@Transactional` 等注解的 Kotlin 类及其方法打开为 `open`（非 `final`），从而让 CGLIB 子类代理顺利生效。'
                }
              ]
            }
          ]
        }
      ]
    },

    // =========================================================================
    // Chapter 4: Java 17/21/25 LTS 现代后端工程实战
    // =========================================================================
    {
      id: 'java-modern-lts',
      title: '4. Java 17/21/25 LTS 现代后端工程实战',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '掌握面向数据编程（sealed + record + switch 穷尽状态机）、虚拟线程 JEP 444/491 调度与 Pinning 治理、结构化并发，根治 parallelStream 全局线程池饥饿灾难。',
      tags: ['Sealed+Switch穷尽匹配', 'Virtual Threads', 'JEP 491解除Pinning', 'Structured Concurrency', 'parallelStream陷阱'],
      books: ['OpenJDK JEP 409/440/441', 'OpenJDK JEP 444 & JEP 491 (Java 21/25 LTS)', '《Effective Java》Item 45-48'],
      enterpriseContext: '主流互联网与金融企业正全面向 Java 21 / Java 25 LTS 迁移：用代数数据类型消除状态遗漏 Bug，用虚拟线程以同步代码的简洁性撬动十万级 I/O 并发；但盲目开启虚拟线程或滥用 parallelStream 反而会引发载体线程钉死与全局线程池饥饿故障。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、面向数据编程（DOP）：sealed + record + switch 穷尽式领域状态机',
          blocks: [
            {
              type: 'text',
              content: 'Java 语言架构师 Brian Goetz 提出的 **面向数据编程（Data-Oriented Programming）**，借助 Java 17 的 **密封类（`sealed interface` / `permits`, JEP 409）** 与 Java 21 的 **Record 模式解构（JEP 440）+ `switch` 模式匹配（JEP 441）**，终于让 Java 拥有了与 Rust `enum`/Scala `sealed trait` 媲美的**代数数据类型（Algebraic Data Types: Sum Type + Product Type）**能力。\n\n这项特性在企业核心域（支付结果、风控决策、订单履约状态机）的杀手级价值是**编译期穷尽性检查（Compiler-Enforced Exhaustiveness）**：当你对一个 `sealed interface` 编写 `switch` 表达式且**故意不写 `default` 分支**时，编译器会校验所有 `permits` 子类型是否已 100% 覆盖。半年后，若同事新增了一个支付结果子类型 `Requires3DS`，整个代码库中**每一处忘记处理该新状态的 `switch` 都会在编译期立刻报错**——彻底消灭传统 `if-else` 或带 `default` 分支静默吞掉新状态的线上资损 Bug！'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Java 21/25 LTS 生产范例：sealed + record + switch 守卫模式构建零遗漏支付结果路由器',
              content: `import java.math.BigDecimal;
import java.time.Duration;

// 1. 封闭和类型（Sum Type）：严格限定支付渠道只可能返回这 4 种结果
public sealed interface PaymentResult
        permits PaymentResult.Success,
                PaymentResult.InsufficientFunds,
                PaymentResult.ChannelTimeout,
                PaymentResult.RiskRejected {

    record Success(String txId, BigDecimal settledAmount) implements PaymentResult {}
    record InsufficientFunds(BigDecimal available, BigDecimal required) implements PaymentResult {}
    record ChannelTimeout(String channelCode, Duration elapsed) implements PaymentResult {}
    record RiskRejected(String ruleId, String reason) implements PaymentResult {}
}

public class PaymentDecisionRouter {
    private static final BigDecimal HIGH_VALUE_THRESHOLD = new BigDecimal("10000.00");

    public String routeAction(PaymentResult result) {
        // 2. 穷尽式 switch 表达式：不写 default！
        //    支持 null 显式匹配、Record 深度解构与 when 守卫条件（Guarded Pattern）
        return switch (result) {
            case null -> throw new IllegalArgumentException("payment result cannot be null");

            // 守卫模式（when）：大额成功支付额外触发财务实时对账
            case PaymentResult.Success(var txId, var amt)
                    when amt.compareTo(HIGH_VALUE_THRESHOLD) >= 0 ->
                    "SETTLE_AND_AUDIT:" + txId;

            case PaymentResult.Success(var txId, _) -> // Java 22+ 支持未命名变量 _ 忽略无用字段
                    "SETTLE_FAST:" + txId;

            case PaymentResult.InsufficientFunds(var avail, var req) ->
                    "NOTIFY_TOPUP:shortfall=" + req.subtract(avail);

            case PaymentResult.ChannelTimeout(var ch, var elapsed) when elapsed.toSeconds() < 5 ->
                    "RETRY_WITH_BACKOFF:" + ch;

            case PaymentResult.ChannelTimeout(var ch, _) ->
                    "QUERY_RECONCILE_JOB:" + ch;

            case PaymentResult.RiskRejected(var ruleId, var reason) ->
                    "BLOCK_AND_ALERT:" + ruleId + "(" + reason + ")";
        };
    }
}`
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 架构师铁律：对 sealed 类型写 switch 严禁随手加 default 分支',
              content: '一旦你在 `sealed interface` 的 `switch` 里加上了 `default -> ...`，就亲手**废掉了编译器的穷尽性安全网**！未来扩展新的业务状态时，新状态会神不知鬼不觉地掉进 `default` 兜底分支并按旧逻辑错误执行。记住：**用 `sealed` 表达封闭领域集合，让编译器替你做全库静态审计**。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、虚拟线程（JEP 444）底层调度与 Java 24/25 JEP 491 解除 Pinning 演进',
          blocks: [
            {
              type: 'text',
              content: '传统 Java **平台线程（Platform Thread）**与操作系统内核线程是 1:1 绑定的：每个线程默认预留约 1MB 栈空间，上下文切换需陷入内核态（微秒级开销），单机 JVM 通常撑到 2,000～5,000 线程就会因内存耗尽或调度抖动崩溃——即便此时 CPU 95% 的时间都在苦等 MySQL、Redis 或下游 HTTP 响应。\n\n**Java 21 LTS 正式交付的虚拟线程（Virtual Threads, JEP 444）** 在 JVM 内部实现了 **M:N 用户态协程调度**：百万级虚拟线程只需占用堆上按需伸缩的轻量级 `Continuation` 栈帧（初始仅数百字节），由 JVM 挂载（Mount）到少量等同 CPU 核数的 `ForkJoinPool` **载体线程（Carrier Threads）** 上运行。每当虚拟线程执行阻塞 JDK I/O（Socket 读写、JDBC 网络等待、`ReentrantLock.lock()`、`Thread.sleep()`）时，JVM 自动将其栈帧暂存到堆上并**卸载（Unmount）**，载体线程零等待切换去执行下一个就绪虚拟线程！'
            },
            {
              type: 'diagram',
              title: '图 4-1：Virtual Thread 挂载/卸载机制、Java 21 synchronized Pinning 灾难 vs Java 25 JEP 491 解放',
              content: `【正常非阻塞卸载 (Mount / Unmount)】
  VT-1 (JDBC read) ──Mount──> Carrier Thread #1 (OS Thread)
                                    |  检测到 Socket 阻塞 I/O -> Continuation.yield()
  VT-1 栈帧存入 Heap (Unmount) <-----+----> Carrier Thread #1 立即无缝挂载执行 VT-2！

【Java 21 致命陷阱：Carrier Thread Pinning（载体线程钉住）】
  VT-1 进入 synchronized(lock) { jdbcQuery(); }
       ──> ObjectMonitor 将锁持有者绑定到了底层 OS Carrier Thread #1！
       ──> jdbcQuery() 阻塞 200ms 期间，VT-1 无法 Unmount，Carrier #1 被活活钉死！
       ──> 16 核机器只要并发 16 个 Pinning 请求，全 JVM 虚拟线程彻底陷入假死饥饿！

【Java 24 / Java 25 LTS 里程碑突破：JEP 491 (Synchronize Virtual Threads without Pinning)】
  HotSpot 重构了 ObjectMonitor 锁归属机制：监视器锁直接归属于 Virtual Thread 自身！
  VT-1 在 synchronized 块内执行 I/O 或 Object.wait() 时，可安全 Unmount 释放 Carrier Thread！`
            },
            {
              type: 'table',
              title: 'Java 并发模型演进全景对比：平台线程 vs 响应式 WebFlux vs 虚拟线程 (Java 21 / 25)',
              headers: ['对比维度', '平台线程 (Tomcat 线程池)', '响应式编程 (WebFlux/Netty)', '虚拟线程 (Java 21 JEP 444)', '虚拟线程 (Java 25 JEP 491)'],
              rows: [
                ['单机 I/O 并发上限', '数千级（受限于 1MB 栈与内核切换）', '十万～百万级', '十万～百万级', '十万～百万级'],
                ['代码可读性与调试', '同步直觉，栈帧清晰', '回调地狱/Mono链，排障极难', '回归同步代码，完整堆栈与 JFR 剖析', '回归同步代码，极简运维'],
                ['`synchronized` + I/O 行为', '阻塞 OS 线程（本就 1:1）', '严禁阻塞 EventLoop 线程！', '**触发 Carrier Pinning（高危！）**，需改 `ReentrantLock`', '**JEP 491 原生卸载无 Pinning！**（仅 JNI 帧仍 Pin）'],
                ['生态兼容性', '100% 兼容', '需全链路响应式驱动 (R2DBC)', '需升级 MySQL 8.4+/PG 42.7+ 避开内部 `synchronized`', '几乎所有存量阻塞 JDBC/老类库直接无痛起飞']
              ]
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Java 21 虚拟线程工程实践：用 Semaphore 限流代替池化，用 ReentrantLock 消除 Pinning',
              content: `import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.locks.ReentrantLock;

public class VirtualThreadBestPractices {
    // ✅ 正确限流方式：绝不池化虚拟线程！用 Semaphore 控制下游 DB/外部 API 并发度
    private static final Semaphore DOWNSTREAM_PERMITS = new Semaphore(64);
    private final ReentrantLock ioGuardLock = new ReentrantLock(); // Java 21 替代 synchronized

    public String callProtectedDownstream(String orderId) throws InterruptedException {
        DOWNSTREAM_PERMITS.acquire();
        try {
            // 在 Java 21 中，若临界区内包含 I/O，使用 ReentrantLock 可正常 Unmount 载体线程；
            // 升级至 Java 24/25 LTS (JEP 491) 后，synchronized 同样不再发生 Pinning！
            ioGuardLock.lock();
            try {
                Thread.sleep(50); // 模拟网络阻塞 I/O：虚拟线程立即卸载，载体线程去处理其他请求
                return "OK:" + orderId;
            } finally {
                ioGuardLock.unlock();
            }
        } finally {
            DOWNSTREAM_PERMITS.release();
        }
    }

    public static void main(String[] args) {
        var service = new VirtualThreadBestPractices();
        // 每个任务直接新建一个虚拟线程，try-with-resources 会等待所有提交任务完成并自动关闭
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 10_000; i++) {
                final String id = "ORD-" + i;
                executor.submit(() -> service.callProtectedDownstream(id));
            }
        }
    }
}
// Java 21 线上排查 Pinning 命令（零侵入 JFR 录制）：
// jcmd <PID> JFR.start name=vt-pin settings=profile duration=60s filename=vt.jfr
// jfr print --events jdk.VirtualThreadPinned vt.jfr`
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 虚拟线程生产三大致命反模式（千万别踩！）',
              content: '1. **把虚拟线程放进固定大小线程池**：虚拟线程本就是一次性廉价任务载体，池化毫无意义且破坏设计语义；要保护下游数据库连接池，请使用 **`Semaphore`** 或连接池自身队列。\n2. **用 `ThreadLocal` 缓存大对象（如 `ByteBuffer`、解析器缓冲区）**：平台线程池只有 200 个线程，缓存 200 份缓冲区只占 20MB；切到虚拟线程后同时活跃 50 万个虚拟线程，每个线程一份 `ThreadLocal` 缓冲瞬间引爆 **OOM**！只读上下文传递（TraceId、TenantId）请改用轻量级不可变的 **`ScopedValue`**。\n3. **指望虚拟线程加速 CPU 密集型计算**：虚拟线程优化的是等待 I/O 时的吞吐量（利特尔法则 `L = λ × W`），并不能凭空变出更多 CPU 核心，纯计算密集型任务仍应使用核心数规模的平台线程池。'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、结构化并发（Structured Concurrency）与微服务扇出编排',
          blocks: [
            {
              type: 'text',
              content: '在微服务 BFF / 详情页聚合接口中，我们经常需要并发扇出调用“商品基本信息 + 实时库存 + 用户优惠券”三个 RPC。传统 `ExecutorService` 或 `CompletableFuture` 属于**非结构化并发**：如果“商品信息”在第 5ms 就抛出异常失败，另外两个正在远程等待 2 秒的子任务不会自动取消，而是沦为继续占用连接和内存的**孤儿线程（Thread Leak）**；且一旦父请求超时中断，子任务的生命周期与父作用域完全脱钩，链路追踪与线程转储支离破碎。\n\n**结构化并发（Structured Concurrency）** 将并发子任务的生命周期严格约束在词法作用域（`try-with-resources`）之内：**如果一个大任务拆分为多个并发子任务，它们必须在同一个代码块内同生共死**。借助 `StructuredTaskScope`，配合极低成本的虚拟线程，我们可以用不到 20 行极其清晰的同步代码实现**快速失败自动取消兄弟任务（`ShutdownOnFailure`）**或**多副本竞速取最快响应（`ShutdownOnSuccess`）**。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '结构化并发 + ScopedValue：高并发商品详情页安全扇出编排（Java 21 预览 API 示范）',
              content: `import java.time.Instant;
import java.util.concurrent.StructuredTaskScope;

public class ProductDetailAggregator {
    // 不可变上下文传递：相比 ThreadLocal，子虚拟线程零拷贝继承且退出作用域自动销毁，绝无内存泄漏
    static final ScopedValue<String> TRACE_ID = ScopedValue.newInstance();

    record ProductView(String baseInfo, int stock, String coupon) {}

    public ProductView loadProductDetail(String skuId, String traceId) throws Exception {
        return ScopedValue.where(TRACE_ID, traceId).call(() -> {
            // ShutdownOnFailure：任意子任务抛异常，立刻中断取消所有其他未完成的兄弟子任务！
            try (var scope = new StructuredTaskScope.ShutdownOnFailure()) {
                var baseTask   = scope.fork(() -> fetchBaseInfo(skuId));
                var stockTask  = scope.fork(() -> fetchRealtimeStock(skuId));
                var couponTask = scope.fork(() -> fetchUserCoupons(skuId));

                // 统一截止时间：最多等待 300ms，超时立即抛 TimeoutException 并自动清理全部子任务
                scope.joinUntil(Instant.now().plusMillis(300));
                scope.throwIfFailed(); // 若任一任务异常则抛出

                return new ProductView(baseTask.get(), stockTask.get(), couponTask.get());
            }
        });
    }

    private String fetchBaseInfo(String skuId) {
        String trace = TRACE_ID.get(); // 安全读取父线程绑定的 TraceId
        return "SKU-" + skuId + "[trace=" + trace + "]";
    }
    private int fetchRealtimeStock(String skuId) { return 42; }
    private String fetchUserCoupons(String skuId) { return "MINUS_50"; }
}`
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 版本演进提示：Java 21 (JEP 453) vs Java 25 LTS (JEP 505)',
              content: '`ScopedValue` 已在 **Java 25 LTS（JEP 506）** 正式定稿转正；而 `StructuredTaskScope` 在 Java 21（JEP 453）到 Java 25（JEP 505 第五次预览）期间 API 略有打磨（Java 25 中改为静态工厂 `StructuredTaskScope.open(Joiner.awaitAllSuccessfulOrThrow())` 并需配合 `--enable-preview`）。但核心工程范式——“词法作用域绑定子任务生命周期、失败自动联动取消、杜绝孤儿线程”——已成为现代 Java 并发的既定标准。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Stream API 工程陷阱与 parallelStream() 全局线程池 I/O 饥饿事故',
          blocks: [
            {
              type: 'text',
              content: 'Java 8 引入的 Stream API 极大提升了集合转换的声明式可读性，但在企业生产环境中，**`parallelStream()` 是仅次于死锁的高频 P0/P1 故障源**。无数开发同学看到一个 50 条订单的列表要调下游 HTTP/DB 接口，顺手把 `.stream()` 改成 `.parallelStream()`，测试环境跑得飞快，一上生产却导致**整个 JVM 进程内毫不相干的异步任务集体卡死超时**！\n\n真相无比残酷：整个 JVM 进程里，所有的 `Collection.parallelStream()` 以及未指定自定义线程池的 `CompletableFuture.supplyAsync(fn)`，**全部共享同一个全局静态的 `ForkJoinPool.commonPool()`**！它的默认工作线程数仅为 **`CPU 核数 - 1`**（在常见的 4 vCPU Kubernetes 容器中，全局公共池里**只有 3 个工作线程**！）。一旦某段代码在 `parallelStream()` 里发起了耗时 500ms 的阻塞 HTTP 或慢 SQL 查询，这 3 个公共线程瞬间被全部占满，引发全 JVM 范围的**线程饥饿雪崩**！'
            },
            {
              type: 'diagram',
              title: '图 4-2：parallelStream() 共享 ForkJoinPool.commonPool() 导致全 JVM 线程池饥饿链路',
              content: `  [订单导出接口] orders.parallelStream().map(this::httpQueryPrice)  <-- 阻塞 I/O (500ms/次)
                         |
                         v  (强行占满 4 vCPU 容器中仅有的 3 个公共 Worker 线程！)
  +-------------------------------------------------------------------+
  |  JVM 全局唯一 ForkJoinPool.commonPool() (parallelism = cores - 1)  |
  |  [Worker-1: BLOCKED]  [Worker-2: BLOCKED]  [Worker-3: BLOCKED]    |
  +-------------------------------------------------------------------+
                         ^
                         |  (完全无辜的其他业务模块被迫无限排队超时！)
  [风控异步回调] CompletableFuture.supplyAsync(this::verifyRisk)  --> 超时雪崩！
  [报表并行聚合] metrics.parallelStream().mapToLong(...)          --> 彻底卡死！`
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Stream API 四大生产反例与高并发安全替代方案',
              content: `import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class StreamPitfallsAndFixes {

    // ❌ 反例 1：在 parallelStream 中执行阻塞 I/O -> 毒化全局 ForkJoinPool.commonPool()
    public List<String> badParallelIo(List<String> orderIds) {
        return orderIds.parallelStream()
                .map(this::remoteHttpQuery) // 生产绝对禁止！
                .toList();
    }

    // ✅ 正例 1（Java 21+ 推荐）：使用隔离的虚拟线程执行器 + Semaphore 控制下游并发
    public List<String> goodVirtualThreadIo(List<String> orderIds) throws Exception {
        Semaphore limiter = new Semaphore(32);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Future<String>> futures = orderIds.stream()
                    .map(id -> executor.submit(() -> {
                        limiter.acquire();
                        try { return remoteHttpQuery(id); }
                        finally { limiter.release(); }
                    }))
                    .toList();
            List<String> results = new ArrayList<>(futures.size());
            for (Future<String> f : futures) {
                results.add(f.get());
            }
            return results;
        }
    }

    // ❌ 反例 2：有状态 Lambda 修改外部非线程安全 ArrayList -> 数据静默丢失或 ArrayIndexOutOfBoundsException
    public List<Integer> badStatefulParallel(List<Integer> nums) {
        List<Integer> out = new ArrayList<>();
        nums.parallelStream().forEach(n -> out.add(n * 2)); // 竞态灾难！必须用 .map(...).toList()
        return out;
    }

    // ❌ 反例 3：Collectors.toMap 漏写 mergeFunction -> 线上遇到重复 Key 直接抛 IllegalStateException
    public Map<String, String> safeToMap(List<Map.Entry<String, String>> pairs) {
        return pairs.stream().collect(Collectors.toMap(
                Map.Entry::getKey,
                Map.Entry::getValue,
                (existing, replacement) -> replacement // 必须显式声明冲突解决策略！
        ));
    }

    // ✅ 正例 4：大数据量数值求和优先用原始特化流 IntStream/LongStream，消灭百万次 Integer 装箱 GC
    public long fastSum(int[] prices) {
        return Arrays.stream(prices).asLongStream().sum();
    }

    private String remoteHttpQuery(String id) { return "resp:" + id; }
}`
            },
            {
              type: 'list',
              ordered: false,
              title: 'Stream API 与并行流生产使用守则（Effective Java Item 45-48）',
              items: [
                '**`parallelStream()` 仅允许用于纯内存、无阻塞、大数据量 CPU 密集计算**，且底层数据源必须具备优秀的可分割性（如 `ArrayList`、数组、`IntStream.range`）；对 `LinkedList` 或 `Stream.iterate` 开并行流反而比串行更慢。',
                '**`CompletableFuture.supplyAsync` 在企业代码中强制要求显式传入隔离的业务自定义线程池**（或虚拟线程执行器），严禁使用默认的单参数重载版本污染 `commonPool`。',
                '**Lambda 表达式必须保持无状态、无副作用（Stateless & Side-effect-free）**，聚合结果应始终交由 `collect(Collectors...)` 或 `.toList()` 完成，切勿在 `forEach` 里修改外部共享集合。',
                '**警惕 `Collectors.toMap` 的双重异常**：不仅遇到重复 Key 会抛 `IllegalStateException`，且当 value 为 `null` 时底层 `HashMap.merge()` 会直接抛出 **`NullPointerException`**！存在可空 value 时请改用 `forEach` 或 `collect(HashMap::new, ...)`。'
              ]
            },
            {
              type: 'qa',
              items: [
                {
                  q: 'Spring Boot 3.2+ 只要配一行 `spring.threads.virtual.enabled=true` 就能无脑起飞吗？有哪些隐形瓶颈？',
                  a: '开启后 Tomcat 会为每个 HTTP 请求分配一个虚拟线程，但极易暴露下游瓶颈：第一，**数据库连接池（HikariCP）默认上限仅 10～50**，瞬间涌入 5,000 个虚拟线程会全部卡在等待获取数据库连接上导致 `Connection is not available` 超时（需配合限流与合理调优连接池）；第二，在 Java 21 下必须排查第三方旧版 SDK/JDBC 驱动/日志组件中是否存在 `synchronized` 包裹 I/O 的 **Pinning** 现象（建议压测时抓取 JFR `jdk.VirtualThreadPinned` 事件，或直接升级到 Java 25 LTS 享受 JEP 491 红利）。'
                },
                {
                  q: '为什么 `ForkJoinPool.commonPool()` 的默认并行度是 `CPU 核数 - 1` 而不是 `CPU 核数`？',
                  a: '因为调用 `parallelStream()` 的**主调用线程自身也会参与工作窃取（Work-Stealing）任务执行**！所以 `主调用线程(1) + commonPool 工作线程(N - 1) = N` 个并行计算单元，刚好铺满所有 CPU 核心而不产生额外上下文切换。但在容器环境下，如果只分了 1～2 vCPU，公共池的线程数甚至只有 1 个！'
                },
                {
                  q: '`Stream.toList()`（Java 16+）与 `Collectors.toList()` 有什么容易引发线上 Bug 的差异？',
                  a: '`Collectors.toList()` 目前底层返回的是可变的 `ArrayList`（且允许 `null` 元素）；而 Java 16 新增的快捷终结操作 `stream.toList()` 返回的是**不可变集合**（虽然允许 `null` 元素，与 `List.of` 不同，但调用 `add()`/`sort()` 会直接抛 `UnsupportedOperationException`！）。重构老代码把 `.collect(Collectors.toList())` 批量替换成 `.toList()` 时，务必排查下游调用方是否对返回值做了排序或增删操作。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],

  // ===========================================================================
  // 16 道高含金量深度习题（每章 4 题：涵盖 single / multi / code / scenario）
  // ===========================================================================
  exercises: [
    // ----- Chapter 1: java-object-memory -----
    {
      id: 'ex-m1-01',
      chapterId: 'java-object-memory',
      type: 'single',
      difficulty: '中级',
      tags: ['对象内存布局', 'JOL', '对齐填充'],
      source: 'HotSpot 源码 + 阿里/字节高频面试真题',
      question: '在 64 位 HotSpot JVM（默认开启 `-XX:+UseCompressedOops` 与 `-XX:ObjectAlignmentInBytes=8`，未开启 Compact Object Headers）中，下面这个 `OrderMeta` 类的单个实例总共占用多少字节堆内存？',
      code: `public class OrderMeta {
    private boolean deleted; // 1 byte
    private long orderId;    // 8 bytes
    private int status;      // 4 bytes
}`,
      codeLang: 'java',
      options: [
        '24 字节（对象头 12B + 实例字段 13B 截断对齐）',
        '25 字节（对象头 12B + long 8B + int 4B + boolean 1B）',
        '32 字节（对象头 12B + 实例字段 13B = 25B，按 8 字节边界补齐填充 7B）',
        '40 字节（64 位对象头 16B + 字段独立 8 字节对齐 24B）'
      ],
      answer: 2,
      hint: '对象头 12B（Mark Word 8B + Compressed Klass 4B），HotSpot 会重排字段将 4B 的 int 填入 12..16 空隙，最后整体必须向上补齐到 8 字节整数倍。',
      explanation: '开启默认指针压缩后：对象头占 12B（Mark Word 8B + Compressed Klass 4B）；HotSpot 字段重排序会将 `int status`（4B）巧妙填入偏移 12..16，随后偏移 16..24 放 `long orderId`（8B），偏移 24..25 放 `boolean deleted`（1B），累计 25 字节。由于 JVM 要求对象总大小必须为 8 字节的整数倍，尾部补齐 7 字节 Alignment Padding，最终总占用恰好为 **32 字节**。'
    },
    {
      id: 'ex-m1-02',
      chapterId: 'java-object-memory',
      type: 'single',
      difficulty: '高级',
      tags: ['CompressedOops', '32GB陷阱', '堆内存规划'],
      source: '企业生产真实事故复盘',
      question: '某核心风控本地缓存服务原本配置 `-Xmx30g` 运行平稳，大促前运维将堆内存“扩容”到了 `-Xmx34g`（其余 JVM 参数不变），结果上线后不仅能缓存的业务对象数量**反而减少**，Young GC 频率和 CPU 占用也明显升高。最根本的原因是？',
      options: [
        'G1 GC 在堆大于 32GB 时强制退化为 Serial GC，导致吞吐量暴跌',
        '超过 32GB 边界后 `-XX:+UseCompressedOops` 自动失效，所有对象引用从 4 字节膨胀为 8 字节，导致对象整体体积增大与 CPU 缓存命中率下降',
        'Linux 内核禁止单个 Java 进程申请超过 32GB 的匿名内存页，触发了频繁 Swap',
        '超过 32GB 后 Mark Word 从 8 字节扩容为 16 字节，吞噬了多余堆空间'
      ],
      answer: 1,
      hint: '算一下 32 位无符号指针配合 8 字节对象对齐（左移 3 位）所能表达的最大地址空间是多少字节。',
      explanation: '64 位 JVM 默认利用 8 字节对齐红利（低 3 位恒为 0），用 32 位压缩指针寻址 `2³² × 8B = 32GB` 堆内存。一旦 `-Xmx` 跨过 ~31.xGB～32GB 临界线，CompressedOops 自动关闭，堆内每一个对象引用都从 4B 翻倍成 8B！对于包含大量 `String`、`HashMap.Node` 和引用字段的业务对象，整体内存占用会膨胀 20%～40%，同时 CPU L2/L3 Cache 命中率下降，导致 `-Xmx34g` 实际可装载的对象数量反而少于 `-Xmx30g`（通常要扩到 ~48GB 才能追平）。'
    },
    {
      id: 'ex-m1-03',
      chapterId: 'java-object-memory',
      type: 'code',
      difficulty: '中级',
      tags: ['Java Record', '防御性拷贝', 'Effective Java'],
      source: '《Effective Java》Item 17 & 50',
      question: '下面 `OrderSnapshot` 使用了 Java `record`，但存在**浅不可变漏洞**（外部修改传入的 `ArrayList` 会篡改快照内容）。请在紧凑构造器的 `// TODO` 处填入**单行 Java 语句**，使用 JDK 10+ 标准 API 对 `skuIds` 完成零冗余开销的防御性拷贝并使其彻底不可变：',
      code: `public record OrderSnapshot(String orderId, List<String> skuIds) {
    public OrderSnapshot {
        Objects.requireNonNull(orderId);
        Objects.requireNonNull(skuIds);
        // TODO: 请填写单行防御性拷贝赋值语句
        ________________________
    }
}`,
      codeLang: 'java',
      placeholder: '例如：skuIds = ...;',
      acceptedAnswers: [
        'skuIds = List.copyOf(skuIds);',
        'skuIds = List.copyOf(skuIds)',
        'skuIds = java.util.List.copyOf(skuIds);',
        'skuIds = java.util.List.copyOf(skuIds)'
      ],
      solutionCode: 'skuIds = List.copyOf(skuIds);',
      hint: '紧凑构造器中对参数重新赋值会自动赋给对应的 final 组件字段；JDK 10+ 提供了 `List.copyOf(...)`。',
      explanation: '在 `record` 紧凑构造器中，`skuIds = List.copyOf(skuIds);` 会将参数指向一份真正的不可变集合拷贝，并在紧凑构造器末尾自动赋值给 `this.skuIds`。相比 `Collections.unmodifiableList(new ArrayList<>(skuIds))`，`List.copyOf` 不仅拒绝 `null` 元素，而且当入参本身已是 `List.of`/`List.copyOf` 创建的不可变列表时会自动跳过复制，实现零拷贝防御！'
    },
    {
      id: 'ex-m1-04',
      chapterId: 'java-object-memory',
      type: 'scenario',
      difficulty: '高级',
      tags: ['堆内存瘦身', 'CompressedOops', 'Compact Object Headers'],
      source: '大型电商价格缓存架构演练',
      question: '某实时定价微服务需在单机堆内缓存 4,000 万个 `PriceQuote(Long skuId, Integer centPrice, Boolean active)` 小对象，上线前预估 `-Xmx34g` 却在压测时频发 GC 停顿与 OOM。请勾选下列属于**有效根因定位或正确生产优化治理措施**的选项：',
      checklist: [
        { text: '将 `Long`/`Integer`/`Boolean` 包装类型字段改为原始类型 `long`/`int`/`boolean`，消除每对象多达 3 个独立包装对象头（至少省去 48B+/条）及指针间接寻址开销', isKey: true },
        { text: '通过内存瘦身或水平分片把单实例堆控制在 `-Xmx30g` 以内，牢牢锁住 Zero-based CompressedOops 指针压缩红利（避免跨过 32GB 悬崖）', isKey: true },
        { text: '若已升级至 Java 25 LTS，可压测评估开启 `-XX:+UseCompactObjectHeaders` (JEP 519) 将 4,000 万个对象的对象头从 12B 压缩至 8B，直接节省数百 MB 堆内存', isKey: true },
        { text: '为所有字段加上 `@Contended` 注解进行 128 字节缓存行填充，以大幅减少这 4,000 万个只读缓存对象的总堆内存占用', isKey: false },
        { text: '将 `PriceQuote` 改为可变对象并把 `skuId` 字段传进方法通过 `param = new PriceQuote()` 直接替换外部引用，避免创建新对象', isKey: false }
      ],
      hint: '包装类对象各自都要背负 16B 对象头+对齐；注意区分 `@Contended`（增大内存换多核写性能）和 Java 严格值传递的特性。',
      explanation: '正确答案包含前三项：① `Long`/`Integer`/`Boolean` 包装对象在堆上各自独立占 16 字节+，4,000 万条记录仅包装对象就会白白浪费近 2GB～3GB 内存，改为原始类型是收益最高的瘦身手段；② 将单节点堆压回 30GB 以下或分片部署，可恢复 CompressedOops 4B 指针并提升 CPU 缓存命中率；③ Java 25 的 Compact Object Headers (JEP 519) 可把对象头从 12B 降为 8B，对千万级小对象缓存收益极大。反例解析：`@Contended` 会给每个字段前后填充 128B 空白，只会让只读缓存内存暴涨数倍；而 Java 是严格值传递，方法内 `param = new ...` 根本无法替换调用方引用。'
    },

    // ----- Chapter 2: java-collections-internals -----
    {
      id: 'ex-m1-05',
      chapterId: 'java-collections-internals',
      type: 'single',
      difficulty: '中级',
      tags: ['HashMap源码', '红黑树化', '扩容条件'],
      source: 'JDK 8/21 HashMap 源码精读',
      question: '向一个无参构造的默认 `new HashMap<>()` 中连续 `put` 放入 9 个 `equals` 互不相等、但 `hashCode()` 完全相同的 Key。在插入第 9 个元素触发 `treeifyBin(tab, hash)` 时，JVM 实际会执行什么操作？',
      options: [
        '立即将该哈希桶中的 9 个链表节点全部转化为 `TreeNode` 红黑树结构',
        '因为当前数组容量为 16（小于 `MIN_TREEIFY_CAPACITY = 64`），`treeifyBin` 不会树化，而是改为触发一次 `resize()` 扩容到 32',
        '直接抛出 `HashCollisionException` 防止 HashDoS 攻击',
        '只有在当前元素总数超过负载因子阈值 `16 * 0.75 = 12` 之后才会进入 `treeifyBin`'
      ],
      answer: 1,
      hint: '检查 `HashMap.treeifyBin(Node<K,V>[] tab, int hash)` 方法体的第一条 `if` 判断条件！',
      explanation: '在 JDK 8+ `HashMap.putVal()` 中，当单桶链表遍历计数 `binCount >= TREEIFY_THRESHOLD - 1`（即插入第 9 个冲突元素）时会调用 `treeifyBin(tab, hash)`。但 `treeifyBin` 内部第一行就是 `if (tab == null || (n = tab.length) < MIN_TREEIFY_CAPACITY) resize();`！由于默认初始容量是 16（< 64），因此第 9 个冲突元素只会触发扩容至 32，第 10 个触发扩容至 64，直到容量达到 64 后再次冲突才会真正转化为红黑树。'
    },
    {
      id: 'ex-m1-06',
      chapterId: 'java-collections-internals',
      type: 'multi',
      difficulty: '高级',
      tags: ['ConcurrentHashMap', 'CAS', 'ForwardingNode', 'CounterCell'],
      source: 'JDK 8+ java.util.concurrent 源码剖析',
      question: '关于 JDK 8+ `ConcurrentHashMap` 的高并发底层实现机制，以下说法正确的有哪几项？（多选）',
      options: [
        '当目标哈希桶为空时，`putVal` 使用无锁 CAS (`casTabAt`) 直接写入首节点；仅在桶非空时才对单个桶头节点加 `synchronized` 锁',
        '扩容期间，已迁移完成的旧桶会放置 `ForwardingNode`（`hash == -1`），其他写线程遇到时会调用 `helpTransfer()` 协同多线程分片迁移数据',
        '使用 `baseCount` 搭配 `@Contended` 修饰的 `CounterCell[]` 分片累加元素数量，避免高并发更新 `size` 时的单点 CAS 缓存行争抢',
        '底层延续了 JDK 7 的 16 个 `Segment` 分段 `ReentrantLock` 设计，只是把每个 `Segment` 内的链表改成了红黑树',
        '为兼容 `HashMap` 语义，`ConcurrentHashMap` 允许写入 `null` Value，仅禁止 `null` Key'
      ],
      answer: [0, 1, 2],
      hint: '回顾 JDK 7 到 JDK 8 的并发粒度演进，以及 `ConcurrentHashMap` 禁止 null 的并发二义性原因。',
      explanation: '选项 A、B、C 精准描述了 JDK 8+ `ConcurrentHashMap` 的三大核心并发架构（CAS+桶头锁、`ForwardingNode` 协同扩容、`LongAdder` 式分片计数）。D 错误：JDK 8 已彻底废除 `Segment` 分段锁（源码中保留类定义仅为了序列化兼容）。E 错误：`ConcurrentHashMap` 同时严禁 `null` Key 和 `null` Value，否则并发场景下无法通过 `get(k) == null` 区分键不存在与值为空。'
    },
    {
      id: 'ex-m1-07',
      chapterId: 'java-collections-internals',
      type: 'code',
      difficulty: '中级',
      tags: ['LinkedHashMap', 'LRU缓存'],
      source: 'JDK 集合源码实战',
      question: '下面代码基于 `LinkedHashMap`（已设置 `accessOrder = true`）实现最大容量为 `maxCapacity` 的 LRU 缓存。请在 `removeEldestEntry` 方法体的 `// TODO` 处填入单行 `return` 语句，使得缓存超出上限时自动淘汰最久未访问的条目：',
      code: `public class SimpleLru<K, V> extends LinkedHashMap<K, V> {
    private final int maxCapacity;
    public SimpleLru(int maxCapacity) {
        super((int) Math.ceil(maxCapacity / 0.75) + 1, 0.75f, true);
        this.maxCapacity = maxCapacity;
    }
    @Override
    protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        // TODO: 填写淘汰判定 return 语句
        ________________________
    }
}`,
      codeLang: 'java',
      placeholder: '例如：return ...;',
      acceptedAnswers: [
        'return size() > maxCapacity;',
        'return size() > maxCapacity',
        'return this.size() > this.maxCapacity;',
        'return this.size() > maxCapacity;',
        'return size() > this.maxCapacity;'
      ],
      solutionCode: 'return size() > maxCapacity;',
      hint: '`afterNodeInsertion` 会在新元素插入完成后调用 `removeEldestEntry`，此时当前元素数通过 `size()` 获取。',
      explanation: '`LinkedHashMap` 在每次 `put` 完成后回调 `afterNodeInsertion(boolean evict)`，若 `removeEldestEntry(head)` 返回 `true` 则立刻移除双向链表头部最久未被访问的节点。因此只需返回 `size() > maxCapacity;` 即可在 `O(1)` 复杂度实现精准有界 LRU（注意多线程场景需外部互斥锁同步或改用 Caffeine）。'
    },
    {
      id: 'ex-m1-08',
      chapterId: 'java-collections-internals',
      type: 'scenario',
      difficulty: '高级',
      tags: ['CopyOnWriteArrayList', '可变Key内存泄漏', '线上排障'],
      source: '高并发撮合/订单监控系统真实故障复盘',
      question: '某实时风控监控服务运行 48 小时后出现两个诡异现象：① Old 区内存持续缓慢爬升最终 OOM，Heap Dump 显示一个 `ConcurrentHashMap<RiskKey, RuleState>` 里堆积了数百万条已过期但始终 `remove` 不掉的条目；② 另一处用 `CopyOnWriteArrayList` 保存 30,000 个活跃终端心跳对象（每秒更新 400 次）引发了严重的 Young GC / G1 Humongous 分配风暴。请勾选正确的根因分析与治理方案：',
      checklist: [
        { text: '检查 `RiskKey` 是否包含可变字段且参与了 `hashCode()`/`equals()` 计算——若入 Map 后修改了该字段，会导致 `remove(key)` 定位到错误桶，形成永久幽灵内存泄漏；应将 `RiskKey` 重构为不可变 `record`', isKey: true },
        { text: '将高频写入的 30,000 元素 `CopyOnWriteArrayList` 替换为 `ConcurrentHashMap`（按终端 ID 索引），彻底消除每次写入触发 30,000 长度数组全量 `Arrays.copyOf` 的写放大与大对象 GC 风暴', isKey: true },
        { text: '对监控状态缓存引入有界容量与过期驱逐策略（如 Caffeine `expireAfterWrite` + `maximumSize`），避免无界 Map 随异常流量无限膨胀', isKey: true },
        { text: '把 `CopyOnWriteArrayList` 的初始容量调大到 100,000，这样写入时就不会再触发 `Arrays.copyOf` 拷贝数组了', isKey: false },
        { text: '在 `ConcurrentHashMap.computeIfAbsent` 回调函数中直接同步调用远程风控 HTTP 接口来兜底清理过期 Key', isKey: false }
      ],
      hint: '注意 `CopyOnWriteArrayList` 无论容量多大，每次写操作都会复制整份数组！并且绝不能在 `computeIfAbsent` 桶锁内做阻塞 I/O。',
      explanation: '正确项为前 3 项：① 可变 Key 字段篡改是 Map 删不掉条目的典型元凶，重构为不可变 Key/record 即可根治；② `CopyOnWriteArrayList` 每次写入都会执行 `O(N)` 全数组复制，3 万元素 × 400次/秒会产生海量短命数组（甚至触发 G1 Humongous 大对象区分配），必须换成 `ConcurrentHashMap`；③ 生产内存缓存必须设置上限与 TTL（如 Caffeine）。误导项解析：`CopyOnWriteArrayList` 没有“预留空容量不拷贝”机制，每次写都会严格按实际长度拷贝新数组；而在 `computeIfAbsent` 持桶锁期间执行 HTTP I/O 会导致同桶无关请求大面积阻塞雪崩。'
    },

    // ----- Chapter 3: java-generics-proxy -----
    {
      id: 'ex-m1-09',
      chapterId: 'java-generics-proxy',
      type: 'single',
      difficulty: '中级',
      tags: ['泛型PECS', '通配符协变逆变'],
      source: '《Effective Java》Item 31',
      question: '你需要编写一个通用批量迁移方法 `transferAll(src, dest)`，负责从集合 `src` 读取元素并全部写入集合 `dest`，且希望调用方能够将 `List<Integer>` 顺利迁移到 `List<Number>` 或 `List<Object>` 中。依据 **PECS 原则**，最规范的方法签名是？',
      options: [
        'public static <T> void transferAll(Collection<T> src, Collection<T> dest)',
        'public static <T> void transferAll(Collection<? super T> src, Collection<? extends T> dest)',
        'public static <T> void transferAll(Collection<? extends T> src, Collection<? super T> dest)',
        'public static void transferAll(Collection<?> src, Collection<?> dest)'
      ],
      answer: 2,
      hint: 'PECS = Producer Extends, Consumer Super：`src` 负责生产元素供读取，`dest` 负责消费元素供写入。',
      explanation: '依据 Effective Java Item 31 的 **PECS（Producer Extends, Consumer Super）** 法则：`src` 是元素生产者，使用协变通配符 `Collection<? extends T>` 允许传入 `T` 及任意子类型集合（如 `List<Integer>`）；`dest` 是元素消费者，使用逆变通配符 `Collection<? super T>` 允许传入 `T` 及任意父类型集合（如 `List<Number>`、`List<Object>`）。选项 A 因泛型不变性无法接受 `List<Integer>` 到 `List<Number>`；选项 B 恰好写反会导致编译报错。'
    },
    {
      id: 'ex-m1-10',
      chapterId: 'java-generics-proxy',
      type: 'multi',
      difficulty: '高级',
      tags: ['Spring AOP', 'CGLIB动态代理', '@Transactional失效'],
      source: 'Spring Boot 3 生产高频事故集',
      question: '在默认使用 **CGLIB 代理**（`proxyTargetClass=true`）的 Spring Boot 3 应用中，以下哪些写法会导致 `@Transactional` 声明式事务**失效或无法按预期回滚**？（多选）',
      options: [
        '在同一个 `@Service` Bean 中，非事务方法 `outer()` 通过 `this.innerSave()` 直接内部调用标注了 `@Transactional` 的 `innerSave()`',
        '将 `@Transactional` 标注在 `public final void processPayment()` 方法上',
        '将 `@Transactional` 标注在 `private void updateBalance()` 方法上',
        '`@Transactional` 方法未配置 `rollbackFor`，方法内抛出了受检异常 `IOException`（而非 `RuntimeException`）',
        '另一个 Controller Bean 通过构造函数注入该 Service 代理，并调用其 `public` 非 `final` 的 `@Transactional(rollbackFor = Exception.class)` 方法'
      ],
      answer: [0, 1, 2, 3],
      hint: '回想 CGLIB 子类继承的字节码限制、代理外壳绕过机制，以及 Spring 事务默认的回滚异常类型。',
      explanation: 'A、B、C、D 全部都会导致事务失效或意外提交！A 属于同类自调用，`this` 绕过了代理对象；B 因为 CGLIB 无法重写 `final` 方法导致代理拦截器无法织入（甚至可能触发代理空字段 NPE）；C 因为 CGLIB 不能重写 `private` 方法且 Spring 默认仅对 `public` 方法生效；D 因为 `@Transactional` 默认仅对 `RuntimeException` 和 `Error` 回滚，抛出受检异常 `IOException` 会直接提交事务！只有 E 属于完全规范的代理调用链路。'
    },
    {
      id: 'ex-m1-11',
      chapterId: 'java-generics-proxy',
      type: 'code',
      difficulty: '中级',
      tags: ['泛型擦除', 'Super Type Token', 'Jackson'],
      source: '企业微服务 JSON 反序列化实战',
      question: '由于 Java 类型擦除，直接写 `mapper.readValue(json, ApiResponse.class)` 会导致内部的 `List<OrderDTO>` 被反序列化成 `List<LinkedHashMap>` 并引发 `ClassCastException`。请在 `// TODO` 处填入 Jackson 的 **Super Type Token** 表达式，精确反序列化 `ApiResponse<List<OrderDTO>>`：',
      code: `String json = "{\\"code\\":0,\\"data\\":[{\\"orderId\\":\\"ORD-1\\"}]}";
ApiResponse<List<OrderDTO>> resp = objectMapper.readValue(
    json,
    // TODO: 填入 Jackson TypeReference 匿名子类表达式
    ________________________________________________
);`,
      codeLang: 'java',
      placeholder: '例如：new TypeReference<...>() {}',
      acceptedAnswers: [
        'new TypeReference<ApiResponse<List<OrderDTO>>>() {}',
        'new TypeReference<ApiResponse<List<OrderDTO>>>(){}',
        'new TypeReference<>() {}',
        'new TypeReference<>(){}'
      ],
      solutionCode: 'new TypeReference<ApiResponse<List<OrderDTO>>>() {}',
      hint: '利用匿名子类将完整泛型实参保留在父类 `Signature` 字节码元数据中，类名是 `TypeReference`。',
      explanation: '`new TypeReference<ApiResponse<List<OrderDTO>>>() {}` 末尾的 `{}` 创建了一个继承自 `TypeReference<ApiResponse<List<OrderDTO>>>` 的匿名子类。虽然局部变量会被擦除，但 JVM 会在该匿名子类的 `.class` 元数据（`Signature` 属性）中完整保留父类的泛型实参，Jackson 在构造器内通过 `getClass().getGenericSuperclass()` 即可精确解析出完整的嵌套泛型树。'
    },
    {
      id: 'ex-m1-12',
      chapterId: 'java-generics-proxy',
      type: 'scenario',
      difficulty: '专家',
      tags: ['反射性能优化', 'MethodHandles', 'ByteBuddy', '桥接方法'],
      source: '高吞吐 RPC / 序列化框架架构优化演练',
      question: '你负责优化公司自研 RPC 网关（20 万 QPS，JDK 21 环境），火焰图显示有 36% CPU 消耗在泛化调用与参数分发路径的 `clazz.getDeclaredMethod(...)`、`Method.invoke(...)` 装箱及反射扫描注解上，且偶尔扫描出重复方法签名。请勾选正确的底层性能优化与修复方案：',
      checklist: [
        { text: '启动期或首次触发时缓存方法元数据，并通过 `!method.isBridge() && !method.isSynthetic()` 过滤掉 `javac` 泛型擦除生成的合成桥接方法，根除重复签名干扰', isKey: true },
        { text: '在高频调用路径使用 `MethodHandles.Lookup` / `LambdaMetafactory` 或 ByteBuddy 动态生成调用桩类（类似 Dubbo Wrapper / FastClass），消除 `Object[]` 变长数组分配、基本类型装箱与 JIT 内联屏障', isKey: true },
        { text: '对固定目标的高频内部反射入口，将 `MethodHandle` 存入 `static final` 字段并调用 `invokeExact`，利用 HotSpot C2 常量折叠实现近似直接调用的吞吐量', isKey: true },
        { text: '把 JDK 21 降级回 JDK 8，因为 JDK 8 的反射全部走 JNI 原生 C++ 实现，比 JDK 18+ 基于 MethodHandles 重写的 JEP 416 更快', isKey: false },
        { text: '放弃缓存 `Method`，改为每次请求都重新 `Proxy.newProxyInstance` 生成全新的动态代理类以减少锁竞争', isKey: false }
      ],
      hint: '思考泛型擦除为何产生重复方法、为何 `Method.invoke` 难内联，以及 JEP 416 与动态生成过多代理类对 Metaspace 的影响。',
      explanation: '前三项直击性能与正确性本质：① 泛型子类重写方法时 `javac` 会生成 `synthetic bridge` 方法，扫描器必须过滤 `!method.isBridge()`；② 用 `LambdaMetafactory` 或 ByteBuddy 生成无反射调用桩可彻底消灭装箱、数组分配和 JIT 内联屏障；③ `static final MethodHandle.invokeExact` 可触发 C2 常量折叠优化。反例解析：JDK 18+ (JEP 416) 用 `MethodHandles` 重写反射后性能与内存占用显著优于 JDK 8 传统机制；而每次请求都 `Proxy.newProxyInstance` 会疯狂创建新类迅速打爆 Metaspace 引发 OOM！'
    },

    // ----- Chapter 4: java-modern-lts -----
    {
      id: 'ex-m1-13',
      chapterId: 'java-modern-lts',
      type: 'single',
      difficulty: '高级',
      tags: ['Virtual Threads', 'JEP 444', 'JEP 491', 'Thread Pinning'],
      source: 'OpenJDK JEP 444 & JEP 491 (Java 21/25 LTS)',
      question: '关于 Java 21 虚拟线程（JEP 444）与 Java 24/25 LTS（JEP 491）中 `synchronized` 锁与载体线程钉住（Carrier Thread Pinning）的演进，以下哪项描述完全准确？',
      options: [
        '在 Java 21 和 Java 25 中，只要进入 `synchronized` 块都会立刻抛出 `PinnedThreadException`，必须全部改成 `ReentrantLock`',
        '在 Java 21 中，虚拟线程在 `synchronized` 块内执行阻塞 I/O 会钉住底层 OS 载体线程（Pinning），高并发下可能耗尽载体线程池；而在 Java 24/25 LTS（JEP 491）中 JVM 重构了 `ObjectMonitor`，`synchronized` 内阻塞 I/O 或 `wait()` 已可安全卸载载体线程，不再发生 Pinning',
        '只要把虚拟线程放进 `Executors.newFixedThreadPool(200)` 池化管理，就能彻底解决 Java 21 的 Pinning 问题',
        '虚拟线程通过把底层代码自动改写成异步非阻塞回调，因此同样能将纯 CPU 密集型矩阵计算速度提升 10 倍'
      ],
      answer: 1,
      hint: '聚焦 Java 21 的 `ObjectMonitor` 归属 OS 载体线程缺陷，以及 JEP 491（Synchronize Virtual Threads without Pinning）的核心突破。',
      explanation: '选项 B 完全准确！Java 21 (JEP 444) 中由于 `ObjectMonitor` 将锁持有者绑定到了底层 OS 载体线程，导致 `synchronized` 块内发生阻塞 I/O 时无法 Unmount，容易造成载体线程全部钉死（需改用 `ReentrantLock` 或升级 JDBC 驱动）；Java 24 引入、并在 **Java 25 LTS 正式落地的 JEP 491** 彻底重塑了 `ObjectMonitor`，让虚拟线程自身持有监视器并在阻塞时优雅卸载载体线程（目前仅 JNI/native 栈帧仍会 Pin）。选项 A 捏造异常；选项 C 违背“绝不池化虚拟线程”原则；选项 D 混淆了 I/O 密集型并发与 CPU 密集型计算。'
    },
    {
      id: 'ex-m1-14',
      chapterId: 'java-modern-lts',
      type: 'multi',
      difficulty: '高级',
      tags: ['Sealed+Switch', 'parallelStream陷阱', 'Stream API'],
      source: '《Effective Java》Item 45-48 + 企业高并发规范',
      question: '关于 Java 现代特性（`sealed`/`switch`）与 Stream API 的生产工程规范，以下说法正确的有哪几项？（多选）',
      options: [
        '对 `sealed interface` 编写 `switch` 表达式时应故意省略 `default` 分支，以便未来新增 `permits` 子类型时由编译器强制找出所有遗漏处理点',
        '在 Web 微服务中使用 `list.parallelStream()` 发起下游 HTTP/DB 阻塞调用极其危险，因为它共享全局唯一的 `ForkJoinPool.commonPool()`，极易拖垮全 JVM 的异步任务',
        '`Collectors.toMap(k, v)` 若未提供第 3 参数 mergeFunction，在线上遇到重复 Key 时会直接抛出 `IllegalStateException`',
        '在 4 vCPU 容器中，`ForkJoinPool.commonPool()` 默认会创建 64 个守护线程，因此可以放心在里面执行慢速数据库查询',
        '使用 `list.parallelStream().forEach(externalArrayList::add)` 收集结果既高效又线程安全'
      ],
      answer: [0, 1, 2],
      hint: '逐项验证 `commonPool` 默认线程数公式（`cores - 1`）以及非线程安全 `ArrayList` 在并行流中的并发写风险。',
      explanation: 'A、B、C 均是企业后端金玉良言！D 错误：4 vCPU 容器中 `ForkJoinPool.commonPool()` 的默认线程数仅为 `4 - 1 = 3` 个，极其脆弱，一旦被阻塞 I/O 占满立刻引发全局线程饥饿；E 错误：`ArrayList` 非线程安全，并行流在 `forEach` 中并发 `add` 会直接引发数据丢失或 `ArrayIndexOutOfBoundsException`，必须改用无状态的 `.map(...).toList()` 或 `.collect(...)`。'
    },
    {
      id: 'ex-m1-15',
      chapterId: 'java-modern-lts',
      type: 'code',
      difficulty: '中级',
      tags: ['Record Patterns', 'Guarded Pattern', 'Java 21'],
      source: 'OpenJDK JEP 440 & JEP 441 实战',
      question: '下面是一段 Java 21 `switch` 表达式，用于路由封闭接口 `PayEvent`（含 `record Paid(String txId, long cents)`）。请在 `// TODO` 处补全带 **Record 解构 + `when` 守卫条件** 的 `case` 头（包含箭头 `->`），使其仅匹配金额大于 `10000` 分的大额支付：',
      code: `sealed interface PayEvent permits Paid, Failed {}
record Paid(String txId, long cents) implements PayEvent {}
record Failed(String reason) implements PayEvent {}

String handle(PayEvent event) {
    return switch (event) {
        // TODO: 匹配 Paid(var txId, var cents) 且 cents > 10000 的 case 分支头（含 ->）
        ________________________________________________________
            "HIGH_VALUE:" + txId;
        case Paid(var txId, var cents) -> "NORMAL:" + txId;
        case Failed(var reason) -> "FAIL:" + reason;
    };
}`,
      codeLang: 'java',
      placeholder: '例如：case Paid(var txId, var cents) when ... ->',
      acceptedAnswers: [
        'case Paid(var txId, var cents) when cents > 10000 ->',
        'case Paid(String txId, long cents) when cents > 10000 ->',
        'case Paid(var txId, long cents) when cents > 10000 ->',
        'case Paid(var txId, var cents) when cents > 10000L ->',
        'case Paid(String txId, long cents) when cents > 10000L ->'
      ],
      solutionCode: 'case Paid(var txId, var cents) when cents > 10000 ->',
      hint: 'Java 21 守卫模式语法为 `case RecordName(类型/var 字段1, 字段2) when 布尔条件 ->`。',
      explanation: 'Java 21 正式定稿了 Record 模式解构（JEP 440）与 `switch` 守卫模式（JEP 441，`when` 子句）。`case Paid(var txId, var cents) when cents > 10000 ->` 会先匹配类型并解构绑定局部变量，再校验守卫条件，且必须排在无守卫的通用 `case Paid(...)` 之前（否则编译器会直接报 dominance 不可达错误）。'
    },
    {
      id: 'ex-m1-16',
      chapterId: 'java-modern-lts',
      type: 'scenario',
      difficulty: '专家',
      tags: ['Virtual Threads迁移', 'Pinning排查', 'ScopedValue', 'Semaphore限流'],
      source: 'Spring Boot 3.3 / Java 21 支付网关全链路迁移演练',
      question: '某部署在 4 vCPU Kubernetes Pod 上的 Spring Boot 3.3（Java 21）支付网关开启 `spring.threads.virtual.enabled=true` 进行高并发压测，却突发两类故障：① 并发到 3,000 时吞吐骤降且大量请求卡死 20 秒超时，但 CPU 利用率不足 10%；② 压测持续 10 分钟后触发 `OutOfMemoryError: Java heap space`。请勾选正确的排查与治理措施：',
      checklist: [
        { text: '使用 `jcmd <PID> JFR.start` 捕获 `jdk.VirtualThreadPinned` 事件，排查旧版 MySQL/Redis 驱动或业务代码中是否在 `synchronized` 内执行阻塞 I/O（替换为 `ReentrantLock`/升级驱动，或规划升级至 Java 25 LTS 利用 JEP 491 彻底消除 Pinning）', isKey: true },
        { text: '排查并移除依赖 `ThreadLocal` 缓存大对象（如 `ByteBuffer`/编解码缓冲池）的组件，改为对象池或 `ScopedValue` 传递不可变 Trace/Tenant 上下文，防止数万虚拟线程人手一份缓存打爆堆内存', isKey: true },
        { text: '检查 HikariCP 数据库连接池等待队列，并在访问外部限流接口处通过 `Semaphore` 限制并发许可数（而非将虚拟线程塞入固定线程池），防止下游数据库被瞬间涌入的虚拟线程冲垮', isKey: true },
        { text: '为了解决 OOM，把 Tomcat 虚拟线程改用 `Executors.newFixedThreadPool(200, Thread.ofVirtual().factory())` 池化复用虚拟线程', isKey: false },
        { text: '将所有调用下游支付渠道的逻辑改为 `orders.parallelStream().map(this::payHttp)`，借用 `ForkJoinPool.commonPool()` 分担虚拟线程压力', isKey: false }
      ],
      hint: '对照虚拟线程三大致命反模式（Pinning、ThreadLocal 缓存膨胀、严禁池化）以及 `parallelStream` 公共池饥饿陷阱逐项判断。',
      explanation: '前 3 项精准命中了企业落地 Java 21 虚拟线程的全部核心痛点：① 低 CPU 却大面积卡死是 Carrier Thread Pinning 或数据库连接池耗尽的典型特征，JFR `jdk.VirtualThreadPinned` 事件可直接定位精确栈帧；② 传统平台线程时代常用 `ThreadLocal` 缓存昂贵缓冲区，在虚拟线程暴增百倍后会瞬间触发 OOM，必须改造并配合 `ScopedValue`；③ 虚拟线程应通过 `Semaphore` 做资源并发配额控制。反例解析：绝不能用 `newFixedThreadPool` 池化虚拟线程；在 4 vCPU Pod 里用 `parallelStream` 做 HTTP I/O 只会把仅有的 3 个公共池线程瞬间堵死，雪上加霜！'
    }
  ]
};
