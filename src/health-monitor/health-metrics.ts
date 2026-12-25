import { CheckResult } from './health-checks';
import { redactSecrets } from './redact';

/**
 * Histórico e métricas do monitor de saúde.
 *
 * Persistência mínima: JSONL append-only em arquivo local
 * (HEALTH_HISTORY_FILE), sem banco novo nem Sheets — o bot já usa
 * Sheets pros gastos e misturar telemetria lá só poluiria a planilha.
 * Na VPS o arquivo mora num volume da stack, sobrevive a restart.
 */

export interface HealthEvent {
  /** ISO timestamp da checagem. */
  ts: string;
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface TargetMetrics {
  name: string;
  checks: number;
  failures: number;
  /** % de checagens OK na janela (0-100, 1 casa). */
  uptimePct: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  /** Episódios de queda (transições ok -> falha) na janela. */
  incidents: number;
  lastOk: boolean | null;
  lastTs: string | null;
}

export function toEvent(result: CheckResult, now: Date): HealthEvent {
  return {
    ts: now.toISOString(),
    name: result.name,
    ok: result.ok,
    latencyMs: result.latencyMs,
    detail: redactSecrets(result.detail, 200),
  };
}

export function serializeEvents(events: HealthEvent[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

/** Parse tolerante: linha quebrada é ignorada, nunca derruba o monitor. */
export function parseHistory(content: string): HealthEvent[] {
  const events: HealthEvent[] = [];
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<HealthEvent>;
      if (
        typeof parsed.ts === 'string' &&
        typeof parsed.name === 'string' &&
        typeof parsed.ok === 'boolean' &&
        typeof parsed.latencyMs === 'number'
      ) {
        events.push({
          ts: parsed.ts,
          name: parsed.name,
          ok: parsed.ok,
          latencyMs: parsed.latencyMs,
          detail: typeof parsed.detail === 'string' ? parsed.detail : '',
        });
      }
    } catch {
      // linha corrompida: ignora
    }
  }
  return events;
}

/** Mantém só eventos dentro da retenção (dias). */
export function pruneHistory(
  events: HealthEvent[],
  retentionDays: number,
  now: Date,
): HealthEvent[] {
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  return events.filter((e) => Date.parse(e.ts) >= cutoff);
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

export function summarize(
  events: HealthEvent[],
  windowMs: number,
  now: Date,
): TargetMetrics[] {
  const cutoff = now.getTime() - windowMs;
  const byTarget = new Map<string, HealthEvent[]>();
  for (const e of events) {
    if (Date.parse(e.ts) < cutoff) continue;
    const list = byTarget.get(e.name) ?? [];
    list.push(e);
    byTarget.set(e.name, list);
  }
  return [...byTarget.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, list]) => {
      const ordered = [...list].sort((a, b) => a.ts.localeCompare(b.ts));
      const failures = ordered.filter((e) => !e.ok).length;
      let incidents = 0;
      let wasOk = true;
      for (const e of ordered) {
        if (!e.ok && wasOk) incidents += 1;
        wasOk = e.ok;
      }
      const latencies = ordered.map((e) => e.latencyMs);
      const last = ordered[ordered.length - 1];
      return {
        name,
        checks: ordered.length,
        failures,
        uptimePct:
          ordered.length === 0
            ? 100
            : Math.round(((ordered.length - failures) / ordered.length) * 1000) / 10,
        avgLatencyMs: Math.round(
          latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length),
        ),
        p95LatencyMs: percentile(latencies, 95),
        incidents,
        lastOk: last ? last.ok : null,
        lastTs: last ? last.ts : null,
      };
    });
}

function metricsLine(m: TargetMetrics): string {
  const icon = m.lastOk === null ? '⚪' : m.lastOk ? '✅' : '🔴';
  return (
    `${icon} *${m.name}* — uptime ${m.uptimePct}% (${m.checks} checagens, ` +
    `${m.incidents} queda(s)) · latência média ${m.avgLatencyMs}ms, p95 ${m.p95LatencyMs}ms`
  );
}

export function formatStatus(
  current: CheckResult[],
  metrics24h: TargetMetrics[],
  metrics7d: TargetMetrics[],
): string {
  const lines = current.map(
    (r) => `${r.ok ? '✅' : '🔴'} ${r.name} — ${r.detail} (${r.latencyMs}ms)`,
  );
  let msg = `🩺 *Saúde das aplicações*\n\n${lines.join('\n')}`;
  if (metrics24h.length > 0) {
    msg += `\n\n*Últimas 24h*\n${metrics24h.map(metricsLine).join('\n')}`;
  }
  if (metrics7d.length > 0) {
    msg += `\n\n*Últimos 7 dias*\n${metrics7d.map(metricsLine).join('\n')}`;
  }
  return redactSecrets(msg, 3500);
}

export function formatDailySummary(metrics24h: TargetMetrics[]): string {
  if (metrics24h.length === 0) {
    return '🩺 *Resumo diário de saúde*\n\nSem checagens registradas nas últimas 24h.';
  }
  const allOk = metrics24h.every((m) => m.incidents === 0 && m.lastOk);
  const header = allOk
    ? '🩺 *Resumo diário de saúde* — tudo de pé nas últimas 24h ✅'
    : '🩺 *Resumo diário de saúde* — houve queda(s) nas últimas 24h ⚠️';
  return redactSecrets(
    `${header}\n\n${metrics24h.map(metricsLine).join('\n')}`,
    3500,
  );
}

/**
 * Dead-man switch (healthchecks.io e afins): o monitor pinga a URL a
 * cada ciclo; se a VPS/bot morrer, o ping para e o serviço externo
 * avisa — é o único jeito de detectar a queda da própria VPS.
 * Com alvo alertado como down, pinga `<url>/fail`.
 * A URL contém um UUID secreto: nunca logar.
 */
export function deadManPingUrl(baseUrl: string, anyDown: boolean): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return anyDown ? `${trimmed}/fail` : trimmed;
}
