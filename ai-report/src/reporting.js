import { PROMPT_VERSION, buildPersonalMessages, RESPONSE_FORMAT } from './prompts.js';

function isMockMode(env) {
  const value = String(env.LLM_MOCK || '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

function cleanText(value) {
  return String(value)
    .replace(/\*\*/g, '')
    .replace(/^[#]+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function requiredText(value, label, max = 600) {
  if (typeof value !== 'string' || cleanText(value).length === 0) {
    throw new Error(`字段 ${label} 缺失或为空`);
  }
  return cleanText(value).slice(0, max);
}

/**
 * 只信任模型返回的“文字字段”，数字与维度顺序一律以程序计分为准。
 * 对不完整或异常的输出直接抛错，由调用方重试 / 标记失败。
 */
export function normaliseReport(raw, q) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('模型返回的不是 JSON 对象');
  }
  const dimensionIds = q.dimensions.map((dimension) => dimension.id);
  const notes = Array.isArray(raw.dimension_notes) ? raw.dimension_notes : [];
  const noteById = new Map();
  for (const item of notes) {
    if (item && typeof item === 'object') noteById.set(item.id, item.insight);
  }
  const dimensionNotes = dimensionIds.map((id) => ({
    id,
    insight: requiredText(noteById.get(id), `dimension_notes.${id}`, 280),
  }));

  const normalizeList = (list, label, min, max) => {
    if (!Array.isArray(list) || list.length < min) {
      throw new Error(`字段 ${label} 需要至少 ${min} 项`);
    }
    return list.slice(0, max).map((item, index) => {
      if (!item || typeof item !== 'object') throw new Error(`${label}[${index}] 格式错误`);
      return {
        title: requiredText(item.title, `${label}[${index}].title`, 60),
        detail: requiredText(item.detail, `${label}[${index}].detail`, 220),
      };
    });
  };

  const strengths = normalizeList(raw.strengths, 'strengths', 1, 4);
  const watchouts = normalizeList(raw.watchouts, 'watchouts', 1, 3);

  if (!Array.isArray(raw.actions) || raw.actions.length < 3) {
    throw new Error('字段 actions 需要至少 3 项');
  }
  const actions = raw.actions.slice(0, 4).map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`actions[${index}] 格式错误`);
    let related = item.related_dimension;
    if (!dimensionIds.includes(related)) related = dimensionIds[index % dimensionIds.length];
    return {
      title: requiredText(item.title, `actions[${index}].title`, 60),
      detail: requiredText(item.detail, `actions[${index}].detail`, 240),
      related_dimension: related,
    };
  });

  return {
    title: requiredText(raw.title, 'title', 80),
    archetype: requiredText(raw.archetype, 'archetype', 24),
    one_liner: requiredText(raw.one_liner, 'one_liner', 90),
    summary: requiredText(raw.summary, 'summary', 700),
    dimension_notes: dimensionNotes,
    strengths,
    watchouts,
    actions,
    closing: requiredText(raw.closing, 'closing', 160),
  };
}

export function extractJsonText(content) {
  if (typeof content !== 'string') throw new Error('模型未返回文本内容');
  let text = content.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error('模型返回内容不是合法 JSON');
  }
}

async function callDeepSeek(env, messages) {
  const apiKey = (env.DEEPSEEK_API_KEY || '').trim();
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY 未配置');
  const base = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(env.DEEPSEEK_TIMEOUT_MS || 60000));
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL || 'deepseek-chat',
        messages,
        response_format: RESPONSE_FORMAT,
        temperature: Number(env.DEEPSEEK_TEMPERATURE ?? 0.65),
        max_tokens: Number(env.DEEPSEEK_MAX_TOKENS || 1800),
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`DeepSeek HTTP ${response.status}: ${body.slice(0, 200)}`);
    }
    const data = await response.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : null;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('DeepSeek 返回了空内容');
    }
    return {
      content,
      model: data.model || env.DEEPSEEK_MODEL || 'deepseek-chat',
      usage: data.usage || null,
    };
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('DeepSeek 请求超时');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const MOCK_STRENGTHS = {
  breadth: { title: '主动的探索', detail: '你已经愿意在不止一种学习任务里试用 AI，把它当作可尝试的工具。' },
  fluency: { title: '会把问题说清', detail: '遇到不满意的回答时，你倾向于调整问法或补充背景，而不是立刻放弃。' },
  literacy: { title: '带着罗盘使用', detail: '你会把核实与规范放在心上，这让你在使用 AI 时多了一层自己的判断。' },
};

const MOCK_WATCHOUTS = {
  breadth: { title: '可以从一个场景开始', detail: '不必急着让 AI 进入所有任务，先挑一个你真正好奇的小问题试试看。' },
  fluency: { title: '给追问多一点耐心', detail: '当回答不理想时，补上一句背景或换一种问法，往往比直接关掉更有收获。' },
  literacy: { title: '把核实变成小习惯', detail: '遇到数字、引用或看似笃定的说法时，先停一下，找原始来源对一对。' },
  dependence: { title: '留意借力的时刻', detail: '如果发现自己不先问 AI 就不敢开始，可以把“先自己想一想”留在流程的最前面。' },
};

const MOCK_ACTIONS = {
  breadth: {
    title: '挑一个真实小问题',
    detail: '这周选一个学习中真的卡住的小问题，试着用 AI 帮你理一理，再记下它到底帮到了哪一步。',
  },
  fluency: {
    title: '尝试一次“追问三次”',
    detail: '下次对回答不太满意时，先别关掉窗口；补背景、请它举例、再让它给出另一种思路。',
  },
  literacy: {
    title: '核实一个关键说法',
    detail: '这周在把 AI 的回答用于作业前，挑其中一个数字或事实性说法，去原始来源核对一次。',
  },
  dependence: {
    title: '先独立写五分钟',
    detail: '下一次开始作业时，先把手机和 AI 窗口放一边，自己写下五分钟的想法，再决定要不要请它帮忙。',
  },
};

/** 本地流程演示用的确定性报告作者；不含任何真实数据。 */
export function buildMockReport(q, scoring) {
  const get = (id) => scoring.dimensions.find((dimension) => dimension.id === id);
  const resources = scoring.dimensions.filter((dimension) => dimension.polarity !== 'risk');
  const sorted = [...resources].sort((a, b) => b.score - a.score);
  const top = sorted[0];
  const dependence = get('dependence');
  const archetype = top.id === 'breadth' ? '探索者' : top.id === 'fluency' ? '驾驭者' : '审辨者';
  const low = [...resources].sort((a, b) => a.score - b.score)[0];

  const byBand = {
    low: '目前还在起步阶段，可以先从一两个真实的学习任务里小范围试试。',
    mid: '你已经形成了一些顺手的做法，也还有继续拓展的空间。',
    high: '你已经形成了比较稳定的做法，能把它带进更多日常学习。',
  };
  const stateWord = (dimension) => (
    dimension.level === 'high' ? '较充足' : dimension.level === 'mid' ? '处于中等水平' : '还可以多尝试'
  );
  const resourceSentence = (dimension) => {
    const meta = q.dimensions.find((item) => item.id === dimension.id) || {};
    const detail = dimension.level === 'high' ? meta.high : dimension.level === 'low' ? meta.low : byBand.mid;
    return `你的${dimension.name}${stateWord(dimension)}。${detail || byBand[dimension.level]}`;
  };
  const dimSentences = {
    breadth: resourceSentence(get('breadth')),
    fluency: resourceSentence(get('fluency')),
    literacy: resourceSentence(get('literacy')),
    dependence: dependence.level === 'high'
      ? '你的依赖风险偏高。这是提醒你可以为自己保留一点独立开始与思考的空间，而不是对你的评判。'
      : dependence.level === 'mid'
        ? '你的依赖风险中等。有时会想借助 AI 起步，留一点觉察给自己的思考节奏。'
        : '你的依赖风险较低。你通常仍能保留自己的思考节奏。',
  };

  const dependenceLabel =
    dependence.level === 'high' ? '依赖风险偏高' : dependence.level === 'mid' ? '依赖风险中等' : '依赖风险较低';
  const strengthText = top.id === low.id
    ? '四个切面整体较均衡。'
    : `其中，「${top.name}」是你可以倚重的支点，「${low.name}」还值得继续观察。`;
  const summary =
    `整体来看，你的${resources.map((item) => `${item.name}${stateWord(item)}`).join('，')}；${dependenceLabel}。` +
    `${strengthText}这些只是一个侧面的画像，不是对你的总评。`;

  const strengths = sorted.slice(0, top.level === 'low' && sorted[1].level === 'low' ? 1 : 2).map((item) => MOCK_STRENGTHS[item.id]);
  const watchoutItems = [];
  if (dependence.level !== 'low') watchoutItems.push(MOCK_WATCHOUTS.dependence);
  if (low.level !== 'high' && low.id !== (dependence.level !== 'low' ? 'dependence' : '')) {
    watchoutItems.push(MOCK_WATCHOUTS[low.id]);
  }
  if (watchoutItems.length === 0) watchoutItems.push(MOCK_WATCHOUTS.fluency);

  const actionOrder = [];
  if (dependence.level === 'high') actionOrder.push('dependence');
  actionOrder.push(low.id);
  for (const item of sorted) {
    if (!actionOrder.includes(item.id)) actionOrder.push(item.id);
  }
  if (!actionOrder.includes('dependence')) actionOrder.push('dependence');
  const actions = actionOrder.slice(0, 3).map((id) => ({ ...MOCK_ACTIONS[id], related_dimension: id }));

  return {
    title: `${archetype}的 AI 使用画像`,
    archetype,
    one_liner: dependence.level === 'high'
      ? '善用外力，也记得给自己留一把椅子。'
      : '你正在用自己的节奏，把 AI 带进学习。',
    summary,
    dimension_notes: scoring.dimensions.map((dimension) => ({
      id: dimension.id,
      insight: dimSentences[dimension.id],
    })),
    strengths,
    watchouts: watchoutItems,
    actions,
    closing: '把这份画像当作一次短暂的自我观察，真正的答案还在你每天的学习里。',
  };
}

/**
 * 生成一份个人报告。LLM_MOCK=1 时走本地确定性 mock，仅用于验证流程。
 * 返回 { report, model, promptVersion, usage }。
 */
export async function generatePersonalReport(env, q, scoring) {
  if (isMockMode(env)) {
    return {
      report: buildMockReport(q, scoring),
      model: 'local-mock',
      promptVersion: PROMPT_VERSION,
      usage: null,
    };
  }

  let messages = buildPersonalMessages(q, scoring);
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await callDeepSeek(env, messages);
    try {
      const parsed = extractJsonText(result.content);
      const report = normaliseReport(parsed, q);
      return {
        report,
        model: result.model,
        promptVersion: PROMPT_VERSION,
        usage: result.usage,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        messages = [
          ...messages,
          { role: 'assistant', content: result.content.slice(0, 6000) },
          {
            role: 'user',
            content: `上一次输出没有通过结构校验：${error.message}。请重新只输出一个符合规定结构的 JSON 对象，不要代码围栏，也不要解释；所有文字字段都要有内容。`,
          },
        ];
      }
    }
  }
  throw lastError || new Error('报告生成失败');
}
