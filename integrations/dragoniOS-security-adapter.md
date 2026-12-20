# Sovereign DragoniOS Security integration record

## Source identity

- Repository: https://github.com/machackabook/Azazels-Dragonite
- Historical review commit: `3b1e41353e0e6b013a34896c2e9bbba7a8085683`
- Historical product label: Sovereign Seal - DragoniOS Security Host
- Branch drift: the referenced commit rebrands the app as TerraSphere 3D. The repository's current main branch must not be assumed to be the original Sovereign Seal application.

## Imported design surface

The integration carries forward the defensive intent of `security_spec.md`: owner-bound records, default-deny access, bounded payload sizes, immutable identity fields, timestamp checks, and explicit negative test cases.

The MITRE navigator component is retained as a threat-model reference. Its technique list and mitigation labels are static application data; they are not proof of a live scan, verified CVE mapping, or deployed remediation.

## Audit findings that constrain integration

1. `scripts/threat_takeover.py` is not a host-defense engine. It performs a substring check against a hard-coded trusted list and prints a JSON status record. It does not discover, contain, or remediate a real host or network threat. It is not imported or executed.
2. `src/components/DragonTerminal.tsx` contains canned terminal output for operations such as Git clone, sparsebundle creation, and packet-filter changes. The visible success text and UI state updates do not execute those host commands. They must not be treated as operational receipts.
3. The historical server implementation included a hard-coded fallback credential and placeholder ciphertext construction rather than a demonstrated AES-GCM encryption path. Those patterns are excluded from the integration.
4. Static MITRE status labels such as MITIGATED or VULNERABLE are not accepted as live device telemetry. A status promotion requires an observed scan result and a verifiable receipt.

## New S.O.S integration boundary

DragoniOS contributes a defensive policy profile and a threat-model vocabulary. Actual device status flows through the signed control-plane envelope, local read-only handlers, and the evidence-classed telemetry contract.

Allowed command names are limited to:

- `node.status`
- `telemetry.snapshot`
- `forensic.search`
- `forensic.export`
- `security.posture`
- `security.local-audit`

No arbitrary shell command, remote takeover, credential extraction, firewall mutation, or autonomous neutralization is exposed by this adapter. Local handlers must be registered by an enrolled device and signature verification must be supplied by its trusted enrollment layer.

## Evidence state

- Source code reviewed: OBSERVED.
- Security claims in source documentation: REPORTED until independently tested.
- Live DragoniOS device enrollment: MISSING.
- Live firewall state and endpoint telemetry: MISSING.
- Production security certification: NOT CLAIMED.
