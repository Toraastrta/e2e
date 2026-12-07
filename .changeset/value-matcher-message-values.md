---
'e2e': patch
---

A value matcher's failure message now prints `NaN`, `Infinity`, `-0`, an array's `undefined` item, a `Map`, a `Set`, and a `Date` as they are, unless the value has a `toJSON` of its own. Before, `expect(Number.parseFloat('$0.00')).toBe(0)` failed with `expected null to be 0`, and two different maps read as `expected {} to equal {}`. [Failure messages](https://e2e.com/docs/reference/expect#failure-messages)
