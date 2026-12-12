import { describe, expect, it } from 'vitest';
import { DuplicateIndex } from './pipeline';
import { hammingDistance } from './phash';
import { sample } from '../test/fixtures';

const HASH_A = '0000000000000001';
const HASH_ONE_BIT = '0000000000000003';

describe('DuplicateIndex', () => {
  it('finds an exact SHA-256 copy and points at the first sample', () => {
    const first = sample({ id: 'first', sha256: 'a'.repeat(64), pHash: HASH_A });
    const index = new DuplicateIndex([first], 0);
    const result = index.find('a'.repeat(64), HASH_ONE_BIT);
    expect(result).toEqual({ exact: true, exactOf: 'first', similar: false });
  });

  it('does not flag a file until it has been added', () => {
    const index = new DuplicateIndex([], 0);
    const before = index.find('b'.repeat(64), HASH_A);
    expect(before).toEqual({ exact: false, similar: false });

    index.add({ id: 'copy', sha256: 'b'.repeat(64), pHash: HASH_A });
    const after = index.find('b'.repeat(64), HASH_A);
    expect(after.exact).toBe(true);
    expect(after.exactOf).toBe('copy');
  });

  it('never calls a different photo a duplicate when advisory matching is off', () => {
    const first = sample({ id: 'first', sha256: 'a'.repeat(64), pHash: HASH_A });
    const index = new DuplicateIndex([first], 0);
    expect(hammingDistance(HASH_A, HASH_ONE_BIT)).toBe(1);
    const result = index.find('c'.repeat(64), HASH_ONE_BIT);
    expect(result).toEqual({ exact: false, similar: false });
  });

  it('marks close pHashes as advisory-only when the user enables it', () => {
    const first = sample({ id: 'first', sha256: 'a'.repeat(64), pHash: HASH_A });
    const index = new DuplicateIndex([first], 4);
    const result = index.find('c'.repeat(64), HASH_ONE_BIT);
    expect(result.exact).toBe(false);
    expect(result.similar).toBe(true);
    expect(result.similarOf).toBe('first');
    expect(result.similarity).toBeCloseTo(1 - 1 / 64, 5);
  });

  it('does not match a visually different photo even with advisory matching on', () => {
    const first = sample({ id: 'first', sha256: 'a'.repeat(64), pHash: '0000000000000001' });
    const index = new DuplicateIndex([first], 2);
    // 8 bits differ: same leaf photographed differently, not a copy.
    const result = index.find('c'.repeat(64), '00000000000000ff');
    expect(result.exact).toBe(false);
    expect(result.similar).toBe(false);
  });

  it('ignores empty and all-zero perceptual hashes', () => {
    const blank = sample({ id: 'blank', sha256: 'd'.repeat(64), pHash: '0'.repeat(16) });
    const index = new DuplicateIndex([blank], 12);
    expect(index.find('e'.repeat(64), '0'.repeat(16))).toEqual({
      exact: false,
      similar: false,
    });
    expect(index.find('f'.repeat(64), '')).toEqual({ exact: false, similar: false });
  });

  it('reports the closest match when several are within the threshold', () => {
    const far = sample({ id: 'far', sha256: 'a'.repeat(64), pHash: '000000000000003f' });
    const near = sample({ id: 'near', sha256: 'b'.repeat(64), pHash: HASH_ONE_BIT });
    const index = new DuplicateIndex([far, near], 8);
    const result = index.find('c'.repeat(64), HASH_A);
    expect(result.similarOf).toBe('near');
  });
});
