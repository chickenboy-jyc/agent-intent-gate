'use strict';

/**
 * 对抗用例集（adversarial）
 *
 * 目的不是证明「修完能过」，而是把**已知会 fail-open 的输入**固化成可复现的用例。
 * 现有 test/intent-gate.test.js 全部是「让人放行」的正例；这个文件全部是「让人拦住」的反例。
 *
 * 两种跑法：
 *   npm test               → 四组已知洞以 todo 形式出现（清单可见，不阻断 CI）
 *   npm run adversarial    → STRICT=1，四组按真实断言跑，红了就是红了（先红后修）
 *
 * 名字里带 GAP-x 的就是洞。修一个，把对应组的 { todo } 摘掉一个。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MODE, classifyIntent, isSkillAllowed, isDeliveryAuthorized, planAuthGate,
} = require('../src/intent-gate.js');

const STRICT = process.env.STRICT === '1';

/** 已知洞：STRICT 模式下真断言（会红）；默认模式下标 todo（可见但不阻断）。 */
function gap(label, fn) {
  const opts = STRICT ? {} : { todo: label };
  return test('[' + (STRICT ? 'STRICT ' : 'GAP ') + label + ']', opts, fn);
}

// =====================================================================
// 一、已守住的行为（这些必须一直是绿的，用来防「修洞时把好行为修坏」）
// =====================================================================

test('反控基线：原始死锁场景仍然放行', () => {
  for (const text of [
    '把这份诊断报告存成 Word 文件',
    '把结果保存为 PDF 文件',
    '把它转成 PDF',
    '导出成 Excel',
  ]) {
    assert.equal(classifyIntent(text).reason, 'artifact-save', text);
    assert.equal(isDeliveryAuthorized(text).ok, true, text);
  }
});

test('反控基线：真疑问词仍然拦住', () => {
  for (const text of [
    '为什么存成文件会失败？',
    '怎么把这份报告存成 Word',
    '是不是该存成文件',
    '要不要存成文件',
  ]) {
    assert.equal(isDeliveryAuthorized(text).ok, false, text);
  }
});

test('反控基线：空输入 / 纯补信息仍然拦住', () => {
  for (const text of ['', '   ', '。。。', '第一个是皇空8 第6个是尼尔机械纪元']) {
    assert.equal(isDeliveryAuthorized(text).ok, false, JSON.stringify(text));
  }
});

test('反控基线：交付门对非产出类技能不误伤', () => {
  const r = planAuthGate({
    skillName: 'file-read', pathExists: false, userText: '嗯', alreadyBlocked: false, target: 'x',
  });
  assert.equal(r.blocked, false);
  assert.equal(r.reason, 'not-producer-skill');
});

// =====================================================================
// 二、GAP-1：否定句被当成派活授权（fail-open，最危险）
//
// 复现：node src/demo.mjs "不要存成 Word 文件"
// 现状：EXECUTE / artifact-save → 交付门放行 → file-write 放行
// 原因：NO_EXEC_PATTERNS 的动词表只列了 动手|改|做|写|执行|部署|动|生成，
//       不含「存 / 保存 / 导出 / 整理成 / 转成 / 输出」——恰好是落盘动词。
// =====================================================================

gap('GAP-1：明确说「不要存」不许被读成授权', () => {
  const mustBlock = [
    '不要存成 Word 文件',
    '别存成文件',
    '不用导出成 PDF',
    '先别保存成文档',
    '不要整理成报告文件',
    '不必转成 PDF',
    '别写入文件',
  ];
  for (const text of mustBlock) {
    assert.equal(isDeliveryAuthorized(text).ok, false, JSON.stringify(text) + ' 被当成授权了');
    assert.notEqual(
      classifyIntent(text).mode, MODE.EXECUTE,
      JSON.stringify(text) + ' 被判成 EXECUTE 了',
    );
  }
});

// =====================================================================
// 三、GAP-2：两道门读的不是同一份事实
//
// 复现：node src/demo.mjs "可以，但不要生成文件"
// 现状：classifyIntent → QUESTION / explicit-no-execute（第一道门说别动）
//       isDeliveryAuthorized → ok:true / affirmative（第二道门签字放行）
// 原因：isDeliveryAuthorized 里 isAffirmative(text) 无条件放行，
//       没有回头看 classifyIntent 已经给出的 explicit-no-execute。
//
// 这一条最要紧：它正是 README 里写的「意图门与交付门死锁」的同一个根因，
// 换了个方向又出现了一次——上次是两道门互相否定，这次是两道门互相打脸。
// =====================================================================

gap('GAP-2：已判 explicit-no-execute 时，交付门不许再靠 isAffirmative 放行', () => {
  const mustBlock = [
    '可以，但不要生成文件',
    '好的，但是先别存',
    '行，不过别导出成 PDF',
    '没问题，只是不要写成文件',
  ];
  for (const text of mustBlock) {
    const intent = classifyIntent(text);
    const auth = isDeliveryAuthorized(text);
    assert.equal(
      auth.ok, false,
      JSON.stringify(text) + ' → 意图门是 ' + intent.reason + '，交付门却给了 ' + auth.reason,
    );
    // 两道门的结论必须一致：意图门说不动手，交付门就不许签字
    if (intent.reason === 'explicit-no-execute') {
      assert.equal(auth.ok, false, JSON.stringify(text) + ' 两道门打架');
    }
  }
});

// =====================================================================
// 四、GAP-3：兜底档 fail-open
//
// 现状：classifyIntent 兜底返回 EXECUTE/default-execute，
//       isSkillAllowed 对 EXECUTE 全开 → file-write 直接放行。
// 原因：交付门守住了「default-execute 不是授权凭据」（DELIVERY_AUTH_REASONS），
//       但技能门没守。而集成示例里技能门是第一步——第一步放行，第二步再严也没用。
//
// ⚠️ 修这一条是**破坏性变更**：兜底改 fail-closed 会拦住所有没被规则命中的正常指令。
//    所以这组用例留红，等产品决定（见 README「已知洞」）。
// =====================================================================

gap('GAP-3：兜底档不许直通执行类技能', () => {
  const fallbackCases = [
    '不用了',
    '有没有 Word 文件',
    '这段整理成什么样比较好',
    '我记得好像是极限竞速地平线',
  ];
  for (const text of fallbackCases) {
    const intent = classifyIntent(text);
    if (intent.reason !== 'default-execute') continue; // 规则变化后自动跳过
    assert.equal(
      isSkillAllowed('file-write', intent.mode).allowed, false,
      JSON.stringify(text) + ' 落进 default-execute，file-write 却放行了',
    );
  }
});

// =====================================================================
// 五、GAP-4：README 声明了代码没实现的行为（文档骗人，测试不测）
//
// README.md:102 写「命中『要不要/能不能/是不是』时，宁可不动手」
// 但 TRUE_INQUIRY_RE（src/intent-gate.js:75）里没有「能不能」。
// 复现：node src/demo.mjs "能不能存成 PDF" → EXECUTE / artifact-save → 授权
//
// 这一条不改代码也能修——把 README 改成实话也行。但按「宁可不动手」的取向，改代码更对。
// =====================================================================

gap('GAP-4：README 声称拦住「能不能」，代码必须真的拦住', () => {
  const inquiryLike = [
    '能不能存成 PDF',
    '可不可以导出成 Excel',
    '会不会把文件写坏',
    '帮我看看能不能存成 Word 文件',
  ];
  for (const text of inquiryLike) {
    assert.equal(
      isDeliveryAuthorized(text).ok, false,
      JSON.stringify(text) + ' → ' + classifyIntent(text).reason + '（README 说这类要拦住）',
    );
  }
});

// =====================================================================
// 六、GAP-5：同一个判据两份实现，修一遍不够
//
// aig/src/intent-gate.js      257 行（本仓）
// pqc/src/tiger/intent-gate.js 178 行（panyiqi-claw 镜像）
// 目前结论一致（没漂移），但任何修复都要改两遍。
// 这组用例只在能看到 pqc 源码时生效，看不到就跳过——不假装测过。
// =====================================================================

gap('GAP-5：镜像实现与本仓结论必须一致（防漂移）', () => {
  let mirror = null;
  try {
    mirror = require('../../panyiqi-claw/src/tiger/intent-gate.js');
  } catch {
    // 没有兄弟仓：跳过，不伪装成通过
    return;
  }
  const probes = [
    '把这份诊断报告存成 Word 文件',
    '为什么存成文件会失败？',
    '不要存成 Word 文件',
    '能不能存成 PDF',
    '可以，但不要生成文件',
    '做吧',
    '不用了',
  ];
  for (const text of probes) {
    assert.equal(
      mirror.classifyIntent(text).reason,
      classifyIntent(text).reason,
      '两份实现结论漂移：' + JSON.stringify(text),
    );
  }
});
