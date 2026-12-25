import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CheckResult } from './health-checks';
import { redactSecrets } from './redact';

/**
 * Resume uma falha com o Gemini. Só é chamado quando algo cai (transição
 * down), nunca no ciclo saudável. Sem GEMINI_API_KEY ou em erro da API,
 * retorna null e o alerta sai só com os dados crus (já filtrados).
 */
@Injectable()
export class GeminiSummaryService {
  private readonly logger = new Logger(GeminiSummaryService.name);

  constructor(private readonly config: ConfigService) {}

  async summarizeFailure(results: CheckResult[]): Promise<string | null> {
    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) return null;
    const model = this.config.get<string>('GEMINI_MODEL') || 'gemini-2.0-flash';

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
      'Com base só nestes resultados de health check, responda em português, ' +
      'em até 4 linhas curtas: o que provavelmente caiu e o primeiro passo ' +
      `para investigar. Não invente dados.\n\n${facts}`;

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!res.ok) {
        this.logger.warn(`Gemini respondeu HTTP ${res.status}; alerta sem resumo IA`);
        return null;
      }
      const json: any = await res.json();
      const text: string | undefined =
        json?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? redactSecrets(text.trim(), 1000) : null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'erro desconhecido';
      this.logger.warn(`Falha ao chamar Gemini: ${redactSecrets(msg, 200)}`);
      return null;
    }
  }
}
