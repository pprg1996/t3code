// scripted OpenAI-compatible model: KICK:<q|p> makes the parent start a background subagent that asks; NUDGE makes the parent message it
import http from 'node:http';import fs from 'node:fs';
const txt=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>p.text??'').join('\n'):'';
const log=o=>fs.appendFileSync(process.env.E2E_DIR+'/model.jsonl',JSON.stringify({at:Date.now(),...o})+'\n');
http.createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',async()=>{
 if(q.method==='GET'){s.writeHead(200,{'content-type':'application/json'});return s.end('{"object":"list","data":[{"id":"a","object":"model"}]}')}
 let over=false;s.on('finish',()=>{over=true});s.on('close',()=>{if(!over)log({cutOff:/CHILD\w:(\w+)/.exec(b)?.[1]??'other'})});const j=JSON.parse(b),m=j.messages??[],tools=(j.tools??[]).map(t=>t.function?.name),iu=m.findLastIndex(x=>x.role==='user'),last=txt(m[iu]?.content),after=m.slice(iu+1).some(x=>x.role==='tool');
 let say='Title',call;
 if(tools.length){const t=/The user declined|<subagent |<background-result|kind=.subagent/.test(last)?undefined:[...last.matchAll(/(KICK|CHILDN|CHILDF|CHILDG|CHILDS|CHILDQ|CHILDP|NUDGE|AGAINP|AGAINQ):?(\w*)/g)].at(-1);say='Fine.';
  if(!fs.existsSync(process.env.E2E_DIR+'/tools.json'))fs.writeFileSync(process.env.E2E_DIR+'/tools.json',JSON.stringify(j.tools));
  const sub=tools.includes('subagent')?'subagent':'task';
  if(t&&!after){
   if(t[1]==='KICK')call=[sub,{agent:'general',subagent_type:'general',description:'Leftover child',prompt:t[2][0]==='n'?'CHILDN:g'+t[2].slice(1):t[2][0]==='f'?'CHILDF:'+t[2]:t[2][0]==='g'?'CHILDG:'+t[2]:t[2]==='s'?'CHILDS':t[2]==='p'?'CHILDP':'CHILDQ',background:true}];
   if(t[1]==='CHILDQ'||t[1]==='AGAINQ')call=['question',{questions:[{question:'Which color?',header:'Color',options:[{label:'Red',description:'red'},{label:'Blue',description:'blue'}]}]}];
   if(t[1]==='CHILDP'||t[1]==='AGAINP')call=[tools.includes('shell')?'shell':'bash',{command:'node --version',description:'touch a file'}];
   if(t[1]==='NUDGE'){const ids=[...b.matchAll(/ses_[A-Za-z0-9]+/g)].map(x=>x[0]);call=[sub,{agent:'general',subagent_type:'general',description:'Leftover child',prompt:'please carry on '+(t[2]||''),sessionID:ids.at(-1),session_id:ids.at(-1),task_id:ids.at(-1),background:true}];}
   if(t[1]==='CHILDN')call=[sub,{agent:'general',subagent_type:'general',description:'Nested child',prompt:'CHILDG:'+t[2],background:true}];
   if(t[1]==='CHILDF'){while(!fs.existsSync(process.env.E2E_DIR+'/gates/'+t[2]))await new Promise(r=>setTimeout(r,15));s.writeHead(400,{'content-type':'application/json'});return s.end('{"error":{"message":"scripted failure","type":"invalid_request_error"}}');}
   if(t[1]==='CHILDG'){while(!fs.existsSync(process.env.E2E_DIR+'/gates/'+t[2]))await new Promise(r=>setTimeout(r,15));say='Gated child done';}
   if(t[1]==='CHILDS'){await new Promise(r=>setTimeout(r,32000));say='Slow child done';}
  } else if(t&&after)say='Done with '+t[1];
 }
 let D={min:0,max:0};try{D=JSON.parse(fs.readFileSync(process.env.E2E_DIR+'/delay.json','utf8'))}catch{};const rep=/^[^]*<(?:background-result|subagent)[^>]*sessionID="(ses_\w+)"/.exec(last)?.[1];if(rep&&!after&&fs.existsSync(process.env.E2E_DIR+'/forced')){const e=Date.now()+12000;while(!fs.existsSync(process.env.E2E_DIR+'/gates/wake-'+rep)&&Date.now()<e)await new Promise(r=>setTimeout(r,5));}
 else if(tools.length)await new Promise(r=>setTimeout(r,D.min+Math.random()*(D.max-D.min)));
 const nx=/please carry on (g\w+)/.exec(last)?.[1];if(tools.length&&nx&&!after){const e=Date.now()+(nx==='gsecond'?60000:6000);while(!fs.existsSync(process.env.E2E_DIR+'/gates/'+nx)&&Date.now()<e)await new Promise(r=>setTimeout(r,5));}
 log({last:last.slice(-160),after,call:call?.[0],args:call?.[1],toolResult:after?txt(m.at(-1).content).slice(0,300):undefined});
 s.writeHead(200,{'content-type':'text/event-stream'});const send=o=>s.write('data: '+JSON.stringify({id:'c'+Date.now(),object:'chat.completion.chunk',created:1,model:j.model,...o})+'\n\n');
 send({choices:[{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,id:'call_'+Math.random().toString(36).slice(2),type:'function',function:{name:call[0],arguments:JSON.stringify(call[1])}}]}:{role:'assistant',content:say},finish_reason:null}]});
 send({choices:[{index:0,delta:{},finish_reason:call?'tool_calls':'stop'}],usage:{prompt_tokens:3000,completion_tokens:9,total_tokens:3009}});s.end('data: [DONE]\n\n');
})}).listen(18080,'127.0.0.1');
