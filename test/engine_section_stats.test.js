// The desktop engine path must record per-section stats, with each note binned
// into the section it belongs to (#81).
//
// Two problems made sectionStats stay empty on the engine path:
//   1. currentSection only advanced at the tail of checkMisses(), which returns
//      early when the engine verifier is active — so updateSectionStat() no-opped
//      and every engine judgment counted toward hits/misses but never a section.
//   2. engine verdicts arrive after a note's window closes, often after the
//      playhead has moved into the next section — so binning by the playhead's
//      section would credit a section's last notes to the next one.
//
// updateSectionStat now bins by the note's CHART time (the section it belongs
// to), which fixes both: it needs no currentSection and is immune to the
// playhead having already advanced.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDetectionCore } = require('./_loader');

async function flushPendingAsync(turns = 6) {
    for (let i = 0; i < turns; i++) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setImmediate(r));
    }
}

test('engine path records per-section stats, binned by each note\'s chart time', async () => {
    const calls = { getNoteVerdicts: 0 };
    const intervalCallbacks = [];
    const { createNoteDetector } = loadDetectionCore({
        sandboxBeforeRun(sb) {
            sb.localStorage.getItem = () => JSON.stringify({ detectEnabled: true, latencyOffset: 0 });
            sb.setInterval = (cb) => {
                if (typeof cb === 'function') intervalCallbacks.push(cb);
                return intervalCallbacks.length;
            };
            // Two sections; a note in each.
            sb.highway.getSections = () => ([
                { name: 'Intro', time: 0 },
                { name: 'Verse', time: 5 },
            ]);
            sb.highway.getNotes = () => ([
                { s: 0, f: 1, t: 2.0, sus: 0 },   // Intro
                { s: 1, f: 2, t: 6.0, sus: 0 },   // Verse
            ]);
            sb.highway.getChords = () => [];
            // Playhead is PAST both notes (in Verse) — binning by playhead would
            // put the Intro note in Verse.
            sb.highway.getTime = () => 7.0;
            sb.highway.getAvOffset = () => 0;
            const audio = {
                isAvailable: async () => true,
                isAudioRunning: async () => true,
                startAudio: async () => {},
                setChart: async () => true, // engine chart verifier active
                getNoteVerdicts: async () => {
                    calls.getNoteVerdicts++;
                    return [
                        { id: '2.000_0_1', detected: true, detectedSongTime: 2.0, centsError: 0 },
                        { id: '6.000_1_2', detected: true, detectedSongTime: 6.0, centsError: 0 },
                    ];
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

    // Drive the captured intervals once (the detect tick drains the verdicts).
    for (const cb of intervalCallbacks) {
        // eslint-disable-next-line no-await-in-loop
        await cb();
        // eslint-disable-next-line no-await-in-loop
        await flushPendingAsync();
    }

    const stats = det.getStats();
    assert.equal(stats.hits, 2, 'both notes should count as hits');
    assert.ok(Array.isArray(stats.sectionStats) && stats.sectionStats.length > 0,
        'the engine path must produce per-section stats (it used to stay empty) (#81)');

    const intro = stats.sectionStats.find(s => s.name === 'Intro');
    const verse = stats.sectionStats.find(s => s.name === 'Verse');
    assert.ok(intro, 'the Intro section must be present');
    assert.ok(verse, 'the Verse section must be present');
    // Binned by chart time, NOT by the playhead (which is in Verse at t=7): the
    // t=2 note belongs to Intro even though the playhead has moved on.
    assert.equal(intro.hits, 1, 'the t=2 note must be binned into Intro, not the playhead\'s section');
    assert.equal(verse.hits, 1, 'the t=6 note must be binned into Verse');

    det.destroy();
    await flushPendingAsync();
});
