// Another request moved the escrow first: re-read it and stop.
export class StaleWrite extends Error {
  constructor(paymentId: string) {
    super(`escrow ${paymentId} was changed by another request`);
  }
}

export class UnknownEscrow extends Error {
  constructor(paymentId: string) {
    super(`no escrow for payment ${paymentId}`);
  }
}

// The buyer's payment did not verify or settle; the route answers 402 with the reason.
export class PaymentRejected extends Error {
  constructor(readonly reason: string) {
    super(`payment rejected: ${reason}`);
  }
}
