import http from 'node:http'

/**
 * Coordinator usage: set HQ_REPO=owner/name, HQ_REPO_ID (decimal),
 * HQ_PROJECT_ID (Projects v2 node ID), HQ_INSTALLATION_SOCKET (absolute).
 * Mount the trusted broker socket only in the coordinator. POST /authorize
 * receives {repo,id,project}. Broker must check live installation membership,
 * exact project access and repository settings, returning {repo,id,project,
 * branch,sha,grants,token,expiresAt} with string IDs, epoch milliseconds,
 * a single-repository installation token and boolean effective write grants
 * (contents, issues, projects, draftPR). Deny revoked installations with 403.
 * Wait for resume before calling clone or push. The supplied Git runner must
 * start execution synchronously so authorization cannot span a pause.
 * No broker or incomplete response blocks launch. Run node --test authorization.test.mjs.
 */
function installation(selection){
 return new Promise((resolve,reject)=>{
  const socketPath=process.env.HQ_INSTALLATION_SOCKET
  if(!socketPath?.startsWith('/'))return reject()
  const req=http.request({socketPath,path:'/authorize',method:'POST',
   headers:{'content-type':'application/json'}},res=>{
   let body=''
   res.setEncoding('utf8')
   res.on('error',reject)
   res.on('data',chunk=>{body+=chunk;if(body.length>65536)res.destroy(Error())})
   res.on('end',()=>{
    if(res.statusCode!==200)return reject()
    try{resolve(JSON.parse(body))}catch{reject()}
   })
  })
  req.on('error',reject)
  req.setTimeout(10000,()=>req.destroy(Error()))
  req.end(JSON.stringify(selection))
 })
}

export class Denied extends Error {}

export async function authorize({repo,id,project},lookup=installation,now=Date.now){
 const denied=()=>new Denied('Installation access denied for selected repository or project')
 if(!/^[\w-]+\/[\w.-]+$/.test(repo)||['.','..'].includes(repo.split('/')[1])||
    !/^[1-9]\d*$/.test(id)||!project?.trim())throw denied()
 let branch,sha,blocked=false
 async function check(){
  if(blocked)throw denied()
  try{
   for(let attempt=0;attempt<2;attempt++){
    const a=await lookup({repo,id,project})
    if(blocked||a.repo!==repo||a.id!==id||a.project!==project||
       typeof a.branch!=='string'||!a.branch||a.branch.startsWith('-')||
       (branch&&branch!==a.branch)||!/^([a-f0-9]{40})$/.test(a.sha)||/^0+$/.test(a.sha))throw denied()
    const missing=['contents','issues','projects','draftPR'].filter(k=>a.grants?.[k]!==true)
    if(missing.length)throw new Denied('Missing grants — '+missing.join(', '))
    if(!a.token||typeof a.token!=='string'||!Number.isFinite(a.expiresAt))throw denied()
    if(a.expiresAt>now()+60000){
     branch=a.branch
     sha??=a.sha
     return a.token
    }
   }
   throw denied()
  }catch(e){
   blocked=true
   throw e instanceof Denied?e:denied()
  }
 }
 await check()
 const url='https://github.com/'+repo+'.git'
 async function git(run,...args){
  const token=await check()
  if(blocked)throw denied()
  try{
   await run({GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'credential.helper',GIT_CONFIG_VALUE_0:'',
    GIT_CONFIG_KEY_1:'http.'+url+'.extraHeader',
    GIT_CONFIG_VALUE_1:'Authorization: Basic '+Buffer.from('x-access-token:'+token).toString('base64')},...args)
  }catch{blocked=true;throw denied()}
 }
 async function request(method,path,data,ifMatch){
  const token=await check()
  if(blocked)throw denied()
  try{
   const response=await fetch('https://api.github.com/repos/'+repo+'/'+path,{
    method,redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{...(ifMatch?{'If-Match':ifMatch}:{}),authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)})
   if(path.startsWith('issues')&&(response.status===429||
      response.status===403&&(response.headers.get('x-ratelimit-remaining')==='0'||response.headers.has('retry-after'))))
    throw Object.assign(Error('Issue rate limit'),{code:'RATE_LIMITED',
     retryAfter:response.headers.get('retry-after')||response.headers.get('x-ratelimit-reset')})
   if(ifMatch&&[409,412,428].includes(response.status))
    throw Object.assign(Error('Issue changed'),{code:'ISSUE_CONFLICT'})
   if(method==='POST'&&path==='issues'&&response.status>=400&&response.status<500){
    if(response.status===408)throw Error()
    const unauthorized=[401,403].includes(response.status)
    if(unauthorized)blocked=true
    const rejection=unauthorized?denied():Error('Issue creation rejected (HTTP '+response.status+')')
    throw Object.assign(rejection,{code:'CREATE_REJECTED'})
   }
   if(!response.ok&&response.status<500)throw denied()
   if(!response.ok)throw Error()
   const result=await response.json()
   if(method==='GET'&&path.startsWith('issues/'))return {...result,etag:response.headers.get('etag')}
   return result
  }catch(error){
   if(['RATE_LIMITED','ISSUE_CONFLICT','CREATE_REJECTED'].includes(error.code))throw error
   if(path.startsWith('issues')&&method!=='GET'&&!(error instanceof Denied))
    throw Object.assign(Error('Issue write unconfirmed'),{code:'UNCERTAIN_WRITE'})
   blocked=true;throw denied()
  }
 }
 function positive(n){
  if(!Number.isSafeInteger(n)||n<1)throw denied()
  return n
 }
 return Object.freeze({branch,sha,
  clone:run=>git(run,'clone','--no-checkout','--single-branch','--branch',branch,url,'base'),
  push:(run,ref)=>git(run,'push',url,'HEAD:refs/heads/'+ref),
  listIssues:page=>request('GET','issues?state=all&sort=created&direction=asc&per_page=100&page='+positive(page)),
  readIssue:n=>request('GET','issues/'+positive(n)),
  createIssue:(title,body)=>request('POST','issues',{title,body}),
  updateIssue:async(n,body,etag)=>{
   if(typeof etag!=='string'||!/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag))
    throw Object.assign(Error('Strong issue validator required'),{code:'ISSUE_CONFLICT'})
   return request('PATCH','issues/'+positive(n),{body},etag)
  },
  draft:(head,title,body)=>request('POST','pulls',{head,base:branch,title,body,draft:true}).then(r=>r.html_url)
 })
}
