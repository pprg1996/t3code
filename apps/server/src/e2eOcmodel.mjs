import http from 'node:http';import fs from 'node:fs';
const D=process.env.E2E_DIR;const txt=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>p.text??'').join('\n'):'';
http.createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',async()=>{await new Promise(r=>setTimeout(r,400));
 if(q.method==='GET'){s.writeHead(200,{'content-type':'application/json'});return s.end('{"object":"list","data":[{"id":"a","object":"model"}]}')}
 const j=JSON.parse(b),m=j.messages??[],tools=j.tools??[];let call,say='Title';
 const lu=m.findLastIndex(x=>x.role==='user'&&/LOOP:\w+:/.test(txt(x.content))),nx=/LOOP:nx:(\w+)/.exec(txt(m[lu]?.content)),sh=tools.find(t=>/^(shell|bash)$/.test(t.function?.name));
 if(sh){if(!fs.existsSync(D+'/shelltool.json'))fs.writeFileSync(D+'/shelltool.json',JSON.stringify(sh,null,1));
  const t=[...m.filter(x=>x.role==='user').map(x=>txt(x.content)).join('\n').matchAll(/LOOP:(fg|bg):(\w+)/g)].at(-1);
  const again=t&&t[1]==='bg'&&m.some(x=>x.role==='tool')&&m.at(-1).role==='user';if(again)fs.appendFileSync(D+'/again.log',t[2]+' '+txt(m.at(-1).content).slice(0,160).replace(/\n/g,' ')+'\n');if(nx){if(!m.slice(lu+1).some(x=>x.role==='tool'))call=[sh.function.name,{command:`node ${D}/loop.mjs ${D}/loop-${nx[1]}`,description:'loop',background:true}];else say='Done.'}else if(t&&(again||!m.some(x=>x.role==='tool')))call=[sh.function.name,{command:`node ${D}/loop.mjs ${D}/loop-${t[2]}`,description:'loop',...(t[1]==='bg'?{background:true}:{})}];else say='Done.'}
 s.writeHead(200,{'content-type':'text/event-stream'});const send=o=>s.write('data: '+JSON.stringify({id:'c'+Date.now(),object:'chat.completion.chunk',created:1,model:j.model,...o})+'\n\n');
 send({choices:[{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,id:'call_'+Math.random().toString(36).slice(2),type:'function',function:{name:call[0],arguments:JSON.stringify(call[1])}}]}:{role:'assistant',content:say},finish_reason:null}]});
 send({choices:[{index:0,delta:{},finish_reason:call?'tool_calls':'stop'}],usage:{prompt_tokens:3000,completion_tokens:9,total_tokens:3009}});s.end('data: [DONE]\n\n')})}).listen(18080,'127.0.0.1');
