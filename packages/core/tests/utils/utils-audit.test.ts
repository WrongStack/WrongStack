import { describe, expect, it } from 'vitest';
import { startHeapWatchdog } from '../../src/utils/heap-watchdog.js';
import { createMemoryFlightRecorder } from '../../src/utils/memory-flight-recorder.js';

describe('core utils audit regressions (F121, F122)', () => {
  it('MemoryFlightRecorder does not invoke capture() after stop() (F121)', async () => {
    let captureCalls = 0;
    const rec = createMemoryFlightRecorder({
      enabled: true,
      warmupMs: 0,
      captureWriter: {
        artifactDir: '/tmp',
        capture: async () => {
          captureCalls += 1;
        },
        stop: async () => {},
      },
    });
    await rec.stop();
    rec.observe(
      {
        load: 0.95,
        heapUsed: 1000,
        rss: 2000,
        heapTotal: 1500,
        external: 0,
        arrayBuffers: 0,
        nativeResidual: 0,
        heapLimit: 1000,
        ts: new Date().toISOString(),
      } as any,
      {},
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(captureCalls).toBe(0);
  });

  it('startHeapWatchdog sanitizes NaN sampleEveryMs instead of spinning at 1ms (F122)', async () => {
    let writes = 0;
    const stop = startHeapWatchdog({
      sampleEveryMs: Number.NaN,
      logEveryMs: 0,
      writeDiagnosticLine: async () => {
        writes += 1;
      },
    });
    await new Promise((r) => setTimeout(r, 35));
    await stop();
    expect(writes).toBeLessThanOrEqual(2);
  });
});
