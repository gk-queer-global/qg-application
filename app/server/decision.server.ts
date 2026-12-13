/**
 * What an admin decides about a pending resource. A value object over the
 * descriptor's transition names, so a form's `intent` field can only name a
 * transition the lifecycle knows.
 */
export class Decision {
  static readonly APPROVE = new Decision('approve', 'Approved');
  static readonly REJECT = new Decision('reject', 'Rejected');
  static readonly #all: readonly Decision[] = [Decision.APPROVE, Decision.REJECT];

  private constructor(
    /** The lifecycle transition (`POST /api/resource/<id>/<action>`). */
    readonly action: string,
    /** Past tense, for the confirmation message. */
    readonly outcome: string,
  ) {
    Object.freeze(this);
  }

  /** The decision for a form `intent`, or `undefined`. */
  static parse(intent: unknown): Decision | undefined {
    return Decision.#all.find((decision) => decision.action === intent);
  }
}
