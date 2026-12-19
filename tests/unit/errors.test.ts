import { describe, expect, it } from 'vitest';
import {
  QTSCanceledError,
  QTSError,
  QTSExecutionError,
  QTSPreparationError,
  QTSStrategyCompileError,
  QTSTimeoutError,
} from '../../src/errors';

describe('error hierarchy', () => {
  const cases = [
    ['QTSStrategyCompileError', QTSStrategyCompileError],
    ['QTSPreparationError', QTSPreparationError],
    ['QTSExecutionError', QTSExecutionError],
    ['QTSTimeoutError', QTSTimeoutError],
    ['QTSCanceledError', QTSCanceledError],
  ] as const;

  for (const [name, Ctor] of cases) {
    it(`${name} extends QTSError and carries message + cause`, () => {
      const cause = new Error('root cause');
      const err = new Ctor('boom', cause);

      expect(err).toBeInstanceOf(QTSError);
      expect(err).toBeInstanceOf(Ctor);
      expect(err.message).toBe('boom');
      expect(err.cause).toBe(cause);
      expect(err.name).toBe(name);
    });
  }

  it('distinguishes subclasses via instanceof', () => {
    const err = new QTSPreparationError('prep broke');
    expect(err).toBeInstanceOf(QTSError);
    expect(err).not.toBeInstanceOf(QTSExecutionError);
    expect(err).not.toBeInstanceOf(QTSStrategyCompileError);
  });

  it('preserves structured authorization and retry guidance from API errors and job states', () => {
    const denied = new QTSError('Forbidden', {
      code: 'insufficient_scope', message: 'Missing scope', required: 'datasets:read',
    }, 403);
    expect(denied).toMatchObject({ code: 'insufficient_scope', required: 'datasets:read', status: 403 });

    const transient = new QTSError('Temporary failure', { reason: 'TEMPORARILY_UNAVAILABLE', retryable: true });
    expect(transient).toMatchObject({ reason: 'TEMPORARILY_UNAVAILABLE', retryable: true });

    const job = new QTSExecutionError('Execution failed', { retryable: true });
    expect(job.retryable).toBe(true);
  });

  it('carries the server Retry-After on the stage errors that poll', () => {
    const prep = new QTSPreparationError('Preparation status request failed', { code: 429 }, 429, '30');
    expect(prep).toMatchObject({ status: 429, retryAfter: '30' });
    const exec = new QTSExecutionError('Execution result request failed', { code: 429 }, 429, 'Sat, 19 Dec 2026 10:00:05 GMT');
    expect(exec).toMatchObject({ status: 429, retryAfter: 'Sat, 19 Dec 2026 10:00:05 GMT' });
    // Optional: the existing three-argument form is unchanged.
    expect(new QTSExecutionError('Execution failed', undefined, 500).retryAfter).toBeUndefined();
  });

  it('preserves the optional plan upgrade URL from a 402 response', () => {
    const denied = new QTSError('Plan required', {
      code: 'plan_required', message: 'Pro indicators need an eligible plan',
      retryable: false, upgradeUrl: 'https://www.qtsurfer.com/pricing',
    }, 402);
    expect(denied).toMatchObject({
      status: 402,
      retryable: false,
      upgradeUrl: 'https://www.qtsurfer.com/pricing',
    });
  });
});
