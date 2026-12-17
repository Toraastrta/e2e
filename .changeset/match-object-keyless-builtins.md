---
'e2e': patch
---

Fix `toMatchObject` so a `URLSearchParams`, `Headers`, boxed number, or other built-in object with no enumerable keys in the expected object compares as `toEqual` does instead of accepting any value.
