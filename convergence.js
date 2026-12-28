// One link failure. Each frame exposes the physical graph and the routes
// actually installed in that round, including stale next hops.
import {calculate,peers,routeChanges,routeRow,selectOffers,vectorOffer,vectorOrigin} from './topology.js'
const family=p=>p.endsWith('BGP')?'BGP':p
const linkState=p=>p==='OSPF'||p==='IS-IS'
const belongs=(row,p)=>row.entries.filter(r=>family(r.proto)===p)

// Read a single neighbor's last advertisement. A protocol advertises its own
// choice even when another protocol wins on administrative distance.
function receive(nodes,tables,id,n,p,dst){
  const choices=belongs(tables.get(n.peer).get(dst),p)
  if(p==='RIP'){
    // Split horizon. An equal-cost path through a different peer can still be used.
    const remaining=n.peer===dst?0:choices.find(r=>r.via!==id)?.metric
    if(remaining===undefined||remaining>=15)return
    return {proto:p,via:n.peer,metric:remaining+1,ad:120,localCost:1,remaining}
  }
  return vectorOffer(p,nodes,id,n,n.peer===dst?vectorOrigin(dst):choices[0])
}

function recalculate(nodes,settled,prior,id,modes){
  const table=new Map(prior.get(id))
  for(const [dst,row] of table){
    if(id===dst)continue
    const entries=row.entries.filter(r=>!modes.has(family(r.proto)))
    for(const p of modes){
      if(p==='Static'||linkState(p)){
        // For a single lost link, either endpoint's link-state information
        // is sufficient to compute the new shortest paths locally.
        entries.push(...belongs(settled.tables.get(id).get(dst),p))
      }else{
        const offers=settled.adj.get(id).filter(n=>n.modes.some(m=>family(m)===p))
          .map(n=>receive(nodes,prior,id,n,p,dst)).filter(Boolean)
        entries.push(...selectOffers(p,offers))
      }
    }
    table.set(dst,routeRow(dst,entries))
  }
  return table
}

// Flood the first copy of the link-state change on each surviving adjacency.
// For vector protocols, only trigger the peer if its actual offer changes.
function propagate(nodes,adj,previous,current,working,seen){
  const mail=[]
  for(const [from,changed] of working){
    for(const {peer:to,modes} of adj.get(from)){
      for(const mode of modes){
        const p=family(mode)
        if(!changed.has(p))continue
        if(linkState(p)){
          const key=to+':'+p
          if(seen.has(key))continue
          seen.add(key)
          mail.push({from,to,mode})
          continue
        }
        const n=adj.get(to).find(e=>e.peer===from)
        const withdraw=[],update=[]
        for(const dst of nodes.keys()){
          if(dst===to||dst===from)continue
          const old=receive(nodes,previous,to,n,p,dst)
          const next=receive(nodes,current,to,n,p,dst)
          if(JSON.stringify(old)===JSON.stringify(next))continue
          if(next)update.push(dst)
          else withdraw.push(dst)
        }
        if(update.length||withdraw.length)mail.push({from,to,mode,withdraw,update})
      }
    }
  }
  return mail
}

// Input is the committed topology with the specified link DOWN. Reconstruct
// a separate pre-failure graph so seeking never mutates a saved link or a frame.
export function failureFrames(net,failed){
  const {a,b}=failed
  const up={...failed,up:true}
  const original=calculate({...net,links:net.links.map(l=>l.a===a&&l.b===b?up:l)})
  const modes=peers(net,up).map(family)
  const seeds=new Map([a,b].map(id=>[id,new Set(modes)]))
  for(const n of net.nodes)if(seeds.has(n.id)&&n.statics.some(r=>r.via===(n.id===a?b:a)))seeds.get(n.id).add('Static')
  return rounds(original,calculate(net),net.nodes,seeds,'down')
}

// For a configuration edit, seed only changed local policies and the two ends
// of changed adjacencies. All other nodes must still receive an update.
export function editFrames(original,settled,devices,local){
  const seeds=new Map()
  for(const {id} of devices){
    const old=original.adj.get(id),now=settled.adj.get(id)
    if(!old||!now)return []
    const modes=new Set()
    if(local.includes(id))modes.add('Static')
    for(const edge of [...old,...now]){
      const before=old.find(o=>o.peer===edge.peer),after=now.find(o=>o.peer===edge.peer)
      if(local.includes(id)||JSON.stringify(before)!==JSON.stringify(after)){
        for(const p of edge.modes)modes.add(family(p))
        if(!before||!after)modes.add('Static')
      }
    }
    if(modes.size)seeds.set(id,modes)
  }
  return rounds(original,settled,devices,seeds,'edit')
}
function rounds(original,settled,devices,seeds,kind){
  const nodes=new Map(devices.map(n=>[n.id,n]))
  const endpoints=[...seeds.keys()]
  let working=new Map(),tables=original.tables
  const seen=new Set(),frames=[]
  function record(kind,model,actors=[],mail=[]){
    const changes=frames.length?routeChanges(frames.at(-1).model,model):[]
    frames.push({kind,model,actors,mail,changes})
  }
  const partial=()=>({tables,adj:settled.adj,warnings:original.warnings,pending:true})
  record('before',original)
  record(kind,partial(),endpoints)
  for(const [id,modes] of seeds){
    working.set(id,modes)
    for(const p of modes)if(linkState(p))seen.add(id+':'+p)
  }
  let mail=endpoints.map(to=>({to,from:0,mode:[...seeds.get(to)].join(', ')}))
  // Deterministic neighbor rounds, bounded even for oscillating BGP policy.
  for(let round=0;working.size&&round<3*nodes.size+16;round++){
    const actors=[...working.keys()]
    record(round?'learn':'detect',partial(),actors,mail)
    const old=tables
    tables=new Map(old)
    for(const [id,modes] of working)tables.set(id,recalculate(nodes,settled,old,id,modes))
    record('install',partial(),actors,mail)
    mail=propagate(nodes,settled.adj,old,tables,working,seen)
    working=new Map()
    for(const {to,mode} of mail){
      if(!working.has(to))working.set(to,new Set())
      working.get(to).add(family(mode))
    }
  }
  // Never silently claim that an oscillating policy converged.
  const unresolved=working.size||settled.warnings.length||routeChanges(partial(),settled).length
  record(unresolved?'limit':'settled',settled)
  return frames
}
