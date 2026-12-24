// Stand-in for Clerk's API and script host, plus a TLS front for the dev relay. No real accounts.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const dir = process.env.RIG, LOG = process.env.FAPILOG ?? dir + '/fapi.log';
const log = (...a) => fs.appendFileSync(LOG, `${new Date().toISOString().slice(11, 23)} ${a.join(' ')}\n`);
const now = Date.now(), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = fs.readFileSync(dir + '/session.jwt', 'utf8').trim();
const CLIENT_TOKEN = 'client-token-1';
const email = { object: 'email_address', id: 'idn_1', email_address: 'user-1@example.test', verification: { status: 'verified', strategy: 'email_code' }, linked_to: [] };
const user = { object: 'user', id: 'user-1', first_name: 'Test', last_name: 'User', primary_email_address_id: 'idn_1', email_addresses: [email], phone_numbers: [], web3_wallets: [], external_accounts: [], passkeys: [], organization_memberships: [], enterprise_accounts: [], public_metadata: {}, unsafe_metadata: {}, image_url: '', has_image: false, created_at: now, updated_at: now };
const session = { object: 'session', id: 'sess_1', status: 'active', expire_at: now + 6e8, abandon_at: now + 2e9, last_active_at: now, last_active_organization_id: null, actor: null, user, public_user_data: { user_id: 'user-1', first_name: 'Test', last_name: 'User', image_url: '', identifier: email.email_address }, factor_verification_age: null, last_active_token: { object: 'token', jwt }, created_at: now, updated_at: now };
const client = { object: 'client', id: 'client_real1', sessions: [session], sign_in: null, sign_up: null, last_active_session_id: 'sess_1', cookie_expires_at: null, created_at: now, updated_at: now };
const environment = { object: 'environment', id: 'env_1', auth_config: { object: 'auth_config', id: 'aconf_1', single_session_mode: true, claimed_at: null }, display_config: { object: 'display_config', id: 'dc_1', instance_environment_type: 'production', application_name: 'Rig', branded: false, sign_in_url: 'https://accounts.t3rig.test/sign-in', home_url: 'https://accounts.t3rig.test', preferred_sign_in_strategy: 'otp', theme: {}, support_email: '' }, user_settings: { attributes: {}, social: {}, actions: {}, sign_in: {}, sign_up: { mode: 'public' }, password_settings: {}, saml: {}, username_settings: {} }, organization_settings: { enabled: false, domains: {} }, commerce_settings: { billing: { user: {}, organization: {} } }, maintenance_mode: false };
const opts = { key: fs.readFileSync(dir + '/tls.key'), cert: fs.readFileSync(dir + '/tls.crt') };
import net from 'node:net';
const srv = https.createServer(opts, async (req, res) => {
  const url = new URL(req.url, 'https://x'), host = req.headers.host ?? '';
  if (host.startsWith('relay.') || host.startsWith('host.')) {
    const up = http.request({ host: '127.0.0.1', port: host.startsWith('relay.') ? 9300 : Number(process.env.HOSTPORT), method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, (r) => { log(host.split('.')[0], req.method, url.pathname, r.statusCode); res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up); return;
  }
  const auth = req.headers.authorization, signedIn = auth === 'Bearer ' + CLIENT_TOKEN || (process.env.DRIVER === 'web.mjs' && !url.searchParams.has('_is_native'));
  const h = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET,POST,DELETE,PATCH,PUT', 'access-control-expose-headers': 'Authorization,x-country' };
  if (req.method === 'OPTIONS') { res.writeHead(204, h); return res.end(); }
  const major = /^(\/npm\/@clerk\/[^@/]+@)\d+(\/.*)$/.exec(url.pathname);
  if (major && !process.env.CACHED_SCRIPT) { log('redirect 307 no-store', url.pathname); res.writeHead(307, { ...h, location: `https://${host}${major[1]}9.9.9${major[2]}`, 'cache-control': 'private, max-age=0, no-store, no-cache, must-revalidate, post-check=0, pre-check=0' }); return res.end(); }
  if (url.pathname.startsWith('/npm/')) {
    const f = path.join(dir, 'npm', url.pathname.replace(/^\/npm\/(@clerk\/[^@/]+)@[^/]+\//, '$1/package/'));
    const ok = fs.existsSync(f); log('script', url.pathname.slice(-40), ok ? 200 : 404);
    res.writeHead(ok ? 200 : 404, { ...h, 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' }); return res.end(ok ? fs.readFileSync(f) : '');
  }
  if (/\/touch$/.test(url.pathname) && fs.existsSync(dir + '/failtouch')) { fs.rmSync(dir + '/failtouch'); log('touch refused 500'); res.writeHead(500, { ...h, 'content-type': 'application/json' }); return res.end('{"errors":[{"code":"rig","message":"rig"}]}'); }
  let body;
  if (url.pathname === '/v1/environment') body = environment;
  else if (url.pathname === '/v1/client') body = { response: signedIn ? client : { ...client, id: 'client_empty1', sessions: [], last_active_session_id: null }, client: null };
  else if (/\/tokens/.test(url.pathname)) body = { object: 'token', jwt };
  else if (/\/touch$/.test(url.pathname)) body = { response: session, client };
  else body = { response: null, client: signedIn ? client : null };
  log(req.method, url.pathname, signedIn ? 'signed-in' : 'NO TOKEN');
  res.writeHead(200, { ...h, 'content-type': 'application/json' }); res.end(JSON.stringify(body));
});
srv.on('upgrade', (req, sock, head) => { log('host WEBSOCKET'); const up = net.connect(Number(process.env.HOSTPORT), '127.0.0.1', () => { up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + req.rawHeaders.reduce((a, v, i) => a + (i % 2 ? `: ${v}\r\n` : v), '') + 'x-forwarded-proto: https\r\n\r\n'); up.write(head); sock.pipe(up).pipe(sock); }); up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy()); });
const socks = new Set(); srv.on('connection', (c) => { socks.add(c); c.on('close', () => socks.delete(c)); });
let up = false; const listen = () => { up = true; srv.listen(443, '127.0.0.1', () => log('listening')); }; srv.on('error', (e) => { log('error', e.code); up = false; });
setInterval(() => { const off = fs.existsSync(dir + '/refuse'); if (off && up) { up = false; srv.close(); for (const c of socks) c.destroy(); log('REFUSING'); } else if (!off && !up && !srv.listening) listen(); }, 100); listen();
