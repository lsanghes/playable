// Main controller — wires everything together

import {
  frequencyToNoteNumber,
  noteNumberToFrequency,
  noteNumberToName,
  nearestNoteNumber,
  centsDifference,
} from './notemath.js';
import { PitchDetector } from './pitch.js';
import { ReferenceToneEngine } from './audio.js';
import { ScoreManager } from './score.js';

const state = {
  audioContext: null,
  pitchDetector: null,
  referenceTone: null,
  scoreManager: new ScoreManager(),
  currentPartIndex: 0,
  currentMeasure: 1,
  currentNoteIndex: 0,
  isListening: false,
  mode: 'simultaneous',
  scoreLoaded: false,
  activeNotes: [], // notes for the selected part
  inTuneSince: 0,  // timestamp when player was first in-tune on current note
};

// DOM elements
const els = {};

function initDOM() {
  els.fileInput = document.getElementById('file-input');
  els.loadBtn = document.getElementById('load-btn');
  els.partSelect = document.getElementById('part-select');
  els.modeSelect = document.getElementById('mode-select');
  els.startBtn = document.getElementById('start-btn');
  els.detectedNote = document.getElementById('detected-note');
  els.detectedFreq = document.getElementById('detected-freq');
  els.targetNote = document.getElementById('target-note');
  els.centsValue = document.getElementById('cents-value');
  els.centsIndicator = document.getElementById('cents-indicator');
  els.centsMeter = document.getElementById('cents-meter');
  els.measureInfo = document.getElementById('measure-info');
  els.scoreContainer = document.getElementById('score-container');
  els.prevNote = document.getElementById('prev-note');
  els.nextNote = document.getElementById('next-note');
  els.prevMeasure = document.getElementById('prev-measure');
  els.nextMeasure = document.getElementById('next-measure');
  els.midiNoteList = document.getElementById('midi-note-list');
  els.confidenceBar = document.getElementById('confidence-bar');
}

function ensureAudioContext() {
  if (!state.audioContext) {
    state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (state.audioContext.state === 'suspended') {
    state.audioContext.resume();
  }
  return state.audioContext;
}

// File loading
async function handleFileLoad() {
  const file = els.fileInput.files[0];
  if (!file) return;

  els.scoreContainer.innerHTML = '<p>Loading score...</p>';
  els.midiNoteList.innerHTML = '';

  try {
    await state.scoreManager.loadFile(file);
    state.scoreLoaded = true;

    // Populate part selector
    const parts = state.scoreManager.getParts();
    els.partSelect.innerHTML = '';
    parts.forEach((name, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      opt.textContent = name;
      els.partSelect.appendChild(opt);
    });
    els.partSelect.disabled = false;

    selectPart(0);

    // For MIDI files, show a note list since there's no rendered score
    if (state.scoreManager.scoreType === 'midi') {
      els.scoreContainer.innerHTML = '<p class="info">MIDI file loaded — note list shown below.</p>';
      renderMidiNoteList();
    }
  } catch (err) {
    els.scoreContainer.innerHTML = `<p class="error">Error loading score: ${err.message}</p>`;
    console.error(err);
  }
}

function renderMidiNoteList() {
  const notes = state.activeNotes;
  if (notes.length === 0) {
    els.midiNoteList.innerHTML = '<p>No notes found in this part.</p>';
    return;
  }

  let currentMeasure = 0;
  let html = '';
  for (const note of notes) {
    if (note.measure !== currentMeasure) {
      if (currentMeasure !== 0) html += '</div>';
      currentMeasure = note.measure;
      html += `<div class="midi-measure" data-measure="${currentMeasure}">`;
      html += `<span class="midi-measure-num">M${currentMeasure}</span> `;
    }
    html += `<span class="midi-note-item">${note.name}</span> `;
  }
  html += '</div>';
  els.midiNoteList.innerHTML = html;

  // Click handler for measures
  els.midiNoteList.querySelectorAll('.midi-measure').forEach((el) => {
    el.addEventListener('click', () => {
      const m = parseInt(el.dataset.measure);
      jumpToMeasure(m);
    });
  });
}

function selectPart(partIndex) {
  state.currentPartIndex = partIndex;
  state.activeNotes = state.scoreManager.getNotesForPart(partIndex);
  state.currentNoteIndex = 0;
  state.currentMeasure = 1;
  updateTargetDisplay();
}

function jumpToMeasure(measure) {
  state.currentMeasure = measure;
  // Find first note in this measure
  const idx = state.activeNotes.findIndex((n) => n.measure === measure);
  if (idx >= 0) {
    state.currentNoteIndex = idx;
  }
  updateTargetDisplay();
  updateMidiHighlight();

  // In drone mode, start droning the target note
  if (state.mode === 'drone' && state.referenceTone) {
    const note = state.activeNotes[state.currentNoteIndex];
    if (note) {
      state.referenceTone.startDrone(note.frequency);
    }
  }
}

function advanceNote(delta) {
  const newIdx = state.currentNoteIndex + delta;
  if (newIdx >= 0 && newIdx < state.activeNotes.length) {
    state.currentNoteIndex = newIdx;
    state.currentMeasure = state.activeNotes[newIdx].measure;
    state.inTuneSince = 0;
    updateTargetDisplay();
    updateMidiHighlight();

    if (state.referenceTone) {
      const note = state.activeNotes[newIdx];
      if (state.mode === 'drone') {
        state.referenceTone.startDrone(note.frequency);
      } else if (state.mode === 'simultaneous' && state.referenceTone.activeOsc) {
        state.referenceTone.setTargetNote(note.frequency);
      }
    }
  }
}

function updateTargetDisplay() {
  const note = state.activeNotes[state.currentNoteIndex];
  if (note) {
    els.targetNote.textContent = note.name;
    els.measureInfo.textContent = `Measure ${note.measure} — Note ${state.currentNoteIndex + 1}/${state.activeNotes.length}`;
  } else {
    els.targetNote.textContent = '-';
    els.measureInfo.textContent = state.scoreLoaded ? 'No notes' : 'Load a score to begin';
  }
}

function updateMidiHighlight() {
  if (state.scoreManager.scoreType !== 'midi') return;
  els.midiNoteList.querySelectorAll('.midi-measure').forEach((el) => {
    el.classList.toggle('active-measure', parseInt(el.dataset.measure) === state.currentMeasure);
  });
}

// Score click handling for OSMD
function handleScoreClick(event) {
  if (!state.scoreManager.osmd || !state.scoreManager.osmd.graphic) return;

  const container = els.scoreContainer;
  const rect = container.getBoundingClientRect();
  const scrollLeft = container.scrollLeft;
  const scrollTop = container.scrollTop;

  // Convert pixel position to OSMD units
  const pixelX = event.clientX - rect.left + scrollLeft;
  const pixelY = event.clientY - rect.top + scrollTop;

  // OSMD uses 10px per unit by default
  const unitX = pixelX / 10;
  const unitY = pixelY / 10;

  const measure = state.scoreManager.getMeasureAtPosition(unitX, unitY);
  if (measure) {
    jumpToMeasure(measure);
  }
}

// Mic toggle
async function toggleListening() {
  if (state.isListening) {
    stopListening();
  } else {
    await startListening();
  }
}

async function startListening() {
  const ctx = ensureAudioContext();

  if (!state.pitchDetector) {
    state.pitchDetector = new PitchDetector(ctx);
  }
  if (!state.referenceTone) {
    state.referenceTone = new ReferenceToneEngine(ctx);
    state.referenceTone.setMode(state.mode);
  }

  try {
    await state.pitchDetector.start();
    state.isListening = true;
    els.startBtn.textContent = 'Stop';
    els.startBtn.classList.add('active');

    // Start reference tone if in the right mode
    const note = state.activeNotes[state.currentNoteIndex];
    if (note) {
      state.referenceTone.setTargetNote(note.frequency);
      if (state.mode === 'drone') {
        state.referenceTone.startDrone(note.frequency);
      }
    }

    requestAnimationFrame(mainLoop);
  } catch (err) {
    alert('Could not access microphone: ' + err.message);
  }
}

function stopListening() {
  state.isListening = false;
  if (state.pitchDetector) state.pitchDetector.stop();
  if (state.referenceTone) state.referenceTone.stopAll();
  els.startBtn.textContent = 'Start';
  els.startBtn.classList.remove('active');
  els.detectedNote.textContent = '-';
  els.detectedFreq.textContent = '';
  els.centsValue.textContent = '';
  els.centsIndicator.style.left = '50%';
  els.centsMeter.className = 'cents-meter';
  els.confidenceBar.style.width = '0%';
}

// Main loop
function mainLoop() {
  if (!state.isListening) return;

  const result = state.pitchDetector.detect();

  if (result && result.confidence > 0.85) {
    const { frequency, confidence } = result;
    const nearestMidi = nearestNoteNumber(frequency);
    const noteName = noteNumberToName(nearestMidi);
    const nearestFreq = noteNumberToFrequency(nearestMidi);
    const cents = centsDifference(frequency, nearestFreq);

    // Update detected display
    els.detectedNote.textContent = noteName;
    els.detectedFreq.textContent = `${frequency.toFixed(1)} Hz`;
    els.centsValue.textContent = `${cents >= 0 ? '+' : ''}${cents.toFixed(1)}¢`;
    els.confidenceBar.style.width = `${(confidence * 100).toFixed(0)}%`;

    // Cents meter: map -50..+50 to 0%..100%
    const pct = Math.max(0, Math.min(100, (cents + 50) * (100 / 100)));
    els.centsIndicator.style.left = `${pct}%`;

    // Color coding
    const absCents = Math.abs(cents);
    if (absCents < 5) {
      els.centsMeter.className = 'cents-meter in-tune';
    } else if (absCents < 15) {
      els.centsMeter.className = 'cents-meter close';
    } else {
      els.centsMeter.className = 'cents-meter out-of-tune';
    }

    // Reference tone logic
    const targetNote = state.activeNotes[state.currentNoteIndex];
    if (targetNote && state.referenceTone) {
      const targetCents = centsDifference(frequency, targetNote.frequency);

      if (state.mode === 'simultaneous') {
        if (!state.referenceTone.activeOsc) {
          state.referenceTone.setTargetNote(targetNote.frequency);
          state.referenceTone.startSimultaneous();
        }
      } else if (state.mode === 'ping') {
        if (Math.abs(targetCents) < 50) {
          state.referenceTone.triggerPing(targetNote.frequency);
        }
      }
      // drone mode runs independently

      // Auto-advance: if within 15 cents for 800ms, move to next note
      if (Math.abs(targetCents) < 15) {
        if (state.inTuneSince === 0) {
          state.inTuneSince = performance.now();
        } else if (performance.now() - state.inTuneSince > 800) {
          state.inTuneSince = 0;
          advanceNote(1);
        }
      } else {
        state.inTuneSince = 0;
      }
    } else if (!targetNote && state.referenceTone) {
      // Free play mode — no score loaded
      if (state.mode === 'simultaneous') {
        state.referenceTone.setTargetNote(nearestFreq);
        if (!state.referenceTone.activeOsc) {
          state.referenceTone.startSimultaneous();
        } else {
          state.referenceTone.activeOsc.frequency.setValueAtTime(
            nearestFreq, state.audioContext.currentTime
          );
        }
      } else if (state.mode === 'ping') {
        state.referenceTone.triggerPing(nearestFreq);
      } else if (state.mode === 'drone') {
        // In free play drone, drone the nearest note
        if (!state.referenceTone.activeOsc ||
            Math.abs(centsDifference(frequency, state.referenceTone.targetFreq)) > 50) {
          state.referenceTone.startDrone(nearestFreq);
        }
      }
    }
  } else {
    // No pitch detected
    els.confidenceBar.style.width = '0%';
    if (state.mode === 'simultaneous' && state.referenceTone && state.referenceTone.activeOsc) {
      // Keep the simultaneous tone going briefly so it doesn't stutter
    }
  }

  requestAnimationFrame(mainLoop);
}

// Event listeners
function init() {
  initDOM();

  els.loadBtn.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', handleFileLoad);

  els.partSelect.addEventListener('change', (e) => {
    selectPart(parseInt(e.target.value));
    if (state.scoreManager.scoreType === 'midi') renderMidiNoteList();
  });

  els.modeSelect.addEventListener('change', (e) => {
    state.mode = e.target.value;
    if (state.referenceTone) {
      state.referenceTone.setMode(state.mode);
      // Restart appropriate mode
      const note = state.activeNotes[state.currentNoteIndex];
      if (note && state.isListening) {
        state.referenceTone.setTargetNote(note.frequency);
        if (state.mode === 'drone') {
          state.referenceTone.startDrone(note.frequency);
        }
      }
    }
  });

  els.startBtn.addEventListener('click', toggleListening);

  els.prevNote.addEventListener('click', () => advanceNote(-1));
  els.nextNote.addEventListener('click', () => advanceNote(1));
  els.prevMeasure.addEventListener('click', () => {
    const m = Math.max(1, state.currentMeasure - 1);
    jumpToMeasure(m);
  });
  els.nextMeasure.addEventListener('click', () => {
    const m = Math.min(state.scoreManager.getMeasureCount(), state.currentMeasure + 1);
    jumpToMeasure(m);
  });

  els.scoreContainer.addEventListener('click', handleScoreClick);

  updateTargetDisplay();

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') advanceNote(1);
    else if (e.key === 'ArrowLeft') advanceNote(-1);
    else if (e.key === ' ') {
      e.preventDefault();
      toggleListening();
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
