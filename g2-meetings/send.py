#!/usr/bin/env python3
"""Send a downloaded meeting transcript to Talisman and report its receipt."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('transcript', type=Path)
    parser.add_argument('--url', default='https://talisman.alcoberlabs.workers.dev')
    args = parser.parse_args()
    url = urlsplit(args.url)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.path not in ('', '/') or url.query or url.fragment:
        parser.error('--url must be an HTTPS origin')
    token = os.environ.get('TALISMAN_TOKEN')
    if not token:
        try:
            token = (Path.home() / '.config/talisman/mcp-token').read_text().strip()
        except OSError:
            parser.error('set TALISMAN_TOKEN or configure ~/.config/talisman/mcp-token')
    try:
        text = args.transcript.read_text(encoding='utf-8').strip()
        if not text:
            parser.error('transcript is empty')
        capture_id = 'g2-' + hashlib.sha256(text.encode()).hexdigest()
        payload = json.dumps({'capture_id': capture_id, 'source': 'g2-meeting', 'transcript': text, 'final': True}).encode()
        req = Request(args.url.rstrip('/') + '/api/capture', data=payload, headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}, method='POST')
        with urlopen(req, timeout=30) as response:
            receipt = json.load(response)
        print(f"Received by Talisman: {receipt['capture_id']} · status: {receipt['status']}")
        if receipt.get('summarize_after'):
            print('Eligible for processing after:', receipt['summarize_after'])
        print('A receipt confirms intake, not that the vault note has been saved.')
    except (OSError, UnicodeError, HTTPError, URLError, ValueError, KeyError) as exc:
        print(f'Not confirmed received: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
