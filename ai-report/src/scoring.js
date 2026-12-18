import { allQuestions, questionMap } from './questionnaire.js';

/**
 * 校验并清洗一份答卷。返回 { ok, errors, clean }。
 * 只接受问卷里存在的题目；多余字段会被忽略，不会进入数据库。
 */
export function validateAnswers(q, rawInput) {
  const answers = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput) ? rawInput : {};
  const errors = [];
  const clean = {};

  for (const question of allQuestions(q)) {
    const raw = answers[question.id];
    const isEmpty = raw === undefined || raw === null || raw === '';

    if (question.type === 'likert') {
      if (isEmpty) {
        if (question.required) errors.push({ id: question.id, message: '这一题还没有作答。' });
        continue;
      }
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        errors.push({ id: question.id, message: '请选择 1 到 5 之间的一个选项。' });
        continue;
      }
      clean[question.id] = n;
      continue;
    }

    if (question.type === 'single') {
      if (isEmpty) {
        if (question.required) errors.push({ id: question.id, message: '这一题还没有作答。' });
        continue;
      }
      const allowed = new Set(question.options.map((option) => option.value));
      if (typeof raw !== 'string' || !allowed.has(raw)) {
        errors.push({ id: question.id, message: '这个选项不在问卷里。' });
        continue;
      }
      clean[question.id] = raw;
      continue;
    }

    if (question.type === 'multi') {
      const list = raw === undefined || raw === null ? [] : raw;
      if (!Array.isArray(list)) {
        errors.push({ id: question.id, message: '多选题的格式不正确。' });
        continue;
      }
      const allowed = new Set(question.options.map((option) => option.value));
      const picked = [];
      let invalid = false;
      for (const value of list) {
        if (typeof value !== 'string' || !allowed.has(value)) invalid = true;
        if (typeof value === 'string' && allowed.has(value) && !picked.includes(value)) picked.push(value);
      }
      if (invalid) {
        errors.push({ id: question.id, message: '有选项不在问卷里。' });
        continue;
      }
      if (question.required && picked.length === 0) {
        errors.push({ id: question.id, message: '这一题还没有作答。' });
        continue;
      }
      if (question.maxSelect && picked.length > question.maxSelect) {
        errors.push({ id: question.id, message: `最多选择 ${question.maxSelect} 项。` });
        continue;
      }
      clean[question.id] = picked;
      continue;
    }
  }

  return { ok: errors.length === 0, errors, clean };
}

function labelFor(question, value) {
  const option = question.options.find((item) => item.value === value);
  return option ? option.label : '';
}

/**
 * 确定性计分。同一份答案永远得到同一份分数：
 * - 每个维度 4 道 5 点计分题
 * - reverse=true 的题按 6 - 原值 反向计分
 * - 维度分 = (原始总分 - 最低可能分) / (最高可能分 - 最低可能分) * 100，保留 1 位小数
 * - 不计算跨维度的“总分”
 */
export function scoreAnswers(q, answers) {
  const qmap = questionMap(q);
  const dimensions = q.dimensions.map((dimension) => {
    const items = allQuestions(q).filter(
      (question) => question.type === 'likert' && question.dimension === dimension.id,
    );
    if (items.length === 0) throw new Error(`维度 ${dimension.id} 没有对应的计分题`);
    const adjusted = items.map((question) => {
      const value = answers[question.id];
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        throw new Error(`题目 ${question.id} 缺少有效作答`);
      }
      return question.reverse ? 6 - value : value;
    });
    const raw = adjusted.reduce((sum, value) => sum + value, 0);
    const min = items.length;
    const max = items.length * 5;
    const score = Math.round(((raw - min) / (max - min)) * 1000) / 10;
    const level = score < 35 ? 'low' : score < 65 ? 'mid' : 'high';
    const band = dimension.polarity === 'risk'
      ? level === 'low' ? '较低' : level === 'mid' ? '中等' : '较高'
      : level === 'low' ? '偏低' : level === 'mid' ? '中等' : '偏高';
    return {
      id: dimension.id,
      name: dimension.name,
      en: dimension.en,
      polarity: dimension.polarity,
      score,
      level,
      band,
      raw,
      min,
      max,
      itemCount: items.length,
    };
  });

  const context = { frequency: null, tasks: [], tools: [] };
  const freqQuestion = qmap.get('freq');
  if (freqQuestion && answers.freq) {
    const label = labelFor(freqQuestion, answers.freq);
    if (label) context.frequency = { value: answers.freq, label };
  }
  for (const id of ['tasks', 'tools']) {
    const question = qmap.get(id);
    if (!question || !Array.isArray(answers[id])) continue;
    context[id] = answers[id]
      .map((value) => ({ value, label: labelFor(question, value) }))
      .filter((item) => item.label);
  }

  const answeredCount = allQuestions(q).filter((question) => {
    const value = answers[question.id];
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null && value !== '';
  }).length;

  return {
    questionnaireId: q.id,
    questionnaireVersion: q.version,
    dimensions,
    context,
    answeredCount,
    totalQuestions: allQuestions(q).length,
  };
}

/** 把分数转成给模型看的稳定事实表。绝不把答题者自由文本传给模型。 */
export function scoringFacts(q, scoring) {
  return {
    dimensions: scoring.dimensions.map((dimension) => {
      const meta = q.dimensions.find((item) => item.id === dimension.id);
      return {
        id: dimension.id,
        name: dimension.name,
        score: dimension.score,
        band: dimension.band,
        direction: dimension.polarity === 'risk'
          ? '分数越高表示依赖风险越高'
          : '分数越高表示该资源越充足',
        description: meta ? meta.description : '',
      };
    }),
    frequency: scoring.context.frequency ? scoring.context.frequency.label : '未填写',
    tasks: scoring.context.tasks.map((item) => item.label),
    tools: scoring.context.tools.map((item) => item.label),
  };
}
