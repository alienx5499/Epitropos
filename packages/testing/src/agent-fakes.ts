import type {
  AgentDecision,
  AnswerJudge,
  JudgeInput,
  RateReading,
  ReferenceRate,
  ReputationMirror,
  SellerReputation,
} from "@epitropos/escrow";

export const reading = (usdPerHbar = 0.05): RateReading => ({
  usdPerHbar,
  source: "fake-rate",
  at: "2026-12-07T01:00:00.000Z",
});

export class FakeReferenceRate implements ReferenceRate {
  calls = 0;
  failWith: Error | null = null;

  constructor(private readonly rate: RateReading = reading()) {}

  async current(): Promise<RateReading> {
    this.calls++;
    if (this.failWith) throw this.failWith;
    return this.rate;
  }
}

// Answers with a fixed verdict and keeps what it was shown.
export class FakeJudge implements AnswerJudge {
  readonly seen: JudgeInput[] = [];
  failWith: Error | null = null;

  constructor(
    public verdict: "trust" | "cancel" = "trust",
    private readonly costMicroUsd = 0,
  ) {}

  async judge(input: JudgeInput): Promise<AgentDecision> {
    this.seen.push(input);
    if (this.failWith) throw this.failWith;
    return {
      verdict: this.verdict,
      reason:
        this.verdict === "cancel" ? "answer contradicts the reference" : "answer is plausible",
      model: "fake-model",
      inputHash: `0x${"ab".repeat(32)}`,
      rate: input.reference,
      costMicroUsd: this.costMicroUsd,
    };
  }
}

// Keeps every reputation it was asked to publish.
export class FakeReputationMirror implements ReputationMirror {
  readonly published: { seller: string; rep: SellerReputation }[] = [];

  publish(seller: string, rep: SellerReputation): void {
    this.published.push({ seller, rep });
  }
}
