import {publicationJobs,reconcile,Clarification} from './modules/reconciliation.mjs'
import {authorize,Denied} from './modules/authorization.mjs'
import {executor} from './modules/executor.mjs'
import {openHistory,feed,recover} from './modules/history.mjs'
import {meetings} from './meetings.mjs'
import http from 'node:http'
import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT||4388),host='127.0.0.1:'+port, repo=process.env.HQ_REPO, publish=!!repo&&process.env.HQ_PUBLISH==='yes', mode=process.env.HQ_TEAM==='yes'&&!repo?'Local team':repo?(publish?'GitHub':'Codex'):'Rehearsal'
fs.mkdirSync('.runs',{recursive:true})
const store=await openHistory(JSON.stringify([mode,repo]),process.env.HQ_HISTORY==='postgres')
const previous=await recover(store)
let s=previous?.state??{status:'Ready',log:[],jobs:[],seats:Array(8).fill('Standby')}
const events=feed(store,{...s,mode,repo})
if(repo&&(!/^[\w.-]+\/[\w.-]+$/.test(repo)||s.repo&&s.repo!==repo))throw Error('Use owner/name and a separate installation per repository')
let control,busy=false
async function emit(){
 try { await events.emit(String(s.start??0),{...s,mode,repo}) }
 catch(error){control?.abort();throw error}
}
function say(i,msg,state){s.seats[i]=state;s.log.push({i,msg,t:Date.now()});return emit()}
async function gate(){while(s.status==='Paused'){control.signal.throwIfAborted();await new Promise(r=>setTimeout(r,200))}control.signal.throwIfAborted()}
const lines=[
[0,'Let’s build the uptime monitor. Users need to add a URL and see its latest status.','Refining scope'],
[1,'Three slices can run in parallel. Use a shared status contract with up, down and pending states.','Designing API'],
[2,'I’ll take the dashboard. @James can you include latency in milliseconds?','Building dashboard'],
[3,'Yes, latencyMs will be nullable when a probe times out.','Writing endpoints'],
[4,'I’ll handle scheduled probes and prevent overlapping runs.','Building worker'],
[5,'@Alex I’ll cover empty, pending and offline states.','Planning UI tests'],
[6,'I’m checking invalid URLs and timeout responses against the contract.','Testing API'],
[7,'I’ll simulate a slow response across two polling intervals.','Testing worker'],
[0,'Timeouts should display “Unavailable”. Zero would imply an instant response.','Criteria ready'],
[2,'Updated the latency label. @Emma ready for another pass.','Awaiting QA'],
[3,'Response schema and validation are ready for review.','Awaiting QA'],
[4,'Added a lock for each monitor. Please check the retry path.','Awaiting QA'],
[5,'All three display states and the timeout label look good.','Passed'],
[6,'Invalid URLs return 422. Timeout responses include null latency.','Passed'],
[7,'No duplicate probes during the slow response test.','Passed'],
[1,'Reviewed all three changes. The contracts match. Drafts are ready.','Reviewed']]
async function demo(){
 s.jobs=['Monitor dashboard','Status endpoint','Probe scheduler'].map(title=>({title,state:'Ready'}))
 for(let n=0;n<lines.length;n++){
 await gate()
 if(n>=2&&n<=4)s.jobs[n-2].state='Building'
 if(n>=9&&n<=11)s.jobs[n-9].state='QA'
 if(n>=12&&n<=14)s.jobs[n-12].state='Review'
 if(n===15)s.jobs.forEach(j=>j.state='Mock PR')
 await say(...lines[n]);await new Promise(r=>setTimeout(r,Number(process.env.STEP_MS||3200)))
 }}
async function cmd(cwd,bin,...args){
 await gate()
 const call=promisify(execFile)(bin,args,{cwd,signal:control.signal,timeout:900000,maxBuffer:8000000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}})
 call.child.stdin.end();return (await call).stdout.trim()
}
async function remoteGit(cwd){
 await gate()
 return async (auth,...args)=>{
  await promisify(execFile)('git',['-c','core.hooksPath=/dev/null',...args],{
   cwd,signal:control.signal,timeout:900000,env:{PATH:process.env.PATH,
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',...auth}})
 }
}
async function real(){
 const access=await authorize({repo,id:process.env.HQ_REPO_ID,project:process.env.HQ_PROJECT_ID})
 const root=process.cwd()+'/.runs/'+s.start
 fs.mkdirSync(root)
 const base=root+'/base'
 await access.clone(await remoteGit(root))
 await cmd(base,'git','checkout','--detach',access.sha)
 const sha=access.sha
 const workers=executor({image:process.env.HQ_WORKER_IMAGE,scope:process.cwd()})
 await workers.recover()
 async function ask(dir,i,task,state,write=false){
 await gate();await say(i,state+'…',state)
 const attempt=workers.start({dir,sha,write,signal:control.signal,prompt:
 'You are '+['Sophia PO','Atlas architect','Alex UI developer','James backend developer','Leo integration developer','Emma functional QA','Oliver API QA','Mia E2E QA'][i]+'. Do not commit, push, publish, access secrets or invoke gh. Reply for the team in under 180 words. '+task})
 const msg=await attempt.done
 await gate()
 await say(i,msg,'Reported');return msg
 }
 const plan=await ask(base,0,publish?
 'Return only JSON, three UI, backend and integration tickets in order as {id,title} objects. Copy each immutable [ID] from the brief once. Include acceptance tests in title. Return [] for unclear splits or merges. Brief: '+s.brief:
 'Return ONLY a JSON array of exactly three strings, independent UI, backend and integration tickets in that order. Include acceptance tests in each. Brief: '+s.brief,'Planning')
 const items=JSON.parse(plan)
 if(publish)s.jobs=publicationJobs(items,s.brief)
 else {
 if(!Array.isArray(items)||items.length!==3||items.some(x=>typeof x!=='string'||!x.trim()))throw Error('Invalid plan')
 s.jobs=items.map(title=>({title,state:'Ready'}))
 }
 const design=await ask(base,1,'Define contracts and file ownership for '+plan,'Designing')
 if(publish)await reconcile(access,s.jobs,design,s.backlog,emit,gate)
 const results=await Promise.allSettled(s.jobs.map(async(j,k)=>{
 const dir=root+'/lane'+k,b='agenthq/'+s.start+'-'+k
 try{
 await cmd(root,'git','clone','--no-local',base,dir)
 await cmd(dir,'git','switch','-c',b)
 j.state='Building'
 const report=await ask(dir,k+2,'Implement and test only this ticket: '+j.title+'\nContract: '+design,'Implementing',true)
 await cmd(dir,'git','add','-A')
 if(!await cmd(dir,'git','diff','--cached','--stat'))throw Error('Empty diff')
 j.state='QA'
 const qa=await ask(dir,k+5,'Inspect staged diff and run relevant tests. Start with PASS only if verified, otherwise FAIL. Include evidence. '+j.title+'\n'+report,'Verifying')
 if(!/^PASS\b/.test(qa))throw Error('QA rejected')
 j.state='Review';await emit()
 return {j,k,b,dir,qa}
 }catch(e){j.state='Blocked';throw e}
 }))
 for(const result of results){
 if(result.status==='rejected'){if(!control.signal.aborted)await say(1,'Lane blocked. Check clone, model, diff and QA results.','Blocked');continue}
 const {j,k,b,dir,qa}=result.value
 const review=await ask(dir,1,'Review staged diff. Begin APPROVE only if safe and correct. Ticket: '+j.title+' QA: '+qa,'Reviewing '+(k+1))
 if(!/^APPROVE\b/.test(review)){j.state='Blocked';continue}
 j.state='Local diff'
 if(publish){
 await cmd(dir,'git','commit','-m',j.title.slice(0,90))
 const staging=root+'/publish-'+k
 await cmd(root,'git','clone','--bare','--no-local','--single-branch','--branch',b,dir,staging)
 await access.push(await remoteGit(staging),b)
 await gate()
 j.pr=await access.draft(b,j.title.slice(0,90),'Closes '+j.issue+'\n'+qa+'\n'+review)
 j.state='Draft PR'
 }
 await emit()
 }}
async function start(brief){
 busy=true;control=new AbortController()
 s={backlog:s.backlog??{},start:Math.max(Date.now(),(s.start??0)+1),repo,brief,status:'Running',log:[],jobs:[],seats:Array(8).fill('Queued')};await emit()
 ;(mode==='Local team'?meetings(s,control.signal,gate,emit):repo?real():demo()).then(gate).then(()=>{s.status=s.jobs.some(j=>j.state==='Blocked')?'Blocked':'Complete'}).catch(async e=>{
 if(events.failed)throw e
 if(!control.signal.aborted){s.status='Blocked';await say(0,e instanceof Denied||e instanceof Clarification?e.message:'Run failed at '+(e.path||'workflow')+'. Check credentials, repository and worker output.','Blocked')}
 }).then(async()=>{
 s.end=Date.now()
 await emit()
 busy=false
 }).catch(()=>console.error('Workflow halted. Recover history and restart coordinator.'))
}
if(mode==='Local team'&&process.env.HQ_KICKOFF==='yes'&&(!s.start||s.status==='Stopped'))await start('Meeting tools')
http.createServer(async(req,res)=>{
 if(req.headers.host!==host){res.writeHead(403);return res.end()}
 if(events.failed){res.writeHead(503);return res.end('History unavailable')}
 if(req.url.split('?')[0]==='/events'){
 const params=new URL(req.url,'http://'+host).searchParams
 const id=req.headers['last-event-id']??params.get('cursor')??'0'
 const match=/^(?:(\d+):)?(\d+)$/.exec(id)
 const run=match?.[1]??params.get('run')??undefined
 if(!match||!Number.isSafeInteger(Number(match[2]))||(run!==undefined&&!/^\d+$/.test(run))){
 res.writeHead(400);return res.end()
 }
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
 res.flushHeaders?.()
 const subscription=events.subscribe(run,Number(match[2]),event=>{
 const prefix=event.run_id&&req.method==='GET'?'id: '+event.run_id+':'+event.sequence+'\n':''
 res.write(prefix+'data: '+JSON.stringify(event.state)+'\n\n')
 },()=>res.end())
 res.on('close',subscription.close)
 return subscription.ready.catch(()=>res.end())
 }
 if(req.method==='POST'&&req.headers.origin==='http://'+host){
 let body='';for await(const part of req){body+=part;if(body.length>16000){res.writeHead(413);return res.end()}}
 try {
 if(events.failed)throw Error('History unavailable')
 if(req.url==='/start'&&!busy&&(!repo||body.trim()))await start(body)
 else if(req.url==='/pause'&&s.status==='Running')s.status='Paused'
 else if(req.url==='/resume'&&s.status==='Paused')s.status='Running'
 else if(req.url==='/stop'&&busy){s.status='Stopped';control.abort()}
 else {res.writeHead(409);return res.end()}
 if(req.url!=='/start')await emit();return res.end()
 }catch{res.writeHead(503);return res.end('History unavailable')}
 }
 if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync('public/index.html'))}
 res.writeHead(404);res.end()
}).listen(port,'127.0.0.1',()=>console.log('http://'+host))
