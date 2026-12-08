// Technique-flag threshold adjustments in _ndScoreChord (#79).
//
// The chart's bend flag is `bn` (a number, 0 = none) and slide is `sl`
// (a number, -1 = none, 0 = slide to open). The old reads `cn.b || cn.sl`
// used a non-existent `b` field (so bends never widened the pitch window)
// and treated `sl: -1` (no slide) as a slide (so EVERY note widened to
// 100 cents). Now bend = `bn` truthy and slide = `sl >= 0`, which widens
// the per-string pitch window to 100 cents only for real bends/slides.
//
// These tests pin the adjustment by scoring a ~75-cent-sharp signal against
// a low-E note: it sits outside a ±50-cent window (miss) but inside a
// ±100-cent window (hit), so the flag — not the audio — decides the outcome.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDetectionCore } = require('./_loader');
const { sine } = require('./_signals');

const core = loadDetectionCore();
const SR = 48000;
const DURATION = 4096 / SR;
const GUITAR_6 = { arrangement: 'guitar', stringCount: 6, offsets: [0, 0, 0, 0, 0, 0], capo: 0 };

// Low E (string 0, fret 0) = 82.406 Hz. +75 cents ≈ 86.0 Hz — outside ±50¢,
// inside ±100¢.
const BEND_FREQ = 86.0;

test('scoreChord: a bend note (bn) widens the pitch window → a ~75¢ signal hits', () => {
    const buf = sine(BEND_FREQ, SR, DURATION);
    const r = core.scoreChord(buf, SR, [{ s: 0, f: 0, bn: 1 }],
        'guitar', 6, GUITAR_6.offsets, 0, 50, 0.6);
    assert.equal(r.hitStrings, 1, `bend note should hit within the widened window (hitStrings=${r.hitStrings})`);
});

test('scoreChord: a plain note uses the narrow window → a ~75¢ signal misses', () => {
    const buf = sine(BEND_FREQ, SR, DURATION);
    const r = core.scoreChord(buf, SR, [{ s: 0, f: 0 }],
        'guitar', 6, GUITAR_6.offsets, 0, 50, 0.6);
    assert.equal(r.hitStrings, 0, `plain note should miss outside the narrow window (hitStrings=${r.hitStrings})`);
});

test('scoreChord: sl:-1 (no slide) does NOT widen the window → ~75¢ signal misses', () => {
    // The old `cn.sl` check treated -1 (no slide) as truthy and widened every
    // note; now sl:-1 keeps the narrow window.
    const buf = sine(BEND_FREQ, SR, DURATION);
    const r = core.scoreChord(buf, SR, [{ s: 0, f: 0, sl: -1 }],
        'guitar', 6, GUITAR_6.offsets, 0, 50, 0.6);
    assert.equal(r.hitStrings, 0, `sl:-1 should not widen the window (hitStrings=${r.hitStrings})`);
});

test('scoreChord: sl:0 (slide to open) DOES widen the window → ~75¢ signal hits', () => {
    const buf = sine(BEND_FREQ, SR, DURATION);
    const r = core.scoreChord(buf, SR, [{ s: 0, f: 0, sl: 0 }],
        'guitar', 6, GUITAR_6.offsets, 0, 50, 0.6);
    assert.equal(r.hitStrings, 1, `sl:0 (a real slide) should widen the window (hitStrings=${r.hitStrings})`);
});
