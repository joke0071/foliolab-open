import test from 'node:test';
import assert from 'node:assert/strict';
import { parseObservation } from './fixtures/card29-cmc-private/private-sentiment.mjs';

const indexTime = '2040-01-02T00:00:00Z';
const apiTime = '2040-01-02T01:00:00.234Z';
const receivedAt = Date.parse('2040-01-02T01:01:00Z');

function payload(value, time = indexTime, status = {error_code: '0', timestamp: apiTime}) {
  return {data: {value, update_time: time}, status};
}

test('CMC keeps index points at both boundaries and separates all three clocks', () => {
  for (const value of [0, 100]) {
    assert.deepEqual(parseObservation(payload(value), receivedAt), {
      value, indexTime: Date.parse(indexTime), apiTime: Date.parse(apiTime), receivedAt
    });
  }
});

test('CMC rejects absent, invalid, stale and inconsistent observations', () => {
  for (const body of [
    null, payload(-1), payload(101), payload(49.5), payload('0'), payload(null),
    payload(50, null), payload(50, '2040-02-30T00:00:00Z'),
    payload(50, '2039-12-30T00:00:00Z'), payload(50, '2040-01-02T01:00:01Z'),
    payload(50, indexTime, {error_code: 0}), payload(50, indexTime, {timestamp: apiTime}),
    payload(50, indexTime, {error_code: '500', timestamp: apiTime}),
    payload(50, indexTime, {error_code: '0', timestamp: '2040-01-02T01:02:01Z'})
  ]) {
    assert.equal(parseObservation(body, receivedAt), null);
  }
});
