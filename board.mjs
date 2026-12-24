import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const query=`{user(login:"snezajelenic"){projectV2(number:2){
  id items(first:100){nodes{
    fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}
    content{... on Issue{repository{nameWithOwner} number title state blockedBy(first:30){nodes{number state}}}}
  }}
}}}`
export function snapshot(result){
 const project=result.data.user.projectV2
 if(project.id!=='PVT_kwHOAoOKVc4BxANG')throw Error('Unexpected project')
 return project.items.nodes.filter(row=>row.content?.repository?.nameWithOwner==='snezajelenic/agenthq')
 .map(({content:c,fieldValueByName:v})=>({
   n:c.number,title:c.title,status:v?.name||'No status',open:c.state==='OPEN',
   blockers:c.blockedBy.nodes.filter(x=>x.state==='OPEN').map(x=>x.number)
 })).sort((a,b)=>a.n-b.n)
}
export async function readBoard(){
 const {stdout}=await promisify(execFile)('gh',['api','graphql','-f','query='+query],{timeout:15000})
 return snapshot(JSON.parse(stdout))
}
