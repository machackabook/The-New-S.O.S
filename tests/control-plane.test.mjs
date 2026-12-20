import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchControlCommand } from '../integrations/control-plane.ts';

const makeCommand = (name = 'node.status') => ({
  commandId: 'command-00000001',
  deviceId: 'device-00000001',
  name,
  issuedAt: new Date(1000).toISOString(),
  expiresAt: new Date(61000).toISOString(),
  nonce: 'nonce-000000000001',
  args: {},
  signature: 'a'.repeat(64)
});

const context = (usedNonces = new Set()) => ({
  deviceId: 'device-00000001',
  usedNonces,
  isEnrolled: async () => true,
  verifySignature: async () => true,
  handlers: { 'node.status': async () => ({ online: true }) },
  now: () => 2000
});

test('dispatches an enrolled device read-only command with a valid signature', async () => {
  const result = await dispatchControlCommand(makeCommand(), context());
  assert.equal(result.status, 'EXECUTED');
  assert.deepEqual(result.result, { online: true });
});

test('rejects shell execution and other commands outside the allowlist', async () => {
  await assert.rejects(dispatchControlCommand(makeCommand('shell.exec'), context()), /read-only allowlist/);
});

test('rejects replayed nonces', async () => {
  const used = new Set(['nonce-000000000001']);
  await assert.rejects(dispatchControlCommand(makeCommand(), context(used)), /replayed nonce/);
});

test('rejects a command when signature verification fails', async () => {
  const ctx = context();
  ctx.verifySignature = async () => false;
  await assert.rejects(dispatchControlCommand(makeCommand(), ctx), /signature verification failed/);
});
