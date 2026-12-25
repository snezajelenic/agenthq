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
export function installation(selection){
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
 async function post(path,data){
  const token=await check()
  if(blocked)throw denied()
  try{
   const response=await fetch('https://api.github.com/repos/'+repo+'/'+path,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)})
   if(!response.ok)throw denied()
   return (await response.json()).html_url
  }catch{blocked=true;throw denied()}
 }
 return Object.freeze({branch,sha,
  clone:run=>git(run,'clone','--no-checkout','--single-branch','--branch',branch,url,'base'),
  push:(run,ref)=>git(run,'push',url,'HEAD:refs/heads/'+ref),
  issue:(title,body)=>post('issues',{title,body}),
  draft:(head,title,body)=>post('pulls',{head,base:branch,title,body,draft:true})
 })
}
