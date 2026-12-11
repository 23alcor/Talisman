# Talisman Meetings for Even G2

An experimental Even Hub plugin. It streams G2 microphone audio to Deepgram for live English transcription and speaker diarization, displays recent text on the glasses, and keeps a transcript draft in the phone's local storage. Speaker numbers are only labels within a session: this does not identify or remember people by voice. Edit names in the transcript before downloading it.

## Build and run

1. From this directory, run `npm install` (or install `@evenrealities/even_hub_sdk@0.0.16`), then `npm run build`. The build uses the parent Talisman repo's `esbuild` dependency.
2. Use Even's CLI to package `app.json` and `dist/`, or use the Even Hub simulator. Sideload to your G2 using Even's developer workflow. See https://hub.evenrealities.com/docs/get-started/quickstart.
3. Supply a **short-lived Deepgram access token** for each session. Create it on a trusted server using your Deepgram API key as described at https://developers.deepgram.com/guides/fundamentals/token-based-authentication. Never put a long-lived API key in the plugin. Audio is streamed to Deepgram; this is not an offline transcriber.
4. Press Start, speak, then press Stop and wait for the final transcript. Edit speaker names if necessary and download it before starting a new meeting. The phone's local draft is retained on reload; it can be lost if app storage is cleared. Stopping or losing connection does not automatically send the transcript.
5. On your computer run `python3 g2-meetings/send.py /path/to/downloaded-transcript.txt`. It reads the Talisman token from `~/.config/talisman/mcp-token` or `TALISMAN_TOKEN`, and reports the server receipt and status. The transcript contents determine the capture ID, so retry the same file without editing to avoid duplicates. A receipt is not confirmation that processing finished or a vault note was saved; check Activity.

The capture endpoint stores the supplied transcript without the coding-hook's redaction, so review it before sending. This version does not produce live context-aware suggestions, remember speakers across sessions, or automatically send notes. Network drops can lose audio not yet transcribed. Hardware, real Deepgram credentials, and a deployed Talisman instance are required for an end-to-end test.
