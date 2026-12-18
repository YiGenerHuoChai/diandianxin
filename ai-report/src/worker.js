import { QUESTIONNAIRE, publicQuestionnaire, allQuestions } from './questionnaire.js';
import { validateAnswers, scoreAnswers } from './scoring.js';
import { generatePersonalReport } from './reporting.js';
import { PROMPT_VERSION } from './prompts.js';
import { buildAggregate } from './aggregate.js';

const Q = QUESTIONNAIRE;
const APP_PATHS = new Set(['/', '/survey', '/report', '/admin', '/insights']);
const DAY_MS = 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function isMock(env) {
  const value = String(env.LLM_MOCK || '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function htmlResponse(text, status = 200) {
  return new Response(text, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-security-policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

function redirect(location, status = 308) {
  return new Response(null, { status, headers: { location } });
}

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function toHex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomId() {
  return toHex(randomBytes(10));
}

function randomToken() {
  return base64url(randomBytes(32));
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

async function timingSafeEqual(a, b) {
  const [left, right] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(a))),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(b))),
  ]);
  const x = new Uint8Array(left);
  const y = new Uint8Array(right);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function readJson(request, maxBytes = 256 * 1024) {
  const length = Number(request.headers.get('content-length') || '0');
  if (length > maxBytes) throw new HttpError(413, '提交的内容太大了。');
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, '提交的内容太大了。');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, '请求内容不是合法的 JSON。');
  }
}

function bearer(request) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : '';
}

async function requireAdmin(request, env) {
  const expected = (env.ADMIN_KEY || '').trim();
  if (!expected) throw new HttpError(503, '研究者口令还没有配置。');
  const provided = bearer(request);
  if (!provided || !(await timingSafeEqual(provided, expected))) {
    throw new HttpError(401, '研究者口令不正确。');
  }
}

async function findByToken(env, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{30,60}$/.test(token)) {
    throw new HttpError(400, '报告访问码格式不正确。');
  }
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT * FROM submissions WHERE access_token_hash = ?').bind(hash).first();
  if (!row) throw new HttpError(404, '没有找到这份报告。请检查链接是否完整，或重新完成问卷。');
  return row;
}

function reportView(row) {
  let report = null;
  if (row.report_status === 'ready' && row.report_json) {
    try {
      report = JSON.parse(row.report_json);
    } catch {
      report = null;
    }
  }
  const scores = JSON.parse(row.scores_json);
  return {
    ok: true,
    status: row.report_status,
    id: row.id.slice(0, 10),
    createdAt: row.created_at,
    generatedAt: row.report_generated_at,
    questionnaire: {
      id: Q.id,
      version: Q.version,
      stage: Q.stage,
      title: Q.title,
      dimensions: Q.dimensions.map((d) => ({
        id: d.id,
        name: d.name,
        en: d.en,
        description: d.description,
        polarity: d.polarity,
        color: d.color,
      })),
    },
    scores,
    report,
    model: row.report_model || null,
    promptVersion: row.report_prompt_version || null,
    isMock: row.report_model === 'local-mock',
    error: row.report_status === 'failed' ? '报告生成没有完成，可以点击下方按钮重试。' : null,
  };
}

function timestampFrom(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

async function createSubmission(request, env) {
  const body = await readJson(request, 200 * 1024);
  if (body.website) throw new HttpError(400, '提交失败。');
  if (body.consent !== true) throw new HttpError(400, '请先勾选知情同意，再提交问卷。');
  const validation = validateAnswers(Q, body.answers || {});
  if (!validation.ok) {
    throw new HttpError(400, '有些题目还没有完成，请再检查一下。', { fields: validation.errors });
  }
  const now = Date.now();
  const rawLimit = Number.parseInt(env.MAX_WEB_SUBMISSIONS_PER_DAY || '500', 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 500;
  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM submissions WHERE source = 'web' AND created_at > ?",
  ).bind(now - DAY_MS).first();
  if (countRow && Number(countRow.n) >= limit) {
    throw new HttpError(429, '今天匿名答卷的名额已经满了，请明天再来。');
  }
  const scoring = scoreAnswers(Q, validation.clean);
  const id = randomId();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const duration = Number(body.durationMs);
  const durationMs = Number.isFinite(duration) ? Math.max(0, Math.min(3600000, Math.round(duration))) : null;
  await env.DB.prepare(
    `INSERT INTO submissions
      (id, created_at, source, questionnaire_version, answers_json, scores_json, duration_ms, report_status, access_token_hash)
     VALUES (?, ?, 'web', ?, ?, ?, ?, 'pending', ?)`,
  )
    .bind(id, now, Q.version, JSON.stringify(validation.clean), JSON.stringify(scoring), durationMs, tokenHash)
    .run();
  return json(
    { ok: true, id, token, reportUrl: `/report#${token}`, createdAt: now },
    201,
  );
}

async function claimAndGenerate(request, env, ctx) {
  const body = await readJson(request, 16 * 1024);
  const row = await findByToken(env, body.token);
  if (row.report_status === 'ready') return json({ ok: true, status: 'ready' });
  const now = Date.now();
  const staleMs = Math.max(Number(env.GENERATION_STALE_MS || 120000), 30000);
  const result = await env.DB.prepare(
    `UPDATE submissions
        SET report_status = 'generating', report_started_at = ?, report_error = NULL
      WHERE id = ?
        AND (report_status IN ('pending', 'failed')
             OR (report_status = 'generating' AND (report_started_at IS NULL OR report_started_at < ?)))`,
  )
    .bind(now, row.id, now - staleMs)
    .run();
  const changes = Number(result?.meta?.changes ?? result?.meta?.rows_written ?? 0);
  if (changes < 1) {
    const fresh = await env.DB.prepare('SELECT report_status FROM submissions WHERE id = ?').bind(row.id).first();
    return json({ ok: true, status: fresh ? fresh.report_status : 'generating' }, 202);
  }
  ctx.waitUntil(generateAndStore(env, row.id));
  return json({ ok: true, status: 'generating' }, 202);
}

async function generateAndStore(env, id) {
  try {
    const row = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?').bind(id).first();
    if (!row) return;
    if (row.questionnaire_version !== Q.version) {
      throw new Error('问卷版本与生成器版本不一致');
    }
    const scoring = JSON.parse(row.scores_json);
    const result = await generatePersonalReport(env, Q, scoring);
    await env.DB.prepare(
      `UPDATE submissions
          SET report_status = 'ready', report_json = ?, report_model = ?,
              report_prompt_version = ?, report_generated_at = ?, report_error = NULL
        WHERE id = ?`,
    )
      .bind(JSON.stringify(result.report), result.model, result.promptVersion, Date.now(), id)
      .run();
  } catch (error) {
    const message = (error && error.message ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 500);
    console.error('report generation failed:', message);
    try {
      await env.DB.prepare("UPDATE submissions SET report_status = 'failed', report_error = ? WHERE id = ?")
        .bind(message, id)
        .run();
    } catch (inner) {
      console.error('failed to mark report as failed:', inner && inner.message ? inner.message : inner);
    }
  }
}

async function adminOverview(request, env) {
  await requireAdmin(request, env);
  const counts = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN source = 'web' THEN 1 ELSE 0 END) AS web,
            SUM(CASE WHEN source = 'import' THEN 1 ELSE 0 END) AS imported,
            SUM(CASE WHEN report_status = 'ready' THEN 1 ELSE 0 END) AS ready,
            SUM(CASE WHEN report_status = 'generating' THEN 1 ELSE 0 END) AS generating,
            SUM(CASE WHEN report_status = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN report_status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM submissions`,
  ).first();
  const recentResult = await env.DB.prepare(
    'SELECT id, created_at, source, report_status, scores_json, report_model FROM submissions ORDER BY created_at DESC LIMIT 30',
  ).all();
  const recent = (recentResult.results || []).map((row) => {
    let scores = {};
    try {
      const parsed = JSON.parse(row.scores_json);
      scores = Object.fromEntries((parsed.dimensions || []).map((d) => [d.id, d.score]));
    } catch {
      scores = {};
    }
    return {
      id: String(row.id).slice(0, 10),
      createdAt: row.created_at,
      source: row.source,
      reportStatus: row.report_status,
      reportModel: row.report_model,
      scores,
    };
  });
  const normalizedCounts = {};
  for (const key of ['total', 'web', 'imported', 'ready', 'generating', 'pending', 'failed']) {
    normalizedCounts[key] = Number(counts ? counts[key] || 0 : 0);
  }
  return json({ ok: true, counts: normalizedCounts, recent, now: Date.now() });
}

async function adminAggregate(request, env) {
  await requireAdmin(request, env);
  const result = await env.DB.prepare('SELECT answers_json, scores_json FROM submissions').all();
  const aggregate = buildAggregate(Q, result.results || []);
  return json({ ok: true, aggregate });
}

async function adminExport(request, env) {
  await requireAdmin(request, env);
  const result = await env.DB.prepare(
    `SELECT id, external_id, created_at, source, questionnaire_version, answers_json, scores_json,
            duration_ms, report_status, report_json, report_model, report_prompt_version,
            report_generated_at, report_error
       FROM submissions ORDER BY created_at ASC`,
  ).all();
  const rows = (result.results || []).map((row) => ({
    id: row.id,
    external_id: row.external_id,
    created_at: row.created_at,
    source: row.source,
    questionnaire_version: row.questionnaire_version,
    answers: JSON.parse(row.answers_json),
    scores: JSON.parse(row.scores_json),
    duration_ms: row.duration_ms,
    report_status: row.report_status,
    report: row.report_json ? JSON.parse(row.report_json) : null,
    report_model: row.report_model,
    report_prompt_version: row.report_prompt_version,
    report_generated_at: row.report_generated_at,
    report_error: row.report_error,
  }));
  return json({
    ok: true,
    exportedAt: Date.now(),
    questionnaire: { id: Q.id, version: Q.version, title: Q.title },
    rows,
  });
}

async function adminImport(request, env) {
  await requireAdmin(request, env);
  const body = await readJson(request, 6 * 1024 * 1024);
  const input = Array.isArray(body) ? body : body.rows;
  if (!Array.isArray(input) || input.length === 0) throw new HttpError(400, '没有可导入的数据行。');
  if (input.length > 5000) throw new HttpError(400, '一次最多导入 5000 行，请拆分文件。');

  const errors = [];
  const statements = [];
  let seenExternal = 0;
  for (let index = 0; index < input.length; index += 1) {
    const item = input[index] || {};
    const answers = item.answers && typeof item.answers === 'object' ? item.answers : item;
    const validation = validateAnswers(Q, answers);
    if (!validation.ok) {
      errors.push({ row: index + 1, errors: validation.errors.slice(0, 4).map((e) => `${e.id}: ${e.message}`) });
      continue;
    }
    const scoring = scoreAnswers(Q, validation.clean);
    const externalId = item.external_id === undefined || item.external_id === null || item.external_id === ''
      ? null
      : String(item.external_id).slice(0, 120);
    if (externalId !== null) seenExternal += 1;
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO submissions
          (id, external_id, created_at, source, questionnaire_version, answers_json, scores_json, report_status, access_token_hash)
         VALUES (?, ?, ?, 'import', ?, ?, ?, 'pending', NULL)`,
      ).bind(
        randomId(),
        externalId,
        timestampFrom(item.created_at),
        Q.version,
        JSON.stringify(validation.clean),
        JSON.stringify(scoring),
      ),
    );
  }

  let inserted = 0;
  for (let i = 0; i < statements.length; i += 25) {
    const chunk = statements.slice(i, i + 25);
    try {
      const results = await env.DB.batch(chunk);
      for (const result of results) {
        inserted += Number(result?.meta?.changes ?? result?.meta?.rows_written ?? 0);
      }
    } catch (error) {
      throw new HttpError(400, `第 ${i + 1} 行开始的数据块写入失败：${error.message || error}`);
    }
  }

  const valid = statements.length;
  return json({
    ok: true,
    received: input.length,
    valid,
    inserted,
    skippedInvalid: errors.length,
    duplicatesOrIgnored: valid - inserted,
    errors: errors.slice(0, 80),
    questionnaireVersion: Q.version,
  });
}

async function serveApp(request, env, url) {
  const assetUrl = new URL('/index.html', url.origin);
  const assetResponse = await env.ASSETS.fetch(new Request(assetUrl.toString(), {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
    headers: request.headers,
  }));
  if (!assetResponse.ok) return new Response('页面资源暂时不可用。', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const html = await assetResponse.text();
  return htmlResponse(request.method === 'HEAD' ? '' : html, 200);
}

async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path.startsWith('/api/')) {
    if (path === '/api/health' && method === 'GET') {
      let dbOk = false;
      try {
        const ping = await env.DB.prepare('SELECT 1 AS ok').first();
        dbOk = Boolean(ping);
      } catch {
        dbOk = false;
      }
      const mock = isMock(env);
      return json({
        ok: true,
        name: 'ai-report',
        time: Date.now(),
        db: dbOk,
        questionnaire: { id: Q.id, version: Q.version, stage: Q.stage, title: Q.title, questionCount: allQuestions(Q).length },
        promptVersion: PROMPT_VERSION,
        llm: {
          mode: mock ? 'mock' : env.DEEPSEEK_API_KEY ? 'deepseek' : 'unconfigured',
          model: mock ? 'local-mock' : env.DEEPSEEK_MODEL || 'deepseek-chat',
        },
      });
    }
    if (path === '/api/questionnaire' && method === 'GET') {
      return json({ ok: true, questionnaire: publicQuestionnaire(Q) });
    }
    if (path === '/api/submissions' && method === 'POST') {
      return createSubmission(request, env);
    }
    if (path === '/api/report/get' && method === 'POST') {
      const body = await readJson(request, 16 * 1024);
      const row = await findByToken(env, body.token);
      return json(reportView(row));
    }
    if (path === '/api/report/generate' && method === 'POST') {
      return claimAndGenerate(request, env, ctx);
    }
    if (path === '/api/admin/session' && method === 'POST') {
      const body = await readJson(request, 8 * 1024);
      const expected = (env.ADMIN_KEY || '').trim();
      if (!expected) throw new HttpError(503, '研究者口令还没有配置。');
      if (typeof body.key !== 'string' || !(await timingSafeEqual(body.key, expected))) {
        throw new HttpError(401, '研究者口令不正确。');
      }
      return json({ ok: true });
    }
    if (path === '/api/admin/overview' && method === 'POST') return adminOverview(request, env);
    if (path === '/api/admin/aggregate' && method === 'POST') return adminAggregate(request, env);
    if (path === '/api/admin/export' && method === 'POST') return adminExport(request, env);
    if (path === '/api/admin/import' && method === 'POST') return adminImport(request, env);
    throw new HttpError(404, '没有这个接口。');
  }

  if (method !== 'GET' && method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
  if (path === '/index.html') return redirect('/', 308);
  if (path !== '/' && path.endsWith('/') && APP_PATHS.has(path.slice(0, -1))) {
    return redirect(path.slice(0, -1) + url.search, 308);
  }
  if (path.startsWith('/assets/') || path === '/favicon.svg' || path === '/robots.txt') {
    return env.ASSETS.fetch(request);
  }
  if (APP_PATHS.has(path)) return serveApp(request, env, url);
  return new Response('404 · 没有这个页面', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleRequest(request, env, ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ ok: false, error: error.message, details: error.details }, error.status);
      }
      console.error('unhandled error:', error && error.stack ? error.stack : error);
      return json({ ok: false, error: '服务器暂时出了点问题，请稍后再试。' }, 500);
    }
  },
};
