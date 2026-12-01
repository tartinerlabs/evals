import assert from "node:assert/strict";
import test from "node:test";
import { parse, stringify } from "/workspace/csv.mjs";

test("splits plain rows and fields", () => {
  assert.deepEqual(parse("a,b\nc,d"), [
    ["a", "b"],
    ["c", "d"],
  ]);
});

test("keeps empty fields", () => {
  assert.deepEqual(parse("a,,b\n,,"), [
    ["a", "", "b"],
    ["", "", ""],
  ]);
});

test("ignores a single trailing line break", () => {
  assert.deepEqual(parse("a,b\n"), [["a", "b"]]);
  assert.deepEqual(parse("a,b\r\n"), [["a", "b"]]);
});

test("accepts CRLF line endings", () => {
  assert.deepEqual(parse("a,b\r\nc,d"), [
    ["a", "b"],
    ["c", "d"],
  ]);
});

test("keeps delimiters inside quoted fields", () => {
  assert.deepEqual(parse('"Smith, Jane",42'), [["Smith, Jane", "42"]]);
});

test("unescapes doubled quotes", () => {
  assert.deepEqual(parse('"say ""hi""",x'), [['say "hi"', "x"]]);
});

test("keeps line breaks inside quoted fields", () => {
  assert.deepEqual(parse('"line 1\nline 2",b\r\nc,"x\r\ny"'), [
    ["line 1\nline 2", "b"],
    ["c", "x\r\ny"],
  ]);
});

test("supports a custom delimiter", () => {
  assert.deepEqual(parse('a;"b;c"\nd;e', { delimiter: ";" }), [
    ["a", "b;c"],
    ["d", "e"],
  ]);
});

test("throws SyntaxError on an unterminated quote", () => {
  assert.throws(() => parse('a,"b\nc'), SyntaxError);
});

test("stringify quotes only fields that need it", () => {
  assert.equal(
    stringify([
      ["plain", "a,b", 'q"uote', "multi\nline"],
      ["x", "", "y", "z"],
    ]),
    'plain,"a,b","q""uote","multi\nline"\nx,,y,z',
  );
});

test("stringify respects a custom delimiter", () => {
  assert.equal(stringify([["a;b", "a,b"]], { delimiter: ";" }), '"a;b";a,b');
});

test("round-trips awkward values", () => {
  const rows = [
    ["id", "note"],
    ["1", 'He said "no", then left.\r\nNext line'],
    ["2", ""],
  ];
  assert.deepEqual(parse(stringify(rows)), rows);
});
