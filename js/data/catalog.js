// Master Catalog uniting all 9 deep modules (Java + Computer Networks + Multi-Model DBs + Enterprise Cases)
import mod1 from './mod1-java-core.js';
import mod2 from './mod2-jvm-tuning.js';
import mod3 from './mod3-concurrency.js';
import mod4 from './mod4-network.js';
import mod5 from './mod5-mysql.js';
import mod6 from './mod6-postgresql.js';
import mod7 from './mod7-multimodel-db.js';
import mod8 from './mod8-spring-data.js';
import mod9 from './mod9-enterprise-cases.js';
import projectExercises from './projects-workshop.js';

export const MODULES = [mod1, mod2, mod3, mod4, mod5, mod6, mod7, mod8, mod9];

export const ALL_CHAPTERS = MODULES.flatMap(m =>
  (m.chapters || []).map(ch => ({ ...ch, moduleId: m.id, moduleTitle: m.title, moduleNumber: m.number }))
);

const modTitleMap = new Map(MODULES.map(m => [m.id, m.title]));
const enrichedProjects = (projectExercises || []).map(p => ({
  ...p,
  type: 'project',
  moduleTitle: modTitleMap.get(p.moduleId) || '综合实战项目'
}));

export const ALL_EXERCISES = [
  ...enrichedProjects,
  ...MODULES.flatMap(m =>
    (m.exercises || []).map(ex => ({ ...ex, moduleId: m.id, moduleTitle: m.title }))
  )
];

export const AUTHORITATIVE_BOOKS = [
  {
    category: 'Java 核心、JVM 与并发必读经典',
    items: [
      { title: 'Effective Java (第3版)', author: 'Joshua Bloch', level: '必读圣经', focus: '不可变对象、泛型 PECS、并发工具、API 设计铁律。每一条都可以直接转化为团队 Code Review 规范。', moduleId: 'mod1' },
      { title: '深入理解Java虚拟机 (第3版)', author: '周志明', level: 'JVM 权威', focus: '内存区域、对象分配、G1/ZGC 收集器、类加载双亲委派与字节码执行引擎。排查 OOM 与 GC 停顿的底层地图。', moduleId: 'mod2' },
      { title: 'Java并发编程实战 (JCIP)', author: 'Brian Goetz 等', level: '并发基石', focus: '从 Happens-Before、发布与逸出、线程池治理到锁分段与非阻塞 CAS，建立正确的并发心智模型。', moduleId: 'mod3' },
      { title: 'Java Performance (2nd Edition)', author: 'Scott Oaks', level: '生产调优', focus: 'JFR、JIT 编译、容器化 JVM 内存治理与微服务压测方法论。', moduleId: 'mod2' }
    ]
  },
  {
    category: '计算机网络与高性能通信必读经典',
    items: [
      { title: '计算机网络：自顶向下方法 (第8版)', author: 'James Kurose & Keith Ross', level: '体系全景', focus: '自应用层(HTTP/DNS)向下打通传输层(TCP/QUIC)与网络层，最适合后端工程师建立全局直觉。', moduleId: 'mod4' },
      { title: 'TCP/IP详解 卷1：协议 (第2版)', author: 'W. Richard Stevens & Kevin Fall', level: '内核圣经', focus: 'TCP 状态机、TIME_WAIT/CLOSE_WAIT、滑动窗口、Nagle/延迟确认与拥塞控制细节的终极工具书。', moduleId: 'mod4' },
      { title: 'Netty 实战 (Netty in Action)', author: 'Norman Maurer', level: 'Java 网络实战', focus: 'Reactor 模型、epoll、ByteBuf 池化堆外内存与拆包粘包处理，几乎所有 Java RPC/网关的底层基石。', moduleId: 'mod4' },
      { title: 'HTTP/3 & TLS 1.3 RFC (RFC 9114 / 8446)', author: 'IETF Standards', level: '现代协议标准', focus: '彻底理解 QUIC 消除队头阻塞与 TLS 1.3 1-RTT 前向安全握手的一手权威规范。', moduleId: 'mod4' }
    ]
  },
  {
    category: '关系型与多模数据库内核圣经',
    items: [
      { title: '数据密集型应用系统设计 (DDIA)', author: 'Martin Kleppmann', level: '架构师总纲', focus: '全书打通 B-Tree vs LSM-Tree、复制、分区、事务隔离、Fencing Token 分布式锁与 CDC 流式数据架构！', moduleId: 'mod7' },
      { title: '高性能MySQL (第4版)', author: 'Silvia Botros & Jeremy Tinley', level: 'MySQL 实战', focus: 'Schema 设计、B+树索引优化、EXPLAIN 调优、复制拓扑与云时代 MySQL 8.x 运维实践。', moduleId: 'mod5' },
      { title: 'MySQL技术内幕：InnoDB存储引擎 (第2版)', author: '姜承尧', level: '存储内核', focus: '深入剖析 InnoDB Buffer Pool、Redo/Undo/Doublewrite、页结构、MVCC 与间隙锁死锁机理。', moduleId: 'mod5' },
      { title: 'PostgreSQL指南：内幕探索', author: 'Hironobu Suzuki', level: 'PG 内核', focus: 'Heap Tuple MVCC、VACUUM/Freeze 防止事务 ID 回卷、HOT 更新与多索引体系最佳入门内核书。', moduleId: 'mod6' },
      { title: 'Redis设计与实现', author: '黄健宏', level: '缓存内核', focus: 'SDS、跳表、渐进式 Rehash、事件循环与 RDB/AOF 持久化底层剖析。', moduleId: 'mod7' },
      { title: 'Database Internals', author: 'Alex Petrov', level: '进阶内核', focus: '对比存储引擎(B-Tree/LSM)与分布式一致性(Paxos/Raft/Percolator)，看懂 TiDB/ClickHouse/CockroachDB 底层设计。', moduleId: 'mod7' }
    ]
  }
];

export const ENTERPRISE_ROADMAP = [
  { stage: '阶段一（第 1~3 周）', title: '夯实 Java 底层、JVM 与并发内功', desc: '学完模块 01~03，使用 JVM GC 实验室演练对象晋升，完成至少 40 道底层源码与并发排障题。', target: '能独立定位 OOM、线程死锁与线程池打满故障' },
  { stage: '阶段二（第 4~5 周）', title: '打通计算机网络与高性能 I/O', desc: '攻克模块 04，吃透 TCP 状态机/拥塞控制、TLS 1.3、HTTP/2&3、epoll 零拷贝与 Netty，配合抓包/ss 排障练习。', target: '能根治 CLOSE_WAIT 泄漏、RT 40ms 抖动与 gRPC 负载均衡倾斜' },
  { stage: '阶段三（第 6~9 周）', title: '深潜 MySQL + PostgreSQL 双核与多模存储', desc: '攻克模块 05~07，反复操作 MVCC 与 B+树实验室，对比 MySQL 与 PG 内核差异，掌握 Redis/Mongo/ES/ClickHouse/TiDB 边界。', target: '能优化亿级慢 SQL、解决死锁与 PG 表膨胀、设计异构同步架构' },
  { stage: '阶段四（第 10~12 周）', title: 'Spring Boot 4 数据治理与综合架构实战', desc: '攻克模块 08~09，吃透 HikariCP、@Transactional 8 大坑、Transactional Outbox + CDC，完成秒杀、金融账务与多租户 SaaS 案例演练。', target: '具备大厂高级后端/架构师级数据链路设计与容灾落地能力' }
];

export default {
  modules: MODULES,
  allChapters: ALL_CHAPTERS,
  allExercises: ALL_EXERCISES,
  books: AUTHORITATIVE_BOOKS,
  roadmap: ENTERPRISE_ROADMAP
};
