import {randomUUID} from 'node:crypto'

export class Clarification extends Error {
 constructor(reason){super('Clarify backlog before publishing — '+reason)}
}
function clarify(reason){throw new Clarification(reason)}

function inspect(issue){
 const body=issue.body??''
 const ids=[...body.matchAll(/<!--\s*agenthq\s*:\s*([\w.-]+)\s*-->/gi)].map(m=>m[1])
 return {issue,body,ids}
}

const managedMarker=/<!--\s*agenthq\s*-\s*managed/gi

function managedBody({id,title},design,current){
 const begin='<!-- agenthq-managed:start -->',end='<!-- agenthq-managed:end -->'
 const content=title+'\n'+design
 if(/<!--\s*agenthq\s*(?:-|:)/i.test(content))clarify('reserved marker in '+id)
 const block=begin+'\n'+content+'\n'+end
 const {body='',ids=[]}=current??{}
 const prefix=ids.length?'':'<!-- agenthq:'+id+' -->\n'
 // Count every reserved prefix before trusting the exact replacement boundaries.
 const markers=[...body.matchAll(managedMarker)]
 if(!markers.length)return body+(body?'\n\n':'')+prefix+block
 if(markers.length!==2||!body.startsWith(begin,markers[0].index)||!body.startsWith(end,markers[1].index))
  clarify('invalid managed section for '+id)
 const start=markers[0].index,stop=markers[1].index
 if(/<!--\s*agenthq\s*:/i.test(body.slice(start,stop)))clarify('invalid managed section for '+id)
 return body.slice(0,start)+prefix+block+body.slice(stop+end.length)
}

async function inventory(api){
 const rows=[]
 for(let page=1;;page++){
  const issues=await api.listIssues(page)
  for(const issue of issues)if(!issue.pull_request)rows.push(inspect(issue))
  if(issues.length<100)return rows
 }
}

function plan(rows,jobs,design,ledger){
 const ids=new Set(),claimed=new Map()
 for(const [id,entry] of Object.entries(ledger))if(entry.number)claimed.set(entry.number,id)
 return jobs.map(job=>{
  const {id,title,issueNumber}=job
  if(typeof id!=='string'||!/^[A-Za-z0-9][\w.-]{0,99}$/.test(id)||ids.has(id)||
     typeof title!=='string'||!title.trim())clarify('missing or repeated story identity')
  ids.add(id)
  const prior=Object.hasOwn(ledger,id)?ledger[id]:undefined
  const ref=issueNumber??prior?.number
  if(ref!==undefined&&(!Number.isSafeInteger(ref)||ref<1||prior?.number&&prior.number!==ref))
   clarify('conflicting reference for '+id)
  const matches=rows.filter(r=>r.issue.number===ref||r.ids.includes(id))
  const current=matches[0],number=current?.issue.number
  if(matches.length>1||(ref!==undefined&&ref!==number)||current&&(
    current.ids.length>1||current.ids.length===1&&!current.ids.includes(id)||
    claimed.has(number)&&claimed.get(number)!==id))
   clarify('ambiguous or missing issue for '+id)
  if(number)claimed.set(number,id)
  if(prior?.pending&&!current?.ids.includes(id))clarify('unconfirmed creation for '+id)
  return {job,current,body:managedBody(job,design,current)}
 })
}

/**
 * One publisher per repository. Pass jobs [{id,title,issueNumber?}], a mutable
 * repository ledger and a checkpoint that saves both ledger and jobs.
 * Updates require a strong GET ETag and a server enforcing If-Match on PATCH.
 * On conflict, review the latest notes and rerun to rebuild the managed section.
 * Keep IDs across revisions. Resolve splits/merges before calling. If a timed
 * out POST stays invisible, verify remotely before clearing its pending entry.
 */
export async function reconcile(api,jobs,design,ledger,checkpoint,gate=async()=>{}){
 let retries=0
 for(;;){
  try{
   await gate()
   const actions=plan(await inventory(api),jobs,design,ledger)
   for(const {job,current,body} of actions){
    const {id,title}=job
    const prior=Object.hasOwn(ledger,id)?ledger[id]:undefined
    const actionId=prior?.pending?prior.actionId:randomUUID()
    let issue=current?.issue
    if(!issue){
     ledger[id]={actionId,pending:true}
     await checkpoint()
     let attempted=false
     try{
      await gate()
      attempted=true
      issue=await api.createIssue(title.slice(0,90),body)
     }
     catch(error){
      if(!attempted||error.code==='RATE_LIMITED'||error.code==='CREATE_REJECTED'){
       delete ledger[id]
       await checkpoint()
      }
      throw error
     }
    }else if(body!==current.body){
     await gate()
     const fresh=await api.readIssue(issue.number)
     if(fresh.pull_request||fresh.body!==issue.body)clarify('issue changed during import for '+id)
     await gate()
     if(!fresh.etag)clarify('no issue version for '+id)
     try{await api.updateIssue(issue.number,body,fresh.etag)}
     catch(error){
      if(error.code==='ISSUE_CONFLICT')clarify('verify issue version and reimport '+id)
      throw error
     }
    }
    ledger[id]={actionId,number:issue.number,url:issue.html_url}
    Object.assign(job,{actionId,issue:issue.html_url})
    await checkpoint()
   }
   return
  }catch(error){
   if(!['RATE_LIMITED','UNCERTAIN_WRITE'].includes(error.code)||retries++>=2||error.retryAfter)throw error
  }
 }
}

// Usage for the current three-lane publisher
//   [A04] #4 Recover workflows
//   [A05] #5 Reconcile issues
//   [A07] Refine briefs
// Reuse headers when changing wording. A missing #number target blocks
// publication. Without a number we look for <!-- agenthq:A07 --> or a
// saved mapping before creating. Keep manual notes outside the managed
// delimiters. Run node --test reconciliation.test.mjs for offline checks.
// Put one header per story at the start of
// a brief line, e.g. "[A05] #5 Preserve edits" or "[A06] New story".
// Only operator-supplied references may bind an unmarked issue.
export function publicationJobs(items,brief){
 const headers=[...brief.matchAll(/^[ \t]*\[([\w.-]+)\](.*)$/gm)]
 if(!Array.isArray(items)||items.length!==3||headers.length!==items.length)
  clarify('provide three [ID] story lines with optional #issue numbers')
 return items.map(item=>{
  const matches=headers.filter(h=>h[1]===item?.id)
  if(matches.length!==1)clarify('unconfirmed story ID')
  // Reserve # on story lines for a single issue number immediately after [ID].
  const tail=matches[0][2]
  let issueNumber
  if(tail.includes('#')){
   const ref=/^[ \t]+#([1-9]\d*)(?:[ \t]+[^#]*)?$/.exec(tail)
   if(!ref||!Number.isSafeInteger(Number(ref[1])))
    clarify('use a single #number directly after ['+item.id+']')
   issueNumber=Number(ref[1])
  }
  return {id:item.id,title:item.title,issueNumber,state:'Ready'}
 })
}
