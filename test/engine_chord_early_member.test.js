// An on-beat strum of a repeated chord must count as a hit, even when one of
// its members is still ringing from the previous chord (#75, engine path).
//
// The engine verifier stamped a chord with the detected time of its FIRST
// member listed. In a fast run of one repeated shape, that member can still be
// ringing from the previous chord — its detected time is the window opening
// (EARLY) — even when the other members were struck right on the beat. Using
// that member's time stamped the whole chord EARLY, turning an on-beat strum
// into a counted miss. The chord is now stamped with the member time closest
// to its chart time, so the on-beat strike is what's reflected.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDetectionCore } = require('./_loader');

async function flushPendingAsync(turns = 6) {
    for (let i = 0; i < turns; i++) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setImmediate(r));
    }
}

// Three-note chord at t=1.0. The first-listed member is still ringing from the
// previous chord (detected at 0.85, EARLY); the other two were struck on the
// beat (detected at 1.00).
const CHORD_VERDICTS = [
    { id: '1.000_0_0', detected: true, detectedSongTime: 0.85, centsError: 0 },
    { id: '1.000_1_0', detected: true, detectedSongTime: 1.00, centsError: 0 },
    { id: '1.000_2_0', detected: true, detectedSongTime: 1.00, centsError: 0 },
];

test('an on-beat strum counts as a hit even when a member is ringing from the previous chord', async () => {
    const calls = { getNoteVerdicts: 0 };
    const intervalCallbacks = [];
    const { createNoteDetector } = loadDetectionCore({
        sandboxBeforeRun(sb) {
            // Chord clean-timing threshold (100ms) tighter than the outer timing
            // tolerance (200ms) so an EARLY region exists; the EARLY member
            // (detected 150ms before the chart time) falls in it.
            sb.localStorage.getItem = () => JSON.stringify({
                detectEnabled: true,
                timingTolerance: 0.200,
                timingHitThreshold: 0.080,
                chordTimingHitThreshold: 0.100,
                latencyOffset: 0,
            });
            sb.setInterval = (cb) => {
                if (typeof cb === 'function') intervalCallbacks.push(cb);
                return intervalCallbacks.length;
            };
            sb.highway.getChords = () => ([
                { t: 1.0, notes: [{ s: 0, f: 0 }, { s: 1, f: 0 }, { s: 2, f: 0 }] },
            ]);
            sb.highway.getNotes = () => [];
            sb.highway.getTime = () => 1.0;
            sb.highway.getAvOffset = () => 0;
            const audio = {
                isAvailable: async () => true,
                isAudioRunning: async () => true,
                startAudio: async () => {},
                setChart: async () => true, // engine chart verifier active
                getNoteVerdicts: async () => {
                    calls.getNoteVerdicts++;
                    return CHORD_VERDICTS.map((v) => ({ ...v }));
                },
                getPitchDetection: async () => ({ midiNote: -1, confidence: 0, frequency: -1, cents: 0, noteName: '' }),
                getRawPitch: async () => ({ midiNote: -1, confidence: 0, frequency: -1, cents: 0, noteName: '' }),
                getLevels: async () => ({ inputLevel: 0.2, inputPeak: 0.3, outputLevel: 0, outputPeak: 0 }),
                getSampleRate: async () => 48000,
            };
            sb.window.feedBackDesktop = { isDesktop: true, platform: 'linux', audio };
        },
    });

    const det = createNoteDetector({ isDefault: true });
    await det.enable();
    await flushPendingAsync();
    assert.ok(calls.getNoteVerdicts >= 0, 'sandbox wired');

    // Drive the captured intervals once (one of them is the detect tick, which
    // drains the engine verdicts and finalizes the chord).
    for (const cb of intervalCallbacks) {
        // eslint-disable-next-line no-await-in-loop
        await cb();
        // eslint-disable-next-line no-await-in-loop
        await flushPendingAsync();
    }

    const stats = det.getStats();
    assert.equal(stats.hits, 1,
        'the on-beat strum must count as a hit — the chord is stamped with the on-beat member '
        + 'time, not the first member ringing from the previous chord (#75)');
    assert.equal(stats.misses, 0,
        'no miss — the EARLY member must not drag the whole chord early');

    det.destroy();
    await flushPendingAsync();
});
