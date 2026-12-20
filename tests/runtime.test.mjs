import assert from 'node:assert/strict';
import test from 'node:test';
import { createNewSOSRuntime } from '../integrations/runtime.ts';

test('runtime facade connects provider invocation, telemetry sink, and signed control handler', async () => {
  const received = [];
  const context = {
    deviceId: 'device-00000001',
    usedNonces: new Set(),
    isEnrolled: async () => true,
    verifySignature: async () => true,
    handlers: { 'node.status': async () => ({ state: 'online' }) },
    now: () => 2000
  };
  const runtime = createNewSOSRuntime({
    telemetrySink: async (event) => {
      received.push(event.eventId);
      return { receiptId: event.eventId };
    },
    controlContext: context
  });

  assert.equal(await runtime.invoke('local-provider', async () => 'ready', { idempotent: true }), 'ready');

  const telemetry = await runtime.ingest({
    schemaVersion: 1,
    eventId: 'event-00000003',
    sourceId: 'nexus-forensic',
    sourceRef: 'https://github.com/machackabook/A-Space-Above-Clouds',
    eventType: 'forensic.lineage.finding',
    observedAt: '2026-12-20T00:00:00.000Z',
    receivedAt: '2026-12-20T00:00:01.000Z',
    evidenceClass: 'OBSERVED',
    payloadHash: 'c'.repeat(64),
    redactionStatus: 'not_required',
    payload: { component: 'runtime', finding: 'Facade connected.' }
  });
  assert.equal(telemetry.accepted, true);
  assert.deepEqual(received, ['event-00000003']);

  const command = await runtime.command({
    commandId: 'command-00000003',
    deviceId: 'device-00000001',
    name: 'node.status',
    issuedAt: new Date(1000).toISOString(),
    expiresAt: new Date(61000).toISOString(),
    nonce: 'nonce-000000000003',
    args: {},
    signature: 'd'.repeat(64)
  });
  assert.equal(command.status, 'EXECUTED');
  assert.deepEqual(command.result, { state: 'online' });
});
