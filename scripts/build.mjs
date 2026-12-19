import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';
await mkdir('dist/server',{recursive:true});
await cp('.openai','dist/.openai',{recursive:true});
await cp('drizzle','dist/drizzle',{recursive:true});
const assets={};
for(const file of ['index.html','app.js','style.css','sw.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png']){
 const bytes=await readFile('src/'+file);
 assets[file]=file.endsWith('.png')?bytes.toString('base64'):bytes.toString();
}
await writeFile('dist/server/index.js','const assets='+JSON.stringify(assets)+';\n'+await readFile('src/email-auth.mjs','utf8')+'\n'+await readFile('src/worker.mjs','utf8'));
