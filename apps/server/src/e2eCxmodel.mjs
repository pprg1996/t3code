// Fake Responses API. RUN <cmd> | SPAWN <name> [WAIT] <child text> | FOLLOW <name> <child text>
import http from 'node:http'; import fs from 'node:fs'; let n = 0; const log = (o) => fs.appendFileSync(process.env.E2E_DIR+'/cx-reqs.jsonl', JSON.stringify(o) + '\n');
const textOf = (i) => typeof i.content === 'string' ? i.content : (i.content ?? []).map((c) => c.text ?? c.encrypted_content ?? '').join('\n');
const CMD = /(?:^|\n)\s*(RUN|SPAWN|FOLLOW) (.+)/;
http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c).on('end', () => {
  if (!req.url.endsWith('/responses')) { res.writeHead(200, {'content-type': 'application/json'}); return res.end('{"data":[],"models":[]}'); }
  fs.writeFileSync(process.env.E2E_DIR+'/cx-lastreq.json', b); const input = JSON.parse(b).input ?? [];
  // the newest instruction is the last non-output item carrying a command, or a plain user message after it
  const isMsg = (i) => i.type === 'agent_message' || i.role === 'user' || (i.role === 'assistant' && /to=\/root\//.test(textOf(i)));
  const last = input.findLastIndex((i) => isMsg(i) && !/<environment_context>|subagent_notification/.test(textOf(i))); const text = last < 0 ? '' : textOf(input[last]);
  const m = CMD.exec(text) ?? /()(RUN) (.+)/.exec(text)?.slice(1); const verb = m?.[0] && CMD.exec(text) ? m[1] : m?.[1]; const arg = m?.[2] ?? '';
  const outs = input.slice(last + 1).filter((i) => /_output$/.test(i.type ?? '')); const id = `r${++n}`; const k = Date.now().toString(36) + n;
  const call = (name, args) => ({type: 'function_call', id: `fc${k}`, call_id: `call${k}`, namespace: 'collaboration', name, arguments: JSON.stringify(args)});
  const say = (t) => ({type: 'message', id: `m${k}`, role: 'assistant', content: [{type: 'output_text', text: t}]});
  const lastOut = outs.length ? `Tool said: ${JSON.stringify(outs.at(-1).output).slice(0, 300)}` : ''; let item; let hold = 0;
  if (/Type: FINAL_ANSWER/.test(text)) item = say(`Subagent answered: ${/Payload:\n([\s\S]*)/.exec(text)?.[1].slice(0, 400)}`);
  else if (verb === 'RUN') { const steps = arg.split(' THEN ').map((c) => { const h = /^HOLD(\d+) (.+)$/.exec(c); return h ? h[2] : c; }); const h = /^HOLD(\d+) /.exec(arg.split(' THEN ')[outs.length] ?? ''); hold = h ? +h[1] * 1000 : 0; item = outs.length < steps.length ? {type: 'custom_tool_call', id: `ctc${k}`, call_id: `call${k}`, name: 'exec', input: `// @exec: {"yield_time_ms": 60000}\ntext(JSON.stringify(await tools.exec_command({cmd: ${JSON.stringify(steps[outs.length].replace(/^RUN /, ''))}, yield_time_ms: ${/_bg_/.test(arg)?1000:30000}})))`} : say(outs.map((o) => `Tool said: ${JSON.stringify(o.output).slice(0, 300)}`).join(' ++ ')); }
  else if (verb === 'SPAWN') { const s = /^(\S+) (WAIT )?(.+)$/.exec(arg); item = !outs.length ? call('spawn_agent', {task_name: s[1], message: s[3]}) : s[2] && outs.length < 2 ? call('wait_agent', {timeout_ms: 60000}) : say(`Subagent ${s[1]} started. ${lastOut}`); }
  else if (verb === 'FOLLOW') { const s = /^(\S+) (WAIT )?(.+)$/.exec(arg); item = !outs.length ? call('followup_task', {target: s[1], message: s[3]}) : s[2] && outs.length < 2 ? call('wait_agent', {timeout_ms: 60000}) : say(`Subagent ${s[1]} told. ${lastOut}`); }
  else item = say(`Hello. This conversation has ${input.filter((i) => i.role === 'user').length} user messages.`);
  log({t: new Date().toISOString().slice(11, 23), n, sub: req.headers['x-openai-subagent'] ?? '', verb, arg, outs: outs.length, tail: input.slice(-3).map((i) => `${i.type}/${i.role ?? ''}/${i.author ?? ''}: ${(textOf(i) || JSON.stringify(i.output ?? i)).slice(0, 220)}`), item: JSON.stringify(item).slice(0, 200)});
  setTimeout(() => { res.writeHead(200, {'content-type': 'text/event-stream'});
  for (const e of [{type: 'response.created', response: {id}}, {type: 'response.output_item.done', output_index: 0, item}, {type: 'response.completed', response: {id, usage: {input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2}}}]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end(); }, hold); }); }).listen(18082, '127.0.0.1');
