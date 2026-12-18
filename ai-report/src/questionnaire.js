// 问卷结构 = 唯一的计分与出题依据。
// 当前为占位示例问卷（v0.1-demo）：结构、计分、报告链路都已跑通，
// 待真实施测问卷与编码表交付后，只需替换本文件中的题目/维度/选项。

export const LIKERT_LABELS = ['非常不符合', '比较不符合', '一般', '比较符合', '非常符合'];

export const QUESTIONNAIRE = {
  id: 'college-ai-use',
  version: '0.1-demo',
  stage: 'demo',
  title: '大学生 AI 使用调查',
  shortTitle: '大学生 AI 使用调查',
  eyebrow: '2026 · 大学生 AI 使用研究',
  tagline: '你和 AI，正在怎样一起学习？',
  intro:
    '这不是考试，也没有标准答案。我们想了解的是：在真实的大学学习里，你怎样使用 AI、怎样判断它的回答，以及离开它时你会怎样。',
  estimatedMinutes: 4,
  totalQuestions: 21,
  consent: {
    title: '开始之前，先看这几句',
    paragraphs: [
      '这是一份匿名的小调查，约 4 分钟。提交后，系统会按固定规则计算四个维度的分数，再请 DeepSeek 根据你的作答生成一份只给你本人的文字反馈。',
      '你的个人报告不公开，只能通过提交后获得的专属链接查看。本研究只汇总群体层面的结果，不展示个人答案。',
      '请勿在任意一题中填写姓名、学号、手机号等能识别你身份的信息。问卷不要求这些信息，也不收集你的 IP 作为研究数据。',
      '这份反馈是一面自我观察的镜子，不是心理诊断，也不是对你能力、成绩或品格的评价。你可以随时关闭页面，不提交。',
    ],
    checkbox: '我已阅读并了解以上说明，自愿参加本次问卷。',
  },
  dimensions: [
    {
      id: 'breadth',
      name: '使用广度',
      en: 'Breadth',
      polarity: 'resource',
      description: '你把 AI 带进了多大范围的日常学习与任务。',
      high: '你会主动在多种学习任务中尝试 AI。',
      low: '你目前较少在学习中使用 AI，或只在少数场景使用。',
      color: '#B5482A',
    },
    {
      id: 'fluency',
      name: '工具驾驭',
      en: 'Fluency',
      polarity: 'resource',
      description: '你能否把需求说清楚、把结果用起来，并知道何时换一种方法。',
      high: '你通常能把问题讲清楚，并会甄别和整合 AI 的回答。',
      low: '你和 AI 协作的方式还比较单一，可能还没有找到顺手的用法。',
      color: '#3E5C50',
    },
    {
      id: 'literacy',
      name: '审辨规范',
      en: 'Literacy',
      polarity: 'resource',
      description: '你对 AI 回答的核实习惯，以及对学术规范与边界的意识。',
      high: '你会主动核对关键信息，并留意引用与学术诚信的边界。',
      low: '你可能较少停下来核对 AI 的说法，或对规范边界还不太确定。',
      color: '#4B5E8A',
    },
    {
      id: 'dependence',
      name: '依赖风险',
      en: 'Dependence',
      polarity: 'risk',
      description: '当 AI 不在手边时，你独立思考和开始任务的感觉是否受影响。',
      high: '你的作答提示：你可能比较依赖 AI 来启动或完成思考。',
      low: '你的作答显示：你通常仍能保留自己的思考节奏。',
      color: '#8A6D3B',
    },
  ],
  sections: [
    {
      id: 'about',
      number: '01',
      title: '先认识你一点点',
      note: '下面两题都可以跳过。它们只用于群体层面的分组比较，不会放进个人报告的解读。',
      questions: [
        {
          id: 'grade',
          type: 'single',
          required: false,
          text: '你目前所在的年级是？',
          options: [
            { value: 'year1', label: '大一' },
            { value: 'year2', label: '大二' },
            { value: 'year3', label: '大三' },
            { value: 'year4', label: '大四' },
            { value: 'year5plus', label: '大五及以上' },
            { value: 'graduate', label: '研究生' },
            { value: 'other', label: '其他 / 不便告知' },
          ],
        },
        {
          id: 'major',
          type: 'single',
          required: false,
          text: '你的专业大类是？',
          options: [
            { value: 'humanities', label: '人文社科' },
            { value: 'science', label: '理学' },
            { value: 'engineering', label: '工学' },
            { value: 'medicine', label: '医学' },
            { value: 'business', label: '经管' },
            { value: 'art', label: '艺术 / 体育' },
            { value: 'other', label: '其他 / 不便告知' },
          ],
        },
      ],
    },
    {
      id: 'breadth',
      number: '02',
      title: '你和 AI 的日常',
      note: '以下句子描述的是过去一个月的真实情况。请凭第一感觉选择，不必想“怎样才算正确”。',
      questions: [
        { id: 'b1', type: 'likert', required: true, dimension: 'breadth', reverse: false, text: '过去一个月，我几乎每天都会使用 AI 工具。' },
        { id: 'b2', type: 'likert', required: true, dimension: 'breadth', reverse: false, text: '我会用 AI 帮助自己理解概念、梳理思路或解决学习中的疑惑。' },
        { id: 'b3', type: 'likert', required: true, dimension: 'breadth', reverse: false, text: '除了聊天问答，我还会尝试用 AI 完成写作、资料整理、编程或其他具体任务。' },
        { id: 'b4', type: 'likert', required: true, dimension: 'breadth', reverse: true, text: '我很少在学习中主动想到使用 AI。' },
      ],
    },
    {
      id: 'fluency',
      number: '03',
      title: '当 AI 给出回答之后',
      note: '没有哪一句在暗示你“应该”怎样使用 AI。请按你通常的做法作答。',
      questions: [
        { id: 'f1', type: 'likert', required: true, dimension: 'fluency', reverse: false, text: '当 AI 的回答不够理想时，我会换一种问法、补充背景或调整任务。' },
        { id: 'f2', type: 'likert', required: true, dimension: 'fluency', reverse: false, text: '我能判断 AI 的回答里哪些内容可以直接用、哪些需要修改。' },
        { id: 'f3', type: 'likert', required: true, dimension: 'fluency', reverse: false, text: '我会把 AI 的回答和自己的思考、其他资料整合起来。' },
        { id: 'f4', type: 'likert', required: true, dimension: 'fluency', reverse: true, text: '遇到稍微复杂的任务时，我不知道该如何向 AI 提问。' },
      ],
    },
    {
      id: 'literacy',
      number: '04',
      title: '你会怎么判断',
      note: '这里的“审辨”不是怀疑一切，而是知道在哪些地方应该停下来看一眼。',
      questions: [
        { id: 'l1', type: 'likert', required: true, dimension: 'literacy', reverse: false, text: '对于 AI 提供的数字、引用或事实性说法，我会去核对来源。' },
        { id: 'l2', type: 'likert', required: true, dimension: 'literacy', reverse: false, text: '我知道 AI 可能产生事实错误，因此不会不加核实就直接使用它的回答。' },
        { id: 'l3', type: 'likert', required: true, dimension: 'literacy', reverse: false, text: '在提交课程作业或论文前，我会留意学校对使用 AI 的规定和学术诚信要求。' },
        { id: 'l4', type: 'likert', required: true, dimension: 'literacy', reverse: true, text: '我通常认为，AI 生成的内容只要通顺，就可以原样放进作业里。' },
      ],
    },
    {
      id: 'dependence',
      number: '05',
      title: '当没有 AI 时',
      note: '请回想最近一个月。这一组描述的是依赖倾向，不是对使用 AI 的道德评判。',
      questions: [
        { id: 'd1', type: 'likert', required: true, dimension: 'dependence', reverse: false, text: '如果不先用 AI 问一问，我很难开始一项学习任务。' },
        { id: 'd2', type: 'likert', required: true, dimension: 'dependence', reverse: false, text: '没有 AI 帮忙时，我在思考或写东西时会感到不安。' },
        { id: 'd3', type: 'likert', required: true, dimension: 'dependence', reverse: false, text: '使用 AI 之后，我独立完成相同任务的时间或耐心变少了。' },
        { id: 'd4', type: 'likert', required: true, dimension: 'dependence', reverse: true, text: '即使不借助 AI，我也有办法自己理清思路并开始行动。' },
      ],
    },
    {
      id: 'context',
      number: '06',
      title: '最后，给日常用法留个注脚',
      note: '这些信息用于让文字解读更贴近你的日常，不做分数计算。',
      questions: [
        {
          id: 'freq',
          type: 'single',
          required: true,
          dimension: null,
          text: '过去 30 天，你使用 AI 工具的频率是？',
          options: [
            { value: 'never', label: '几乎没有使用' },
            { value: 'monthly', label: '每月几次' },
            { value: 'weekly', label: '每周几次' },
            { value: 'daily', label: '几乎每天' },
          ],
        },
        {
          id: 'tasks',
          type: 'multi',
          required: false,
          maxSelect: 6,
          dimension: null,
          text: '你主要用 AI 做什么？',
          hint: '可多选，最多 6 项',
          options: [
            { value: 'concept', label: '理解概念、答疑' },
            { value: 'outline', label: '梳理思路、列提纲' },
            { value: 'writing', label: '写作、润色、改稿' },
            { value: 'coding', label: '编程、调试' },
            { value: 'search', label: '检索、整理资料' },
            { value: 'translate', label: '翻译、语言学习' },
            { value: 'slides', label: '做 PPT、海报、图像' },
            { value: 'admin', label: '日程、邮件、信息整理' },
            { value: 'other', label: '其他' },
          ],
        },
        {
          id: 'tools',
          type: 'multi',
          required: false,
          maxSelect: 6,
          dimension: null,
          text: '你最常用的是哪类 AI 工具？',
          hint: '可多选，最多 6 项',
          options: [
            { value: 'chat', label: '通用对话助手（如 DeepSeek、豆包、Kimi、ChatGPT）' },
            { value: 'search', label: '带 AI 的搜索或浏览器' },
            { value: 'writing', label: '写作 / 翻译类工具' },
            { value: 'coding', label: '编程助手或代码工具' },
            { value: 'office', label: '办公文档 / PPT 类工具' },
            { value: 'image', label: '图像、音频或视频生成工具' },
            { value: 'agent', label: '能自动执行任务的 Agent 类工具' },
            { value: 'none', label: '没有常用工具' },
            { value: 'other', label: '其他' },
          ],
        },
      ],
    },
  ],
};

export function allQuestions(q = QUESTIONNAIRE) {
  return q.sections.flatMap((section) => section.questions);
}

export function questionMap(q = QUESTIONNAIRE) {
  return new Map(allQuestions(q).map((question) => [question.id, question]));
}

/** 给浏览器用的问卷副本：只保留答题和展示需要的字段。 */
export function publicQuestionnaire(q = QUESTIONNAIRE) {
  return {
    id: q.id,
    version: q.version,
    stage: q.stage,
    title: q.title,
    shortTitle: q.shortTitle,
    eyebrow: q.eyebrow,
    tagline: q.tagline,
    intro: q.intro,
    estimatedMinutes: q.estimatedMinutes,
    totalQuestions: q.totalQuestions,
    consent: q.consent,
    dimensions: q.dimensions.map((d) => ({
      id: d.id,
      name: d.name,
      en: d.en,
      polarity: d.polarity,
      description: d.description,
      color: d.color,
    })),
    sections: q.sections,
    likertLabels: LIKERT_LABELS,
  };
}
