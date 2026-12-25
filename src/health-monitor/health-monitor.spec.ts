import { checkHttp, evaluateTransitions, TargetState } from './health-checks';
import { OpencodeSummaryService } from './opencode-summary.service';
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

describe('OpencodeSummaryService', () => {
  const down = [
    { name: 'auth', ok: false, latencyMs: 5, detail: 'HTTP 502 password=abc123' },
  ];
  const make = (env: Record<string, string> = {}) =>
    new OpencodeSummaryService({
      get: (key: string) => env[key],
    } as never);

  it('chama opencode run sem shell e filtra o prompt', async () => {
    const svc = make({ OPENCODE_MODEL: 'opencode/modelo-gratis' });
    let seen: { command: string; args: string[] } | null = null;
    svc.runner = async (command, args) => {
      seen = { command, args };
      return { stdout: 'auth caiu, olha o túnel', stderr: '' };
    };
    await expect(svc.summarizeFailure(down)).resolves.toContain('auth caiu');
    expect(seen!.command).toBe('opencode');
    expect(seen!.args[0]).toBe('run');
    expect(seen!.args).toContain('--model');
    expect(seen!.args.join(' ')).not.toContain('abc123');
  });

  it('CLI ausente ou erro vira alerta sem resumo (null)', async () => {
    const svc = make();
    svc.runner = async () => {
      throw new Error('spawn opencode ENOENT');
    };
    await expect(svc.summarizeFailure(down)).resolves.toBeNull();
  });

  it('desligado por env nem chama o CLI', async () => {
    const svc = make({ OPENCODE_SUMMARY_ENABLED: 'false' });
    svc.runner = async () => {
      throw new Error('não devia chamar');
    };
    await expect(svc.summarizeFailure(down)).resolves.toBeNull();
  });
});
