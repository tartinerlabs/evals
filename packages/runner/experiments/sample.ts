import { readFileSync } from "node:fs";
import type { Experiment } from "../src/config.ts";

const image = "node:26.14.0-bookworm-slim";

const scripted = {
  image,
  provider: "local",
  model: "scripted-fixture",
  harness: "scripted-fixture",
  harnessVersion: "1",
  reasoning: "none",
} as const;

// Each task's reference.patch, keyed by a file only that task's starter has.
const references = [
  ["csv.mjs", "csv-quoted-fields"],
  ["lru.mjs", "lru-cache-ttl"],
  ["src/parse.mjs", "query-string-arrays"],
].flatMap(([marker, id]) => [
  marker,
  readFileSync(
    new URL(`../datasets/${id}/v1/reference.patch`, import.meta.url),
    "utf8",
  ),
]);

export default {
  id: "sample",
  repeats: 1,
  tasks: [
    {
      id: "csv-quoted-fields",
      version: "1",
      category: "bug-fix",
      difficulty: "intermediate",
      prompt:
        "parse() in csv.mjs mangles spreadsheet exports: quoted fields that contain the delimiter, quotes or line breaks come out split or with stray quotes, and Windows line endings leave a carriage return on the last field. stringify() writes output that parse() cannot read back. Make both follow RFC 4180.",
      acceptanceCriteria: [
        "Quoted fields may contain the delimiter, doubled quotes (unescaped to one quote) and line breaks.",
        "Rows may end with LF or CRLF; a single trailing line break does not add an empty row; empty fields are kept.",
        "The delimiter option is respected by both parse() and stringify().",
        "parse() throws a SyntaxError for an unterminated quoted field.",
        "stringify() quotes only fields containing the delimiter, a quote, CR or LF, and parse(stringify(rows)) returns rows.",
      ],
      starter: { fixture: "datasets/csv-quoted-fields/v1/starter" },
      timeoutMs: 10 * 60_000,
      verifier: {
        version: "1",
        directory: "datasets/csv-quoted-fields/v1/checks",
        image,
        timeoutMs: 30_000,
        checks: [
          {
            id: "behaviour",
            command: ["node", "--test", "/checks/csv.test.mjs"],
          },
        ],
      },
    },
    {
      id: "lru-cache-ttl",
      version: "1",
      category: "feature",
      difficulty: "intermediate",
      prompt:
        "Add time-based expiry to LRUCache in lru.mjs. Callers need a default ttl for the cache, a per-entry ttl on set(), and an injectable clock so tests do not depend on real time.",
      acceptanceCriteria: [
        "The constructor accepts ttl (milliseconds, default 0 meaning no expiry) and now (a clock function, default Date.now).",
        "set(key, value, { ttl }) overrides the default ttl for that entry; ttl 0 means the entry never expires.",
        "An entry expires once now() reaches its set time plus ttl; expired entries are absent from get, has, size and keys.",
        "get() does not extend an entry's lifetime; set() on an existing key restarts it.",
        "Expired entries are removed before evicting a live entry for capacity.",
        "A negative or non-finite ttl throws a RangeError; existing LRU behaviour is unchanged.",
      ],
      starter: { fixture: "datasets/lru-cache-ttl/v1/starter" },
      timeoutMs: 10 * 60_000,
      verifier: {
        version: "1",
        directory: "datasets/lru-cache-ttl/v1/checks",
        image,
        timeoutMs: 30_000,
        checks: [
          {
            id: "behaviour",
            command: ["node", "--test", "/checks/lru.test.mjs"],
          },
        ],
      },
    },
    {
      id: "query-string-arrays",
      version: "1",
      category: "bug-fix",
      difficulty: "intermediate",
      prompt:
        "The query string helpers exported from index.mjs only handle the simplest input. parse() does not decode values, loses repeated keys and breaks on values containing '='. stringify() does not encode anything and cannot write arrays. Make them safe to use with real URLs.",
      acceptanceCriteria: [
        "parse() accepts an optional leading '?', skips empty segments, splits each pair on the first '=' only, and maps a key without '=' to an empty string.",
        "parse() percent-decodes keys and values and treats '+' as a space.",
        "Repeated keys become an array of values in the order they appear.",
        "Keys such as __proto__ and constructor are stored as own properties without touching Object.prototype.",
        "stringify() percent-encodes keys and values with spaces as '+', repeats a key for each array item, writes a null value as the bare key and skips undefined.",
        "parse(stringify(params)) returns params for string and array-of-string values.",
      ],
      starter: { fixture: "datasets/query-string-arrays/v1/starter" },
      timeoutMs: 10 * 60_000,
      verifier: {
        version: "1",
        directory: "datasets/query-string-arrays/v1/checks",
        image,
        timeoutMs: 30_000,
        checks: [
          {
            id: "behaviour",
            command: ["node", "--test", "/checks/query.test.mjs"],
          },
        ],
      },
    },
  ],
  setups: [
    {
      ...scripted,
      id: "reference",
      command: [
        "sh",
        "-ec",
        'cat >/dev/null; while [ $# -gt 0 ]; do if [ -e "/workspace/$1" ]; then printf %s "$2" > /submission/solution.patch; fi; shift 2; done',
        "reference",
        ...references,
      ],
    },
    {
      ...scripted,
      id: "no-change",
      command: ["sh", "-ec", "cat >/dev/null; : > /submission/solution.patch"],
    },
  ],
} satisfies Experiment;
