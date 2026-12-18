-- 大学生 AI 使用报告平台：初始表结构

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  external_id TEXT,
  created_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'import')),
  questionnaire_version TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  scores_json TEXT NOT NULL,
  duration_ms INTEGER,
  report_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (report_status IN ('pending', 'generating', 'ready', 'failed')),
  report_json TEXT,
  report_model TEXT,
  report_prompt_version TEXT,
  report_generated_at INTEGER,
  report_started_at INTEGER,
  report_error TEXT,
  access_token_hash TEXT UNIQUE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_external
  ON submissions (external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_submissions_created
  ON submissions (created_at);
CREATE INDEX IF NOT EXISTS idx_submissions_status
  ON submissions (report_status);
CREATE INDEX IF NOT EXISTS idx_submissions_version
  ON submissions (questionnaire_version);

-- 总体报告 / 汇总统计只保留一份最新快照；is_public=0 时不对公众返回。
CREATE TABLE IF NOT EXISTS aggregate_reports (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  questionnaire_version TEXT NOT NULL,
  sample_n INTEGER NOT NULL,
  generated_at INTEGER NOT NULL,
  prompt_version TEXT,
  model TEXT,
  stats_json TEXT NOT NULL,
  report_json TEXT,
  is_public INTEGER NOT NULL DEFAULT 0
);
