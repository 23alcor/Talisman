export function speakerLines(words) {
  const lines = [];
  for (const word of words || []) {
    const text = word.punctuated_word || word.word;
    if (!text) continue;
    const speaker = Number.isInteger(word.speaker) ? `Speaker ${word.speaker + 1}` : 'Unknown speaker';
    if (lines.at(-1)?.speaker === speaker) lines.at(-1).text += ` ${text}`;
    else lines.push({ speaker, text });
  }
  return lines.map(({ speaker, text }) => `${speaker}: ${text}`).join('\n');
}

export function finalTranscript(message) {
  if (message?.type !== 'Results' || !message.is_final) return '';
  const alternative = message.channel?.alternatives?.[0];
  if (!alternative?.transcript) return '';
  return speakerLines(alternative.words) || `Unknown speaker: ${alternative.transcript}`;
}
