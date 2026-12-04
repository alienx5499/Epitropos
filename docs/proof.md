# Proof

HashScan links from live runs. Filled in as each step runs.

| Step | Transaction | Link |
| --- | --- | --- |

## Benchmarks

Pure code, `bun scripts/bench-judge.ts` on an Apple Silicon laptop, Bun 1.3.14. Target for `judge`: p50 under 50 microseconds.

```
judge, microseconds per answer (each sample is the mean of 10,000 answers)
metric          n        p50        p95        min        max
judge           5      0.193      0.322      0.178      0.322

ledger totals, ms for the whole ledger (one pass, Set lookup)
metric          n        p50        p95        min        max
totals 1k       5      0.051      0.187      0.044      0.187
totals 10k      5      0.229      0.809      0.212      0.809
totals 100k     5      2.381      2.841      1.740      2.841
```

Totals grow linearly with ledger size (one pass, Set lookup).

Check path on testnet (`scripts/bench-check.ts`): not run yet.
