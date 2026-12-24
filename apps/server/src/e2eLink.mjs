// usage: node link.mjs <server origin> <admin token>
const [origin, token] = process.argv.slice(2); const R = process.env.RELAY_PUBLIC_URL;
import fs from 'node:fs'; const JWT = fs.readFileSync(process.env.RIG + '/session.jwt', 'utf8').trim(); const post = async (url, auth, body) => { const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); console.log(r.status, url.replace(R, 'relay'), r.ok ? '' : t.slice(0, 400)); if (!r.ok) process.exit(1); return JSON.parse(t); };
const on = { notificationsEnabled: true, liveActivitiesEnabled: true, managedTunnelsEnabled: true }; const u = new URL(origin);
const c = await post(`${R}/v1/client/environment-link-challenges`, JWT, on);
const proof = await post(`${origin}/api/connect/link-proof`, token, { challenge: c.challenge, relayIssuer: R, endpoint: { httpBaseUrl: `${origin}/`, wsBaseUrl: `${origin.replace('http', 'ws')}/`, providerKind: 'cloudflare_tunnel' }, origin: { localHttpHost: u.hostname, localHttpPort: Number(u.port) } });
const l = await post(`${R}/v1/client/environment-links`, JWT, { proof, ...on });
await post(`${origin}/api/connect/relay-config`, token, { relayUrl: R, relayIssuer: l.relayIssuer, cloudUserId: l.cloudUserId, environmentCredential: l.environmentCredential, cloudMintPublicKey: l.cloudMintPublicKey, endpointRuntime: l.endpointRuntime });
console.log(JSON.stringify(await post(`${origin}/api/connect/preferences`, token, { publishAgentActivity: true })));

console.log('ENDPOINT', JSON.stringify(l.endpoint ?? null));
