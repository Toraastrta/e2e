/** How a value reads in a value matcher's failure message. */

import { randomUUID } from 'node:crypto';
import { inspect, types } from 'node:util';
import { isAsymmetric } from '@vitest/expect';
import type { AsymmetricMatcher } from '@e2e-dev/core/lib/types';

/**
 * An asymmetric matcher as it reads in a failure: `Any<Number>` and
 * `Anything` describe themselves; the rest print their name and sample,
 * `ObjectContaining {"id":1}`.
 */
function describeMatcher(matcher: AsymmetricMatcher): string {
  const own = (matcher as { toAsymmetricMatcher?: () => string }).toAsymmetricMatcher?.();
  if (own !== undefined) return own;
  const sample = (matcher as { sample?: unknown }).sample;
  return `${matcher.toString()} ${format(sample)}`;
}

/** An error of this realm or another: `instanceof` misses one made in a `node:vm` context. */
export function isError(value: unknown): value is Error {
  return value instanceof Error || types.isNativeError(value);
}

const GETTER = '[Getter]';

/** `holder[key]` read down the prototype chain without calling a getter, which reads as `getter`. */
function dataProperty(holder: unknown, key: string, getter?: string): unknown {
  for (let current = holder; typeof current === 'object' || typeof current === 'function'; current = Object.getPrototypeOf(current)) {
    if (current === null) break;
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor !== undefined) return 'value' in descriptor ? descriptor.value : getter;
  }
  return undefined;
}

/**
 * `[TypeError: boom]`, the way an uncaught error opens; a subclass that kept
 * the name `Error` reads by its class. Own properties follow, since equality
 * compares them, and the `cause`, which `toThrow` compares:
 * `[HttpError: failed] {"status":404}`. A getter is not called, on the error
 * or its class: it may throw, and the failure to report is the matcher's.
 */
function describeError(error: Error, open: Set<Error>): string {
  // Each level is formatted apart from the one above, so no JSON pass sees an error that holds itself.
  if (open.has(error)) return '[Circular]';
  const text = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
  const className = text(dataProperty(dataProperty(error, 'constructor'), 'name'), '');
  const ownName = text(dataProperty(error, 'name'), 'Error');
  const name = ownName === 'Error' && className !== '' ? className : ownName;
  const message = text(dataProperty(error, 'message', GETTER), '');
  // On one line, a line break as JSON spells it: text added after a raw one (a soft failure's indentation) would cut a secret that spans it in two.
  const head = `[${message === '' ? name : `${name}: ${message}`}]`.replace(/[\r\n]/g, (ch) => (ch === '\n' ? '\\n' : '\\r'));
  // No prototype: an own property named `__proto__` is kept as one.
  const own = Object.create(null) as Record<string, unknown>;
  // `cause` is an own property that is not enumerable.
  for (const key of new Set([...Object.keys(error), ...(Object.hasOwn(error, 'cause') ? ['cause'] : [])])) {
    if (key === 'name' || key === 'message') continue;
    const descriptor = Object.getOwnPropertyDescriptor(error, key);
    own[key] = descriptor !== undefined && 'value' in descriptor ? descriptor.value : GETTER;
  }
  if (Object.keys(own).length === 0) return head;
  open.add(error);
  try {
    return `${head} ${formatWithin(own, open)}`;
  } finally {
    open.delete(error);
  }
}

export function format(value: unknown): string {
  return formatWithin(value, new Set());
}

/** `format`, inside the errors in `open`: one of them met again reads `[Circular]`. */
function formatWithin(value: unknown, open: Set<Error>): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
  if (typeof value === 'symbol') return value.toString();
  if (isAsymmetric(value)) return describeMatcher(value);
  if (types.isRegExp(value)) return String(value);
  if (isError(value)) return describeError(value, open);
  if (printsAsOther(value)) {
    const inspected = tryInspect(value, true);
    if (inspected !== undefined) return inspected;
  }
  try {
    // What JSON would print as another value is spliced in as text: `{"total":NaN}`, `[undefined]`, `{"m":Map(1) { 'a' => 1 }}`.
    let nonce = '';
    const spliced: string[] = [];
    const splice = (text: string): string => {
      nonce ||= randomUUID();
      return `${nonce}${spliced.push(text) - 1}`;
    };
    const json = JSON.stringify(value, function (this: unknown, key, nested: unknown) {
      if (typeof nested === 'bigint') return `${nested}n`;
      if (isAsymmetric(nested)) return describeMatcher(nested);
      // An Error has no enumerable properties, so it would print as {}.
      if (isError(nested)) return describeError(nested, open);
      if (typeof nested === 'number' && formatNumber(nested) !== JSON.stringify(nested)) return splice(formatNumber(nested));
      // A date as it was before `toJSON`, read without calling a getter again.
      const descriptor = Object.getOwnPropertyDescriptor(this, key);
      const raw = descriptor !== undefined && 'value' in descriptor ? (descriptor.value as unknown) : nested;
      if (printsAsOther(raw)) {
        const inspected = tryInspect(raw, true);
        if (inspected !== undefined) return splice(inspected);
      }
      // JSON writes `null` for an item it cannot write, and for a hole.
      if (Array.isArray(this) && (nested === undefined || typeof nested === 'function' || typeof nested === 'symbol')) {
        return splice(formatWithin(nested, open));
      }
      return nested;
    });
    if (json !== undefined) {
      return spliced.length === 0 ? json : json.replace(new RegExp(`"${nonce}(\\d+)"`, 'g'), (_match, index: string) => spliced[Number(index)]!);
    }
  } catch {
    // fall through
  }
  try {
    return String(value);
  } catch {
    // no conversion to text: an object without a prototype, or one whose `toString` throws
    return '[object Object]';
  }
}

/** `-0`, `NaN`, and `Infinity` as written, where JSON prints `0` and `null`. */
function formatNumber(value: number): string {
  return Object.is(value, -0) ? '-0' : String(value);
}

/**
 * A map or set, which JSON prints as `{}`, or a date, which it prints as a
 * string. One with a `toJSON` of its own keeps it: it may leave fields out.
 */
function printsAsOther(value: unknown): boolean {
  return (types.isDate(value) || types.isMap(value) || types.isSet(value)) && !hasOwnToJSON(value);
}

/** Whether `value` has a `toJSON` other than a date's own. */
function hasOwnToJSON(value: unknown): boolean {
  const toJSON = dataProperty(value, 'toJSON', GETTER);
  return toJSON !== undefined && toJSON !== Date.prototype.toJSON;
}

/** An object that inspects as `text`. */
function inspectsAs(text: () => string): object {
  return { [inspect.custom]: text };
}

/**
 * A copy of `value` in which an asymmetric matcher inspects as its
 * description and an error as `format` prints it, without its stack. Arrays,
 * plain objects, class instances, maps, and sets are copied, with their
 * holes, `undefined` properties, symbol keys, and getters; any other object
 * stays as it is. With `json`, a value with its own `toJSON` prints as
 * `format` prints it, so fields it leaves out stay out.
 */
function forInspect(value: unknown, seen: Map<object, unknown>, json: boolean): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (isAsymmetric(value)) return inspectsAs(() => describeMatcher(value));
  if (isError(value)) return inspectsAs(() => format(value));
  if (json && hasOwnToJSON(value)) return inspectsAs(() => format(value));
  const known = seen.get(value);
  if (known !== undefined) return known;
  const prototype: unknown = Object.getPrototypeOf(value);
  // A subclass or a map of another realm too, under its own prototype, so it reads by its class.
  if (types.isMap(value)) {
    const copy = Object.setPrototypeOf(new Map<unknown, unknown>(), prototype as object | null) as Map<unknown, unknown>;
    seen.set(value, copy);
    // The built-in walk: an iterator the value overrides may throw, and the failure to report is the matcher's.
    Map.prototype.forEach.call(value, (nested: unknown, key: unknown) => Map.prototype.set.call(copy, forInspect(key, seen, json), forInspect(nested, seen, json)));
    return copy;
  }
  if (types.isSet(value)) {
    const copy = Object.setPrototypeOf(new Set<unknown>(), prototype as object | null) as Set<unknown>;
    seen.set(value, copy);
    Set.prototype.forEach.call(value, (nested: unknown) => Set.prototype.add.call(copy, forInspect(nested, seen, json)));
    return copy;
  }
  // A copy made from the prototype has no internal slots and no private fields, so only an object without them is copied.
  const copyable =
    Array.isArray(value) ||
    (Object.prototype.toString.call(value) === '[object Object]' && !types.isProxy(value) && !(inspect.custom in value));
  if (!copyable) return value;
  const copy: object = Object.setPrototypeOf(Array.isArray(value) ? [] : {}, prototype as object | null) as object;
  seen.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined) continue;
    // Defining the length leaves holes, so an index that is not an own key stays a hole.
    Object.defineProperty(copy, key, 'value' in descriptor ? { ...descriptor, value: forInspect(descriptor.value, seen, json) } : descriptor);
  }
  return copy;
}

/**
 * A value with what `toStrictEqual` compares and JSON drops: class names,
 * `undefined` properties, and array holes. `Order { id: 1, note: undefined }`.
 * No string is cut: the runner redacts the message after this, and half a
 * secret is no longer a match. A string reads as `util.inspect` escapes it,
 * which the secret ledger knows as a spelling.
 */
export function formatStrict(value: unknown): string {
  return tryInspect(value) ?? format(value);
}

/** `formatStrict` without its fallback: `undefined` when `inspect` throws. `json` keeps each `toJSON`. */
function tryInspect(value: unknown, json = false): string | undefined {
  try {
    return inspect(forInspect(value, new Map(), json), {
      depth: 8,
      compact: true,
      breakLength: Infinity,
      maxArrayLength: 50,
      maxStringLength: Infinity,
    });
  } catch {
    // `inspect` reads `Symbol.toStringTag` and the like, and a getter there may throw: the failure to report is the matcher's.
    return undefined;
  }
}
