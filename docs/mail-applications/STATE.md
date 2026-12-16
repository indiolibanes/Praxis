# Mail and applications

The owner approved all four recommendations in the [design](design.md) after the design stop. The implementation is ready for independent review on feat/mail-applications. It is disabled by default. No merge, migration on a live database, deployment or real mailbox access is part of this round.

- [User and operator guide](../mail-applications.md)
- [Execution record](log/MA-R01.md)
- [Self-review](audit/MA.md)

The release decision remains with the owner after review. The historical Watchdog screenshot issue remains separate. No pixel tolerance is authorized.

The [independent review](audit/MA.md#independent-review-opus-15-december-2026) leaves two items:
- D-1, a link whose application is merged cannot be recovered, awaits the owner's decision;
- R-1, Italian and Portuguese forwarded subjects were not suppressed, is corrected locally in two Opus `audit:` commits that need Astra's review.
