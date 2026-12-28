// Live time advances in simulated seconds. An in-flight frame has one physical
// edge and an arrival deadline. There is deliberately no future hop list.
import {nodeOf,linkOf,routeChanges} from './topology.js'
import {isHost,isL3,isBridge,siteIP,siteName,macFor,sitePort,segment,treeFor,siteRoutes,linkReady,secured,vlanIP,linkVLANs,parseSite} from './fabric.js'
import {messageInfo} from './wire.js'
import {createCapture} from './capture.js'
import {editFrames} from './convergence.js'

const fresh=()=>({
  time:0,seq:0,serial:0,clients:{},leases:{},bindings:{},dns:{},mac:{},packets:[],events:[],hold:{},
  stats:{sent:0,ok:0,dropped:0,hits:0,expired:0,renewed:0,forwarded:0,learned:0,flooded:0}
})
const copy=n=>parseSite(JSON.stringify(n))
// Dragging a device or changing the selected single-test endpoints has no
// effect on the live network. Use forwarding and traffic settings for resume.
const signature=({nodes,links,name,bytes})=>JSON.stringify({nodes:nodes.map(({x,y,...n})=>n),links,name,bytes})
const nameKey=(id,q)=>id+'/'+q
const fdbKey=(id,v,address)=>id+'/'+v+'/'+address
const clockValue=x=>Number.isSafeInteger(x)&&x>=0
const kinds=['dhcp','ping','dns','ztp']
const activeClient=n=>n.kind==='pc'&&n.liveProfile!=='off'
const byKind=(n,kind)=>n.nodes.find(x=>x.kind===kind)
const role=(n,r)=>n.nodes.find(x=>x.kind==='dns'&&x.role===r)
const defaultDNS=n=>role(n,'resolver')||role(n,'local')
const homeServer=(n,pc)=>n.nodes.find(x=>x.kind==='dhcp'&&x.pool===pc.vlan)||byKind(n,'dhcp')
export const liveStamp=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(x=>String(x).padStart(2,'0')).join(':')
export const liveKey='routequest-live-1'
export function createLive(graph,saved=''){
  let net=copy(graph),s=fresh(),restored=false,history=[]
  const node=id=>nodeOf(net,+id)
  const name=id=>siteName(net,+id)
  function restore(){
    if(!saved||saved.length>2500000)return
    const blob=JSON.parse(saved)
    if(blob.version!==1||blob.graph!==signature(net))return
    const r=blob.state
    if(!clockValue(r.time)||!clockValue(r.seq)||!clockValue(r.serial)||!Array.isArray(r.events)||!Array.isArray(r.packets)||r.packets.length>100||r.events.length>360)return
    for(const k of ['clients','leases','bindings','dns','mac','hold','stats'])if(!r[k]||typeof r[k]!=='object'||Array.isArray(r[k]))return
    if(!Object.keys(fresh().stats).every(k=>clockValue(r.stats[k])))return
    for(const [id,c] of Object.entries(r.clients))if(node(id)?.kind!=='pc'||!clockValue(c.next)||!clockValue(c.retry))return
    for(const k of ['leases','bindings','mac','dns'])for(const v of Object.values(r[k]))if(!clockValue(v.until))return
    for(const [id,l] of Object.entries(r.leases))if(!r.clients[id]||!clockValue(l.t1)||!clockValue(l.t2)||typeof l.ip!=='string')return
    for(const p of r.packets){
      const f=p.flight
      if(!clockValue(p.id)||!kinds.includes(p.kind)||!node(p.a)||!node(p.b)||!node(p.at)||!r.clients[p.client]||!Array.isArray(p.legs)||!p.legs[p.leg]||!Array.isArray(p.trail)||!Array.isArray(p.visited))return
      if(f?.from!==p.at||!linkOf(net,f.from,f.to)||f.end!==r.time+1||f.copies&&!Array.isArray(f.copies))return
      if(p.legs.some(l=>!node(l.from)||!node(l.to)))return
      // Older tabs can advance the network without updating packet history.
      // Resume the current flight rather than attaching a stale path to it.
      const j=p.journey,messages=j?.messages
      const last=Array.isArray(messages)?messages.at(-1):null
      const h=Array.isArray(last?.hops)?last.hops.at(-1):null
      if(j&&(j.tx!==p.id||j.outcome||last?.stage!==p.stage||h?.state!=='flight'||
        h.time!==f.start||h.from?.id!==f.from||h.to?.id!==f.to||
        !messages.every(m=>m?.source&&m.target&&m.packet?.message&&Array.isArray(m.hops)&&
          m.hops.every(step=>step?.from&&step.to&&step.wire))))delete p.journey
    }
    if(r.events.some(e=>!clockValue(e.seq)||!clockValue(e.time)||typeof e.title!=='string'||!clockValue(e.tx)))return
    if(!Array.isArray(blob.history))return
    history=blob.history
    s=r;restored=true
  }
  try{restore()}catch{restored=false;s=fresh()}
  let routing=siteRoutes(net),rounds=[],nextRound=0,control=[]
  const domains=new Map()
  const capture=createCapture(()=>net,s,id=>address(id),v=>domain(v).tree,interrupted)
  function domain(v){
    if(!domains.has(v)){
      const tree=treeFor(net,v)
      for(const [key,p] of tree.ports)if(s.hold[v+'/'+key]>s.time)tree.ports.set(key,{...p,blocked:true,waiting:true})
      domains.set(v,segment(net,v,tree))
    }
    return domains.get(v)
  }
  function log(tag,title,detail='',p=null,at=0){
    const e={seq:++s.seq,time:s.time,tag,title,detail,tx:p?.id||0,client:p?.client||0,kind:p?.kind||'',at:at||p?.at||0}
    s.events.unshift(e)
    if(s.events.length>360)s.events.length=360
    return e
  }
  const leaseFor=id=>s.leases[id]
  const dynamic=n=>n?.kind==='pc'&&(n.liveAddress==='dhcp'||n.liveAddress==='auto'&&!!(leaseFor(n.id)||homeServer(net,n)||s.clients[n.id]?.usingDHCP))
  const address=id=>{
    const n=node(id)
    if(!n)return ''
    if(dynamic(n))return leaseFor(id)?.ip||''
    return siteIP(n)
  }
  function register(){
    let start=0
    for(const n of net.nodes.filter(n=>n.kind==='pc')){
      if(!s.clients[n.id])s.clients[n.id]={next:s.time+start,retry:s.time+start,cycles:0,status:'Ready',ok:0,loss:0,booted:false,usingDHCP:false}
      start+=2
    }
  }
  register()
  for(const p of s.packets)if(!p.journey)capture.transmit(p,p.flight.to)
  function finish(p,ok,title,detail=''){
    if(p.done)return
    capture.history.finish(p,ok,title,detail)
    p.done=true
    p.flight=null
    s.stats[ok?'ok':'dropped']++
    const c=s.clients[p.client]
    if(c){
      c.status=title;c[ok?'ok':'loss']++
      if(p.kind==='dhcp')c.retry=s.time+(ok?1:6)
    }
    const last=log(ok?'ok':'loss',title,detail,p)
    last.path=p.trail.join(' → ')
  }
  const loss=(p,why,detail)=>finish(p,false,why,detail)
  const reply=(p,title,detail)=>finish(p,true,title,detail)
  function transaction(id,kind){
    const p={id:++s.serial,kind,client:id,at:id,born:s.time,trail:[],done:false}
    s.stats.sent++
    s.packets.push(p)
    return p
  }
  const pending=(id,kind)=>s.packets.some(p=>!p.done&&p.client===id&&(kind==='dhcp'?p.kind==='dhcp':p.kind!=='dhcp'))
  function gateway(n){
    if(!isHost(n))return n.id
    const seg=domain(n.vlan),routers=net.nodes.filter(r=>r.kind==='router')
    const paths=routers.map(r=>seg.search(n.id,r.id)).filter(Boolean).sort((a,b)=>a.length-b.length||a.at(-1)-b.at(-1))
    if(paths.length)return paths[0].at(-1)
    return routers.find(r=>net.links.some(l=>(l.a===r.id||l.b===r.id)&&linkVLANs(l).includes(n.vlan)))?.id||0
  }
  const lan=(from,to,v,broadcast=false)=>({from,to,v,broadcast})
  function route(p,a,b,broadcast=false){
    const left=node(a),right=node(b)
    if(!left||!right)return null
    if(broadcast)return [lan(a,b,node(p.client).vlan,true)]
    if(isHost(left)&&isHost(right)&&left.vlan===right.vlan)return [lan(a,b,left.vlan)]
    const start=gateway(left),end=gateway(right)
    if(!start||!end)return null
    if(dynamic(left)&&!leaseFor(a)?.gateway)return null
    const legs=[]
    if(a!==start)legs.push(lan(a,start,left.vlan))
    if(start!==end)legs.push({from:start,to:end})
    if(end!==b)legs.push(lan(end,b,right.vlan))
    return legs
  }
  function send(p,a,b,stage,broadcast=false){
    if(p.done)return
    p.a=a;p.b=b;p.at=a;p.stage=stage;p.visited=[];p.leg=0;p.tunnel=null
    p.trail=[name(a)]
    p.legs=route(p,a,b,broadcast)
    p.destination=broadcast?'broadcast':address(b)
    p.sent=s.time
    capture.history.begin(p)
    s.clients[p.client].status=stage
    log('send',stage,name(a)+' → '+name(b)+(broadcast?' · broadcast':'')+(p.q?' · '+p.q:''),p)
    if(!p.legs?.length)return loss(p,'Gateway missing','Check VLAN membership, routing and DHCP option 3.')
    if(!p.destination)return loss(p,'No destination address',name(b)+' has no usable lease.')
    p.message=messageInfo(net,p,address)
    p.messageNo=(p.messageNo||0)+1;p.ttl=64
    forward(p)
  }
  function learn(id,v,mac,port){
    const key=fdbKey(id,v,mac),old=s.mac[key]
    s.mac[key]={id,v,mac,port,until:s.time+300}
    if(!old||old.port!==port)s.stats.learned++
  }
  function launch(p,to,leg,reason,destination){
    const l=linkOf(net,p.at,to)
    if(!l||!linkReady(l)){
      const why=!l?'link removed':!l.up?'link down':'MACsec profiles disagree'
      return loss(p,'Stale next hop',sitePort(net,p.at,to)+' cannot forward '+p.stage+' ('+why+').')
    }
    const bytes=(p.kind==='ping'?p.size:300)+(p.tunnel?50:0)
    if(bytes>l.mtu)return loss(p,'Packet exceeds MTU',sitePort(net,p.at,to)+' · '+bytes+' B exceeds '+l.mtu+' B.')
    const v=leg.v||0
    p.flight={from:p.at,to,start:s.time,end:s.time+1,v,mode:l.mode,security:l.secA,bytes,reason}
    if(destination)p.flight.lookup={destination:name(destination),converging:rounds.length>0}
    capture.transmit(p,to)
    const wire=v?'VLAN '+v:p.tunnel?'VXLAN '+p.tunnel.vni:'Routed'
    log('hop',name(p.at)+' → '+name(to),p.stage+' · '+wire+' · '+reason+(secured(l)?' · MACsec':''),p)
  }
  function forward(p){
    const leg=p.legs[p.leg],here=node(p.at)
    if(!leg||!here||!node(leg.to))return loss(p,'Device missing','A forwarding endpoint was removed.')
    const step=p.leg+'/'+(p.tunnel?'t':'p')+'/'+p.at
    if(p.visited.includes(step)||p.visited.length>=72)return loss(p,'Forwarding loop',p.trail.join(' → '))
    p.visited.push(step)
    if(!leg.v||p.tunnel){
      const dst=p.tunnel?.end||leg.to
      const r=routing.tables.get(p.at)?.get(dst)?.first
      if(!r?.via)return loss(p,'No route',name(p.at)+' cannot reach '+name(dst)+' for '+p.stage+'.')
      return launch(p,r.via,{},r.proto+' · metric '+r.metric,dst)
    }
    const seg=domain(leg.v)
    const mac=macFor(node(leg.to),leg.v)
    const entry=!leg.broadcast&&isBridge(here)&&s.mac[fdbKey(here.id,leg.v,mac)]
    const neighbors=seg.adj.get(p.at)||[]
    let to=entry?.port
    if(!to){
      const path=seg.search(p.at,leg.to)||seg.problem(p.at,leg.to).path
      to=path[1]
    }
    const edge=neighbors.find(e=>e.to===to)
    if(!edge)return loss(p,'VLAN '+leg.v+' blocked',seg.problem(p.at,leg.to).why)
    if(edge.tunnel){
      p.tunnel={start:p.at,end:to,vni:here.vni,ttl:64}
      log('control','Encapsulate VNI '+here.vni,name(p.at)+' → '+name(to)+' · outer IPv4 +50 B',p)
      return forward(p)
    }
    const flood=isBridge(here)&&!entry
    if(flood)s.stats.flooded++
    const why=!isBridge(here)?'send':entry?'MAC hit':leg.broadcast?'broadcast':'unknown unicast'
    launch(p,to,leg,why)
    if(flood&&p.flight){
      const last=p.trail.at(-2)
      p.flight.copies=neighbors.filter(e=>e.to!==to&&!e.tunnel&&name(e.to)!==last).map(e=>e.to)
      for(const id of p.flight.copies)capture.transmit(p,id)
    }
  }
  function interrupted(f){
    const l=linkOf(net,f.from,f.to)
    if(!l)return 'link removed'
    if(!l.up)return 'link down'
    if(!linkReady(l))return 'MACsec policy changed (profiles disagree and the port closed)'
    if(l.secA!==f.security)return 'MACsec policy changed during transit'
    if(l.mode!==f.mode)return 'link mode changed from '+f.mode+' to '+l.mode
    if(l.mtu<f.bytes)return 'MTU reduced to '+l.mtu+' B for a '+f.bytes+' B packet'
    if(f.v&&!domain(f.v).adj.get(f.from)?.some(e=>e.to===f.to&&!e.tunnel)){
      const why=domain(f.v).rejection(f.from,f.to)
      return 'VLAN or STP blocked VLAN '+f.v+(why?' ('+why+')':'')
    }
    return ''
  }
  function checkFlight(p){
    const why=interrupted(p.flight)
    if(!why)return true
    const {from,to}=p.flight
    p.flight.problem=why
    loss(p,'Dropped in flight',name(from)+' → '+name(to)+' · '+p.stage+' · '+why)
    return false
  }
  function arrive(p){
    if(!checkFlight(p))return
    const f=p.flight
    capture.history.arrive(p)
    p.flight=null;p.at=f.to;p.trail.push(name(p.at))
    s.stats.forwarded++
    const leg=p.legs[p.leg]
    if(f.v&&isBridge(node(p.at)))learn(p.at,f.v,macFor(node(leg.from),f.v),f.from)
    if(f.v&&f.copies)for(const id of f.copies){
      if(isBridge(node(id))&&domain(f.v).adj.get(f.from)?.some(e=>e.to===id&&!e.tunnel))learn(id,f.v,macFor(node(leg.from),f.v),f.from)
    }
    if(p.tunnel&&p.tunnel.end!==p.at)p.tunnel.ttl=(p.tunnel.ttl??64)-1
    if(!p.tunnel&&node(p.at).kind==='router'&&p.at!==p.b)p.ttl=(p.ttl??64)-1
    if(p.tunnel&&p.tunnel.end===p.at){
      if(node(p.at).vni!==p.tunnel.vni)return loss(p,'VXLAN mismatch',name(p.at)+' received VNI '+p.tunnel.vni+' but expects '+node(p.at).vni+'.')
      if(!domain(leg.v).adj.get(p.tunnel.start)?.some(e=>e.tunnel&&e.to===p.at))return loss(p,'VXLAN mismatch','VLAN '+leg.v+' no longer has matching tunnel membership and discovery at both endpoints.')
      learn(p.at,leg.v,macFor(node(leg.from),leg.v),p.tunnel.start)
      log('control','Decapsulate VNI '+p.tunnel.vni,name(p.at)+' delivers the inner frame.',p)
      p.tunnel=null
    }
    if(!p.tunnel&&p.at===leg.to)p.leg++
    if(p.leg<p.legs.length)return forward(p)
    if(p.destination!=='broadcast'&&p.destination!==address(p.b))return loss(p,'Address changed',name(p.b)+' no longer owns '+p.destination+'.')
    capture.history.delivered(p)
    if(p.kind==='dhcp')return dhcpArrival(p)
    if(p.stage==='Echo request')return send(p,p.b,p.client,'Echo reply')
    if(p.stage==='Echo reply')return reply(p,'Ping reply',name(p.client)+' · '+(s.time-p.born)+' s round trip')
    if(p.stage==='Fetch configuration'||p.stage==='Configuration')return bootArrival(p)
    dnsArrival(p)
  }

  // DHCP bindings belong to the server. A lost ACK does not install them on
  // the client. The lease installed at the client has its own T1 and T2.
  function dhcp(id,phase){
    const c=s.clients[id],pc=node(id),p=transaction(id,'dhcp')
    c.usingDHCP=true
    const prior=leaseFor(id)
    const server=phase==='RENEW'?node(prior?.server):homeServer(net,pc)
    if(server?.kind!=='dhcp')return loss(p,'No DHCP server','Add a server for VLAN '+pc.vlan+'.')
    p.server=server.id
    p.v=pc.vlan
    p.relay=pc.vlan===server.vlan||phase==='RENEW'?0:gateway(pc)
    p.offered=prior?.ip
    if(phase!=='RENEW'&&server.vlan!==pc.vlan&&!p.relay)return loss(p,'Relay missing','No gateway serves VLAN '+pc.vlan+'.')
    dhcpRequest(p,phase)
  }
  function dhcpRequest(p,phase){
    p.request=phase
    p.reply=false
    p.circuit=false
    send(p,p.client,p.relay||p.server,'DHCP '+phase,phase!=='RENEW')
  }
  function dhcpReply(p,response){
    p.reply=true
    p.response=response
    send(p,p.server,p.relay||p.client,'DHCP '+response,!p.relay&&p.request!=='RENEW')
  }
  function dhcpArrival(p){
    const server=node(p.server),pc=node(p.client),c=s.clients[p.client]
    if(!server||!pc)return loss(p,'DHCP endpoint removed','Start discovery again.')
    if(p.b===p.relay){
      const r=node(p.relay)
      if(!r||r.relay==='off')return loss(p,'DHCP relay disabled',name(p.relay)+' stops the broadcast.')
      if(!p.reply){
        p.circuit=r.relay==='circuit'
        log('control','Relay · '+p.request,'giaddr '+vlanIP(p.v)+(p.circuit?' · option 82 added':' · no option 82'),p)
        return send(p,p.relay,p.server,'Relay '+p.request)
      }
      if(p.circuit)log('control','Strip option 82',name(p.relay)+' returns the reply on VLAN '+p.v+'.',p)
      return send(p,p.relay,p.client,'DHCP '+p.response,true)
    }
    if(p.b===p.server){
      if(!server.active)return loss(p,'DHCP unavailable',name(p.server)+' is offline.')
      if(server.pool!==p.v)return loss(p,'No matching scope','The pool does not serve VLAN '+p.v+'.')
      if(server.require82&&!p.circuit&&p.request!=='RENEW')return loss(p,'Option 82 missing','The server requires relay information.')
      const occupied=ip=>Object.values(s.bindings).some(b=>b.client!==p.client&&b.ip===ip&&b.until>s.time)||
        net.nodes.some(n=>isHost(n)&&n!==pc&&address(n.id)===ip)
      const assignment=s.bindings[p.client]
      let ip=assignment?.server===server.id&&assignment.v===p.v&&assignment.until>s.time?assignment.ip:''
      if(!ip)for(let i=server.first;i<=254;i++){
        const candidate=vlanIP(p.v,i)
        if(!occupied(candidate)){ip=candidate;break}
      }
      if(!ip)return loss(p,'Pool exhausted','No unused addresses are left.')
      if(p.request==='DISCOVER'){
        p.offered=ip
        s.bindings[p.client]={client:p.client,server:p.server,ip,v:p.v,until:s.time+60,state:'Offered'}
        return dhcpReply(p,'OFFER')
      }
      if(ip!==p.offered||occupied(ip))return dhcpReply(p,'NAK')
      const dns=server.dnsHost?node(server.dnsHost):defaultDNS(net)
      const boot=server.bootHost?node(server.bootHost):byKind(net,'boot')
      const life=server.lease
      s.bindings[p.client]={client:p.client,server:p.server,v:p.v,ip,until:s.time+life,state:'Bound'}
      p.offer={server:p.server,serverIP:address(p.server),ip,v:p.v,life,gateway:server.gateway?vlanIP(p.v):'',dns:server.resolver&&dns?address(dns.id):'',policy:server.policy,boot:boot?address(boot.id):'',grant:s.time}
      return dhcpReply(p,'ACK')
    }
    if(p.response==='NAK'){
      delete s.leases[p.client]
      return loss(p,'DHCP NAK','The requested address is unavailable. Restart discovery.')
    }
    if(p.response==='OFFER')return dhcpRequest(p,'REQUEST')
    const l=p.offer
    if(!l||l.grant+l.life<=s.time)return loss(p,'Expired ACK','The address is no longer valid.')
    const renewed=!!leaseFor(p.client)
    if(renewed)s.stats.renewed++
    s.leases[p.client]={...l,t1:l.grant+Math.floor(l.life/2),t2:l.grant+Math.floor(l.life*7/8),until:l.grant+l.life}
    c.next=Math.min(c.next,s.time+1)
    reply(p,renewed?'Lease renewed':'Lease acquired',l.ip+' · '+l.life+' s · option 3 '+(l.gateway||'absent')+' · option 6 '+(l.dns||'absent'))
  }
  function findAddress(ip){return ip&&net.nodes.find(n=>(isHost(n)||isL3(n))&&address(n.id)===ip)}
  function lookup(owner,q){
    const entry=s.dns[nameKey(owner,q)]
    return entry&&entry.until>s.time?entry:null
  }
  function storeAnswer(owner,q,value,until,kind){
    if(until>s.time)s.dns[nameKey(owner,q)]={owner,q,value,until,kind}
  }
  function resolve(id,boot=false){
    const p=transaction(id,boot?'ztp':'dns')
    const l=leaseFor(id)
    p.q=boot?'boot.example.net':net.name
    if(boot){
      if(!l)return loss(p,'ZTP needs DHCP','Select DHCP addressing on this client.')
      const profile=['legacy','address'].includes(l.policy)?'legacy':l.policy
      if(node(id).profile!==profile)return loss(p,'Boot options mismatch','Check the client boot agent and DHCP options.')
      p.legacy=profile==='legacy'
      if(l.policy==='address')return startBoot(p,l.boot)
    }
    const cached=lookup(id,p.q)
    if(cached){
      s.stats.hits++
      log('cache','Client cache hit',p.q+' · '+(cached.until-s.time)+' s left',p)
      return completeDNS(p,cached.value,true)
    }
    const dns=l?findAddress(l.dns):defaultDNS(net)
    if(!dns||dns.kind!=='dns')return loss(p,'No resolver',l?'Check the leased option 6 and server address.':'Place a DNS server on the map.')
    p.resolver=dns.id
    send(p,id,p.resolver,'DNS query')
  }
  function completeDNS(p,answer,hit=false){
    if(answer==='NXDOMAIN')return loss(p,'NXDOMAIN',p.q+' is absent'+(hit?' (cached).':'.'))
    if(p.kind==='ztp')return startBoot(p,answer)
    reply(p,hit?'Cached DNS answer':'DNS answer',p.q+' → '+answer)
  }
  function answerFor(server,q){
    let value=server.record==='target'?address(server.answerHost):server.record==='boot'&&byKind(net,'boot')?address(byKind(net,'boot').id):'192.0.2.80'
    if(!value||server.record==='missing'||server.zoneName!==q||!q.endsWith('.example.net'))value='NXDOMAIN'
    return {value,ttl:value==='NXDOMAIN'?60:server.ttl}
  }
  function answerClient(p,answer,until){
    p.answer=answer
    p.until=until
    return send(p,p.resolver,p.client,'DNS reply')
  }
  function iterate(p){
    const roles=[['root','net.'],['tld','example.net.'],['auth',p.q]]
    const i=lookup(p.resolver,'example.net.')?2:lookup(p.resolver,'net.')?1:0
    const [next,zone]=roles[i]
    const server=role(net,next)
    if(!server)return loss(p,'DNS referral missing','Add a DNS server with role '+next+'.')
    p.upstream=server.id;p.zone=zone;p.role=next
    p.askNS=i<2&&node(p.resolver).minimize
    const question=p.askNS?zone+' NS':p.q+' A'
    send(p,p.resolver,server.id,'Ask '+name(server.id)+' · '+question)
  }
  function dnsArrival(p){
    const r=node(p.resolver)
    if(p.b===p.client){
      storeAnswer(p.client,p.q,p.answer,p.until,'Client')
      return completeDNS(p,p.answer)
    }
    if(!node(p.b)?.active)return loss(p,'DNS unavailable',name(p.b)+' is offline.')
    if(p.b!==p.resolver){
      const owner=node(p.b)
      if(owner.role!==p.role)return loss(p,'DNS role changed','The upstream server no longer handles this question.')
      p.rr=p.role==='auth'?answerFor(owner,p.q):{value:p.role==='root'?'.net servers':'example.net servers',ttl:p.role==='root'?900:300}
      return send(p,owner.id,p.resolver,p.role==='auth'?'Authoritative answer':'DNS referral')
    }
    if(!r||!['resolver','local'].includes(r.role))return loss(p,'Recursion unavailable','Choose a recursive or local resolver.')
    if(p.rr){
      const {value,ttl}=p.rr
      storeAnswer(r.id,p.zone,value,s.time+ttl,p.role==='auth'?'Resolver':'Delegation')
      log('cache','Cache '+p.zone,name(r.id)+' · '+ttl+' s',p)
      p.rr=null
      if(p.role!=='auth')return iterate(p)
      return answerClient(p,value,s.time+ttl)
    }
    if(r.role==='local'){
      const rr=answerFor(r,p.q)
      return answerClient(p,rr.value,s.time+rr.ttl)
    }
    const hit=lookup(r.id,p.q)
    if(hit){
      s.stats.hits++
      log('cache','Resolver cache hit',name(r.id)+' · '+(hit.until-s.time)+' s left',p)
      return answerClient(p,hit.value,hit.until)
    }
    iterate(p)
  }
  function startBoot(p,ip){
    const target=findAddress(ip)
    if(target?.kind!=='boot')return loss(p,'Wrong boot address','No boot server at '+(ip||'the supplied address')+'.')
    send(p,p.client,target.id,'Fetch configuration')
  }
  function bootArrival(p){
    if(p.b!==p.client){
      const server=node(p.b)
      if(!server.active)return loss(p,'Boot server offline',name(p.b)+' did not serve the configuration.')
      p.trusted=p.legacy||server.trust==='valid'
      return send(p,p.b,p.client,'Configuration')
    }
    if(!p.trusted)return loss(p,'ZTP verification failed','Check simulated service identity and signature.')
    s.clients[p.client].booted=true
    reply(p,'Configured',p.legacy?'Legacy file received.':'Service and signature verified.')
  }
  function ping(n){
    const p=transaction(n.id,'ping')
    const target=n.liveTarget?node(n.liveTarget):byKind(net,'boot')||defaultDNS(net)||net.nodes.find(x=>isHost(x)&&x!==n)||net.nodes.find(isL3)
    if(!target)return loss(p,'No ping target','Choose a reachable peer.')
    p.size=net.bytes
    send(p,n.id,target.id,'Echo request')
  }
  function generate(n,force=false){
    if(!activeClient(n))return
    const id=n.id,c=s.clients[id],l=leaseFor(id)
    if(dynamic(n)){
      if(!pending(id,'dhcp')&&(force||s.time>=c.retry)){
        if(!l)dhcp(id,'DISCOVER')
        else if(force&&n.liveProfile==='lease'||s.time>=l.t1)dhcp(id,s.time>=l.t2?'REBIND':'RENEW')
      }
      if(!l)return
    }
    if(!force&&s.time<c.next||pending(id,'app')||n.liveProfile==='lease')return
    const mode=n.liveProfile
    c.next=s.time+n.liveEvery
    if(mode==='ztp'){
      if(!c.booted||force)resolve(id,true)
      return
    }
    const query=mode==='dns'||mode==='mix'&&!!(l?.dns||defaultDNS(net))&&c.cycles%2===0
    c.cycles++
    if(query)resolve(id)
    else ping(n)
  }

  function expire(){
    for(const [k,l] of Object.entries(s.leases)){
      if(l.until<=s.time){
        delete s.leases[k]
        const c=s.clients[k]
        c.retry=s.time;c.status='Expired';c.booted=false
        s.stats.expired++
        log('loss','Lease expired',name(k)+' must stop using '+l.ip+'.',{client:+k,kind:'dhcp'})
        for(const p of s.packets)if(!p.done&&p.client===+k)loss(p,'Lease expired',p.stage+' interrupted')
      }else if(l.t1===s.time||l.t2===s.time){
        const rebind=l.t2===s.time
        if(rebind)for(const p of s.packets)if(!p.done&&p.client===+k&&p.kind==='dhcp')loss(p,'T1 unanswered','Rebind with a broadcast.')
        s.clients[k].retry=s.time
        log('control',rebind?'T2 · rebinding':'T1 · renewal',name(k)+' · '+l.ip,{client:+k,kind:'dhcp'})
      }
    }
    for(const [k,v] of Object.entries(s.bindings))if(v.until<=s.time)delete s.bindings[k]
    for(const [k,d] of Object.entries(s.dns))if(d.until<=s.time){
      delete s.dns[k];log('cache','DNS entry expired',name(d.owner)+' · '+d.q,null,d.owner)
    }
    for(const [k,m] of Object.entries(s.mac))if(m.until<=s.time){
      delete s.mac[k];log('control','MAC aged out',name(m.id)+' · '+m.mac+' · VLAN '+m.v,null,m.id)
    }
    for(const [k,time] of Object.entries(s.hold))if(time<=s.time){
      delete s.hold[k];domains.clear()
      log('control','STP forwarding','VLAN '+k.split('/')[0]+' · '+k.split('/')[1]+' now admits frames.')
    }
  }
  // Store only the topology at the beginning of each outstanding routing
  // edit. Rebuilding the same rounds on reload preserves stale lookups and
  // overlapping failures without serializing every router's table per frame.
  const policy=({id,protos,area,level,asn,group,statics})=>JSON.stringify([id,protos,area,level,asn,group,statics])
  const core=n=>JSON.stringify([n.nodes.filter(isL3).map(policy),n.links.filter(l=>l.mode==='routed')])
  function schedule(old,now,time){
    if(core(old)===core(now))return
    const devices=now.nodes.filter(isL3),final=siteRoutes(now)
    if(devices.length===routing.tables.size&&devices.every(n=>routing.tables.has(n.id))&&routeChanges(routing,final).length){
      const local=devices.filter(n=>policy(n)!==policy(nodeOf(old,n.id))).map(n=>n.id)
      const edits=editFrames(routing,final,devices,local)
      if(edits.length){
        history.push({time,before:JSON.stringify(old)})
        routing=edits[1].model;rounds=edits.slice(2);nextRound=time+1
        return
      }
    }
    routing=final;rounds=[];history=[]
  }
  function takeRound(){
    const r=rounds.shift()
    routing=r.model
    nextRound+=2
    control=r.kind==='learn'?r.mail.map(m=>[m.from,m.to]):[]
    if(!rounds.length)history=[]
    return r
  }
  if(restored&&history.length){
    try{
      const edits=history.map(e=>({time:e.time,before:parseSite(e.before)}))
      history=[]
      routing=siteRoutes(edits[0].before)
      const replay=time=>{
        while(rounds.length&&nextRound<=time)takeRound()
        if(nextRound!==time+2)control=[]
      }
      edits.forEach(({time,before},i)=>{
        if(!clockValue(time)||time>s.time||time<edits[i-1]?.time)throw Error('Invalid routing time')
        replay(time);control=[]
        schedule(before,edits[i+1]?.before||net,time)
      })
      replay(s.time)
    }catch{
      routing=siteRoutes(net);rounds=[];history=[];control=[]
    }
  }
  function updateRoutes(){
    control=[]
    if(!rounds.length||nextRound>s.time)return
    const r=takeRound()
    const actors=r.actors.map(name).join(', ')
    if(r.kind==='learn'){
      for(const m of r.mail)capture.update(m,routing)
      for(const m of r.mail)log('control',m.mode+' update',name(m.from)+' → '+name(m.to),null,m.to)
    }else if(r.kind==='install'){
      for(const c of r.changes){
        const via=row=>row.first?name(row.first.via)+' · '+row.first.metric:'unreachable'
        log('control',name(c.id)+' updates '+name(c.dst),via(c.old)+' → '+via(c.row),null,c.id)
      }
    }else if(r.kind==='detect')log('control','Local detection',actors)
    else log('control',r.kind==='limit'?'Update limit':'Routes settled','Forwarding now uses the final route tables.')
  }
  function advance(seconds=1){
    for(let i=0;i<seconds;i++){
      s.time++
      expire()
      updateRoutes()
      capture.tick(routing)
      for(const p of s.packets)if(!p.done&&p.flight.end<=s.time)arrive(p)
      for(const n of net.nodes)if(n.kind==='pc')generate(n)
      s.packets=s.packets.filter(p=>!p.done)
    }
  }
  function burst(id=0){
    for(const n of net.nodes)if(n.kind==='pc'&&(!id||n.id===id))generate(n,true)
    s.packets=s.packets.filter(p=>!p.done)
  }
  function change(next,title='Configuration changed'){
    const old=net
    net=copy(next);domains.clear();control=[]
    log('edit',title,'Existing packets keep their position. Future hops use current state.')
    const vlans=new Set([...net.nodes,...old.nodes].filter(isHost).map(n=>n.vlan))
    for(const v of vlans){
      const a=treeFor(old,v),b=treeFor(net,v)
      for(const [k,edge] of b.ports){
        if(!edge.blocked&&a.ports.get(k)?.blocked){
          const rapid=[edge.designated,edge.peer].every(id=>node(id).tree==='rapid')
          s.hold[v+'/'+k]=s.time+(rapid?3:30)
          log('control',rapid?'Rapid STP · syncing':'STP · learning',sitePort(net,edge.peer,edge.designated)+' · VLAN '+v)
        }
      }
      // Invalidate learned directions on a changed tree, keeping unrelated VLANs.
      const oldList=[...a.ports].filter(([,e])=>!e.blocked).map(([k])=>k)
      const newList=[...b.ports].filter(([,e])=>!e.blocked).map(([k])=>k)
      if(oldList.join(',')!==newList.join(',')){
        for(const [key,m] of Object.entries(s.mac))if(m.v===v)delete s.mac[key]
      }
    }
    for(const [key,m] of Object.entries(s.mac)){
      if(!node(m.id)||!node(m.port)||!domain(m.v).adj.get(m.id)?.some(e=>e.to===m.port))delete s.mac[key]
    }
    for(const [key,d] of Object.entries(s.dns)){
      const n=node(d.owner)
      if(!n||n.kind==='dns'&&n.role!==nodeOf(old,n.id)?.role)delete s.dns[key]
    }
    for(const id of Object.keys(s.clients)){
      const pc=node(id),prev=nodeOf(old,+id)
      if(pc?.kind!=='pc'||pc.vlan!==prev?.vlan||pc.liveAddress!==prev?.liveAddress){
        for(const p of s.packets)if(!p.done&&p.client===+id)loss(p,'Client changed','The source interface was removed or readdressed.')
        delete s.clients[id];delete s.leases[id];delete s.bindings[id]
        for(const [k,d] of Object.entries(s.dns))if(d.owner===+id)delete s.dns[k]
      }else if(pc.liveProfile!==prev.liveProfile||pc.liveEvery!==prev.liveEvery||pc.profile!==prev.profile){
        s.clients[id].next=s.time+1;s.clients[id].booted=false
      }
    }
    register()
    for(const p of s.packets)if(!p.done){
      const ids=[p.a,p.b,p.client,p.server,p.relay,p.resolver,p.tunnel?.start,p.tunnel?.end,...p.legs.flatMap(l=>[l.from,l.to])]
      if(ids.some(id=>id&&!node(id)))loss(p,'Device removed',p.stage+' could not finish.')
      else checkFlight(p)
    }
    s.packets=s.packets.filter(p=>!p.done)
    schedule(old,net,s.time)
    capture.sync()
  }
  function flush(which,id=0){
    if(which==='leases'){
      for(const key of Object.keys(s.clients))if(!id||+key===id){
        delete s.leases[key];delete s.bindings[key]
        s.clients[key].retry=s.time;s.clients[key].booted=false
        for(const p of s.packets)if(!p.done&&p.client===+key)loss(p,'Lease reset','The client is restarting.')
      }
      s.packets=s.packets.filter(p=>!p.done)
    }else if(which==='dns'||which==='mac')s[which]={}
    log('edit',which==='leases'?'Restart DHCP':which==='dns'?'DNS caches cleared':'MAC tables cleared',id?name(id):'All devices')
  }
  if(!restored)log('control','Simulation ready','Connections and services use simulated time.')
  function save(){
    return JSON.stringify({version:1,graph:signature(net),state:s,history})
  }
  return {state:s,capture,restored,advance,change,burst,flush,save,address,dynamic,
    routes:()=>routing,tree:v=>domain(v).tree,updates:()=>rounds.length,control:()=>control}
}
