import test from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONNAIRE, allQuestions } from '../src/questionnaire.js';
import { validateAnswers, scoreAnswers, scoringFacts } from '../src/scoring.js';
import { PROMPT_VERSION, buildPersonalMessages } from '../src/prompts.js';
import { buildMockReport, extractJsonText, normaliseReport } from '../src/reporting.js';
import { buildAggregate, aggregateSummaryText } from '../src/aggregate.js';

const questions = allQuestions(QUESTIONNAIRE);

function validAnswers(overrides = {}) {
  const answers = {};
  for (const q of questions) {
    if (q.type === 'likert') answers[q.id] = 3;
    if (q.type === 'single' && q.required) answers[q.id] = q.options[1].value;
    if (q.type === 'multi') answers[q.id] = [];
  }
  return { ...answers, ...overrides };
}

function extremeAnswers(high) {
  const answers = validAnswers();
  for (const q of questions) {
    if (q.type === 'likert') answers[q.id] = high ? (q.reverse === true ? 1 : 5) : (q.reverse === true ? 5 : 1);
  }
  return answers;
}

test('问卷结构：21 题、17 道必答、四个维度各 4 题', () => {
  assert.equal(questions.length, 21);
  assert.equal(questions.filter((q) => q.required).length, 17);
  for (const id of ['breadth', 'fluency', 'literacy', 'dependence']) {
    const items = questions.filter((q) => q.dimension === id);
    assert.equal(items.length, 4);
    assert.equal(items.filter((q) => q.reverse === true).length, 1);
  }
});

test('validateAnswers 接受完整合法答卷并拒绝缺题、越界和超限多选', () => {
  const answers = validAnswers({ grade: 'year1', major: 'engineering' });
  assert.equal(validateAnswers(QUESTIONNAIRE, answers).ok, true);

  const missing = validAnswers();
  delete missing.freq;
  const missingResult = validateAnswers(QUESTIONNAIRE, missing);
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some((e) => e.id === 'freq'));

  const outOfRange = validateAnswers(QUESTIONNAIRE, validAnswers({ b1: 6 }));
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.errors.some((e) => e.id === 'b1'));

  const badChoice = validateAnswers(QUESTIONNAIRE, validAnswers({ freq: 'not-a-choice' }));
  assert.equal(badChoice.ok, false);

  const tasks = questions.find((q) => q.id === 'tasks');
  const tooMany = validateAnswers(
    QUESTIONNAIRE,
    validAnswers({ tasks: tasks.options.slice(0, tasks.maxSelect + 1).map((o) => o.value) }),
  );
  assert.equal(tooMany.ok, false);
  assert.ok(tooMany.errors.some((e) => e.id === 'tasks'));
});

test('计分：中点全 3 为 50；资源与依赖维度按方向计到 0/100', () => {
  const middle = scoreAnswers(QUESTIONNAIRE, validAnswers());
  for (const d of middle.dimensions) {
    assert.equal(d.score, 50);
    assert.equal(d.band, '中等');
    assert.equal(d.polarity, d.id === 'dependence' ? 'risk' : 'resource');
  }
  assert.deepEqual(scoreAnswers(QUESTIONNAIRE, extremeAnswers(true)).dimensions.map((d) => d.score), [100, 100, 100, 100]);
  assert.deepEqual(scoreAnswers(QUESTIONNAIRE, extremeAnswers(false)).dimensions.map((d) => d.score), [0, 0, 0, 0]);
  assert.equal(middle.context.frequency.value, 'monthly');
  assert.equal(middle.answeredCount, 17);
});

test('提示词只带项目化分数与选项标签，不带年级/专业', () => {
  const answers = validAnswers({ grade: 'year1', major: 'engineering', tasks: ['concept'], tools: ['chat'] });
  const scoring = scoreAnswers(QUESTIONNAIRE, answers);
  const factsText = JSON.stringify(scoringFacts(QUESTIONNAIRE, scoring));
  assert.equal(factsText.includes('大一'), false);
  assert.equal(factsText.includes('工学'), false);
  const messages = buildPersonalMessages(QUESTIONNAIRE, scoring);
  const text = JSON.stringify(messages);
  assert.equal(PROMPT_VERSION, 'personal-2026-12-18.v2');
  assert.equal(text.includes('结论先行'), true);
  assert.equal(text.includes('大一'), false);
  assert.equal(text.includes('工学'), false);
  assert.equal(text.includes('理解概念、答疑'), true);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
});

test('报告规范化：mock 报告结构完整，可重复规范化', () => {
  const scoring = scoreAnswers(QUESTIONNAIRE, validAnswers());
  const raw = buildMockReport(QUESTIONNAIRE, scoring);
  const report = normaliseReport(raw, QUESTIONNAIRE);
  assert.equal(typeof report.title, 'string');
  assert.equal(report.dimension_notes.length, 4);
  assert.deepEqual(report.dimension_notes.map((n) => n.id), ['breadth', 'fluency', 'literacy', 'dependence']);
  assert.ok(report.dimension_notes.every((n) => n.insight.startsWith('你的')));
  assert.ok(report.summary.startsWith('整体来看'));
  assert.ok(report.strengths.length >= 1);
  assert.ok(report.watchouts.length >= 1);
  assert.equal(report.actions.length, 3);
  assert.equal(typeof report.closing, 'string');
  assert.deepEqual(normaliseReport(report, QUESTIONNAIRE), report);
  assert.deepEqual(extractJsonText('```json\n{"a":1}\n```'), { a: 1 });
});

test('总体统计：按维度与题目汇总且对缺题如实计数', () => {
  const low = validAnswers();
  const high = extremeAnswers(true);
  const rows = [
    { answers_json: JSON.stringify(low), scores_json: JSON.stringify(scoreAnswers(QUESTIONNAIRE, low)) },
    { answers_json: JSON.stringify({ ...high, grade: 'year1' }), scores_json: JSON.stringify(scoreAnswers(QUESTIONNAIRE, high)) },
  ];
  const aggregate = buildAggregate(QUESTIONNAIRE, rows, 123);
  assert.equal(aggregate.sampleN, 2);
  assert.equal(aggregate.dimensions.length, 4);
  assert.equal(aggregate.dimensions[0].mean, 75);
  assert.equal(aggregate.dimensions[0].sd, 35.4);
  const grade = aggregate.questions.find((q) => q.id === 'grade');
  assert.equal(grade.n, 1);
  assert.equal(grade.missing, 1);
  assert.equal(grade.options.find((o) => o.value === 'year1').count, 1);
  assert.ok(aggregateSummaryText(aggregate).startsWith('N=2'));
});
