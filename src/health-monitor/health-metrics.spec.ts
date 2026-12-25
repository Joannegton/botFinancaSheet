import { checkHttp } from './health-checks';
import {
  HealthEvent,
  deadManPingUrl,
  formatDailySummary,
  formatStatus,
  parseHistory,
  percentile,
  pruneHistory,
  serializeEvents,
  summarize,
  toEvent,
} from './health-metrics';

const ev = (
  name: string,
  ok: boolean,
  latencyMs: number,
  minutesAgo: number,
  now: Date,
): HealthEvent => ({
  ts: new Date(now.getTime() - minutesAgo * 60000).toISOString(),
  name,
  ok,
  latencyMs,
  detail: ok ? 'HTTP 200' : 'HTTP 502',
});

describe('health-metrics', () => {
  const now = new Date('2026-12-25T12:00:00Z');

  it('summarize calcula uptime, latência média/p95 e quedas', () => {
    const events = [
      ev('auth', true, 10, 50, now),
      ev('auth', true, 20, 40, now),
      ev('auth', false, 100, 30, now),
      ev('auth', false, 100, 20, now),
      ev('auth', true, 30, 10, now),
      ev('auth', true, 10, 60 * 48, now), // fora da janela de 24h
    ];
    const [m] = summarize(events, 24 * 60 * 60 * 1000, now);
    expect(m.checks).toBe(5);
    expect(m.failures).toBe(2);
    expect(m.uptimePct).toBe(60);
    expect(m.incidents).toBe(1);
    expect(m.avgLatencyMs).toBe(52);
    expect(m.p95LatencyMs).toBe(100);
    expect(m.lastOk).toBe(true);
  });

  it('percentile lida com lista vazia e unitária', () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([42], 95)).toBe(42);
  });

  it('histórico JSONL faz round-trip e ignora linha quebrada', () => {
    const events = [ev('morada', true, 5, 5, now), ev('morada', false, 9, 0, now)];
    const parsed = parseHistory(serializeEvents(events) + 'lixo{\n\n');
    expect(parsed).toHaveLength(2);
    expect(parsed[1].ok).toBe(false);
  });

  it('pruneHistory remove eventos além da retenção', () => {
    const events = [ev('auth', true, 1, 60 * 24 * 40, now), ev('auth', true, 1, 0, now)];
    expect(pruneHistory(events, 30, now)).toHaveLength(1);
  });

  it('toEvent filtra segredo do detalhe', () => {
    const e = toEvent(
      { name: 'auth', ok: false, latencyMs: 1, detail: 'password=abc123 falhou' },
      now,
    );
    expect(e.detail).not.toContain('abc123');
  });

  it('formatStatus e resumo diário incluem métricas', () => {
    const metrics = summarize([ev('auth', true, 10, 5, now)], 86400000, now);
    const status = formatStatus(
      [{ name: 'auth', ok: true, latencyMs: 10, detail: 'HTTP 200' }],
      metrics,
      metrics,
    );
    expect(status).toContain('uptime 100%');
    expect(status).toContain('Últimos 7 dias');
    expect(formatDailySummary(metrics)).toContain('tudo de pé');
    expect(formatDailySummary([])).toContain('Sem checagens');
  });

  it('dead-man ping usa /fail só com alvo down', () => {
    expect(deadManPingUrl('https://hc-ping.com/uuid', false)).toBe(
      'https://hc-ping.com/uuid',
    );
    expect(deadManPingUrl('https://hc-ping.com/uuid/', true)).toBe(
      'https://hc-ping.com/uuid/fail',
    );
  });

  it('checkHttp aceita HEAD leve', async () => {
    let method = '';
    const res = await checkHttp(
      'portifolio',
      'http://x',
      1000,
      async (_url, init) => {
        method = init?.method ?? '';
        return { status: 200 };
      },
      'HEAD',
    );
    expect(method).toBe('HEAD');
    expect(res.ok).toBe(true);
  });
});
