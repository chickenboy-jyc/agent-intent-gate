# agent-intent-gate

> **决定这一轮该不该动手，以及这次凭空新建文件到底有没有被授权。**
> 零依赖 · 11/11 tests · MIT · Node ≥ 18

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
npm test
node src/demo.mjs "把这份诊断报告存成 Word 文件"
node src/demo.mjs "为什么存成文件会失败？"
```

## 集成

```js
import { classifyIntent, isSkillAllowed, isDeliveryAuthorized, planAuthGate } from './src/intent-gate.mjs';

const intent = classifyIntent(userText);          // { mode, reason, signals }

// 1) 执行前的技能闸门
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
| 反义疑问宁可判 QUESTION | 命中「要不要/能不能/是不是」时，宁可不动手 |
| 判据要能被自己打红 | 测试含正例与反控（问原因、答非所问、陈述过去），删掉任何一条判据，对应测试必须变红 |

---

## 边界与来源

- **只做**意图判定与交付授权。不含执行器、编排、机器门禁、证据链。
- 完整系统看 [panyiqi-claw](https://github.com/chickenboy-jyc/panyiqi-claw)（可运行内核）和 [douya-claw](https://github.com/chickenboy-jyc/douya-claw)（产品快照）。
- 从生产 Agent 的权限门抽取、脱敏、重写（原实现 1000+ 行）。**不含任何产品代码、客户数据、部署脚本或密钥。**

## License

MIT
