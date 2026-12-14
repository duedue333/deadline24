(function () {
  'use strict';

  const rules = [
    ['outline', '明确汇报范围', 30, 3, [], '列出课程要求、核心功能和展示顺序'],
    ['prototype', '完成可运行原型', 60, 5, ['outline'], '核心流程可在本机从头跑通'],
    ['tests', '验证算法与异常输入', 45, 4, ['prototype'], '记录正常、预算不足和异常三种测试结果'],
    ['slides', '制作讲解 PPT', 60, 5, ['prototype'], '可离线打开的讲解 PPT，包含方法和流程'],
    ['demo', '准备演示和结果', 45, 4, ['tests'], '一套可复现的演示步骤和结果截图'],
    ['rehearse', '计时彩排', 45, 5, ['slides', 'demo'], '完成一次限时彩排并记录易卡住的步骤'],
    ['package', '整理提交材料', 30, 3, ['rehearse'], '可打开的代码、PPT 和提交说明'],
  ];

  function breakdownGoal(goal, internalDeadline = '') {
    if (typeof goal !== 'string' || !goal.trim() || goal.trim().length > 200) {
      throw new Error('请输入 1–200 字的汇报目标。');
    }
    if (!/汇报|答辩|课堂展示|课设展示/.test(goal)) {
      throw new Error('本轮支持课设汇报。请在目标中写明“汇报”“答辩”或“课堂展示”。');
    }
    return rules.map(([id, name, minutes, priority, requires, output]) => ({
      id, name, minutes, priority, requires: [...requires], output,
      due: ['prototype', 'slides'].includes(id) ? internalDeadline : '',
    }));
  }

  const api = { breakdownGoal };
  if (typeof module === 'object') module.exports = api;
  else globalThis.DeadlineTasks = api;
})();
