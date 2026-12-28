// Build the same game as a single offline file, including the licensed font.
import {readFile,writeFile} from 'node:fs/promises'
import {Script} from 'node:vm'
const read=async p=>readFile(new URL(p,import.meta.url),'utf8')
const data=async (f,mime)=>'data:'+mime+';base64,'+(await readFile(new URL(f,import.meta.url))).toString('base64')
const font=await data('assets/dm-sans.woff2','font/woff2')
const logo=await data('assets/logo.svg','image/svg+xml')
const css=(await read('style.css')).replaceAll('assets/dm-sans.woff2',font)+'\n'+await read('academy.css')+'\n'+await read('enterprise.css')+'\n'+await read('live.css')+'\n'+await read('capture.css')
const assets=['missions','engine','icons','art','lessons','topology','convergence','network','protocols','fabric','traffic','campus','wire','control-wire','follow','capture','display-filter','live','live-view','follow-view','capture-view','sandbox','academy','app']
const source=(await Promise.all(assets.map(name=>read(name+'.js')))).map(code=>{
  const names=Array.from(code.matchAll(/^export (?:const |function )(\w+)/gm),m=>m[1]).join(',')
  const body=code.replace(/^import .* from .*$/gm,'').replace(/^export /gm,'')
  return names?'const {'+names+'}=(()=>{\n'+body+'\nreturn {'+names+'}\n})()':body
}).join('\n;\n')
new Script(source)
const license=await read('assets/dm-sans-LICENSE.txt')
const html=(await read('index.html')).replaceAll('assets/logo.svg',logo)
  .replaceAll('assets/dm-sans.woff2',font)
  .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+css+'</style>')
  .replace('<link rel="stylesheet" href="academy.css">','')
  .replace('<link rel="stylesheet" href="enterprise.css">','')
  .replace('<link rel="stylesheet" href="live.css">','')
  .replace('<link rel="stylesheet" href="capture.css">','')
  .replace('<script type="module" src="app.js"></script>',()=>'<script type="module">'+source+'</script>')
  .replace('</html>',()=>'<!-- '+license+' -->\n</html>')
await writeFile(new URL('RouteQuest.html',import.meta.url),html)
console.log('Built RouteQuest.html ('+Math.round(Buffer.byteLength(html)/1024)+' KiB)')
