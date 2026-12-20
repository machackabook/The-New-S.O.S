export type EvidenceClass =
  | 'VERIFIED'
  | 'OBSERVED'
  | 'REPORTED'
  | 'INFERRED'
  | 'PROPOSED'
  | 'MISSING';

export type RedactionStatus = 'complete' | 'not_required';

export interface TelemetryEnvelope {
  schemaVersion: 1;
  eventId: string;
  sourceId: string;
  sourceRef: string;
  eventType: string;
  observedAt: string;
  receivedAt: string;
  deviceId?: string;
  sequence?: number;
  evidenceClass: EvidenceClass;
  payloadHash: string;
  redactionStatus: RedactionStatus;
  payload?: Record<string, unknown>;
}

const EVIDENCE_CLASSES = new Set<EvidenceClass>([
  'VERIFIED', 'OBSERVED', 'REPORTED', 'INFERRED', 'PROPOSED', 'MISSING'
]);
const SENSITIVE_FIELD = /(secret|token|password|passphrase|private[_-]?key|api[_-]?key|authorization|cookie|email|phone|ssn|address)/i;

function hasSensitiveField(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasSensitiveField(item, depth + 1));
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_FIELD.test(key) || hasSensitiveField(child, depth + 1)) return true;
  }
  return false;
}

export function validateTelemetryEnvelope(value: unknown): string[] {
  const issues: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Envelope must be an object.'];
  const event = value as Partial<TelemetryEnvelope>;

  if (event.schemaVersion !== 1) issues.push('schemaVersion must equal 1.');
  if (typeof event.eventId !== 'string' || event.eventId.length < 8 || event.eventId.length > 128) issues.push('eventId is invalid.');
  if (typeof event.sourceId !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(event.sourceId)) issues.push('sourceId is invalid.');
  if (typeof event.sourceRef !== 'string' || event.sourceRef.length < 8 || event.sourceRef.length > 2048) issues.push('sourceRef is invalid.');
  if (typeof event.eventType !== 'string' || event.eventType.length < 3 || event.eventType.length > 96) issues.push('eventType is invalid.');
  if (typeof event.observedAt !== 'string' || !Number.isFinite(Date.parse(event.observedAt))) issues.push('observedAt must be an ISO-compatible timestamp.');
  if (typeof event.receivedAt !== 'string' || !Number.isFinite(Date.parse(event.receivedAt))) issues.push('receivedAt must be an ISO-compatible timestamp.');
  if (!EVIDENCE_CLASSES.has(event.evidenceClass as EvidenceClass)) issues.push('evidenceClass is invalid.');
  if (typeof event.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(event.payloadHash)) issues.push('payloadHash must be a SHA-256 hex digest.');
  if (!['complete', 'not_required'].includes(String(event.redactionStatus))) issues.push('redactionStatus must be complete or not_required.');
  if (event.sequence !== undefined && (!Number.isSafeInteger(event.sequence) || event.sequence < 0)) issues.push('sequence must be a non-negative safe integer.');
  if (event.deviceId !== undefined && (typeof event.deviceId !== 'string' || event.deviceId.length > 128)) issues.push('deviceId is invalid.');
  if (event.payload !== undefined && (!event.payload || typeof event.payload !== 'object' || Array.isArray(event.payload))) issues.push('payload must be an object.');
  if (event.payload && hasSensitiveField(event.payload)) issues.push('payload contains a sensitive field name; redact before ingestion.');
  return issues;
}

export async function ingestTelemetry<T>(
  envelope: TelemetryEnvelope,
  sink: (event: TelemetryEnvelope) => Promise<T>
): Promise<{ accepted: true; evidenceClass: EvidenceClass; receipt: T }> {
  const issues = validateTelemetryEnvelope(envelope);
  if (issues.length) throw new Error('TELEMETRY_REJECTED: ' + issues.join(' '));
  const receipt = await sink(envelope);
  return { accepted: true, evidenceClass: envelope.evidenceClass, receipt };
}
