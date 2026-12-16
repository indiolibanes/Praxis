# Mail and applications

The owner approved all four recommendations in the [design](design.md) after the design stop. The implementation is ready for independent review on feat/mail-applications. It is disabled by default. No merge, migration on a live database, deployment or real mailbox access is part of this round.

- [User and operator guide](../mail-applications.md)
- [Execution record](log/MA-R01.md)
- [Self-review](audit/MA.md)

The release decision remains with the owner after review. The historical Watchdog screenshot issue remains separate. No pixel tolerance is authorized.

## Phase 4 follow-up

Astra reviewed the [Opus changes](audit/MA.md#independent-review-opus-15-december-2026) and reapplied all three patches, reproducing tree `2f6faa2c28fd5086bca653de692e65d2b2aacaccd245fc7ec131243bb61e94b4`. R-1 is accepted. The owner authorized D-1 option (a) and R-2. See the updated [design](design.md).

The two mandatory merge tests use the lifecycle operation with and without a confirmed event. The browser check exercises the unlink-only state, cancellation and confirmation after the closed state in all six configurations. The original observations remain unchanged. Independent review of the follow-up is pending. No release or change to Share is included.
