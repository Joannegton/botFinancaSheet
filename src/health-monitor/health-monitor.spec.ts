import { checkHttp, evaluateTransitions, TargetState } from './health-checks';
import { redactSecrets } from './redact';

describe('redactSecrets', () => {
  it('remove token do Telegram, chave Google e senha em URL', () => {
    const dirty =
      'bot123456789:AAEabcdefghijklmnopqrstuvwxyz0123456789 ' +
      'AIzaSyA1234567890abcdefghijklmnopqrstu ' +
      'postgresql://user:segredo@postgres-central:5432/auth password=abc123';
    const clean = redactSecrets(dirty);
    expect(clean).not.toContain('AAEabcdefghijklmnopqrstuvwxyz');
    expect(clean).not.toContain('AIza');
    expect(clean).not.toContain('segredo');
    expect(clean).not.toContain('abc123');
  });

  it('trunca textos longos', () => {
    expect(redactSecrets('a'.repeat(5000), 100).length).toBeLessThan(120);
  });
});

describe('checkHttp', () => {
  it('status < 500 é OK, >= 500 é falha', async () => {
    const ok = await checkHttp('auth', 'http://x', 1000, async () => ({ status: 200 }));
    const down = await checkHttp('auth', 'http://x', 1000, async () => ({ status: 502 }));
    expect(ok.ok).toBe(true);
    expect(down.ok).toBe(false);
  });

  it('erro de rede vira falha com detalhe filtrado', async () => {
    const res = await checkHttp('auth', 'http://x', 1000, async () => {
      throw new Error('connect failed password=abc123');
    });
    expect(res.ok).toBe(false);
    expect(res.detail).not.toContain('abc123');
  });
});

describe('evaluateTransitions', () => {
  const fail = { name: 'auth', ok: false, latencyMs: 1, detail: 'HTTP 502' };
  const ok = { name: 'auth', ok: true, latencyMs: 1, detail: 'HTTP 200' };

  it('só alerta down após o limiar e não repete', () => {
    const states = new Map<string, TargetState>();
    expect(evaluateTransitions([fail], states, 2)).toHaveLength(0);
    expect(evaluateTransitions([fail], states, 2)).toEqual([
      { result: fail, kind: 'down' },
    ]);
    expect(evaluateTransitions([fail], states, 2)).toHaveLength(0);
  });

  it('alerta recovered uma vez ao voltar', () => {
    const states = new Map<string, TargetState>();
    evaluateTransitions([fail], states, 1);
    expect(evaluateTransitions([ok], states, 1)).toEqual([
      { result: ok, kind: 'recovered' },
    ]);
    expect(evaluateTransitions([ok], states, 1)).toHaveLength(0);
  });
});
