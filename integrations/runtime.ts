import { ProviderRateLimitCoordinator, type RateLimitOptions } from './rateExceededBypass.ts';
import { dispatchControlCommand, type ControlPlaneContext, type SignedControlCommand } from './control-plane.ts';
import { ingestTelemetry, type TelemetryEnvelope } from './telemetry-contract.ts';

export interface NewSOSRuntimeDependencies {
  telemetrySink: (event: TelemetryEnvelope) => Promise<unknown>;
  controlContext: ControlPlaneContext;
  onRateLimitEvent?: RateLimitOptions['onRetry'];
}

export function createNewSOSRuntime(dependencies: NewSOSRuntimeDependencies) {
  const rateLimits = new ProviderRateLimitCoordinator();

  return {
    invoke<T>(
      provider: string,
      operation: (attempt: number) => Promise<T>,
      options: RateLimitOptions = {}
    ): Promise<T> {
      return rateLimits.run(provider, operation, {
        ...options,
        onRetry: (event) => {
          dependencies.onRateLimitEvent?.(event);
          options.onRetry?.(event);
        }
      });
    },

    ingest(event: TelemetryEnvelope) {
      return ingestTelemetry(event, dependencies.telemetrySink);
    },

    command(command: SignedControlCommand) {
      return dispatchControlCommand(command, dependencies.controlContext);
    },

    cooldownUntil(provider: string) {
      return rateLimits.getCooldownUntil(provider);
    }
  };
}
