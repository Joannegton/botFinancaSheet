import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { CheckResult } from './health-checks';
import { redactSecrets } from './redact';

export type CommandRunner = (
  command: string,
  args: string[],
  options: { timeoutMs: number; cwd: string },
) => Promise<{ stdout: string; stderr: string }>;

const defaultRunner: CommandRunner = (command, args, { timeoutMs, cwd }) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: timeoutMs, cwd, maxBuffer: 1024 * 1024, shell: false },
      (error, stdout, stderr) => {
        if (error) reject(error);
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });

/**
 * Resume uma falha com o OpenCode CLI local (`opencode run`, modo
 * não-interativo), reaproveitando o login/modelo gratuito já configurado
 * na VPS. Só é chamado quando algo cai (transição down), nunca no ciclo
 * saudável.
 *
 * Sem shell (execFile): o prompt vai como argumento, nada do health check
 * vira comando. Se o CLI não existir no container/host, der erro ou
 * estourar o timeout, retorna null e o alerta sai só com os dados crus
 * (já filtrados por redactSecrets).
 */
@Injectable()
export class OpencodeSummaryService {
  private readonly logger = new Logger(OpencodeSummaryService.name);
  /** Substituível em teste; em produção executa o binário de verdade. */
  runner: CommandRunner = defaultRunner;

  constructor(private readonly config: ConfigService) {}

  async summarizeFailure(results: CheckResult[]): Promise<string | null> {
    if (this.config.get<string>('OPENCODE_SUMMARY_ENABLED') === 'false') {
      return null;
    }
    const command =
      this.config.get<string>('OPENCODE_COMMAND') || 'opencode';
    const model = this.config.get<string>('OPENCODE_MODEL');
    const timeoutMs = Math.max(
      1000,
      Number(this.config.get<string>('OPENCODE_TIMEOUT_MS') || 60000),
    );
    const cwd = this.config.get<string>('OPENCODE_CWD') || '/tmp';

    // Só status/latência/detalhe filtrado: nenhum log cru, nenhum segredo.
    const facts = results
      .map(
        (r) =>
          `- ${r.name}: ${r.ok ? 'OK' : 'FALHOU'} (${r.latencyMs}ms) ${redactSecrets(r.detail, 300)}`,
      )
      .join('\n');
    const prompt =
      'Você monitora aplicações pessoais numa VPS (auth NestJS, portfólio Next.js, ' +
      'Morada PWA/API, Postgres central, tudo atrás de Cloudflare Tunnel). ' +
      'Responda só com texto, sem usar ferramentas, sem ler ou alterar arquivos. ' +
      'Com base só nestes resultados de health check, responda em português, ' +
      'em até 4 linhas curtas: o que provavelmente caiu e o primeiro passo ' +
      `para investigar. Não invente dados.\n\n${facts}`;

    const args = ['run', ...(model ? ['--model', model] : []), prompt];
    try {
      const { stdout } = await this.runner(command, args, { timeoutMs, cwd });
      const clean = stdout.replace(/\x1b\[[0-9;]*m/g, '').trim();
      return clean ? redactSecrets(clean, 1000) : null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'erro desconhecido';
      this.logger.warn(
        `OpenCode indisponível/falhou (${redactSecrets(msg, 200)}); alerta sem resumo IA`,
      );
      return null;
    }
  }
}
