import {createHmac,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {installation} from './authorization.mjs'

// Separate connection so workflow appends never join a webhook transaction.
export async function webhookStore(scope,postgres,path='.runs/history.sqlite'){
 let pool,db
 if(postgres){
  const {Pool}=await import('pg')
  pool=new Pool()
 }else{
  const {DatabaseSync}=await import('node:sqlite')
  db=new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=5000')
  db.exec(readFileSync(new URL('../migrations/011.up.sql',import.meta.url),'utf8')
   .replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS '))
 }
 const query=async(sql,...args)=>db
  ? db.prepare(sql.replace(/\$\d+/g,'?')).all(...args)
  : (await pool.query(sql,args)).rows
 await query("INSERT INTO webhook_state VALUES($1,0,'null') ON CONFLICT DO NOTHING",scope)
 const update='UPDATE webhook_state SET snapshot=$1,version=version+1 WHERE scope=$2 AND version=$3 RETURNING version'
 const claim='INSERT INTO webhook_delivery VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING delivery'
 return {
  close:()=>db?db.close():pool.end(),
  async targets(project){
   return (await query('SELECT state FROM runs WHERE project=$1',project))
    .flatMap(({state})=>(db?JSON.parse(state):state).jobs??[])
  },
  async current(){
   const [row]=await query('SELECT * FROM webhook_state WHERE scope=$1',scope)
   return {version:row.version,state:JSON.parse(row.snapshot)}
  },
  async seen(id){
   return (await query('SELECT delivery FROM webhook_delivery WHERE scope=$1 AND delivery=$2',scope,id)).length>0
  },
  async save(version,state,id){
   const args=[JSON.stringify(state),scope,version]
   // No await inside the synchronous SQLite transaction.
   if(db){
    db.exec('BEGIN IMMEDIATE')
    try{
     const run=(sql,...params)=>db.prepare(sql.replace(/\$\d+/g,'?')).get(...params)
     const ok=!!((!id||run(claim,scope,id))&&run(update,...args))
     db.exec(ok?'COMMIT':'ROLLBACK')
     return ok
    }catch(e){db.exec('ROLLBACK');throw e}
   }
   const client=await pool.connect()
   try{
    await client.query('BEGIN')
    const ok=(!id||(await client.query(claim,[scope,id])).rowCount===1)
     &&(await client.query(update,args)).rowCount===1
    await client.query(ok?'COMMIT':'ROLLBACK')
    return ok
   }catch(e){await client.query('ROLLBACK');throw e}
   finally{client.release()}
  }
 }
}

const query=`query($owner:String!,$name:String!,$number:Int!){
 repository(owner:$owner,name:$name){
  databaseId
  issueOrPullRequest(number:$number){
   ... on Issue {issueState: state updatedAt}
   ... on PullRequest {
    state updatedAt headRefOid reviewDecision author{login}
    latestOpinionatedReviews(first:100){
     pageInfo{hasNextPage}
     nodes{state author{login} commit{oid}}
    }
    commits(last:1){nodes{commit{oid statusCheckRollup{state}}}}
   }
  }
 }
}`

function sameRepo(candidate,repo){
 return typeof candidate==='string'&&candidate.toLowerCase()===repo.toLowerCase()
}

export async function readRemote(selection,jobs,token,request=fetch){
 const {repo,id}=selection
 const [owner,name]=repo.split('/')
 const numbers=new Set()
 for(const {issue,pr} of jobs){
  for(const link of [issue,pr]){
   if(!link)continue
   const url=new URL(link)
   const [,ownerPath,repoPath,kind,number,...extra]=url.pathname.split('/')
   if(url.origin!=='https://github.com'||extra.length||kind!==(link===issue?'issues':'pull')||
      !sameRepo(ownerPath+'/'+repoPath,repo))continue
   if(/^[1-9]\d*$/.test(number))numbers.add(Number(number))
  }
 }
 const items={}
 for(const number of numbers){
  const response=await request('https://api.github.com/graphql',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{authorization:'Bearer '+token,'content-type':'application/json'},
   body:JSON.stringify({query,variables:{owner,name,number}})
  })
  if(!response.ok)throw Error('Remote read failed')
  const {data,errors}=await response.json()
  const item=data?.repository?.issueOrPullRequest
  const state=item?.issueState??item?.state
  if(errors?.length||String(data?.repository?.databaseId)!==id||!state)throw Error('Incomplete remote state')
  const record=items[number]={state,updatedAt:item.updatedAt}
  if(!item.headRefOid)continue
  const head=item.headRefOid,commit=item.commits.nodes[0].commit
  if(commit.oid!==head)throw Error('Inconsistent head')
  record.head=head
  record.checks=commit.statusCheckRollup?.state??'UNKNOWN'
  const reviews=item.latestOpinionatedReviews
  record.approved=item.state==='OPEN'&&item.reviewDecision==='APPROVED'&&
   reviews?.pageInfo?.hasNextPage===false&&reviews.nodes.some(r=>
    r.state==='APPROVED'&&r.commit?.oid===head&&!!r.author?.login&&
    !!item.author?.login&&r.author.login!==item.author.login)
 }
 return items
}

export function webhooks({secret,selection,project,store,lookup=installation,read=readRemote}){
 const {repo,id,installationId}=selection
 if(!secret||!selection.project?.trim()||!repo||![id,installationId].every(x=>/^[1-9]\d*$/.test(x)))throw Error('Missing webhook configuration')
 async function access(){
  const a=await lookup(selection)
  if(!a||Object.keys(selection).some(key=>key==='repo'?!sameRepo(a.repo,repo):a[key]!==selection[key])||
     typeof a.token!=='string'||!a.token||!(a.expiresAt>Date.now()+10000))throw Error('Access denied')
  return a.token
 }
 async function reconcile(delivery){
  for(let attempt=0;attempt<3;attempt++){
   if(delivery&&await store.seen(delivery))return 204
   const {version}=await store.current()
   let state
   try{
    const token=await access()
    state=await read(selection,await store.targets(project),token)
    await access()
   }catch{
    // Fence in-flight reads and fail closed without consuming the delivery.
    if(!await store.save(version,null))continue
    return 503
   }
   if(await store.save(version,state,delivery))return 204
  }
  return 503
 }
 async function handle(req){
  if(req.method!=='POST')return 405
  const sig=req.headers['x-hub-signature-256'],delivery=req.headers['x-github-delivery']
  if(!/^sha256=[a-f0-9]{64}$/.test(sig))return 401
  if(!delivery||!/^[-a-zA-Z0-9]{1,128}$/.test(delivery))return 400
  const chunks=[]
  let size=0
  for await(const chunk of req){
   if((size+=chunk.length)>25*1024*1024)return 413
   chunks.push(chunk)
  }
  const body=Buffer.concat(chunks)
  if(!timingSafeEqual(createHmac('sha256',secret).update(body).digest(),Buffer.from(sig.slice(7),'hex')))return 401
  let event
  try{event=JSON.parse(body)}catch{return 400}
  if(String(event?.installation?.id)!==installationId)return 403
  const lifecycle=!event.repository&&['installation','installation_repositories'].includes(req.headers['x-github-event'])
  if(!lifecycle&&(String(event.repository?.id)!==id||!sameRepo(event.repository?.full_name,repo)))return 403
  return reconcile(delivery)
 }
 return {handle,reconcile}
}

export async function startWebhooks(repo,project){
 const secret=process.env.HQ_WEBHOOK_SECRET
 if(!secret)return
 delete process.env.HQ_WEBHOOK_SECRET
 const selection={repo,id:process.env.HQ_REPO_ID,project:process.env.HQ_PROJECT_ID,installationId:process.env.HQ_INSTALLATION_ID}
 const store=await webhookStore(JSON.stringify([project,selection]),process.env.HQ_HISTORY==='postgres')
 const hooks=webhooks({secret,selection,project,store})
 async function poll(){
  try{if(await hooks.reconcile()!==204)throw Error()}
  catch{console.error('Webhook reconciliation unavailable')}
  finally{setTimeout(poll,60000).unref()}
 }
 void poll()
 return hooks
}
