import { waitForEvenAppBridge, TextContainerProperty, CreateStartUpPageContainer, TextContainerUpgrade } from '@evenrealities/even_hub_sdk';
import { finalTranscript } from './transcript.js';

const $ = id => document.getElementById(id);
const transcript = $('transcript');
const key = 'talisman-meeting-draft-v1';
transcript.value = localStorage.getItem(key) || '';
transcript.addEventListener('input', () => localStorage.setItem(key, transcript.value));
let bridge, socket, active = false, closing = false, renderTimer;
const status = text => { $('status').textContent = text; };
function renderGlasses(text) {
  if (!bridge) return;
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 1, containerName: 'transcript', content: text.slice(-240) })).catch(() => {}), 250);
}
async function shutdown(message) {
  if (!active && !socket) return;
  active = false;
  if (bridge) await bridge.audioControl(false).catch(() => {});
  if (socket && socket.readyState === WebSocket.OPEN) {
    closing = true;
    socket.send(JSON.stringify({ type: 'CloseStream' }));
    setTimeout(() => { if (socket?.readyState === WebSocket.OPEN) socket.close(); }, 5000);
  } else if (socket) socket.close();
  $('start').disabled = Boolean(socket); $('stop').disabled = true; $('new').disabled = Boolean(socket);
  status(message);
}
$('start').onclick = async () => {
  if (active || socket) return;
  const token = $('token').value.trim();
  if (!token) return status('Enter a short-lived Deepgram access token first.');
  try {
    $('start').disabled = true; $('new').disabled = true;
    status('Connecting to the glasses and transcription service…');
    if (!bridge) {
      bridge = await waitForEvenAppBridge();
      const text = new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 576, height: 288, borderWidth: 0, paddingLength: 4, containerID: 1, containerName: 'transcript', content: 'Talisman Meetings ready', isEventCapture: 1 });
      const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [text] }));
      if (result !== 0) { bridge = null; throw new Error(`Could not open the glasses display (${result}).`); }
      bridge.onEvenHubEvent(event => { if (active && event.audioEvent?.audioPcm && socket?.readyState === WebSocket.OPEN) socket.send(event.audioEvent.audioPcm); });
    }
    const url = 'wss://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=16000&channels=1&diarize_model=latest&punctuate=true&interim_results=true';
    socket = new WebSocket(url, ['bearer', token]);
    socket.onopen = async () => {
      try {
        if (!(await bridge.audioControl(true))) throw new Error('The glasses microphone did not start.');
        active = true; $('stop').disabled = false; status('Listening. Audio is sent to Deepgram.'); renderGlasses('Listening…');
      } catch (error) { await shutdown(error.message); }
    };
    socket.onmessage = event => {
      try {
        const data = JSON.parse(event.data), line = finalTranscript(data);
        if (line) { transcript.value += (transcript.value.trim() ? '\n' : '') + line; localStorage.setItem(key, transcript.value); renderGlasses(line); }
        else if (data.type === 'Results') renderGlasses(data.channel?.alternatives?.[0]?.transcript || 'Listening…');
      } catch { status('Could not read a transcription response.'); }
    };
    socket.onerror = () => status('Transcription connection failed. Check your token and network.');
    socket.onclose = () => { socket = null; if (active) shutdown('Connection lost; the transcript is saved on this phone.'); else if (closing) { closing = false; $('start').disabled = false; $('new').disabled = false; status('Stopped. Transcript saved on this phone.'); } else { $('start').disabled = false; $('new').disabled = false; status('Connection closed. Check the token and network.'); } };
  } catch (error) { $('start').disabled = false; $('new').disabled = false; status(error.message || 'Could not start.'); }
};
$('stop').onclick = () => shutdown('Finishing the transcript…');
$('new').onclick = () => { if (confirm('Start a new meeting? Download the current transcript first.')) { transcript.value = ''; localStorage.removeItem(key); status('Ready for a new meeting.'); } };
$('download').onclick = () => { const blob = new Blob([transcript.value], { type: 'text/plain;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `talisman-meeting-${new Date().toISOString().slice(0, 10)}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
window.addEventListener('beforeunload', () => { if (active) bridge?.audioControl(false); socket?.close(); });
