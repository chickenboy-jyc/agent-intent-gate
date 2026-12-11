# agent-intent-gate

> **决定这一轮该不该动手，以及这次凭空新建文件到底有没有被授权。**
> 零依赖 · 23 tests（21 pass / 1 skip / 1 todo）· MIT · Node ≥ 18
>
> **3 个 fail-open 已修并转为常驻守卫，2 个仍开着**（1 个需产品决策，1 个需跨仓改造）。清单见 [已知洞](#已知洞哪些修了哪些还开着)。`npm run adversarial:strict` 现在是 10 绿 1 红 1 跳过。

从一起真实故障里抽出的最小判据：用户连说三次「把这份诊断报告存成 Word 文件」，文件一次都没生成。

---

## 十秒看懂

```bash
$ node src/demo.mjs "把这份诊断报告存成 Word 文件"
intent  : EXECUTE (artifact-save)
reason  : 落盘动词「存成」+ 文件类名词「Word 文件」，间距 3 字，不跨句
gate    : 交付授权 → 放行
skill   : file-write → allowed

$ node src/demo.mjs "为什么存成文件会失败？"
intent  : DIAGNOSE
reason  : 命中真疑问词「为什么」→ 只读调查，不走 artifact-save
gate    : 交付授权 → 不适用
skill   : file-write → blocked
```

---

## 死锁是怎么形成的

| 环节 | 发生了什么 |
|---|---|
| 用户说 | 「把这份诊断报告存成 Word 文件」 |
| ① 意图判定 | 句子里有「诊断/报告」→ 判成 **DIAGNOSE（只读调查）** → 写文件技能不放行 |
| ② 交付授权门 | 没有「帮我/给我」前缀，也没有「动词+量词」→ 判成「用户没让做」→ 再拦一道 |
| ③ 模型 | 把「被拦」翻译成人话：「要我现在整理成一份文案吗？」 |
| ④ 用户照说 | 说的还是那句同款句子 → 命中同一个洞 → 继续被拦 |
| ⑤ 收尾 | 验收要求「必须有文件」，但文件从来没被允许生成 → 永远 0 项通过 |

**教训：验收标准和权限门必须读同一份「交付授权」事实，否则它们会在用户看不到的地方互相否定。**

完整推演与演化过程见 [docs/story.md](docs/story.md)。

---

## 判据：只认结构，不猜意图

**落盘动词 + 文件类名词**，两者相距不超过 12 字、不跨句。命中即进入 `artifact-save` 档，意图判 `EXECUTE`，交付门同源放行。

- 落盘动词：存成 / 存为 / 保存成 / 另存为 / 存到 / 写到 / 写入 / 写成 / 导出成 / 导出到 / 整理成 / 做成 / 转成
- 文件类名词：文件 / 文档 / 报告 / 表格 / 文案 / 清单 / 方案 / 总结 / Word / PDF / Excel / PPT / md / 图片 / 截图 / 常见扩展名

**两条安全边界（都写进了测试）：**

1. **问原因不等于让我写**。句中含真疑问词（为什么/怎么/是否/什么）时不走这条：「为什么存成文件会失败？」仍判只读调查。
2. **不改既有契约**。动词表刻意不含「生成」：「生成一个活动说明文档」继续由既有的「动词+量词」判据负责。

---

## 快速开始

```bash
npm test                    # 21 pass + 1 skip + 1 todo
npm run adversarial         # 只看对抗用例
npm run adversarial:strict  # todo 也变真断言：10 绿 / 1 红 / 1 跳过
node src/demo.mjs "把这份诊断报告存成 Word 文件"   # → EXECUTE / 授权
node src/demo.mjs "为什么存成文件会失败？"        # → DIAGNOSE / 拒绝
node src/demo.mjs "不要存成 Word 文件"            # → 拒绝（GAP-1 已修）
node src/demo.mjs "可以，但不要生成文件"          # → 拒绝（GAP-2 已修）
node src/demo.mjs "能不能存成 PDF"                # → 拒绝（GAP-4 已修）
```

## 集成

```js
import { classifyIntent, isSkillAllowed, isDeliveryAuthorized, planAuthGate } from './src/intent-gate.js';
// CommonJS 用：const { classifyIntent, ... } = require('./src/intent-gate.js');

const intent = classifyIntent(userText);          // { mode, reason, signals }

// 1) 执行前的技能闸门
//    ⚠️ GAP-3：兜底档 default-execute 现在会走这里被放行，见「已知洞」
if (!isSkillAllowed(toolName, intent.mode).allowed) {
  return block('这一轮是 ' + intent.mode + '，不会改动环境的技能才放行');
}

// 2) 凭空新建交付物时的授权门
const gate = planAuthGate({
  skillName: toolName,
  pathExists: fs.existsSync(targetPath),
  userText,
  alreadyBlocked: taskState.authGateFired.has(toolName),
  alreadyGranted: taskState.deliveryAuthGranted,
  target: targetPath,
});
if (gate.blocked) return block(gate.directive);

// 3) 放行
```

---

## 设计取舍（都是踩过的坑）

| 取舍 | 原因 |
|---|---|
| `default-execute` 兜底档 ≠ 授权凭据 | 兜底表示「什么都没找到」，不能拿来证明「用户让我做」。授权门只认有证据的档位 |
| 同一技能只拦一次 | 否则用户回了「做吧」也过不去，变成反复追问的死循环 |
| 覆盖已有文件不归这道门管 | 这道门只管「凭空新建」，避免把「改自己的草稿」也拦死 |
| 反义疑问宁可判 QUESTION | 命中「要不要/是不是」时，宁可不动手（**「能不能」目前没实现，见下方 GAP-4**） |
| 判据要能被自己打红 | 测试含正例与反控（问原因、答非所问、陈述过去），删掉任何一条判据，对应测试必须变红 |

---

## 已知洞：哪些修了，哪些还开着

上面那排「设计取舍」讲的是我踩过的坑。这一节讲的是**这套判据自己身上的洞**——每条都能复现，修了的转成常驻守卫，没修的留着红。

```bash
npm test                    # 修好的洞作为守卫真跑；未修的以 todo 列出，不阻断
npm run adversarial         # 只看对抗用例
npm run adversarial:strict  # todo 也变真断言：当前 10 绿 / 1 红 / 1 跳过
```

| # | 输入 | 状态 | 根因（文件:行） | 修法 | 破坏性 |
|---|---|---|---|---|---|
| GAP-1 | `不要存成 Word 文件` | ✅ **已修** | `src/intent-gate.js:76` 否定动词表只有 `动手/改/做/写/执行/部署/动/生成`，不含落盘动词 | 否定词表补 `存成/保存为/导出成/整理成/转成/写入/做成` 等形态；刻意不收裸「转」，保住「不要转人工」的语义 | 否 |
| GAP-2 | `可以，但不要生成文件` | ✅ **已修** | `src/intent-gate.js:212` `isAffirmative` 无条件放行，没回头看意图门已判的 `explicit-no-execute` | 交付门里否定结论先于点名生效，否定优先、无例外 | 否 |
| GAP-3 | `不用了` / `有没有 Word 文件` / 空输入 | ⛔ **仍开着** | `src/intent-gate.js:158` 兜底判 EXECUTE；`isSkillAllowed` 对 EXECUTE 全开。交付门守住了「兜底≠凭据」，技能门没守住 | 新增 `MODE.UNKNOWN`，技能门对它 fail-closed | **是**，会拦未命中的正常指令，需产品决定 |
| GAP-4 | `能不能存成 PDF` | ✅ **已修** | `src/intent-gate.js:97` `TRUE_INQUIRY_RE` 里没有「能不能」「可不可以」「会不会」 | 补进真疑问词表 | 否（只是更保守，见下） |
| GAP-5 | 同一判据两份实现 | ⛔ **仍开着** | `agent-intent-gate` 已修到最新，`panyiqi-claw` 镜像**尚未同步**，两份已漂移 | 指定一份为真源，另一份改成依赖；或每次改动双写并靠这组用例发现漏改 | 否 |

**GAP-2 最值得看**：它和「意图门与交付门死锁」是同一个根因换了方向——上次两道门互相否定，这次两道门互相打脸。**用户说「不要生成」，第一道门说别动，第二道门签字放行。** 修法只有一句：否定结论必须先于点头生效。

**GAP-3 是唯一需要产品决策的**：兜底改 fail-closed 会拦住所有没被规则命中的正常指令，等于用兼容性换安全性。想清楚之前，这一条留在红。

**GAP-4 的代价要说清**：补了「能不能」之后，`能不能帮我把这个存成文件` 也会被拦住。这是**刻意的保守方向**——多问一句的成本，低于把反问当成派活直接动手。要改成「疑问词 + 请求语气」再放行，得先有真实语料支撑，不凭感觉调。

**GAP-5 的跳过不是通过**：兄弟仓不在同级目录时，用例显示 `SKIP` 而不是绿色。**「没跑到」被算成「通过」，是这套门禁最忌讳的事**——退出码 99 就是这个意思。

这些洞是拿 17 条对抗输入探针跑出来的，不是推演出来的。修好的洞已经转成**常驻守卫**（普通 `test()`，不是 `todo`）——谁把它改回去，CI 立刻红。

**修一条，删一个 `todo`；修完的那条别删，它下次就是你的守卫。**

---

## 边界与来源

- **只做**意图判定与交付授权。不含执行器、编排、机器门禁、证据链。
- 完整系统看 [panyiqi-claw](https://github.com/chickenboy-jyc/panyiqi-claw)（可运行内核）和 [douya-claw](https://github.com/chickenboy-jyc/douya-claw)（产品快照）。
- 从生产 Agent 的权限门抽取、脱敏、重写（原实现 1000+ 行）。**不含任何产品代码、客户数据、部署脚本或密钥。**

## License

MIT
