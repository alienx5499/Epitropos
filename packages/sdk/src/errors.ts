export class EndpointNotFoundError extends Error {
  constructor(
    readonly ensName: string,
    readonly key: string,
  ) {
    super(`${ensName} has no ${key} record; pass endpoint`);
    this.name = "EndpointNotFoundError";
  }
}

// The escrow answered with something other than a finished call: a broken promise (424), a
// rejected payment (402) or a server fault.
export class CallFailedError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status} ${body}`);
    this.name = "CallFailedError";
  }
}
