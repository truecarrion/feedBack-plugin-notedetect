// An isHit chord that is EARLY must be deferred, not locked in as a counted miss (#75).
//
// In a fast run of one repeated chord shape, chord N+1 is the same shape as
// chord N, which is still ringing, so it already "sounds" when N+1's timing
// window opens. The scorer returns isHit for that frame, but the timing is
// EARLY (the on-time strum is a few frames away). If matchNotes locks the
// frame in right away, it books a counted EARLY miss and the on-time strum
// can no longer count, because the chord is already judged.
//
// The fix: the chord branch commits only when the judgment is a clean hit
// (timing OK), mirroring the single-note path. A scored-but-EARLY frame is
// stashed and deferred to checkMisses(), which retires it as a miss only if
// no cleanly-timed frame ever arrives.
//
// To make an EARLY region exist, the chord clean-timing threshold
// (chordTimingHitThreshold, 50ms) is set tighter than the outer timing
// tolerance (timingTolerance, 150ms). The chord's candidate window is
// [t-150ms, t+150ms]; its clean-timing window is [t-50ms, t+50ms]. A frame
// 100ms early sits inside the candidate window (it gets scored) but outside
// the clean-timing window (it is EARLY) — exactly the reported trap.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDetectionCore } = require('./_loader');

async function flushPendingAsync(turns = 6) {
    for (let i = 0; i < turns; i++) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setImmediate(r));
    }
}

test('a scored-but-EARLY chord is deferred, then the on-time strum counts as a hit', async () => {
    const calls = { scoreChord: 0, getPitchDetection: 0 };
    const intervalCallbacks = [];
    let playhead = 0.85; // mutable — the test drives the playhead frame by frame
    const { createNoteDetector } = loadDetectionCore({
        sandboxBeforeRun(sb) {
            // Chord clean-timing threshold (100ms) tighter than the outer timing
            // tolerance (200ms) so an EARLY region exists inside the candidate
            // window. timingHitThreshold is set so the chord threshold can sit
            // between the two (chords clamp to at least the single-note value).
            sb.localStorage.getItem = () => JSON.stringify({
                detectEnabled: true,
                timingTolerance: 0.200,
                timingHitThreshold: 0.080,
                chordTimingHitThreshold: 0.100,
                latencyOffset: 0, // make the match clock exactly the sandbox playhead
            });
            sb.setInterval = (cb) => {
                if (typeof cb === 'function') intervalCallbacks.push(cb);
                return intervalCallbacks.length;
            };
            // One repeated chord shape at t=1.0 (three simultaneous strings).
            sb.highway.getChords = () => ([
                { t: 1.0, notes: [{ s: 0, f: 0 }, { s: 1, f: 0 }, { s: 2, f: 0 }] },
            ]);
            sb.highway.getNotes = () => [];
            sb.highway.getTime = () => playhead;
            sb.highway.getAvOffset = () => 0;
            const audio = {
                isAvailable: async () => true,
                isAudioRunning: async () => true,
                startAudio: async () => {},
                getPitchDetection: async () => {
                    calls.getPitchDetection++;
                    // No `notes` array → bridgeOnsetPrimed stays false, so the
                    // onset gate is inert and the timing gate is the decider.
                    return { midiNote: -1, confidence: 0, frequency: -1, cents: 0, noteName: '' };
                },
                getLevels: async () => ({ inputLevel: 0.2, inputPeak: 0.3, outputLevel: 0, outputPeak: 0 }),
                getSampleRate: async () => 48000,
                scoreChord: async (ctx) => {
                    calls.scoreChord++;
                    // The chord "sounds" (isHit) on every frame it is scored.
                    return {
                        score: 1, hitStrings: ctx.notes.length, totalStrings: ctx.notes.length, isHit: true,
                        results: ctx.notes.map(n => ({
                            s: n.s, f: n.f, hit: true, bandEnergy: 1, centsDiff: 0, centsError: 0,
                        })),
                    };
                },
            };
            sb.window.feedBackDesktop = { isDesktop: true, platform: 'linux', audio };
        },
    });

    const det = createNoteDetector({ isDefault: true });
    await det.enable();
    await flushPendingAsync();

    // Identify the detect tick (the interval that scores chords).
    let detectTick = null;
    for (const cb of intervalCallbacks) {
        const before = calls.scoreChord;
        // eslint-disable-next-line no-await-in-loop
        await cb();
        // eslint-disable-next-line no-await-in-loop
        await flushPendingAsync();
        if (calls.scoreChord > before) { detectTick = cb; break; }
    }
    assert.ok(detectTick, 'a detect tick that scores chords must exist');

    // EARLY frame: playhead 0.85, chord at 1.0 → timing error -150ms, inside the
    // candidate window (0.85 > 0.8) but EARLY (past the 100ms clean-timing
    // threshold). The chord scores (isHit) yet is EARLY → it must be DEFERRED,
    // not locked in as a counted miss.
    playhead = 0.85;
    await detectTick();
    await flushPendingAsync();
    let stats = det.getStats();
    assert.equal(stats.misses, 0,
        'a scored-but-EARLY chord must be deferred, not locked in as a counted miss (#75)');
    assert.equal(stats.hits, 0, 'no hit yet — the on-time strum has not arrived');

    // On-time frame: playhead 1.0 → timing error 0 → OK. The chord scores and is
    // cleanly timed → committed as a hit. The EARLY frame deferred cleanly, so
    // this strum is what counts.
    playhead = 1.0;
    await detectTick();
    await flushPendingAsync();
    stats = det.getStats();
    assert.equal(stats.hits, 1,
        'the on-time strum a few frames later must count as a hit');
    assert.equal(stats.misses, 0,
        'no miss — the EARLY frame was deferred, not counted');

    det.destroy();
    await flushPendingAsync();
});
