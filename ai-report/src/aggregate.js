import { allQuestions } from './questionnaire.js';

function parseJson(value) {
  if (value && typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function round(value, digits = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stdDev(values) {
  if (values.length < 2) return null;
  const m = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * 全体答卷的描述统计（不含任何个人信息）。只做描述，不推断因果。
 */
export function buildAggregate(q, rows, now = Date.now()) {
  const parsedRows = rows.map((row) => ({
    answers: parseJson(row.answers_json) || {},
    scores: parseJson(row.scores_json) || {},
  }));
  const sampleN = parsedRows.length;

  const dimensions = q.dimensions.map((dimension) => {
    const values = parsedRows
      .map((row) => {
        const item = Array.isArray(row.scores.dimensions)
          ? row.scores.dimensions.find((d) => d.id === dimension.id)
          : null;
        return item && Number.isFinite(item.score) ? item.score : null;
      })
      .filter((value) => value !== null);
    return {
      id: dimension.id,
      name: dimension.name,
      polarity: dimension.polarity,
      n: values.length,
      mean: round(mean(values)),
      sd: round(stdDev(values)),
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
    };
  });

  const questions = allQuestions(q).map((question) => {
    const base = {
      id: question.id,
      type: question.type,
      text: question.text,
      required: Boolean(question.required),
    };
    if (question.type === 'likert') {
      const counts = [0, 0, 0, 0, 0];
      parsedRows.forEach((row) => {
        const value = row.answers[question.id];
        if (Number.isInteger(value) && value >= 1 && value <= 5) counts[value - 1] += 1;
      });
      const n = counts.reduce((sum, count) => sum + count, 0);
      const total = counts.reduce((sum, count, index) => sum + count * (index + 1), 0);
      return {
        ...base,
        n,
        missing: sampleN - n,
        mean: n ? round(total / n, 2) : null,
        counts,
        percents: counts.map((count) => (n ? round((count / n) * 100) : 0)),
      };
    }
    if (question.type === 'single') {
      const counts = {};
      for (const option of question.options) counts[option.value] = 0;
      parsedRows.forEach((row) => {
        const value = row.answers[question.id];
        if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(counts, value)) {
          counts[value] += 1;
        }
      });
      const n = Object.values(counts).reduce((sum, count) => sum + count, 0);
      const options = question.options.map((option) => ({
        value: option.value,
        label: option.label,
        count: counts[option.value],
        percent: n ? round((counts[option.value] / n) * 100) : 0,
      }));
      return { ...base, n, missing: sampleN - n, options };
    }
    if (question.type === 'multi') {
      const counts = {};
      for (const option of question.options) counts[option.value] = 0;
      let n = 0;
      parsedRows.forEach((row) => {
        const value = row.answers[question.id];
        if (Array.isArray(value) && value.length > 0) {
          n += 1;
          for (const picked of value) {
            if (typeof picked === 'string' && Object.prototype.hasOwnProperty.call(counts, picked)) {
              counts[picked] += 1;
            }
          }
        }
      });
      const options = question.options.map((option) => ({
        value: option.value,
        label: option.label,
        count: counts[option.value],
        percentOfRespondents: n ? round((counts[option.value] / n) * 100) : 0,
      }));
      return { ...base, n, missing: sampleN - n, options };
    }
    return base;
  });

  return {
    generatedAt: now,
    questionnaireId: q.id,
    questionnaireVersion: q.version,
    sampleN,
    dimensions,
    questions,
  };
}

export function aggregateSummaryText(aggregate) {
  const dims = aggregate.dimensions
    .map((d) => `${d.name}: mean=${d.mean ?? 'NA'}, sd=${d.sd ?? 'NA'}, n=${d.n}`)
    .join('; ');
  return `N=${aggregate.sampleN}; ${dims}`;
}
