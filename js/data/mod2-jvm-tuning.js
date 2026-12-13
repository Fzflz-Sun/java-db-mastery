export default {
  id: 'mod2',
  number: '02',
  title: 'JVM 底层原理、垃圾回收与生产调优',
  subtitle: '深入类加载、内存分配、G1/分代 ZGC 内核与 K8s 容器化 OOM/CPU 100% 排障手册',
  icon: '⚙️',
  level: '核心突破',
  estimatedHours: 16,
  books: [
    { title: '深入理解Java虚拟机 (第3版)', author: '周志明', chapters: 'Ch.2, Ch.3, Ch.4, Ch.7' },
    { title: 'Java Performance (2nd Ed)', author: 'Scott Oaks', chapters: 'Ch.5-Ch.8' },
    { title: 'JEP 439 / 474: Generational ZGC', author: 'OpenJDK', chapters: 'Java 21-25 LTS' }
  ],
  chapters: [
    {
      id: 'jvm-classloading',
      title: '5. 类加载机制、双亲委派与企业级打破场景',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '彻底打通类生命周期、双亲委派源码、SPI/Tomcat/OSGi 打破机制，根治动态代理与脚本引擎引发的 Metaspace OOM。',
      tags: ['类加载', '双亲委派', 'TCCL', 'Tomcat', 'Metaspace OOM'],
      books: ['《深入理解Java虚拟机 (第3版)》Ch.7', '《Java Performance (2nd Ed)》Ch.5'],
      enterpriseContext: '某金融核心中台在双十一压测期间频繁触发 `java.lang.OutOfMemoryError: Metaspace`，堆内存使用率却不足 30%，最终定位到动态规则引擎每次请求都创建新的 `GroovyClassLoader` 且无法触发类卸载；与此同时，微服务网关引入多套不同版本中间件 SDK 时频发 `NoSuchMethodError` 与 `ClassCastException`。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、类的生命周期与 `<clinit>` 初始化陷阱',
          blocks: [
            {
              type: 'text',
              content: 'Java 字节码（`.class` 文件）不像 C/C++ 在编译期就完成静态链接，而是延迟到**运行期**按需动态加载、链接与初始化。一个类型从被加载到虚拟机内存开始，到卸载出内存为止，完整生命周期包含 7 个阶段：**加载（Loading）→ 验证（Verification）→ 准备（Preparation）→ 解析（Resolution）→ 初始化（Initialization）→ 使用（Using）→ 卸载（Unloading）**，其中验证、准备、解析统称为**链接（Linking）**。\n\n《Java 虚拟机规范》严格规定：加载、验证、准备、初始化和卸载这 5 个阶段的**开始顺序**是确定的（它们通常交叉混合式进行，而非前一个完全结束才开始下一个）；唯有**解析阶段**例外，它可以在初始化阶段之后才开始，这是为了支持 Java 语言的运行时动态绑定（Late Binding / 多态分派）。'
            },
            {
              type: 'diagram',
              title: '图 5-1：类生命周期 7 阶段与内存核心状态演进',
              content: [
                '  .class 字节流 (磁盘 / JAR / 网络 / CGLIB动态生成)',
                '       │',
                '       ▼',
                ' ┌──────────────┐  1) 通过全限定名获取二进制字节流',
                ' │ 1. Loading   │  2) 字节流静态存储结构 -> Metaspace 运行时数据结构 (InstanceKlass)',
                ' │    (加载)     │  3) 在 Java 堆生成 java.lang.Class 对象作为访问入口',
                ' └──────┬───────┘',
                '        ▼',
                ' ┌──────────────────────────────────────────────────────────────────┐',
                ' │                        Linking (链接阶段)                         │',
                ' │  ┌──────────────┐    ┌──────────────────┐    ┌────────────────┐  │',
                ' │  │2.Verification│───▶│  3. Preparation  │───▶│ 4. Resolution  │  │',
                ' │  │   (验证)     │    │      (准备)      │    │     (解析)     │  │',
                ' │  │ 文件格式/元数 │    │ 为 static 变量分  │    │ 符号引用 ──▶   │  │',
                ' │  │ 据/字节码/符  │    │ 配内存并设零值    │    │ 直接引用       │  │',
                ' │  │ 号引用校验   │    │ (ConstantValue直 │    │ (指针/偏移量)   │  │',
                ' │  └──────────────┘    │  接赋最终常量值)  │    └───────┬────────┘  │',
                ' └──────────────────────┴──────────────────┴────────────┼───────────┘',
                '                                                        ▼ (可延迟到初始化后)',
                ' ┌──────────────┐  执行编译器自动收集的 <clinit>() 方法：',
                ' │ 5. Init      │  • 合并所有 static 变量赋值动作与 static{} 代码块',
                ' │   (初始化)   │  • 保证父类 <clinit> 先于子类执行，HotSpot 加互斥锁保证线程安全',
                ' └──────┬───────┘',
                '        ▼',
                ' ┌──────────────┐          ┌────────────────────────────────────────┐',
                ' │  6. Using    │ ───────▶ │ 7. Unloading (卸载，仅当实例/Class/     │',
                ' │    (使用)    │          │    ClassLoader 全部不可达并触发 GC 时) │',
                ' └──────────────┘          └────────────────────────────────────────┘'
              ].join('\n')
            },
            {
              type: 'text',
              content: '深入区分**准备阶段**与**初始化阶段**是理解类加载行为的关键：\n\n1. **准备阶段（Preparation）**：仅为**类变量（`static` 字段）**在内存（JDK 7+ 随 `Class` 对象存放在堆中）分配空间并赋予**数据类型零值**。例如 `public static int count = 128;` 在准备阶段结束后 `count` 的值是 `0`，而不是 `128`。真正的赋值指令 `putstatic` 被编译器收集进 `<clinit>()` 方法，等到初始化阶段才执行。\n2. **特例 `ConstantValue`**：如果字段同时被 `static final` 修饰，且赋值是**编译期常量**（基本类型或字符串字面量，如 `public static final int LIMIT = 100;`），`javac` 会在字节码中生成 `ConstantValue` 属性，准备阶段就直接将 `LIMIT` 设为 `100`；但如果写的是 `public static final String ID = UUID.randomUUID().toString();`，则运行期才能求值，依然推迟到初始化阶段执行。\n3. **初始化阶段（Initialization）**：JVM 严格规定了“有且仅有”6 种**主动引用**场景必须立即触发类初始化，其余所有引用方式称为**被动引用**，绝不会触发 `<clinit>()`。'
            },
            {
              type: 'table',
              title: '表 5-1：触发初始化的 6 种主动引用 vs 不触发初始化的 3 种经典被动引用',
              headers: ['分类', '典型代码/字节码场景', '是否触发 <clinit>()', '底层机制说明'],
              rows: [
                ['主动引用', '遇到 `new`、`getstatic`、`putstatic`、`invokestatic` 四条字节码指令', '是', '实例化对象、读写非编译期常量 static 字段、调用 static 方法'],
                ['主动引用', '`Class.forName("com.foo.Bar")` 反射调用', '是', '默认 `initialize=true`；但 `ClassLoader.loadClass()` 不触发'],
                ['主动引用', '初始化子类时，发现其父类尚未初始化', '是（先父后子）', '接口例外：子接口初始化不要求父接口初始化，除非真正使用父接口变量'],
                ['主动引用', '包含 `main()` 方法的主类 / JDK 7+ `MethodHandle` 解析静态句柄 / JDK 8 接口 `default` 方法', '是', '主类由启动器优先初始化；实现类初始化前需先初始化含 `default` 方法的接口'],
                ['被动引用', '通过子类直接访问父类的静态字段：`System.out.println(SubClass.parentValue);`', '仅初始化父类', '子类不会被初始化（是否触发子类加载/验证取决于 JVM 实现，HotSpot 下会加载但不初始化）'],
                ['被动引用', '通过数组定义来引用类：`OrderService[] arr = new OrderService[10];`', '否', '字节码为 `anewarray`，触发的是 JVM 自动生成的数组类 `[Lcom.xxx.OrderService;` 初始化'],
                ['被动引用', '引用类的编译期常量：`System.out.println(Config.MAX_RETRY);`', '否', '编译期常量传播优化已将字面量直接内联进调用方的常量池，运行期与 `Config` 类彻底脱钩']
              ]
            },
            {
              type: 'code',
              lang: 'java',
              title: '生产高危案例：多线程并发执行 <clinit>() 引发的隐蔽类初始化死锁',
              content: [
                'public class ClinitDeadlockDemo {',
                '    static class ServiceA {',
                '        static {',
                '            System.out.println(Thread.currentThread().getName() + " 进入 ServiceA.<clinit>");',
                '            try { Thread.sleep(200); } catch (InterruptedException ignored) {}',
                '            // 试图触发 ServiceB 的初始化，但此时另一线程持有 ServiceB 的 _init_lock',
                '            System.out.println(ServiceB.NAME);',
                '        }',
                '        static final String NAME = new String("A"); // 非常量，需 <clinit> 赋值',
                '    }',
                '',
                '    static class ServiceB {',
                '        static {',
                '            System.out.println(Thread.currentThread().getName() + " 进入 ServiceB.<clinit>");',
                '            try { Thread.sleep(200); } catch (InterruptedException ignored) {}',
                '            // 反向等待 ServiceA 的 _init_lock -> 永久死锁！',
                '            System.out.println(ServiceA.NAME);',
                '        }',
                '        static final String NAME = new String("B");',
                '    }',
                '',
                '    public static void main(String[] args) {',
                '        new Thread(() -> System.out.println(ServiceA.NAME), "biz-thread-1").start();',
                '        new Thread(() -> System.out.println(ServiceB.NAME), "biz-thread-2").start();',
                '        // jstack 排查特征：线程状态为 RUNNABLE/WAITING，栈顶停在类静态初始化点，',
                '        // 且不会出现在 jstack 默认的 "Found one Java-level deadlock" 报告中！',
                '    }',
                '}'
              ].join('\n')
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 生产排障警示：`<clinit>` 锁对 `jstack` 死锁检测不可见',
              content: 'HotSpot 虚拟机在 C++ 层通过 `InstanceKlass::initialize_impl` 内部的条件变量（`_init_lock`）保证多线程同时初始化同一个类时，只有一个线程执行 `<clinit>()`，其余线程全部挂起等待。由于这不是 Java 层的 `synchronized` 或 `AbstractQueuedSynchronizer` 锁，一旦在 `static {}` 代码块中引入循环类依赖、同步等待线程池任务返回（而子线程又访问了当前类），进程会永久卡死且 `jstack` 不会报常规死锁提示！生产编码铁律：**静态代码块严禁做远程 RPC、阻塞等待子线程或复杂跨类相互引用**。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、双亲委派模型源码剖析与类唯一性判定',
          blocks: [
            {
              type: 'text',
              content: '在 JVM 中判定两个类是否“相等”（包括 `Class.equals()`、`isAssignableFrom()`、`isInstance()` 以及 `instanceof` 运算和强制类型转换），**必须同时满足两个条件**：\n1. 二者来源于同一个 `.class` 全限定名；\n2. 二者被**同一个类加载器（`ClassLoader` 实例）**加载。\n\n哪怕是磁盘上完全相同的同一个 `.class` 文件，只要被两个独立的自定义 `ClassLoader` 实例分别加载，在虚拟机眼中它们就是两个完全不同的类型，互相赋值会直接抛出令人困惑的 `ClassCastException: com.example.User cannot be cast to com.example.User`。\n\n为了维护全局核心类的唯一性与安全性，Java 从 JDK 1.2 起确立了经典的**双亲委派模型（Parent Delegation Model）**。需要注意的是，JDK 9 引入 JPMS 模块化系统后，原有的 `ExtClassLoader` 被替换为 **`PlatformClassLoader`**，且 `PlatformClassLoader` 与 `AppClassLoader` 不再继承 `URLClassLoader`，而是统一继承自 `jdk.internal.loader.BuiltinClassLoader`（按模块映射优先委派）。'
            },
            {
              type: 'diagram',
              title: '图 5-2：双亲委派模型（组合式 parent 链）逐级上报与回退加载机制',
              content: [
                '               ┌────────────────────────────────────────────┐',
                '               │  BootstrapClassLoader (启动类加载器, C++)    │',
                '               │  JDK8: jre/lib/rt.jar | JDK9+: java.base等 │',
                '               └─────────────────────▲──────────────────────┘',
                '                                     │ 3. 委派 (parent == null 时找 Bootstrap)',
                '                                     │ 4. 若无法加载，回退下层',
                '               ┌─────────────────────┴──────────────────────┐',
                '               │ PlatformClassLoader (JDK8: ExtClassLoader) │',
                '               │  JDK8: jre/lib/ext | JDK9+: java.sql 等模块 │',
                '               └─────────────────────▲──────────────────────┘',
                '                                     │ 2. 委派 (parent 引用，组合而非继承)',
                '                                     │ 5. 若无法加载，回退下层',
                '               ┌─────────────────────┴──────────────────────┐',
                '               │   AppClassLoader (应用程序/系统类加载器)     │',
                '               │   加载 -classpath / -cp 指定的应用类与依赖   │',
                '               └─────────────────────▲──────────────────────┘',
                '                                     │ 1. 收到 loadClass() 请求，先查缓存，再上报',
                '                                     │ 6. 最终调用自身 findClass() 加载',
                '        ┌────────────────────────────┴────────────────────────────┐',
                '        │            CustomClassLoader (用户自定义类加载器)         │',
                '        └─────────────────────────────────────────────────────────┘'
              ].join('\n')
            },
            {
              type: 'code',
              lang: 'java',
              title: 'java.lang.ClassLoader#loadClass 核心源码精讲（JDK 17/21）',
              content: [
                'protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {',
                '    // 1. 按类名获取细粒度并发锁（ParallelCapable），避免高并发下类加载全局锁竞争',
                '    synchronized (getClassLoadingLock(name)) {',
                '        // 2. 第一优先级：检查该类是否已被当前 ClassLoader 加载过（本地缓存）',
                '        Class<?> c = findLoadedClass(name);',
                '        if (c == null) {',
                '            long t0 = System.nanoTime();',
                '            try {',
                '                if (parent != null) {',
                '                    // 3. 向上递归委派给父加载器（注意：parent 是成员变量组合，不是 extends 继承）',
                '                    c = parent.loadClass(name, false);',
                '                } else {',
                '                    // 4. parent 为 null 时，委派给 C++ 实现的启动类加载器',
                '                    c = findBootstrapClassOrNull(name);',
                '                }',
                '            } catch (ClassNotFoundException e) {',
                '                // 父加载器无法完成加载，吞掉异常后回退到自身加载',
                '            }',
                '',
                '            if (c == null) {',
                '                long t1 = System.nanoTime();',
                '                // 5. 父类全军覆没，才调用自身的 findClass() 读取字节流并 defineClass()',
                '                c = findClass(name);',
                '                PerfCounter.getParentDelegationTime().addTime(t1 - t0);',
                '                PerfCounter.getFindClassTime().addElapsedTimeFrom(t1);',
                '                PerfCounter.getFindClasses().increment();',
                '            }',
                '        }',
                '        if (resolve) {',
                '            resolveClass(c); // 按需执行链接（Linking）',
                '        }',
                '        return c;',
                '    }',
                '}'
              ].join('\n')
            },
            {
              type: 'list',
              ordered: false,
              title: '双亲委派模型的两大设计意图与自定义规范',
              items: [
                '**沙箱安全隔离**：即便攻击者在业务工程中伪造了一个 `java.lang.String` 并试图注入后门，请求也会一路委派给 `BootstrapClassLoader` 加载标准 JDK 的 `String`；即使强行打破委派调用 `defineClass()`，`ClassLoader.preDefineClass()` 内置校验也会对 `java.` 开头的包名直接抛出 `SecurityException: Prohibited package name: java.lang`。',
                '**防止核心类重复加载**：确保基础类库（如 `java.lang.Object`）在任何类加载器视角下都是同一个 `Class` 对象，避免整个类型体系崩塌。',
                '**自定义类加载器黄金准则**：如果你的自定义类加载器（如从加密文件、数据库、远端对象存储加载字节码）**希望遵守双亲委派**，只需重写 `findClass(String name)` 并在内部调用 `defineClass()`；只有当你**明确需要打破双亲委派**（如热部署、多版本依赖隔离）时，才重写 `loadClass(String name, boolean resolve)`。'
              ]
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、企业级“打破双亲委派”的三大经典架构',
          blocks: [
            {
              type: 'text',
              content: '双亲委派模型并非不可逾越的法律，而是一种推荐的默认策略。在真实的工业界中间件与容器中，当遇到**“基础核心类需要反向调用用户实现类”**或**“单 JVM 进程内需隔离同名不同版本依赖并支持热更新”**时，就必须优雅地打破双亲委派。历史上有三次标志性的企业级打破实践：**JDBC SPI 线程上下文类加载器（TCCL）**、**Tomcat 多应用隔离架构**、以及 **OSGi / 阿里 SofaArk 网状模块化类加载**。\n\n**场景 1：JDBC SPI 与线程上下文类加载器（TCCL）**\nJDK 核心包 `java.sql.DriverManager` 位于 `rt.jar`（JDK 9+ 位于 `java.sql` 模块，由 `PlatformClassLoader` 加载，JDK 8 由 `BootstrapClassLoader` 加载），但具体的数据库驱动实现 `com.mysql.cj.jdbc.Driver` 位于业务应用的 `classpath` 下。按照双亲委派，上层加载器根本“看不见”下层 `AppClassLoader` 管理的类！为了解决这一结构性矛盾，Java 引入了 **TCCL（`Thread.currentThread().getContextClassLoader()`）**——它默认就是 `AppClassLoader`。`DriverManager` 在静态初始化块中调用 `ServiceLoader.load(Driver.class)`，主动向当前线程索要 TCCL 去加载 `META-INF/services/java.sql.Driver` 声明的厂商驱动，完成了**父类加载器请求子类加载器**的逆向委派。'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'JDBC SPI 逆向加载与企业插件化开发中的 TCCL 安全切换范式',
              content: [
                '// 1. JDK java.util.ServiceLoader 内部核心机制（简化示意）：',
                'public static <S> ServiceLoader<S> load(Class<S> service) {',
                '    // 打破双亲委派：直接取当前线程绑定的上下文类加载器（通常为 AppClassLoader 或 WebappClassLoader）',
                '    ClassLoader cl = Thread.currentThread().getContextClassLoader();',
                '    return new ServiceLoader<>(Reflection.getCallerClass(), service, cl);',
                '}',
                '',
                '// 2. 企业级多插件/热加载框架中使用 TCCL 必须遵守的 try-finally 还原范式！',
                '// 否则在 Tomcat/Netty 线程池复用场景下，会将插件 ClassLoader 污染给下一个毫不相干的业务请求！',
                'public Object invokePlugin(ClassLoader pluginClassLoader, Runnable task) {',
                '    ClassLoader originTccl = Thread.currentThread().getContextClassLoader();',
                '    try {',
                '        Thread.currentThread().setContextClassLoader(pluginClassLoader);',
                '        // 内部若触发 ServiceLoader / Spring 资源扫描 / JAXB，将自动使用 pluginClassLoader',
                '        task.run();',
                '        return "OK";',
                '    } finally {',
                '        // 铁律：无论成功或异常，必须无条件恢复原 TCCL，同时避免持有插件 ClassLoader 导致 Metaspace 泄漏',
                '        Thread.currentThread().setContextClassLoader(originTccl);',
                '    }',
                '}'
              ].join('\n')
            },
            {
              type: 'text',
              content: '**场景 2：Tomcat 类加载器分层隔离架构**\n一台物理机上的 Tomcat 往往同时部署多个 Web 应用（WAR 包）：App-A 依赖 Spring 5.3 + Guava 28，App-B 依赖 Spring 6.1 + Guava 33；同时 Tomcat 自身的类库不应暴露给业务应用，公共类库需要共享以节省内存，JSP 文件修改后还要支持不停机热替换。\n\nTomcat 的 `WebappClassLoaderBase` 重写了 `loadClass()`，默认打破双亲委派（`delegate = false`）：\n1. 先检查自身缓存（`findLoadedClass`）；\n2. **安全防线**：交由 `Bootstrap/Ext` 类加载器尝试加载标准 JDK 核心类（防止 WAR 包里混入恶意 `java.lang.*`）；\n3. **打破委派的核心一步**：在委派给父加载器（`Shared`/`Common`）之前，**优先自行在 `/WEB-INF/classes` 和 `/WEB-INF/lib` 下加载类**！这样 App-A 和 App-B 各自的 Spring 版本互不干扰；\n4. 只有本地找不到时，才最终委派给父加载器（如 `CommonClassLoader` 加载的 Servlet API）。\n5. 对于每个 JSP 文件，Tomcat 单独创建一个轻量级的 `JasperLoader`，一旦检测到 `.jsp` 修改，直接丢弃旧的 `JasperLoader` 实例并新建一个重新加载，实现热部署。'
            },
            {
              type: 'diagram',
              title: '图 5-3：Tomcat 企业级多应用类加载器隔离架构图',
              content: [
                '                    ┌──────────────────────────────┐',
                '                    │  Bootstrap / Platform / App  │ (JVM 标准三层)',
                '                    └──────────────┬───────────────┘',
                '                                   ▼',
                '                    ┌──────────────────────────────┐',
                '                    │      CommonClassLoader       │ (/common/*，Tomcat 与所有 WebApp 共享)',
                '                    └──────┬───────────────┬───────┘',
                '                           │               │',
                '             ┌─────────────▼─────┐   ┌─────▼─────────────┐',
                '             │ CatalinaClassLoader│   │ SharedClassLoader │ (/shared/*，仅 WebApp 间共享)',
                '             │ (Tomcat 私有隔离) │   └────┬─────────┬────┘',
                '             └───────────────────┘        │         │',
                '                    ┌─────────────────────▼──┐   ┌──▼─────────────────────┐',
                '                    │ WebappClassLoader (A)  │   │ WebappClassLoader (B)  │',
                '                    │ /appA/WEB-INF/lib      │   │ /appB/WEB-INF/lib      │',
                '                    │ (Spring 5.3 独立加载)  │   │ (Spring 6.1 独立加载)  │',
                '                    └───────────┬────────────┘   └───────────┬────────────┘',
                '                                ▼                            ▼',
                '                    ┌────────────────────────┐   ┌────────────────────────┐',
                '                    │ JasperLoader (每JSP独占)│   │ JasperLoader (热替换销毁)│',
                '                    └────────────────────────┘   └────────────────────────┘'
              ].join('\n')
            },
            {
              type: 'text',
              content: '**场景 3：OSGi 与云原生中间件隔离（阿里 SofaArk / Pandora）**\n大型互联网公司中，一个微服务往往引入十几个内部中间件 SDK（RPC、配置中心、链路追踪、消息队列），中间件自身依赖的 Netty/Guava/FastJSON 版本经常与业务代码发生血腥的 Jar 包冲突（`NoSuchMethodError`）。OSGi 彻底将树状结构改造为**网状类加载结构**，每个模块（Bundle）拥有独立的 `BundleClassLoader`，通过 `Export-Package` / `Import-Package` 声明式精确路由。在现代 Spring Boot 微服务架构中，蚂蚁开源的 **SOFAArk**、阿里 **Pandora** 借鉴这一思想，将各个中间件打包为独立的 `Ark Plugin`，通过定制的 `PluginClassLoader` 与 `BizClassLoader` 构建类索引路由表，彻底终结“依赖地狱（Dependency Hell）”。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Metaspace 内存模型与动态类加载泄漏治理',
          blocks: [
            {
              type: 'text',
              content: '从 JDK 8 开始，臭名昭著的永久代（PermGen）被彻底移除，类元数据（`InstanceKlass`、方法字节码、运行时常量池、字段与注解元数据）全部迁移至**本地内存（Native Memory）**中的 **Metaspace（元空间）**，而字符串常量池与类静态变量早在 JDK 7 就已移回 Java 堆中。\n\nMetaspace 内部进一步细分为两块独立管理的区域：\n- **Non-Class Space**：存放方法元信息、常量池、字节码等非 Klass 元数据，按需动态向操作系统申请 Chunk；\n- **Compressed Class Space（压缩类空间）**：当开启 `-XX:+UseCompressedClassPointers`（64 位 JVM 堆小于 32GB 默认开启）时，专门划出一块连续虚拟内存（默认大小 `-XX:CompressedClassSpaceSize=1g`，虚拟预留、按需提交物理页）用于存放 32 位压缩指针可寻址的 `Klass` 结构。'
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 生产必须显式配置 `-XX:MetaspaceSize` 与 `-XX:MaxMetaspaceSize`',
              content: '1) **不设 `-XX:MaxMetaspaceSize` 的惨剧**：默认无上限，一旦发生动态类泄漏，Metaspace 会像黑洞一样吃光宿主机或 K8s 容器的全部可用内存，直接触发 Linux OOM Killer（Exit Code 137），连 `OutOfMemoryError: Metaspace` 报错和 Heap Dump 都来不及留下！\n2) **`-XX:MetaspaceSize` 的常见误解**：它**不是**元空间的初始分配大小，而是**首次触发 Metaspace Full GC 的高水位线阈值**（HotSpot 默认仅约 21MB！）。如果不调大，应用启动加载数千个 Spring Bean 时就会反复触发 3~5 次无意义的 `Metadata GC Threshold` Full GC，严重拖慢启动速度。**生产最佳实践**：将两者设为同一合理值（如 `-XX:MetaspaceSize=256m -XX:MaxMetaspaceSize=512m`，大型微服务可设 `512m`），既避免启动抖动，又守住容器内存红线。'
            },
            {
              type: 'list',
              ordered: true,
              title: '类卸载（Class Unloading）必须同时满足的三大苛刻条件',
              items: [
                '**堆中无存活实例**：该类及其所有子类的实例在 Java 堆中均已被彻底垃圾回收。',
                '**ClassLoader 自身被回收**：加载该类的 `ClassLoader` 实例已经没有任何强引用指向它（注意：由 `AppClassLoader` 加载的普通业务类几乎永远不会被卸载，因为 `AppClassLoader` 存活于整个 JVM 生命周期！）。',
                '**`java.lang.Class` 对象无外部引用**：没有任何地方通过反射缓存（如静态 `Map<String, Class<?>>` 或未清理的 `ThreadLocal`）持有该类的 `Class` 对象。'
              ]
            },
            {
              type: 'text',
              content: '理解了类卸载的苛刻条件，就能一眼看穿生产环境中 90% 的 Metaspace OOM 元凶：\n- **动态脚本引擎滥用**：如在风控规则引擎中每次请求都执行 `new GroovyClassLoader().parseClass(scriptText)`，或者使用同一长生命周期 `GroovyClassLoader` 解析未缓存的脚本字符串，导致每秒生成数百个 `script1712345.class`，前者可能因 TCCL/内部缓存泄漏无法卸载，后者则因 `ClassLoader` 永不死亡而撑爆 Metaspace。\n- **CGLIB / ByteBuddy 动态代理未缓存**：每次调用 `Enhancer.create()` 且关闭了缓存（`enhancer.setUseCache(false)`）或传入了未重写 `equals/hashCode` 的自定义 `Callback`，导致每次都生成全新的 `$$EnhancerByCGLIB$$` 类。\n- **JDK 反射 Inflation 机制**：单个 `Method.invoke()` 调用超过 15 次（`-Dsun.reflect.inflationThreshold=15`）后，JDK 会为该反射调用动态生成一个 `GeneratedMethodAccessorN` 类并用专属 `DelegatingClassLoader` 加载（JDK 18+ JEP 416 已改用 `MethodHandle` 重写反射，大幅缓解该问题）。\n- **热部署与 ClassLoader 泄漏**：Tomcat 热重启应用后，若业务代码向 JDBC `DriverManager` 注册了驱动未注销、或向公共线程池写入了未 `remove()` 的 `ThreadLocal`，会导致旧的 `WebappClassLoader` 永远无法释放，几次热部署后 Metaspace 瞬间爆仓。'
            },
            {
              type: 'code',
              lang: 'bash',
              title: 'Metaspace 持续增长/OOM 生产排查四连招（JDK 工具 + Arthas）',
              content: [
                '# 1. 实时监控 Metaspace 已提交容量与使用率（每 2 秒采样，重点观察 MC / MU 与 CCS / CCSU）',
                'jstat -gcmetacapacity <pid> 2000',
                'jstat -gc <pid> 2000',
                '',
                '# 2. 统计所有存活的 ClassLoader 及其加载的类数量（一秒揪出成千上万个 GroovyClassLoader / DelegatingClassLoader）',
                'jcmd <pid> VM.classloader_stats',
                '',
                '# 3. 查看 Metaspace 占用按类名精细分布（JDK 8/11 需加 -XX:+UnlockDiagnosticVMOptions；JDK 17+ 推荐 VM.metaspace）',
                'jcmd <pid> VM.metaspace show-loaders',
                'jcmd <pid> GC.class_stats Columns=InstBytes,KlassBytes,CpAll,Bytecodes,MethodAll,ClassName | head -n 40',
                '',
                '# 4. 使用 Arthas 线上无侵入分析类加载器树、重复类与具体来源 JAR',
                '# 进入 Arthas 后执行：',
                'classloader -t                                  # 树状展示所有 ClassLoader 继承关系',
                'classloader -l                                  # 按实例列出每个 ClassLoader 加载的类总数',
                'sc -d *Groovy*                                  # 查看匹配类的 ClassLoader HashCode 与具体加载路径',
                'jad --source-only com.example.ConflictService   # 反编译确认 JVM 实际运行的究竟是哪个版本的字节码'
              ].join('\n')
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试高频追问：`Class.forName("com.mysql.cj.jdbc.Driver")` 与 `ClassLoader.loadClass("com.mysql.cj.jdbc.Driver")` 的底层区别是什么？',
                  a: '`Class.forName(name)` 默认等价于 `Class.forName(name, true, currentLoader)`，它会执行完整的 **加载 → 链接 → 初始化（`<clinit>`）**，因此早期 JDBC 驱动可以在 `static {}` 代码块中自动执行 `DriverManager.registerDriver(...)` 完成注册。而 `ClassLoader.loadClass(name)` 默认 `resolve=false`，**仅仅执行到加载（Loading）阶段**，连链接和初始化都不会触发，直到该类首次被主动使用时才执行 `<clinit>`。Spring IoC 在扫描 Bean 定义（懒加载）时更偏好延迟初始化以提升启动速度。'
                },
                {
                  q: '生产深度追问：JDK 17/21 中的“隐藏类（Hidden Classes，JEP 371）”如何从根本上缓解 Lambda 与动态代理导致的 Metaspace 膨胀？',
                  a: '传统动态代理类由 `defineClass()` 定义后，会注册在所属 `ClassLoader` 的全局符号表（`SystemDictionary`）中，与 `ClassLoader` 形成强绑定——只要 `AppClassLoader` 不死，这些动态类就永远无法卸载。JDK 15 引入的 **Hidden Classes**（通过 `Lookup.defineHiddenClass` 创建，Lambda 表达式和现代动态框架广泛采用）不会注册到任何类加载器的字典中，外部无法按类名发现它们；当它们不再被业务对象强引用时，**即使所属的 `ClassLoader` 依然存活，GC 也可以独立卸载这些隐藏类并释放其 Metaspace 空间**。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'jvm-memory-allocation',
      title: '6. 运行时数据区、逃逸分析与堆外内存管理',
      difficulty: '高级',
      readTime: '30 分钟',
      summary: '从对象头内存布局、TLAB 无锁极速分配、JIT 逃逸分析标量替换，到 DirectByteBuffer 与 Netty 池化堆外内存的零泄漏治理。',
      tags: ['运行时数据区', 'TLAB', '逃逸分析', '标量替换', '堆外内存', 'Netty'],
      books: ['《深入理解Java虚拟机 (第3版)》Ch.2, Ch.11', '《Java Performance (2nd Ed)》Ch.4, Ch.5'],
      enterpriseContext: '某高并发 IM 推送网关使用 Netty 承载 50 万长连接，监控显示 Java 堆内存极其平稳（仅占 40%），但容器 RSS 内存每小时上涨 300MB 并在凌晨被 OOMKilled；另一边，核心交易链路在 QPS 破万后大量短命 DTO 触发每 3 秒一次 Young GC，通过优化内联与逃逸条件后 Young GC 频率直降 65%。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、JVM 运行时数据区全景与对象内存布局',
          blocks: [
            {
              type: 'text',
              content: '很多开发者误以为“JVM 内存就是 `-Xmx` 指定的 Java 堆”，这正是生产容器频发神秘 OOM 的认知根源。站在操作系统的视角，一个运行的 `java` 进程（RSS 物理常驻内存）由**线程私有运行时区**、**线程共享堆内区**以及**庞大且隐蔽的堆外/本地内存区（Native Memory）**共同构成：\n\n- **线程私有区**：**程序计数器（PC Register）**（记录当前线程字节码行号，唯一规范规定不会抛 OOM 的区域）；**虚拟机栈（JVM Stack）**（每个方法调用压入一个栈帧，含局部变量表、操作数栈、动态链接、方法出口，栈深度超限抛 `StackOverflowError`，线程数过多导致无法向 OS 申请新栈空间抛 `OutOfMemoryError: unable to create native thread`）；**本地方法栈（Native Method Stack）**（HotSpot 将其与虚拟机栈合二为一）。\n- **线程共享区**：**Java 堆（Heap）**（绝大多数对象与数组诞生地，物理或逻辑划分为新生代 Eden/S0/S1 与老年代）；**方法区/元空间（Metaspace）**（存放类元数据）；**JIT 代码缓存（CodeCache，`-XX:ReservedCodeCacheSize` 默认 240MB）**（存放 C1/C2 即时编译器编译出的热点本地机器码，一旦打满 JIT 会彻底停摆，系统退回纯解释执行，性能暴跌 10 倍！）。'
            },
            {
              type: 'diagram',
              title: '图 6-1：HotSpot JVM 进程完整内存版图与对象内存布局（64 位开启指针压缩）',
              content: [
                '╔══════════════════════════════ Java 进程总内存 (OS RSS) ══════════════════════════════╗',
                '║  ┌────────────────────────── Java 堆 (-Xms / -Xmx) ──────────────────────────┐      ║',
                '║  │   Young Gen (新生代)                     │    Old Gen (老年代)             │      ║',
                '║  │  [ Eden (80%) | S0 (10%) | S1 (10%) ]    │   [ 长期存活对象 / 大对象 ]      │      ║',
                '║  │   ├─ Thread 1 TLAB                       │                                │      ║',
                '║  │   └─ Thread 2 TLAB                       │                                │      ║',
                '║  └──────────────────────────────────────────┴────────────────────────────────┘      ║',
                '║  ┌───────────────────────── 非堆 / 本地内存 (Off-Heap / Native) ──────────────┐      ║',
                '║  │ [Metaspace] [CodeCache 240M] [Thread Stacks: N×Xss] [DirectByteBuffer]    │      ║',
                '║  │ [GC 内部结构: CardTable/RSet] [Symbol/StringTable]  [JNI / mmap / glibc]  │      ║',
                '║  └───────────────────────────────────────────────────────────────────────────┘      ║',
                '╚══════════════════════════════════════════════════════════════════════════════════════╝',
                '',
                '         单个 Java 对象在 64 位 HotSpot 堆中的内存布局（8 字节对齐）',
                '  ┌────────────────────┬───────────────────┬───────────────────────┬──────────────┐',
                '  │  Mark Word (8 B)   │ Klass Ptr (4/8 B) │  Instance Data (字段) │ Padding (对齐)│',
                '  │ Hash/GC Age/锁标志  │ 指向 Metaspace 类  │ long/double→int→byte  │ 补齐至 8B 倍数│',
                '  └────────────────────┴───────────────────┴───────────────────────┴──────────────┘',
                '  * 数组对象额外包含 4 字节 Array Length，故空 Object 占 16B，空 int[0] 也占 16B'
              ].join('\n')
            },
            {
              type: 'text',
              content: '在 64 位平台上，对象的引用指针（OOP）默认占 8 字节，这会导致相比 32 位系统多消耗约 30%~40% 的内存并降低 CPU L1/L2 Cache 命中率。因此 HotSpot 默认启用 **指针压缩（`-XX:+UseCompressedOops`）** 与 **类指针压缩（`-XX:+UseCompressedClassPointers`）**：利用 HotSpot 对象严格按 **8 字节对齐**的特性（地址最低 3 位恒为 `000`），将 32 位压缩指针左移 3 位即可寻址 `2³² × 8 = 32GB` 堆空间！\n\n这就引出了一条极为著名的架构师调优法则——**“32GB 指针压缩悬崖”**：当你的 `-Xmx` 从 `31g` 上调到 `33g` 时，由于超过 32GB 寻址上限，HotSpot 会**静默关闭指针压缩**，堆内所有对象引用瞬间从 4 字节膨胀为 8 字节，导致 33GB 堆里实际能装下的对象数量反而**少于** 31GB！因此生产中绝对不要配置 `32g ~ 44g` 之间的堆大小，要么停在 `31g`（精确临界值略低于 32GB，视 Zero-Based 基址偏移而定，通常 `30g~31g` 最稳妥），要么直接跨越到 `48g+`（若确实需要大堆，推荐配合分代 ZGC）。'
            },
            {
              type: 'table',
              title: '表 6-1：64 位 HotSpot Mark Word 位分布与锁升级/GC 状态映射',
              headers: ['锁 / GC 状态', '高 56 bit 含义', '低 8 bit（分代年龄 + 标志位）', '生产行为特征'],
              rows: [
                ['无锁（Normal）', '25 bit 未使用 + 31 bit Identity HashCode（懒计算）', '1b 未使用 + 4b GC分代年龄 + 0 + 01', '最大分代年龄 `2⁴ - 1 = 15`，故 `-XX:MaxTenuringThreshold` 上限为 15'],
                ['偏向锁（Biased，JDK 15+ 默认废弃）', '54 bit 线程指针 + 2 bit Epoch', '1b 未使用 + 4b GC分代年龄 + 1 + 01', '若对象调用过 `Object.hashCode()`，将永久失去进入偏向锁资格'],
                ['轻量级锁（Lightweight）', '62 bit 指向当前线程栈帧中 Lock Record 的指针', '00', '自旋 CAS 竞争；原 Mark Word 被暂存于栈帧 Displaced Mark Word'],
                ['重量级锁（Heavyweight）', '62 bit 指向堆外 `ObjectMonitor` C++ 对象的指针', '10', '触发 OS 互斥锁阻塞与上下文切换，多线程高竞争场景进入此态'],
                ['GC 标记（Marked for GC）', '62 bit 空（或转发指针 Forwarding Pointer）', '11', 'GC 拷贝转移对象时临时标记，普通业务代码不可见']
              ]
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、对象极速分配：指针碰撞、TLAB 与分代晋升路径',
          blocks: [
            {
              type: 'text',
              content: 'Java 业务每秒可能执行数千万次 `new` 操作，分配速度必须逼近 C++ 栈分配才能支撑高并发。堆内存分配有两种基本算法：\n- **指针碰撞（Bump-the-Pointer）**：要求堆内存绝对规整（一侧已用、一侧空闲，如 Eden 区、G1 Region、Serial/ParNew），分配内存只需将分界指针向空闲侧移动对象大小个字节，仅需 1~2 条 CPU 指令；\n- **空闲列表（Free List）**：当使用标记-清除算法（如 CMS 老年代）产生内存碎片时，维护一张可用块链表，分配时查表拆分，开销显著更高。\n\n然而在多核高并发下，所有线程如果争抢同一个 Eden 全局 `top` 指针，哪怕使用 CAS 乐观锁也会在多核 L1 Cache 间引发惨烈的**缓存行伪共享与总线风暴**。HotSpot 的终极解法是默认开启 **TLAB（Thread Local Allocation Buffer，`-XX:+UseTLAB`）**：每个线程在 Eden 区预先划出一小块私有缓存区（默认约占 Eden 的 1%，JVM 会根据该线程的实时分配速率动态自适应扩容或收缩），线程内部执行 `new` 时完全**无锁（Lock-Free）**直接做指针碰撞！'
            },
            {
              type: 'diagram',
              title: '图 6-2：HotSpot 对象内存分配快速路径（Fast Path）与分代晋升决策流',
              content: [
                '                         new Object() 触发分配',
                '                                  │',
                '                ┌─────────────────▼──────────────────┐',
                '                │  C2 JIT 逃逸分析：对象未逃逸出方法？ │',
                '                └───────┬───────────────────┬────────┘',
                '                     是 │                   │ 否 (逃逸对象，需堆分配)',
                '                        ▼                   ▼',
                '           ┌─────────────────────┐  ┌──────────────────────────────┐',
                '           │ 标量替换 (寄存器/栈帧)│  │ 是否为大对象？                │',
                '           │ Zero Heap Allocation │  │ (G1 >50% Region / Pretenure) │',
                '           └─────────────────────┘  └──────┬────────────────┬──────┘',
                '                                        是 │                │ 否',
                '                                           ▼                ▼',
                '                                   ┌──────────────┐ ┌──────────────────────────┐',
                '                                   │ 直接进入老年代│ │ 当前线程 TLAB 剩余空间足够？│',
                '                                   │ (Humongous)  │ └────┬───────────────┬─────┘',
                '                                   └──────────────┘   是 │               │ 否',
                '                                                         ▼               ▼',
                '                                              ┌──────────────────┐ ┌───────────────────────────┐',
                '                                              │ TLAB 无锁指针碰撞 │ │ 剩余空间 > refill_waste？ │',
                '                                              │ (极速 Fast Path) │ │  是 -> 放弃TLAB，Eden CAS │',
                '                                              └──────────────────┘ │  否 -> 申请新 TLAB        │',
                '                                                                   │  Eden 不足 -> Minor GC    │',
                '                                                                   └───────────────────────────┘'
              ].join('\n')
            },
            {
              type: 'list',
              ordered: true,
              title: '新生代对象晋升老年代的四大核心条件（谨防过早晋升！）',
              items: [
                '**大对象直接进入老年代**：避免大数组或长字符串在 Eden 与 Survivor 之间来回复制。Serial/ParNew 下受 `-XX:PretenureSizeThreshold` 控制；G1 下只要对象超过 Region 容量的 50% 即作为 Humongous 对象直接进老年代。',
                '**年龄阈值晋升**：对象在 Eden 出生并熬过第一次 Minor GC 后进入 Survivor，年龄记为 1；此后每熬过一次 Minor GC 年龄 +1，达到 `-XX:MaxTenuringThreshold`（Parallel/G1 默认 15，CMS 默认 6）即晋升老年代。',
                '**动态对象年龄判定（最易踩坑！）**：如果在 Survivor 空间中，**年龄从 1 累加到 N 的所有对象总大小超过了 Survivor 空间的 50%（`-XX:TargetSurvivorRatio=50`）**，则所有年龄 ≥ N 的对象无需等到 15 岁，**当场全部提前晋升老年代**！生产中如果把 Survivor 调得过小，会导致大量仅活几百毫秒的请求上下文对象（本该在下一次 Young GC 死掉）被成批灌入老年代，引发灾难性的**过早晋升（Premature Promotion）**与频繁 Full GC。',
                '**空间分配担保**：当 Minor GC 后存活对象总量直接超过单个 Survivor 区容量时，放不下的存活对象会直接通过分配担保机制涌入老年代。'
              ]
            },
            {
              type: 'lab-link',
              labId: 'jvm-gc',
              title: '打开交互实验室：JVM 分代内存与 GC 回收模拟器',
              desc: '亲手分配短命/长命/大对象，观察 Minor GC 晋升与 Full GC 日志'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、JIT 逃逸分析：标量替换与锁消除黑科技',
          blocks: [
            {
              type: 'text',
              content: '当代码被高频调用触发 C2（Server）即时编译器编译时，JIT 会执行一项强大的静态数据流分析——**逃逸分析（Escape Analysis，`-XX:+DoEscapeAnalysis`，JDK 7+ 默认开启）**，用于判定方法内部创建的对象是否会“逃逸”出当前作用域：\n- **方法逃逸**：对象被作为返回值返回、赋值给外部类的静态或实例字段、或作为参数传入外部未内联的方法；\n- **线程逃逸**：对象可能被其他线程访问（如存入共享缓存、赋值给类静态变量）。\n\n这里必须澄清一个被无数资料以讹传讹的底层真相：**HotSpot JVM 并没有实现传统意义上把完整 Java 对象（含对象头）搬到栈帧里的“栈上分配”，而是实现了更彻底、更极致的“标量替换（Scalar Replacement，`-XX:+EliminateAllocations`）”！**\n所谓“标量（Scalar）”是指不可再分解的基本数据类型（`int`、`long`、引用等），而 Java 对象是“聚合量（Aggregate）”。如果 C2 证明一个对象绝不会逃逸出当前方法，就会**彻底取消该对象的堆分配**，将其拆解为若干独立的局部变量，直接放进 CPU 寄存器或栈帧局部变量表——连 12/16 字节的对象头都灰飞烟灭！此外，如果分析证明一个同步锁对象绝不会逃逸出当前线程，C2 还会触发**同步省略/锁消除（Lock Elision，`-XX:+EliminateLocks`）**，彻底擦除无意义的 `monitorenter`/`monitorexit` 加锁指令（典型例子：方法内局部 `StringBuffer.append()`）。'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'JIT 逃逸分析：标量替换（Zero Allocation）与破坏标量替换的隐形杀手',
              content: [
                'public class EscapeAnalysisBenchmark {',
                '    static class Point {',
                '        final int x;',
                '        final int y;',
                '        Point(int x, int y) { this.x = x; this.y = y; }',
                '    }',
                '',
                '    // ✅ 未逃逸：C2 内联构造函数后执行标量替换，等价于直接计算 (i + (i + 1))',
                '    // 1 亿次循环在 -XX:+DoEscapeAnalysis -XX:+EliminateAllocations 下耗时 ~5ms，0 次 Young GC！',
                '    // 若改为 -XX:-EliminateAllocations，将分配 2.4GB 堆内存并触发大量 Young GC，耗时飙升 50 倍！',
                '    public static long computeNoEscape(int n) {',
                '        long sum = 0;',
                '        for (int i = 0; i < n; i++) {',
                '            Point p = new Point(i, i + 1); // 标量替换后：压根不创建 Point 对象！',
                '            sum += p.x + p.y;',
                '        }',
                '        return sum;',
                '    }',
                '',
                '    // ❌ 逃逸分析失效的三大隐形陷阱：',
                '    // 陷阱 1：控制流合并（部分分支逃逸，即使运行期很少走到异常日志分支，也会破坏整个对象的标量替换）',
                '    static volatile Object blackhole;',
                '    public static int partialEscapeTrap(int i, boolean debugEnabled) {',
                '        Point p = new Point(i, i + 1);',
                '        if (debugEnabled) {',
                '            blackhole = p; // 只要存在静态逃逸路径，HotSpot C2 就会整体放弃标量替换（GraalVM 支持部分逃逸分析）',
                '        }',
                '        return p.x + p.y;',
                '    }',
                '',
                '    // 陷阱 2：数组长度超过 -XX:EliminateAllocationArraySizeLimit（默认 64）无法标量替换',
                '    // 陷阱 3：被调用的方法字节码过大（> -XX:FreqInlineSize=325B）无法内联，导致参数对象被保守判定为方法逃逸！',
                '}'
              ].join('\n')
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业实战视角：拆小热点方法，就是为 JIT 标量替换铺路',
              content: 'C2 的逃逸分析严重依赖**方法内联（Method Inlining）**——如果一个热点业务方法写了上千行（编译后字节码超过 `-XX:FreqInlineSize=325` 字节），或者把局部 DTO 传给了一个过大的工具方法，JIT 放弃内联后就会保守认为该 DTO 已经逃逸，瞬间丧失标量替换优化，Young GC 速率成倍上涨。写“短小精悍的热点方法”不仅是整洁代码规范，更是实打实的零分配性能调优。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、堆外内存（Off-Heap）原理、Netty 池化与泄漏追踪',
          blocks: [
            {
              type: 'text',
              content: '在 Netty、Kafka、RocketMQ、Flink 等高吞吐中间件中，海量网络收发缓冲区普遍分配在**堆外内存（Direct Memory / Off-Heap）**而非 Java 堆内。核心原因有二：\n1. **消除多余的内存拷贝**：Linux `read()`/`write()` 系统调用要求数据缓冲区位于连续且物理地址在 I/O 期间不移动的内存页中。Java 堆对象随时可能被 GC 复制转移，因此若用 `HeapByteBuffer` 做网络 I/O，JDK 底层每次都必须先临时申请一块 Direct Buffer，把堆内字节拷贝过去再交给 OS，平白多出一次 CPU 内存拷贝与临时堆外分配开销；\n2. **大幅削减 GC 扫描开销**：几十 GB 的缓存或网络 Buffer 放在堆外，GC 标记线程完全无需遍历它们。\n\n深入剖析 `ByteBuffer.allocateDirect(int capacity)` 底层链路：\n1. 调用 `Bits.reserveMemory(size, cap)` 检查当前已用堆外内存是否超出 **`-XX:MaxDirectMemorySize`**（**极易忽略的默认值：若未显式指定该参数，HotSpot 默认将其设为与 `-Xmx` 相同！**）；\n2. 如果配额不足，线程会主动调用 **`System.gc()`** 并配合指数退避休眠（最多尝试 9 次），期望触发 Full GC/并发回收来清理堆内已死亡的 `DirectByteBuffer` 壳对象；\n3. 配额通过后调用 `Unsafe.allocateMemory()`（底层即 C 标准库 `malloc`）真正申请本地内存；\n4. 同时注册一个 **`sun.misc.Cleaner`**（JDK 9+ 为 `jdk.internal.ref.Cleaner`，继承自 **`PhantomReference` 虚引用**）。当堆内的 `DirectByteBuffer` 壳对象被 GC 回收时，`ReferenceHandler` 后台线程从 `ReferenceQueue` 取出该 `Cleaner` 并回调 `Deallocator.run()` 执行 `Unsafe.freeMemory()` 释放堆外内存。'
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 禁用 `System.gc()` 的血泪惨案：千万别盲目加 `-XX:+DisableExplicitGC`！',
              content: '互联网上大量过时的 JVM 调优脚本都喜欢加上 `-XX:+DisableExplicitGC` 防止业务代码乱调 `System.gc()` 引发 STW。然而一旦你的服务使用了 NIO / Netty / gRPC / Kafka 客户端，加了它极可能埋下定时炸弹：如果 `DirectByteBuffer` 对象因为存活了几次 Minor GC 晋升到**老年代**，而此时堆内存非常宽裕、老年代迟迟不触发 GC，那么这些早已失去业务引用的 `DirectByteBuffer` 壳对象就不会被回收，对应的 `Cleaner` 永远不会触发！当堆外内存触及上限时，`Bits.reserveMemory()` 试图调用 `System.gc()` 救命却被 `-XX:+DisableExplicitGC` 无情拦截，系统直接崩溃抛出 **`java.lang.OutOfMemoryError: Direct buffer memory`**！\n\n**正确解法**：彻底删掉 `-XX:+DisableExplicitGC`，改用 **`-XX:+ExplicitGCInvokesConcurrent`**（让 `System.gc()` 走 G1/ZGC 的并发回收周期而非串行大停顿），并显式配置 `-XX:MaxDirectMemorySize`！'
            },
            {
              type: 'text',
              content: '由于裸调 `ByteBuffer.allocateDirect()` 每次都要走系统调用 `malloc/free` 且回收严重依赖不确定的 GC 时机，**Netty 打造了借鉴 FreeBSD `jemalloc` 的工业级池化内存管理器 `PooledByteBufAllocator`**：\n- **线程无锁加速（`PoolThreadCache`）**：每个 EventLoop 线程独占小型本地缓存，高频收发小包零锁争用直接复用；\n- **分片降锁（`PoolArena`）**：将全局池切分为多个 Arena（默认 `2 × CPU核数`），分散多线程分配竞争；\n- **层级化内存管理（`PoolChunk` → `Page` → `PoolSubpage`）**：每次向 OS 一次性批发大块连续堆外内存（`PoolChunk`，早期默认 16MB，Netty 4.1.43+ 重构为 jemalloc 4 架构的 `SizeClasses` 规格表，默认 4MB，彻底消灭大块内部碎片）；\n- **确定性手动归还（`ReferenceCounted`）**：基于引用计数（创建为 1，`retain()` +1，`release()` -1，归零立刻归还内存池），彻底摆脱对 GC `Cleaner` 的依赖。代价是业务代码一旦漏调 `release()`，就会造成极其隐蔽的堆外内存泄漏！'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '堆外内存泄漏全链路定位工具箱（Netty 探针 + JVM NMT + jemalloc）',
              content: [
                '# 1. 测试/预发环境（或线上单台灰度节点）开启 Netty 最高级别泄漏检测（打印未 release 的精确分配调用栈）',
                '# 注意：PARANOID 会采样 100% 对象有明显性能损耗；线上默认是 SIMPLE（约 1% 采样，日志出现 LEAK: ByteBuf.release() was not called 立即切 ADVANCED）',
                '-Dio.netty.leakDetection.level=PARANOID -Dio.netty.leakDetection.targetRecords=40',
                '',
                '# 2. 生产安全开启 JVM Native Memory Tracking (NMT)，精细拆账（summary 开销 ~5%，detail 开销略高用于深度排查）',
                'java -XX:NativeMemoryTracking=detail -XX:MaxDirectMemorySize=1g -jar im-gateway.jar',
                '',
                '# 3. 建立 NMT 基线，间隔 20 分钟做一次 diff，精准定位哪一块 Native 内存在净增长',
                'jcmd <pid> VM.native_memory baseline',
                'jcmd <pid> VM.native_memory detail.diff scale=MB',
                '# 关注点：Internal/Other 飙升 -> DirectByteBuffer/Unsafe；Thread 飙升 -> 线程泄漏；Class 飙升 -> Metaspace',
                '',
                '# 4. 终极疑难杂症：如果 OS 看到的 RSS 比 NMT Total Committed 高出 1GB 以上（说明是 JNI/Deflater/glibc malloc 碎片）',
                '# 方案 A：限制 glibc 多线程 malloc arena 数量（默认 8×CPU 核数，每个 arena 预留 64MB 虚拟碎片！）',
                'export MALLOC_ARENA_MAX=2',
                '# 方案 B：使用 jemalloc 替代 glibc malloc，并开启内存剖析生成堆外分配火焰图',
                'LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libjemalloc.so.2 \\',
                'MALLOC_CONF=prof:true,lg_prof_interval:30,lg_prof_sample:17,prof_prefix:/tmp/jeprof.out \\',
                'java -jar im-gateway.jar',
                'jeprof --show_bytes --svg $(which java) /tmp/jeprof.out.*.heap > offheap_flame.svg'
              ].join('\n')
            },
            {
              type: 'qa',
              items: [
                {
                  q: '生产深度追问：为什么 `DirectByteBuffer` 明明只申请了很小的对象，却会把整个容器内存打爆，而堆监控看起来完全正常？',
                  a: '因为堆内监控只能看到 `DirectByteBuffer` 的 Java 壳对象（仅占几十字节），它背后通过 `Unsafe.allocateMemory` 挂载的几十 MB 本地堆外内存完全游离在堆监控之外。当大量壳对象晋升到老年代且未触发 Old GC 时，几十 KB 的堆内垃圾就能锁死数 GB 的堆外物理内存！因此生产必须对 `BufferPoolMXBean`（`direct` 池的 `MemoryUsed` 与 `TotalCapacity`）以及容器总 RSS 配置独立 Prometheus 告警。'
                },
                {
                  q: '面试追问：RocketMQ CommitLog 使用的 `MappedByteBuffer`（mmap 内存映射）是否受 `-XX:MaxDirectMemorySize` 限制？',
                  a: '**不受限制！** `FileChannel.map()` 底层直接调用 Linux `mmap` 系统调用将磁盘文件映射到进程虚拟地址空间，属于操作系统 Page Cache，绕过了 `Bits.reserveMemory()` 的配额统计。但需要注意两点：第一，在 K8s cgroup 内存统计中，未落盘的脏页与活跃文件缓存可能会推高容器内存水位（cgroup 回收压力大时内核优先回收干净 Page Cache，但大量脏页仍可能触发 OOMKilled）；第二，`MappedByteBuffer` 同样依赖 GC 清理，高吞吐中间件（如 RocketMQ）通常通过 `Unsafe.invokeCleaner()` 显式提前 `unmap` 释放虚拟地址映射。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'jvm-gc-deep-dive',
      title: '7. 现代垃圾收集器剖析：G1 与分代 ZGC',
      difficulty: '专家',
      readTime: '32 分钟',
      summary: '直击三色标记并发漏标原理、SATB 与读写屏障、G1 Region/Humongous/RSet 调优陷阱，以及 JDK 21-25 分代 ZGC 亚毫秒级停顿内核。',
      tags: ['G1 GC', '分代 ZGC', '三色标记', 'SATB', '染色指针', '读屏障'],
      books: ['《深入理解Java虚拟机 (第3版)》Ch.3', '《Java Performance (2nd Ed)》Ch.5-Ch.6', 'JEP 439 / 474: Generational ZGC'],
      enterpriseContext: '某头部电商搜索引擎与实时风控服务拥有 64GB 大堆内存，使用 G1 GC 时频繁因大 JSON/批量结果集超过 16MB 触发 Humongous 连续分配失败，导致 8 秒级 Full GC 雪崩；升级 JDK 21 并迁移至分代 ZGC 后，P999 GC 停顿从 180ms（偶发 8s）直接压降至 0.4ms。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、可达性分析、三色标记与并发漏标的数学解法',
          blocks: [
            {
              type: 'text',
              content: 'HotSpot 摒弃了无法解决循环引用的“引用计数法”，采用**可达性分析（Reachability Analysis）**：从一组被称为 **GC Roots** 的根对象出发，沿引用链向下遍历，不可达的对象即为待回收垃圾。JVM 中固定的 GC Roots 包括：\n1. 虚拟机栈帧局部变量表中引用的对象（当前活跃方法的参数、局部变量）；\n2. 方法区中类静态属性（`static`）与常量引用的对象；\n3. 本地方法栈中 JNI（Native 方法）持有的全局引用；\n4. JVM 内部常驻对象（系统类加载器、基本异常类如 NPE/OOM）、所有被 `synchronized` 锁持有的监视器对象、以及活跃的 `Thread` 对象；\n5. 局部收集（如 Young GC / G1 Region 收集）时，来自外部区域指向当前收集区的**记忆集（RSet）**也作为临时根集合。\n\n为了避免全堆标记期间长时间“世界停顿（STW）”，现代收集器（CMS、G1、ZGC、Shenandoah）全部采用**并发可达性分析**，其理论模型即 **三色标记（Tri-color Marking）**：\n- **白色**：尚未被 GC 访问过。标记开始时所有对象皆白，标记结束时仍为白色即不可达垃圾；\n- **灰色**：对象自身已被访问，但其引用的子对象至少还有一个尚未扫描完毕（推进波前）；\n- **黑色**：对象自身及所有直接子引用均已扫描完毕，是绝对安全存活的，GC 不会再次回头扫描黑色对象。'
            },
            {
              type: 'text',
              content: '如果在并发标记期间，用户业务线程（Mutator）与 GC 标记线程同时修改对象引用图，就会产生两类并发异常：\n1. **多标（浮动垃圾 Floating Garbage）**：已标灰/黑的对象被业务断开引用，本轮无法回收只能留待下次 GC，无安全隐患；\n2. **漏标（对象消失，灾难性 Bug——活对象被误杀！）**：Wilson 在 1994 年从理论上证明，**当且仅当以下两个必要条件同时满足时，才会发生存活对象消失**：\n   - **条件 ①（插入黑→白）**：业务线程插入了一条或多条从**黑色对象**指向**白色对象**的新引用；\n   - **条件 ②（删除灰→白）**：业务线程删除了全部从**灰色对象**到该**白色对象**的直接或间接引用。'
            },
            {
              type: 'diagram',
              title: '图 7-1：并发三色标记“对象消失”漏标过程与 SATB vs 增量更新破局原理',
              content: [
                '  [初始扫描中]                     [并发期间 Mutator 执行两步修改]         [结果: C 沦为孤岛白色被误杀!]',
                '   ● A (黑)                         ● A (黑) ─────────┐ (① 黑指白)          ● A (黑) ─────────┐',
                '   │                                │                 ▼                     │                 ▼',
                '   ▼                                ▼               ○ C (白)                ▼               ○ C (误删!)',
                '   ◐ B (灰) ──▶ ○ C (白)            ◐ B (灰) ──✗──▶                         ● B (黑)',
                '                                          (② 灰断白)',
                '',
                '  ═══════════════════════════ 两大工业界破局算法 ═══════════════════════════',
                '  1. 增量更新 (Incremental Update - CMS)：破坏条件 ①',
                '     • 机制：通过【写后屏障 Post-Write Barrier】，一旦黑对象 A 新引用白对象 C，记录 A；',
                '     • 代价：Remark (STW) 时必须把 A 重新标灰并深度重扫 A 的所有子引用，STW 停顿较长。',
                '',
                '  2. 原始快照 (SATB, Snapshot-At-The-Beginning - G1/Shenandoah)：破坏条件 ②',
                '     • 机制：通过【写前屏障 Pre-Write Barrier】，在 B 覆盖/删除指向 C 的旧引用瞬间，',
                '             把即将丢失的旧目标 C 压入线程本地 SATB 队列，按标记开始瞬间的快照强行保活 C！',
                '     • 优势：Remark (STW) 只需扫一遍极小的 SATB 队列，停顿极短，代价是可能产生少量浮动垃圾。'
              ].join('\n')
            },
            {
              type: 'table',
              title: '表 7-1：增量更新（CMS）vs 原始快照（SATB / G1）底层核心对比',
              headers: ['对比维度', '增量更新（Incremental Update）', '原始快照（SATB）'],
              rows: [
                ['破坏的必要条件', '条件 ①（阻止黑对象悄然新增指向白对象的引用）', '条件 ②（保留灰对象断开前的旧引用快照）'],
                ['JVM 底层拦截手段', '写后屏障（Post-Write Barrier）记录修改后的新引用', '写前屏障（Pre-Write Barrier）在赋新值前备份旧引用'],
                ['关注视角', '关注引用的**插入（新增）**', '关注引用的**删除（覆盖）**'],
                ['Remark（STW）开销', '较高：需从被记录的黑对象出发深度重新扫描图', '极低：仅遍历各线程 SATB Buffer 中记录的旧对象，速度极快'],
                ['浮动垃圾比例', '较低（并发期间断链的新垃圾本轮可被回收）', '略高（快照瞬间的存活对象本轮强制保活，留待下轮清理）'],
                ['典型代表收集器', 'CMS（JDK 14 已移除）', 'G1 GC、Shenandoah GC']
              ]
            },
            {
              type: 'text',
              content: '除了并发标记，分代/分区收集器还要解决**跨代/跨区引用**难题：Young GC 时不可能扫描几十 GB 的老年代来判断谁引用了新生代对象！JVM 引入了**记忆集（Remembered Set，RSet）**与**卡表（Card Table）**：\n- **卡表（Card Table）**：把整个堆按每 512 字节划分为一个卡页（Card），用一个全局 `byte[]` 数组一一对应。只要某个卡页内的老年代对象写入了指向新生代的引用，JVM 就在赋值字节码处自动织入**写屏障（Write Barrier）**，把对应卡表字节标脏（Dirty = `0x00`）。Young GC 时只需扫脏卡页对应的 512B 内存块，避免全老年代扫描！\n- **记忆集（RSet）**：在 G1 中，每个 Region 都维护自己的私有 RSet（Points-into 结构，记录“**谁引用了我这个 Region 里的对象**”），为了避免卡表写屏障在热点更新时成为瓶颈，G1 还使用并发细化线程（Concurrent Refinement Threads）异步消费 Dirty Card Queue 并更新到目标 Region 的 RSet 中。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、G1 GC（Garbage-First）内核与生产避坑指南',
          blocks: [
            {
              type: 'text',
              content: 'G1（Garbage-First）自 JDK 9 起正式取代 Parallel GC 成为默认收集器。它打破了传统收集器物理连续分代的桎梏，将整个堆切割为约 2048 个大小均等的独立 **Region**（每个 Region 大小必须是 2 的幂，范围 `1MB ~ 32MB`，通过 `-XX:G1HeapRegionSize` 指定）。每个 Region 逻辑上动态承担 Eden（E）、Survivor（S）、Old（O）或 **Humongous（H，巨型对象区）** 角色，释放后立即回归空闲池。\n\nG1 最大的设计哲学是**“可预测的停顿时间模型（Pause Prediction Model）”**：开发者只需通过 `-XX:MaxGCPauseMillis`（默认 200ms）给出期望的最大停顿目标，G1 便会追踪每个 Region 历史回收的垃圾量与耗时，在有限时间预算内优先挑选**垃圾比例最高、回收收益最大（Garbage-First）**的一组 Region 组成回收集（Collection Set, CSet）进行并发标记与增量转移。'
            },
            {
              type: 'diagram',
              title: '图 7-2：G1 Region 逻辑分代布局、Humongous 连续分配与 Mixed GC 全周期',
              content: [
                '  ┌────┬────┬────┬────┬────┬────┬────┬────┐   E = Eden Region (年轻代分配)',
                '  │ E  │ O  │ S  │ H  │ H  │ E  │ O  │    │   S = Survivor Region',
                '  ├────┼────┼────┼────┴────┼────┼────┼────┤   O = Old Region (含私有 RSet)',
                '  │ O  │ E  │ O  │  H (大) │    │ E  │ O  │   H = Humongous (连续 Region，>50%单区)',
                '  ├────┼────┼────┼─────────┼────┼────┼────┤',
                '  │    │ S  │ O  │    E    │ O  │    │ O  │   * 空白色块 = Free Region 池',
                '  └────┴────┴────┴─────────┴────┴────┴────┘',
                '',
                '  ================== G1 四大工作循环与灾难降级路径 ==================',
                '  [Young GC (STW)]  ──(Old 占比 >= IHOP 默认45%)──▶ [Concurrent Mark 并发标记周期]',
                '   • 仅回收全部 E+S                                   1. Initial Mark (借道 Young GC，无额外STW)',
                '   • 动态调整 Eden 数量                               2. Root Region Scan (并发扫描 Survivor)',
                '     逼近 MaxGCPauseMillis                            3. Concurrent Mark (并发三色标记 + SATB)',
                '                                                      4. Remark (极短 STW 处理 SATB 残余)',
                '  [Full GC (灾难退化!)] ◀──(分配太快 To-space         5. Cleanup (统计各 Old Region 垃圾收益)',
                '   • JDK8: 单线程极慢       exhausted / H区无连续)               │',
                '   • JDK10+: 多线程并行                                          ▼',
                '                                                    [Mixed GC 混合收集 (STW, 最多分 8 轮)]',
                '                                                     • 回收全部 Young + 收益最高的若干 Old Region',
                '                                                     • 受 G1MixedGCLiveThresholdPercent(85%) 过滤'
              ].join('\n')
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 G1 生产头号性能杀手：Humongous 大对象陷阱！',
              content: '在 G1 中，只要单个对象（常见如大 `byte[]`、超大 JSON 字符串、Excel 导出数组）的大小**超过单个 Region 容量的 50%**（例如 8GB 堆默认 Region = 4MB，只要对象 > 2MB 就中招），它就不会进入 Eden，而是被直接标记为 **Humongous Object** 并占据**老年代中一片物理连续的空闲 Region**！\n\n这会引发三大连锁灾难：\n1. **空间浪费**：一个 2.1MB 对象在 4MB Region 里会独占整个 4MB，剩下 1.9MB 彻底荒废；\n2. **高频触发并发标记**：大量短命大对象把老年代水位瞬间顶破 IHOP，导致 G1 疲于奔命地做并发标记与 Mixed GC；\n3. **诱发秒级 Full GC**：即便堆里还有 30% 总空闲空间，但只要碎片化导致找不到连续 3 个空 Region 来放一个 10MB 大对象，G1 就会直接触发全堆压缩 **Full GC**！\n\n**根治三板斧**：① 在日志开启 `-Xlog:gc+humongous=debug` 揪出大对象尺寸；② 调大 `-XX:G1HeapRegionSize`（如从 4m 调至 8m/16m，把 3MB 对象直接降级为普通对象在 Eden 极速回收）；③ 业务代码改为流式读取、分批分页或对象池复用。'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '生产级 G1 GC 黄金启动参数模板（JDK 17 / JDK 21 统一日志规范）',
              content: [
                'java \\',
                '  -XX:+UseG1GC \\',
                '  -Xms8g -Xmx8g \\',
                '  # 期望最大单次 STW 停顿目标（建议设为 50~200ms；设得过小如 10ms 会导致新生代急剧萎缩、GC 频率暴涨）',
                '  -XX:MaxGCPauseMillis=100 \\',
                '  # 若存在较多 2~4MB 大对象，显式提高 Region 大小至 8m/16m 避开 Humongous 陷阱（必须为 2 的幂）',
                '  -XX:G1HeapRegionSize=8m \\',
                '  # 预留空闲 Region 比例（默认 10%，高并发突发分配场景建议 15% 防止 To-space exhausted 疏散失败）',
                '  -XX:G1ReservePercent=15 \\',
                '  # 禁止固定 -Xmn！否则将摧毁 G1 根据 MaxGCPauseMillis 动态调整新生代大小的核心机制',
                '  # 触发并发标记的初始老年代占比（JDK 9+ 默认开启自适应 IHOP，此处仅作初始参考值）',
                '  -XX:InitiatingHeapOccupancyPercent=45 \\',
                '  # 显式 System.gc() 走并发周期，防止 DirectByteBuffer 引发串行 Full GC',
                '  -XX:+ExplicitGCInvokesConcurrent \\',
                '  # JDK 9+ 统一 GC 日志（滚动保存 10 个文件，每个 50MB，含精确停顿原因、晋升年龄与大对象信息）',
                '  -Xlog:gc*,gc+age=trace,gc+humongous=debug,safepoint:file=/data/logs/gc.log:time,uptime,level,tags:filecount=10,filesize=50m \\',
                '  -jar core-order-service.jar'
              ].join('\n')
            },
            {
              type: 'lab-link',
              labId: 'jvm-gc',
              title: '打开交互实验室：JVM 分代内存与 GC 回收模拟器',
              desc: '亲手分配短命/长命/大对象，观察 Minor GC 晋升与 Full GC 日志'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、分代 ZGC（Generational ZGC）：百 GB 堆的亚毫秒级革命',
          blocks: [
            {
              type: 'text',
              content: '尽管 G1 表现卓越，但它在超低延迟（P999 < 10ms）与超大堆（32GB ~ 数百 GB）场景下存在一道难以逾越的架构天花板：**G1 的对象拷贝转移（Evacuation）阶段必须在 STW 暂停全部业务线程的情况下完成**。一旦存活对象量增大，或跨区引用密集导致 RSet 臃肿（极端情况 RSet 本身就会吃掉 10%~20% 的额外堆外内存），G1 的单次 Mixed GC 停顿很容易从几十毫秒恶化至数百毫秒。\n\nOpenJDK 团队打造的 **ZGC（Z Garbage Collector）** 彻底改写了游戏规则：它在**并发标记、并发预备重分配、甚至最难的并发对象转移（Concurrent Relocation）全部阶段都实现了与业务线程并发执行**！ZGC 将 STW 停顿时间压制到了惊人的 **亚毫秒级（通常 0.05ms ~ 0.3ms，绝对上限 < 1ms）**，且**停顿时间与堆内存大小彻底无关**——无论你的堆是 4GB 还是 200GB，STW 几乎完全一致！\n\n支撑 ZGC 奇迹的两大底层核心黑科技是：**染色指针（Colored Pointers）**与**读屏障自愈（Load Barrier Self-Healing）**。'
            },
            {
              type: 'diagram',
              title: '图 7-3：分代 ZGC 染色指针、并发转移与读屏障自愈（Load Barrier Self-Healing）',
              content: [
                '  ============= 1. 染色指针原理（将 GC 元数据直接编码进 64 位对象引用指针本身）=============',
                '  传统 GC 把标记位存在对象头 Mark Word 里，读对象头需要解引用内存（极易 CPU Cache Miss）',
                '  ZGC 直接利用 64 位指针空闲位携带 GC 颜色状态（无需读对象头，仅需对寄存器里的指针做位检测！）：',
                '  ┌──────────────────┬─────────────────────────────────────────────────────────┐',
                '  │ 非分代 ZGC (旧)  │ 高位 42~45 bit 存放 [Finalizable|Remapped|Marked1|Marked0]│',
                '  │ 分代 ZGC (JDK21+)│ 高 46~48 bit 为对象偏移地址，低 16 bit 存分代/标记/重映射位 │',
                '  │                  │ (加载时通过右移指令瞬间解出真实地址，无需多虚拟地址映射!)  │',
                '  └──────────────────┴─────────────────────────────────────────────────────────┘',
                '',
                '  ============= 2. 并发转移（零 STW 搬家）+ 读屏障自愈（Self-Healing）流程 =============',
                '  背景：GC 并发把存活对象 Obj 从旧 Page(0x1000) 拷贝到了新 Page(0x9000)，并写入转发表',
                '        此时字段 parent.child 仍然存着带【坏颜色】的旧指针 0x1000，业务线程完全不暂停！',
                '',
                '  业务线程执行: Object ref = parent.child;  <── JIT 自动在堆读引用处插入轻量 Load Barrier',
                '                    │',
                '                    ▼',
                '       ┌───────────────────────────────────┐',
                '       │ 读屏障位测试：指针颜色是“好颜色”？  │  (99% 热路径仅 1 条 test 指令，零开销直通!)',
                '       └────────┬─────────────────┬────────┘',
                '             是 │                 │ 否 (命中“坏颜色”，进入慢路径)',
                '                ▼                 ▼',
                '          直接返回对象      1. 查转发表 Forwarding Table: 0x1000 -> 新地址 0x9000',
                '                           2. 若尚未转移，业务线程甚至“顺手帮 GC 搬家”(协作复制)',
                '                           3. 【自愈】用 CAS 把 parent.child 原地改写为带“好颜色”的 0x9000！',
                '                           4. 返回 0x9000 —— 从此之后所有线程再读 parent.child 全部直通！'
              ].join('\n')
            },
            {
              type: 'text',
              content: '**为什么 JDK 21（JEP 439）必须推出“分代 ZGC”，且 JDK 23（JEP 474）将其设为 ZGC 默认模式、JDK 24（JEP 490）直接移除非分代 ZGC？**\n\n早期的单代（非分代）ZGC 违背了软件工程最普适的**弱分代假说（绝大多数对象朝生夕死）**：无论新老对象一视同仁，每次并发回收都必须扫描全堆。在超高分配速率（如 2GB/s）下，非分代 ZGC 必须预留 2~3 倍的冗余堆空间与大量并发 GC CPU 线程，否则极易撞上 **Allocation Stall（分配停顿）**——业务线程被强行阻塞等待 GC 腾出新页。\n\n**分代 ZGC（Generational ZGC）** 引入了年轻代与老年代的独立并发收集，并新增了**双缓冲存储屏障（Store Barriers）**与高压缩位图记忆集（无需 G1 庞大昂贵的哈希 RSet），同时使用无多映射的压缩彩色指针编码。OpenJDK 官方基准测试（SPECjbb / Apache Cassandra）表明，相比非分代 ZGC，分代 ZGC 实现四大碾压级飞跃：\n1. **堆内存需求骤降高达 75%**（同等吞吐下不再需要极度挥霍内存）；\n2. **GC CPU 占用率直降 4 倍**（年轻代小而快，无需反复全堆扫描）；\n3. **Allocation Stall 风险近乎清零**；\n4. **依然稳守亚毫秒级（< 0.5ms）STW 停顿！**'
            },
            {
              type: 'code',
              lang: 'bash',
              title: 'JDK 21 / JDK 23-25 生产环境启用分代 ZGC 黄金调优模板',
              content: [
                '# 1. JDK 21 LTS 必须同时显式加上 -XX:+ZGenerational（JDK 23+ 默认即分代模式，JDK 24+ 该标志已废弃）',
                'java \\',
                '  -XX:+UseZGC \\',
                '  -XX:+ZGenerational \\',
                '  # 给 ZGC 留足 20%~30% 并发回收净空（例如稳态活跃数据 10GB，建议配 16g~20g）',
                '  -Xms16g -Xmx16g \\',
                '  # 弹性软堆上限（神级参数！）：ZGC 会尽力将堆维持在 12GB 以内以提前触发回收，',
                '  # 遇到突发流量尖峰时瞬间借用 12GB~16GB 缓冲带，彻底消灭 Allocation Stall！',
                '  -XX:SoftMaxHeapSize=12g \\',
                '  # 提高对流量尖峰分配速率的预测容忍度（默认 2.0，秒杀/突发业务可调至 4~5 让 ZGC 更早启动并发周期）',
                '  -XX:ZAllocationSpikeTolerance=4 \\',
                '  # 开启透明大页降低大堆场景下的 CPU TLB Cache Miss（需宿主机配合配置 HugePages）',
                '  # -XX:+UseLargePages \\',
                '  # 观测 ZGC 每次并发周期的精确停顿（单位通常为 0.080ms）与是否发生 Allocation Stall',
                '  -Xlog:gc*,gc+stats:file=/data/logs/zgc.log:time,uptime,level,tags:filecount=10,filesize=50m \\',
                '  -jar realtime-risk-engine.jar'
              ].join('\n')
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、工业级 GC 选型矩阵与生产实战问答',
          blocks: [
            {
              type: 'table',
              title: '表 7-2：三大现代垃圾收集器核心指标与企业架构选型横评',
              headers: ['对比维度', 'Parallel GC（吞吐优先）', 'G1 GC（均衡默认）', 'Generational ZGC（极致低延迟）'],
              rows: [
                ['默认 JDK 版本', 'JDK 8 默认', 'JDK 9 ~ JDK 21+ 默认', 'JDK 21 正式生产可用，JDK 23+ 默认分代'],
                ['典型 STW 停顿', '百毫秒 ~ 数秒（与堆大小成正比）', '20ms ~ 200ms（偶发 Humongous/Full GC 达秒级）', '**0.05ms ~ 0.5ms**（恒定亚毫秒，与堆大小解耦）'],
                ['吞吐量损耗', '最低（基准 100%，无并发屏障开销）', '中低（写屏障 + 并发细化，损耗约 5%~10%）', '中等（读/写屏障，分代版损耗已大幅收窄至 ~5%~12%）'],
                ['推荐堆规模', '中小堆（< 8GB）或离线批处理', '常规微服务（4GB ~ 32GB）', '中大堆延迟敏感系统（8GB ~ 16TB）'],
                ['额外堆外内存开销', '极低（仅卡表）', '较高（每个 Region 维护 RSet，可达堆的 5%~15%）', '低（分代位图记忆集精简，不再需要多映射翻倍虚拟内存）'],
                ['运维调优复杂度', '低', '中高（需避开 Humongous、过早晋升与固定 `-Xmn` 坑）', '**极低**（几乎“开箱即用”，主要只调 `-Xmx` 与 `SoftMaxHeapSize`）'],
                ['最佳适用场景', 'Spark/Flink 批计算、报表生成、离线 ETL', '常规 ERP/电商 CRUD 微服务、CPU 极度受限小容器（2C4G）', 'API 网关、实时搜索/广告竞价、量化风控、实时撮合、大内存缓存']
              ]
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 首席架构师 GC 演进与调优铁律',
              content: '1. **不要在低配小容器（如 2 核 2GB）里硬上 ZGC**：ZGC 依赖并发 GC 线程与业务线程抢占 CPU，如果容器只有 1~2 核，GC 并发线程与业务互相争抢反而不如 G1 甚至 Serial/Parallel 稳健；通常 **≥ 4 核、堆 ≥ 6GB** 且运行在 **JDK 21 LTS+** 是分代 ZGC 大显身手的黄金甜蜜点。\n2. **GC 调优的最高境界是“少造垃圾”**：任何收集器都治不了内存泄漏，也救不了每秒把 50MB Excel 一次性加载进内存的烂代码；先用 JFR 定位对象分配热点，再调 JVM 参数。'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '面试高频深挖：为什么 G1 调优中绝对禁止同时写死 `-Xmn`（固定新生代大小）？',
                  a: 'G1 的核心竞争力是根据 `-XX:MaxGCPauseMillis` 停顿目标，动态在 `-XX:G1NewSizePercent`（默认 5%）到 `-XX:G1MaxNewSizePercent`（默认 60%）之间伸缩年轻代 Region 数量。如果你手动设置了 `-Xmn` 或 `-XX:NewRatio`，等于把年轻代大小焊死了，G1 丧失了动态调控停顿时间的能力，`-XX:MaxGCPauseMillis` 机制直接形同虚设，极易在流量波动时引发停顿失控。'
                },
                {
                  q: '生产故障追问：上线 ZGC 后，日志中突然冒出 `Allocation Stall (biz-worker-12) 45.213ms` 是怎么回事？如何根治？',
                  a: '`Allocation Stall` 是 ZGC 世界的“轻度缺氧”告警——代表业务线程疯狂分配新对象的速度，瞬间超过了 ZGC 并发回收释放内存页的速度，导致空闲内存暂时见底，该业务线程不得不阻塞 45ms 等待 GC 归还页面。**排查与根治四步**：1) 首先检查是否升级到了 **JDK 21+ 分代 ZGC**（非分代 ZGC 极易发生 Stall）；2) 适当放大 `-Xmx`（保证至少留出 25%~30% 净空）；3) 配置 `-XX:SoftMaxHeapSize` 比 `-Xmx` 低 20% 充当弹性泄洪区；4) 调高 `-XX:ZAllocationSpikeTolerance`（如设为 4~5）或用 JFR 抓取 `ObjectAllocationOutsideTLAB` 优化突发大数组分配。'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'jvm-prod-troubleshooting',
      title: '8. 生产 OOM、CPU 100% 与容器化 JVM 排障手册',
      difficulty: '专家',
      readTime: '35 分钟',
      summary: '建立“先止血保现场、再分层定根因”的生产排障 SOP，全面攻克 CPU 100%、隐蔽内存泄漏、JFR 持续剖析与 K8s Exit Code 137 杀进程惨案。',
      tags: ['CPU 100%', 'Arthas', 'MAT', 'JFR', 'K8s OOMKilled', 'NMT'],
      books: ['《深入理解Java虚拟机 (第3版)》Ch.4', '《Java Performance (2nd Ed)》Ch.3, Ch.7, Ch.8'],
      enterpriseContext: '某支付清算集群在晚高峰突发两起 P0 故障：A 节点 CPU 瞬间飙至 100%，接口 RT 暴涨 20 倍；B 节点在毫无 `OutOfMemoryError` 日志的情况下被 Kubernetes 反复重启，Pod 状态赫然显示 `OOMKilled (Exit Code 137)`。一线值班工程师必须在 5 分钟内完成无损取证与精准破案。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、CPU 100% 极速排障双通道：Linux 原生三板斧 vs Arthas 火焰图',
          blocks: [
            {
              type: 'text',
              content: '线上突发 CPU 100% 时，**最忌讳的做法是不留现场直接重启**——重启只是把地雷往后推了几个小时。生产级应急 SOP 是：**先通过注册中心/Ingress 将故障实例优雅摘流（保留 1 台问题节点作取证现场），在 60 秒内完成线程快照或火焰图采集，随后再重启恢复集群容量**。\n\nJava 进程 CPU 100% 背后 95% 的真凶可以归为四大类：\n1. **业务线程死循环 / 算法热点**：如正则表达式灾难性回溯（ReDoS）、无限递归/自旋、并发读写非线程安全 `HashMap` 死链、超高频 JSON 序列化；\n2. **疯狂 GC 风暴**：堆内存几乎被泄漏对象塞满，但尚未完全耗尽触发 OOM，导致多个 `GC Thread#N` 持续以 100% CPU 做无效 Full GC/Mixed GC 徒劳挣扎；\n3. **锁竞争与上下文切换风暴**：`top` 中观察到 `sy`（内核态 CPU）异常飙高、`vmstat 1` 中 `cs`（Context Switch）破十万，通常是热点 `synchronized` / `ReentrantLock` 竞争导致大量线程频繁挂起唤醒；\n4. **JIT 编译风暴或外部死循环**：刚启动时 `C2 CompilerThread` 瞬间吃满 CPU（通常数十秒后回落），若持续不退则可能是 CodeCache 满溢触发反复编译/去优化。'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '通道一：零依赖 Linux 原生排障三板斧（任何受限生产环境均可用）',
              content: [
                '# Step 1: 锁定高 CPU 的 Java 进程 PID（或使用 jps -l）',
                'top -c',
                '',
                '# Step 2: 展开该进程内部所有线程，按 CPU 占用率降序找出最忙线程 TID（例如 TID=18510）',
                'top -Hp 18432',
                '',
                '# Step 3: 将十进制线程号 TID 转换为小写十六进制（jstack 中 nid 字段为 0x 开头小写十六进制）',
                'printf "%x\\n" 18510',
                '# 输出示例：484e',
                '',
                '# Step 4: 【关键技巧】每隔 3 秒连续抓取 3 份 jstack 快照，对比确认线程是真卡死还是瞬时路过！',
                'for i in 1 2 3; do jstack -l 18432 > /tmp/jstack_${i}.txt; sleep 3; done',
                '',
                '# Step 5: 精准抽取该问题线程的完整调用栈（若是 "GC Thread#0" 吃满 CPU，立即转用 jstat -gcutil 18432 1000 查 GC！）',
                'grep -A 35 "nid=0x484e" /tmp/jstack_1.txt'
              ].join('\n')
            },
            {
              type: 'code',
              lang: 'bash',
              title: '通道二：现代利器 Arthas 30 秒一击必杀（内置 async-profiler 火焰图）',
              content: [
                '# 启动并挂载目标 Java 进程（支持 K8s Pod 内一键执行）',
                'java -jar arthas-boot.jar 18432',
                '',
                '# 1. 全局实时仪表盘（一屏看完 CPU 线程榜、Heap/Metaspace 曲线、GC 次数与耗时）',
                'dashboard -i 2000',
                '',
                '# 2. 跳过繁琐的 printf 进制转换！直接按 3 秒采样周期列出最消耗 CPU 的前 3 个线程及完整堆栈',
                'thread -n 3 -i 3000',
                '',
                '# 3. 一键揪出死锁或导致几十个业务线程集体 BLOCKED 的“持锁元凶”',
                'thread -b',
                '',
                '# 4. 【终极武器】基于 async-profiler 采集 30 秒 CPU 火焰图（规避 JVM Safepoint Bias，损耗 < 2%，支持原生 C++ 栈）',
                'profiler start -e cpu -d 30 -f /tmp/cpu-flame.html',
                '# 也可以排查内存分配热点（谁在疯狂 new 对象引发 GC）或锁争用热点：',
                'profiler start -e alloc -d 30 -f /tmp/alloc-flame.html',
                'profiler start -e lock -d 30 -f /tmp/lock-flame.html'
              ].join('\n')
            },
            {
              type: 'callout',
              variant: 'tip',
              title: '💡 10 秒看懂火焰图（Flame Graph）的黄金口诀',
              content: '火焰图绝不是时间轴！记住两条看图铁律：\n1. **纵轴（Y 轴）看调用链路**：自底向上是父方法调用子方法，最顶端的火苗就是采样瞬间正在 CPU 上执行的函数；\n2. **横轴（X 轴）看采样占比**：横轴按函数名字母排序，**宽度越宽代表吃掉的 CPU 越多**。直接用眼睛扫视全图，找到顶部最宽的**“平顶山（Plateau）”**，点进去看代码，99% 就是 CPU 100% 的真凶！'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、OOM 全类型图谱与 Eclipse MAT 堆转储深度解剖',
          blocks: [
            {
              type: 'table',
              title: '表 8-1：生产环境 6 大 `OutOfMemoryError` 报错精准速查表',
              headers: ['OOM 错误信息', '触发根因', '高频业务诱因', '首选排障动作'],
              rows: [
                ['`Java heap space`', '堆内存耗尽，新对象无法分配', '内存泄漏（静态集合/ThreadLocal 未清理）、大查询未分页（全表 `SELECT *`）、堆配得太小', '保留 Heap Dump，使用 Eclipse MAT 分析 Dominator Tree'],
                ['`GC overhead limit exceeded`', '连续 98% 以上时间在做 GC 却仅回收不到 2% 堆空间', '堆濒临崩溃的“慢性死亡”前兆，本质同 `Java heap space`', '先查 GC 日志确认老年代回收后居高不下，再按 Heap Dump 破案'],
                ['`Metaspace`', '元空间触及 `-XX:MaxMetaspaceSize` 上限', 'Groovy/CGLIB 动态类无缓存生成、热部署 ClassLoader 泄漏、阈值设太小', '`jcmd <pid> VM.classloader_stats` + Arthas `classloader -l`'],
                ['`Direct buffer memory`', '堆外直接内存超出 `-XX:MaxDirectMemorySize`', 'Netty `ByteBuf` 漏调 `release()`、误配 `-XX:+DisableExplicitGC` 阻断 `Cleaner`', '开启 Netty `PARANOID` 泄漏探针 + `jcmd VM.native_memory`'],
                ['`unable to create native thread`', 'OS 拒绝为新线程分配内核线程或栈内存', '线程池无限创建（`Executors.newCachedThreadPool` 失控）、`ulimit -u`/`pid.max` 过低、`-Xss` 过大', '`jstack` 统计线程名分布 + 检查 `ulimit -u` 与 `vm.max_map_count`'],
                ['`Requested array size exceeds VM limit`', '试图分配超过 `Integer.MAX_VALUE - 2` 长度的数组', '解析损坏的二进制协议包长度字段（如读出负数或 20 亿长度直接 `new byte[len]`）', '检查报错栈顶协议解码器，增加报文最大长度上限校验']
              ]
            },
            {
              type: 'text',
              content: '面对堆内存泄漏，**堆转储文件（Heap Dump `.hprof`）** 是铁证如山的法医现场。生产启动参数必须标配 `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/data/dumps/`（确保写入独立挂载的持久化卷，否则 K8s Pod 重启后容器本地文件灰飞烟灭）。若需在线主动抓取，使用 `jcmd <pid> GC.heap_dump /data/dumps/heap.hprof`——**务必先摘流量！因为抓取数 GB 的 Heap Dump 会引发数秒到数十秒的完全 STW 停顿**。\n\n使用 **Eclipse MAT（Memory Analyzer Tool）** 分析大体积 Dump（如 8GB Dump 需在 `MemoryAnalyzer.ini` 中将 `-Xmx` 设为 10GB+，或用命令行 `ParseHeapDump.sh` 在大内存跳板机上预解析生成 HTML 报告）时，能否一击破案的核心在于彻底搞懂 **Shallow Heap（浅堆）** 与 **Retained Heap（深堆/保留堆）**：\n- **Shallow Heap（浅堆）**：对象**自身结构**占用的内存大小（对象头 + 基本字段 + 引用指针本身，不包含引用指向的目标对象）。一个装了 100 万条订单的 `HashMap` 对象，自身的 Shallow Heap 可能只有区区 48 字节！\n- **Retained Heap（深堆）**：如果**把该对象从 GC Roots 斩断并回收后，连带能够被 GC 一并释放掉的所有下游对象内存总和**（即支配树 Dominator Tree 中以该对象为根的整棵子树体积）。如果下游某个子对象同时还被外部其他强引用共享持有，它就**不会**被计入当前对象的 Retained Heap！'
            },
            {
              type: 'diagram',
              title: '图 8-1：对象引用图 vs 支配树（Dominator Tree）与 Shallow/Retained Heap 精确计算',
              content: [
                '       [原始对象引用图]                             [MAT 构造的支配树 Dominator Tree]',
                '          GC Root                                             GC Root',
                '          /     \\                                           /    |    \\',
                '         ▼       ▼                                         ▼     ▼     ▼',
                '       A(16B)   B(16B)                                   A(16B) C(100B) B(16B)',
                '        /  \\     /                                        │              │',
                '       ▼    ▼   ▼                                         ▼              ▼',
                '    D(50B)  C(100B)                                     D(50B)         E(30B)',
                '             \\  |',
                '              ▼ ▼',
                '            E(30B) (假设E仅被B指向)    * 关键洞察：C 同时被 A 和 B 两条路径引用，',
                '                                         删掉 A 并不能释放 C！故 C 直接挂在 GC Root 下。',
                '',
                '  ▶ 节点 A：Shallow Heap = 16B  | Retained Heap = 16B(A) + 50B(D) = 66B  (不含共享的 C!)',
                '  ▶ 节点 C：Shallow Heap = 100B | Retained Heap = 100B',
                '  ▶ 结论：MAT 查内存泄漏绝对不能按 Shallow Heap 排序（排第一的永远是 byte[]/char[]），',
                '          必须打开 Dominator Tree 按【Retained Heap】降序，一眼锁定“幕后大老板”！'
              ].join('\n')
            },
            {
              type: 'list',
              ordered: true,
              title: 'Eclipse MAT 堆泄漏四步法医破案 SOP',
              items: [
                '**直奔 Dominator Tree（支配树）**：按 `Retained Heap` 降序排列，若排名前三的对象占据了堆总容量的 50% 以上（例如某个无界 `ConcurrentHashMap`、未清理的 `ThreadLocalMap`、巨型 `ArrayList`），直接锁定嫌疑容器。',
                '**剔除弱引用追查 GC Root**：对可疑大对象右键选择 `Path to GC Roots` → **`exclude all phantom/weak/soft etc. references`**，剥离干扰噪声，只看真正的强引用链，一路追溯到静态字段、Spring 单例 Bean 或常驻线程名。',
                '**双点对比（Histogram Diff）定位慢泄漏**：对于缓慢上涨数天才 OOM 的隐蔽泄漏，间隔 2 小时抓取两份 Heap Dump，在 MAT 中打开 Histogram 对比两者的对象实例数与增量，增长最快的自定义类就是泄漏源。',
                '**OQL 精准取证业务现场**：当发现海量 `byte[]` 或 `String` 却看不出是谁塞进来的，用 MAT 的 OQL（如 `SELECT s.value FROM java.lang.String s WHERE s.value.@length > 100000`）或右键 `Inspect` 直接看到报错 URL、用户 ID、超长 SQL 报文内容，瞬间还原事故现场！'
              ]
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、JFR（Java Flight Recorder）生产级持续剖析',
          blocks: [
            {
              type: 'text',
              content: '线上最让人头疼的故障，不是持续崩溃，而是**“凌晨 3 点偶发 5 秒抖动、天亮排查时现场早已灰飞烟灭”**。传统的 VisualVM/YourKit 探针开销高达 20%~50%，根本不敢常驻生产。自 JDK 11 起彻底开源免费的 **JFR（Java Flight Recorder）** 是直接内嵌于 HotSpot C++ 引擎的事件记录黑匣子：\n- **极致低开销（< 1%）**：各线程先将事件写入无锁线程本地缓冲区，再批量刷入全局环形内存/磁盘缓冲，几乎不干扰业务吞吐；\n- **全景内核事件**：同时覆盖 CPU 热点采样（`ExecutionSample`）、TLAB 内/外对象分配热点（`ObjectAllocationInNewTLAB` / `ObjectAllocationOutsideTLAB`）、锁争用与阻塞时长（`JavaMonitorEnter` / `JavaMonitorWait`）、每一轮 GC 详细阶段耗时、Socket/File I/O 慢调用以及类加载事件；\n- **7×24 小时黑匣子模式**：像飞机黑匣子一样只保留最近 24 小时或 512MB 滚动数据，一旦监控报警或 RT 飙升，一条 `jcmd` 命令瞬间将过去半小时的完整案发现场落盘导出！'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '生产级 JFR 7×24 小时黑匣子配置与动态诊断命令集',
              content: [
                '# 1. 启动时常驻开启低损耗黑匣子录制（循环写入，最大占 512MB 磁盘或保留最近 24 小时，生产安全开销 < 1%）',
                'java \\',
                '  -XX:StartFlightRecording=name=prod-blackbox,disk=true,maxsize=512m,maxage=24h,settings=default \\',
                '  -XX:FlightRecorderOptions=repository=/data/jfr-repo \\',
                '  -jar payment-clearing-service.jar',
                '',
                '# 2. 线上突发抖动后，零停顿将过去 15 分钟的黑匣子录像瞬间落盘（供本地 JDK Mission Control 打开分析）',
                'jcmd <pid> JFR.dump name=prod-blackbox begin=-15m filename=/data/dumps/incident_15m.jfr',
                '',
                '# 3. 若未提前常驻，也可运行期动态开启 60 秒 profile 高精度剖析（含更细粒度的锁与对象分配采样）',
                'jcmd <pid> JFR.start name=adhoc-prof settings=profile duration=60s filename=/data/dumps/adhoc_60s.jfr',
                '',
                '# 4. 无需图形界面！在 Linux 终端直接用 JDK 内置 jfr CLI 快速统计热点事件（JDK 17+ 体验极佳）',
                'jfr summary /data/dumps/adhoc_60s.jfr',
                '# 查看最耗时的锁争用事件与持锁线程：',
                'jfr print --events jdk.JavaMonitorEnter --stack-depth 10 /data/dumps/adhoc_60s.jfr | head -n 60',
                '# 揪出绕过 TLAB 直接分配的大对象代码行（专治 G1 Humongous 与 Young GC 飙升）：',
                'jfr print --events jdk.ObjectAllocationOutsideTLAB /data/dumps/adhoc_60s.jfr | head -n 60'
              ].join('\n')
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 企业实战视角：JFR Event Streaming 驱动自动化故障自愈',
              content: '从 JDK 14（JEP 349）起，JFR 支持 **Event Streaming API**（`RecordingStream`），允许应用或 Sidecar Agent 在 JVM 进程内部毫秒级订阅自身事件流。许多头部大厂已将其接入可观测平台：当 `jdk.GarbageCollection` 单次停顿 > 500ms 或 `jdk.CPULoad` 连续 10 秒 > 90% 时，自动触发 `JFR.dump` 并将 `.jfr` 录像上传至对象存储并推送钉钉/飞书告警链接，彻底告别“复现不了现场”的窘境。'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、容器化（Docker / K8s）JVM 内存黑洞与 Exit Code 137 彻底根治',
          blocks: [
            {
              type: 'text',
              content: '在云原生 Kubernetes 生产环境中，最令 Java 工程师崩溃的灵异事件莫过于：**Pod `limits.memory` 配了 `4Gi`，JVM 只配了 `-Xmx3584m`（3.5GB），监控里堆使用率明明还不到 80%，容器却毫无征兆地直接崩溃重启，应用日志干净得像什么都没发生，`kubectl describe pod` 冰冷地写着 `Reason: OOMKilled, Exit Code: 137`**！\n\n为什么会出现 Exit Code `137` 且没有任何 Heap Dump？\n- **`137 = 128 + 9 (SIGKILL)`**：当容器内所有进程的实际常驻内存（RSS + 不可回收内核缓存）撞穿 Linux cgroup 的内存红线（cgroup v1 的 `memory.limit_in_bytes` / cgroup v2 的 `memory.max`）时，Linux 内核的 **OOM Killer** 会毫不留情地向容器内占用内存最多的 Java 进程发送不可捕获、不可忽略的 `SIGKILL (9)` 信号直接物理抹杀！JVM 根本来不及跑 `-XX:+HeapDumpOnOutOfMemoryError`，也打不出任何 `OutOfMemoryError`！\n- **罪魁祸首是对 JVM 真实内存账单的严重低估**：`Java 进程真实 RSS = Heap (-Xmx) + Metaspace + CodeCache (240MB) + 线程栈 (线程数 × -Xss) + DirectByteBuffer + GC 内部数据结构 (G1 RSet 可占 Heap 10%!) + Symbol/StringTable + JNI/glibc 内存碎片`。在一个 4GB 的 Pod 里配 `-Xmx3.5g`，光是 Metaspace(256M) + CodeCache(240M) + 400个线程栈(400×1MB=400MB!) + G1 RSet(200M) 就已经高达 **1.1GB**，总内存 `3.5 + 1.1 = 4.6GB > 4GB`，必死无疑！'
            },
            {
              type: 'diagram',
              title: '图 8-2：4GiB K8s Pod 的真实内存精算账单（为什么 `-Xmx` 绝不能超过 70%~75%）',
              content: [
                '  K8s Pod limits.memory = 4096 MiB (4 GiB)  <══════ Linux cgroup 强杀红线 (Exit Code 137)',
                '  ┌───────────────────────────────────────────────────────────────────────────────────┐',
                '  │ 安全缓冲带 + OS Page Cache + glibc 碎片预留 (~300 MiB)                             │',
                '  ├───────────────────────────────────────────────────────────────────────────────────┤',
                '  │ DirectByteBuffer (-XX:MaxDirectMemorySize=256m)  |  GC RSet/CardTable (~180 MiB)  │',
                '  ├───────────────────────────────────────────────────────────────────────────────────┤',
                '  │ 线程栈: 300 线程 × -Xss512k (~150 MiB)           |  CodeCache (240 MiB 上限)       │',
                '  ├───────────────────────────────────────────────────────────────────────────────────┤',
                '  │ Metaspace (-XX:MaxMetaspaceSize=320m)            |  JVM Symbol/Internal (~80 MiB) │',
                '  ├═══════════════════════════════════════════════════════════════════════════════════┤',
                '  │                                                                                   │',
                '  │          Java Heap (-XX:MaxRAMPercentage=65.0 ~ 70.0 -> ~2660~2860 MiB)           │',
                '  │                  (绝不硬编码 -Xmx，随 K8s limits 规格弹性缩放！)                    │',
                '  │                                                                                   │',
                '  └───────────────────────────────────────────────────────────────────────────────────┘'
              ].join('\n')
            },
            {
              type: 'text',
              content: '除了内存杀手，容器化 JVM 还有两大隐藏极深的生产暗坑：\n1. **老版本 JDK 无法识别 cgroup v2**：Modern Linux（Ubuntu 22.04+、Amazon Linux 2023、K8s 1.25+）已全面切换至 **cgroup v2**。虽然 JDK 8u191+ 和 JDK 11+ 默认开启了 `-XX:+UseContainerSupport`，但只有 **JDK 15+、JDK 11.0.16+、JDK 8u372+** 才真正完整支持 cgroup v2！如果在 cgroup v2 节点上运行老旧 JDK 11.0.10，JVM 会误把 128GB 宿主机内存当成容器内存，瞬间把自己配爆触发 137！\n2. **K8s CPU Limits 引发的 CFS Quota Throttling（CPU 限流雪崩）**：在 K8s 中设置 `resources.limits.cpu: "2"` 后，Linux CFS 调度器会在每 100ms 周期内给容器配额 200ms CPU 时间。一旦业务高峰或 G1 多线程 STW 瞬间用满这 200ms（比如 4 个并行 GC 线程仅跑 50ms 就耗尽配额），内核会在接下来的 50ms 内**强行冻结整个容器内所有线程**（`cpu.stat` 中 `nr_throttled` 暴增），原本 15ms 的 Young GC 会被生生拉长到 150ms+！**生产对策**：① 通过 `java -XshowSettings:system -version` 核实 JVM 识别到的核数与内存；② 合理设置 `-XX:ActiveProcessorCount` 防止 GC/ForkJoin/Netty 线程数过度膨胀；③ 核心低延迟服务慎重评估是否取消过严的 CPU Limit（仅设 `requests.cpu` 保障下限并配合集群级超卖控制）或调高配额。'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '云原生 K8s 生产级 JVM 启动模板 + NMT 查账排障实战',
              content: [
                '# ==================== 1. K8s 生产 Dockerfile / Entrypoint 黄金参数模板 ====================',
                '# 配合 K8s env: MALLOC_ARENA_MAX=2 抑制 glibc 多线程内存碎片',
                'exec java \\',
                '  -XX:+UseContainerSupport \\',
                '  # 按容器 cgroup 内存上限百分比弹性分配堆（常规服务 65~75%；Netty/Flink 重堆外服务 50~60%）',
                '  -XX:InitialRAMPercentage=70.0 \\',
                '  -XX:MaxRAMPercentage=70.0 \\',
                '  # 严守所有非堆内存天花板，杜绝黑洞膨胀',
                '  -XX:MetaspaceSize=256m -XX:MaxMetaspaceSize=384m \\',
                '  -XX:MaxDirectMemorySize=256m \\',
                '  -Xss512k \\',
                '  # 开启 NMT 汇总跟踪（仅 ~5% 极小追踪开销，让容器内存黑洞彻底透明！）',
                '  -XX:NativeMemoryTracking=summary \\',
                '  # OOM 自动保存现场至持久化 PVC 卷，同时打印致命错误日志',
                '  -XX:+HeapDumpOnOutOfMemoryError \\',
                '  -XX:HeapDumpPath=/data/dumps/oom_heap.hprof \\',
                '  -XX:ErrorFile=/data/logs/hs_err_pid%p.log \\',
                '  -XX:+ExitOnOutOfMemoryError \\',
                '  -jar /app/app.jar',
                '',
                '# ==================== 2. 容器内验证 cgroup 识别与 NMT 实时查账 ====================',
                '# 验证 JVM 是否准确读取了 K8s cgroup v1/v2 的 CPU 与内存上限（切忌读成宿主机值！）',
                'java -XshowSettings:system -version',
                '',
                '# 查看进程当前各块原生内存明细（Heap / Class / Thread / Code / GC / Internal / Other）',
                'jcmd 1 VM.native_memory summary scale=MB',
                '',
                '# 建立基线并在 30 分钟后做 diff，精准揪出导致容器 RSS 上涨的真正元凶',
                'jcmd 1 VM.native_memory baseline',
                'jcmd 1 VM.native_memory summary.diff scale=MB',
                '',
                '# 在宿主机或告警平台排查 OOMKilled 铁证（确认是否真为内核 cgroup 强杀）',
                'kubectl describe pod <pod-name> | grep -E "State|Reason|Exit Code"',
                'dmesg -T | grep -i -E "killed process|oom-killer"'
              ].join('\n')
            },
            {
              type: 'qa',
              items: [
                {
                  q: '排障经典迷思：`jstack` 里看到有 100 个线程处于 `RUNNABLE` 状态，但监控显示 CPU 使用率只有 5%，这是怎么回事？',
                  a: '这是 JVM 线程状态与操作系统内核线程状态的语义差异导致的！在 JVM 的 `Thread.State` 枚举中并没有独立的 `IO_BLOCKED` 状态——当 Java 线程阻塞在同步网络读（`sun.nio.ch.Net.poll`、`SocketInputStream.socketRead0`）或磁盘读写系统调用上时，操作系统已将其挂起休眠（几乎不耗 CPU），但 JVM 层面仍将其统一标记为 **`RUNNABLE`**！因此排查 CPU 100% 必须结合 `top -Hp` / `thread -n 3` 看实际 CPU 耗时，排查慢接口则要看 `RUNNABLE` 线程是否集体卡在某个下游 RPC/DB 的 Socket 读取上。'
                },
                {
                  q: '云原生灵魂拷问：生产容器为了安全与体积使用了极简 JRE / Distroless 镜像，里面连 `jstack`、`jcmd`、`bash` 都没有，故障了怎么排查？',
                  a: '现代 Kubernetes（1.25+ 正式稳定）提供了杀手级特性——**临时调试容器（Ephemeral Containers）**！无需修改镜像或重启故障 Pod，直接执行 `kubectl debug -it <fault-pod> --image=eclipse-temurin:21-jdk --target=<app-container>`，K8s 会向目标 Pod 注入一个共享同一 **PID 命名空间** 的临时 JDK 调试容器，你在里面可以直接对故障 Java 进程运行 `jcmd`、`jstack`、`jfr` 甚至挂载 Arthas，完事后安全退出不留痕迹！'
                },
                {
                  q: '终极排障追问：开启了 `-XX:NativeMemoryTracking=summary`，看到 `Total: committed=2800MB`，但 Pod 在 4096MB 时还是被 OOMKilled 了，消失的 1.2GB 内存去哪了？',
                  a: 'NMT 只能统计**通过 JVM 内部内存管理接口申请的内存**，有三大盲区不在 NMT 账本里：1) **第三方 JNI 原生库直接调 `malloc`**（如 RocksDB Block Cache、OpenCV、老版本未关闭的 `ZipInputStream/Deflater`）；2) **glibc `malloc` 多线程 Arena 内存碎片**（默认最多创建 `8 × 核数` 个 64MB Arena，释放后的碎片不急于归还 OS，可通过设置 `MALLOC_ARENA_MAX=2` 或切换 `jemalloc` 立竿见影下降数百 MB）；3) **大量 `mmap` 映射文件页 / 未落盘 Page Cache**。排查手段：`cat /proc/1/smaps_rollup`、`pmap -x 1 | sort -k3 -n | tail -n 20` 配合 `jemalloc` 剖析。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  exercises: [
    // ==================== Chapter 5: jvm-classloading (ex-m2-01 ~ ex-m2-04) ====================
    {
      id: 'ex-m2-01',
      chapterId: 'jvm-classloading',
      type: 'single',
      difficulty: '中级',
      tags: ['类初始化', '被动引用', 'ConstantValue'],
      source: '《深入理解Java虚拟机 (第3版)》Ch.7',
      question: '阅读以下 Java 代码，运行 `Main.main()` 后控制台的精确输出顺序是什么？',
      code: [
        'class Parent {',
        '    static { System.out.print("P-Init "); }',
        '    public static int VALUE = 100;',
        '    public static final String TAG = "V1";',
        '}',
        'class Child extends Parent {',
        '    static { System.out.print("C-Init "); }',
        '}',
        'public class Main {',
        '    public static void main(String[] args) {',
        '        Child[] arr = new Child[3];',
        '        System.out.print(Child.TAG + " ");',
        '        System.out.print(Child.VALUE);',
        '    }',
        '}'
      ].join('\n'),
      codeLang: 'java',
      options: [
        'P-Init C-Init V1 100',
        'V1 P-Init 100',
        'P-Init V1 100',
        'V1 P-Init C-Init 100'
      ],
      answer: 1,
      hint: '逐行分析哪一句是被动引用，哪一句才是真正触发父类 `<clinit>()` 的主动引用。',
      explanation: '1) `Child[] arr = new Child[3];` 属于通过数组定义引用类（字节码 `anewarray`），属于被动引用，既不触发 `Child` 也不触发 `Parent` 初始化；2) `Child.TAG` 是 `static final` 编译期字符串字面量，在编译阶段已通过常量传播直接内联进 `Main` 类的常量池，运行期直接打印 `V1 `，不触发任何类初始化；3) `Child.VALUE` 是通过子类访问父类的非编译期常量静态字段，属于子类的被动引用、父类的主动引用，因此**仅触发 `Parent` 初始化**打印 `P-Init `，再输出 `100`，全程 `Child` 的 `<clinit>()` 不会执行。最终输出为 `V1 P-Init 100`。'
    },
    {
      id: 'ex-m2-02',
      chapterId: 'jvm-classloading',
      type: 'multi',
      difficulty: '高级',
      tags: ['双亲委派', 'TCCL', 'Tomcat', 'ClassLoader'],
      source: '《深入理解Java虚拟机 (第3版)》Ch.7 + 企业中间件实战',
      question: '关于 JVM 双亲委派模型及企业级“打破双亲委派”机制，以下说法**正确**的有哪几项？',
      options: [
        '如果自定义 `ClassLoader` 希望严格遵守双亲委派模型，只需重写 `findClass()` 方法，而不要覆盖 `loadClass()` 中的委派流程',
        'JDBC `DriverManager` 由上层加载器加载却要实例化位于 `classpath` 的 MySQL 驱动，其底层借助 `Thread.currentThread().getContextClassLoader()`（TCCL）实现逆向委派',
        'Tomcat 的 `WebappClassLoader` 为了隔离不同 WAR 包的同名依赖，会跳过 `BootstrapClassLoader` 直接优先加载 `java.lang.*` 与 `/WEB-INF/lib` 下的所有类',
        '两个完全相同的 `.class` 字节码文件，如果被两个不同的 `ClassLoader` 实例分别加载，JVM 认为它们是两个不同的类，强转将抛出 `ClassCastException`'
      ],
      answer: [0, 1, 3],
      hint: '特别注意选项 C：Tomcat 打破双亲委派时，对 `java.*` 等核心 JDK 类是如何保证沙箱安全的？',
      explanation: 'A 正确：`ClassLoader.loadClass()` 模板方法已封装好双亲委派逻辑，遵守模型时只需重写 `findClass()` 读取字节流并调用 `defineClass()`；B 正确：SPI 机制通过 TCCL 解决上层核心类无法加载下层厂商实现类的困境；C **错误**：Tomcat 的 `WebappClassLoader` 虽然默认 `delegate=false`（优先自行加载 `/WEB-INF/classes` 与 `/WEB-INF/lib`），但在此之前**一定会先委派给核心类加载器加载标准 JDK 类（防止覆盖 `java.*`）**，并且 `ClassLoader.preDefineClass` 也不允许自定义加载器定义 `java.` 包下的类；D 正确：类的唯一性由“类加载器实例 + 全限定名”共同决定。'
    },
    {
      id: 'ex-m2-03',
      chapterId: 'jvm-classloading',
      type: 'code',
      difficulty: '高级',
      tags: ['自定义类加载器', 'defineClass', 'findClass'],
      source: '企业插件化热加载实战',
      question: '下面是一段遵守双亲委派模型的加密字节码插件类加载器 `EncryptedPluginClassLoader`。请补全 `findClass()` 中的核心一行代码，将解密后的字节数组 `decryptedBytes` 转换为 JVM 中的 `Class<?>` 对象并返回。',
      code: [
        'public class EncryptedPluginClassLoader extends ClassLoader {',
        '    private final Path pluginDir;',
        '',
        '    public EncryptedPluginClassLoader(Path pluginDir, ClassLoader parent) {',
        '        super(parent);',
        '        this.pluginDir = pluginDir;',
        '    }',
        '',
        '    @Override',
        '    protected Class<?> findClass(String name) throws ClassNotFoundException {',
        '        try {',
        '            byte[] encrypted = Files.readAllBytes(resolvePath(pluginDir, name));',
        '            byte[] decryptedBytes = decrypt(encrypted);',
        '            // TODO: 将 decryptedBytes 字节数组定义为 Class 对象并返回',
        '            ________',
        '        } catch (IOException e) {',
        '            throw new ClassNotFoundException("Load failed: " + name, e);',
        '        }',
        '    }',
        '}'
      ].join('\n'),
      codeLang: 'java',
      placeholder: 'return defineClass(...);',
      acceptedAnswers: [
        'return defineClass(name, decryptedBytes, 0, decryptedBytes.length);',
        'return this.defineClass(name, decryptedBytes, 0, decryptedBytes.length);',
        'return super.defineClass(name, decryptedBytes, 0, decryptedBytes.length);',
        'return defineClass(name, decryptedBytes, 0, decryptedBytes.length)'
      ],
      solutionCode: 'return defineClass(name, decryptedBytes, 0, decryptedBytes.length);',
      hint: '`java.lang.ClassLoader` 提供了受保护的 `final` 方法将字节流（指定偏移量与长度）真正解析为方法区元数据与堆内 `Class` 对象。',
      explanation: '在 `findClass(String name)` 中读取并解密字节数组后，必须调用父类 `ClassLoader` 提供的 `protected final Class<?> defineClass(String name, byte[] b, int off, int len)` 方法（其底层调用原生 `defineClass1` 完成字节码验证并在 Metaspace 创建 `InstanceKlass` 与堆内 `Class` 对象）。由于 `defineClass` 被声明为 `final`，子类无法篡改核心安全校验（如禁止定义 `java.` 包名）。'
    },
    {
      id: 'ex-m2-04',
      chapterId: 'jvm-classloading',
      type: 'scenario',
      difficulty: '专家',
      tags: ['Metaspace OOM', 'GroovyClassLoader', '类卸载'],
      source: '金融风控规则引擎线上故障复盘',
      question: '某风控中台使用 Groovy 动态执行风控表达式，压测 2 小时后频繁抛出 `java.lang.OutOfMemoryError: Metaspace`，堆使用率不到 35%，`jcmd <pid> VM.classloader_stats` 显示存在数万个动态脚本类。请勾选所有**科学有效**的定位与根治措施：',
      checklist: [
        { text: '对脚本内容做 MD5/SHA-256 哈希并引入有界缓存（如 Caffeine 缓存编译后的 `Class`/脚本实例），避免相同规则每次请求重复调用 `parseClass()` 生成新类', isKey: true },
        { text: '显式配置 `-XX:MetaspaceSize=256m -XX:MaxMetaspaceSize=512m` 防止元空间无限扩张引发容器 OOMKilled，并排查是否因公共缓存/TCCL 强引用了旧 `GroovyClassLoader` 导致类无法卸载', isKey: true },
        { text: '使用 `jcmd <pid> VM.metaspace show-loaders` 与 Arthas `classloader -l` 确认持续膨胀的具体 ClassLoader 类型与加载类来源', isKey: true },
        { text: '将 `-Xmx` 从 4GB 调大至 8GB，因为 Metaspace 位于 Java 堆老年代中，扩大堆上限即可彻底避免 Metaspace OOM', isKey: false },
        { text: '在启动参数中添加 `-XX:+DisableExplicitGC` 阻止 Metaspace 触发 Full GC，从而彻底消除元空间溢出报错', isKey: false }
      ],
      hint: '牢记两点：JDK 8+ Metaspace 在本地内存而非 Java 堆中；类卸载必须依赖 GC（并发标记或 Full GC）且无外部强引用。',
      explanation: 'Metaspace 位于本地内存，调大 `-Xmx` 不仅无法缓解 Metaspace OOM，反而会挤压容器内留给 Metaspace 的本地内存导致提前 OOMKilled！同样，`-XX:+DisableExplicitGC` 不会阻止 `Metadata GC Threshold` 触发回收，且错误禁用显式 GC 还会破坏堆外内存回收。真正治本之道是：① 按脚本指纹缓存编译结果杜绝无限动态建类；② 确保需淘汰的动态脚本由可回收的独立 `ClassLoader` 加载且无外部缓存/TCCL 强引用，满足类卸载三条件；③ 用 `jcmd`/`Arthas` 定位来源并显式设定 Metaspace 上下限。'
    },

    // ==================== Chapter 6: jvm-memory-allocation (ex-m2-05 ~ ex-m2-08) ====================
    {
      id: 'ex-m2-05',
      chapterId: 'jvm-memory-allocation',
      type: 'single',
      difficulty: '中级',
      tags: ['CompressedOops', '对象布局', '32GB悬崖'],
      source: '《Java Performance (2nd Ed)》Ch.5 + 生产大堆调优',
      question: '某核心缓存服务原本配置 `-Xms30g -Xmx30g`，为了应对大促流量，运维将堆内存小幅扩容至 `-Xms33g -Xmx33g`，结果上线后监控诡异地发现：**堆里实际能容纳的缓存对象数量不升反降，且 Young GC 频率反而升高了**。最根本的底层原因是什么？',
      options: [
        '超过 32GB 后 JVM 会自动将 G1 GC 切换为 Parallel GC，导致碎片率上升',
        '超过 32GB 寻址上限后，HotSpot 自动关闭了指针压缩（`-XX:+UseCompressedOops`），所有对象引用从 4 字节膨胀为 8 字节，吞噬了远超 3GB 的额外空间',
        '超过 32GB 后 JVM 强制关闭 TLAB，导致所有对象直接分配在老年代',
        '超过 32GB 后对象对齐填充自动从 8 字节升级为 64 字节，造成大量 Padding 浪费'
      ],
      answer: 1,
      hint: '回忆 32 位压缩指针借助 8 字节对象对齐（左移 3 位）的最大寻址空间是多少？',
      explanation: 'HotSpot 对象默认按 8 字节对齐，地址最低 3 位恒为 0，因此 32 位压缩指针左移 3 位最大可寻址 `2³² × 8 = 32GB` 堆内存。当 `-Xmx` 超过 32GB（准确临界点略小于 32GB，因需考虑零基址偏移）时，HotSpot 会自动关闭 `-XX:+UseCompressedOops`，堆内每一个对象引用指针以及对象头中部分开销都会从 4B 暴涨至 8B，整体内存占用骤增约 20%~35%！因此 33GB 堆的有效对象容量甚至不如 30GB，CPU Cache 命中率也会同步下降。'
    },
    {
      id: 'ex-m2-06',
      chapterId: 'jvm-memory-allocation',
      type: 'multi',
      difficulty: '高级',
      tags: ['逃逸分析', '标量替换', 'DirectByteBuffer', 'DisableExplicitGC'],
      source: '《深入理解Java虚拟机 (第3版)》Ch.2, Ch.11',
      question: '关于 HotSpot 内存分配优化与堆外内存管理，以下叙述**正确**的有哪几项？',
      options: [
        'HotSpot C2 编译器基于逃逸分析实现的核心零分配技术是**标量替换（`-XX:+EliminateAllocations`）**——将未逃逸对象拆散为基本类型变量直接存入寄存器或栈帧，而非在栈上分配完整对象头',
        '在默认情况下，若未显式设置 `-XX:MaxDirectMemorySize`，HotSpot 允许分配的 `DirectByteBuffer` 堆外内存上限默认与 `-Xmx`（最大堆大小）相等',
        '在大量使用 NIO/Netty 的服务中，添加 `-XX:+DisableExplicitGC` 可能阻止 `Bits.reserveMemory()` 触发 GC 清理老年代中的 `DirectByteBuffer` 壳对象，从而诱发 `Direct buffer memory` OOM',
        '在 Survivor 空间中，只有单个对象年龄达到 `-XX:MaxTenuringThreshold`（默认 15）时才可能晋升老年代，Survivor 空间占比不会影响对象提前晋升'
      ],
      answer: [0, 1, 2],
      hint: '仔细检查选项 D：忘记“动态对象年龄判定（`-XX:TargetSurvivorRatio`）”规则了吗？',
      explanation: 'A 正确：HotSpot 真正实现的是标量替换而非传统栈上分配；B 正确：`VM.maxDirectMemory()` 未显式指定时默认取 `Runtime.getRuntime().maxMemory()`（近似 `-Xmx`）；C 正确：应使用 `-XX:+ExplicitGCInvokesConcurrent` 替代 `-XX:+DisableExplicitGC`；D **错误**：HotSpot 存在**动态对象年龄判定**机制——只要 Survivor 中年龄从 1 到 N 的对象总大小累计超过 Survivor 空间的 50%（`-XX:TargetSurvivorRatio`），年龄 ≥ N 的对象就会全部提前晋升老年代，Survivor 过小极易触发过早晋升！'
    },
    {
      id: 'ex-m2-07',
      chapterId: 'jvm-memory-allocation',
      type: 'code',
      difficulty: '高级',
      tags: ['Netty', 'PooledByteBufAllocator', '堆外内存泄漏'],
      source: '高并发 IM 网关 Netty 生产泄漏复盘',
      question: '下面的 Netty 业务处理器继承自 `ChannelInboundHandlerAdapter`（而非自动释放的 `SimpleChannelInboundHandler`），上线后导致容器堆外内存每小时泄漏数百 MB，且日志出现 `LEAK: ByteBuf.release() was not called before it\'s garbage-collected`。请补全 `finally` 块中的一行关键代码，彻底修复 `ByteBuf` 引用计数泄漏。',
      code: [
        'public class PacketDecodeHandler extends ChannelInboundHandlerAdapter {',
        '    @Override',
        '    public void channelRead(ChannelHandlerContext ctx, Object msg) {',
        '        ByteBuf buf = (ByteBuf) msg;',
        '        try {',
        '            int packetType = buf.readInt();',
        '            byte[] payload = new byte[buf.readableBytes()];',
        '            buf.readBytes(payload);',
        '            dispatchBizPacket(packetType, payload);',
        '        } finally {',
        '            // TODO: 当前 Handler 消费完 ByteBuf 且不再向后透传，释放堆外内存引用计数',
        '            ________',
        '        }',
        '    }',
        '}'
      ].join('\n'),
      codeLang: 'java',
      placeholder: 'ReferenceCountUtil.release(buf);',
      acceptedAnswers: [
        'ReferenceCountUtil.release(buf);',
        'ReferenceCountUtil.release(msg);',
        'buf.release();',
        '((ByteBuf) msg).release();',
        'ReferenceCountUtil.safeRelease(buf);',
        'ReferenceCountUtil.safeRelease(msg);',
        'buf.release()'
      ],
      solutionCode: 'ReferenceCountUtil.release(buf);',
      hint: 'Netty 池化堆外 `ByteBuf` 基于 `ReferenceCounted` 引用计数归还内存池，消费终点必须显式调用 `release()` 或 `ReferenceCountUtil.release(...)`。',
      explanation: 'Netty 默认使用 `PooledByteBufAllocator` 池化堆外内存，采用引用计数而非等待 GC `Cleaner` 回收。当一个 `ChannelInboundHandlerAdapter` 消费了入站 `ByteBuf` 且不再通过 `ctx.fireChannelRead(msg)` 向下游传递时，**必须在 `finally` 块中调用 `ReferenceCountUtil.release(buf)`（或 `buf.release()`）**将引用计数减至 0 归还给 `PoolChunk` / `PoolThreadCache`，否则即使发生业务异常也会导致严重的堆外内存泄漏。'
    },
    {
      id: 'ex-m2-08',
      chapterId: 'jvm-memory-allocation',
      type: 'scenario',
      difficulty: '专家',
      tags: ['堆外内存排查', 'NMT', 'jemalloc', 'Netty'],
      source: 'IM 网关堆外内存持续上涨排障实战',
      question: '某 Netty 网关在生产运行 12 小时后，Java 堆监控极其稳定（仅占 35%），但宿主机 `top` 显示该进程 `RES` 内存持续线性上涨，最终偶发 `Direct buffer memory` OOM 或被 OOMKilled。请勾选所有**专业且有效**的排查与治理动作：',
      checklist: [
        { text: '在灰度节点开启 `-Dio.netty.leakDetection.level=PARANOID`（或 `ADVANCED`），精准捕获漏调 `ByteBuf.release()` 的分配调用栈', isKey: true },
        { text: '开启 `-XX:NativeMemoryTracking=detail` 并使用 `jcmd <pid> VM.native_memory baseline` 与 `detail.diff`，确认增长来源是 `Internal/Other`、`Thread` 还是非 NMT 统计的 JNI/glibc', isKey: true },
        { text: '检查启动参数中是否误配了 `-XX:+DisableExplicitGC`；若存在则替换为 `-XX:+ExplicitGCInvokesConcurrent`，同时显式限定 `-XX:MaxDirectMemorySize`', isKey: true },
        { text: '如果 NMT Total Committed 保持平稳但进程 RSS 依然飙升，尝试配置 `export MALLOC_ARENA_MAX=2` 或切换 `jemalloc` 并用 `jeprof` 生成堆外内存火焰图', isKey: true },
        { text: '立即抓取一份全量 Heap Dump 并在 Eclipse MAT 中只按 `Shallow Heap` 排序，就能直接看到几 GB 的 `DirectByteBuffer` 真实堆外字节占用', isKey: false }
      ],
      hint: 'Heap Dump 中记录的只是堆内几十字节的 `DirectByteBuffer` 壳对象，并不包含实际堆外物理内存数据。',
      explanation: '前 4 项构成了排查堆外/本地内存泄漏的完整工业级闭环：Netty 探针揪业务 `release()` 泄漏、NMT 区分 JVM 内部各本地分区、剔除危险的 `-XX:+DisableExplicitGC`、以及用 `MALLOC_ARENA_MAX`/`jemalloc` 解决 NMT 盲区（glibc 碎片与 JNI 泄漏）。第 5 项错误：Heap Dump 不会包含堆外内存数据，即便看 `DirectByteBuffer` 壳对象，单个对象 Shallow Heap 也只有几十字节，按 Shallow Heap 排序完全看不出几 GB 的堆外占用（不过在 MAT 中通过 OQL 检查 `DirectByteBuffer` 实例数量及其 `capacity` 字段总和可以辅助佐证）。'
    },

    // ==================== Chapter 7: jvm-gc-deep-dive (ex-m2-09 ~ ex-m2-12) ====================
    {
      id: 'ex-m2-09',
      chapterId: 'jvm-gc-deep-dive',
      type: 'single',
      difficulty: '高级',
      tags: ['三色标记', 'SATB', '增量更新', '写屏障'],
      source: '《深入理解Java虚拟机 (第3版)》Ch.3',
      question: '并发三色标记期间，存活对象被误判为白色垃圾（对象消失）需要同时满足“① 黑对象新增指向白对象的引用”和“② 灰对象删除指向该白对象的全部路径”。G1 GC 采用的 **SATB（原始快照）** 算法是如何从底层打破这一条件的？',
      options: [
        '通过写后屏障（Post-Write Barrier）拦截黑色对象的新增引用，并将黑色对象重新标灰，在 Remark 阶段深度重扫',
        '通过写前屏障（Pre-Write Barrier）在灰色对象即将覆盖/删除旧引用之前，把原指向的白色对象记录到 SATB 队列，破坏条件 ②，按并发标记开始瞬间的快照强行保活',
        '通过读屏障（Load Barrier）在业务线程读取白色对象时实时触发对象自愈与重映射',
        '在并发标记期间对所有对象引用赋值加全局读写锁，彻底禁止 Mutator 线程修改引用关系'
      ],
      answer: 1,
      hint: '区分 CMS 的增量更新（关注新增、写后屏障）与 G1 的 SATB（关注删除、写前屏障），以及 ZGC 的读屏障。',
      explanation: 'SATB（Snapshot-At-The-Beginning）破坏的是必要条件 ②：每当业务线程执行引用字段覆写（`a.f = newVal`）时，G1 织入的**写前屏障（Pre-Write Barrier）**会在覆写发生前，将旧值 `oldVal` 压入线程本地 SATB 缓冲区。这样无论后续引用链怎么变，凡是在并发标记开始瞬间可达的对象，本轮都被逻辑快照强行保活，Remark 阶段只需极快地清空 SATB 队列即可。选项 A 描述的是 CMS 的增量更新；选项 C 描述的是 ZGC 的读屏障并发转移。'
    },
    {
      id: 'ex-m2-10',
      chapterId: 'jvm-gc-deep-dive',
      type: 'multi',
      difficulty: '专家',
      tags: ['G1 GC', 'Humongous', '分代 ZGC', '染色指针'],
      source: 'JEP 439 / 474 + 《Java Performance (2nd Ed)》Ch.6',
      question: '关于现代垃圾收集器 G1 与分代 ZGC 的底层机制及调优要点，以下说法**正确**的有哪几项？',
      options: [
        '在 G1 中，一旦单个对象大小超过 Region 容量的 **50%**，就会被判定为 Humongous 大对象，直接分配在老年代的连续空闲 Region 中，高频创建极易触发并发标记甚至 Full GC',
        'G1 调优中绝对不要通过 `-Xmn` 写死新生代大小，否则会破坏 G1 根据 `-XX:MaxGCPauseMillis` 动态调整新生代 Region 数量的停顿预测机制',
        'ZGC 借助**染色指针**与**读屏障（Load Barrier）自愈**机制，实现了并发转移（Concurrent Relocation），将 STW 停顿压制在亚毫秒级且与堆大小解耦',
        'JDK 21 引入分代 ZGC（`-XX:+UseZGC -XX:+ZGenerational`）后，相比非分代 ZGC 仅增加了 STW 停顿时间，对内存占用和 Allocation Stall 没有任何改善'
      ],
      answer: [0, 1, 2],
      hint: '回顾 JDK 21 JEP 439 推出分代 ZGC 的核心动机与 OpenJDK 官方实测收益。',
      explanation: 'A 正确：>50% Region 阈值是 G1 生产头号陷阱；B 正确：写死 `-Xmn` 会废掉 G1 的自适应停顿时间目标模型；C 正确：染色指针 + 读屏障自愈正是 ZGC 实现全并发转移的核武器；D **完全相反**：分代 ZGC 利用弱分代假说，在不破坏亚毫秒级 STW 的前提下，将堆内存需求最高降低 75%、CPU 消耗降低 4 倍，并大幅降低了 Allocation Stall 的发生概率（因此 JDK 23 JEP 474 已将分代模式设为默认）。'
    },
    {
      id: 'ex-m2-11',
      chapterId: 'jvm-gc-deep-dive',
      type: 'code',
      difficulty: '高级',
      tags: ['分代 ZGC', 'JDK 21', 'JVM 参数'],
      source: 'JEP 439: Generational ZGC 生产迁移实践',
      question: '某核心实时风控系统运行在 **JDK 21 LTS** 上，硬件充裕（16 核 32GB），要求 P999 停顿低于 2ms。请补全以下启动命令中的缺失部分，以**正式启用分代 ZGC**（注意：JDK 21 默认的 ZGC 仍为非分代模式，需要显式开启分代开关）。',
      code: [
        'java \\',
        '  ________ \\',
        '  -Xms16g -Xmx16g \\',
        '  -XX:SoftMaxHeapSize=12g \\',
        '  -XX:ZAllocationSpikeTolerance=4 \\',
        '  -Xlog:gc*,gc+stats:file=/data/logs/zgc.log:time,uptime,level,tags \\',
        '  -jar realtime-risk-engine.jar'
      ].join('\n'),
      codeLang: 'bash',
      placeholder: '-XX:+UseZGC -XX:+ZGenerational',
      acceptedAnswers: [
        '-XX:+UseZGC -XX:+ZGenerational',
        '-XX:+ZGenerational -XX:+UseZGC'
      ],
      solutionCode: '-XX:+UseZGC -XX:+ZGenerational',
      hint: 'JDK 21 中需要两个 `-XX:+...` 布尔参数配合启用分代 ZGC（JDK 23+ JEP 474 起才默认开启分代）。',
      explanation: '在 JDK 21 LTS 中，仅写 `-XX:+UseZGC` 启用的仍是单代（非分代）ZGC；必须同时添加 **`-XX:+UseZGC -XX:+ZGenerational`** 才会激活 JEP 439 的分代 ZGC。搭配 `-XX:SoftMaxHeapSize=12g`（比 `-Xmx` 低 25% 作为弹性缓冲带）和 `-XX:ZAllocationSpikeTolerance=4`，可有效防范突发流量下的 `Allocation Stall`。注：从 JDK 23（JEP 474）起 `-XX:+UseZGC` 默认即分代模式，JDK 24（JEP 490）已彻底移除非分代模式。'
    },
    {
      id: 'ex-m2-12',
      chapterId: 'jvm-gc-deep-dive',
      type: 'scenario',
      difficulty: '专家',
      tags: ['G1 调优', 'To-space exhausted', 'Humongous', 'ZGC 迁移'],
      source: '电商搜索 64GB 大堆 GC 雪崩治理实战',
      question: '某电商搜索召回服务配置 `-Xms64g -Xmx64g -XX:+UseG1GC`（运行在 JDK 21），高峰期每小时出现 2~3 次长达 6 秒的 Full GC，GC 日志显示大量 `Pause Young (Concurrent Start) (G1 Humongous Allocation)` 与 `To-space exhausted` 告警，同时监控显示业务代码高频创建 10MB~14MB 的临时结果集数组。请勾选所有**切中要害**的调优与治理方案：',
      checklist: [
        { text: '显式调大 `-XX:G1HeapRegionSize=32m`（使 50% 阈值提高至 16MB），将 10MB~14MB 临时数组降级为普通 Eden 对象在 Young GC 中极速回收', isKey: true },
        { text: '适当提高 `-XX:G1ReservePercent=15`（或 20）并降低初始 IHOP（如 `-XX:InitiatingHeapOccupancyPercent=35`），更早启动并发标记并预留疏散缓冲空间以消除 `To-space exhausted`', isKey: true },
        { text: '鉴于服务已运行在 JDK 21 且堆高达 64GB、延迟高度敏感，充分压测后可评估直接切换至分代 ZGC（`-XX:+UseZGC -XX:+ZGenerational`）从架构上消除秒级 STW', isKey: true },
        { text: '在 G1 参数中追加 `-Xmn32g` 强行把新生代固定为 32GB，强制把所有 14MB 数组塞进 Eden 区', isKey: false },
        { text: '将 `-XX:MaxGCPauseMillis` 从 200ms 极限压低到 5ms，迫使 G1 立刻减少 Full GC 耗时', isKey: false }
      ],
      hint: '64GB 堆下 G1 默认 Region 大小是 16MB（64GB / 2048 = 32MB？注意最大不超过 32MB，且默认计算往往取 16MB 或 32MB，超过 50% 即 8MB/16MB 会触发 Humongous）；同时注意强行固定 `-Xmn` 和过小 `MaxGCPauseMillis` 的反作用！',
      explanation: '1) 64GB 堆若默认 Region 为 16MB，超过 8MB 的对象就成了 Humongous 巨型对象！将 `-XX:G1HeapRegionSize` 设为最大值 `32m` 后，16MB 以内的临时数组回归 Eden 快速回收；2) `To-space exhausted` 意味着并发标记启动太晚或预留区不足导致晋升无处落脚，提前 IHOP 并提高 `G1ReservePercent` 可立竿见影缓解；3) 64GB 大堆 + JDK 21 是分代 ZGC 的天选战场；4) 错误：写死 `-Xmn` 摧毁 G1 自适应能力，且无法改变 Humongous 判定规则；5) 错误：将 `MaxGCPauseMillis` 压低到 5ms 会导致 G1 疯狂缩小 Eden 与每次 Mixed GC 回收量，垃圾越积越多，反而**加速**诱发 Full GC！'
    },

    // ==================== Chapter 8: jvm-prod-troubleshooting (ex-m2-13 ~ ex-m2-16) ====================
    {
      id: 'ex-m2-13',
      chapterId: 'jvm-prod-troubleshooting',
      type: 'single',
      difficulty: '中级',
      tags: ['Eclipse MAT', 'Shallow Heap', 'Retained Heap', 'Dominator Tree'],
      source: '《Java Performance (2nd Ed)》Ch.7 + 内存泄漏实战',
      question: '在 Eclipse MAT 堆内存分析中，已知 `OrderCache` 对象自身占 32B，独占引用了 `itemA`（100KB），同时与全局 `UserSession` **共同强引用**了 `sharedConfig`（500KB）。以下关于 `OrderCache` 的 Shallow Heap 与 Retained Heap 计算结果**正确**的是哪一项？',
      options: [
        'Shallow Heap = 32B，Retained Heap = 600KB + 32B',
        'Shallow Heap = 32B，Retained Heap = 100KB + 32B',
        'Shallow Heap = 100KB + 32B，Retained Heap = 600KB + 32B',
        'Shallow Heap = 600KB + 32B，Retained Heap = 100KB + 32B'
      ],
      answer: 1,
      hint: 'Retained Heap 的严格定义是：“当仅把该对象从 GC Roots 断开回收后，连带能够被 GC 释放的内存总和”。共享强引用对象能被释放吗？',
      explanation: '**Shallow Heap** 仅计算对象自身结构大小，即 `32B`；**Retained Heap** 计算该对象被回收后**能够连带释放**的所有对象总和——由于 `sharedConfig`（500KB）还被 `UserSession` 强引用着，即便回收 `OrderCache` 也无法释放 `sharedConfig`，因此 `sharedConfig` 在支配树中不归 `OrderCache` 支配！`OrderCache` 的 Retained Heap 仅为自身 `32B + itemA(100KB)`。'
    },
    {
      id: 'ex-m2-14',
      chapterId: 'jvm-prod-troubleshooting',
      type: 'multi',
      difficulty: '高级',
      tags: ['K8s', 'OOMKilled', 'Exit Code 137', 'cgroup', 'CFS Throttling'],
      source: '云原生 K8s Java 容器化最佳实践',
      question: '关于容器化（Docker / Kubernetes）部署 JVM 应用时的内存与 CPU 排障要点，以下说法**正确**的有哪几项？',
      options: [
        'Pod 状态显示 `OOMKilled (Exit Code 137)` 表示容器总物理内存冲破 Linux cgroup 上限，内核直接发送 `SIGKILL (9)` 强杀进程（`128 + 9 = 137`），JVM 来不及生成 Heap Dump',
        '容器内 Java 进程的真实 RSS 内存不仅包含 `-Xmx` 堆，还包含 Metaspace、CodeCache、所有线程栈（线程数 × `-Xss`）、DirectByteBuffer、GC 内部结构以及 JNI/glibc 内存碎片',
        '在 K8s 中配置过严的 `resources.limits.cpu` 可能引发 Linux CFS Quota Throttling，导致并行 GC 线程在 STW 期间被内核周期性冻结，引发莫名其妙的 GC 停顿飙升',
        '只要在容器启动命令中开启 `-XX:+UseContainerSupport`，JVM 就一定不会再发生 `OOMKilled (Exit Code 137)`'
      ],
      answer: [0, 1, 2],
      hint: '仔细思考选项 D：`-XX:+UseContainerSupport` 只是让 JVM 正确感知 cgroup 上限，如果把 `MaxRAMPercentage` 设为 95% 或堆外泄漏呢？',
      explanation: 'A、B、C 全部准确揭示了云原生 JVM 的核心底层规律。D **错误**：`-XX:+UseContainerSupport` 仅仅是让 JVM 能够读取 cgroup 内存/CPU 上限（而非误读宿主机），如果你依然把 `-XX:MaxRAMPercentage` 配得过高（如 90%），或者不限制 `MaxMetaspaceSize` / `MaxDirectMemorySize` / 线程数，进程总 RSS 一样会撞破 cgroup 红线并触发 Exit Code 137！'
    },
    {
      id: 'ex-m2-15',
      chapterId: 'jvm-prod-troubleshooting',
      type: 'code',
      difficulty: '中级',
      tags: ['CPU 100%', 'top -Hp', 'jstack', 'Linux 排障'],
      source: '生产应急排障标准 SOP',
      question: '线上某核心服务突发 CPU 100%，你通过 `top -c` 锁定 Java 进程 PID 为 `18432`，再通过 `top -Hp 18432` 找到持续占用 98.5% CPU 的问题线程十进制 TID 为 `18510`。请补全下面原生排障三板斧的 Step 2 命令，将十进制 TID `18510` 转换为小写十六进制，以便在 `jstack` 输出的 `nid=0x...` 中精确定位。',
      code: [
        '# Step 1: 已通过 top -Hp 18432 找到高 CPU 线程 TID=18510',
        '',
        '# Step 2: 将十进制 18510 转换为小写十六进制（输出 484e）',
        '________',
        '',
        '# Step 3: 抓取线程栈并检索该线程上下文',
        'jstack -l 18432 | grep -A 35 "nid=0x484e"'
      ].join('\n'),
      codeLang: 'bash',
      placeholder: 'printf "%x\\n" 18510',
      acceptedAnswers: [
        'printf "%x\\n" 18510',
        'printf "%x" 18510',
        "printf '%x\\n' 18510",
        "printf '%x' 18510",
        'printf "0x%x\\n" 18510',
        "printf '0x%x\\n' 18510"
      ],
      solutionCode: 'printf "%x\\n" 18510',
      hint: '使用 Linux 内置的 `printf` 命令搭配 `%x` 格式化输出小写十六进制。',
      explanation: '`jstack` 线程快照中操作系统本地线程号（`nid`）是以 `0x` 开头的小写十六进制表示的，因此 Linux 排障标准三板斧的第二步即 `printf "%x\\n" 18510`（输出 `484e`），随后 `grep -A 35 "nid=0x484e"` 即可直接看到罪魁祸首代码行。如果节点已安装 Arthas，也可以直接用 `thread -n 3 -i 3000` 一步省去所有手工转换步骤。'
    },
    {
      id: 'ex-m2-16',
      chapterId: 'jvm-prod-troubleshooting',
      type: 'scenario',
      difficulty: '专家',
      tags: ['K8s OOMKilled', 'MaxRAMPercentage', 'NMT', '容器化调优'],
      source: '支付核心服务 K8s 周期性 Exit Code 137 根治复盘',
      question: '某支付核心 Pod 在 K8s 中配置了 `limits.memory: 4Gi`，启动参数仅写了 `-Xms3584m -Xmx3584m`（未设其他上限），业务运行 600 个 Tomcat/异步线程池线程。上线后每 6 小时毫无报错日志重启一次，`kubectl describe pod` 显示 `OOMKilled (Exit Code 137)`。请勾选所有**科学有效**的止血与根治措施：',
      checklist: [
        { text: '取消硬编码 `-Xmx3584m`，改用 `-XX:InitialRAMPercentage=65.0 -XX:MaxRAMPercentage=65.0`（或 70.0），为 Metaspace、CodeCache、线程栈、GC 结构与 OS 缓存留足 30%~35% 的容器安全净空', isKey: true },
        { text: '收敛过度膨胀的线程池规模并将 `-Xss` 从默认 1MB 合理下调至 `512k`（600 个线程立省约 300MB 栈内存），同时显式设置 `-XX:MaxMetaspaceSize` 与 `-XX:MaxDirectMemorySize` 上限', isKey: true },
        { text: '开启 `-XX:NativeMemoryTracking=summary` 并定期执行 `jcmd 1 VM.native_memory summary.diff scale=MB`，同时设置 `MALLOC_ARENA_MAX=2`，排查非堆或 glibc 碎片是否存在持续泄漏', isKey: true },
        { text: '在 Pod 中增加 `-XX:+HeapDumpOnOutOfMemoryError`，因为加上它就能拦截内核发出的 `SIGKILL (137)` 并在重启前完整保存堆转储文件', isKey: false },
        { text: '把 `-Xmx` 进一步放大到 `4096m` 与 Pod `limits.memory` 1:1 对齐，这样 JVM 堆就能 100% 利用容器内存避免浪费', isKey: false }
      ],
      hint: '思考内核 `SIGKILL (9)` 能否被应用进程捕获，以及 `-Xmx` 占满容器 `limits.memory` 会导致什么后果。',
      explanation: '在 4GiB Pod 里配 `-Xmx3.5g` 再加上 600 个 1MB 线程栈（600MB）以及 Metaspace/CodeCache，总内存轻松破 4.6GB，必然被内核 cgroup OOM Killer 强杀。前 3 项分别从**堆占比留白（MaxRAMPercentage）**、**线程栈与非堆天花板治理**、**NMT + glibc 碎片透明化排查**三个维度彻底根治。第 4 项错误：`SIGKILL` 是操作系统最高优先级不可捕获信号，JVM 根本来不及跑 `-XX:+HeapDumpOnOutOfMemoryError`（只有 JVM 自己抛出 `OutOfMemoryError` 时才会触发）；第 5 项更是火上浇油，堆设 4096m 会让 Pod 启动几分钟内立刻被 137 强杀！'
    }
  ]
};
