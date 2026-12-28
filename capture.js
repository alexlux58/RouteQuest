// A tap sits at both transmitters of a simulated link. Frames already on the
// wire are included once when armed. Receipt or a later link failure is not
// inferred from a transmission. No browser, host or interface traffic is read.
import {linkOf,linkKey,peers} from './topology.js'
import {siteKey,siteName,sitePort,linkReady,linkVLANs,canBridge} from './fabric.js'
import {encodeHop} from './wire.js'
import {createPacketHistory} from './follow.js'
import {routingFrame,spanningFrame} from './control-wire.js'

export const captureLimit=1024
export function createCapture(graph,s,address,tree,problem){
  const history=createPacketHistory(graph,s,address,problem)
  const sessions=new Map(),taps=new Map(),queue=[]
  const observed=new WeakMap()
  let next=0,stamp=-1,micros=0
  function push(tap,from,to,frame,tx=0,copy=false,ref){
    const net=graph()
    if(stamp!==s.time){stamp=s.time;micros=0}
    const number=++tap.total
    const rec={...frame,number,tx,copy,time:s.time,usec:micros++,uid:++next,from,to,
      direction:siteName(net,from)+' → '+siteName(net,to)}
    rec.attrs['frame.number']=[number]
    history.bind(rec,ref)
    tap.frames.push(rec)
    queue.push(tap)
    if(queue.length>captureLimit){
      const oldest=queue.shift()
      oldest.frames.shift();oldest.evicted++
    }
  }
  function transmit(p,to){
    const f=p.flight,tap=taps.get(linkKey(f.from,to))
    if(!tap&&to!==f.to)return
    const net=graph(),link=linkOf(net,f.from,to)
    if(!link||!linkReady(link))return
    const ref=to===f.to?history.launch(p,to,link):null
    if(!tap)return
    const seen=observed.get(f)||new Set()
    if(seen.has(tap))return
    seen.add(tap);observed.set(f,seen)
    const anchor=ref||history.launch(p,to,link)
    const frame=encodeHop(anchor.message.packet,anchor.hop.wire,tap.total+1)
    push(tap,f.from,to,frame,p.id,to!==f.to,anchor)
  }
  function start(key,includeCurrent=true){
    const net=graph(),l=net.links.find(x=>siteKey(x)===key)
    if(!l||taps.has(key))return
    const tap=sessions.get(key)||{key,label:sitePort(net,l.a,l.b),frames:[],total:0,evicted:0,started:s.time,streams:{}}
    sessions.set(key,tap);taps.set(key,tap)
    if(!includeCurrent)return
    for(const p of s.packets){
      const f=p.flight
      for(const to of [f.to,...(f.copies||[])])if(linkKey(f.from,to)===key)transmit(p,to)
    }
  }
  function stop(key){taps.delete(key)}
  function clear(key){
    const was=taps.has(key)
    stop(key);sessions.delete(key)
    for(let i=queue.length-1;i>=0;i--)if(queue[i].key===key)queue.splice(i,1)
    if(was)start(key,false)
  }
  function sync(){
    history.checkCopies()
    for(const key of taps.keys())if(!graph().links.some(l=>siteKey(l)===key))stop(key)
  }
  function update(m,routing){
    const tap=taps.get(linkKey(m.from,m.to))
    if(!tap)return
    const net=graph(),l=linkOf(net,m.from,m.to)
    if(l&&linkReady(l))push(tap,m.from,m.to,routingFrame(net,l,m,routing,tap,s.time))
  }
  // Time-compressed background control traffic is generated lazily, using
  // the current adjacencies and tree. It does not drive forwarding decisions.
  function tick(routing){
    history.checkCopies()
    if(!taps.size)return
    const net=graph()
    for(const [key,tap] of taps){
      const l=net.links.find(l=>siteKey(l)===key)
      if(!l||!linkReady(l))continue
      if(l.mode==='routed'){
        for(const mode of peers(net,l)){
          const interval={OSPF:10,'IS-IS':10,EIGRP:5,RIP:30,eBGP:30,iBGP:30}[mode]
          if(!interval||s.time%interval)continue
          for(const [from,to] of [[l.a,l.b],[l.b,l.a]])update({from,to,mode,periodic:true},routing)
        }
      }else if(canBridge(net,l)&&s.time%2===0){
        const v=linkVLANs(l).find(v=>net.nodes.some(n=>n.vlan===v))||linkVLANs(l)[0]
        const stp=tree(v),port=stp.ports.get(key)
        if(port)push(tap,port.designated,port.peer,spanningFrame(net,l,stp,port,tap.total+1))
      }
    }
  }
  return {sessions,taps,transmit,start,stop,clear,sync,update,tick,history,follow:history.follow,headers:history.headers}
}

// Classic libpcap 2.4, little-endian, LINKTYPE_ETHERNET, microseconds.
// The epoch is a fixed lab date. Equal-second events sort by transmit order.
export const captureEpoch=1704067200
export function pcap(frames){
  const contents=new Uint8Array(24+frames.reduce((n,f)=>n+16+f.bytes.length,0))
  const view=new DataView(contents.buffer)
  const word=(i,n)=>view.setUint32(i,n,true)
  word(0,0xa1b2c3d4);view.setUint16(4,2,true);view.setUint16(6,4,true)
  word(16,65535);word(20,1)
  let offset=24
  for(const f of frames){
    word(offset,captureEpoch+f.time);word(offset+4,f.usec)
    word(offset+8,f.bytes.length);word(offset+12,f.bytes.length)
    contents.set(f.bytes,offset+16)
    offset+=16+f.bytes.length
  }
  return contents
}
