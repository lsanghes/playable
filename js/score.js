// Score loading — MusicXML (via OSMD) and MIDI (via @tonejs/midi)

import { noteNumberToFrequency, midiToNoteName } from './notemath.js';

export class ScoreManager {
  constructor() {
    this.osmd = null;
    this.parts = []; // [{ name, notes: [{ midi, frequency, name, measure, startBeat, duration }] }]
    this.measureCount = 0;
    this.scoreType = null; // 'musicxml' | 'midi'
  }

  async loadFile(file) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (['mid', 'midi'].includes(ext)) {
      const buf = await file.arrayBuffer();
      this._loadMIDI(buf);
    } else {
      // musicxml, xml, mxl
      if (ext === 'mxl') {
        await this._loadMXL(file);
      } else {
        const text = await file.text();
        await this._loadMusicXML(text);
      }
    }
  }

  async _loadMusicXML(xmlString) {
    this.scoreType = 'musicxml';
    const container = document.getElementById('score-container');
    this.osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(container, {
      autoResize: true,
      drawTitle: true,
      drawPartNames: true,
    });
    await this.osmd.load(xmlString);
    this.osmd.render();
    this._extractFromOSMD();
  }

  async _loadMXL(file) {
    this.scoreType = 'musicxml';
    const container = document.getElementById('score-container');
    this.osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(container, {
      autoResize: true,
      drawTitle: true,
      drawPartNames: true,
    });
    const buf = await file.arrayBuffer();
    await this.osmd.load(buf);
    this.osmd.render();
    this._extractFromOSMD();
  }

  _extractFromOSMD() {
    this.parts = [];
    const sheet = this.osmd.sheet;
    this.measureCount = sheet.SourceMeasures.length;

    for (let pIdx = 0; pIdx < sheet.Parts.length; pIdx++) {
      const part = sheet.Parts[pIdx];
      const partName = part.Name || `Part ${pIdx + 1}`;
      const notes = [];

      for (let mIdx = 0; mIdx < sheet.SourceMeasures.length; mIdx++) {
        const measure = sheet.SourceMeasures[mIdx];
        const staffEntries = measure.VerticalSourceStaffEntryContainers;

        for (const container of staffEntries) {
          const entry = container.StaffEntries[pIdx];
          if (!entry) continue;

          for (const voiceEntry of entry.VoiceEntries) {
            for (const note of voiceEntry.Notes) {
              if (note.isRest()) continue;
              const midi = note.halfTone + 12; // OSMD uses halfTone relative to C-1
              const frequency = noteNumberToFrequency(midi);
              const name = midiToNoteName(midi);
              const startBeat = note.getAbsoluteTimestamp().RealValue * 4; // convert to quarter beats
              const duration = note.Length.RealValue * 4;

              notes.push({
                midi,
                frequency,
                name,
                measure: mIdx + 1,
                startBeat,
                duration,
              });
            }
          }
        }
      }

      notes.sort((a, b) => a.startBeat - b.startBeat);
      this.parts.push({ name: partName, notes });
    }
  }

  _loadMIDI(arrayBuffer) {
    this.scoreType = 'midi';
    const midi = new Midi(arrayBuffer);
    this.parts = [];

    // Estimate measures from time signatures
    const tempos = midi.header.tempos;
    const bpm = tempos.length > 0 ? tempos[0].bpm : 120;
    const timeSigs = midi.header.timeSignatures;
    const beatsPerMeasure = timeSigs.length > 0
      ? timeSigs[0].timeSignature[0]
      : 4;

    let maxTime = 0;

    for (const track of midi.tracks) {
      if (track.notes.length === 0) continue;
      const partName = track.name || `Track ${this.parts.length + 1}`;
      const notes = [];

      for (const n of track.notes) {
        const startBeat = n.ticks / midi.header.ppq;
        const duration = n.durationTicks / midi.header.ppq;
        const measure = Math.floor(startBeat / beatsPerMeasure) + 1;
        const frequency = noteNumberToFrequency(n.midi);
        const name = midiToNoteName(n.midi);

        notes.push({
          midi: n.midi,
          frequency,
          name,
          measure,
          startBeat,
          duration,
        });

        maxTime = Math.max(maxTime, startBeat + duration);
      }

      notes.sort((a, b) => a.startBeat - b.startBeat);
      this.parts.push({ name: partName, notes });
    }

    this.measureCount = Math.ceil(maxTime / beatsPerMeasure);
  }

  getParts() {
    return this.parts.map((p) => p.name);
  }

  getNotesForPart(partIndex) {
    return this.parts[partIndex]?.notes || [];
  }

  getMeasureCount() {
    return this.measureCount;
  }

  getNotesInMeasure(partIndex, measureNumber) {
    const notes = this.getNotesForPart(partIndex);
    return notes.filter((n) => n.measure === measureNumber);
  }

  // Get the measure number at a click position on the rendered score
  getMeasureAtPosition(x, y) {
    if (!this.osmd || !this.osmd.graphic) return null;
    const measureList = this.osmd.graphic.MeasureList;
    if (!measureList) return null;

    for (let mIdx = 0; mIdx < measureList.length; mIdx++) {
      const measures = measureList[mIdx];
      for (const gMeasure of measures) {
        if (!gMeasure) continue;
        const pos = gMeasure.PositionAndShape;
        if (!pos) continue;
        const abs = pos.AbsolutePosition;
        const size = pos.Size;
        // OSMD uses units, we need to convert. The container's bounding rect gives us the scale
        if (
          x >= abs.x &&
          x <= abs.x + size.width &&
          y >= abs.y &&
          y <= abs.y + size.height
        ) {
          return mIdx + 1; // 1-indexed
        }
      }
    }
    return null;
  }
}
