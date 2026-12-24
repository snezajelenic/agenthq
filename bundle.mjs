import fs from 'node:fs'
const path='public/index.html'
const code=['summary','filter','transcript'].map(name=>fs.readFileSync('modules/'+name+'.mjs','utf8').replace('export function','function')).join('\n')
fs.writeFileSync(path,fs.readFileSync(path,'utf8').replace(/\/\* modules \*\/[^]*?\/\* end modules \*\//,()=> '/* modules */\n'+code+'/* end modules */'))
