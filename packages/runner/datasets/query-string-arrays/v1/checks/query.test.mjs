import assert from "node:assert/strict";
import test from "node:test";
import { parse, stringify } from "/workspace/index.mjs";

const plain = (value) => ({ ...value });

test("parses pairs with or without a leading question mark", () => {
  assert.deepEqual(plain(parse("a=1&b=2")), { a: "1", b: "2" });
  assert.deepEqual(plain(parse("?a=1&b=2")), { a: "1", b: "2" });
  assert.deepEqual(plain(parse("")), {});
  assert.deepEqual(plain(parse("?")), {});
});

test("decodes percent escapes and plus signs", () => {
  assert.deepEqual(plain(parse("q=hello+world&na%20me=caf%C3%A9&p=1%2B1")), {
    q: "hello world",
    "na me": "café",
    p: "1+1",
  });
});

test("keeps everything after the first equals sign", () => {
  assert.deepEqual(plain(parse("token=a=b=c")), { token: "a=b=c" });
});

test("treats a key without a value as an empty string", () => {
  assert.deepEqual(plain(parse("flag&x=")), { flag: "", x: "" });
});

test("skips empty segments", () => {
  assert.deepEqual(plain(parse("a=1&&b=2&")), { a: "1", b: "2" });
});

test("collects repeated keys into an array in order", () => {
  assert.deepEqual(plain(parse("t=a&x=1&t=b&t=c")), {
    t: ["a", "b", "c"],
    x: "1",
  });
});

test("does not pollute Object.prototype", () => {
  const result = parse("__proto__=x&constructor=y");
  assert.equal(Object.hasOwn(result, "__proto__"), true);
  assert.equal(result.__proto__, "x");
  assert.equal(result.constructor, "y");
  assert.equal({}.x, undefined);
});

test("stringify encodes keys and values, spaces as plus", () => {
  assert.equal(
    stringify({ q: "hello world", "a&b": "1=2", p: "1+1", e: "café" }),
    "q=hello+world&a%26b=1%3D2&p=1%2B1&e=caf%C3%A9",
  );
});

test("stringify repeats array values and handles null and undefined", () => {
  assert.equal(
    stringify({ t: ["a", "b"], flag: null, skip: undefined, n: 3 }),
    "t=a&t=b&flag&n=3",
  );
});

test("round-trips string and array values", () => {
  const input = { q: "a b+c", t: ["x&y", "z"], empty: "" };
  assert.deepEqual(plain(parse(stringify(input))), input);
});
