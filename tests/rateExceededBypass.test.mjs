import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RateLimitDeferredError,
  ProviderRateLimitCoordinator,
  readRetryAfterMs,
  retryWithQuotaAwareness
} from '../integrations/rateExceededBypass.ts';

test('parses Retry-After seconds and HTTP dates', () => {
  assert.equal(readRetryAfterMs({ headers: { 'retry-after': '2' } }, 1000), 2000);
  assert.equal(readRetryAfterMs({ headers: { 'Retry-After': new Date(5000).toUTCString() } }, 1000), 4000);
});

test('retries an idempotent 429 request within the configured budget', async () => {
  let calls = 0;
  const delays = [];
  const value = await retryWithQuotaAwareness(async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error('throttled'), { status: 429, headers: { 'retry-after': '2' } });
    return 'recovered';
  }, {
    provider: 'test-provider',
    idempotent: true,
    maxAttempts: 3,
    maxDelayMs: 5000,
    now: () => 1000,
    random: () => 0,
    sleep: async (ms) => { delays.push(ms); }
  });
  assert.equal(value, 'recovered');
  assert.equal(calls, 2);
  assert.equal(delays[0], 2000);
});

test('defers a non-idempotent 429 instead of replaying the operation', async () => {
  let calls = 0;
  await assert.rejects(
    retryWithQuotaAwareness(async () => {
      calls += 1;
      throw Object.assign(new Error('quota exceeded'), { status: 429 });
    }, { provider: 'ai-generation', idempotent: false, now: () => 1000 }),
    RateLimitDeferredError
  );
  assert.equal(calls, 1);
});

test('does not retry authorization failures', async () => {
  let calls = 0;
  await assert.rejects(
    retryWithQuotaAwareness(async () => {
      calls += 1;
      throw Object.assign(new Error('forbidden'), { status: 403 });
    }, { idempotent: true, sleep: async () => {} }),
    /forbidden/
  );
  assert.equal(calls, 1);
});

test('serializes calls for a provider and reports deferred cooldown', async () => {
  const coordinator = new ProviderRateLimitCoordinator();
  let calls = 0;
  await assert.rejects(
    coordinator.run('provider-a', async () => {
      calls += 1;
      throw Object.assign(new Error('429'), { status: 429 });
    }, { idempotent: false, now: () => 1000 }),
    RateLimitDeferredError
  );
  assert.equal(calls, 1);
  assert.ok(coordinator.getCooldownUntil('provider-a', () => 1000));
});
