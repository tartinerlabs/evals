import assert from "node:assert/strict";
import test from "node:test";
import { LRUCache } from "/workspace/lru.mjs";

function clock() {
  let time = 1_000;
  const now = () => time;
  now.advance = (ms) => {
    time += ms;
  };
  return now;
}

test("keeps LRU eviction without a ttl", () => {
  const cache = new LRUCache({ max: 2 });
  cache.set("a", 1).set("b", 2);
  cache.get("a");
  cache.set("c", 3);
  assert.deepEqual(cache.keys(), ["c", "a"]);
  assert.equal(cache.has("b"), false);
});

test("entries never expire when no ttl is given", () => {
  const now = clock();
  const cache = new LRUCache({ max: 2, now });
  cache.set("a", 1);
  now.advance(10 ** 12);
  assert.equal(cache.get("a"), 1);
});

test("default ttl expires entries", () => {
  const now = clock();
  const cache = new LRUCache({ max: 5, ttl: 100, now });
  cache.set("a", 1);
  now.advance(99);
  assert.equal(cache.get("a"), 1);
  now.advance(1);
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.has("a"), false);
});

test("per-entry ttl overrides the default", () => {
  const now = clock();
  const cache = new LRUCache({ max: 5, ttl: 100, now });
  cache.set("short", 1, { ttl: 10 });
  cache.set("forever", 2, { ttl: 0 });
  cache.set("default", 3);
  now.advance(50);
  assert.equal(cache.has("short"), false);
  assert.equal(cache.has("default"), true);
  now.advance(10_000);
  assert.equal(cache.get("forever"), 2);
  assert.equal(cache.has("default"), false);
});

test("get does not extend the ttl but set resets it", () => {
  const now = clock();
  const cache = new LRUCache({ max: 5, ttl: 100, now });
  cache.set("a", 1);
  now.advance(60);
  cache.get("a");
  now.advance(60);
  assert.equal(cache.get("a"), undefined);
  cache.set("b", 1);
  now.advance(60);
  cache.set("b", 2);
  now.advance(60);
  assert.equal(cache.get("b"), 2);
});

test("size and keys exclude expired entries", () => {
  const now = clock();
  const cache = new LRUCache({ max: 5, now });
  cache.set("a", 1, { ttl: 10 });
  cache.set("b", 2, { ttl: 100 });
  cache.set("c", 3);
  now.advance(50);
  assert.equal(cache.size, 2);
  assert.deepEqual(cache.keys(), ["c", "b"]);
});

test("expired entries do not cause live entries to be evicted", () => {
  const now = clock();
  const cache = new LRUCache({ max: 2, now });
  cache.set("live", 1);
  cache.set("stale", 2, { ttl: 10 });
  now.advance(20);
  cache.set("new", 3);
  assert.equal(cache.get("live"), 1);
  assert.equal(cache.get("new"), 3);
});

test("rejects invalid ttl values", () => {
  assert.throws(() => new LRUCache({ max: 1, ttl: -1 }), RangeError);
  const cache = new LRUCache({ max: 1 });
  assert.throws(() => cache.set("a", 1, { ttl: Number.NaN }), RangeError);
});
