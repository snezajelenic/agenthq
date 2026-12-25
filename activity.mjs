import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const options={'Testing':'8c72d8cc','In Progress':'47fc9ee4',Todo:'f75ad846'}
export function activity(s){
 const jobs=new Map(s.jobs.filter(j=>j.n).map((j,k)=>[j.n,{...j,k}]))
 for(const j of Object.values(s.auto.records))jobs.set(j.n,j)
 return [...jobs.values()].filter(j=>!j.done).map(j=>{
  const agents=Object.entries(s.active||{}).filter(([,a])=>a.ids.includes(j.n)).map(([i,a])=>({i:+i,...a}))
  const testing=agents.some(a=>a.room==='QA')
  const stage=s.auto.stopped?'Stopped':agents.length?agents[0].room:j.blocked?'Blocked':j.state==='Waiting for CI'?'Waiting for CI':j.state==='Merging'?'Merging':/^(QA|Development|Revising|Release review|Review|Architecture)/.test(j.state)?'Queued · '+j.state:j.state
  const column=testing||stage==='Waiting for CI'?'Testing':agents.length||stage==='Merging'?'In Progress':'Todo'
  return {n:j.n,id:j.id,k:j.k,dev:j.dev??j.k+2,tester:j.tester??j.k+5,title:j.title,stage,agents,column,pr:j.pr,reason:j.blocked||j.reason||j.error}
 })
}
async function edit(id,status){
 await promisify(execFile)('gh',['project','item-edit','--project-id','PVT_kwHOAoOKVc4BxANG','--id',id,'--field-id','PVTSSF_lAHOAoOKVc4BxANGzhu6OWE','--single-select-option-id',options[status]],{timeout:15000})
}
export function reconcile(state,emit,write=edit){
 const pending=new Set(),retry=new Map()
 return function sync(){
  const s=state()
  for(const {n,id,column} of s.activity){
   const row=s.backlog?.find(r=>r.n===n)
   if(!id||!row?.open||row.status===column||row.status==='Done'||pending.has(n)||retry.get(n)>Date.now())continue
   pending.add(n)
   write(id,column).then(()=>{
    const current=state().backlog?.find(r=>r.n===n)
    if(current?.open&&current.status!=='Done')current.status=column
    retry.delete(n)
   },()=>{retry.set(n,Date.now()+30000);setTimeout(emit,31000).unref()}).finally(()=>{
    pending.delete(n);state().syncErrors=[...retry.keys()];emit()
   })
  }
 }
}
