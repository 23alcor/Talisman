import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';

const upstream = new URL('https://talisman.alcoberlabs.workers.dev');
const publicOrigin = 'https://skull-fort.tail77d7cd.ts.net:8443';

export function allowedPath(pathname, method) {
  if (method === 'GET' && (pathname === '/' || pathname === '/login' || pathname === '/health' || pathname === '/favicon.png' || pathname === '/viewer' || pathname === '/viewer/graph-lib.js' || ['/viewer/api/graph','/viewer/api/note','/viewer/api/activity'].includes(pathname))) return true;
  return method === 'POST' && ['/login','/logout','/viewer/api/review'].includes(pathname);
}

export function headersForUpstream(headers) {
  const out={...headers,host:upstream.host};
  delete out['tailscale-user-login']; delete out['tailscale-user-name']; delete out['tailscale-user-profile-pic'];
  if (out.origin === publicOrigin) out.origin=upstream.origin;
  if (out.referer?.startsWith(publicOrigin+'/')) out.referer=upstream.origin+out.referer.slice(publicOrigin.length);
  return out;
}

export function createServer() {
  return http.createServer((req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    if (!allowedPath(url.pathname,req.method)) { res.writeHead(404,{'cache-control':'no-store'});res.end('Not found');return; }
    if (req.method==='POST' && req.headers.origin && req.headers.origin!==publicOrigin) { res.writeHead(403,{'cache-control':'no-store'});res.end('Forbidden');return; }
    const remote=https.request(new URL(url.pathname+url.search,upstream),{method:req.method,headers:headersForUpstream(req.headers),timeout:30000},response=>{
      const headers={...response.headers};
      if(headers.location?.startsWith(upstream.origin+'/')) headers.location=publicOrigin+headers.location.slice(upstream.origin.length);
      res.writeHead(response.statusCode,headers);response.pipe(res);
    });
    remote.on('timeout',()=>remote.destroy(new Error('Upstream timeout')));
    remote.on('error',()=>{if(!res.headersSent)res.writeHead(502,{'content-type':'text/plain','cache-control':'no-store'});res.end('Talisman is unavailable.');});
    req.pipe(remote);
  });
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) createServer().listen(18780,'127.0.0.1',()=>console.log('Talisman viewer proxy listening on loopback'));
