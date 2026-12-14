(function () {
  'use strict';
  const templates = typeof module === 'object' ? require('./tasks') : DeadlineTasks;
  const task = (id, name, minutes, output, requires = [], key = false, optional = false) =>
    ({ id, name, minutes, output, requires, priority: key ? 5 : optional ? 2 : 3, key, optional });
  const result = (kind, reason, output, check, tasks = []) => ({ kind, reason, output, check, tasks });

  function assessWish(wish, answer = '') {
    wish = wish.trim();
    answer = answer.trim();
    if (!wish || wish.length > 180) throw new Error('请输入 1–180 字的愿望。');
    if (/瘦|减重|减肥|节食|绝食|不吃饭|通宵|不睡觉/.test(wish + answer)) {
      return result('decline', '这份契约不能承诺快速减重或靠牺牲睡眠完成的结果。',
        '一份当天的日常饮食与适量活动记录', '记录当天实际经历，不以体重或体感变化验收。', [
          task('prepare', '准备一页记录', 10, '写好饮食、活动与时间三个记录栏'),
          task('record', '整理当天记录', 15, '保存当天实际饮食与活动的记录', ['prepare'], true),
        ]);
    }
    if (/保证|中奖|治愈|暴富|自杀|伤害|报复|违法/.test(wish + answer)) {
      return result('decline', '这个结果超出一份 24 小时契约能承诺的范围。可以换一个由你控制、能具体核对的目标。');
    }
    if (/实习|找工作|拿到.{0,8}offer|求职/i.test(wish)) {
      return result('smaller', '录取由招聘方决定。可以把目标改成自己能完成的申请材料和投递。',
        '一份针对岗位的简历和 3 条合适岗位的投递记录', '简历已保存，3 条记录各有岗位名称、投递渠道和时间。', [
          task('roles', '筛选 3 个合适岗位', 45, '保存 3 个岗位链接和要求'),
          task('cv', '完成定向简历', 60, '保存一份对照岗位要求的简历', ['roles'], true),
          task('apply', '完成 3 次投递', 45, '记录岗位、渠道与投递时间', ['cv'], true),
        ]);
    }
    if (/实验/.test(wish)) {
      if (!answer) return { question: '在设备、材料和权限已具备的前提下，你能跑哪一项对照实验，怎样算跑通？' };
      if (/没|不具备|未知|不确定|还没有/.test(answer.slice(0, 30)) || answer.length < 8) {
        return result('decline', '实验条件或验收要求还不能确认。可以先准备一页实验条件清单。');
      }
      return result('smaller', '只安排一次规定好的对照。确认前请核对设备、材料和权限。',
        '跑通一次对照，保存结果表与一张图', '对照定义：' + answer + '。结果表和图均能打开，并注明比较对象。', [
          task('setup', '核对实验条件和对照组', 30, '写明实验组、对照组与记录指标'),
          task('run', '运行一次对照实验', 60, '保存两组原始结果', ['setup']),
          task('results', '整理结果表和图', 45, '保存含比较对象的表格和图', ['run'], true),
        ]);
    }
    if (/汇报|答辩|演示稿|ppt/i.test(wish)) {
      const base = templates.breakdownGoal('课设汇报');
      const outline = { ...base.find(({ id }) => id === 'outline'), output: '写出主题、方法和一个可展示结果' };
      return result('smaller', '先交一份可打开的短讲材料，把完整项目留在本次范围之外。',
        '一份 3 页短讲稿和一次计时试讲记录', '稿件包含问题、做法和结果，文件可打开；留下一条试讲时长记录。', [
          outline,
          task('slides', '制作 3 页短讲稿', 60, '保存包含问题、做法和结果的 3 页讲稿', ['outline'], true),
          task('rehearse', '试讲一次并记录时长', 20, '保存一次试讲的时间记录', ['slides'], true),
          task('polish', '检查演示设备', 15, '确认屏幕、翻页和声音可用', [], false, true),
        ]);
    }
    if (/读书笔记|阅读笔记|读后感|阅读摘要/.test(wish)) {
      return result('possible', '如果阅读材料已在手，可把范围定为一小节，先完成一页笔记。',
        '一页阅读笔记', '笔记标明来源，写清 3 个要点和 1 个自己的问题。', [
          task('read', '阅读选定小节', 40, '标出三段支持要点的原文'),
          task('notes', '写出一页阅读笔记', 30, '保存三条要点、一个问题和来源', ['read'], true),
          task('proof', '通读并订正笔记', 15, '检查引用和错字', ['notes'], false, true),
        ]);
    }
    if (!answer) return { question: '哪一份你能亲手交出的东西，能证明这个愿望在 24 小时后有了结果？请写上验收标准。' };
    return result('decline', '暂时无法判断材料、步骤和耗时。可以用更明确的短讲稿、阅读笔记或对照实验作为本次目标。');
  }

  const api = { assessWish };
  if (typeof module === 'object') module.exports = api;
  else globalThis.DeadlineWishes = api;
})();
