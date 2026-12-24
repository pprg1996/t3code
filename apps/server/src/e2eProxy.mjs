// e2eProxy.mjs ...args: stands in for the opencode binary. `serve` runs the real server on port+3000 behind a proxy that can fail single calls
import http from 'node:http';import fs from 'node:fs';import {spawn} from 'node:child_process';
const [,,...args]=process.argv,bin=process.env.E2E_OC,D=process.env.E2E_DIR;
const pi=args.findIndex(a=>a.startsWith('--port='));
if(args[0]!=='serve'||pi<0){const c=spawn(bin,args,{stdio:'inherit'});c.on('exit',(x,s)=>process.exit(x??1));for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>c.kill(s));}
else{const P=+args[pi].slice(7),R=P>50000?P-3000:P+3000;args[pi]='--port='+R;const c=spawn(bin,args,{stdio:['inherit','pipe','inherit']});
 for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>c.kill(s));c.on('exit',x=>process.exit(x??1));
 let F={},events=new Set(),batch=[],auth;const TAG=process.env.E2E_TAG??'';const log=o=>fs.appendFileSync(D+'/proxy'+TAG+'.log',JSON.stringify({at:Date.now(),...o})+'\n');
 const ask=(q,body)=>new Promise((ok,no)=>{const h={...q.headers,host:'127.0.0.1:'+R};delete h['accept-encoding'];const r=http.request({port:R,host:'127.0.0.1',method:q.method,path:q.url,headers:h},ok);r.on('error',no);r.end(body);});
 const text=r=>new Promise(k=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>k(b))});
 const srv=http.createServer((q,s)=>{const ch=[];q.on('data',d=>ch.push(d));q.on('end',async()=>{const body=Buffer.concat(ch);try{
  if(q.url==='/__fault'){F=JSON.parse(body);log({fault:F});if(F.drop)for(const e of events)e.destroy();return s.end('ok');}
  if(q.url==='/__call'){const o=JSON.parse(body),r=await ask({method:o.method,url:o.path,headers:{authorization:auth,'content-type':'application/json'}},o.body?JSON.stringify(o.body):undefined);const t=await text(r);return s.end(JSON.stringify({status:r.statusCode,body:t.slice(0,4000)}));}
  auth=q.headers.authorization??auth;const path=q.url.split('?')[0];
  if(q.method!=='GET'||/active|message/.test(path))log({m:q.method,u:q.url.slice(0,200)});
  if(F.drop&&/event/.test(path)){log({refused:q.url});s.writeHead(503);return s.end();}
  if(F.hang&&path.includes(F.hang)&&/message$/.test(path)){log({hung:q.url});F.hang=undefined;return;}
  if(F.err&&path.includes(F.err)&&/message$/.test(path)){log({failed:q.url});s.writeHead(500);return s.end();}
  if(F.down&&/active$/.test(path)){log({outage:q.url});s.writeHead(500);return s.end();}
  if(F.slow&&path.includes(F.slow)&&/message$/.test(path)){const kid=F.slow;F.slow=undefined;const r=await ask(q,body),t=await text(r);log({slowed:kid});const e=Date.now()+13000;while(!fs.existsSync(D+'/gates/letgo')&&Date.now()<e)await new Promise(k=>setTimeout(k,20));s.writeHead(r.statusCode,{'content-type':'application/json'});return s.end(t);}
  if(F.race&&/active$/.test(path)){const i=batch.push(1);setTimeout(()=>{batch=[]},400);
   if(i===2){log({held:'second active check'});for(let k=0;k<600;k++){const t=await text(await ask(q));if(!t.includes(F.race)){log({answered:'second check, child idle'});s.writeHead(200,{'content-type':'application/json'});return s.end(t);}await new Promise(r=>setTimeout(r,20));}}}
  const r=await ask(q,body);s.writeHead(r.statusCode,r.headers);
  if(/event-stream/.test(r.headers['content-type']??'')){events.add(s);s.on('close',()=>{events.delete(s);r.destroy()});s.flushHeaders();
   r.on('data',d=>F.race?setTimeout(()=>s.write(d),900):s.write(d));r.on('end',()=>s.end());r.on('error',()=>s.destroy());}
  else r.pipe(s);
 }catch(e){log({err:String(e),u:q.url});s.destroy();}})});
 let up=false;c.stdout.on('data',async d=>{const t=String(d).replaceAll(String(R),String(P));if(!up){up=true;await new Promise(k=>srv.listen(P,'127.0.0.1',k));fs.writeFileSync(D+'/ocport'+TAG,String(P));}process.stdout.write(t);});
}
