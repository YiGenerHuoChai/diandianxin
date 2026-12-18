/* 大学生 AI 使用调查 · 前端 SPA
   路由：/ /survey /report#token /admin /insights */

const app = document.getElementById('app');
const state = {
  quiz: null,
  quizPromise: null,
  renderSeq: 0,
  surveyStartedAt: 0,
  adminKey: '',
  aggregate: null,
  importMessage: '',
};
const TOKEN_KEY = 'ai_report_token';
const ADMIN_KEY = 'ai_report_admin_key';

/* ---------------- utilities ---------------- */
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
));
const nl2br = (value) => esc(value).replace(/\n/g, '<br>');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pad2 = (value) => String(value).padStart(2, '0');
function fmtDate(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function safeGet(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
function safeSet(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } }
function safeRemove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
function sessionGet(key) { try { return sessionStorage.getItem(key) || ''; } catch { return ''; } }
function sessionSet(key, value) { try { sessionStorage.setItem(key, value); } catch { /* ignore */ } }
function sessionRemove(key) { try { sessionStorage.removeItem(key); } catch { /* ignore */ } }

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

async function api(path, options = {}) {
  const init = {
    method: options.method || 'GET',
    headers: { accept: 'application/json' },
  };
  if (options.body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  if (options.auth && state.adminKey) init.headers.authorization = `Bearer ${state.adminKey}`;
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    const networkError = new Error('网络连接出了点问题，请检查网络后再试。');
    networkError.network = true;
    throw networkError;
  }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    const error = new Error(data && data.error ? data.error : `请求没有成功（${response.status}）`);
    error.status = response.status;
    error.details = data && data.details ? data.details : null;
    throw error;
  }
  return data;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch { return false; }
  }
}

function normalizePath() {
  const path = window.location.pathname.replace(/\/+$/, '');
  return path || '/';
}
function navigate(url) {
  history.pushState({}, '', url);
  render();
}
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[data-link]');
  if (!link) return;
  const href = link.getAttribute('href');
  if (!href) return;
  event.preventDefault();
  if (href === location.pathname + location.search + location.hash) return;
  navigate(href);
});
window.addEventListener('popstate', () => render());

async function loadQuestionnaire() {
  if (state.quiz) return state.quiz;
  if (!state.quizPromise) {
    state.quizPromise = api('/api/questionnaire')
      .then((data) => { state.quiz = data.questionnaire; return state.quiz; })
      .catch((error) => { state.quizPromise = null; throw error; });
  }
  return state.quizPromise;
}
const allQuestions = (quiz) => quiz.sections.flatMap((section) => section.questions);
const questionNumber = (quiz) => {
  const map = new Map();
  allQuestions(quiz).forEach((question, index) => map.set(question.id, index + 1));
  return map;
};

function showLoadError(message) {
  app.innerHTML = `<div class="report-status"><p class="eyebrow">LOADING ERROR</p><h1>页面暂时没有准备好</h1><p>${esc(message)}</p><button class="btn" id="retry-load-btn">再试一次</button></div>`;
  document.getElementById('retry-load-btn')?.addEventListener('click', () => render());
}

function levelOf(dim) {
  if (dim && ['low', 'mid', 'high'].includes(dim.level)) return dim.level;
  const score = Number(dim && dim.score);
  return score < 35 ? 'low' : score < 65 ? 'mid' : 'high';
}
function toneOf(dim) {
  const level = levelOf(dim);
  if (level === 'mid') return 'mid';
  const good = dim && dim.polarity === 'risk' ? level === 'low' : level === 'high';
  return good ? 'good' : 'watch';
}
function toneWord(dim) {
  const level = levelOf(dim);
  if (dim && dim.polarity === 'risk') return { low: '较低', mid: '中等', high: '偏高' }[level];
  return { low: '待拓展', mid: '中等', high: '较充足' }[level];
}
function bandMeter(dim) {
  const score = Math.max(0, Math.min(100, Number(dim.score) || 0));
  const risk = dim.polarity === 'risk';
  const leftTone = risk ? 'good' : 'watch';
  const rightTone = risk ? 'watch' : 'good';
  return `<div class="level-meter" role="img" aria-label="${esc(dim.name)} ${score} 分，${esc(toneWord(dim))}，0 到 100 相对刻度">
      <div class="meter-zones" aria-hidden="true"><span class="zone zone--${leftTone}" style="width:35%"></span><span class="zone zone--mid" style="width:30%"></span><span class="zone zone--${rightTone}" style="width:35%"></span></div>
      <span class="meter-marker" style="left:${score}%" aria-hidden="true"></span>
    </div>
    <div class="meter-scale" aria-hidden="true"><span>0</span><span style="left:35%">35</span><span style="left:65%">65</span><span>100</span></div>`;
}
function frequencyMeter(value) {
  const steps = ['never', 'monthly', 'weekly', 'daily'];
  const index = steps.indexOf(value);
  if (index < 0) return '';
  return `<div class="freq-meter" role="img" aria-label="使用频率位于第 ${index + 1} 档，共 4 档">
    ${steps.map((_, i) => `<span class="freq-pip${i <= index ? ' is-on' : ''}"></span>`).join('')}
  </div>`;
}

function radarSvg(dimensions, options = {}) {
  const n = dimensions.length || 1;
  const W = 440, H = 356, cx = 220, cy = 178, R = 102;
  const angles = dimensions.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n);
  const point = (i, factor) => {
    const radius = R * factor;
    return [cx + Math.cos(angles[i]) * radius, cy + Math.sin(angles[i]) * radius];
  };
  const polygon = (factor) => dimensions.map((_, i) => point(i, factor).map((v) => v.toFixed(1)).join(',')).join(' ');
  const rings = [0.25, 0.5, 0.75, 1].map((f) => `<polygon class="r-ring" points="${polygon(f)}" />`).join('');
  const axes = dimensions.map((_, i) => {
    const [x, y] = point(i, 1);
    return `<line class="r-axis" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" />`;
  }).join('');
  const values = dimensions.map((d) => {
    const score = Number(d.score);
    return Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0));
  });
  const valuePoints = values.map((score, i) => point(i, score / 100));
  const valuePolygon = valuePoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const showTone = options.showScores !== false;
  const dots = valuePoints.map(([x, y], i) => `<circle class="r-dot${showTone ? ` lvl-${toneOf(dimensions[i])}` : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" />`).join('');
  const labels = dimensions.map((d, i) => {
    const a = angles[i];
    const ax = Math.cos(a), ay = Math.sin(a);
    const lx = cx + (R + 16) * ax;
    const ly = cy + (R + 16) * ay;
    let anchor = 'middle';
    if (ax > 0.35) anchor = 'start';
    if (ax < -0.35) anchor = 'end';
    let nameY = ly + 2;
    let scoreY = ly + 19;
    if (ay < -0.6) { nameY = ly - 6; scoreY = ly + 11; }
    if (ay > 0.6) { nameY = ly + 8; scoreY = ly + 25; }
    const name = `<text class="r-name" x="${lx.toFixed(1)}" y="${nameY.toFixed(1)}" text-anchor="${anchor}">${esc(d.name)}</text>`;
    const scoreText = options.showScores === false
      ? ''
      : `<text class="r-score lvl-${toneOf(d)}" x="${lx.toFixed(1)}" y="${scoreY.toFixed(1)}" text-anchor="${anchor}">${Math.round(values[i])} 分</text>`;
    return name + scoreText;
  }).join('');
  const aria = dimensions.map((d, i) => `${d.name} ${Math.round(values[i])} 分`).join('，');
  return `<svg class="radar-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="四维雷达图：${esc(aria)}">
    <title>四维雷达图</title>
    ${rings}${axes}
    <polygon points="${valuePolygon}" class="r-area" />
    ${dots}${labels}
  </svg>`;
}

/* ---------------- router ---------------- */
async function render() {
  const seq = ++state.renderSeq;
  const path = normalizePath();
  document.querySelectorAll('.site-nav a[data-nav]').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.nav === path);
  });
  window.scrollTo(0, 0);
  try {
    if (path === '/') await renderHome(seq);
    else if (path === '/survey') await renderSurvey(seq);
    else if (path === '/report') await renderReport(seq);
    else if (path === '/admin') await renderAdmin(seq);
    else if (path === '/insights') await renderInsights(seq);
    else {
      document.title = '页面没有找到 · 大学生 AI 使用调查';
      app.innerHTML = `<div class="report-status"><p class="eyebrow">404</p><h1>这一页好像没有点心</h1><p>地址可能写错了，或者页面已经搬走。</p><a class="btn" href="/" data-link>回到首页</a></div>`;
    }
  } catch (error) {
    if (seq !== state.renderSeq) return;
    showLoadError(error && error.message ? error.message : '加载失败');
  }
}

/* ---------------- home ---------------- */
async function renderHome(seq) {
  const quiz = await loadQuestionnaire();
  if (seq !== state.renderSeq) return;
  document.title = '大学生 AI 使用调查 · 你和 AI，正在怎样一起学习？';
  const sample = [
    { name: '使用广度', score: 72 },
    { name: '工具驾驭', score: 64 },
    { name: '审辨规范', score: 80 },
    { name: '依赖风险', score: 36 },
  ];
  const dims = quiz.dimensions.map((dimension, index) => `
    <article class="dim-card ${dimension.polarity === 'risk' ? 'dim-card--risk' : ''}">
      <span class="dim-num"><span>0${index + 1}</span><span>↗</span></span>
      <h3>${esc(dimension.name)}</h3>
      <span class="dim-en">${esc(dimension.en || '')}</span>
      <p>${esc(dimension.description)}</p>
    </article>`).join('');
  const total = quiz.totalQuestions || allQuestions(quiz).length;
  const requiredCount = allQuestions(quiz).filter((q) => q.required).length;
  app.innerHTML = `
  <div class="wrap">
    <section class="hero">
      <div class="hero-copy">
        <p class="eyebrow">${esc(quiz.eyebrow)} · ${esc(quiz.version)}</p>
        <h1 class="hero-title">
          <span>你和 AI，</span>
          <span class="line-em">正在怎样</span>
          <span>一起学习？</span>
        </h1>
        <p class="hero-sub">用 ${quiz.estimatedMinutes} 分钟答一份匿名问卷。我们会按固定规则算出你在四个维度上的位置，再请 DeepSeek 把它写成一份只属于你的画像报告。</p>
        <div class="hero-actions">
          <a class="btn" href="/survey" data-link>开始 ${quiz.estimatedMinutes} 分钟问卷 →</a>
          <a class="btn btn-ghost" href="#how-it-works">先看看怎么生成</a>
        </div>
        <p class="hero-trust">
          <span>${total} 道题，其中 ${requiredCount} 道必答</span>
          <span>匿名，不收集姓名学号</span>
          <span>报告只给链接持有者</span>
        </p>
      </div>
      <div class="hero-visual" aria-hidden="true">
        <div class="report-demo">
          <div class="demo-top"><span>REPORT PREVIEW</span><span>NO. 001</span></div>
          <p class="eyebrow">你的 AI 使用画像</p>
          <h2>你在怎样<br>和 AI 一起学习</h2>
          <p class="demo-sub">四个切面，一份只属于你的反馈。</p>
          <span class="demo-stamp">专属 · PRIVATE</span>
          ${radarSvg(sample, { showScores: false })}
          <ul class="demo-tags">
            <li>使用广度</li><li>工具驾驭</li><li>审辨规范</li><li>依赖风险</li>
          </ul>
        </div>
        <p class="demo-note">示意图形 · 你的结果由你的作答生成</p>
      </div>
    </section>

    <section class="home-section" aria-labelledby="dims-title">
      <div class="section-head">
        <div>
          <p class="eyebrow">FOUR PERSPECTIVES</p>
          <h2 id="dims-title">四个维度，看一张学习画像</h2>
        </div>
        <p>我们不打总分，不给“AI 能力”排名。四个维度各看一面：你用了多少、用得怎样、会不会判断，以及离开它时还能不能好好思考。</p>
      </div>
      <div class="dim-grid">${dims}</div>
    </section>

    <section class="home-section" id="how-it-works" aria-labelledby="how-title">
      <div class="section-head">
        <div>
          <p class="eyebrow">HOW IT WORKS</p>
          <h2 id="how-title">分数由代码算，文字由 AI 写</h2>
        </div>
        <p>把两件事分开：确定性的计分交给程序，语言表达交给 DeepSeek。这样，同一份作答的分数永远一样，提示词和输出也能被检验。</p>
      </div>
      <div class="steps">
        <article class="step">
          <span class="step-num">01</span>
          <h3>先计分，不让模型碰数字</h3>
          <p>你的每一道作答按固定编码表计分。四道题汇成一个维度的 0–100 相对刻度；反向题按同一条规则反向计分。模型不参与算术。</p>
        </article>
        <article class="step">
          <span class="step-num">02</span>
          <h3>只把去标识化的事实表交给模型</h3>
          <p>DeepSeek 收到的是四个分数、等级和“使用频率 / 常用任务 / 常用工具”的标签，没有姓名、学号、自由文本，也没有年级专业。</p>
        </article>
        <article class="step">
          <span class="step-num">03</span>
          <h3>固定提示词，逐字段校验</h3>
          <p>模型必须按约定的 JSON 写完整份报告。字段缺失或格式不对会被退回重写；只有通过校验的结果才会被保存和展示。</p>
        </article>
      </div>
      <div class="quote-band">
        <span class="quote-mark" aria-hidden="true">“</span>
        <blockquote>同一份作答，得到同一套分数和同一版提示词；换一份作答，才得到不同的文字。</blockquote>
      </div>
      <div class="principles">
        <article class="principle"><h3>不收集身份</h3><p>问卷不要求姓名、学号、手机号或邮箱。请不要在开放回答里写能识别你的信息。</p></article>
        <article class="principle"><h3>个人报告不公开</h3><p>报告通过一段高熵访问码查看，数据库只存访问码的哈希；群组统计不会展示任何个人答案。</p></article>
        <article class="principle"><h3>模型不是判官</h3><p>它写的是自我观察的提示，不是心理诊断、能力评定或成绩预测。最终的解释权属于你。</p></article>
      </div>
    </section>

    <section class="home-section">
      <div class="cta-band">
        <div>
          <p class="eyebrow">READY?</p>
          <h2>现在，把话筒交给你。</h2>
        </div>
        <div>
          <p>约 ${quiz.estimatedMinutes} 分钟 · 匿名 · 提交后直接看到报告</p>
          <a class="btn" href="/survey" data-link>开始作答 →</a>
        </div>
      </div>
      <p class="home-fine">${quiz.stage === 'demo' ? '演示内测（示例问卷 v0.1-demo）：供体验流程与收集反馈，不是正式施测，也不发布研究结论。' : '问卷版本 ' + esc(quiz.version)}</p>
    </section>
  </div>`;
}

/* ---------------- survey ---------------- */
function likertHtml(question, number, labels) {
  const optional = question.required ? '' : '<span class="q-optional">可跳过</span>';
  const items = labels.map((label, index) => `
    <label class="likert-option">
      <input type="radio" name="${esc(question.id)}" value="${index + 1}" ${question.required ? 'aria-required="true"' : ''}>
      <span class="likert-face"><span class="likert-num">${index + 1}</span><span class="likert-word">${esc(label)}</span></span>
    </label>`).join('');
  return `<fieldset class="q-block" id="q-${esc(question.id)}">
    <legend class="sr-only">${esc(question.text)}</legend>
    <div class="q-head"><span class="q-num">Q${pad2(number)}</span><p class="q-text">${esc(question.text)}${optional}</p></div>
    <div class="likert">${items}</div>
  </fieldset>`;
}
function choiceHtml(question, number) {
  const multi = question.type === 'multi';
  const optional = question.required ? '' : '<span class="q-optional">可跳过</span>';
  const hint = question.hint ? `<p class="q-hint">${esc(question.hint)}</p>` : '';
  const items = question.options.map((option) => `
    <label class="choice">
      <input type="${multi ? 'checkbox' : 'radio'}" name="${esc(question.id)}" value="${esc(option.value)}" ${question.required ? 'aria-required="true"' : ''}>
      <span class="choice-box" aria-hidden="true"></span>
      <span class="choice-text">${esc(option.label)}</span>
    </label>`).join('');
  return `<fieldset class="q-block" id="q-${esc(question.id)}">
    <legend class="sr-only">${esc(question.text)}</legend>
    <div class="q-head"><span class="q-num">Q${pad2(number)}</span><p class="q-text">${esc(question.text)}${optional}</p></div>
    ${hint}
    <div class="choices" ${multi && question.maxSelect ? `data-max-select="${question.maxSelect}"` : ''}>${items}</div>
  </fieldset>`;
}

async function renderSurvey(seq) {
  const quiz = await loadQuestionnaire();
  if (seq !== state.renderSeq) return;
  document.title = '填写问卷 · 大学生 AI 使用调查';
  const numbers = questionNumber(quiz);
  const requiredQuestions = allQuestions(quiz).filter((q) => q.required);
  const sectionsHtml = quiz.sections.map((section) => {
    const questions = section.questions.map((question) => {
      const number = numbers.get(question.id);
      return question.type === 'likert'
        ? likertHtml(question, number, quiz.likertLabels)
        : choiceHtml(question, number);
    }).join('');
    return `<section class="q-section" aria-labelledby="section-${esc(section.id)}">
      <div class="q-section-head">
        <div class="q-section-index">${esc(section.number)} / 06</div>
        <h2 class="q-section-title" id="section-${esc(section.id)}">${esc(section.title)}</h2>
        <p class="q-section-note">${esc(section.note)}</p>
      </div>
      <div class="q-section-body">${questions}</div>
    </section>`;
  }).join('');
  const consent = quiz.consent;
  app.innerHTML = `
  <div class="wrap--narrow">
    <header class="survey-head">
      ${quiz.stage === 'demo' ? '<p class="demo-ribbon">演示内测 · 示例问卷 v0.1-demo：题目与计分为占位示例，仅用于体验流程与收集反馈</p>' : ''}
      <p class="eyebrow">${esc(quiz.eyebrow)}</p>
      <h1>${esc(quiz.title)}</h1>
      <p class="survey-lead">${esc(quiz.intro)}</p>
      <p class="meta-line"><span>约 ${quiz.estimatedMinutes} 分钟</span><span>${quiz.totalQuestions} 题 · ${requiredQuestions.length} 道必答</span><span>匿名作答</span></p>
    </header>
  </div>
  <div class="survey-progress" aria-label="作答进度">
    <div class="wrap--narrow survey-progress-inner">
      <span>作答进度</span>
      <span class="progress-track" aria-hidden="true"><span class="progress-fill" id="progress-fill"></span></span>
      <span class="progress-count" id="progress-count">0 / ${requiredQuestions.length}</span>
    </div>
  </div>
  <div class="wrap--narrow">
    <form id="survey-form" novalidate autocomplete="off">
      <section class="consent" aria-labelledby="consent-title">
        <p class="eyebrow">BEFORE YOU START</p>
        <h2 id="consent-title">${esc(consent.title)}</h2>
        ${consent.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
        <label class="checkline"><input type="checkbox" id="consent-check"><span>${esc(consent.checkbox)}</span></label>
      </section>
      ${sectionsHtml}
      <div class="honeypot" aria-hidden="true"><label>网站 <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
      <div class="form-alert" id="form-alert" role="alert"></div>
      <div class="submit-zone">
        <p class="submit-note">提交后会立刻按固定规则计分并生成报告，通常需要几秒到半分钟。请先不要关闭页面。</p>
        <button class="btn" type="submit" id="survey-submit">提交，生成我的报告 →</button>
      </div>
    </form>
  </div>`;

  state.surveyStartedAt = Date.now();
  const form = document.getElementById('survey-form');
  const alertEl = document.getElementById('form-alert');
  const submitBtn = document.getElementById('survey-submit');
  const progressFill = document.getElementById('progress-fill');
  const progressCount = document.getElementById('progress-count');
  let submitting = false;

  const getAnswers = () => {
    const answers = {};
    for (const question of allQuestions(quiz)) {
      if (question.type === 'multi') {
        answers[question.id] = [...form.querySelectorAll(`input[name="${question.id}"]:checked`)].map((input) => input.value);
      } else {
        const checked = form.querySelector(`input[name="${question.id}"]:checked`);
        if (checked) answers[question.id] = question.type === 'likert' ? Number(checked.value) : checked.value;
      }
    }
    return answers;
  };
  const updateProgress = () => {
    const answers = getAnswers();
    const answered = requiredQuestions.filter((question) => {
      const value = answers[question.id];
      if (Array.isArray(value)) return value.length > 0;
      return value !== undefined && value !== '';
    }).length;
    progressFill.style.width = `${Math.round((answered / requiredQuestions.length) * 100)}%`;
    progressCount.textContent = `${answered} / ${requiredQuestions.length} 已答`;
  };
  const clearQuestionError = (block) => {
    if (!block) return;
    block.classList.remove('has-error');
    block.querySelector('.q-error-text')?.remove();
  };
  const markQuestionError = (id, message) => {
    const block = document.getElementById(`q-${id}`);
    if (!block) return;
    if (!block.classList.contains('has-error')) block.classList.add('has-error');
    let note = block.querySelector('.q-error-text');
    if (!note) {
      note = document.createElement('p');
      note.className = 'q-error-text';
      block.appendChild(note);
    }
    note.textContent = message;
  };
  form.addEventListener('change', (event) => {
    const target = event.target;
    const block = target.closest('.q-block');
    if (block) clearQuestionError(block);
    if (target.matches('input[type="checkbox"]') && target.checked) {
      const choices = target.closest('.choices');
      const maxSelect = Number(choices?.dataset.maxSelect || 0);
      if (maxSelect) {
        const checked = choices.querySelectorAll('input[type="checkbox"]:checked');
        if (checked.length > maxSelect) {
          target.checked = false;
          showToast(`这一题最多选 ${maxSelect} 项`);
        }
      }
    }
    updateProgress();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    alertEl.classList.remove('is-visible');
    alertEl.textContent = '';
    form.querySelectorAll('.q-block.has-error').forEach((block) => clearQuestionError(block));
    const consentCheck = document.getElementById('consent-check');
    if (!consentCheck.checked) {
      alertEl.textContent = '请先阅读上面的说明，并勾选「我已阅读并了解」后再提交。';
      alertEl.classList.add('is-visible');
      document.getElementById('consent-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const answers = getAnswers();
    const missing = requiredQuestions.filter((question) => {
      const value = answers[question.id];
      if (Array.isArray(value)) return value.length === 0;
      return value === undefined || value === '';
    });
    if (missing.length) {
      missing.forEach((question) => markQuestionError(
        question.id,
        question.type === 'likert' || question.type === 'single' ? '请选择最接近你的一项。' : '请至少选择一项。',
      ));
      alertEl.textContent = `还有 ${missing.length} 道必答题没有完成，已经用红线标出来了。`;
      alertEl.classList.add('is-visible');
      const first = document.getElementById(`q-${missing[0].id}`);
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => first?.querySelector('input')?.focus({ preventScroll: true }), 350);
      return;
    }
    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = '正在提交…';
    try {
      const data = await api('/api/submissions', {
        method: 'POST',
        body: {
          answers,
          consent: true,
          website: form.querySelector('input[name="website"]').value,
          durationMs: Date.now() - state.surveyStartedAt,
        },
      });
      safeSet(TOKEN_KEY, data.token);
      navigate(`/report#${data.token}`);
    } catch (error) {
      submitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = '提交，生成我的报告 →';
      alertEl.textContent = error.message;
      alertEl.classList.add('is-visible');
      if (error.details && Array.isArray(error.details.fields)) {
        error.details.fields.forEach((item) => markQuestionError(item.id, item.message));
        const firstField = error.details.fields[0];
        if (firstField) document.getElementById(`q-${firstField.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  });
  updateProgress();
}

/* ---------------- report ---------------- */
function reportGateHtml(errorMessage = '') {
  return `<div class="report-status">
    <p class="eyebrow">YOUR PORTRAIT</p>
    <h1>查看你的专属报告</h1>
    <p>报告链接里有一段只属于你的访问码。请粘贴完整的报告链接，或只粘贴访问码。</p>
    <form id="token-form" class="token-form">
      <label class="sr-only" for="token-input">报告访问码</label>
      <input id="token-input" name="token" type="text" autocomplete="off" spellcheck="false" placeholder="粘贴报告链接或访问码">
      <button class="btn" type="submit">查看报告</button>
    </form>
    <p class="form-error" id="token-error" ${errorMessage ? '' : 'hidden'}>${esc(errorMessage)}</p>
    <p class="report-fine">提交问卷后，页面会自动跳转到你的报告。还没有填写？<a class="text-link" href="/survey" data-link>去填问卷</a></p>
  </div>`;
}
function reportStatusHtml(title, text) {
  return `<div class="report-status">
    <div class="spinner" aria-hidden="true"></div>
    <p class="eyebrow">YOUR PORTRAIT</p>
    <h1 id="report-loading-title">${esc(title)}</h1>
    <p id="report-loading-text">${esc(text)}</p>
    <p class="report-fine">请保持这个页面打开，不要重复刷新。</p>
  </div>`;
}
function bindTokenGate(initialMessage = '') {
  const form = document.getElementById('token-form');
  if (!form) return;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const errorEl = document.getElementById('token-error');
    let value = document.getElementById('token-input').value.trim();
    if (!value) {
      errorEl.textContent = '请先粘贴报告链接或访问码。';
      errorEl.hidden = false;
      return;
    }
    if (/^https?:\/\//i.test(value) || value.includes('/report')) {
      const hash = value.split('#')[1] || '';
      value = decodeURIComponent(hash);
    }
    value = value.replace(/^#/, '').trim();
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(value)) {
      errorEl.textContent = '这段访问码看起来不完整，请重新复制完整的报告链接。';
      errorEl.hidden = false;
      return;
    }
    navigate(`/report#${value}`);
  });
}
function reportFailureHtml(message) {
  return `<div class="report-status">
    <p class="eyebrow">REPORT UNAVAILABLE</p>
    <h1>报告暂时打不开</h1>
    <p>${esc(message)}</p>
    <div class="report-actions" style="justify-content:center">
      <a class="btn" href="/survey" data-link>重新填写问卷</a>
      <a class="btn btn-ghost" href="/report" data-link>换个访问码</a>
    </div>
    <p class="report-fine">如果问题一直出现，请稍后再试。</p>
  </div>`;
}

async function renderReport(seq) {
  let token = window.location.hash.replace(/^#/, '').trim();
  try { token = decodeURIComponent(token); } catch { /* keep raw */ }
  if (!token) {
    const saved = safeGet(TOKEN_KEY);
    if (saved) {
      history.replaceState({}, '', `/report#${saved}`);
      token = saved;
    }
  }
  if (!token) {
    document.title = '查看我的报告 · 大学生 AI 使用调查';
    app.innerHTML = reportGateHtml();
    bindTokenGate();
    return;
  }
  document.title = '我的 AI 使用报告 · 大学生 AI 使用调查';
  app.innerHTML = `<div class="wrap--narrow">${reportStatusHtml('正在读取你的报告', '很快就好。')}</div>`;
  let data;
  try {
    data = await api('/api/report/get', { method: 'POST', body: { token } });
  } catch (error) {
    if (seq !== state.renderSeq) return;
    if (error.status === 404 || error.status === 400) {
      if (safeGet(TOKEN_KEY) === token) safeRemove(TOKEN_KEY);
      app.innerHTML = reportGateHtml(error.message);
      bindTokenGate(error.message);
      return;
    }
    app.innerHTML = reportFailureHtml(error.message);
    return;
  }
  if (seq !== state.renderSeq) return;

  if (data.status !== 'ready') {
    const titleEl = document.getElementById('report-loading-title');
    const textEl = document.getElementById('report-loading-text');
    let generateError = null;
    try {
      await api('/api/report/generate', { method: 'POST', body: { token } });
    } catch (error) {
      generateError = error;
    }
    if (generateError) {
      app.innerHTML = reportFailureHtml(generateError.message);
      return;
    }
    if (titleEl) titleEl.textContent = '文字解读正在生成中';
    if (textEl) textEl.textContent = '模型正在根据你的分数画像写报告，通常需要十几秒到半分钟。';
    let waited = 0;
    let done = false;
    for (let attempt = 0; attempt < 85; attempt += 1) {
      await sleep(attempt < 4 ? 900 : 1600);
      if (seq !== state.renderSeq) return;
      waited += 1;
      try {
        data = await api('/api/report/get', { method: 'POST', body: { token } });
      } catch (error) {
        if (seq !== state.renderSeq) return;
        app.innerHTML = reportFailureHtml(error.message);
        return;
      }
      if (seq !== state.renderSeq) return;
      if (data.status === 'ready') { done = true; break; }
      if (data.status === 'failed') {
        app.innerHTML = `<div class="report-status">
          <p class="eyebrow">REPORT FAILED</p>
          <h1>这次没有写完</h1>
          <p>${esc(data.error || '模型刚才没有顺利返回报告，可以再试一次。')}</p>
          <button class="btn" id="retry-report-btn">再试一次</button>
          <p class="report-fine">你的作答还在，不需要重新填写。</p>
        </div>`;
        document.getElementById('retry-report-btn')?.addEventListener('click', () => render());
        return;
      }
    }
    if (!done) {
      app.innerHTML = `<div class="report-status">
        <p class="eyebrow">STILL WRITING</p>
        <h1>报告还在慢慢写</h1>
        <p>你的作答已经保存。可以稍等片刻后点下面的按钮再看，不需要重新填写。</p>
        <button class="btn" id="retry-report-btn">再查看一次</button>
      </div>`;
      document.getElementById('retry-report-btn')?.addEventListener('click', () => render());
      return;
    }
  }
  if (!data.report) {
    app.innerHTML = reportFailureHtml('报告内容不完整。请稍后重新查看，或重新填写问卷。');
    return;
  }
  renderReadyReport(data, token);
}

function renderReadyReport(data, token) {
  const report = data.report;
  const dims = data.scores.dimensions;
  const noteById = new Map((report.dimension_notes || []).map((n) => [n.id, n.insight]));
  const context = data.scores.context || { frequency: null, tasks: [], tools: [] };
  const freqLabel = context.frequency ? context.frequency.label : '未填写';
  const freqMeter = context.frequency ? frequencyMeter(context.frequency.value) : '';
  const tasksLabel = context.tasks && context.tasks.length ? context.tasks.map((t) => t.label).join(' · ') : '未选择';
  const toolsLabel = context.tools && context.tools.length ? context.tools.map((t) => t.label).join(' · ') : '未选择';
  const dimNames = new Map(dims.map((d) => [d.id, d.name]));
  const toneCounts = { good: 0, mid: 0, watch: 0 };
  dims.forEach((dim) => { toneCounts[toneOf(dim)] += 1; });
  const toneSummary = `<div class="tone-summary" role="group" aria-label="四个维度的等级概览">
    <span class="tone-summary-label">等级速览</span>
    <span class="tone-count lvl-good"><i aria-hidden="true"></i>较充足 / 风险较低<strong>${toneCounts.good}</strong><span>项</span></span>
    <span class="tone-count lvl-mid"><i aria-hidden="true"></i>中等<strong>${toneCounts.mid}</strong><span>项</span></span>
    <span class="tone-count lvl-watch"><i aria-hidden="true"></i>待拓展 / 风险偏高<strong>${toneCounts.watch}</strong><span>项</span></span>
  </div>`;
  const dimHtml = dims.map((dim) => {
    const tone = toneOf(dim);
    return `<div class="dim-detail lvl-${tone}">
      <div class="dim-detail-top"><h3>${esc(dim.name)}<span class="level-pill">${esc(toneWord(dim))}</span></h3><div class="dim-score">${Math.round(dim.score)}<small>/ 100</small></div></div>
      ${bandMeter(dim)}
      <p class="dim-note">${esc(noteById.get(dim.id) || '')}</p>
      <p class="dim-caption">${dim.polarity === 'risk' ? '0–100 相对刻度；分数越高，越值得留意依赖风险。' : '0–100 相对刻度；分数越高，表示这一面的做法越稳定。'}</p>
    </div>`;
  }).join('');
  const strengths = (report.strengths || []).map((item) => `
    <div class="item-line"><span class="item-mark" aria-hidden="true">＋</span><div><p class="item-title">${esc(item.title)}</p><p class="item-detail">${esc(item.detail)}</p></div></div>`).join('');
  const watchouts = (report.watchouts || []).map((item) => `
    <div class="item-line"><span class="item-mark" aria-hidden="true">·</span><div><p class="item-title">${esc(item.title)}</p><p class="item-detail">${esc(item.detail)}</p></div></div>`).join('');
  const actions = (report.actions || []).map((item, index) => `
    <article class="action-card">
      <span class="action-number">0${index + 1} / ACTION</span>
      <h3>${esc(item.title)}</h3>
      <p>${esc(item.detail)}</p>
      <span class="action-related">与「${esc(dimNames.get(item.related_dimension) || item.related_dimension)}」有关</span>
    </article>`).join('');
  const demoBanner = data.questionnaire.stage === 'demo'
    ? `<p class="demo-ribbon">演示内测 · 示例问卷 v0.1-demo${data.isMock ? ' · 本地演示模式：当前文字由确定性 mock 生成，仅用于验证流程' : ' · 文字由 DeepSeek 根据匿名分数生成，仅用于体验流程'}</p>`
    : '';
  const modelLabel = data.isMock ? 'local-mock（本地演示，不调用大模型）' : (data.model || 'deepseek-chat');
  const storedHere = safeGet(TOKEN_KEY) === token;
  const generatedText = data.generatedAt ? fmtDate(data.generatedAt) : '—';
  document.title = `${report.title} · 大学生 AI 使用调查`;
  app.innerHTML = `<div class="wrap--narrow"><article class="report">
    ${demoBanner}
    <header class="report-cover">
      <div class="report-cover-top"><span>大学生 AI 使用调查 · 个人反馈</span><span>PERSONAL PORTRAIT / 2026</span></div>
      <div class="report-cover-main">
        <div>
          <p class="eyebrow">YOUR AI PORTRAIT</p>
          <h1 class="report-title">${esc(report.title)}</h1>
          <p class="report-oneliner">${esc(report.one_liner)}</p>
          <div class="report-tags">
            <span class="tag tag--accent">${esc(report.archetype)}</span>
            <span class="tag">匿名编号 ${esc(String(data.id || '').toUpperCase())}</span>
            <span class="tag">问卷 ${esc(data.questionnaire.version)}</span>
          </div>
        </div>
        <div class="report-seal" aria-hidden="true">专属<br>报告</div>
      </div>
      <div class="report-meta">
        <span>生成于 ${esc(generatedText)}</span>
        <span>阅读约 3 分钟</span>
        <span>请保存好你的专属链接</span>
      </div>
    </header>

    <p class="report-intro">${nl2br(report.summary)}</p>
    ${toneSummary}

    <section class="report-section" aria-labelledby="portrait-title">
      <div class="report-section-head"><h2 id="portrait-title">四个切面，拼成现在的你</h2><span class="section-index">01 / PORTRAIT</span></div>
      <div class="report-grid">
        <div class="radar-box">
          <p class="radar-title">四维画像 · 0–100 相对刻度</p>
          ${radarSvg(dims)}
          <p class="radar-caption">雷达图只展示你的相对位置，不是常模排名。</p>
        </div>
        <div class="dim-details">${dimHtml}</div>
      </div>
    </section>

    <div class="context-strip" aria-label="你的作答背景">
      <div class="context-cell"><p class="context-label">使用频率</p><p class="context-value">${esc(freqLabel)}</p>${freqMeter}</div>
      <div class="context-cell"><p class="context-label">主要用它做什么</p><p class="context-value">${esc(tasksLabel)}</p></div>
      <div class="context-cell"><p class="context-label">常用工具</p><p class="context-value">${esc(toolsLabel)}</p></div>
    </div>

    <div class="notes-grid">
      <section class="note-panel" aria-labelledby="strengths-title"><h2 id="strengths-title">你的支点</h2>${strengths}</section>
      <section class="note-panel" aria-labelledby="watchouts-title"><h2 id="watchouts-title">可以留意的地方</h2>${watchouts}</section>
    </div>

    <section class="action-panel" aria-labelledby="actions-title">
      <div class="report-section-head"><h2 id="actions-title">接下来，三个小行动</h2><span class="section-index">03 / NEXT</span></div>
      <div class="action-list">${actions}</div>
    </section>

    <p class="report-closing">${esc(report.closing)}</p>

    <div class="report-actions">
      <button class="btn" id="print-report-btn" type="button">保存 / 打印为 PDF</button>
      <button class="btn btn-ghost" id="copy-report-btn" type="button">复制我的报告链接</button>
      ${storedHere ? '<button class="btn btn-ghost" id="clear-local-btn" type="button">清除本机记录</button>' : ''}
    </div>

    <footer class="report-method">
      <p><strong>这份报告是怎样来的</strong></p>
      <p>四个维度的分数由程序按固定编码规则计算，不经过模型；DeepSeek 只根据去标识化的分数摘要与用法标签撰写文字。模型输出会经过字段完整性校验后才展示。</p>
      <p>问卷：${esc(data.questionnaire.title)} ${esc(data.questionnaire.version)}　·　提示词：${esc(data.promptVersion || '—')}　·　模型：${esc(modelLabel)}</p>
      <p>分数为同一问卷、同一规则下的 0–100 相对刻度；不是百分制成绩、常模排名或心理诊断。它描述的只是你这一次的自我报告，不是对你的定义。</p>
      <p class="report-fine">这份页面只通过访问码展示；我们不会在群体统计中公开任何人的答案。若你想重新开始，可再次填写问卷获得新的报告。</p>
    </footer>
  </article></div>`;

  document.getElementById('print-report-btn')?.addEventListener('click', () => window.print());
  document.getElementById('copy-report-btn')?.addEventListener('click', async () => {
    const link = `${location.origin}/report#${token}`;
    const ok = await copyText(link);
    showToast(ok ? '报告链接已复制，请只发给你自己。' : '复制没有成功，请从地址栏手动复制链接。');
  });
  document.getElementById('clear-local-btn')?.addEventListener('click', () => {
    safeRemove(TOKEN_KEY);
    showToast('已清除本机保存的报告入口。专属链接仍然有效。');
    document.getElementById('clear-local-btn')?.remove();
  });
}

/* ---------------- admin ---------------- */
function adminGateHtml(message = '') {
  return `<div class="wrap"><section class="gate">
    <p class="eyebrow">RESEARCHER ACCESS</p>
    <h1>研究者台</h1>
    <p>这里用于查看群体统计、导入或导出数据。请输入研究者口令。</p>
    <form id="admin-login-form">
      <div class="form-row">
        <label class="field-label" for="admin-key">研究者口令</label>
        <input class="text-input" id="admin-key" type="password" autocomplete="current-password" required>
      </div>
      <p class="form-error" id="admin-login-error" ${message ? '' : 'hidden'}>${esc(message)}</p>
      <button class="btn" type="submit">进入研究者台</button>
    </form>
    <p class="form-help">口令保存在服务器端的环境变量里，不会写进网页代码。登录后只保存在本标签页的 sessionStorage 中，关闭标签页即失效。</p>
  </section></div>`;
}
function bindAdminGate() {
  const form = document.getElementById('admin-login-form');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = document.getElementById('admin-login-error');
    const input = document.getElementById('admin-key');
    const key = input.value.trim();
    if (!key) { errorEl.textContent = '请输入研究者口令。'; errorEl.hidden = false; return; }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await api('/api/admin/session', { method: 'POST', body: { key } });
      state.adminKey = key;
      sessionSet(ADMIN_KEY, key);
      render();
    } catch (error) {
      btn.disabled = false;
      errorEl.textContent = error.message;
      errorEl.hidden = false;
    }
  });
}

function questionDistributionHtml(question, quiz) {
  if (!question.n) return '<p class="empty-state">这道题还没有有效作答。</p>';
  let rows = '';
  if (question.type === 'likert') {
    rows = quiz.likertLabels.map((label, index) => {
      const percent = question.percents[index] || 0;
      return `<div class="dist-row"><span class="dist-label">${index + 1} · ${esc(label)}</span><span class="stat-bar"><span style="width:${percent}%"></span></span><span class="dist-value">${percent}% · ${question.counts[index]}</span></div>`;
    }).join('');
  } else if (question.type === 'single') {
    rows = question.options.map((option) => `<div class="dist-row"><span class="dist-label">${esc(option.label)}</span><span class="stat-bar"><span style="width:${option.percent}%"></span></span><span class="dist-value">${option.percent}% · ${option.count}</span></div>`).join('');
  } else if (question.type === 'multi') {
    rows = question.options.map((option) => `<div class="dist-row"><span class="dist-label">${esc(option.label)}</span><span class="stat-bar"><span style="width:${option.percentOfRespondents}%"></span></span><span class="dist-value">${option.percentOfRespondents}% · ${option.count}</span></div>`).join('');
  }
  return `<p class="admin-note">n = ${question.n} · 缺失 ${question.missing}${question.type === 'multi' ? ' · 百分比的分母是作答该题的人数，多选所以合计可超过 100%。' : ''}</p>${rows}`;
}

function bindAdminDashboard() {
  const logout = document.getElementById('admin-logout-btn');
  if (logout) logout.addEventListener('click', () => {
    state.adminKey = '';
    sessionRemove(ADMIN_KEY);
    render();
  });
  const refresh = document.getElementById('admin-refresh-btn');
  if (refresh) refresh.addEventListener('click', () => render());

  const select = document.getElementById('agg-question-select');
  if (select && state.aggregate) {
    const view = document.getElementById('agg-question-view');
    const draw = () => {
      const index = Number(select.value);
      const question = state.aggregate.questions[index];
      if (question) view.innerHTML = questionDistributionHtml(question, state.quiz);
    };
    select.addEventListener('change', draw);
    draw();
  }

  const exportBtn = document.getElementById('admin-export-btn');
  if (exportBtn) exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    const original = exportBtn.textContent;
    exportBtn.textContent = '正在导出…';
    try {
      const data = await api('/api/admin/export', { method: 'POST', auth: true, body: {} });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.href = url;
      a.download = `ai-report-export-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('已导出全部答卷与报告。请妥善保管导出文件。');
    } catch (error) {
      showToast(error.message);
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = original;
    }
  });

  const fileInput = document.getElementById('admin-import-file');
  if (fileInput) fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    const resultEl = document.getElementById('import-result');
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      resultEl.textContent = '文件超过 6 MB，请拆成多个较小的 JSON 再导入。';
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      resultEl.textContent = '文件不是合法的 JSON。';
      return;
    }
    const rows = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.rows) ? parsed.rows : null;
    if (!rows || rows.length === 0) {
      resultEl.textContent = '没有找到 rows 数组，或文件里没有数据。';
      return;
    }
    resultEl.textContent = `正在导入 ${rows.length} 行…`;
    try {
      const res = await api('/api/admin/import', { method: 'POST', auth: true, body: { rows } });
      const lines = [
        `收到 ${res.received} 行 · 有效 ${res.valid} 行 · 写入 ${res.inserted} 行`,
        `无效跳过 ${res.skippedInvalid} 行 · 重复或未写入 ${res.duplicatesOrIgnored} 行`,
      ];
      if (res.errors && res.errors.length) {
        lines.push('部分问题：' + res.errors.slice(0, 6).map((e) => `第${e.row}行 ${e.errors.join('；')}`).join(' | '));
      }
      state.importMessage = lines.join('\n');
      await render();
    } catch (error) {
      resultEl.textContent = '导入没有成功：' + error.message;
    }
  });
}

async function renderAdmin(seq) {
  document.title = '研究者台 · 大学生 AI 使用调查';
  if (!state.adminKey) {
    app.innerHTML = adminGateHtml();
    bindAdminGate();
    return;
  }
  app.innerHTML = `<div class="wrap admin-wrap"><div class="report-status"><div class="spinner" aria-hidden="true"></div><h1>正在打开研究者台</h1><p>读取汇总统计中…</p></div></div>`;
  let overview, aggregateData;
  try {
    [overview, aggregateData] = await Promise.all([
      api('/api/admin/overview', { method: 'POST', auth: true, body: {} }),
      api('/api/admin/aggregate', { method: 'POST', auth: true, body: {} }),
    ]);
  } catch (error) {
    if (seq !== state.renderSeq) return;
    if (error.status === 401 || error.status === 503) {
      state.adminKey = '';
      sessionRemove(ADMIN_KEY);
      app.innerHTML = adminGateHtml(error.message);
      bindAdminGate();
      return;
    }
    throw error;
  }
  if (seq !== state.renderSeq) return;
  const quiz = state.quiz || await loadQuestionnaire();
  if (seq !== state.renderSeq) return;
  state.aggregate = aggregateData.aggregate;
  const agg = aggregateData.aggregate;
  const counts = overview.counts;
  const dimBars = agg.dimensions.map((dim) => {
    const width = dim.mean === null ? 0 : Math.max(0, Math.min(100, dim.mean));
    return `<div class="stat-row"><span>${esc(dim.name)}</span><span class="stat-bar"><span style="width:${width}%"></span></span><span class="stat-value">${dim.mean === null ? '—' : dim.mean.toFixed(1)}${dim.sd === null ? '' : ` ± ${dim.sd.toFixed(1)}`}</span></div>`;
  }).join('');
  const dimNote = `<p class="panel-note">均值 / 标准差 / 样本数。依赖风险为风险倾向维度，分数越高越值得留意；其余三维为资源维度。只做描述，不做因果推断。</p>`;
  const recentRows = (overview.recent || []).map((row) => {
    const scoreText = (agg.dimensions || []).map((dim) => {
      const short = { breadth: '广度', fluency: '驾驭', literacy: '审辨', dependence: '依赖' }[dim.id] || dim.id;
      const value = row.scores && row.scores[dim.id];
      return `${short} ${value === undefined ? '—' : Math.round(value)}`;
    }).join(' · ');
    const statusText = { ready: '已完成', generating: '生成中', pending: '待生成', failed: '生成失败' }[row.reportStatus] || row.reportStatus;
    const sourceText = row.source === 'web' ? '网页' : '导入';
    return `<tr><td>${esc(fmtDate(row.createdAt))}</td><td>${esc(sourceText)}</td><td><span class="status-pill status-${esc(row.reportStatus)}">${esc(statusText)}</span></td><td>${esc(scoreText)}</td></tr>`;
  }).join('');
  const questionOptions = agg.questions.map((question, index) => {
    const qNumber = questionNumber(quiz).get(question.id);
    const short = String(question.text).length > 34 ? `${String(question.text).slice(0, 34)}…` : question.text;
    return `<option value="${index}">Q${pad2(qNumber)} · ${esc(short)}</option>`;
  }).join('');
  const hasData = agg.sampleN > 0;
  app.innerHTML = `<div class="wrap admin-wrap">
    <header class="admin-head">
      <div>
        <p class="eyebrow">RESEARCHER DESK</p>
        <h1>研究者台</h1>
        <p class="admin-sub">查看匿名汇总、导入或导出数据。这里不显示任何访问码或个人报告链接。</p>
      </div>
      <div class="admin-toolbar">
        <button class="btn btn-ghost btn-small" id="admin-refresh-btn" type="button">刷新统计</button>
        <button class="btn btn-ghost btn-small" id="admin-logout-btn" type="button">退出</button>
      </div>
    </header>
    <section class="metric-grid" aria-label="答卷概况">
      <div class="metric"><p class="metric-label">总答卷</p><p class="metric-value">${counts.total}</p><p class="metric-sub">网页 ${counts.web} · 导入 ${counts.imported}</p></div>
      <div class="metric"><p class="metric-label">报告已完成</p><p class="metric-value">${counts.ready}</p><p class="metric-sub">生成中 ${counts.generating} · 待生成 ${counts.pending} · 失败 ${counts.failed}</p></div>
      <div class="metric"><p class="metric-label">网页作答</p><p class="metric-value">${counts.web}</p><p class="metric-sub">经在线问卷提交</p></div>
      <div class="metric"><p class="metric-label">导入数据</p><p class="metric-value">${counts.imported}</p><p class="metric-sub">外部问卷 / 文件</p></div>
    </section>
    <div class="admin-grid">
      <div>
        <section class="panel" aria-labelledby="agg-title">
          <h2 id="agg-title">群体维度概览</h2>
          ${dimNote}
          ${hasData ? dimBars : '<p class="empty-state">还没有答卷。可以先去填写一份，或导入已有数据。</p>'}
        </section>
        <section class="panel" aria-labelledby="question-title">
          <h2 id="question-title">题目分布</h2>
          <label class="field-label" for="agg-question-select">选择一道题</label>
          <select class="select-control" id="agg-question-select">${questionOptions}</select>
          <div id="agg-question-view" style="margin-top:14px"></div>
        </section>
      </div>
      <div>
        <section class="panel" aria-labelledby="recent-title">
          <h2 id="recent-title">最近提交</h2>
          <p class="panel-note">最近 30 份，按提交时间倒序。不含访问码与报告链接。</p>
          ${recentRows ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>时间</th><th>来源</th><th>状态</th><th>四维分数</th></tr></thead><tbody>${recentRows}</tbody></table></div>` : '<p class="empty-state">还没有提交记录。</p>'}
        </section>
        <section class="panel" aria-labelledby="data-title">
          <h2 id="data-title">数据导入 / 导出</h2>
          <div class="admin-toolbar">
            <button class="btn btn-small" id="admin-export-btn" type="button">导出全部 JSON</button>
          </div>
          <p class="admin-note">导出包含所有答卷、分数与已生成的文字报告，不含访问码。请妥善保管。</p>
          <div class="import-box">
            <label class="field-label" for="admin-import-file">导入 JSON</label>
            <input id="admin-import-file" type="file" accept=".json,application/json">
            <p class="muted" style="margin:8px 0 0">接受导出的 JSON（rows 数组）或 [{ external_id?, created_at?, answers: { 题目ID: 答案 } }]。只接受当前问卷版本 ${esc(quiz.version)}；无效行会跳过并报告。相同 external_id 不会重复写入。导入的答卷不生成个人报告。</p>
            <p class="import-result" id="import-result">${esc(state.importMessage || '')}</p>
          </div>
          <p class="form-help">网页提交的答卷来自公开问卷；导入数据一般为已有问卷的离线整理数据。研究使用前请确认知情同意与数据合规。</p>
        </section>
      </div>
    </div>
  </div>`;
  bindAdminDashboard();
}

/* ---------------- insights ---------------- */
async function renderInsights(seq) {
  const quiz = await loadQuestionnaire();
  if (seq !== state.renderSeq) return;
  document.title = '总体发现 · 大学生 AI 使用调查';
  app.innerHTML = `<div class="wrap">
    <section class="insight-hero">
      <p class="eyebrow">OVERALL FINDINGS · 2026</p>
      <h1>总体发现，<br>等样本汇齐后再一起看。</h1>
      <p>这里将发布基于全体有效答卷的匿名汇总：四个维度的分布、不同用法之间的差异，以及我们在数据里看到的总体线索。</p>
      <p>我们不会公开任何人的个人答案，也不会在样本还很少时把一时的数字说成结论。当前版本先把问卷与个人报告的流程跑通；真实施测数据汇入后，这份总体报告会在这里更新。</p>
      <div class="hero-actions"><a class="btn" href="/survey" data-link>先来填写问卷 →</a><a class="btn btn-ghost" href="/admin" data-link>研究者台 →</a></div>
    </section>
    <section class="insight-board" aria-label="总体报告将包含">
      <article class="insight-place"><p class="eyebrow">01 / DISTRIBUTION</p><h2>整体分布</h2><p>四个维度的均值、离散程度与分布，不排名、不打总分。</p></article>
      <article class="insight-place"><p class="eyebrow">02 / CONTEXT</p><h2>用法与场景</h2><p>使用频率、常做任务与常用工具，让数字回到具体的学习生活。</p></article>
      <article class="insight-place"><p class="eyebrow">03 / CAUTIONS</p><h2>如何读这份报告</h2><p>说明样本、局限与不能下的结论，数据不夸大，也不吓人。</p></article>
    </section>
    <p class="home-fine">${quiz.stage === 'demo' ? '当前为演示内测（示例问卷 v0.1-demo），本页暂不发布发现，也不代表正式研究结论。' : '总体报告将随样本更新。'}</p>
  </div>`;
}

/* ---------------- start ---------------- */
state.adminKey = sessionGet(ADMIN_KEY);
render();
