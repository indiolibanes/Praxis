# Standalone browser modules

These modules form part of the strict UI project. React imports them directly.
The classic notification worker has its own WebWorker type environment and
still ships at /watchdog-sw.js.

The server and frozen consumers still run JavaScript. Until their runtimes can
consume a common source, keep the portable implementations aligned. Run
`node --test tests/browser-contracts.test.mjs` to compare the executable code
after type erasure, including the calendar and renewal subset. The standalone
graph test also rejects new first-party JavaScript imports.

The Limits, mail and Watchdog template imports now use [domain sources](../src/domain/README.md).
The comparison here still covers the frozen handoff and resume helpers,
Watchdog copy and the portable calendar and renewal subsets.
