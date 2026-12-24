export function eligible(rows){
 return rows.filter(x=>x.open&&x.status==='Todo'&&!x.blockers.length&&x.n<=29&&/^\[P[012] · [AP]\d+\]/.test(x.title))
 .sort((a,b)=>a.title[2].localeCompare(b.title[2])||a.n-b.n).slice(0,3).map(x=>x.n)
}
