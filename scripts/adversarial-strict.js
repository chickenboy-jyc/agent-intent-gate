'use strict';

/**
 * STRICT 入口：把 test/adversarial.test.js 里的 GAP 用例按真实断言跑。
 *
 * 为什么放在 scripts/ 而不是 test/：
 *   Node 的 test runner 会把 test/ 目录下的**所有** .js 都当测试文件扫进去，
 *   放在 test/ 里会让 `npm test` 也带上 STRICT=1，CI 直接变红。
 *
 * 跨平台：不依赖 shell 的 VAR=x 前缀（Windows 下 npm 走 cmd，前缀无效）。
 *
 *   npm run adversarial         → 同一批用例以 todo 形式跑，清单可见、不阻断
 *   npm run adversarial:strict  → 已知洞真红
 */

process.env.STRICT = '1';
require('../test/adversarial.test.js');
