import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

const files = new Set(['index.html','app.js','missions.js','engine.js','lessons.js','topology.js','convergence.js','sandbox.js','art.js','icons.js','style.css','assets/dm-sans.woff2','assets/dm-sans-LICENSE.txt','assets/logo.svg','network.js','protocols.js','academy.js','academy.css','enterprise.css','campus.js','fabric.js','traffic.js','live.js','live-view.js','live.css','wire.js','control-wire.js','capture.js','display-filter.js','follow.js','follow-view.js','capture-view.js','capture.css'])
const types = {html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',txt:'text/plain'}
const port = Number(process.env.PORT || 4173)
const server = createServer(async(req,res) => {
  const key = req.url.split('?')[0].slice(1) || 'index.html'
  if(!files.has(key) || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(404).end('Not found')
    return
  }
  try {
    const bytes = await readFile(fileURLToPath(new URL(key,import.meta.url)))
    res.writeHead(200,{'Content-Type':types[key.split('.').pop()], 'Cache-Control':'no-cache',
      'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options':'nosniff'})
    res.end(bytes)
  } catch {
    res.writeHead(404).end('Not found')
  }
})
server.listen(port,'127.0.0.1',()=>console.log('RouteQuest is ready at http://127.0.0.1:'+port+'/'))
