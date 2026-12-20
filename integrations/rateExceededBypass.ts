export interface RateLimitRetryEvent {
  provider: string;
  status: number;
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  retryAt: string;
  reason: string;
}

export interface RateLimitOptions {
  provider?: string;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxQueueWaitMs?: number;
  idempotent?: boolean;
  idempotencyKey?: string;
  signal?: AbortSignal;
  now?: () => number;
  random?: () => number;
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  onRetry?: (event: RateLimitRetryEvent) => void;
}

export class RateLimitDeferredError extends Error {
  readonly code = 'RATE_LIMIT_DEFERRED';
  readonly statusCode: number;
  readonly provider: string;
  readonly retryAt: string;
  readonly attempts: number;

  constructor(provider: string, statusCode: number, retryAt: number, attempts: number) {
    super('Request deferred by upstream rate limit or retry budget.');
    this.name = 'RateLimitDeferredError';
    this.provider = provider;
    this.statusCode = statusCode;
    this.retryAt = new Date(retryAt).toISOString();
    this.attempts = attempts;
  }
}

function statusOf(error: unknown): number {
  const value = error as {
    status?: number;
    statusCode?: number;
    code?: number;
    response?: { status?: number };
  };
  return Number(value?.status ?? value?.statusCode ?? value?.response?.status ?? value?.code ?? 0);
}

function headersOf(error: unknown): Record<string, unknown> | Headers | undefined {
  const value = error as {
    headers?: Record<string, unknown> | Headers;
    response?: { headers?: Record<string, unknown> | Headers };
  };
  return value?.response?.headers ?? value?.headers;
}

export function readRetryAfterMs(error: unknown, now = Date.now()): number | null {
  const direct = (error as { retryAfterMs?: unknown })?.retryAfterMs;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct >= 0) return direct;

  const headers = headersOf(error);
  let raw: unknown;
  if (headers && typeof (headers as Headers).get === 'function') {
    raw = (headers as Headers).get('retry-after');
  } else if (headers) {
    const record = headers as Record<string, unknown>;
    raw = record['retry-after'] ?? record['Retry-After'];
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;

  const value = String(raw).trim();
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

function isRetryable(error: unknown): boolean {
  const status = statusOf(error);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const code = String((error as { code?: unknown })?.code ?? '').toUpperCase();
  return ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code);
}

function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function retryWithQuotaAwareness<T>(
  operation: (attempt: number) => Promise<T>,
  options: RateLimitOptions = {}
): Promise<T> {
  const provider = options.provider ?? 'unspecified';
  const maxAttempts = Math.max(1, Math.min(8, Math.floor(options.maxAttempts ?? 4)));
  const baseDelayMs = Math.max(50, options.baseDelayMs ?? 500);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 30000);
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  const replaySafe = options.idempotent === true || Boolean(options.idempotencyKey);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) throw options.signal.reason ?? new Error('Aborted');
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (!isRetryable(error)) throw error;

      const status = statusOf(error) || 503;
      const retryAfterMs = readRetryAfterMs(error, now());
      const exponential = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const jitter = Math.floor(exponential * 0.2 * Math.max(0, Math.min(1, random())));
      const computedDelay = Math.max(retryAfterMs ?? 0, exponential + jitter);
      const retryAt = now() + computedDelay;

      if (!replaySafe || attempt === maxAttempts || computedDelay > maxDelayMs) {
        if (status === 429 || computedDelay > maxDelayMs || !replaySafe) {
          throw new RateLimitDeferredError(provider, status, retryAt, attempt);
        }
        throw lastError;
      }

      options.onRetry?.({
        provider,
        status,
        attempt,
        maxAttempts,
        delayMs: computedDelay,
        retryAt: new Date(retryAt).toISOString(),
        reason: status === 429 ? 'UPSTREAM_RATE_LIMIT' : 'TRANSIENT_UPSTREAM_FAILURE'
      });
      await sleep(computedDelay, options.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Retry budget exhausted.');
}

export class ProviderRateLimitCoordinator {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly cooldownUntil = new Map<string, number>();

  async run<T>(
    provider: string,
    operation: (attempt: number) => Promise<T>,
    options: RateLimitOptions = {}
  ): Promise<T> {
    const previous = this.tails.get(provider) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.tails.set(provider, tail);
    await previous.catch(() => undefined);

    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? defaultSleep;
    try {
      const waitMs = Math.max(0, (this.cooldownUntil.get(provider) ?? 0) - now());
      const maxQueueWaitMs = Math.max(0, options.maxQueueWaitMs ?? 60000);
      if (waitMs > maxQueueWaitMs) {
        throw new RateLimitDeferredError(provider, 429, now() + waitMs, 0);
      }
      if (waitMs > 0) await sleep(waitMs, options.signal);

      return await retryWithQuotaAwareness(operation, {
        ...options,
        provider,
        onRetry: (event) => {
          if (event.status === 429) this.cooldownUntil.set(provider, Date.parse(event.retryAt));
          options.onRetry?.(event);
        }
      });
    } catch (error) {
      if (error instanceof RateLimitDeferredError) {
        this.cooldownUntil.set(provider, Date.parse(error.retryAt));
      }
      throw error;
    } finally {
      release();
      if (this.tails.get(provider) === tail) this.tails.delete(provider);
    }
  }

  getCooldownUntil(provider: string, now: () => number = Date.now): string | null {
    const value = this.cooldownUntil.get(provider) ?? 0;
    return value > now() ? new Date(value).toISOString() : null;
  }
}
