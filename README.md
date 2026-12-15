# JavaNetDB Mastery — Java、计算机网络与多模数据库企业级深度学习平台

> 🌐 **在线访问地址**：https://fzflz-sun.github.io/java-db-mastery/
> 🤖 **姊妹站（AI 从 0 到前沿深度学习平台）**：https://fzflz-sun.github.io/ai-mastery/ （仓库：https://github.com/Fzflz-Sun/ai-mastery）

一个采用类菜鸟教程（Runoob）清晰三栏结构、对标大厂高级后端与架构师深度的纯静态交互式深度学习网站，原生支持 **深色模式 / 浅色模式**、全站 `⌘K` 即时检索、本地进度持久化、**5 大底层原理交互可视化实验室**，以及 **18 个工业级实战项目实现 + 168 道源码/SQL/网络排障习题**。

## 核心内容体系（9 大专题 · 35 篇深度教程）

| 模块 | 专题方向 | 核心深度知识点 | 关联经典书目 |
| :--- | :--- | :--- | :--- |
| **01** | Java 核心底层与现代 LTS (17/21/25) | 对象头内存布局、HashMap/CHM 源码、泛型擦除/动态代理、Sealed + Virtual Threads | 《Effective Java》《Java核心技术》 |
| **02** | JVM 底层、GC 与容器化排障 | 类加载双亲委派打破、TLAB/逃逸分析、G1/分代 ZGC、K8s Exit 137 & Arthas/JFR/MAT | 《深入理解Java虚拟机》《Java Performance》 |
| **03** | Java 高并发与分布式同步 | JMM/MESI/伪共享、AQS/锁升级、动态线程池/CompletableFuture、Fencing Token 分布式锁 | 《Java并发编程实战 (JCIP)》《DDIA》 |
| **04** | 计算机网络与高性能后端通信 | TCP 状态机/BBR/Nagle 40ms 陷阱、HTTP/2&3(QUIC)、TLS 1.3、epoll/io_uring/零拷贝/Netty、抓包排障 | 《计算机网络自顶向下》《TCP/IP详解》《Netty实战》 |
| **05** | MySQL 8.4 LTS 与 InnoDB 内核 | Buffer Pool/Redo/Undo/Binlog 2PC、B+树回表/覆盖索引、MVCC ReadView/间隙锁死锁、EXPLAIN、分库分表基因法 | 《高性能MySQL》《InnoDB存储引擎》 |
| **06** | PostgreSQL 17/18 内核与一库多模 | Heap Tuple MVCC/VACUUM/HOT/防回卷、GIN/GiST/BRIN/Skip Scan/Async I/O、JSONB、pgvector | 《PostgreSQL指南：内幕探索》 |
| **07** | 多模数据库全景与选型边界 | Redis 底层与缓存双写一致、MongoDB WiredTiger、ES 倒排与 CDC 同步、ClickHouse OLAP、TiDB NewSQL | 《DDIA》《Redis设计与实现》《Database Internals》 |
| **08** | Spring Boot 4 数据访问与分布式事务 | HikariCP 公式、MyBatis/JPA N+1、`@Transactional` 8 大坑、Transactional Outbox + CDC、零停机迁移 | 《微服务架构设计模式》《Spring Boot 4 Docs》 |
| **09** | 企业级端到端综合架构案例 | 亿级电商秒杀分桶库存、金融复式记账热账户防死锁、千万级 SaaS PG RLS 多租户平台 | 《DDIA》《高并发系统设计》 |

## 核心特色功能

- **🏗️ 实战项目工坊（18 个端到端项目实现）**：从手写高并发本地缓存、Netty 自定义二进制 RPC 框架、千万行 MySQL 调优、InnoDB 死锁靶场、MySQL→Debezium→Kafka→ES 异构管道，到高并发秒杀与金融复式记账，配完整启动骨架、压测验收标准与可勾选进度里程碑。
- **🔬 5 大交互可视化实验室**：JVM 分代内存与 GC 模拟器、TCP 拥塞控制与握手/TLS 1.3 状态机、InnoDB MVCC ReadView 演示器、B+树索引与 EXPLAIN 分析器、企业多模数据库选型决策矩阵。
- **🖍️ 多色划词标记与图文想法笔记**：选中正文、表格或代码块中任意字段即可用 5 色荧光笔高亮标注，并针对任意字段记录文字想法、直接粘贴截图 (`Cmd/Ctrl+V`)、上传本地图片或用内置画图板手绘架构草图；基于 IndexedDB 大容量持久化，支持全站笔记抽屉检索定位与 Markdown/JSON 导入导出备份。
- **🌙 零闪烁深色/浅色双主题**：自动跟随系统偏好并持久化记忆，图表与代码高亮全适配。
- **⚡ 零构建依赖**：纯静态 HTML + CSS + ES Modules，直接部署 GitHub Pages 或本地任意 HTTP 服务器即可运行。

## 本地预览

```bash
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080
```
