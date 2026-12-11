import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalTranscript } from '../src/transcript.js';

test('formats final words by speaker and ignores interim results', () => {
  const message = { type: 'Results', is_final: true, channel: { alternatives: [{ transcript: 'Hello there. Yes.', words: [
    { word: 'hello', punctuated_word: 'Hello', speaker: 0 }, { word: 'there', punctuated_word: 'there.', speaker: 0 }, { word: 'yes', punctuated_word: 'Yes.', speaker: 1 }
  ] }] } };
  assert.equal(finalTranscript(message), 'Speaker 1: Hello there.\nSpeaker 2: Yes.');
  assert.equal(finalTranscript({ ...message, is_final: false }), '');
  assert.equal(finalTranscript({ type: 'Metadata' }), '');
  assert.equal(finalTranscript({ type: 'Results', is_final: true, channel: { alternatives: [{ transcript: 'Hello', words: [] }] } }), 'Unknown speaker: Hello');
});
