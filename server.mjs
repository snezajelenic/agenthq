import {activity,reconcile} from './activity.mjs'
import {autopilot} from './autopilot.mjs'
import {eligible} from './queue.mjs'
import {controls} from './control.mjs'
import {readBoard} from './board.mjs'
import {delivery,target} from './delivery.mjs'
import {meetings} from './meetings.mjs'
import http from 'node:http'
import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT||4388),host='127.0.0.1:'+port, repo=process.env.HQ_DELIVERY?target:process.env.HQ_REPO, publish=!!repo&&process.env.HQ_PUBLISH==='yes', mode=process.env.HQ_DELIVERY?"Delivery":process.env.HQ_TEAM==='yes'&&!repo?'Local team':repo?(publish?'GitHub':'Codex'):'Rehearsal'
fs.mkdirSync('.runs',{recursive:true})
const file='.runs/'+mode+'.json',clients=new Set()
let s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{status:'Ready',log:[],jobs:[],seats:Array(8).fill('Standby')}
if(['Running','Paused'].includes(s.status))s.status='Interrupted'
if(repo&&(!/^[\w.-]+\/[\w.-]+$/.test(repo)||s.repo&&s.repo!==repo))throw Error('Use owner/name and a separate installation per repository')
let control,busy=false,pilot
s.direct=[]
s.active={}
s.syncErrors=[]
if(mode==='Delivery')s.seats.fill('Standby')
const sync=reconcile(()=>s,emit)
function emit(){
 if(mode==='Delivery'&&s.auto){
  s.activity=activity(s)
  s.draining=!!(s.auto.stopped&&(busy||pilot?.locked()||s.direct?.length))
  sync()
 }
 const data=JSON.stringify({...s,mode,repo})
 fs.writeFileSync(file+'.tmp',data);fs.renameSync(file+'.tmp',file)
 for(const c of clients)c.write('data: '+data+'\n\n')
}
function say(i,msg,state){s.seats[i]=state;s.log.push({i,msg,t:Date.now()});emit()}
async function gate(){while(s.status==='Paused')await new Promise(r=>setTimeout(r,200));control.signal.throwIfAborted()}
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
 say(...lines[n]);await new Promise(r=>setTimeout(r,Number(process.env.STEP_MS||3200)))
 }}
async function cmd(cwd,bin,...args){
 await gate()
 const call=promisify(execFile)(bin,args,{cwd,signal:control.signal,timeout:900000,maxBuffer:8000000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}})
 call.child.stdin.end();return (await call).stdout.trim()
}
async function real(){
 const root=process.cwd()+'/.runs/'+s.start
 fs.mkdirSync(root)
 const base=root+'/base'
 await cmd(root,'gh','repo','clone',repo,'base')
 const branch=await cmd(base,'git','branch','--show-current')
 async function ask(dir,i,task,state,write=false){
 await gate();say(i,state+'…',state)
 const out=root+'/'+i+'-'+Math.random()+'.txt'
 await cmd(dir,'codex','exec','--no-subagents','-s',write?'workspace-write':'read-only','-o',out,
 'You are '+['Sophia PO','Atlas architect','Alex UI developer','James backend developer','Leo integration developer','Emma functional QA','Oliver API QA','Mia E2E QA'][i]+'. Do not commit, push, publish, access secrets or invoke gh. Reply for the team in under 180 words. '+task)
 await gate()
 const msg=fs.readFileSync(out,'utf8').trim()
 say(i,msg,'Reported');return msg
 }
 const plan=await ask(base,0,'Return ONLY a JSON array of exactly three strings, independent UI, backend and integration tickets in that order. Include acceptance tests in each. Brief: '+s.brief,'Planning')
 const items=JSON.parse(plan)
 if(!Array.isArray(items)||items.length!==3||items.some(x=>typeof x!=='string'||!x.trim()))throw Error('Invalid plan')
 s.jobs=items.map(title=>({title,state:'Ready'}))
 const design=await ask(base,1,'Define contracts and file ownership for '+plan,'Designing')
 const results=await Promise.allSettled(s.jobs.map(async(j,k)=>{
 const dir=root+'/lane'+k,b='agenthq/'+s.start+'-'+k
 try{
 await cmd(root,'git','clone','--no-local',base,dir)
 await cmd(dir,'git','switch','-c',b)
 if(publish)j.issue=await cmd(dir,'gh','issue','create','-R',repo,'--title',j.title.slice(0,90),'--body',j.title+'\n'+design)
 j.state='Building'
 const report=await ask(dir,k+2,'Implement and test only this ticket: '+j.title+'\nContract: '+design,'Implementing',true)
 await cmd(dir,'git','add','-A')
 if(!await cmd(dir,'git','diff','--cached','--stat'))throw Error('Empty diff')
 j.state='QA'
 const qa=await ask(dir,k+5,'Inspect staged diff and run relevant tests. Start with PASS only if verified, otherwise FAIL. Include evidence. '+j.title+'\n'+report,'Verifying')
 if(!/^PASS\b/.test(qa))throw Error('QA rejected')
 j.state='Review';emit()
 return {j,k,b,dir,qa}
 }catch(e){j.state='Blocked';throw e}
 }))
 for(const result of results){
 if(result.status==='rejected'){if(!control.signal.aborted)say(1,'Lane blocked. Check clone, model, diff and QA results.','Blocked');continue}
 const {j,k,b,dir,qa}=result.value
 const review=await ask(dir,1,'Review staged diff. Begin APPROVE only if safe and correct. Ticket: '+j.title+' QA: '+qa,'Reviewing '+(k+1))
 if(!/^APPROVE\b/.test(review)){j.state='Blocked';continue}
 j.state='Local diff'
 if(publish){
 await cmd(dir,'git','commit','-m',j.title.slice(0,90))
 await cmd(dir,'git','push','https://github.com/'+repo+'.git','HEAD:refs/heads/'+b)
 j.pr=await cmd(dir,'gh','pr','create','-R',repo,'--head',b,'--base',branch,'--draft','--title',j.title.slice(0,90),'--body','Closes '+j.issue+'\n'+qa+'\n'+review)
 j.state='Draft PR'
 }
 emit()
 }}
function start(brief,retry=false,selected){
 busy=true;control=new AbortController()
 if(retry){s.status='Running';delete s.end}
 else {
 const saved=selected?{auto:s.auto,hold:s.hold,backlog:s.backlog,synced:s.synced,board:s.board,previous:s.jobs,selected}:{}
 if(selected)fs.writeFileSync('.runs/archive-'+s.start+'.json',JSON.stringify(s))
 s={...saved,start:Date.now(),repo,brief,status:'Running',log:selected?s.log:[],jobs:[],seats:Array(8).fill('Queued')}
 }
 emit()
 ;(mode==='Delivery'?delivery(s,control.signal,gate,emit,cmd,retry):mode==='Local team'?meetings(s,control.signal,gate,emit):repo?real():demo()).then(gate).then(()=>{s.status=s.jobs.some(j=>j.state==='Blocked')?'Blocked':'Complete'}).catch(e=>{
 if(!control.signal.aborted){console.error(e.path||e.message.slice(0,80));s.status='Blocked';say(0,'Run failed at '+(e.path||'workflow')+'. Check credentials, repository and worker output.','Blocked')}
 }).finally(()=>{busy=false;s.end=Date.now();emit();pilot?.wake()})
}
const askAgent=mode==='Delivery'?controls(()=>s,emit):null
async function nextBatch(){
 if(s.auto?.enabled||pilot?.locked()||s.hold||busy||s.status!=='Complete'||s.direct?.length)return false
 const rows=await readBoard()
 if(s.jobs.length!==3||s.jobs.some(j=>!j.pr))return false
 for(const job of s.jobs){
  const number=Number(job.pr.split('/').at(-1))
  if(!Number.isSafeInteger(number))return false
  const {stdout}=await promisify(execFile)('gh',['api','repos/'+target+'/pulls/'+number,'--jq','.merged'])
  if(stdout.trim()!=='true')return false
 }
 const selected=eligible(rows)
 if(s.auto?.stopped||s.auto?.enabled||s.hold||busy||!selected.length||s.jobs.some(j=>!rows.some(x=>x.n===Number(j.issue.split('/').at(-1))&&!x.open)))return false
 s.backlog=rows
 start('Unblocked GitHub issues',false,selected)
 return true
}
if(mode==='Delivery'){
 pilot=autopilot({state:()=>s,emit,busy:()=>busy,launch:selected=>start('Automatic GitHub batch',false,selected)})
 async function refreshBoard(){
  try{s.backlog=await readBoard();s.synced=Date.now();s.stale=false}
  catch{s.stale=true}
  emit()
 }
 if(!s.start&&process.env.HQ_KICKOFF==='yes')start('Issues 1–3')
 if(s.status==='Blocked'&&process.env.HQ_RETRY===String(s.start))start(s.brief,true)
 refreshBoard()
 setInterval(()=>{if(clients.size)refreshBoard()},60000).unref()
}
if(mode==='Local team'&&process.env.HQ_KICKOFF==='yes'&&(!s.start||s.status==='Stopped'))start('Meeting tools')
http.createServer(async(req,res)=>{
 if(req.headers.host!==host){res.writeHead(403);return res.end()}
 if(req.url==='/events'){
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
 clients.add(res);res.on('close',()=>clients.delete(res));emit();return
 }
 if(req.method==='POST'&&req.headers.origin==='http://'+host){
 let body='';for await(const part of req){body+=part;if(body.length>16000){res.writeHead(413);return res.end()}}
 if(req.url.startsWith('/scheduler/')&&pilot){
  if(req.url==='/scheduler/halt'){
   s.status='Stopped';askAgent.stop()
   if(busy)control.abort()
  }
  if(!pilot.command(req.url.slice(11),body))res.writeHead(409)
  return res.end()
 }
 if(s.auto?.stopped){res.writeHead(409);return res.end()}
 if(req.url==='/hold'&&mode==='Delivery'){
  s.hold=body==='on';pilot?.wake()
  emit();return res.end()
 }
 if(req.url==='/next'&&mode==='Delivery'){
  try{if(await nextBatch())return res.end()}catch{}
  res.writeHead(409);return res.end()
 }
 if(req.url==='/message'&&askAgent?.(body))return res.end()
 if(req.url==='/start'&&mode!=='Delivery'&&!busy&&(!repo||body.trim()))start(body)
 else if(req.url==='/pause'&&s.status==='Running')s.status='Paused'
 else if(req.url==='/resume'&&s.status==='Paused')s.status='Running'
 else if(req.url==='/stop'&&busy){s.status='Stopped';pilot?.command('halt','');control.abort()}
 else res.writeHead(409)
 emit();return res.end()
 }
 if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync('public/index.html'))}
 res.writeHead(404);res.end()
}).listen(port,'127.0.0.1',()=>{console.log('http://'+host);pilot?.wake()})
