import { describe, expect, it } from 'vitest';

import { AA_NON_TEXT, AA_TEXT, contrastRatio, parseHex, relativeLuminance } from './contrast';

describe('parseHex', () => {
  it('reads six-digit hex with or without the hash, in any case', () => {
    expect(parseHex('#257DE0')).toEqual({ r: 37, g: 125, b: 224 });
    expect(parseHex('257de0')).toEqual({ r: 37, g: 125, b: 224 });
  });

  it('expands three-digit hex', () => {
    expect(parseHex('#fa0')).toEqual({ r: 255, g: 170, b: 0 });
  });

  it('ignores surrounding whitespace, as values read from CSS can carry it', () => {
    expect(parseHex('  #257de0\n')).toEqual({ r: 37, g: 125, b: 224 });
  });

  it.each(['', '#12', '#12345', '#1234567', 'red', '#ggg000'])('rejects %j', (value) => {
    expect(() => parseHex(value)).toThrow(/Not a hex colour/);
  });
});

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBe(1);
  });

  it('uses the linear segment below the sRGB threshold', () => {
    // 10/255 = 0.0392, below 0.04045, so the channel is s / 12.92.
    expect(relativeLuminance('#0a0a0a')).toBeCloseTo(10 / 255 / 12.92, 10);
  });

  it('weights green most and blue least', () => {
    expect(relativeLuminance('#00ff00')).toBeCloseTo(0.7152, 4);
    expect(relativeLuminance('#ff0000')).toBeCloseTo(0.2126, 4);
    expect(relativeLuminance('#0000ff')).toBeCloseTo(0.0722, 4);
  });
});

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 10);
    expect(contrastRatio('#257de0', '#257de0')).toBe(1);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#666666', '#f9f9f9')).toBe(contrastRatio('#f9f9f9', '#666666'));
  });

  it('matches published reference values', () => {
    // #767676 is the lightest grey that passes AA for text on white (4.54:1).
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(AA_TEXT);
    // #949494 on white is the usual 3:1 boundary example (3.03:1).
    expect(contrastRatio('#949494', '#ffffff')).toBeCloseTo(3.03, 2);
    expect(contrastRatio('#959595', '#ffffff')).toBeLessThan(AA_NON_TEXT);
  });
});
