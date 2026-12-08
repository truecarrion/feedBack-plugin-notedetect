// Capo fretting (_ndMidiFromStringFret) — Rocksmith capo charts write a
// fretted note at its absolute fret counted from the nut, so the fret already
// includes the capo. Only fret 0 (open) sounds at the capo. Adding capo to a
// fretted note double-applies it and makes it sharp by capo semitones (#73).
// Pins: fretted = open + offset + fret; open = open + offset + capo.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDetectionCore } = require('./_loader');

// Guitar standard tuning open midis by string index (0 = low E):
//   0=E2(40) 1=A2(45) 2=D3(50) 3=G3(55) 4=B3(59) 5=E4(64)

test('capo: a fretted note does NOT add the capo (absolute fret)', () => {
    const core = loadDetectionCore();
    // A string (1) fret 7 with capo 4 = 45 + 7 = 52 (E3). The buggy path gave
    // 45 + 4 + 7 = 56 — sharp by capo (4) semitones.
    assert.equal(core.midiFromStringFret(1, 7, 'guitar', 6, 4), 52);
});

test('capo: an open string (fret 0) DOES add the capo', () => {
    const core = loadDetectionCore();
    // G string (3) fret 0 with capo 4 = 55 + 4 = 59 (B3).
    assert.equal(core.midiFromStringFret(3, 0, 'guitar', 6, 4), 59);
});

test('capo: the full Fall Back Down E chord (capo 4) reads as a real chord', () => {
    const core = loadDetectionCore();
    // Chord charted A7 D6 G0 B5 → E3 G#3 B3 E4 (an E major chord).
    const A7 = core.midiFromStringFret(1, 7, 'guitar', 6, 4); // E3
    const D6 = core.midiFromStringFret(2, 6, 'guitar', 6, 4); // G#3
    const G0 = core.midiFromStringFret(3, 0, 'guitar', 6, 4); // B3 (open @ capo)
    const B5 = core.midiFromStringFret(4, 5, 'guitar', 6, 4); // E4
    assert.deepEqual([A7, D6, G0, B5], [52, 56, 59, 64]);
});

test('no capo: behavior is unchanged (open + offset + fret)', () => {
    const core = loadDetectionCore();
    // capo 0 → fretted = open + fret, open = open.
    assert.equal(core.midiFromStringFret(1, 7, 'guitar', 6, 0), 52);
    assert.equal(core.midiFromStringFret(3, 0, 'guitar', 6, 0), 55);
    // Default capo (omitted) is 0.
    assert.equal(core.midiFromStringFret(1, 7, 'guitar', 6), 52);
});
