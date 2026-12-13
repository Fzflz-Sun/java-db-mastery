// Module 04: 计算机网络底层原理与高并发后端通信实战
export default {
  id: 'mod4',
  number: '04',
  title: '计算机网络底层与高并发后端通信实战',
  subtitle: '贯通 TCP/IP 内核、HTTP/2&3(QUIC)、TLS 1.3、Linux epoll/零拷贝、Netty 与生产抓包排障',
  icon: '🌐',
  level: '核心突破',
  estimatedHours: 16,
  books: [
    { title: '计算机网络：自顶向下方法 (第8版)', author: 'James F. Kurose & Keith W. Ross', chapters: 'Ch.2 应用层, Ch.3 传输层, Ch.8 网络安全' },
    { title: 'TCP/IP详解 卷1：协议 (第2版)', author: 'W. Richard Stevens & Kevin R. Fall', chapters: 'Ch.12-Ch.16 TCP 状态机、定时器与拥塞控制' },
    { title: 'Netty实战 (Netty in Action)', author: 'Norman Maurer & Marvin Allen Wolfthal', chapters: 'Ch.1-Ch.7 Reactor / ByteBuf / Codec' },
    { title: 'RFC 8446 (TLS 1.3) & RFC 9114 (HTTP/3)', author: 'IETF', chapters: '1-RTT Handshake & QUIC Multiplexing' }
  ],
  chapters: [
    // ==================== Chapter 13 ====================
    {
      id: 'net-tcp-internals',
      title: '13. TCP 协议内核：握手挥手、可靠性与拥塞控制实战',
      difficulty: '高级',
      readTime: '28 分钟',
      summary: '穿透八股文表象：从 Linux 内核半/全连接队列溢出、CLOSE_WAIT/TIME_WAIT 线上排查、Nagle 40ms 延迟陷阱到 Google BBR 拥塞控制。',
      tags: ['TCP状态机', 'TIME_WAIT', 'CLOSE_WAIT', 'TCP_NODELAY', 'BBR', 'Linux内核'],
      books: ['《TCP/IP详解 卷1》Ch.13-16', '《计算机网络：自顶向下方法》Ch.3'],
      enterpriseContext: '大促流量激增时网关偶发 1s 建连超时、Java 服务莫名出现 40ms 固定 RT 毛刺、容器报 Cannot assign requested address 或大量 CLOSE_WAIT 拖死句柄——根因全在 TCP 内核参数与协议交互机制中！',
      sections: [
        {
          id: 'sec-1',
          heading: '一、三次握手背后的 Linux 双队列与 SYN 洪泛防御',
          blocks: [
            {
              type: 'text',
              content: '很多开发者只背过「SYN → SYN+ACK → ACK」，却不知道服务端 Linux 内核在三次握手期间维护着**两个独立队列**：**半连接队列（SYN Queue）**与**全连接队列（Accept Queue）**。\n\n当高并发瞬时建连突发，或者 Java Tomcat/Netty 主线程卡顿（如 Full GC 停顿 2 秒）来不及调用 `accept()` 取走已完成握手的连接时，**全连接队列会瞬间打满溢出**！Linux 默认配置 `tcp_abort_on_overflow=0` 会静默丢弃客户端发来的第三次握手 ACK，导致服务端不断重传 SYN+ACK，客户端表现为诡异的 **1 秒或 3 秒建连超时**。'
            },
            {
              type: 'diagram',
              title: '图 13-1：Linux 内核 TCP 三次握手与 SYN / Accept 双队列流转',
              content: `Client                                  Linux Kernel (Server)                            Java App (Tomcat/Netty)
  |                                      +-----------------------------+
  | --- 1. SYN (seq=x) --------------->  | 半连接队列 (SYN Queue)       |  大小受限于 tcp_max_syn_backlog & somaxconn
  | <--- 2. SYN+ACK (seq=y, ack=x+1) --- | 状态: SYN_RCVD               |  遭 SYN Flood 时启用 tcp_syncookies 绕过队列
  |                                      +--------------+--------------+
  | --- 3. ACK (ack=y+1) ------------->                 | 握手完成，移入全连接队列
  |                                      +--------------v--------------+
  |                                      | 全连接队列 (Accept Queue)    |  大小 = min(somaxconn, listen(backlog))
  |                                      | 状态: ESTABLISHED            | ---- accept() 系统调用 ----> BossGroup / Acceptor
  |                                      +-----------------------------+
                                         ⚠️ 若 Accept Queue 满，默认静默丢包！用 ss -lnt 观察 Recv-Q vs Send-Q`
            },
            {
              type: 'code',
              lang: 'bash',
              title: '生产排障：检查全连接队列是否发生溢出丢包',
              content: `# 1. 查看监听端口的全连接队列当前堆积(Recv-Q)与上限(Send-Q)
ss -lnt '( sport = :8080 )'
# 输出示例：State   Recv-Q  Send-Q  Local Address:Port
#          LISTEN  129     128     *:8080   <-- Recv-Q 达到 Send-Q，正在发生溢出！

# 2. 查看内核累计全连接队列溢出丢包计数（最权威证据！）
netstat -s | grep -iE "overflowed|SYNs to LISTEN"
# 输出：14289 times the listen queue of a socket overflowed

# 3. 生产内核调优 (/etc/sysctl.conf) + Java 应用层同步调大 backlog
sysctl -w net.core.somaxconn=4096
sysctl -w net.ipv4.tcp_max_syn_backlog=4096
sysctl -w net.ipv4.tcp_syncookies=1
# 注意：Spring Boot 需同步设置 server.tomcat.accept-count=4096，Netty 设 ChannelOption.SO_BACKLOG=4096！`
            },
            {
              type: 'callout',
              variant: 'warning',
              title: '⚠️ 常见调优误区：只改 Linux somaxconn 没改应用 backlog',
              content: '全连接队列真实上限是 `min(net.core.somaxconn, 应用调用 listen(fd, backlog) 传入的 backlog)`。Spring Boot 内嵌 Tomcat 默认 `server.tomcat.accept-count=100`，Netty 早期默认 `128`。如果只把内核 `somaxconn` 调成 65535 却不改应用层配置，全连接队列依然只有 100！'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、四次挥手、TIME_WAIT (2MSL) 与高危 CLOSE_WAIT 泄漏',
          blocks: [
            {
              type: 'text',
              content: 'TCP 是全双工通道，关闭连接需要双向各自发送 `FIN` 与 `ACK`（共四次挥手，若被动方无待发数据且开启延迟确认，第二三次可能合并为 `FIN+ACK`）。\n\n在生产排障中，你必须刻进骨子里的两个状态区分：\n1. **`TIME_WAIT` 只出现在主动发起 `close()` 的一方**，且持续 **2MSL（Linux 硬编码 60 秒）**。其存在有两个不可替代的理由：确保最后一个 `ACK` 丢失时能响应对端重传的 `FIN`；让旧连接在网络中迷路的延迟报文自然消亡，避免被复用相同四元组的新连接误收造成数据错乱。\n2. **`CLOSE_WAIT` 只出现在被动关闭方**（收到了对端的 `FIN` 且内核已自动回复 `ACK`，但**应用程序自己迟迟没有调用 `close()`**）。'
            },
            {
              type: 'table',
              title: 'TIME_WAIT 过多 vs CLOSE_WAIT 堆积：生产排障对照表',
              headers: ['维度', 'TIME_WAIT 暴涨（如 > 2万）', 'CLOSE_WAIT 堆积（如 > 500 持续不降）'],
              rows: [
                ['出现在哪一方', '主动关闭方（常见于 Nginx 反代、Java 调外部短连接 HTTP）', '被动关闭方（对端已关连接，本机进程未调用 `close()`）'],
                ['典型生产报错', '`Cannot assign requested address`（本地临时端口耗尽）', '`Too many open files`（进程 fd 耗尽服务假死）'],
                ['核心根因', '未使用 HTTP Keep-Alive 连接池，每秒建立并销毁数千短连接', '代码 Bug！例如 Apache HttpClient `CloseableHttpResponse` 未放 `try-with-resources`、`EntityUtils.consume()` 漏调、或业务线程死锁卡死未能走到 `close()`'],
                ['正确根治手段', '优先开启连接池与 Nginx `upstream keepalive`；服务端慎开 `tcp_tw_reuse=1`（仅对客户端出站有效，**绝不要在 NAT 后开启已废弃的 `tcp_tw_recycle`**）', '立即用 `jstack` + `lsof -p <pid>` 排查未关闭的 Socket 创建栈，补齐 `try-with-resources` 与读超时 `ReadTimeout`']
              ]
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 为什么 Linux 4.12 彻底移除了 `tcp_tw_recycle`？',
              content: '开启 `tcp_tw_recycle` 会校验同一 IP 来源的 TCP Timestamp 单调递增。但在企业公网出口 NAT 或运营商 4G/5G 网关后，成百上千台手机共享同一个公网 IP 且系统时钟各不相同，开启 `tcp_tw_recycle` 会导致内核疯狂静默丢弃正常用户的 SYN 包，引发大规模随机连不上故障！'
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、Nagle 算法 + Delayed ACK 的 40ms 死亡组合与滑动窗口',
          blocks: [
            {
              type: 'text',
              content: '在排查 Java 微服务或 Redis/MySQL RPC 调用延迟时，你是否遇到过极其规律的 **40ms（或其整数倍 80ms）耗时毛刺**，且服务端本身处理仅需 0.2ms？这几乎 100% 是 **Nagle 算法撞上了 Linux 的 Delayed ACK（延迟确认）**！\n\n- **Nagle 算法**（默认开启）：如果网络中还有已发送但未收到 ACK 的在途包，则后续小于 MSS（通常 1460B）的小数据包会被攒在发送缓冲区，直到攒够一个 MSS 或收到上一个包的 ACK 才发。\n- **Delayed ACK**（Linux 默认 40ms）：接收方收到数据不立刻回 ACK，想等 40ms 看看业务层有没有响应数据可以「捎带确认」。\n\n当客户端连续执行 `write(header)` + `write(body)` + `read(resp)`（即经典的 Write-Write-Read 模式）时：第 1 个小包发出后，第 2 个小包被 Nagle 扣留等第 1 个包的 ACK；而服务端没收齐完整请求不会回响应，又触发了 Delayed ACK 硬等 **40ms**！双方互相干等 40ms 形成死锁式延迟！'
            },
            {
              type: 'code',
              lang: 'java',
              title: 'Netty / JDK Socket / Redis 客户端必配 TCP_NODELAY 根治 40ms 毛刺',
              content: `// 1. Netty 服务端与客户端均应显式禁用 Nagle 算法
ServerBootstrap b = new ServerBootstrap();
b.childOption(ChannelOption.TCP_NODELAY, true)      // 禁用 Nagle，小包立即发出，彻底消灭 40ms 延迟！
 .childOption(ChannelOption.SO_KEEPALIVE, true)     // 内核级保活（但生产仍需应用层心跳）
 .option(ChannelOption.SO_BACKLOG, 4096);           // 配合 sysctl somaxconn

// 2. JDK 原生 Socket / 数据库驱动（MySQL Connector/J 默认 tcpNoDelay=true）
socket.setTcpNoDelay(true);`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、拥塞控制演进：从慢启动/Cubic 到 Google BBR',
          blocks: [
            {
              type: 'text',
              content: '区分两个常被混淆的概念：**流量控制（Flow Control，受接收方 `rwnd` 限制）**保护接收方缓冲区不被打爆；**拥塞控制（Congestion Control，受发送方 `cwnd` 限制）**保护整条公网链路路由器不发生拥塞崩溃。实际发送窗口 = `min(cwnd, rwnd)`。\n\n传统算法（Reno / Linux 默认 Cubic）属于**基于丢包（Loss-based）**的反馈机制：不断涨 `cwnd` 直到填满中间路由器的队列引发 Bufferbloat（延迟飙升）并丢包，然后把 `cwnd` 猛砍一半！在跨洲专线、公网弱网或偶发 1% 丢包的 5G 环境下，Cubic 吞吐会暴跌 80%。\n\n**Google BBR（Bottleneck Bandwidth and Round-trip propagation time）**颠覆了这一范式：它不再以丢包作为拥塞信号，而是周期性探测链路的**最大瓶颈带宽 `BtlBw`** 与 **最小往返时延 `RTprop`**，把在途字节数精准控制在 `BDP = BtlBw × RTprop` 附近，实现「高吞吐 + 极低排队延迟」双赢！'
            },
            {
              type: 'lab-link',
              labId: 'tcp-tls-sim',
              title: '打开交互实验室：TCP 拥塞控制 (Reno vs BBR) & 握手/TLS 1.3 状态机',
              desc: '亲手触发正常 ACK、3 次重复 ACK 与 RTO 超时，实时对比 Reno 与 BBR 窗口曲线并单步走完握手与挥手状态机'
            },
            {
              type: 'qa',
              items: [
                {
                  q: '生产已经有 TCP Keepalive 了，为什么 Netty/Dubbo/Redis 还要自己写应用层心跳（Ping/Pong）？',
                  a: '第一，Linux 默认 `tcp_keepalive_time=7200s`（整整 2 小时才发第一次探测！）；第二，TCP Keepalive 工作在传输层，只能证明「对端内核还活着」，无法感知「Java 进程已经发生 30 秒 Full GC 卡死、死锁或业务线程池打满」；第三，某些中间 L4 代理（NAT/防火墙）会在空闲 60~300s 后静默踢掉连接表项，必须靠应用层 15~30s 双向心跳及时探活摘除死节点。'
                },
                {
                  q: '客户端收到 `Connection reset by peer` 和 `Broken pipe` 有什么区别？',
                  a: '当连接被对端发送了 `RST`（强制重置，比如对端进程崩溃、防火墙拦截、或向已关闭的半开连接发数据）：你第一次从该连接读/写时通常抛出 `Connection reset by peer`；如果代码忽略该异常继续往同一个已收到 `RST` 的 Socket 强行 `write()`，内核会给进程发 `SIGPIPE` 并返回 `EPIPE`，Java 层就抛出 `Broken pipe`！'
                }
              ]
            }
          ]
        }
      ]
    },

    // ==================== Chapter 14 ====================
    {
      id: 'net-http-tls-quic',
      title: '14. HTTP/1.1 → HTTP/2 → HTTP/3(QUIC) 与 TLS 1.3 安全底层',
      difficulty: '高级',
      readTime: '26 分钟',
      summary: '透彻理解 HTTP 三代协议为何不断演进、HTTP/2 隐藏的 TCP 队头阻塞、QUIC 0-RTT 与连接迁移、TLS 1.3 前向安全握手及 JVM DNS 缓存大坑。',
      tags: ['HTTP/2', 'HTTP/3', 'QUIC', 'TLS 1.3', 'mTLS', 'DNS缓存'],
      books: ['《计算机网络：自顶向下方法》Ch.2 & Ch.8', 'RFC 8446 (TLS 1.3)', 'RFC 9114 (HTTP/3)'],
      enterpriseContext: '为什么开启了 HTTP/2 在弱网下反而比 HTTP/1.1 还卡？为什么切换了阿里云 RDS 主从域名，Java 应用却持续 30 分钟还在连旧 IP 报错？本章全部给出底层答案。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、HTTP/1.1 → HTTP/2 → HTTP/3 (QUIC) 核心演进脉络',
          blocks: [
            {
              type: 'text',
              content: 'Web 与微服务通信的三十年演进，本质上都在围绕两个敌人作战：**建连 RTT 延迟**与**队头阻塞（Head-of-Line Blocking, HOL）**。'
            },
            {
              type: 'table',
              title: 'HTTP/1.1 vs HTTP/2 vs HTTP/3 (QUIC) 架构级对比',
              headers: ['特性维度', 'HTTP/1.1', 'HTTP/2 (gRPC 默认底层)', 'HTTP/3 (基于 QUIC / UDP)'],
              rows: [
                ['传输层协议', 'TCP', 'TCP（单域名通常仅复用 1 条长连接）', '**UDP**（用户态实现可靠传输与拥塞控制）'],
                ['报文格式', '明文文本（解析慢且冗余大）', '二进制分帧（Frame + Stream ID）', '二进制分帧 + QPACK 头部压缩'],
                ['头部压缩', '无（每次重复传 Cookie/UA）', 'HPACK（静态+动态霍夫曼表）', 'QPACK（消除动态表顺序依赖导致的阻塞）'],
                ['队头阻塞 (HOL)', '应用层 HOL（同一连接请求必须串行等响应，浏览器被迫开 6 条并发连接）', '消除应用层 HOL（多路复用），但**存在严重 TCP 传输层 HOL**：一旦丢 1 个 TCP 包，整条连接上所有并发 Stream 全部卡住等重传！', '**彻底消除传输层 HOL**：各 Stream 独立编号与重传，Stream A 丢包完全不影响 Stream B 交付！'],
                ['建连耗时 (含加密)', 'TCP 1-RTT + TLS 1.2 2-RTT = **3 RTT**', 'TCP 1-RTT + TLS 1.3 1-RTT = **2 RTT**', '首次 **1 RTT**（传输与 TLS 1.3 合并握手），会话恢复 **0 RTT**！'],
                ['网络切换 (Wi-Fi→5G)', 'IP 变动导致 TCP 四元组失效，必须断线重连', '同样断线重连', '**Connection ID 连接迁移**：IP 变化无需重新握手，弱网/移动端无缝漫游！']
              ]
            },
            {
              type: 'callout',
              variant: 'enterprise',
              title: '🏢 为什么弱网（丢包率 > 2%）下 HTTP/2 有时反而不如 HTTP/1.1？',
              content: '浏览器对 HTTP/1.1 会开 6 条独立 TCP 连接，丢 1 个包只阻塞其中 1/6 的请求；而 HTTP/2 把 100 个请求全部塞进 1 条 TCP 连接里，TCP 协议栈强制按字节序交付，丢 1 个包会导致后面 99 个已经到达内核的 Stream 全部干等重传！这正是 Google 设计 QUIC（HTTP/3）绕过内核 TCP 僵化限制的根本原因。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、HTTPS / TLS 1.3 (RFC 8446) 1-RTT 握手与前向安全',
          blocks: [
            {
              type: 'text',
              content: 'HTTPS = HTTP + TLS。理解 TLS 必须抓住三大密码学支柱：**非对称加密/密钥协商（ECDHE）**解决密钥交换与前向安全，**对称加密（AEAD：AES-256-GCM / ChaCha20-Poly1305）**保证海量业务数据高速加密与防篡改，**数字证书与 CA 信任链（X.509）**防止中间人攻击（MITM）。\n\nTLS 1.3 彻底砍掉了 RSA 静态密钥交换（不具备前向安全性：一旦服务器私钥未来泄露，黑客可以把过去几年抓包存下来的密文全部解密！），强制使用临时椭圆曲线 **ECDHE** 实现**完全前向安全（PFS）**，并把握手从 TLS 1.2 的 2-RTT 压缩到 **1-RTT**：'
            },
            {
              type: 'diagram',
              title: '图 14-1：TLS 1.3 极速 1-RTT 握手与 mTLS 双向认证流程',
              content: `Client                                                               Server
  |                                                                    |
  | -- 1. ClientHello + 支持的算法 + 提前猜好并附上 ECDHE KeyShare ---> |  (收到即算出共享会话密钥！)
  |                                                                    |
  | <-- 2. ServerHello + 服务端 KeyShare                               |
  |        {EncryptedExtensions + Certificate + CertVerify + Finished} |  (服务端证书已加密传输！)
  |  (客户端校验证书CA链 & 签名，算出同一把对称会话密钥)                   |
  |                                                                    |
  | -- 3. {Finished} + [首个加密 HTTP 应用数据立刻发出！] -------------> |  仅耗时 1-RTT！
  |                                                                    |
  * 在微服务零信任架构 (Istio/Envoy Service Mesh) 中，开启 mTLS 双向认证：
    服务端在第 2 步追加 {CertificateRequest}，客户端在第 3 步出示自己的身份证书供互相核验。`
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、DNS 解析链路与 JVM 隐藏 20 年的 DNS 缓存事故',
          blocks: [
            {
              type: 'text',
              content: '云原生时代，RDS 数据库主备切换、ELB/ALB 弹性扩缩容、K8s Headless Service 全部依赖 **DNS 域名动态切换 IP**（TTL 通常设 10~60 秒）。\n\n然而 Java 后端有一个臭名昭著的生产事故：当数据库主库宕机、云厂商在 15 秒内将域名指向新主库 IP 后，**Go 和 Python 服务瞬间恢复，只有 Java 服务继续报错连接旧 IP 整整 30 分钟甚至直到重启！**'
            },
            {
              type: 'code',
              lang: 'java',
              title: '排查并根治 JVM DNS 缓存与连接池旧连接陷阱',
              content: `// 1. 为什么会这样？
// 在早期开启 SecurityManager 的 JVM 中，networkaddress.cache.ttl 默认是 -1（永久缓存直到重启！）；
// 即使现代 JDK 默认改为 30s，很多容器/老项目配置或第三方 HTTP 库仍会覆盖它。
// 同时：HikariCP / Netty 连接池里已经建好的长连接指向旧 IP，必须配置合理 maxLifetime 与 keepaliveTime！

// 启动参数显式指定 DNS 缓存 TTL 为 10 秒（失败缓存 5 秒）
// java -Dsun.net.inetaddr.ttl=10 -Dsun.net.inetaddr.negative.ttl=5 -jar app.jar

// 或在代码最早期（main 方法第一行，首次网络调用前）设置：
java.security.Security.setProperty("networkaddress.cache.ttl", "10");
java.security.Security.setProperty("networkaddress.cache.negative.ttl", "5");`
            },
            {
              type: 'lab-link',
              labId: 'tcp-tls-sim',
              title: '打开交互实验室：TCP + TLS 1.3 握手全流程状态机',
              desc: '切到「握手/TLS 状态机」标签，一步步观察 TCP 与 TLS 1.3 如何协同建立加密通道'
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、生产 HTTP 性能调优与安全高频追问',
          blocks: [
            {
              type: 'qa',
              items: [
                {
                  q: '既然 HTTPS 要做非对称加密握手，开启 HTTPS 会把服务器 CPU 拖垮吗？',
                  a: '现代场景下完全不会。原因有三：1）非对称 ECDHE 仅在建连握手时执行一次，后续数据全部走带 Intel AES-NI 硬件指令集加速的对称加密（AES-GCM 吞吐轻松数 GB/s）；2）HTTP/2 长连接复用与 TLS Session Resumption (Session Ticket) 让 90%+ 请求无需完整握手；3）企业通常在边界网关（Nginx/Envoy/ALB）做 TLS Termination（SSL 卸载），后端 Java 集群内网通过高速通道或轻量 mTLS 通信。'
                },
                {
                  q: 'K8s 集群内 Java 服务解析外部域名为什么经常偶尔出现 5 秒延迟毛刺？',
                  a: '这是著名的 Linux `conntrack` UDP 竞争 + `ndots:5` 问题！K8s Pod 默认 `/etc/resolv.conf` 配置 `ndots:5`，解析 `api.stripe.com`（只有 2 个点 < 5）时会先依次拼接 4 个集群内部后缀发大量无用 A/AAAA 查询，若同一 Socket 并发发 A 和 AAAA 记录在内核 `nf_conntrack` 表插入冲突丢包，DNS 客户端就会硬等 5 秒超时重试！解法：在 `dnsConfig` 配置 `options: [{name: ndots, value: "2"}, {name: single-request-reopen}]` 或在域名末尾加根点（FQDN）并部署 NodeLocal DNSCache。'
                }
              ]
            }
          ]
        }
      ]
    },

    // ==================== Chapter 15 ====================
    {
      id: 'net-linux-io-netty',
      title: '15. Linux 网络 I/O 模型、epoll 零拷贝与 Java Netty 原理',
      difficulty: '专家',
      readTime: '28 分钟',
      summary: '打通操作系统的最后一公里：从 C10K 问题、select/poll/epoll/io_uring 内核数据结构、sendfile 零拷贝到 Netty 主从 Reactor 与堆外 ByteBuf。',
      tags: ['epoll', 'io_uring', '零拷贝', 'sendfile', 'Netty', 'Reactor'],
      books: ['《Netty实战》Ch.1-Ch.7', '《UNIX网络编程 卷1》Ch.6', 'Linux Kernel Documentation (io_uring)'],
      enterpriseContext: '为什么单台 Redis/Nginx/Netty 能轻松扛住 10 万+ 并发长连接？为什么 Kafka 每秒能以数 GB 吞吐向消费者发数据而 CPU 极低？秘密全在 epoll 多路复用、零拷贝与 Reactor 架构里。',
      sections: [
        {
          id: 'sec-1',
          heading: '一、从 BIO 到 epoll 与新一代异步王者 io_uring',
          blocks: [
            {
              type: 'text',
              content: '一次网络 `read()` 包含两个阶段：**① 等待网卡数据到达并 DMA 写入内核 Socket 缓冲区**；**② 将数据从内核缓冲区拷贝到用户态进程内存**。传统 BIO（一连接一线程）在 1 万并发连接下就要开 1 万个 OS 线程（光线程栈就吃掉 10GB 内存，上下文切换直接打死 CPU）。\n\nI/O 多路复用（`select` / `poll` / `epoll`）让**单线程就能同时监听数万个 Socket fd 的就绪事件**，但三者在内核实现上存在代际鸿沟：'
            },
            {
              type: 'table',
              title: 'select vs poll vs epoll vs Linux io_uring 内核机制对比',
              headers: ['模型', '最大 fd 限制', '事件查找复杂度', '内核数据结构与核心瓶颈', '典型代表'],
              rows: [
                ['`select`', '硬编码 1024 (`FD_SETSIZE`)', 'O(N) 每次全量扫描', '每次调用都把全部 fd 位图从用户态拷贝到内核态，醒来再全表遍历', '老旧跨平台工具'],
                ['`poll`', '无硬限制（链表/数组）', 'O(N) 每次全量扫描', '解决 1024 上限，但仍需全量拷贝与线性轮询', '中小连接数工具'],
                ['`epoll`', '无（受系统 `ulimit -n` 限制，轻松百万级）', '**O(1)** 仅返回活跃 fd', '内核用**红黑树**管理全部监控 fd（增量 `epoll_ctl`），NIC 中断回调将就绪 fd 挂入**双向就绪链表 `rdllist`**，`epoll_wait` 直接 O(1) 取走！', 'Nginx、Redis、Netty、Go netpoller'],
                ['`io_uring` (Linux 5.1+)', '无限制', 'O(1) 且**近似零系统调用**', '用户态与内核态共享**提交环 (SQ) 与完成环 (CQ)** 内存，真·异步非阻塞支持磁盘文件与网络统一异步！', 'PostgreSQL 18、Netty `IoUringIoHandler`、ScyllaDB']
              ]
            },
            {
              type: 'callout',
              variant: 'info',
              title: 'ℹ️ epoll 水平触发 (LT) vs 边缘触发 (ET) 的工程取舍',
              content: '- **LT（Level-Triggered，默认）**：只要 Socket 读缓冲区还有未读完的数据，`epoll_wait` 每次都会继续通知你，编程安全容错高（JDK NIO 默认 LT）。\n- **ET（Edge-Triggered）**：仅在缓冲区状态从「空→非空」跳变那一瞬间通知一次！必须配合**非阻塞 Socket + `while` 循环读到返回 `EAGAIN`**，否则剩余数据将永久饿死。Nginx 和 Netty Native `EpollEventLoopGroup` 采用 ET 以减少重复唤醒开销。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、Zero-Copy 零拷贝：Kafka 与 Netty 飙出 GB/s 吞吐的秘诀',
          blocks: [
            {
              type: 'text',
              content: '传统静态文件/消息分发写法 `read(fileFd, buf)` + `write(sockFd, buf)` 会触发 **4 次上下文切换 + 4 次数据拷贝**（其中 2 次是极其浪费 CPU 算力与内存带宽的「内核态 ↔ 用户态」来回搬运）。\n\n通过 Linux `sendfile()` 配合支持 **DMA Scatter-Gather（分散/聚集）** 的现代网卡，数据压根不经过用户态内存，也不需要 CPU 参与拷贝！仅需 **2 次上下文切换 + 2 次纯 DMA 拷贝**（CPU 零拷贝！），这正是 **Kafka `FileRecords.transferTo()`** 和 **Netty `DefaultFileRegion`** 实现超低 CPU 满网卡跑满千兆/万兆带宽的杀手锏！'
            },
            {
              type: 'diagram',
              title: '图 15-1：传统 read+write (4次拷贝) vs sendfile + DMA Gather (0次 CPU 拷贝)',
              content: `[传统 read() + write()]  4次上下文切换 | 2次DMA拷贝 + 2次CPU拷贝
磁盘 --(DMA)--> 内核PageCache --(CPU拷贝)--> 用户态buf --(CPU拷贝)--> Socket缓冲区 --(DMA)--> 网卡

[mmap() + write()]       4次上下文切换 | 2次DMA拷贝 + 1次CPU拷贝 (RocketMQ CommitLog 采用 mmap!)
磁盘 --(DMA)--> 内核PageCache <===(虚拟地址共享)===> 用户进程
                    |
                    +--(CPU拷贝)--> Socket缓冲区 --(DMA)--> 网卡

[sendfile() + SG-DMA]    2次上下文切换 | 2次DMA拷贝 + 0次CPU拷贝 (Kafka / Nginx sendfile on / Netty FileRegion!)
磁盘 --(DMA)--> 内核PageCache --(仅传递地址+长度描述符)--> Socket缓冲区
                    |
                    +------------(DMA 直接读取并发往)--------------> 网卡`
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、Java Netty 主从 Reactor 线程模型与 ByteBuf 内存治理',
          blocks: [
            {
              type: 'text',
              content: 'Netty 之所以统治整个 Java 后端通信生态（Dubbo、RocketMQ、Spring WebFlux、Elasticsearch、Redisson、gRPC-Java），核心靠四大工程设计：\n1. **主从 Reactor 多线程模型**：`BossGroup`（通常仅 1 线程）专职 `accept()` 接收新连接并派发；`WorkerGroup`（默认 `CPU核数 × 2`）每条 `EventLoop` 绑定独立 `Selector/epoll`，一条 `Channel` 终身只绑定同一个 `EventLoop`，天然避免多线程并发读写同一个 Socket 的锁竞争！\n2. **池化堆外直接内存（`PooledDirectByteBuf`）**：基于类似 `jemalloc` 的 Arena/Chunk/Page/Subpage 内存池复用堆外内存，既减少一次堆内→堆外拷贝，又大幅减轻 JVM GC 压力。\n3. **零拷贝视图（CompositeByteBuf / slice / duplicate）**：协议头与协议体逻辑合并，不复制底层字节数组。\n4. **TCP 粘包/拆包编解码器**：TCP 是无边界字节流，必须用 `LengthFieldBasedFrameDecoder` 按长度字段精准切帧。'
            },
            {
              type: 'code',
              lang: 'java',
              title: '企业级 Netty 服务端标准管道模板（防阻塞 EventLoop + 防粘包 + 心跳）',
              content: `EventLoopGroup bossGroup = new NioEventLoopGroup(1);
EventLoopGroup workerGroup = new NioEventLoopGroup(); // 默认 CPU * 2
// 独立业务线程池：绝不允许在 Worker EventLoop 里直接查 MySQL 或调阻塞 RPC！
EventExecutorGroup bizGroup = new DefaultEventExecutorGroup(64);

ServerBootstrap bootstrap = new ServerBootstrap()
    .group(bossGroup, workerGroup)
    .channel(NioServerSocketChannel.class)
    .option(ChannelOption.SO_BACKLOG, 4096)
    .childOption(ChannelOption.TCP_NODELAY, true)
    .childOption(ChannelOption.ALLOCATOR, PooledByteBufAllocator.DEFAULT)
    .childHandler(new ChannelInitializer<SocketChannel>() {
        @Override
        protected void initChannel(SocketChannel ch) {
            ch.pipeline()
              .addLast(new IdleStateHandler(60, 0, 0)) // 60s 读空闲触发断开僵尸连接
              .addLast(new LengthFieldBasedFrameDecoder(4 * 1024 * 1024, 12, 4, 0, 0))
              .addLast(new ProtocolCodec())
              .addLast(bizGroup, new BusinessRpcHandler()); // 耗时业务切到 bizGroup！
        }
    });`
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、Netty 线上排障与 I/O 深度追问',
          blocks: [
            {
              type: 'qa',
              items: [
                {
                  q: '为什么说「在 Netty Worker EventLoop 线程里执行一次 200ms 的 JDBC 数据库查询」是灾难？',
                  a: '因为 1 个 `Worker EventLoop` 线程往往复用管理着数千条活跃 TCP 连接！如果某一条连接的 Handler 里执行了 200ms 阻塞调用，这条 EventLoop 上挂载的**其余几千条正常连接将全部卡死 200ms 无法读写**，引发全站 RT 雪崩和心跳超时断连。任何阻塞操作必须交由独立业务线程池（或 Java 21/25 虚拟线程执行器）异步处理，完成后再调用 `ctx.writeAndFlush()` 写回。'
                },
                {
                  q: 'Kafka 为什么选 `sendfile`，而 RocketMQ 选 `mmap + write`？',
                  a: '因为架构需求不同：`sendfile` 数据完全不进用户态，追求极致吞吐但**无法在应用层读取或改写消息体**，恰好匹配 Kafka 顺序批量拉取原始字节块的定位；而 RocketMQ 需要支持事务消息回查、Tag 过滤和按 Key 索引，且单条消息体较小，使用 `mmap`（配合 1GB 定长 CommitLog 文件）既减少了一次拷贝又能在用户态灵活读取解析，但代价是小文件多或内存紧张时易触发缺页中断（Page Fault）。'
                }
              ]
            }
          ]
        }
      ]
    },

    // ==================== Chapter 16 ====================
    {
      id: 'net-enterprise-gateway-troubleshoot',
      title: '16. 企业微服务网络架构：负载均衡、gRPC 与生产抓包排障',
      difficulty: '专家',
      readTime: '26 分钟',
      summary: '直击微服务集群真实网络痛点：L4/L7 负载均衡本质、K8s IPVS/Cilium、gRPC 在 L4 下的单 Pod 热点倾斜陷阱，以及 tcpdump/ss/curl 生产抓包军火库。',
      tags: ['L4/L7负载均衡', 'gRPC', 'K8s网络', 'tcpdump', 'ss', '排障手册'],
      books: ['《高性能Nginx》', '《gRPC与云原生应用开发》', '《Systems Performance (2nd Ed)》Brendan Gregg'],
      enterpriseContext: '微服务扩容到 10 个 Pod，为什么监控显示 90% 的 gRPC 流量依然全打在最早启动的那 1 台 Pod 上？线上偶发超时，究竟是客户端超时、Nginx 504 还是后端没回包？掌握这套网络排障军火库，5 分钟一锤定音！',
      sections: [
        {
          id: 'sec-1',
          heading: '一、L4 vs L7 负载均衡与 K8s Service 转发演进',
          blocks: [
            {
              type: 'text',
              content: '企业流量入口普遍采用 **L4（传输层，如 LVS DR/FULLNAT、云厂商 NLB）+ L7（应用层，如 Nginx、Envoy、Apache APISIX）** 双层架构：L4 扛住百万级并发转发与 DDoS，L7 负责 TLS 卸载、路径路由、限流熔断与灰度发布。'
            },
            {
              type: 'table',
              title: 'L4 负载均衡 vs L7 负载均衡核心对比',
              headers: ['维度', 'L4 负载均衡 (LVS / NLB / K8s IPVS)', 'L7 负载均衡 (Nginx / Envoy / APISIX)'],
              rows: [
                ['工作层级', '传输层（仅解析 IP + Port 四元组）', '应用层（终止客户端 TCP，解析 HTTP Path / Header / gRPC Frame）'],
                ['转发粒度', '**按连接（Per-Connection）**转发', '**按请求（Per-Request）**转发'],
                ['吞吐与延迟', '极高（LVS DR 模式响应包甚至直接绕过 LB 返回客户端！）', '略低于 L4（需维持两段独立 TCP 连接并解包序列化）'],
                ['对 HTTP/2 & gRPC 影响', '⚠️ **致命坑**：长连接建立后所有后续请求全绑定死在同一台后端 Pod！', '✅ 完美支持 HTTP/2 拆帧后按单次 RPC 请求均匀分发到不同后端！']
              ]
            },
            {
              type: 'callout',
              variant: 'danger',
              title: '🚨 经典大厂事故：K8s ClusterIP Service + gRPC 扩容无效（单点打爆）',
              content: 'K8s 默认 `Service (ClusterIP)` 是基于 `iptables` 或 `IPVS` 的 **L4 负载均衡**！当 Java 客户端通过 gRPC（基于 HTTP/2 单条持久 TCP 连接多路复用）调用下游 Service 时，首次建连被 L4 分配到 Pod-1 后，后续 100 万次请求全复用这一条 TCP 连接全打给 Pod-1！哪怕把下游扩容到 20 个 Pod，新 Pod 流量依然是 0！\n\n**企业三大正解**：① 部署 L7 代理 / Service Mesh（Envoy / Istio）做 Per-Request 均衡；② 使用 K8s **Headless Service (`clusterIP: None`)** 配合 gRPC 客户端 `round_robin` 负载均衡 + `maxConnectionAge` 定期优雅重连；③ 使用 xDS 控制面直连。'
            }
          ]
        },
        {
          id: 'sec-2',
          heading: '二、生产网络排障四大金刚：ss、tcpdump、curl 与 mtr',
          blocks: [
            {
              type: 'text',
              content: '面对分布式微服务间的「甩锅大赛」（调用方说你超时，被调方说根本没收到请求，运维说网络正常），**抓包与内核态统计是唯一不会撒谎的裁判**！掌握以下 4 条高频生产命令，90% 的网络悬案 5 分钟内水落石出：'
            },
            {
              type: 'code',
              lang: 'bash',
              title: '一线后端工程师必备生产网络排障命令速查表',
              content: `# 1. 【一眼看清连接状态分布】定位 TIME_WAIT 爆炸或 CLOSE_WAIT 泄漏（比 netstat 快百倍！）
ss -tan | awk 'NR>1 {++S[$1]} END {for (a in S) print a, S[a]}'
# 定位具体哪个 Java 进程堆积了 CLOSE_WAIT
ss -antp state close-wait

# 2. 【精准定位网络耗时在哪一段】DNS / TCP建连 / TLS / 服务端计算 TTFB
curl -o /dev/null -s -w "dns=%{time_namelookup}s conn=%{time_connect}s tls=%{time_appconnect}s ttfb=%{time_starttransfer}s total=%{time_total}s\\n" https://api.example.com/health

# 3. 【生产级安全抓包】抓取 8080 端口异常 RST 或慢请求，限制包数量防打爆磁盘！
tcpdump -i any -nn -s 0 'port 8080 and (tcp[tcpflags] & (tcp-rst|tcp-syn) != 0)' -c 500 -w /tmp/rst_diag.pcap

# 4. 【跨机房/公网丢包路由定位】持续追踪每一跳的丢包率与抖动（强于 ping/traceroute）
mtr -n -r -c 30 api.payment-gateway.com`
            }
          ]
        },
        {
          id: 'sec-3',
          heading: '三、微服务超时治理铁律：ConnectTimeout vs ReadTimeout 与重试风暴',
          blocks: [
            {
              type: 'text',
              content: 'Java 微服务中最常见的连环雪崩，源于「没设超时」或「下游超时设置得比上游更长 + 无节制重试」：'
            },
            {
              type: 'list',
              ordered: false,
              title: '企业级微服务网络超时与重试 4 大铁律',
              items: [
                '**严格区分两个超时**：`ConnectTimeout`（TCP 建连超时）通常设 **500ms~1s**（内网正常建连 < 2ms，超过 1s 必是丢包/宕机）；`ReadTimeout`（等待业务响应超时）按接口 P99.9 设定（如 2s~5s），**严禁使用默认的 0（无限等待）**！',
                '**超时预算逐层传递（Deadline Propagation）**：网关总超时 3s → A 耗时 0.8s 调 B 时只应传剩余 2.2s Deadline（gRPC 原生支持 `grpc-timeout` Header），避免客户端早已放弃而底层仍在白白烧 DB CPU。',
                '**只对幂等操作重试 + 指数退避 + 随机抖动（Exponential Backoff with Jitter）**：非幂等扣款/下单绝不可盲目自动重试；且重试必须加随机 Jitter，否则全网客户端在同一毫秒齐刷刷重试会制造**重试风暴（Retry Storm）**直接把半死不活的下游彻底打死！',
                '**Nginx 502 vs 504 一秒分辨**：**502 Bad Gateway** = 后端进程崩了/拒绝连接/提前发了 RST；**504 Gateway Timeout** = 连上了但后端在 `proxy_read_timeout` 内没回完响应。'
              ]
            }
          ]
        },
        {
          id: 'sec-4',
          heading: '四、高频架构追问',
          blocks: [
            {
              type: 'qa',
              items: [
                {
                  q: 'Java HTTP 客户端调用下游时，服务端日志显示请求已经执行成功，客户端却报 `SocketTimeoutException: Read timed out`，该怎么处理？',
                  a: '这属于经典的**不确定状态（Unknown State）**！数据包可能已落库但响应包在回程丢失或超过 ReadTimeout。如果是查询类幂等接口，可直接带退避重试；如果是支付/下单等写操作，**绝对不能默认当作失败直接重发一笔新单**！必须携带同一份全局唯一 `idempotency_key` 调用下游的「状态查单接口」或幂等重试接口，确认真实终态后再推进状态机。'
                },
                {
                  q: '为什么容器集群越来越流行用 eBPF (Cilium) 取代传统的 kube-proxy iptables？',
                  a: '当 K8s 集群达到 5,000+ Service 时，传统 `iptables` 会生成数万条线性匹配规则，每个数据包都要 O(N) 逐条遍历且每次 Pod 扩缩容全量刷新规则耗时数秒；而 **eBPF (Cilium)** 直接在 Linux 内核 Socket 层与 XDP/TC 钩子通过 O(1) 哈希 Map 完成路由与网络策略过滤，甚至能绕过部分内核 TCP/IP 协议栈（Socket-level LB），大幅降低 Pod 间通信延迟与 CPU 占用。'
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  exercises: [
    // Ch 13 (5 exercises)
    {
      id: 'ex-m4-01',
      chapterId: 'net-tcp-internals',
      type: 'single',
      difficulty: '高级',
      tags: ['TCP', 'Accept队列', 'Linux'],
      source: '《TCP/IP详解》+ 生产排障',
      question: '某 Spring Boot 服务在大促秒杀峰值期间出现大量客户端 1 秒建连超时，`netstat -s` 显示 `listen queue of a socket overflowed` 暴涨。运维已将 `net.core.somaxconn` 调大到 8192，但 `ss -lnt` 仍显示该端口 `Send-Q` 仅为 `100`。最可能的原因是？',
      options: [
        'Linux 内核限制了单端口最大连接数不能超过 100',
        '全连接队列上限为 `min(somaxconn, 应用层 listen backlog)`，Spring Boot Tomcat 默认 `server.tomcat.accept-count=100` 未同步调大',
        '客户端没有开启 `TCP_NODELAY`',
        '服务器内存不足导致半连接队列缩容'
      ],
      answer: 1,
      hint: '全连接队列上限同时受内核参数和应用层 `listen(fd, backlog)` 参数制约。',
      explanation: 'Linux 全连接队列实际大小 = `min(net.core.somaxconn, backlog)`。Tomcat 默认 `accept-count=100`，若不同步调大应用层配置，光调内核 `somaxconn` 根本不会扩大 `Send-Q`！'
    },
    {
      id: 'ex-m4-02',
      chapterId: 'net-tcp-internals',
      type: 'single',
      difficulty: '高级',
      tags: ['CLOSE_WAIT', 'TIME_WAIT', '排障'],
      source: '大厂真实线上事故',
      question: '监控告警某 Java 订单服务机器上出现 **3,800 个 `CLOSE_WAIT` 状态连接** 且持续不减少，最终触发 `Too many open files`。以下判断最准确的是？',
      options: [
        '对端服务主动关闭了连接，但当前 Java 进程代码漏掉了关闭 Socket/HttpResponse（或线程卡死未执行 `close()`）',
        '当前 Java 服务频繁主动发起短连接关闭导致 2MSL 等待堆积',
        '立即在 Linux 中开启 `net.ipv4.tcp_tw_reuse=1` 即可彻底解决',
        '这是正常的 TCP Keepalive 保活连接，调大 `ulimit -n` 即可忽略'
      ],
      answer: 0,
      hint: '牢记谁进入 `CLOSE_WAIT`、谁进入 `TIME_WAIT`。',
      explanation: '`CLOSE_WAIT` 位于被动关闭方：对端已经发来 `FIN` 且内核已回 `ACK`，等待本机应用层调用 `close()` 发送自己的 `FIN`。线上出现大量 `CLOSE_WAIT` 几乎 100% 是代码资源泄漏（如 `CloseableHttpResponse` 未放 `try-with-resources`）或业务线程阻塞，与 `tcp_tw_reuse` 毫无关系！'
    },
    {
      id: 'ex-m4-03',
      chapterId: 'net-tcp-internals',
      type: 'code',
      difficulty: '高级',
      tags: ['TCP_NODELAY', '40ms延迟', 'Netty'],
      source: '《TCP/IP详解》Nagle + Delayed ACK 实战',
      question: '某 Java Netty RPC 客户端采用先发包头再发包体的写模式，线上出现极其规律的 **40ms RT 毛刺**。请在下方空白处填入正确的 Netty `ChannelOption` 常量名以禁用 Nagle 算法根治该问题：',
      code: 'Bootstrap b = new Bootstrap();\nb.option(ChannelOption.___________, true);',
      codeLang: 'java',
      placeholder: '例如：TCP_NODELAY',
      acceptedAnswers: ['TCP_NODELAY', 'ChannelOption.TCP_NODELAY'],
      solutionCode: 'Bootstrap b = new Bootstrap();\nb.option(ChannelOption.TCP_NODELAY, true);',
      hint: '禁用 Nagle 算法让小包无延迟立即发送的 Socket 选项名。',
      explanation: 'Nagle 算法扣留第二个小包等待 ACK，而对端 Linux Delayed ACK 恰好硬等 40ms 捎带确认，形成 40ms 互等延迟。开启 `ChannelOption.TCP_NODELAY = true`（禁用 Nagle）即可瞬间根除。'
    },
    {
      id: 'ex-m4-04',
      chapterId: 'net-tcp-internals',
      type: 'multi',
      difficulty: '高级',
      tags: ['TCP', '拥塞控制', 'BBR'],
      source: '《计算机网络：自顶向下方法》Ch.3',
      question: '关于 TCP 流量控制与拥塞控制（Cubic vs BBR），以下哪些说法是正确的？（多选）',
      options: [
        '实际允许的在途发送窗口上限为 `min(cwnd, rwnd)`，同时受拥塞窗口与对端接收窗口限制',
        'Reno/Cubic 发生超时重传 (RTO) 时，通常比收到 3 个重复 ACK 更保守：会把 `cwnd` 直接重置为 1 MSS',
        'Google BBR 通过持续测量瓶颈带宽与最小 RTT 将在途字节控制在 BDP 附近，避免填满路由器队列（Bufferbloat）',
        '只要链路出现 1% 的随机无线丢包，BBR 也会像 Reno 一样立刻把发送窗口减半'
      ],
      answer: [0, 1, 2],
      hint: 'BBR 不以丢包作为唯一拥塞信号。',
      explanation: 'A/B/C 均正确；D 错误，BBR 基于带宽与 RTT 建模而非丢包反馈，因此在存在轻度随机丢包（如跨洲/弱网/移动网络）的链路上吞吐远超 Cubic/Reno。'
    },
    {
      id: 'ex-m4-05',
      chapterId: 'net-tcp-internals',
      type: 'scenario',
      difficulty: '专家',
      tags: ['TIME_WAIT', 'Nginx', '端口耗尽'],
      source: '生产网关压测复盘',
      question: '【生产故障演练】大促压测时，Nginx 反向代理到后端 Java 集群 QPS 升至 15,000 后突然出现大量 502，错误日志报 `connect() to 10.0.1.8:8080 failed (99: Cannot assign requested address)`，同时 `ss -tan` 显示 Nginx 上存在 **28,000 个 `TIME_WAIT`**。请勾选正确的根因分析与治理方案：',
      checklist: [
        { text: 'Nginx 默认对 upstream 使用 HTTP/1.0 短连接，每次转发结束主动关闭导致临时端口在 2MSL(60s) 内耗尽', isKey: true },
        { text: '在 Nginx `upstream` 块配置 `keepalive 128;`，并在 `location` 强制配置 `proxy_http_version 1.1;` 与 `proxy_set_header Connection "";`', isKey: true },
        { text: '在公网 NAT 网关前后的服务器上开启已废弃的 `net.ipv4.tcp_tw_recycle=1`', isKey: false },
        { text: '适当拓宽本地临时端口范围 `net.ipv4.ip_local_port_range="10000 65000"` 并按需开启 `net.ipv4.tcp_tw_reuse=1`', isKey: true },
        { text: '在 Nginx 与后端之间增加多个后端 IP/端口分摊四元组端口空间（若连接池仍打满）', isKey: true }
      ],
      hint: '永远不要开启 `tcp_tw_recycle`，而应优先用长连接池消除短连接风暴。',
      explanation: '同一对 `(Nginx IP, Backend IP, 8080)` 仅有约 28,000 个默认临时端口（32768~60999），每秒 500+ 短连接就能在 60s 内耗光全部端口！开启 upstream keepalive 复用长连接是治本之道。'
    },

    // Ch 14 (5 exercises)
    {
      id: 'ex-m4-06',
      chapterId: 'net-http-tls-quic',
      type: 'single',
      difficulty: '高级',
      tags: ['HTTP/2', 'HTTP/3', 'QUIC', '队头阻塞'],
      source: 'RFC 9114 (HTTP/3)',
      question: 'HTTP/2 引入了二进制分帧和多路复用，但为什么在丢包率较高的移动弱网下有时反而比 HTTP/1.1 更卡，促使工业界推出基于 UDP 的 HTTP/3 (QUIC)？',
      options: [
        'HTTP/2 不支持加密传输，被运营商限速',
        'HTTP/2 所有并发 Stream 复用同一条底层 TCP 连接，一旦发生单个 TCP 丢包，内核 TCP 按序交付机制会阻塞整条连接上的所有其他 Stream（TCP 传输层队头阻塞）',
        'HTTP/2 的 HPACK 头部压缩比明文更大',
        'HTTP/2 每次请求都需要重新做一次 TCP 三次握手'
      ],
      answer: 1,
      hint: '区分应用层 HOL 与传输层 TCP HOL。',
      explanation: 'HTTP/2 消除了 HTTP/1.1 的应用层 HOL，却把所有流绑死在一条 TCP 字节流上，放大了 TCP 传输层 HOL 阻塞；HTTP/3 (QUIC) 在 UDP 上实现各 Stream 独立丢包重传，彻底根除队头阻塞。'
    },
    {
      id: 'ex-m4-07',
      chapterId: 'net-http-tls-quic',
      type: 'multi',
      difficulty: '中级',
      tags: ['TLS 1.3', 'HTTPS', '密码学'],
      source: 'RFC 8446 (TLS 1.3)',
      question: '与 TLS 1.2 相比，现代企业全站升级到 **TLS 1.3** 带来的核心安全与性能改进包括哪些？（多选）',
      options: [
        '完整握手从 2-RTT 缩短至 **1-RTT**（客户端在 ClientHello 直接携带 ECDHE KeyShare），大幅降低首包延迟',
        '彻底废弃不具备前向安全性（PFS）的静态 RSA 密钥交换与弱加密套件（如 RC4、SHA-1、CBC 模式）',
        '从 `ServerHello` 之后的服务器证书等握手消息即开始加密传输，减少明文元数据泄露',
        'TLS 1.3 完全用非对称加密传输后续所有 HTTP 报文正文，不再使用对称加密'
      ],
      answer: [0, 1, 2],
      hint: 'HTTPS 传输海量业务数据始终采用高速对称加密（AEAD：AES-GCM / ChaCha20）。',
      explanation: 'A/B/C 是 TLS 1.3 最具代表性的三大飞跃；D 错误，非对称加密计算开销大数百倍，TLS 1.3 握手后所有应用数据均用 AEAD 对称算法加密。'
    },
    {
      id: 'ex-m4-08',
      chapterId: 'net-http-tls-quic',
      type: 'code',
      difficulty: '高级',
      tags: ['JVM', 'DNS缓存', '高可用'],
      source: '云原生 RDS 主备切换故障复盘',
      question: '云数据库 RDS 主库宕机并自动将域名切换到新主库 IP，但 Java 微服务仍持续缓存旧 IP 导致故障迟迟不恢复。请填入正确的 JVM Security 属性名，将正向 DNS 解析缓存 TTL 限制为 10 秒：',
      code: 'java.security.Security.setProperty("______________________", "10");',
      codeLang: 'java',
      placeholder: '例如：networkaddress.cache.ttl',
      acceptedAnswers: ['networkaddress.cache.ttl', 'sun.net.inetaddr.ttl'],
      solutionCode: 'java.security.Security.setProperty("networkaddress.cache.ttl", "10");',
      hint: '位于 `java.security` 中的 `networkaddress.cache.*` 属性。',
      explanation: '将 `networkaddress.cache.ttl` 设为较小值（如 `10` 秒），并配合 HikariCP 合理 `maxLifetime` 与连接存活探测，才能保证云数据库/ALB 域名切换时 Java 服务秒级感知新 IP。'
    },
    {
      id: 'ex-m4-09',
      chapterId: 'net-http-tls-quic',
      type: 'single',
      difficulty: '高级',
      tags: ['QUIC', '连接迁移'],
      source: '《计算机网络：自顶向下方法》',
      question: '用户在电梯口从公司 Wi-Fi 切换到 5G 蜂窝网络时，客户端 IP 地址发生了变化。HTTP/3 (QUIC) 为什么能保持视频通话或下载不断连？',
      options: [
        'UDP 协议本身自动在路由器层面维护了 IP 映射表',
        'QUIC 不再用（源IP, 源端口, 目的IP, 目的端口）四元组标识连接，而是使用独立的 **Connection ID** 标识会话，支持无缝连接迁移',
        '手机操作系统欺骗服务器保持旧 Wi-Fi IP 不变',
        'QUIC 会提前在 5G 网卡上建立备用 TCP 连接'
      ],
      answer: 1,
      hint: 'TCP 强绑定四元组，而 QUIC 在协议头中设计了新的逻辑连接标识。',
      explanation: 'QUIC 引入 64-bit（可变长）Connection ID 解耦底层 IP/端口变化，移动网络切换时只要携带相同 Connection ID 并完成轻量路径验证，会话即可零中断无缝迁移！'
    },
    {
      id: 'ex-m4-10',
      chapterId: 'net-http-tls-quic',
      type: 'scenario',
      difficulty: '专家',
      tags: ['K8s', 'DNS', '5秒延迟'],
      source: 'Kubernetes 生产网络经典疑难杂症',
      question: '【生产故障演练】部署在 Kubernetes 集群内的 Java 支付服务调用外部银行 HTTPS 接口时，P50 仅 80ms，但 P99 频繁出现极其规整的 **5.08 秒** 延迟尖刺！抓包发现偶尔出现 DNS 查询超时重试。请勾选正确的根因与根治措施：',
      checklist: [
        { text: 'K8s 默认 `ndots:5` 导致解析外部域名（如 `pay.bank.com`）被反复追加集群内部 search 域，并发 A/AAAA 查询在 Linux `conntrack` 发生哈希竞争丢包，触发 glibc 默认 5 秒 DNS 重试', isKey: true },
        { text: '在集群部署 **NodeLocal DNSCache**（将 UDP DNS 转为节点本地缓存 + 上游 TCP 复用），彻底规避跨节点 UDP conntrack 丢包', isKey: true },
        { text: '适当将 Pod `dnsConfig` 的 `ndots` 降为 `2` 并启用 `single-request-reopen`（或对外部域名使用带根点的 FQDN 如 `pay.bank.com.`）', isKey: true },
        { text: '把 Java 服务的 `ReadTimeout` 改成 30 秒，让所有请求都能忍受 5 秒卡顿', isKey: false }
      ],
      hint: '5 秒是 Linux DNS resolver 默认单次超时时间，K8s 集群中高频与 `ndots:5` 和 `nf_conntrack` UDP 并发插入竞争有关。',
      explanation: '「规整的 5 秒毛刺」在 K8s 中几乎是 DNS `conntrack` 丢包的身份证！通过 NodeLocal DNSCache + 调优 `ndots` + `single-request-reopen` 可将其降至 0。'
    },

    // Ch 15 (5 exercises)
    {
      id: 'ex-m4-11',
      chapterId: 'net-linux-io-netty',
      type: 'single',
      difficulty: '高级',
      tags: ['epoll', 'select', 'Linux内核'],
      source: '《UNIX网络编程》+ Linux 内核源码',
      question: '面对 10 万个长连接（其中同一毫秒只有 200 个连接有数据到达），`epoll` 相比 `select` 性能高出几个数量级的根本内核原因是？',
      options: [
        '`epoll` 内部开启了 10 万个内核线程并行监听每个 Socket',
        '`epoll` 使用红黑树增量管理 fd，并借助网卡中断回调机制将就绪 fd 自动加入双向就绪链表 `rdllist`，`epoll_wait` 只返回活跃的 200 个 fd（O(1)），无需每次全量拷贝与 O(N) 轮询',
        '`epoll` 直接绕过了 TCP 校验和计算',
        '`epoll` 使用了轮询间隔休眠 10ms 降低 CPU 占用'
      ],
      answer: 1,
      hint: '记住 `epoll` 的两大核心数据结构：红黑树 + 就绪回调链表。',
      explanation: '`select` 每次都要全量拷贝 10 万 fd 并 O(N) 扫描（且默认上限仅 1024）；`epoll` 通过 `epoll_ctl` 一次注册进内核红黑树，事件到达由驱动回调挂进 `rdllist`，复杂度只与活跃连接数相关。'
    },
    {
      id: 'ex-m4-12',
      chapterId: 'net-linux-io-netty',
      type: 'single',
      difficulty: '高级',
      tags: ['零拷贝', 'sendfile', 'Kafka'],
      source: '《Netty实战》+ Kafka 源码架构',
      question: '在支持 DMA Scatter-Gather 的现代 Linux 服务器上，Kafka Broker 通过 `FileChannel.transferTo()`（底层 `sendfile()`）向消费者发送磁盘日志文件，相比传统 `read() + write()` 减少了哪些开销？',
      options: [
        '数据完全不经过用户态内存，上下文切换从 4 次降为 **2 次**，CPU 参与的数据拷贝从 2 次降为 **0 次**（仅剩 2 次硬件 DMA 拷贝）',
        '省去了磁盘到内核 Page Cache 的第一次 DMA 拷贝',
        '省去了内核协议栈封装 TCP 头部的时间',
        '彻底绕过操作系统 Page Cache 直接让 Java 堆读写磁盘'
      ],
      answer: 0,
      hint: '零拷贝（Zero-Copy）的「零」指的是 **0 次 CPU 拷贝**！',
      explanation: '「零拷贝」是指 **CPU 零拷贝**（磁盘→PageCache 与 PageCache→网卡两次搬运全部由硬件 DMA 控制器完成，不占用宝贵的 CPU 周期，也不经过用户态缓冲区），极大降低了高吞吐消息中间件的 CPU 与内存带宽消耗。'
    },
    {
      id: 'ex-m4-13',
      chapterId: 'net-linux-io-netty',
      type: 'code',
      difficulty: '高级',
      tags: ['Netty', '粘包拆包', 'ByteBuf'],
      source: '《Netty实战》Ch.10',
      question: '自定义二进制 RPC 协议头格式为：`Magic(2B) + Version(1B) + Type(1B) + RequestId(8B) + BodyLength(4B) + Body(N Bytes)`。使用 Netty `LengthFieldBasedFrameDecoder` 解决 TCP 粘包/拆包时，第 2 个参数 `lengthFieldOffset`（长度字段偏移字节数）应填多少？',
      code: '// new LengthFieldBasedFrameDecoder(maxFrameLength, lengthFieldOffset, lengthFieldLength, lengthAdjustment, initialBytesToStrip)\nch.pipeline().addLast(new LengthFieldBasedFrameDecoder(4 * 1024 * 1024, ___, 4, 0, 0));',
      codeLang: 'java',
      placeholder: '请输入整数偏移字节数',
      acceptedAnswers: ['12'],
      solutionCode: 'ch.pipeline().addLast(new LengthFieldBasedFrameDecoder(4 * 1024 * 1024, 12, 4, 0, 0));',
      hint: '把 `BodyLength` 前面所有头部字段的字节数加起来：2 + 1 + 1 + 8 = ?',
      explanation: '`BodyLength` 之前依次有 Magic(2B) + Version(1B) + Type(1B) + RequestId(8B) = **12 字节**，因此 `lengthFieldOffset = 12`，`lengthFieldLength = 4`。'
    },
    {
      id: 'ex-m4-14',
      chapterId: 'net-linux-io-netty',
      type: 'multi',
      difficulty: '专家',
      tags: ['Netty', 'Reactor', '堆外内存'],
      source: 'Netty 企业生产最佳实践',
      question: '在生产环境使用 Java Netty 构建高并发网关或 RPC 框架时，以下哪些做法是必须遵守的最佳实践？（多选）',
      options: [
        '耗时 I/O 操作（如查询 MySQL/Redis、同步 HTTP 调用）绝不能直接写在 `WorkerGroup EventLoop` 线程中，应提交到独立业务线程池或虚拟线程',
        '使用池化堆外 `ByteBuf` 后，务必确保消费端正确调用 `ReferenceCountUtil.release(msg)`（或继承 `SimpleChannelInboundHandler` 自动释放），防止 DirectMemory OOM',
        '开发与预发环境可开启 `-Dio.netty.leakDetection.level=PARANOID`（生产用 `SIMPLE`）及时捕获堆外内存泄漏',
        '为了提升性能，把 `WorkerGroup` 线程数设为 2,000 个以应对 2,000 个并发长连接'
      ],
      answer: [0, 1, 2],
      hint: 'EventLoop 是非阻塞多路复用线程，不是一连接一线程！',
      explanation: 'A/B/C 是 Netty 线上稳定运行的铁律；D 严重违背 Reactor 原理，1 个 EventLoop 即可管理数千长连接，`WorkerGroup` 线程数通常设为 `CPU核数 × 2` 即可，开 2,000 个反而引发惨烈上下文切换。'
    },
    {
      id: 'ex-m4-15',
      chapterId: 'net-linux-io-netty',
      type: 'scenario',
      difficulty: '专家',
      tags: ['Netty', 'DirectMemory', 'EventLoop阻塞'],
      source: '真实网关线上故障复盘',
      question: '【生产故障演练】基于 Netty 的自研 API 网关上线新鉴权插件后，出现两个诡异现象：① 全站接口 P99 从 15ms 飙升到 1,800ms 且偶发心跳断连；② 运行 12 小时后容器被 K8s OOMKilled (Exit 137)，但 JVM 堆内存监控仅用了 30%。请勾选正确的诊断与修复方向：',
      checklist: [
        { text: '新鉴权插件直接在 `ChannelInboundHandler`（Worker EventLoop 线程）中发起了同步阻塞的 DB/HTTP 查权限调用，阻塞了同 EventLoop 上挂载的所有其他连接', isKey: true },
        { text: '新插件拦截或拷贝 `ByteBuf` 后发生异常分支提前 `return`，遗漏了 `ByteBuf.release()` 导致池化堆外内存持续泄漏触发容器 Exit 137', isKey: true },
        { text: '将鉴权插件的阻塞查询异步化（独立业务线程池/虚拟线程），在预发开启 `PARANOID` 内存泄漏检测并用 `try-finally` 保证 `ReferenceCountUtil.release()`', isKey: true },
        { text: '把 JVM `-Xmx` 从 2GB 调大到 8GB（超过容器 limit）就能彻底消灭堆外内存泄漏', isKey: false }
      ],
      hint: '堆内存仅占 30% 却触发容器 Exit 137，指向堆外 DirectByteBuf 泄漏；所有连接集体卡顿指向 EventLoop 阻塞。',
      explanation: 'EventLoop 阻塞 + `ByteBuf` 漏释放，并列 Netty 线上故障榜 Top 2！记住调大 `-Xmx` 反而压缩堆外空间，会加速容器 OOMKilled！'
    },

    // Ch 16 (5 exercises)
    {
      id: 'ex-m4-16',
      chapterId: 'net-enterprise-gateway-troubleshoot',
      type: 'single',
      difficulty: '高级',
      tags: ['gRPC', 'K8s', '负载均衡'],
      source: '云原生微服务架构实战',
      question: '某核心风控服务采用 gRPC (HTTP/2) 协议，部署在 K8s 默认 ClusterIP Service 后。大促前运维将副本数从 2 个扩容到 12 个，但压测发现 **95% 的流量仍全打在最早的 2 个 Pod 上**，新扩容的 10 个 Pod CPU 几乎为 0%。根本原因是？',
      options: [
        'K8s 调度器忘记给新 Pod 分配 IP 地址',
        'K8s 默认 ClusterIP 是 L4（按连接）负载均衡，而 gRPC 基于 HTTP/2 在客户端与最早建立的 2 条持久 TCP 连接上多路复用所有后续 RPC 请求，不再新建 TCP 连接',
        'gRPC Protobuf 序列化不支持多节点部署',
        'Java JVM 缓存了旧 Pod 的线程栈'
      ],
      answer: 1,
      hint: 'L4 负载均衡只看 TCP 连接，不管 HTTP/2 里面的单个 RPC 请求！',
      explanation: '这是云原生 gRPC 最经典的架构坑！必须引入 L7 代理（Envoy/Istio/APISIX）实现按请求均衡，或改用 Headless Service + 客户端负载均衡（`round_robin`）+ 服务端配置 `maxConnectionAge` 周期性优雅重连。'
    },
    {
      id: 'ex-m4-17',
      chapterId: 'net-enterprise-gateway-troubleshoot',
      type: 'code',
      difficulty: '中级',
      tags: ['tcpdump', '排障命令'],
      source: 'Linux 生产抓包手册',
      question: '线上排查某支付网关 443 端口偶发连接被强制重置（`Connection reset by peer`），请补全下面 `ss` 命令统计当前机器所有 TCP 连接处于各状态（ESTABLISHED / TIME-WAIT / CLOSE-WAIT 等）的数量分布：',
      code: '# 使用现代高速替代工具替代已过时的 netstat，查看所有 TCP 连接状态汇总\n____ -tan | awk \'NR>1 {++S[$1]} END {for (a in S) print a, S[a]}\'',
      codeLang: 'bash',
      placeholder: '请输入 2 字母 Linux 命令',
      acceptedAnswers: ['ss', 'ss -tan'],
      solutionCode: 'ss -tan | awk \'NR>1 {++S[$1]} END {for (a in S) print a, S[a]}\'',
      hint: 'iproute2 套件中通过 Netlink 直接读内核 Socket 表的 2 字母神器（Socket Statistics）。',
      explanation: '`ss`（Socket Statistics）通过 Netlink 直接读取内核态信息，面对 10 万+ 连接时毫秒级返回，而老旧的 `netstat` 遍历 `/proc/net/tcp` 甚至会卡死终端！'
    },
    {
      id: 'ex-m4-18',
      chapterId: 'net-enterprise-gateway-troubleshoot',
      type: 'single',
      difficulty: '中级',
      tags: ['Nginx', '502', '504'],
      source: '企业网关排障实战',
      question: '用户访问接口收到 Nginx 返回的 HTTP 状态码，以下关于 **502 Bad Gateway** 与 **504 Gateway Timeout** 的排障判断正确的是？',
      options: [
        '502 通常是下游后端进程挂了、拒绝连接、或处理中途发送了 `RST` 断开；504 则是连接已建立，但后端在 `proxy_read_timeout` 时间内未返回完整响应',
        '502 表示 Nginx 磁盘满了，504 表示用户浏览器断网了',
        '504 一定意味着后端没有收到请求，客户端可以放心自动重试扣款',
        '两者完全等价，只是 Nginx 随机返回'
      ],
      answer: 0,
      hint: '502 = 网关收到无效/断开响应；504 = 网关等待后端响应超时。',
      explanation: '504 时后端**极有可能已经收到请求且正在（或已经）落库成功**，绝不能对非幂等写接口盲目自动重试！'
    },
    {
      id: 'ex-m4-19',
      chapterId: 'net-enterprise-gateway-troubleshoot',
      type: 'multi',
      difficulty: '高级',
      tags: ['重试风暴', '超时治理', '高可用'],
      source: '《微服务架构设计模式》+ AWS 架构师指南',
      question: '设计高可用 Java 微服务 RPC/HTTP 调用链路的超时与重试策略时，以下哪些做法能有效防止级联雪崩？（多选）',
      options: [
        '为所有网络客户端显式配置合理的 `ConnectTimeout`（如 500ms~1s）与 `ReadTimeout`，严禁无限等待',
        '重试必须采用「指数退避 + 随机抖动（Exponential Backoff + Jitter）」并设置全局重试预算上限（Retry Budget）',
        '下游链路透传剩余 Deadline 超时时间，上游已超时放弃的请求及时中止下游无效计算',
        '在网关、服务 A、服务 B、服务 C 每一层都配置同步自动重试 3 次，以提高成功率'
      ],
      answer: [0, 1, 2],
      hint: '4 层链路每层重试 3 次，最底层承受的流量放大倍数是 `4^4 = 256` 倍！',
      explanation: '多层叠加重试会造成指数级**重试放大风暴**（Retry Amplification），瞬间彻底压垮已经处于亚健康的底层服务和数据库！通常只应在最外层调用方或明确受控的单一层配合幂等与退避抖动重试。'
    },
    {
      id: 'ex-m4-20',
      chapterId: 'net-enterprise-gateway-troubleshoot',
      type: 'scenario',
      difficulty: '专家',
      tags: ['跨机房排障', '全链路诊断'],
      source: '企业真实线上延迟排查演练',
      question: '【生产故障演练】某跨境电商 Java 服务调用海外支付网关接口，突然大面积报 `Read timed out`（设定 3s）。你在容器内运行 `curl -w` 输出：`dns=0.002s, conn=0.180s, tls=0.390s, ttfb=3.001s`。请勾选最精准的诊断结论与应急措施：',
      checklist: [
        { text: 'DNS (2ms) 与 TCP 建连 (180ms，跨洲正常 RTT) 均正常，问题精准定位在**支付网关服务端自身处理变慢**或**单次大响应丢包重传**导致 TTFB 超过 3s', isKey: true },
        { text: '利用 `mtr` 检查跨境链路丢包率，并联系支付渠道方提供 `traceId` 核查对方处理耗时', isKey: true },
        { text: '对超时订单标记为「支付处理中（PENDING）」并启动异步主动查单对账，**绝不直接判定失败触发重复扣款**', isKey: true },
        { text: '立即开启 HTTPS 连接池复用来消除重复的 `conn=180ms + tls=210ms` 握手开销（每次可省下近 400ms 延迟！）', isKey: true },
        { text: '这说明本机 DNS 服务器挂了，应该立刻重启 CoreDNS', isKey: false }
      ],
      hint: '`curl -w` 已经把每一层耗时切得明明白白：`dns=2ms`，`conn+tls=390ms`，真正卡到 3s 的是 `ttfb`！',
      explanation: '学会用 `curl -w` 把总延迟精准拆解为 DNS / TCP / TLS / TTFB 四段，就能在 10 秒内终结扯皮；同时跨境高 RTT 场景下，开启连接池长连接复用一次就能白赚 1-RTT TCP + 1-RTT TLS 约 350~400ms 延迟优化！'
    }
  ]
};
