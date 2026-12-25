// FIFO within each role. Reserve the seat before waking its waiter.
export function lanes(){
 const taken=new Set(),queue=[]
 function drain(){
  for(const task of [...queue]){
   const seat=task.options.find(i=>!taken.has(i))
   if(seat===undefined)continue
   taken.add(seat)
   queue.splice(queue.indexOf(task),1)
   task.resolve(seat)
  }
 }
 return async function use(preferred,run){
  const group=preferred>=5?[5,6,7]:preferred>=2?[2,3,4]:[]
  const seat=await new Promise(resolve=>{
   queue.push({options:[preferred,...group.filter(i=>i!==preferred)],resolve})
   drain()
  })
  try{return await run(seat)}
  finally{taken.delete(seat);drain()}
 }
}
