import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedPath, headersForUpstream } from '../tailscale/viewer-proxy.mjs';

test('private front end only forwards the viewer and its sign-in/review routes',()=>{
  assert.equal(allowedPath('/viewer','GET'),true);
  assert.equal(allowedPath('/favicon.png','GET'),true);
  assert.equal(allowedPath('/favicon.png','POST'),false);
  assert.equal(allowedPath('/viewer/api/review','POST'),true);
  assert.equal(allowedPath('/api/capture','POST'),false);
  assert.equal(allowedPath('/mcp','GET'),false);
  assert.equal(allowedPath('/viewer/api/note','POST'),false);
});

test('same-origin browser headers are adapted while foreign origins are preserved',()=>{
  const origin='https://skull-fort.tail77d7cd.ts.net:8443';
  const result=headersForUpstream({origin,referer:origin+'/viewer','tailscale-user-login':'private','cookie':'session=x'});
  assert.equal(result.origin,'https://talisman.alcoberlabs.workers.dev');
  assert.equal(result.referer,'https://talisman.alcoberlabs.workers.dev/viewer');
  assert.equal(result['tailscale-user-login'],undefined);
  assert.equal(result.cookie,'session=x');
  assert.equal(headersForUpstream({origin:'https://other.invalid'}).origin,'https://other.invalid');
});
