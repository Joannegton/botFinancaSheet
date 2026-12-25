import * as net from 'net';
import { redactSecrets } from './redact';

export interface CheckResult {
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export type FetchFn = (
  url: string,
  init?: { method?: string; signal?: AbortSignal },
) => Promise<{ status: number }>;

const defaultFetch: FetchFn = (url, init) => fetch(url, init);

/** Checagem HTTP leve em endpoint dedicado de saúde quando existe
 * (Morada /healthz, auth /auth/public-key) ou HEAD na raiz (portfólio,
 * sem baixar/renderizar a página inteira). Status < 500 = "de pé". */
export async function checkHttp(
  name: string,
  url: string,
  timeoutMs: number,
  fetchFn: FetchFn = defaultFetch,
  method: 'GET' | 'HEAD' = 'GET',
): Promise<CheckResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method, signal: controller.signal });
    const ok = res.status < 500;
    return {
      name,
      ok,
      latencyMs: Date.now() - started,
      detail: ok ? `HTTP ${res.status}` : `HTTP ${res.status} (erro do servidor)`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'erro desconhecido';
    return {
      name,
      ok: false,
      latencyMs: Date.now() - started,
      detail: redactSecrets(msg, 300),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Checagem TCP (ex.: Postgres aceitando conexão), sem driver nem credencial. */
export function checkTcp(
  name: string,
  host: string,
  port: number,
  timeoutMs: number,
): Promise<CheckResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const finish = (ok: boolean, detail: string) => {
      socket.destroy();
      resolve({ name, ok, latencyMs: Date.now() - started, detail });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, `TCP ${host}:${port} aceitou conexão`));
    socket.once('timeout', () => finish(false, `timeout TCP ${host}:${port}`));
    socket.once('error', (err) => finish(false, redactSecrets(err.message, 300)));
  });
}

export interface TargetState {
  consecutiveFailures: number;
  alertedDown: boolean;
}

export interface Transition {
  result: CheckResult;
  kind: 'down' | 'recovered';
}

/**
 * Anti-spam: só gera transição quando o alvo cruza o limiar de falhas
 * consecutivas (down) ou volta depois de alertado (recovered).
 */
export function evaluateTransitions(
  results: CheckResult[],
  states: Map<string, TargetState>,
  failureThreshold: number,
): Transition[] {
  const transitions: Transition[] = [];
  for (const result of results) {
    const state = states.get(result.name) ?? {
      consecutiveFailures: 0,
      alertedDown: false,
    };
    if (result.ok) {
      if (state.alertedDown) {
        transitions.push({ result, kind: 'recovered' });
      }
      state.consecutiveFailures = 0;
      state.alertedDown = false;
    } else {
      state.consecutiveFailures += 1;
      if (!state.alertedDown && state.consecutiveFailures >= failureThreshold) {
        state.alertedDown = true;
        transitions.push({ result, kind: 'down' });
      }
    }
    states.set(result.name, state);
  }
  return transitions;
}
