// Every router originates a loopback in each enabled protocol. Links have unique /30s.
import {prefix} from './engine.js'
export const protocols=['OSPF','IS-IS','EIGRP','RIP','BGP']
export const maxNodes=16
const distance={Local:0,Static:1,eBGP:20,EIGRP:90,OSPF:110,'IS-IS':115,RIP:120,iBGP:200}
export const linkKey=(a,b)=>`${Math.min(a,b)}-${Math.max(a,b)}`
export const linkOf=(net,a,b)=>net.links.find(e=>linkKey(e.a,e.b)===linkKey(a,b))
export const nodeOf=(net,id)=>net.nodes.find(r=>r.id===id)
export const otherEnd=(edge,id)=>edge.a===id?edge.b:edge.a
export const peerIP=(from,to)=>`10.${Math.min(from,to)}.${Math.max(from,to)}.${from<to?2:1}`
export const side=(link,id)=>link.a===id?'A':'B'
export const router=(id,x,y,proto='OSPF')=>({
  id,x,y,protos:proto==='Static'?[]:[proto],asn:65000+id,area:0,level:2,group:100,statics:[]
})
export const cable=(first,second,cost=10)=>({
  a:Math.min(first,second),b:Math.max(first,second),up:true,costA:cost,costB:cost,
  bw:100,delay:10,weightA:0,weightB:0,lpA:100,lpB:100,clientA:false,clientB:false,pim:true
})
export function example(kind='diamond'){
  const net={version:1,nodes:[],links:[],proto:'OSPF',source:0,dest:0,multi:false,receivers:[]}
  if(kind==='blank')return net
  let points=[[14,50],[49,23],[49,77],[86,50]]
  let edges=[[1,2,10],[2,4,10],[1,3,20],[3,4,15]]
  if(kind==='ring'){
    points=[[12,51],[31,23],[69,23],[88,51],[69,77],[31,77]]
    edges=[[1,2,5],[2,3,10],[3,4,10],[4,5,10],[5,6,10],[1,6,10],[2,5,12]]
  }else if(kind==='reflect'){
    points=[[12,50],[38,50],[64,50],[89,50]]
    edges=[[1,2],[2,3],[3,4]]
    net.proto='BGP'
  }else if(kind==='stream'){
    points=[[12,50],[38,50],[63,23],[63,77],[88,23],[88,77]]
    edges=[[1,2],[2,3],[2,4],[3,4,25],[3,5],[4,6]]
    net.multi=true
    net.receivers=[5,6]
  }
  net.nodes=points.map(([x,y],i)=>router(i+1,x,y,net.proto))
  net.links=edges.map(e=>cable(...e))
  net.source=1
  net.dest=4
  if(kind==='reflect'){
    net.nodes.slice(0,3).forEach(n=>n.asn=65001)
    net.links[0].clientB=true
    net.links[1].clientA=true
  }
  if(kind==='mixed'){
    net.nodes.forEach(n=>n.protos=['OSPF','RIP'])
    net.nodes[0].statics.push({dst:4,via:3,ad:115})
  }
  return net
}

export function normalizeEndpoints(net) {
  const ids=net.nodes.map(n=>n.id)
  if(!ids.includes(net.source))net.source=ids[0]||0
  if(!ids.includes(net.dest)||net.dest===net.source)net.dest=ids.find(i=>i!==net.source)||0
  net.receivers=net.receivers.filter(id=>id!==net.source&&ids.includes(id))
}

export function removeItem(net,id,key){
  if(id)net.nodes=net.nodes.filter(n=>n.id!==id)
  net.links=net.links.filter(e=>e.a!==id&&e.b!==id&&linkKey(e.a,e.b)!==key)
  for(const n of net.nodes)n.statics=n.statics.filter(r=>r.dst!==id&&linkOf(net,n.id,r.via))
  normalizeEndpoints(net)
}

// Copy only validated model fields from local storage or imported JSON.
export function parseLab(raw,limit=maxNodes){
  const s=JSON.parse(raw)
  function check(value){if(!value)throw new Error('Invalid topology file. Choose a RouteQuest sandbox export.')}
  const number=(x,lo,hi)=>{check(Number.isInteger(x)&&x>=lo&&x<=hi);return x}
  const bool=x=>{check(typeof x==='boolean');return x}
  const unique=xs=>{check(Array.isArray(xs)&&new Set(xs).size===xs.length);return xs}
  check(s.version===1&&Array.isArray(s.nodes)&&s.nodes.length<=limit&&Array.isArray(s.links)&&s.links.length<=limit*(limit-1)/2)
  check([...protocols,'Static'].includes(s.proto))
  const net={...example('blank'),proto:s.proto,multi:bool(s.multi)}
  net.nodes=s.nodes.map(n=>{
    const out=router(number(n.id,1,limit),number(n.x,5,95),number(n.y,12,88))
    out.protos=unique(n.protos).map(p=>{check(protocols.includes(p));return p})
    out.asn=number(n.asn,1,65534)
    out.area=number(n.area,0,65535)
    out.group=number(n.group,1,65535)
    out.level=number(n.level,1,2)
    return out
  })
  const ids=unique(net.nodes.map(n=>n.id))
  const valid=id=>{check(ids.includes(id));return id}
  net.links=s.links.map(l=>{
    check(l.a<l.b)
    const out=cable(valid(l.a),valid(l.b))
    for(const key of ['up','clientA','clientB','pim'])out[key]=bool(l[key])
    for(const key of ['costA','costB','delay'])out[key]=number(l[key],1,65535)
    for(const key of ['weightA','weightB','lpA','lpB'])out[key]=number(l[key],0,65535)
    out.bw=number(l.bw,1,10000)
    return out
  })
  unique(net.links.map(l=>linkKey(l.a,l.b)))
  net.nodes.forEach((n,i)=>{
    const entries=s.nodes[i].statics
    check(Array.isArray(entries)&&entries.length<=limit)
    n.statics=entries.map(r=>{
      check(r.dst!==n.id&&linkOf(net,n.id,r.via))
      return {dst:valid(r.dst),via:valid(r.via),ad:number(r.ad,1,254)}
    })
    unique(n.statics.map(r=>r.dst))
  })
  net.source=ids.length?valid(s.source):0
  net.dest=ids.length>=2?valid(s.dest):0
  if(net.dest)check(net.dest!==net.source)
  net.receivers=unique(s.receivers).map(valid)
  normalizeEndpoints(net)
  return net
}

export function peers(net,link){
  if(!link.up)return []
  const a=nodeOf(net,link.a),b=nodeOf(net,link.b)
  return a.protos.filter(p=>b.protos.includes(p)).flatMap(p=>{
    if(p==='OSPF'&&a.area!==b.area)return []
    if(p==='IS-IS'&&(a.level!==b.level||a.level===1&&a.area!==b.area))return []
    if(p==='EIGRP'&&a.group!==b.group)return []
    if(p==='BGP')return [a.asn===b.asn?'iBGP':'eBGP']
    return [p]
  })
}
const candidate=(proto,via,metric,extra={})=>({proto,via,metric,ad:distance[proto],...extra})
// Traverse from the prefix origin. Charge the outgoing cost of each predecessor.
function shortestPaths(adj,proto,dst){
  const cost=new Map([[dst,0]]),done=new Set()
  const step=(l,from)=>proto==='RIP'?1:l['cost'+side(l,from)]
  while(true){
    let next=0,min=Infinity
    for(const [id,val] of cost)if(!done.has(id)&&val<min){next=id;min=val}
    if(!next)break
    done.add(next)
    for(const {link,peer,modes} of adj.get(next)){
      if(!modes.includes(proto))continue
      const val=min+step(link,peer)
      if(proto==='RIP'&&val>=16)continue
      if(val<(cost.get(peer)??Infinity))cost.set(peer,val)
    }
  }
  const result=new Map()
  for(const [id,val] of cost){
    if(id===dst)continue
    const winners=adj.get(id).filter(({link,peer,modes})=>modes.includes(proto)&&cost.get(peer)+step(link,id)===val)
    result.set(id,winners.map(({link,peer})=>candidate(proto,peer,val,{localCost:step(link,id),remaining:cost.get(peer)})))
  }
  return result
}
function compareBGP(a,b){
  return b.weight-a.weight||b.lp-a.lp||a.asPath.length-b.asPath.length||
    Number(a.proto==='iBGP')-Number(b.proto==='iBGP')||a.via-b.via
}
// Compute one neighbor's offer separately so playback and settled routing
// apply identical next-hop, reflection and policy rules.
export function vectorOffer(mode,nodes,id,{link,peer,modes},advertised){
  if(!advertised||advertised.path.includes(id))return
  const path=[id,...advertised.path]
  if(mode==='EIGRP'){
    if(!modes.includes('EIGRP'))return
    const bw=Math.min(link.bw,advertised.bw),delay=link.delay+advertised.delay
    return candidate(mode,peer,256*(Math.floor(10000/bw)+delay),{path,bw,delay,rd:advertised.metric??0})
  }
  const external=modes.includes('eBGP')
  if(!external&&!modes.includes('iBGP'))return
  if(!external&&advertised.proto==='iBGP'&&!advertised.fromClient&&!link['client'+side(link,peer)])return
  const asPath=external?[nodes.get(peer).asn,...advertised.asPath]:advertised.asPath
  if(asPath.includes(nodes.get(id).asn))return
  const s=side(link,id)
  return candidate(external?'eBGP':'iBGP',peer,asPath.length,{
    path,asPath,weight:link['weight'+s],lp:external?link['lp'+s]:advertised.lp,fromClient:!external&&link['client'+s]
  })
}
export function selectOffers(mode,offers){
  if(!offers.length)return []
  const bgp=mode==='BGP'
  offers.sort(bgp?compareBGP:(a,b)=>a.metric-b.metric||a.via-b.via)
  if(bgp)offers[0].other=offers.slice(1)
  return bgp?[offers[0]]:offers.filter(o=>o.metric===offers[0].metric)
}
export const vectorOrigin=dst=>({proto:'Local',path:[dst],bw:Infinity,delay:0,asPath:[],lp:100})
// Each neighbor advertises its selected path. Sessions run over direct links
// with forced next-hop-self. The path also suppresses reflection loops.
function vectorPaths(adj,nodes,mode,dst){
  const seed=vectorOrigin(dst)
  let best=new Map([[dst,seed]]),previous=''
  const seen=new Set()
  for(let round=0;round<=nodes.size*3+2;round++){
    const next=new Map([[dst,seed]]),choices=new Map()
    for(const [id,neighbors] of adj){
      if(id===dst)continue
      const offers=neighbors.map(n=>vectorOffer(mode,nodes,id,n,best.get(n.peer))).filter(Boolean)
      if(!offers.length)continue
      const selected=selectOffers(mode,offers)
      next.set(id,selected[0])
      choices.set(id,selected)
    }
    const signature=JSON.stringify([...next].map(([id,r])=>[id,r.path,r.metric,r.lp,r.asPath]))
    if(signature===previous)return choices
    if(seen.has(signature))break
    seen.add(signature)
    previous=signature
    best=next
  }
  return null
}

export function routeRow(dst,entries){
  // Equal AD uses default source order. Never compare metrics from different protocols.
  entries.sort((a,b)=>a.ad-b.ad||distance[a.proto]-distance[b.proto]||a.via-b.via)
  const first=entries[0]
  const installed=first?entries.filter(r=>r.proto===first.proto&&r.metric===first.metric):[]
  return {dst,prefix:prefix(dst),first,installed,entries}
}

export function calculate(net){
  const nodes=new Map(net.nodes.map(n=>[n.id,n]))
  const adj=new Map(net.nodes.map(n=>[n.id,[]]))
  const tables=new Map(net.nodes.map(n=>[n.id,new Map()]))
  const warnings=[]
  for(const link of net.links){
    if(!link.up)continue
    const modes=peers(net,link)
    for(const id of [link.a,link.b])adj.get(id).push({peer:otherEnd(link,id),link,modes})
  }
  for(const [dst,origin] of nodes){
    const routes=new Map([...nodes.keys()].map(id=>[id,[]]))
    routes.get(dst).push(candidate('Local',0,0))
    for(const proto of origin.protos){
      const paths=proto==='BGP'||proto==='EIGRP'?vectorPaths(adj,nodes,proto,dst):shortestPaths(adj,proto,dst)
      if(!paths){warnings.push(`${proto} did not settle for R${dst}. Those routes were withheld.`);continue}
      for(const [id,items] of paths)routes.get(id).push(...items)
    }
    for(const [id,n] of nodes){
      const entries=routes.get(id)
      const fixed=n.statics.find(r=>r.dst===dst)
      if(fixed&&adj.get(id).some(l=>l.peer===fixed.via))entries.push(candidate('Static',fixed.via,0,{ad:fixed.ad}))
      tables.get(id).set(dst,routeRow(dst,entries))
    }
  }
  return {tables,warnings,adj}
}

export function blockedHop(model,id,via){
  if(model.adj.get(id)?.some(n=>n.peer===via))return ''
  return `R${id} still points to R${via}, but the link is down. The packet drops at R${id}.`
}
export function walkRoute(model,src,dst){
  const path=[],hops=[]
  if(!src||!dst)return {path,hops,ok:false,why:'Choose two routers.'}
  let id=src
  while(true){
    path.push(id)
    if(id===dst)return {path,hops,ok:true,why:`R${dst} received the packet.`}
    const route=model.tables.get(id)?.get(dst)?.first
    if(!route)return {path,hops,ok:false,reason:'missing',why:`R${id} has no route to ${prefix(dst)}.`}
    const blocked=blockedHop(model,id,route.via)
    if(blocked)return {path,hops,ok:false,reason:'down',why:blocked}
    hops.push({from:id,to:route.via,route})
    id=route.via
    if(path.includes(id))return {path:[...path,id],hops,ok:false,reason:'loop',why:`Forwarding loop at R${id}. ${model.pending?'The routers still have inconsistent tables.':'Check static routes and mixed protocols.'}`}
  }
}

// Receiver joins follow the unicast next hop toward the source. Replicate once per branch.
export function distributionTree(net,model){
  const branches=[],failures=[],levels=[]
  for(const id of net.receivers){
    const upstream=walkRoute(model,id,net.source)
    if(!upstream.ok){failures.push({id,why:upstream.why});continue}
    const off=upstream.hops.find(h=>!linkOf(net,h.from,h.to)?.pim)
    if(off){failures.push({id,why:`PIM is off on R${off.from}–R${off.to}.`});continue}
    const path=[...upstream.path].reverse()
    branches.push(path)
    path.slice(1).forEach((to,i)=>{
      levels[i]??=[]
      if(!levels[i].some(e=>e.to===to))levels[i].push({from:path[i],to})
    })
  }
  return {branches,levels,failures}
}

export function routeChanges(before,after){
  const changes=[]
  const signature=row=>JSON.stringify((row?.installed||[]).map(r=>[r.proto,r.via,r.ad,r.metric,r.weight,r.lp,r.asPath]))
  for(const [id,table] of after.tables){
    for(const [dst,row] of table){
      const old=before.tables.get(id)?.get(dst)
      if(id===dst||signature(old)===signature(row))continue
      changes.push({id,dst,old,row,kind:!old?.first?'Added':!row.first?'Withdrawn':'Changed'})
    }
  }
  return changes
}
