export function isHostTimeout(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).includes('(os error 10060)');
}

// A healthy snapshot cannot clear an outage still affecting another reader.
const delayed = new Set<HostPollFailures>();
let announced = false;
const listeners = new Set<(message: string) => void>();

export function watchHostTimeout(listener: (message: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** One per read loop. Release on success or teardown. Never filter user commands. */
export class HostPollFailures {
  private timeouts = 0;

  get persistent() {
    return this.timeouts >= 2;
  }

  recovered() {
    this.timeouts = 0;
    if (delayed.delete(this) && !delayed.size && announced) {
      announced = false;
      for (const listener of listeners) listener('');
    }
  }

  /** Return true only if the caller still needs to present the error locally. */
  shouldReport(error: unknown): boolean {
    if (!isHostTimeout(error)) {
      this.recovered();
      return true;
    }
    delayed.add(this);
    this.timeouts++;
    if (!this.persistent || announced) return false;
    announced = true;
    if (!listeners.size) return true;
    const message = error instanceof Error ? error.message : String(error);
    for (const listener of listeners) listener(message);
    return false;
  }
}
