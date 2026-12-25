import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as cron from 'node-cron';
import { promises as fs } from 'fs';
import * as path from 'path';
import {
  CheckResult,
  TargetState,
  checkHttp,
  checkTcp,
  evaluateTransitions,
} from './health-checks';
import {
  HealthEvent,
  deadManPingUrl,
  formatDailySummary,
  formatStatus,
  parseHistory,
  pruneHistory,
  serializeEvents,
  summarize,
  toEvent,
} from './health-metrics';
import { OpencodeSummaryService } from './opencode-summary.service';
import { redactSecrets } from './redact';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Monitor de saúde das aplicações da VPS.
 *
 * - Cron checa auth (/auth/public-key), portfólio (HEAD /, sem
 *   renderizar a página), Morada (/healthz público) e Postgres (TCP).
 *   Endpoints leves/dedicados: custo quase zero pras aplicações.
 * - Sem Docker socket: só HTTP/TCP, nada de root no host.
 * - Histórico JSONL local (HEALTH_HISTORY_FILE) com retenção;
 *   métricas de uptime/latência (média e p95)/quedas em 24h e 7d.
 * - Alerta no Telegram só em transição; comando /saude mostra status
 *   + métricas; resumo diário opcional (HEALTH_DAILY_SUMMARY_CRON).
 * - Dead-man switch opcional (HEALTH_DEADMAN_URL, estilo
 *   healthchecks.io): ping a cada ciclo, `/fail` com alvo down. Se a
 *   VPS inteira cair, o ping para e o serviço externo avisa.
 * - OpenCode CLI resume só na queda; sem CLI, alerta sai sem resumo.
 * - Desligável com HEALTH_MONITOR_ENABLED=false.
 */
@Injectable()
export class HealthMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthMonitorService.name);
  private task: cron.ScheduledTask | null = null;
  private dailyTask: cron.ScheduledTask | null = null;
  private readonly states = new Map<string, TargetState>();
  private history: HealthEvent[] = [];
  private lastResults: CheckResult[] = [];
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly opencode: OpencodeSummaryService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.config.get<string>('HEALTH_MONITOR_ENABLED') === 'false') {
      this.logger.log('🩺 Monitor de saúde desativado (HEALTH_MONITOR_ENABLED=false)');
      return;
    }
    await this.loadHistory();
    const expression =
      this.config.get<string>('HEALTH_MONITOR_CRON') || '0 */5 * * * *';
    if (!cron.validate(expression)) {
      this.logger.error(`HEALTH_MONITOR_CRON inválido: ${expression}; monitor não iniciado`);
      return;
    }
    this.task = cron.schedule(expression, () => {
      void this.runOnce();
    });
    this.logger.log(
      `🩺 Monitor de saúde ativo (cron: ${expression}, histórico: ${this.historyFile()})`,
    );
    const dailyCron = this.config.get<string>('HEALTH_DAILY_SUMMARY_CRON');
    if (dailyCron) {
      if (cron.validate(dailyCron)) {
        this.dailyTask = cron.schedule(
          dailyCron,
          () => {
            void this.sendDailySummary();
          },
          { timezone: 'America/Sao_Paulo' },
        );
        this.logger.log(`🩺 Resumo diário de saúde ativo (cron: ${dailyCron})`);
      } else {
        this.logger.error(`HEALTH_DAILY_SUMMARY_CRON inválido: ${dailyCron}`);
      }
    }
  }

  onModuleDestroy(): void {
    this.task?.stop();
    this.dailyTask?.stop();
  }

  /** Um ciclo completo: checagem, histórico, alertas e dead-man ping. */
  async runOnce(): Promise<CheckResult[]> {
    if (this.running) return this.lastResults;
    this.running = true;
    try {
      const results = await this.checkAll();
      this.lastResults = results;
      await this.recordHistory(results);
      const threshold = Math.max(
        1,
        Number(this.config.get<string>('HEALTH_FAILURE_THRESHOLD') || 2),
      );
      const transitions = evaluateTransitions(results, this.states, threshold);
      for (const transition of transitions) {
        if (transition.kind === 'down') {
          const summary = await this.opencode.summarizeFailure(results);
          await this.sendTelegram(this.formatDown(results, summary));
        } else {
          await this.sendTelegram(
            `✅ *${transition.result.name} recuperou* (${transition.result.latencyMs}ms, ${transition.result.detail})`,
          );
        }
      }
      const anyDown = [...this.states.values()].some((s) => s.alertedDown);
      await this.pingDeadMan(anyDown);
      return results;
    } finally {
      this.running = false;
    }
  }

  /** Texto do comando /saude: status atual + métricas 24h/7d. */
  async getStatusMessage(): Promise<string> {
    const current =
      this.lastResults.length > 0 ? this.lastResults : await this.runOnce();
    const now = new Date();
    return formatStatus(
      current,
      summarize(this.history, DAY_MS, now),
      summarize(this.history, 7 * DAY_MS, now),
    );
  }

  async sendDailySummary(): Promise<void> {
    const metrics = summarize(this.history, DAY_MS, new Date());
    await this.sendTelegram(formatDailySummary(metrics));
  }

  private historyFile(): string {
    return (
      this.config.get<string>('HEALTH_HISTORY_FILE') ||
      path.join(process.cwd(), 'data', 'health-history.jsonl')
    );
  }

  private retentionDays(): number {
    return Math.max(
      1,
      Number(this.config.get<string>('HEALTH_HISTORY_RETENTION_DAYS') || 30),
    );
  }

  private async loadHistory(): Promise<void> {
    try {
      const content = await fs.readFile(this.historyFile(), 'utf8');
      this.history = pruneHistory(parseHistory(content), this.retentionDays(), new Date());
      this.logger.log(`🩺 Histórico de saúde carregado: ${this.history.length} checagens`);
    } catch {
      this.history = [];
    }
  }

  private async recordHistory(results: CheckResult[]): Promise<void> {
    const now = new Date();
    const events = results.map((r) => toEvent(r, now));
    this.history = pruneHistory([...this.history, ...events], this.retentionDays(), now);
    try {
      const file = this.historyFile();
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, serializeEvents(events), 'utf8');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'erro desconhecido';
      this.logger.warn(`Não consegui gravar histórico de saúde: ${redactSecrets(msg, 200)}`);
    }
  }

  /** Ping externo; URL é segredo (UUID), nunca logar. */
  private async pingDeadMan(anyDown: boolean): Promise<void> {
    const base = this.config.get<string>('HEALTH_DEADMAN_URL');
    if (!base) return;
    try {
      await fetch(deadManPingUrl(base, anyDown), {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      this.logger.warn('Dead-man switch: ping externo falhou (sem detalhe)');
    }
  }

  private async checkAll(): Promise<CheckResult[]> {
    const timeoutMs = Number(this.config.get<string>('HEALTH_TIMEOUT_MS') || 5000);
    const authUrl =
      this.config.get<string>('HEALTH_AUTH_URL') ||
      'http://auth-server:3000/auth/public-key';
    const portfolioUrl =
      this.config.get<string>('HEALTH_PORTFOLIO_URL') ||
      'http://portfolio-app:3000/';
    const moradaUrl =
      this.config.get<string>('HEALTH_MORADA_URL') ||
      'https://morada.joannegton.com/healthz';
    const pgHost =
      this.config.get<string>('HEALTH_POSTGRES_HOST') || 'postgres-central';
    const pgPort = Number(this.config.get<string>('HEALTH_POSTGRES_PORT') || 5432);
    const results = await Promise.all([
      checkHttp('auth', authUrl, timeoutMs),
      checkHttp('portifolio', portfolioUrl, timeoutMs, undefined, 'HEAD'),
      checkHttp('morada', moradaUrl, timeoutMs),
      checkTcp('postgres', pgHost, pgPort, timeoutMs),
    ]);
    for (const r of results) {
      const line = `${r.name}: ${r.ok ? 'OK' : 'FALHOU'} ${r.latencyMs}ms ${r.detail}`;
      if (r.ok) this.logger.debug(line);
      else this.logger.warn(line);
    }
    return results;
  }

  private formatDown(results: CheckResult[], summary: string | null): string {
    const lines = results.map(
      (r) => `${r.ok ? '✅' : '🔴'} ${r.name} — ${r.detail} (${r.latencyMs}ms)`,
    );
    let message = `🚨 *Saúde das aplicações*\n\n${lines.join('\n')}`;
    if (summary) message += `\n\n🤖 ${summary}`;
    return redactSecrets(message, 3500);
  }

  private async sendTelegram(text: string): Promise<void> {
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    const chatId =
      this.config.get<string>('HEALTH_ALERT_CHAT_ID') ||
      this.config.get<string>('TELEGRAM_USER_ID');
    if (!token || !chatId) {
      this.logger.warn('Alerta de saúde sem TELEGRAM_BOT_TOKEN/chat id; não enviado');
      return;
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'Markdown',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        this.logger.warn(`Telegram respondeu HTTP ${res.status} ao alerta de saúde`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'erro desconhecido';
      this.logger.warn(`Falha ao enviar alerta Telegram: ${redactSecrets(msg, 200)}`);
    }
  }
}
