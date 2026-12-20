import type { EvidenceClass, TelemetryEnvelope } from './telemetry-contract.ts';

export const NEXUS_FORENSIC_SOURCE = {
  repository: 'machackabook/A-Space-Above-Clouds',
  reviewedCommit: '054f5e415b8030c7e35eedeb3a86d8225e541d83',
  packageId: 'io.nexusstudio.forensic.app',
  productName: 'Nexus Forensic Studio',
  baselinePath: 'src/data/forensicBaseline.ts'
} as const;

export const NEXUS_IRDATABASE_STATUS = {
  evidenceClass: 'PROPOSED' as EvidenceClass,
  artifactStatus: 'MISSING' as const,
  tables: [
    'nodes',
    'devices',
    'identities',
    'routing_policies',
    'memory_segments',
    'sync_sessions',
    'events',
    'artifacts',
    'snapshots',
    'rollback_points',
    'provenance_records'
  ]
} as const;

export interface NexusForensicFinding {
  eventId: string;
  component: string;
  stage: string;
  redactedFinding: string;
  evidenceClass: EvidenceClass;
  observedAt: string;
  payloadHash: string;
  deviceId?: string;
  sequence?: number;
}

export function forensicFindingToTelemetry(finding: NexusForensicFinding): TelemetryEnvelope {
  return {
    schemaVersion: 1,
    eventId: finding.eventId,
    sourceId: 'nexus-forensic',
    sourceRef: 'https://github.com/' + NEXUS_FORENSIC_SOURCE.repository + '/blob/' +
      NEXUS_FORENSIC_SOURCE.reviewedCommit + '/' + NEXUS_FORENSIC_SOURCE.baselinePath,
    eventType: 'forensic.lineage.finding',
    observedAt: finding.observedAt,
    receivedAt: new Date().toISOString(),
    ...(finding.deviceId ? { deviceId: finding.deviceId } : {}),
    ...(finding.sequence !== undefined ? { sequence: finding.sequence } : {}),
    evidenceClass: finding.evidenceClass,
    payloadHash: finding.payloadHash,
    redactionStatus: 'complete',
    payload: {
      component: finding.component,
      stage: finding.stage,
      finding: finding.redactedFinding,
      sourceCommit: NEXUS_FORENSIC_SOURCE.reviewedCommit
    }
  };
}
