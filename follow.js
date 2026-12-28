// An exchange can contain several distinct IP messages. Each message owns
// only the hops that actually launched. A capture points into this history
// even after the transaction is removed from the clock or the event log.
import {nodeOf} from './topology.js'
import {siteName} from './fabric.js'
import {messageInfo,wireMessage,wireHop,encodeHop} from './wire.js'

export function createPacketHistory(graph,s,address,problem){
  const anchors=new WeakMap(),samples=new WeakMap(),copies=new Set()
  const device=id=>({id,name:siteName(graph(),id),kind:nodeOf(graph(),id)?.kind})
  const latest=p=>p.journey.messages.at(-1)
  function begin(p,partial=false){
    p.journey??={tx:p.id,messages:[]}
    const m={stage:p.stage,time:p.sent,source:device(p.a),target:device(p.b),state:'pending',hops:[]}
    if(partial)m.prefix=p.trail.slice(0,-1)
    p.journey.messages.push(m)
  }
  function launch(p,to,l){
    const f=p.flight
    if(!p.journey)begin(p,true) // checkpoint from a build without packet history
    const m=latest(p)
    m.packet??=wireMessage({...p,message:p.message||messageInfo(graph(),p,address)})
    const copy=to!==f.to
    if(!copy&&m.hops.at(-1)?.state==='flight')return {journey:p.journey,message:m,hop:m.hops.at(-1)}
    const h={from:device(f.from),to:device(to),time:f.start,reason:f.reason,mtu:l.mtu,vlan:f.v,mode:l.mode,
      lookup:f.lookup,wire:wireHop(graph(),l,p,to),state:'flight'}
    if(!copy){
      m.hops.push(h)
      return {journey:p.journey,message:m,hop:h}
    }
    // A flood exit has its own fate. The learning model follows each
    // additional exit for exactly one physical link.
    const branch={...m,hops:[...m.hops.slice(0,-1),h]}
    const journey={tx:p.id,branch:true,messages:[branch]}
    copies.add({journey,flight:{...f,to,mode:l.mode,security:l.secA}})
    return {journey,message:branch,hop:h}
  }
  function arrive(p){
    const h=latest(p).hops.at(-1)
    h.state='received';h.end=s.time
  }
  function delivered(p){
    const m=latest(p)
    m.state='delivered';m.end=s.time
  }
  function finish(p,ok,title,detail){
    if(!p.journey)return
    const m=latest(p),h=m.hops.at(-1)
    const cancelled=['Lease expired','Lease reset','Client changed','T1 unanswered','Device removed'].includes(title)
    const phase=ok?'success':cancelled?'cancelled':m.state==='delivered'?'service':p.flight?'link':'node'
    if(m.state==='pending'){
      m.state=cancelled?'cancelled':'dropped';m.end=s.time
      if(h?.state==='flight'){h.state=m.state;h.end=s.time}
    }
    const at=p.flight?h.from:h?.to||m.source
    p.journey.outcome={phase,title,detail,at,time:s.time,problem:p.flight?.problem}
  }
  function checkCopies(){
    for(const c of copies){
      const {journey,flight}=c
      const why=problem(flight)
      if(!why&&s.time<flight.end)continue
      const m=journey.messages[0],h=m.hops.at(-1)
      h.end=m.end=s.time
      h.state=why?'dropped':'received'
      m.state=why?'dropped':'boundary'
      journey.outcome={time:s.time,at:why?h.from:h.to,phase:why?'link':'boundary',
        problem:why,title:why?'Dropped in flight':'Flood copy received',
        detail:why?h.from.name+' → '+h.to.name+' · '+why:'The simulator follows the extra flood exit to its first neighbor.'}
      copies.delete(c)
    }
  }
  function bind(frame,ref){
    if(!ref){
      const h={from:device(frame.from),to:device(frame.to),time:frame.time,state:'sent',reason:frame.info}
      const m={stage:frame.protocol,source:h.from,target:h.to,time:frame.time,state:'boundary',hops:[h]}
      const outcome={phase:'boundary',title:'One-link control frame',detail:'The control model records transmission to a neighbor. It does not track receipt or a forwarded copy.',time:frame.time,at:h.from}
      ref={journey:{tx:0,messages:[m],outcome},message:m,hop:h}
    }
    anchors.set(frame,ref)
    samples.set(ref.hop,{protocol:frame.protocol,parts:frame.parts,length:frame.bytes.length,number:frame.number})
  }
  function headers(message,hop,anchor){
    // Clearing and re-arming a tap can sample the same flight twice. Keep
    // the selected frame's exact packet number when inspecting that sample.
    if(anchor&&anchors.get(anchor)?.hop===hop)return {parts:anchor.parts,protocol:anchor.protocol,length:anchor.bytes.length,number:anchor.number}
    if(samples.has(hop))return samples.get(hop)
    const {parts,protocol,bytes}=encodeHop(message.packet,hop.wire,0)
    const pn=parts.find(p=>p.id==='macsec')?.fields.find(([label])=>label==='Packet number')
    if(pn)pn[1]='Not sampled'
    return {parts,protocol,length:bytes.length}
  }
  return {begin,launch,arrive,delivered,finish,checkCopies,bind,headers,follow:frame=>anchors.get(frame)}
}

// Use a separate namespace for the outer stack. Compare the original
// Ethernet/IP headers across encapsulation even when their offsets move.
function fieldsOf(sample){
  const layers=new Map()
  if(!sample)return layers
  const tunnel=sample.parts.findIndex(p=>p.id==='vxlan')
  layers.set('frame',new Map([['Frame length',sample.length+' B']]))
  sample.parts.forEach((p,i)=>{
    if(!p.fields.length)return
    const key=(i<tunnel?'outer.':'')+p.id
    layers.set(key,new Map(p.fields.map(([label,value])=>[label,String(value)])))
  })
  return layers
}
const union=(a,b)=>[...new Set([...a.keys(),...b.keys()])]
export function compareHeaders(a,b){
  const left=fieldsOf(a),right=fieldsOf(b)
  const opaque=a.protocol==='MACsec'||b?.protocol==='MACsec'
  const keys=right.has('vxlan')?union(right,left):union(left,right)
  return keys.map(key=>{
    const x=left.get(key)||new Map(),y=right.get(key)||new Map()
    const fields=union(x,y).map(label=>{
      const before=x.get(label),after=y.get(label)
      const hidden=opaque&&key!=='macsec'&&(before===undefined||after===undefined)
      const unknown=hidden||before==='Not sampled'||after==='Not sampled'
      return {label,before,after,hidden,changed:!!b&&!unknown&&before!==after}
    })
    return {key,fields,changes:fields.filter(f=>f.changed).length}
  })
}
