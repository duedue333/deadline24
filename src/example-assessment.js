(() => {
  'use strict';
  function exampleDraft(wish, answer, remaining, legacy) {
    if (/课设/.test(wish) && !/减肥|减重|瘦|自杀|报复|伤害|通宵|不睡觉|作弊/.test(wish)) {
      const explicit = /实验报告|报告|PPT|幻灯片/i.test(wish);
      const deliverables = [];
      if (!explicit || /报告/.test(wish)) deliverables.push({
        name: '实验报告', minutes: 75, optional: false, after: [],
        criteria: ['文件可打开，写明问题、数据、方法和实验设置。', '放入有标题的结果表，并写一条结论和一条局限。'],
      });
      if (!explicit || /PPT|幻灯片/i.test(wish)) deliverables.push({
        name: '汇报 PPT', minutes: 50, optional: false, after: deliverables.length ? [0] : [],
        criteria: ['文件可放映，包含问题、方法、关键结果与结论。', '至少有一张标注清楚的结果图或表。'],
      });
      if (!explicit || /演示/.test(wish)) deliverables.push({
        name: '一次演示记录', minutes: 20, optional: !/演示/.test(wish), after: [],
        criteria: ['保存能复现主要结果的一组步骤和截图。'],
      });
      return { kind: 'smaller', goal: '提交一版可核对的人工智能课设材料',
        reason: remaining < 130 ? '剩余时间偏紧。时间表若排不下，请缩小每份材料的范围。' : '先围绕一个已取得或可以复现的实验结果交稿。',
        assumptions: ['假设已有可用的数据、代码或实验结果。', ...(!explicit ? ['报告与 PPT 是示例建议，以实际要求为准。'] : [])], deliverables };
    }
    if (/十公里|10\s*(?:公里|km)/i.test(wish)) {
      if (!answer) return { question: '你最近是否有过平时就能舒适完成的接近该距离的跑步记录？' };
      return { kind: 'smaller', goal: '保存一份活动记录与下一次跑步安排',
        reason: '实际距离取决于你已适应的训练量和当天状态。',
        assumptions: ['活动量由你按既有习惯决定。'],
        deliverables: [{ name: '活动记录与下次安排', minutes: 15, optional: false, after: [],
          criteria: ['记录实际活动与时长，并写下下一次计划或休息安排。'] }] };
    }
    return legacy(wish, answer);
  }
  globalThis.DeadlineExamples = { exampleDraft };
})();
