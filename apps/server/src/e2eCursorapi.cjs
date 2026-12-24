// stand-in for Cursor's backend, http/1.1, encoded with the SDK's own protobuf classes. node cursorapi.cjs <port> <log>
const http=require('http'),fs=require('fs');const r=require('./e2eSdkload.cjs');
const all={};for(const p of ['agent/v1/agent_service_pb.js','aiserver/v1/bidi_pb.js'])for(const v of Object.values(r('../proto/dist/generated/'+p)))if(v?.typeName&&v.fields)all[v.typeName]=v;
const S=all['agent.v1.AgentServerMessage'],C=all['agent.v1.AgentClientMessage'],Append=all['aiserver.v1.BidiAppendRequest'],Rid=all['aiserver.v1.BidiRequestId'];
const LOG=process.argv[3],log=o=>fs.appendFileSync(LOG,JSON.stringify(o)+'\n'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const env=(flag,buf)=>{const h=Buffer.alloc(5);h[0]=flag;h.writeUInt32BE(buf.length,1);return Buffer.concat([h,Buffer.from(buf)])};
const waits=new Map(),pend=new Map();const got=(id,m)=>{const w=waits.get(id);w?w(m):pend.set(id,[...(pend.get(id)??[]),m])};
const bad={editreal:{editToolCall:{args:{path:'src/b.ts',streamContent:'x'},result:{error:{path:'src/b.ts',error:'Could not write the file',modelVisibleError:'Could not write the file'}}}},edit:{editToolCall:{args:{path:'',streamContent:'x'},result:{error:{path:'',error:'Missing required parameter: path',modelVisibleError:'Missing required parameter: path'}}}},
 editblank:{editToolCall:{args:{path:'   ',streamContent:'x'},result:{error:{path:'   ',error:'Missing required parameter: path',modelVisibleError:'Missing required parameter: path'}}}},
 delete:{deleteToolCall:{args:{path:''},result:{error:{path:'',error:'Missing required parameter: path'}}}},
 image:{generateImageToolCall:{args:{description:'a red square',filePath:'   '},result:{error:{error:'Missing file path'}}}},
 imageempty:{generateImageToolCall:{args:{description:'a red square',filePath:''},result:{error:{error:'Missing file path'}}}},
 read:{readToolCall:{args:{path:''},result:{error:{errorMessage:'Missing required parameter: path'}}}}};
const good={editToolCall:{args:{path:'src/a.ts',streamContent:'export const a = 2;\n'},result:{success:{path:'src/a.ts',linesAdded:1,linesRemoved:1,diffString:'--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;\n',beforeFullFileContent:'export const a = 1;\n',afterFullFileContent:'export const a = 2;\n',message:'The file src/a.ts has been updated.'}}}};
http.createServer((q,s)=>{const ch=[];q.on('data',c=>ch.push(c));q.on('end',async()=>{const b=Buffer.concat(ch),u=q.url.split('?')[0];
 const json=o=>{s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify(o))};
 if(u==='/v1/me')return json({apiKeyName:'stand-in',createdAt:'2026-01-01T00:00:00Z'});
 if(u==='/v1/models')return json({items:[{id:'composer-2',displayName:'Composer 2'}]});
 if(u.endsWith('exchange_user_api_key'))return json({accessToken:'x.'+Buffer.from('{"exp":4102444800,"sub":"stand-in"}').toString('base64url')+'.x'});
 try{
 if(u.endsWith('/BidiAppend')){const a=Append.fromBinary(b);const m=C.fromBinary(a.dataBinary?.length?a.dataBinary:Buffer.from(a.data,'hex'));log({append:m.message.case,id:a.requestId?.requestId});got(a.requestId?.requestId,m);s.writeHead(200,{'content-type':'application/proto'});return s.end()}
 if(u.endsWith('/RunSSE')){const id=Rid.fromBinary(b.subarray(5,5+b.readUInt32BE(1))).requestId;s.writeHead(200,{'content-type':'application/connect+proto'});s.flushHeaders();
  const m=await new Promise(done=>{const f=x=>x.message.case==='runRequest'&&done(x);waits.set(id,f);(pend.get(id)??[]).forEach(f)});
  const text=JSON.stringify(m.toJson()),kind=[...text.matchAll(/FIRST\[(\w+)\]/g)].at(-1)?.[1]??'none';log({run:id,kind});
  const send=o=>s.write(env(0,S.fromJson(o).toBinary())),up=o=>send({interactionUpdate:o});
  const tool=async(n,t)=>{const k=Object.keys(t)[0],callId=`call_${n}_${Date.now()}`;up({toolCallStarted:{callId,modelCallId:'m1',toolCall:{[k]:{args:t[k].args}}}});await sleep(500);up({toolCallCompleted:{callId,modelCallId:'m1',toolCall:t}});await sleep(200)};
  const lk=text.match(/LOOP:(fg|bg\w?):(\w+)/g)?.at(-1)?.split(':');
  if(lk){const [,mode,key]=lk,command=`node ${process.env.E2E_DIR}/loop.mjs ${process.env.E2E_DIR}/loop-${key}`,callId='call_'+key;
   waits.set(id,x=>{const e=x.message.case==='execClientMessage'?x.message.value.message:x.message;log({key,client:x.message.case,inner:e.case,sub:e.value?.event?.case??e.value?.result?.case,raw:(()=>{try{return x.message.case==='clientHeartbeat'?undefined:x.toJsonString().slice(0,300)}catch(e){return 'x '+e.message}})()})});
   const args={command,workingDirectory:process.env.E2E_CWD,toolCallId:callId,timeout:120000};
   up({toolCallStarted:{callId,modelCallId:'m1',toolCall:{shellToolCall:{args}}}});
   send({execServerMessage:{id:1,execId:'e_'+key,...(mode==='fg'?{shellStreamArgs:args}:{shellStreamArgs:{...args,...({bg:{timeout:1000,timeoutBehavior:2},bga:{timeout:1000},bgb:{isBackground:true},bgc:{timeoutBehavior:2},bgd:{timeout:1000,timeoutBehavior:2,hardTimeout:600000}})[mode]}})}});
   s.on('close',()=>log({key,ev:'stream closed'}));log({key,ev:'sent',mode});
   {const t=setInterval(()=>{try{up({heartbeat:{}})}catch(e){log({hb:String(e)});clearInterval(t)}},500);s.on('close',()=>clearInterval(t));if(mode==='fg')return}
   await sleep(9000);up({textDelta:{text:'Started it in the background.'}});send({conversationCheckpointUpdate:{tokenDetails:{usedTokens:900,maxTokens:200000}}});up({turnEnded:{inputTokens:'900',outputTokens:'20'}});await sleep(100);s.end(env(2,Buffer.from('{}')));return}
  if(bad[kind])await tool('a',bad[kind]);await tool('b',good);
  up({textDelta:{text:`Changed src/a.ts after the first call (${kind}).`}});await sleep(100);
  send({conversationCheckpointUpdate:{tokenDetails:{usedTokens:900,maxTokens:200000}}});up({turnEnded:{inputTokens:'900',outputTokens:'20'}});await sleep(100);s.end(env(2,Buffer.from('{}')));return}
 log({other:u,type:q.headers['content-type']});
 if(String(q.headers['content-type']).includes('json'))return json({});
 if(String(q.headers['content-type']).includes('connect')){s.writeHead(200,{'content-type':'application/connect+proto'});return s.end(env(2,Buffer.from('{}')))}
 s.writeHead(200,{'content-type':'application/proto'});s.end();
 }catch(e){log({error:String(e.stack).slice(0,600),u});s.destroy()}
})}).listen(+process.argv[2],'127.0.0.1');
