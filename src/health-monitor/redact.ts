/**
 * Remove segredos de textos antes de logar ou enviar para IA externa.
 * Nunca envie logs crus para a API do Gemini: passe sempre por aqui.
 */
const PATTERNS: Array<[RegExp, string]> = [
  // token do Telegram (bot123456:ABC...)
  [/bot\d{6,}:[A-Za-z0-9_-]{20,}/g, 'bot[REDACTED]'],
  [/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/g, '[REDACTED]'],
  // chaves de API comuns (Google/Gemini, OpenAI-like)
  [/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED]'],
  [/sk-[A-Za-z0-9_-]{20,}/g, '[REDACTED]'],
  // JWT
  [/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]'],
  // Authorization / Bearer
  [/(authorization\s*[:=]\s*)(bearer\s+)?\S+/gi, '$1[REDACTED]'],
  [/\bbearer\s+\S+/gi, 'Bearer [REDACTED]'],
  // pares chave=valor sensíveis (senha, token, secret, api key, database_url...)
  [
    /\b(password|passwd|pwd|senha|token|secret|api[_-]?key|database_url|dsn)\s*[:=]\s*\S+/gi,
    '$1=[REDACTED]',
  ],
  // credenciais embutidas em URL: scheme://user:pass@host
  [/(\w[\w+.-]*:\/\/)[^/@\s:]+:[^/@\s]+@/g, '$1[REDACTED]@'],
  // chaves privadas PEM
  [/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[REDACTED PEM]'],
];

export function redactSecrets(text: string, maxLength = 2000): string {
  let out = text ?? '';
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  if (out.length > maxLength) {
    out = `${out.slice(0, maxLength)}… [truncado]`;
  }
  return out;
}
