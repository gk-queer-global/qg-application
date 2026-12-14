import { MemoryLogger, type Clock, type IdGenerator } from '@queerglobal/hub-edge';

/** A clock that only moves when told to. */
export class FixedClock implements Clock {
  constructor(private current = new Date('2026-12-01T12:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

/** Ids 00000000-0000-4000-8000-000000000001, ...2, and so on. */
export class SequentialIds implements IdGenerator {
  #next = 0;

  next(): string {
    this.#next += 1;
    return `00000000-0000-4000-8000-${this.#next.toString().padStart(12, '0')}`;
  }
}

/** A logger tests can read back. */
export function quietLogger(): MemoryLogger {
  return new MemoryLogger();
}

/** Collects `waitUntil` work. */
export class FakeExecutionContext {
  readonly pending: Promise<unknown>[] = [];

  waitUntil(promise: Promise<unknown>): void {
    this.pending.push(promise);
  }
}
