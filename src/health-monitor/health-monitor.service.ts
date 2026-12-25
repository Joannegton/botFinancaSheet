import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as cron from 'node-cron';
import {
  CheckResult,
  TargetState,
  checkHttp,
  checkTcp,
  evaluateTransitions,
} from './health-checks';
import { OpencodeSummaryService } from './opencode-summary.service';
import { redactSecrets } from './redact';

/**
 * Monitor de saúde das aplicações da VPS.
 *
 * - Cron (node-cron, mesmo padrão do SchedulerService) checa auth,
 *   portfólio, Morada (/healthz público) e Postgres (TCP).
 * - Sem Docker socket: só HTTP/TCP, nada de root no host.
 * - Alerta no Telegram só em transição (caiu após N falhas / recuperou).
 * - OpenCode CLI resume só na queda; sem CLI, alerta sai sem resumo.
 * - Desligável com HEALTH_MONITOR_ENABLED=false.
 */
@Injectable()
export class HealthMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthMonitorService.name);
  private task: cron.ScheduledTask | null = null;
  private readonly states = new Map<string, TargetState>();
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly opencode: OpencodeSummaryService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('HEALTH_MONITOR_ENABLED') === 'false') {
      this.logger.log('🩺 Monitor de saúde desativado (HEALTH_MONITOR_ENABLED=false)');
      return;
    }
    const expression =
      this.config.get<string>('HEALTH_MONITOR_CRON') || '0 */5 * * * *';
    if (!cron.validate(expression)) {
      this.logger.error(`HEALTH_MONITOR_CRON inválido: ${expression}; monitor não iniciado`);
      return;
    }
    this.task = cron.schedule(expression, () => {
      void this.runOnce();
    });
    this.logger.log(`🩺 Monitor de saúde ativo (cron: ${expression})`);
  }

  onModuleDestroy(): void {
    this.task?.stop();
  }

  /** Um ciclo completo de checagem + alertas de transição. */
  async runOnce(): Promise<CheckResult[]> {
    if (this.running) return [];
    this.running = true;
    try {
      const results = await this.checkAll();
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
      return results;
    } finally {
      this.running = false;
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
      checkHttp('portifolio', portfolioUrl, timeoutMs),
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
    if (summary) {
      message += `\n\n🤖 ${summary}`;
    }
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
      // Token vai na URL da API do Telegram; nunca logar essa URL.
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
