/** What error pages receive as `error.data` when a loader or action throws a status. */
export interface PageErrorData {
  readonly title: string;
  readonly message: string;
}
