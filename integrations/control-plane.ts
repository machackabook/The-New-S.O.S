export const READ_ONLY_CONTROL_COMMANDS = [
  'node.status',
  'telemetry.snapshot',
  'forensic.search',
  'forensic.export',
  'security.posture',
  'security.local-audit'
] as const;

export type ControlCommandName = typeof READ_ONLY_CONTROL_COMMANDS[number];

export interface SignedControlCommand {
  commandId: string;
  deviceId: string;
  name: string;
  issuedAt: string;
  expiresAt: string;
  nonce: string;
  args: Record<string, unknown>;
  signature: string;
}

export interface ControlPlaneContext {
  deviceId: string;
  usedNonces: Set<string>;
  isEnrolled: (deviceId: string) => Promise<boolean> | boolean;
  verifySignature: (command: SignedControlCommand) => Promise<boolean> | boolean;
  handlers: Partial<Record<ControlCommandName, (args: Record<string, unknown>) => Promise<unknown> | unknown>>;
  now?: () => number;
}

export async function dispatchControlCommand(
  command: SignedControlCommand,
  context: ControlPlaneContext
): Promise<{ commandId: string; deviceId: string; command: ControlCommandName; status: 'EXECUTED'; result: unknown }> {
  if (!command || typeof command !== 'object') throw new Error('CONTROL_REJECTED: invalid envelope');
  if (!READ_ONLY_CONTROL_COMMANDS.includes(command.name as ControlCommandName)) {
    throw new Error('CONTROL_REJECTED: command is not on the read-only allowlist');
  }
  if (command.deviceId !== context.deviceId) throw new Error('CONTROL_REJECTED: device binding mismatch');
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(command.commandId)) throw new Error('CONTROL_REJECTED: invalid commandId');
  if (!/^[a-zA-Z0-9._:-]{12,160}$/.test(command.nonce)) throw new Error('CONTROL_REJECTED: invalid nonce');
  if (typeof command.signature !== 'string' || command.signature.length < 32 || command.signature.length > 2048) {
    throw new Error('CONTROL_REJECTED: invalid signature field');
  }
  if (!command.args || typeof command.args !== 'object' || Array.isArray(command.args)) {
    throw new Error('CONTROL_REJECTED: args must be an object');
  }
  if (JSON.stringify(command.args).length > 16384) throw new Error('CONTROL_REJECTED: args exceed size limit');

  const now = (context.now ?? Date.now)();
  const issuedAt = Date.parse(command.issuedAt);
  const expiresAt = Date.parse(command.expiresAt);
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) throw new Error('CONTROL_REJECTED: invalid timestamps');
  if (issuedAt > now + 30000 || expiresAt <= now || expiresAt - issuedAt > 300000 || expiresAt <= issuedAt) {
    throw new Error('CONTROL_REJECTED: command expired or outside the five-minute validity window');
  }
  if (context.usedNonces.has(command.nonce)) throw new Error('CONTROL_REJECTED: replayed nonce');
  if (!(await context.isEnrolled(command.deviceId))) throw new Error('CONTROL_REJECTED: device is not enrolled');
  if (!(await context.verifySignature(command))) throw new Error('CONTROL_REJECTED: signature verification failed');

  const name = command.name as ControlCommandName;
  const handler = context.handlers[name];
  if (!handler) throw new Error('CONTROL_REJECTED: no local handler registered');

  context.usedNonces.add(command.nonce);
  const result = await handler(command.args);
  return { commandId: command.commandId, deviceId: command.deviceId, command: name, status: 'EXECUTED', result };
}
