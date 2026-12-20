import assert from 'node:assert/strict';
import test from 'node:test';
import { ingestTelemetry, validateTelemetryEnvelope } from '../integrations/telemetry-contract.ts';
import { forensicFindingToTelemetry, NEXUS_IRDATABASE_STATUS } from '../integrations/nexus-forensic-adapter.ts';

const envelope = {
  schemaVersion: 1,
  eventId: 'event-00000001',
  sourceId: 'nexus-forensic',
  sourceRef: 'https://github.com/machackabook/A-Space-Above-Clouds',
  eventType: 'forensic.lineage.finding',
  observedAt: '2026-12-20T00:00:00.000Z',
  receivedAt: '2026-12-20T00:00:01.000Z',
  evidenceClass: 'PROPOSED',
  payloadHash: 'a'.repeat(64),
  redactionStatus: 'complete',
  payload: { component: 'IRDatabase', stage: 'DESIGN', finding: 'Schema remains proposed.' }
};

test('accepts a well-formed, redacted telemetry envelope', () => {
  assert.deepEqual(validateTelemetryEnvelope(envelope), []);
});

test('rejects sensitive payload field names before ingestion', () => {
  const unsafe = { ...envelope, payload: { apiKey: 'not-a-real-key' } };
  assert.match(validateTelemetryEnvelope(unsafe).join(' '), /sensitive field name/);
});

test('ingests only after validation and returns the sink receipt', async () => {
  const result = await ingestTelemetry(envelope, async (event) => ({ receiptId: event.eventId }));
  assert.equal(result.accepted, true);
  assert.equal(result.evidenceClass, 'PROPOSED');
  assert.deepEqual(result.receipt, { receiptId: 'event-00000001' });
});

test('preserves the source baseline distinction between proposed schema and missing database artifact', () => {
  assert.equal(NEXUS_IRDATABASE_STATUS.evidenceClass, 'PROPOSED');
  assert.equal(NEXUS_IRDATABASE_STATUS.artifactStatus, 'MISSING');
  assert.equal(NEXUS_IRDATABASE_STATUS.tables.length, 11);
});

test('maps redacted forensic findings into the canonical envelope', () => {
  const mapped = forensicFindingToTelemetry({
    eventId: 'event-00000002',
    component: 'Sovereign Link',
    stage: 'VALIDATION',
    redactedFinding: 'Transport remains unverified.',
    evidenceClass: 'MISSING',
    observedAt: '2026-12-20T00:00:00.000Z',
    payloadHash: 'b'.repeat(64)
  });
  assert.equal(mapped.sourceId, 'nexus-forensic');
  assert.equal(mapped.evidenceClass, 'MISSING');
  assert.equal(mapped.redactionStatus, 'complete');
});
