import assert from "node:assert/strict";
import { test } from "node:test";
import { autoTimeframe, toCandles } from "./ticks.ts";

test("buckets ticks into OHLC by floor(t / g)", () => {
  const ticks = [
    { time: 100, price: 10 },
    { time: 101, price: 12 },
    { time: 102, price: 9 },
    { time: 104, price: 11 },
    { time: 105, price: 11.5 },
  ];
  assert.deepEqual(toCandles(ticks, 5), [
    { time: 100, open: 10, high: 12, low: 9, close: 11 },
    { time: 105, open: 11, high: 11.5, low: 11, close: 11.5 },
  ]);
});

test("same-second ticks form a real 1s candle", () => {
  const ticks = [
    { time: 7, price: 3 },
    { time: 7, price: 5 },
    { time: 7, price: 2 },
    { time: 7, price: 4 },
  ];
  assert.deepEqual(toCandles(ticks, 1), [{ time: 7, open: 3, high: 5, low: 2, close: 4 }]);
});

test("one tick per bucket still draws a body from the previous close", () => {
  assert.deepEqual(toCandles([{ time: 1, price: 5 }, { time: 2, price: 7 }, { time: 3, price: 6 }], 1), [
    { time: 1, open: 5, high: 5, low: 5, close: 5 },
    { time: 2, open: 5, high: 7, low: 5, close: 7 },
    { time: 3, open: 7, high: 7, low: 6, close: 6 },
  ]);
});

test("gaps produce no candles and the next candle opens at the last close", () => {
  const candles = toCandles([{ time: 10, price: 1 }, { time: 40, price: 2 }], 5);
  assert.deepEqual(candles.map((c) => c.time), [10, 40]);
  assert.deepEqual(candles[1], { time: 40, open: 1, high: 2, low: 1, close: 2 });
});

test("out-of-order ticks older than the current bucket are dropped", () => {
  const candles = toCandles([{ time: 20, price: 1 }, { time: 12, price: 9 }, { time: 21, price: 2 }], 5);
  assert.deepEqual(candles, [{ time: 20, open: 1, high: 2, low: 1, close: 2 }]);
});

test("timeframe tightens as expiry nears", () => {
  assert.equal(autoTimeframe(120, false), 1);
  assert.equal(autoTimeframe(120, true), 5);
  assert.equal(autoTimeframe(900, false), 15);
  assert.equal(autoTimeframe(3600, false), 60);
  assert.equal(autoTimeframe(86400, false), 900);
});
