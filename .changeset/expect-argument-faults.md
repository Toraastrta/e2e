---
'e2e': patch
---

Fix matcher arguments that can never work failing as `ASSERTION_FAILED` or a `TypeError`, which let a `test.fail` test pass and made `expect.poll` wait for its timeout. These are now `INVALID_ARGUMENT`:

- `toBeCloseTo` with `digits` that is not a non-negative integer.
- `toMatchObject` with an `expected` that is not an object.
- `toHaveProperty` with an empty `path` or key, or a `path` that is neither a string nor an iterable.
- `toMatch` with a pattern that is not a string or `RegExp`, on a value that is not a string.
