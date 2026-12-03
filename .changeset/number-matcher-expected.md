---
'e2e': patch
---

`toBeGreaterThan`, `toBeLessThan` and their `OrEqual` forms, `toBeCloseTo`, `toHaveLength` and locator `toHaveCount` now refuse an expected value that is not a number (a non-negative integer for `toHaveLength` and `toHaveCount`) with `INVALID_ARGUMENT`, negated too. Before, an `undefined` bound, such as a missing config value, made every negated form pass, and the positive form under `expect.poll` retried it until its timeout.
