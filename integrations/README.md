# New S.O.S integration layer

This directory connects New S.O.S to the DragoniOS security reference and Nexus Forensic lineage model without rewriting the Stage-59 continuity record.

## Components

- `source-registry.json`: pinned repository and operator-supplied source references with evidence status.
- `rateExceededBypass.ts`: bounded provider queue, Retry-After support, exponential backoff, jitter, and explicit deferred state.
- `telemetry-contract.ts`: schema validation, evidence classification, and sensitive-field rejection.
- `nexus-forensic-adapter.ts`: converts redacted Nexus Forensic findings into the canonical telemetry envelope.
- `control-plane.ts`: signed, time-limited, replay-resistant, read-only device command routing.
- `dragoniOS-security-adapter.md`: source audit and security integration boundary.

## Rate-limit behavior

HTTP 429 is an internal state transition, not a quota bypass. The manager honors Retry-After, serializes calls per provider, uses bounded retries only for idempotent operations or provider-supported idempotency keys, and returns `RATE_LIMIT_DEFERRED` when a request must be resumed later. It does not rotate credentials to evade a provider's quota and it never retries forever.

Example:

```ts
import { ProviderRateLimitCoordinator } from './rateExceededBypass.ts';

const limits = new ProviderRateLimitCoordinator();
const result = await limits.run(
  'gemini-project',
  () => client.models.generateContent(request),
  {
    idempotent: false,
    onRetry: (event) => auditRateLimitEvent(event)
  }
);
```

For non-idempotent AI generation, a 429 is deferred rather than blindly replayed. The caller should persist the request and retry it after the returned `retryAt` time. For safe reads and idempotent telemetry writes, bounded retries can be enabled with `idempotent: true`.

## Telemetry evidence rules

Every ingested event carries source identity, source reference, observed and received timestamps, SHA-256 payload hash, redaction status, and an evidence class:

- VERIFIED
- OBSERVED
- REPORTED
- INFERRED
- PROPOSED
- MISSING

The Nexus Forensic baseline models eleven IRDatabase tables as PROPOSED and marks the actual database artifact MISSING at the reviewed baseline. This integration preserves that distinction; it does not promote a schema sketch into a verified database.

## Command and control

The control plane accepts only signed, short-lived, replay-resistant commands from enrolled devices. The allowlist is read-only. Host-specific handlers are injected by the enrolled local agent; this repository does not provide an unrestricted remote shell.

## Google AI Mode / AI Studio references

The supplied Google AI Mode search links and AI Studio app references are recorded in `source-registry.json`. Browser host permissions prevented reading the search-tab contents in this run, so those links remain operator-supplied references with REPORTED status. No search result is represented as ingested telemetry.

## Runtime facade

The root package exposes the integrated entry point through `integrations/runtime.ts`. `createNewSOSRuntime()` binds provider invocation through the rate coordinator, evidence-gated telemetry through the configured sink, and signed read-only commands through the enrolled-device context. The package is dependency-free and requires Node.js 24 or later. It is a runtime library, not a deployed network listener; device enrollment and host handlers are supplied by each local agent.

## Validation

Run the repository integration tests with Node.js 24:

```sh
node --experimental-strip-types --test tests/*.test.mjs
python -m json.tool integrations/source-registry.json >/dev/null
python -m json.tool integrations/rate-limit-policy.json >/dev/null
python -m json.tool integrations/telemetry-envelope.schema.json >/dev/null
```
