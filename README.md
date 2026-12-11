# agent-intent-gate

> **决定这一轮该不该动手，以及这次凭空新建文件到底有没有被授权。**
> 零依赖 · 25 tests / 25 pass · MIT · Node ≥ 18
>
> **5 个 fail-open 全部处理完**，每个都是先复现、再修、再转成常驻守卫。清单见 [已知洞](#已知洞五个-fail-open-怎么被找出来又怎么被关掉)。`npm run adversarial:strict` 全绿。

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
npm test                    # 25 pass / 0 fail
npm run adversarial         # 只看对抗用例
npm run adversarial:strict  # 全绿
node src/demo.mjs "把这份诊断报告存成 Word 文件"   # → EXECUTE / 授权
node src/demo.mjs "为什么存成文件会失败？"        # → DIAGNOSE / 拒绝
node src/demo.mjs "不要存成 Word 文件"            # → 拒绝（GAP-1）
node src/demo.mjs "可以，但不要生成文件"          # → 拒绝（GAP-2）
node src/demo.mjs "能不能存成 PDF"                # → 拒绝（GAP-4）
node src/demo.mjs "不用了"                        # → UNKNOWN / 降级只读（GAP-3）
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

## 已知洞：五个 fail-open 怎么被找出来，又怎么被关掉

上面那排「设计取舍」讲的是我踩过的坑。这一节讲的是**这套判据自己身上的洞**——五条全部修完，全部转成了常驻守卫。

```bash
npm test                    # 25 pass / 0 fail / 0 skip / 0 todo
npm run adversarial         # 只看对抗用例
npm run adversarial:strict  # 全绿
```

| # | 输入 | 状态 | 根因（文件:行） | 修法 |
|---|---|---|---|---|
| GAP-1 | `不要存成 Word 文件` | ✅ | `src/intent-gate.js` 否定动词表只有 `动手/改/做/写/执行/部署/动/生成`，不含落盘动词 | 补 `存成/保存为/导出成/整理成/转成/写入/做成`；**刻意不收裸「转」**，保住「不要转人工」 |
| GAP-2 | `可以，但不要生成文件` | ✅ | 交付门里 `isAffirmative` 无条件放行，没回头看意图门已判的 `explicit-no-execute` | 否定结论先于点头生效，**否定优先、无例外** |
| GAP-3 | `不用了` / `有没有 Word 文件` / 空输入 | ✅ | 兜底判 `EXECUTE`，技能门对 `EXECUTE` 全开；空输入也判 `EXECUTE` | 新增 `MODE.UNKNOWN`，**降级为只读**而非一刀切拦死；拦截原因区分 `needs-clarification` 与 `needs-authorization` |
| GAP-4 | `能不能存成 PDF` | ✅ | `TRUE_INQUIRY_RE` 里没有「能不能」「可不可以」「会不会」，但 README 声称拦住了 | 补进真疑问词表，**代价已写入下方** |
| GAP-5 | 同一判据两份实现 | ✅ | `panyiqi-claw` 的 vendored 副本与上游漂移 | 不消灭重复，改为**可检测**：vendoring + 40 条探针行为比对 + 退出码 99 |

### 三个值得单独说的决定

**GAP-2 是这套判据自己的病根又发作了一次。** README 到处写着「意图门与交付门必须读同一份事实」，结果交付门自己没读——用户说「不要生成」，第一道门说别动，第二道门签字放行。修法就一句：否定结论必须先于点头生效。

**GAP-3 没做成非黑即白的开关。** 全拦会把所有没被规则命中的正常指令一起卡死，全放就是旧实现。第三条路是**降级为只读**：不动手，但也不装作听懂。而且拦截原因分两种——「没听懂」（`needs-clarification`）该问「你想做什么」，「明确了别动手」（`needs-authorization`）该答「好的」。同一个拦截动作，调用方要问的问题不一样。

**GAP-4 的代价是明码标价的。** 补了「能不能」之后，`能不能帮我把这个存成文件` 也会被拦住。这是刻意的保守方向：多问一句的成本，低于把反问当成派活直接动手。要改成「疑问词 + 请求语气」再放行，得先有真实语料支撑，不凭感觉调。

**GAP-5 承认自己有重复，但让漂移变成红色。** 上游是 CommonJS，`panyiqi-claw` 是 ESM，为一个单人项目发双格式 npm 包不划算。所以允许副本存在，但 `panyiqi-claw` 侧有 `scripts/mirror-check.mjs`，用 40 条探针比对两份实现的行为，不一致就红；上游缺失时退出码 **99**，而不是假装通过——「没跑到」不能算「通过」。

这些洞是拿 17 条对抗输入探针跑出来的，不是推演出来的。修好的每条都从 `todo` 转成了普通 `test()`——**谁把它改回去，CI 立刻红**。

---

## 边界与来源

- **只做**意图判定与交付授权。不含执行器、编排、机器门禁、证据链。
- 完整系统看 [panyiqi-claw](https://github.com/chickenboy-jyc/panyiqi-claw)（可运行内核）和 [douya-claw](https://github.com/chickenboy-jyc/douya-claw)（产品快照）。
- 从生产 Agent 的权限门抽取、脱敏、重写（原实现 1000+ 行）。**不含任何产品代码、客户数据、部署脚本或密钥。**

## License

MIT
