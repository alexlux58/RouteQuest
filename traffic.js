// Deterministic packet walk. A new test has empty learned state. Each event
// snapshots only the state visible at that step. No network I/O is performed.
import {prefix} from './engine.js'
import {linkOf,nodeOf,otherEnd,walkRoute,routeChanges,peerIP} from './topology.js'
import {failureFrames,editFrames} from './convergence.js'
import {canBridge,isBridge,isHost,isL3,siteName,siteIP,siteMac,sitePort,siteKey,siteVlan,vlanIP,backbone,siteRoutes,segment,secured,linkReady} from './fabric.js'

const ports=(path)=>path.slice(1).map((id,i)=>[path[i],id])
const arrow=(net,p)=>p.map(id=>siteName(net,id)).join(' → ')
const routeNames=(net,row)=>row?.first?row.first.proto+' via '+siteName(net,row.first.via)+' · '+row.first.metric:'No route'
const labelTree=(net,t,id)=>{
  const row=t.table.get(id)
  return row?siteName(net,row.root)+(row.parent?' via '+siteName(net,row.parent)+' · '+row.cost:' · root'):'—'
}
const role=(net,t,k)=>{
  const port=t.ports.get(k)
  return port?siteName(net,port.designated)+' designated · '+siteName(net,port.peer)+' '+port.role.toLowerCase():'Inactive'
}
function deviceState(net,tree){
  const data=new Map()
  for(const n of net.nodes){
    if(isHost(n))data.set(n.id+'|Interface','VLAN '+n.vlan+' · '+siteIP(n)+'/24')
    if(isBridge(n))data.set(n.id+'|STP · VLAN '+tree.v,labelTree(net,tree,n.id))
    if(isL3(n))data.set(n.id+'|Loopback',prefix(n.id))
    if(n.active!==undefined)data.set(n.id+'|Service',n.active?'Listening':'Stopped')
  }
  for(const l of net.links){
    const port=tree.ports.get(siteKey(l))
    for(const id of [l.a,l.b]){
      const peer=siteName(net,otherEnd(l,id))
      const status=!l.up?'Down':!linkReady(l)?'MACsec closed':port?(port.designated===id?'Designated':port.role)+(port.blocked&&port.peer===id?' · discarding':' · forwarding'):
        l.mode==='access'?'Access · '+l.access:l.mode==='trunk'?'Trunk · '+l.vlans:'Routed'
      data.set(id+'|Port → '+peer,status)
    }
  }
  return data
}
function transaction(net,frozen=null,snapshot=null){
  const addresses=new Map()
  const node=id=>nodeOf(net,id),name=id=>siteName(net,id),ip=id=>addresses.get(id)||siteIP(node(id))
  const from=net.source,src=node(from),dest=net.dest,dst=node(dest)
  const model=frozen||siteRoutes(net),domains=new Map(),log=[],anchors=[]
  const domain=v=>{if(!domains.has(v))domains.set(v,segment(net,v,snapshot));return domains.get(v)}
  const tree=domain(siteVlan(net)).tree
  let data=deviceState(net,tree),delta=[],phase='Test',ok=false
  function learn(id,k,value){
    const key=id+'|'+k
    if(data.get(key)===value)return
    if(!delta.length)data=new Map(data)
    data.set(key,value)
    delta.push(key)
  }
  function record(a,b,title,note,fields={},kind='wire',tracks=a===b?[]:[[a,b]]){
    log.push({a,b,title,note,fields,kind,tracks,data,delta,phase,tree,model})
    delta=[]
  }
  const local=(at,title,note,fields={})=>record(at,at,title,note,fields,'local')
  const halted=Symbol('stop')
  function drop(at,title,note,fields={}){
    if(at)learn(at,'Last failure',title)
    record(at,at,title,note,fields,'drop')
    throw halted
  }
  function success(at,title,note,fields={}){
    ok=true
    record(at,at,title,note,fields,'ok')
  }
  const setup=new Set(),counters=new Map(),learned=new Map(),cache=new Set()
  let tunnelCount=0
  function send(a,b,msg,info,note,fields,bytes=0,receive=null){
    const l=linkOf(net,a,b)
    if(!l?.up)drop(a,'Link down',sitePort(net,a,b)+' cannot carry '+msg+'.')
    const extra={}
    if(bytes>l.mtu)drop(a,'Packet exceeds MTU',sitePort(net,a,b)+' allows '+l.mtu+' bytes. This packet needs '+bytes+' with fragmentation disabled.',{Packet:bytes+' B','IP MTU':l.mtu+' B',DF:'Set'})
    if(secured(l)){
      const k=siteKey(l)
      if(!linkReady(l))drop(a,'MACsec port closed','The two ends require different profiles. Match them to admit data.')
      if(!setup.has(k)){
        setup.add(k)
        learn(a,'MACsec → '+name(b),'Secured · association 0')
        learn(b,'MACsec → '+name(a),'Secured · association 0')
        record(a,b,'MACsec · MKA agreement','The neighbors use the same simulated profile. MACsec Key Agreement establishes a transmit and receive association on this hop.',{Profile:l.secA,'Controlled port':'Open',Protection:'Confidentiality + integrity'},'control',[[a,b],[b,a]])
      }
      const dir=a+'-'+b,pn=(counters.get(dir)||0)+1
      counters.set(dir,pn)
      extra.MACsec='0x88e5 · association 0 · packet '+pn
      extra.Capture='Inner fields below are endpoint views. The protected wire hides the payload.'
      learn(a,'Protected → '+name(b),pn+' transmitted')
      learn(b,'Validated ← '+name(a),pn+' accepted')
    }
    receive?.()
    record(a,b,msg,note,{Hop:name(a)+' → '+name(b),...extra,...info,...fields})
  }
  function core(a,b,msg,info,size=0,outer=false){
    if(a===b)return
    if(!anchors.length)anchors.push(a,b)
    const walk=walkRoute(model,a,b)
    for(const {from:u,to:v,route:r} of walk.hops){
      const via=peerIP(u,v)
      learn(u,'Forward to '+prefix(b),name(v)+' · '+r.proto+' · '+r.metric)
      send(u,v,msg,info,`${name(u)} looks up ${prefix(b)}${outer?' for the outer packet':' as the remote gateway'}. ${r.proto} selects ${name(v)} via ${via}.`,
        {'Route anchor':prefix(b),Next:via,Route:r.proto+' · metric '+r.metric,'TTL action':'One routed hop'},size)
    }
    if(!walk.ok){
      const at=walk.path.at(-1)||a
      if(walk.reason==='down')drop(at,'Stale next hop',name(at)+' still forwards to '+name(model.tables.get(at).get(b).first.via)+'. This link cannot carry the packet at this step.',{Lookup:prefix(b),Flow:msg})
      const bad=net.links.find(l=>l.mode==='routed'&&l.up&&!linkReady(l)&&(l.a===at||l.b===at))
      drop(at,walk.reason==='loop'?'Routing loop':'No route to '+name(b),bad?'MACsec closed on '+sitePort(net,bad.a,bad.b)+'. Check the profiles.':name(at)+' cannot reach '+prefix(b)+'. Inspect its routing table, adjacencies and the return path.',{Lookup:prefix(b),Flow:msg})
    }
  }
  const mac=(id,v)=>isL3(node(id))&&!isBridge(node(id))?'02:01:'+Math.floor(v/256).toString(16).padStart(2,'0')+':'+(v%256).toString(16).padStart(2,'0')+':00:'+id.toString(16).padStart(2,'0'):siteMac(id)
  function bridge(a,b,v,msg,info={},size=0,broadcast=false,unknown=false){
    if(a===b)return
    const seg=domain(v),found=seg.search(a,b)
    const problem=found?null:seg.problem(a,b),path=found||problem.path
    const sm=mac(a,v),dm=broadcast?'ff:ff:ff:ff:ff:ff':mac(b,v)
    const header={'Source MAC':sm,'Destination MAC':dm,'VLAN':v}
    for(const [u,w] of ports(path)){
      const edge=seg.adj.get(u).find(e=>e.to===w)
      const sw=isBridge(node(u)),entry=learned.get([u,v,dm].join('/'))
      const flooding=sw&&(broadcast||!entry)
      const prior=path[path.indexOf(u)-1]
      const copies=flooding?seg.adj.get(u).filter(e=>e.to!==prior&&!e.tunnel).map(e=>e.to):[]
      const action=!sw?'Send':broadcast?'Broadcast':!entry?'Unknown unicast flood':'Known unicast'
      let why=sw?`${name(u)} ${flooding?'floods eligible ports in VLAN '+v:'uses its MAC table to select '+name(w)}.`:name(u)+' sends '+msg+' toward '+name(b)+'.'
      if(flooding&&copies.some(i=>i!==w)){
        const more=copies.filter(i=>i!==w)
        why+=' Other copies leave toward '+more.map(name).join(', ')+'.'
      }
      const details={...info,...header,Forwarding:action}
      const learnSource=()=>{
        if(isBridge(node(w))){
          const key=[w,v,sm].join('/')
          learned.set(key,u)
          learn(w,'MAC · '+v+' · '+sm,(edge.tunnel?'Tunnel to ':'Port to ')+name(u))
        }
      }
      if(edge.tunnel){
        const left=node(u),right=node(w)
        tunnelCount++
        const vni=left.vni,method=left.discovery==='evpn'?(broadcast||unknown?'EVPN type 3 · replication':'EVPN type 2 · remote MAC'):'Static replication list'
        const hdr={'Tunnel':ip(u)+' → '+ip(w),'UDP destination':4789,VNI:vni,Discovery:method,'Inner Ethernet':sm+' → '+dm,'Inner message':msg,'Outer IP size':(size||300)+50+' B'}
        learn(u,'VNI '+vni,method+' · '+ip(w))
        local(u,'VXLAN · encapsulate',`${name(u)} maps VLAN ${v} to VNI ${vni}. An untagged inner frame gains 50 bytes with the outer IPv4, UDP and VXLAN headers and inner Ethernet header.`,hdr)
        core(u,w,'VXLAN · '+msg,hdr,(size||300)+50,true)
        learnSource()
        learn(w,'VNI '+vni,'Deliver to VLAN '+right.vlan)
        local(w,'VXLAN · decapsulate',name(w)+' accepts the VNI, removes the tunnel headers and inspects the original frame.',details)
      }else{
        const l=edge.link
        const tag=l.mode==='trunk'&&l.nativeA!==v?'802.1Q · '+v:'Untagged'
        if(isBridge(node(w)))why+=' '+name(w)+' learns the source on ingress.'
        send(u,w,msg,details,why,{Wire:tag,...(flooding?{'Flood ports':copies.map(name).join(', ')||'Tunnel'}:{})},size,learnSource)
        if(flooding&&copies.some(i=>i!==w))log.at(-1).tracks.push(...copies.filter(i=>i!==w).map(i=>[u,i]))
      }
    }
    if(problem)drop(problem.at,'VLAN '+v+' unreachable',problem.why,{'Attempted message':msg,'Intended peer':name(b)})
  }
  function gateway(n){
    if(!isHost(n))return n.id
    const s=domain(n.vlan),routers=net.nodes.filter(r=>r.kind==='router')
    const best=routers.map(r=>s.search(n.id,r.id)).filter(Boolean).sort((a,b)=>a.length-b.length||a.at(-1)-b.at(-1))[0]
    if(best)return best.at(-1)
    // Preserve the intended local attachment even across a failed last hop.
    // The actual Ethernet walk will stop at the first unavailable port.
    if(routers.length){
      const intended=segment({...net,links:net.links.map(l=>l.mode==='routed'?l:{...l,up:true,secB:l.secA,mode:'access',access:n.vlan})},n.vlan)
      const nearest=routers.map(r=>intended.search(n.id,r.id)).filter(Boolean).sort((a,b)=>a.length-b.length)[0]
      return nearest?.at(-1)||routers[0].id
    }
    drop(n.id,'Gateway missing','Connect a router to VLAN '+n.vlan+' to reach a different subnet.')
  }
  function arp(a,b,v){
    const key=[v,a,b].join('/')
    if(cache.has(key))return
    const ipFor=id=>isHost(node(id))?ip(id):vlanIP(v)
    const target=ipFor(b),source=ipFor(a)
    bridge(a,b,v,'ARP · who has '+target+'?',{Protocol:'ARP request',Sender:source,Target:target},0,true)
    learn(b,'ARP · '+source,mac(a,v))
    bridge(b,a,v,'ARP · reply',{Protocol:'ARP reply',Sender:target,Hardware:mac(b,v)})
    learn(a,'ARP · '+target,mac(b,v))
    local(a,'Neighbor resolved',name(a)+' can now address the frame to '+mac(b,v)+'.',{Neighbor:target})
    cache.add(key);cache.add([v,b,a].join('/'))
  }
  function deliver(a,b,msg,info={},size=0,resolve=false){
    const left=node(a),right=node(b)
    const fields={IP:ip(a)+' → '+ip(b),...info}
    if(isHost(left)&&isHost(right)&&left.vlan===right.vlan){
      if(resolve)arp(a,b,left.vlan)
      bridge(a,b,left.vlan,msg,fields,size)
      return
    }
    const ingress=gateway(left),egress=gateway(right)
    if(a!==ingress){
      if(resolve)arp(a,ingress,left.vlan)
      bridge(a,ingress,left.vlan,msg,fields,size)
    }
    core(ingress,egress,msg,fields,size)
    if(b!==egress){
      if(resolve)arp(egress,b,right.vlan)
      if(ingress===egress&&a!==ingress)local(egress,'Route between VLANs',name(egress)+' removes the incoming frame, decrements IP TTL and builds a new Ethernet header.',{Ingress:left.vlan,Egress:right.vlan,Destination:ip(b)})
      bridge(egress,b,right.vlan,msg,fields,size)
    }
  }
  function checkService(n,what){
    if(!n?.active)drop(n?.id||from,what+' unavailable',(n?name(n.id)+' received the request but the service is disabled.':'Place a '+what+' on the map.'))
  }
  const byRole=role=>net.nodes.find(n=>n.kind==='dns'&&n.role===role)
  const boot=net.nodes.find(n=>n.kind==='boot')
  function resolveDNS(dns,repeat=net.repeat,q=net.name){
    phase='DNS'
    if(!dns)drop(from,'Missing DNS server','Place a DNS server and enable DHCP option 6 for named boot services.')
    const resolver=dns.id
    let time=0
    let expiry=0,answer=''
    for(const pass of (repeat?[0,repeat]:[0])){
      time=pass
      if(time){
        if(time>=expiry)learn(resolver,'DNS · '+q,'Expired')
        for(const [zone,ttl] of [['net.',900],['example.net.',300]])if(time>=ttl&&dns.role==='resolver')learn(resolver,'NS · '+zone,'Expired')
        local(resolver,'Advance '+time+' seconds','The client repeats the same question. Delegations and address records age independently.')
      }
      const question={Transport:'UDP 53000 → 53',Question:q+' IN A',RD:1}
      deliver(from,resolver,'DNS · recursive request',question)
      checkService(dns,'DNS')
      if(['root','tld','auth'].includes(dns.role))drop(resolver,'Recursion unavailable','Choose a local server or recursive resolver for the client.')
      if(time&&expiry>time){
        local(resolver,'DNS · cache hit','Answer directly from cache. The remaining lifetime is '+(expiry-time)+' seconds.',{TTL:expiry-time})
      }else{
        let owner=dns
        if(dns.role==='resolver'){
          const chain=[['root','net.',900],['tld','example.net.',300],['auth',q,0]]
          for(const [type,zone,ttl] of chain){
            if(time&&time<ttl)continue
            const target=byRole(type)
            if(!target)drop(resolver,'Missing '+({root:'root',tld:'TLD',auth:'authoritative'})[type]+' server','Add a DNS server and change its role. The resolver needs the next referral.')
            const query=ttl&&dns.minimize?zone+' IN NS':q+' IN A'
            deliver(resolver,target.id,'DNS · ask '+name(target.id),{Question:query,RD:0,Transport:'UDP → 53'})
            checkService(target,'DNS')
            if(ttl){
              const next=byRole(type==='root'?'tld':'auth')
              const glue=next?ip(next.id):'Unconfigured'
              deliver(target.id,resolver,'DNS · referral for '+zone,{Authority:zone+' NS',Glue:glue,TTL:ttl})
              learn(resolver,'NS · '+zone,glue+' · '+ttl+' s')
              local(resolver,'Cache the delegation','The resolver keeps the referral and glue independently of the final answer.')
            }else owner=target
          }
        }
        const miss=owner.record==='missing'||!q.endsWith('.example.net')||owner.zoneName!==q||owner.record==='target'&&!owner.answerHost
        answer=miss?'NXDOMAIN':owner.record==='target'?ip(owner.answerHost):owner.record==='boot'&&boot?ip(boot.id):'192.0.2.80'
        expiry=time+(miss?60:owner.ttl)
        if(owner!==dns)deliver(owner.id,resolver,'DNS · authoritative reply',{AA:1,Result:answer,TTL:expiry-time})
        learn(resolver,'DNS · '+q,answer+' · '+(expiry-time)+' s')
        local(resolver,owner===dns?'Read the local zone':'Cache the answer',q+' → '+answer+'. The record lifetime is '+(expiry-time)+' seconds.',{Owner:name(owner.id),TTL:expiry-time})
      }
      deliver(resolver,from,'DNS · client reply',{Transport:'UDP 53 → 53000',Result:answer,TTL:expiry-time})
      learn(from,'DNS answer',q+' → '+answer)
      if(answer==='NXDOMAIN')drop(from,'NXDOMAIN','The DNS exchange completed. The requested name is absent from the zone.')
    }
    return answer
  }

  function lease(server){
    phase='DHCP'
    const s=server.id,v=src.vlan
    const relay=server.vlan!==v?gateway(src):0
    const policy=node(relay)?.relay,insert=policy==='circuit'
    const giaddr=relay?vlanIP(v):'0.0.0.0'
    const addr=vlanIP(v,server.first+src.id-1)
    const dns=server.dnsHost?node(server.dnsHost):byRole('resolver')||byRole('local')
    const opt82=insert?{'82 · circuit':name(relay)+' / VLAN '+v}:{}
    const t1=Math.floor(server.lease/2),t2=Math.floor(server.lease*7/8)
    const vendor=src.profile==='vendor'?'RQ-Vendor':src.profile==='legacy'?'RQ-TFTP':'RQ-Secure'
    const bootName='boot.example.net'
    let endpoint=server.policy==='address'&&server.bootHost?node(server.bootHost):boot
    const offered={
      secure:{'143 · Redirect':'https://'+bootName+'/ztp'},
      address:endpoint?{'150 · TFTP':ip(endpoint.id),'67 · File':'branch.cfg'}:{},
      legacy:{'66 · Server':bootName,'67 · File':'branch.cfg'},
      vendor:src.profile==='vendor'?{'43 · Vendor':'URL=https://'+bootName+'/branch.cfg'}:{},none:{}
    }[server.policy]
    const opts={'1 · Mask':'255.255.255.0',...(server.gateway?{'3 · Router':vlanIP(v)}:{}),...(server.resolver&&dns?{'6 · DNS':ip(dns.id)}:{}),
      '51 · Lease':server.lease,'54 · Server':ip(s),'58 · T1':t1,'59 · T2':t2,...offered}
    const request={'61 · ID':siteMac(from),'60 · Class':vendor,'55 · Requested':'1, 3, 6, 51, 58, 59, '+({secure:'143',legacy:'66, 67, 150',vendor:'43'})[src.profile]}
    learn(from,'Lease','INIT · 0.0.0.0')
    local(from,'Start without an address','The client broadcasts on VLAN '+v+'. A router needs a relay to reach another subnet.',{Client:siteMac(from)})
    function client(type,code,extra={}){
      const fields={'53 · Message':code+' · '+type,...request,...extra}
      bridge(from,relay||s,v,'DHCP · '+type,{Transport:'UDP 68 → 67',IP:'0.0.0.0 → 255.255.255.255',giaddr:'0.0.0.0',...fields},0,true)
      if(relay){
        if(policy==='off')drop(relay,'DHCP relay disabled','The broadcast stops at '+name(relay)+'. Enable its relay for the remote server.')
        learn(relay,'Relay VLAN '+v,'giaddr '+giaddr+' → '+ip(s))
        local(relay,'Relay the broadcast','The relay sets giaddr to identify the client subnet.'+(insert?' Option 82 identifies the ingress circuit.':' No circuit information is added.'),{giaddr,...opt82})
        deliver(relay,s,'Relay · '+type,{Transport:'UDP 67 → 67',IP:giaddr+' → '+ip(s),giaddr,...opt82,...fields})
      }
      checkService(server,'DHCP')
      if(server.pool!==v)drop(s,'No matching scope','The DHCP pool serves VLAN '+server.pool+'. The client needs VLAN '+v+'.',{giaddr})
      if(server.require82&&!insert)drop(s,'Option 82 required','The server requires a trusted relay circuit. No option 82 arrived.',{giaddr})
      if(net.nodes.some(n=>isHost(n)&&n!==src&&ip(n.id)===addr))drop(s,'Lease address in use','Change the pool start or host address. '+addr+' is assigned to another device.')
    }
    function reply(type,code){
      const fields={'53 · Message':code+' · '+type,yiaddr:addr,giaddr,...opts}
      if(relay){
        deliver(s,relay,'DHCP · '+type,{Transport:'UDP 67 → 67',IP:ip(s)+' → '+giaddr,...fields,...opt82})
        if(insert)local(relay,'Strip option 82','The server echoed the circuit. The relay removes it before delivery.',opt82)
      }
      bridge(relay||s,from,v,'DHCP · '+type,{Transport:'UDP 67 → 68',IP:ip(s)+' → 255.255.255.255',...fields},0,true)
    }
    client('DISCOVER',1)
    learn(s,'Offer · '+name(from),addr)
    local(s,'Choose the scope','The simulated server reserves a distinct slot for this client in '+vlanIP(v,0)+'/24.',opts)
    reply('OFFER',2)
    learn(from,'Lease','SELECTING · '+addr)
    client('REQUEST',3,{'50 · Requested IP':addr,'54 · Selected server':ip(s)})
    learn(s,'Lease · '+name(from),addr+' · '+server.lease+' s')
    reply('ACK',5)
    addresses.set(from,addr)
    learn(from,'Interface','VLAN '+v+' · '+addr+'/24')
    learn(from,'Lease','BOUND · '+server.lease+' s')
    learn(from,'Gateway',opts['3 · Router']||'None')
    learn(from,'DNS server',opts['6 · DNS']||'None')
    local(from,'Install the lease','The client can now use '+addr+'. Lease success does not guarantee a usable boot service.',opts)
    if(net.flow==='dhcp'&&net.renew!=='bind'){
      learn(from,'Lease','RENEWING')
      local(from,'T1 · '+t1+' s','Request more time directly from the original server. Options 50 and 54 are absent.')
      if(relay&&!server.gateway)drop(from,'No gateway for renewal','Option 3 is missing. The client has no route to the remote server.')
      deliver(from,s,'DHCP · renew',{Transport:'UDP 68 → 67',ciaddr:addr,'53 · Message':'3 · REQUEST'})
      if(net.renew==='t1'){
        deliver(s,from,'DHCP · renewal ACK',{Transport:'UDP 67 → 68','53 · Message':'5 · ACK',...opts})
      }else{
        learn(from,'Lease','REBINDING')
        local(from,'T2 · '+t2+' s','No renewal ACK arrived in this experiment. Broadcast to any available DHCP server.')
        const fields={ciaddr:addr,'53 · Message':'3 · REQUEST',Transport:'UDP 68 → 67'}
        bridge(from,relay||s,v,'DHCP · rebind',fields,0,true)
        if(relay)deliver(relay,s,'Relay · rebind',{...fields,Transport:'UDP 67 → 67',giaddr,...opt82})
        if(net.renew==='expire'){
          learn(from,'Lease','EXPIRED')
          learn(from,'Interface','Unnumbered')
          drop(from,'Lease expired','No server answered before '+server.lease+' seconds. Stop using '+addr+'.')
        }
        reply('ACK',5)
      }
      learn(from,'Lease','BOUND · new '+server.lease+' s')
    }
    if(net.flow==='dhcp')return success(from,'Lease acquired',addr+' on VLAN '+v+'. Inspect the ACK to see the options that arrived.',opts)
    phase='ZTP'
    if(!Object.keys(offered).length)drop(from,'No boot instructions','Check the server boot policy and vendor class. A lease alone supplies no boot file.')
    const legacy=['address','legacy'].includes(server.policy)
    if((legacy?'legacy':server.policy)!==src.profile)drop(from,'Boot policy mismatch','Choose matching boot options for the client’s boot agent.',offered)
    local(from,'Read boot instructions','The client understands this DHCP boot profile. It still needs a working path to the service.',offered)
    if(!endpoint)drop(from,'Missing boot server','Place a boot server and connect it to a reachable VLAN.')
    if(!server.gateway&&server.policy!=='address'&&dns&&dns.vlan!==v)drop(from,'No default gateway','Enable DHCP option 3 for off-subnet boot services.')
    if(server.policy!=='address'){
      const answer=resolveDNS(server.resolver?dns:null,0,bootName)
      endpoint=net.nodes.find(n=>n.kind==='boot'&&ip(n.id)===answer)
      if(!endpoint)drop(from,'Wrong boot address','No boot server is configured at the returned address '+answer+'.')
    }
    phase='ZTP'
    if(!server.gateway&&endpoint.vlan!==v)drop(from,'No default gateway','Enable DHCP option 3 for off-subnet boot services.')
    deliver(from,endpoint.id,legacy?'TFTP · read request':'TLS · ClientHello',{Service:legacy?'UDP 69 · branch.cfg':'TCP 443 · '+bootName},0,true)
    checkService(endpoint,'Boot server')
    if(!legacy){
      deliver(endpoint.id,from,'TLS · server identity',{Name:bootName,Identity:endpoint.trust==='server'?'Untrusted':'Trusted'})
      if(endpoint.trust==='server')drop(from,'Identity rejected','The client stops before requesting configuration from an untrusted endpoint.')
      deliver(from,endpoint.id,'HTTPS · get bootstrap data',{Transport:'TCP 443',Resource:'/ztp'})
    }
    deliver(endpoint.id,from,legacy?'TFTP · configuration':'HTTPS · signed configuration',{File:'branch.cfg',Verification:legacy?'No transport authentication':'Check signature'})
    if(!legacy&&endpoint.trust==='content')drop(from,'Signature rejected','The service was trusted but the configuration failed its separate validation.')
    learn(from,'Provisioning',legacy?'Legacy file received':'Verified · branch.cfg')
    success(from,'Provisioning complete',legacy?'The legacy client received its file. TFTP does not authenticate the server.':'The simulated client validated both the service and the signed configuration.')
  }
  function elect(){
    phase='STP'
    if(!tree.table.size)drop(from,'No bridges','Add a switch and connect a second switch to see an election.')
    const ordered=[...tree.table.values()].sort((a,b)=>a.cost-b.cost||a.id-b.id)
    for(const r of ordered){
      const n=node(r.id)
      if(!r.parent)local(r.id,'Root · '+name(r.id),'Lowest bridge priority and MAC in this connected component for VLAN '+tree.v+'.',{Priority:n.priority,MAC:siteMac(n.id)})
      else record(r.parent,r.id,'STP · root port at '+name(r.id),'A bridge protocol data unit (BPDU) identifies '+name(r.root)+' as root. The switch adds its own port cost and selects its best upstream port.',{Root:name(r.root),Via:name(r.parent),'Root cost':r.cost,Mode:n.tree},'control')
    }
    for(const port of tree.ports.values())if(port.blocked)record(port.designated,port.peer,'STP · discard on '+name(port.peer),'The designated bridge advertises a better path on this segment. The alternate receives BPDUs while discarding user traffic.',{VLAN:tree.v,Port:name(port.peer)+' → '+name(port.designated)},'control')
    const count=ordered.filter(r=>!r.parent).length
    success(ordered[0].id,'Tree calculated',count+' root'+(count===1?'':'s')+' across '+count+' component'+(count===1?'':'s')+'. Inspect each switch’s port roles under Device state.')
  }
  try{
    if(net.flow==='stp')elect()
    else{
      if(!src||!dst)drop(from,'Choose two devices','Use Add device and Connect to build a path. Then select a source and a destination.')
      if([src,dst].some(n=>n.kind==='switch'))drop(from,'Choose an endpoint','Layer 2 switches forward frames. Select a client, server or router for the test.')
      for(const n of [src,dst])if(isHost(n)&&net.nodes.some(other=>other!==n&&isHost(other)&&ip(other.id)===ip(n.id)))drop(n.id,'Duplicate IPv4 address','Set distinct host numbers in VLAN '+n.vlan+'.')
      if(['dns','dhcp','ztp'].includes(net.flow)&&src.kind!=='pc')drop(from,'Client needed','Add or select a client as the source of this transaction.')
      if(net.flow==='dns'){
        if(dst.kind!=='dns')drop(from,'DNS server needed','Place a DNS server and select it as the resolver.')
        const answer=resolveDNS(dst)
        success(from,'Name resolved',net.name+' → '+answer+'. Inspect the return message and the resolver’s state.')
      }else if(['dhcp','ztp'].includes(net.flow)){
        if(dst.kind!=='dhcp')drop(from,'DHCP server needed','Place a DHCP server and select it as the lease provider.')
        lease(dst)
      }else{
        const plain=net.flow==='ethernet'
        if(plain&&(!isHost(src)||!isHost(dst)||src.vlan!==dst.vlan))drop(from,'Different broadcast domains','Choose two hosts in the same VLAN for Ethernet. Use Ping to test routed traffic.')
        phase=plain?'Ethernet':'Request'
        if(plain){
          bridge(from,dest,src.vlan,'Ethernet · first frame',{},0,false,true)
          if(net.age){
            if(net.age>=300){
              for(const [k] of learned){
                const [i,v,m]=k.split('/')
                learn(+i,'MAC · '+v+' · '+m,'Aged out')
              }
              learned.clear()
            }
            local(dest,'Wait '+net.age+' seconds',net.age>=300?'Dynamic entries expire at 300 seconds in this model.':'The source remains in the learned table.')
          }
          phase='Reply'
          bridge(dest,from,dst.vlan,'Ethernet · reply')
        }else{
          deliver(from,dest,'ICMP · echo request',{Type:8,Size:net.bytes+' B'},net.bytes,true)
          phase='Reply'
          deliver(dest,from,'ICMP · echo reply',{Type:0,Size:net.bytes+' B'},net.bytes,true)
        }
        if(net.flow==='vxlan'&&!tunnelCount)drop(from,'No tunnel used','The round trip succeeded locally. Place endpoints behind different VXLAN switches with matching VLANs and VNIs.')
        if(net.flow==='macsec'&&!setup.size)drop(from,'No protected hop','The round trip succeeded in cleartext. Set the same MACsec profile on both ends of a traversed link.')
        success(from,plain?'Ethernet reply received':'Reply received',name(dest)+' returned traffic to '+name(from)+'. '+(setup.size?setup.size+' protected link(s) carried traffic.':'Both directions reached their endpoint.'))
      }
    }
  }catch(err){if(err!==halted)throw err}
  return {log,ok,tree,model,anchors}
}


// Compare only message-level observations. Moving devices and inspecting
// a different step should never create a configuration difference.
function fingerprint(e){return JSON.stringify([e.a,e.b,e.kind,e.title,e.note,e.fields,e.tracks])}
export function traceSite(net,old=null,edit=''){
  const trace=transaction(net)
  trace.start=0
  trace.diff=-1
  trace.changes=[]
  if(!old)return trace
  const prior=transaction(old),label=id=>siteName(net,id)
  const diffIndex=trace.log.findIndex((e,i)=>!prior.log[i]||fingerprint(e)!==fingerprint(prior.log[i]))
  const prefixEvents=[],state=deviceState(net,trace.tree)
  const changes=routeChanges(prior.model,trace.model)
  trace.changes=changes
  trace.prior=prior
  const oldData=deviceState(old,prior.tree)
  const changedKeys=[...state].filter(([k,v])=>oldData.get(k)!==v).map(([k])=>k)
  const changedLink=net.links.find(l=>JSON.stringify(l)!==JSON.stringify(linkOf(old,l.a,l.b)))
  const changedNode=net.nodes.find(n=>JSON.stringify(n)!==JSON.stringify(nodeOf(old,n.id)))
  const at=changedLink?.a||changedNode?.id||net.source
  const cuts=net.links.filter(l=>!linkReady(l)&&linkOf(old,l.a,l.b)&&linkReady(linkOf(old,l.a,l.b)))
  const focus=cuts.length===1?cuts[0]:null
  const add=(title,note,fields={},tracks=[],plus={})=>prefixEvents.push({a:at,b:changedLink?.b||at,title,note,fields,phase:'Change',kind:'control',tracks,model:trace.model,tree:trace.tree,data:state,delta:changedKeys,...plus})
  const result=(r)=>r.log.at(-1).title
  const deltaFields={Before:result(prior),After:result(trace),'Route changes':changes.length,'First different event':diffIndex<0?'Same exchange':diffIndex+1}
  const sameDevices=net.nodes.length===old.nodes.length&&net.nodes.every(n=>nodeOf(old,n.id)?.kind===n.kind)
  const early=focus?.mode==='routed'&&sameDevices
  if(early||sameDevices&&changes.length){
    const core=backbone(net)
    const edited=core.nodes.filter(n=>JSON.stringify(n)!==JSON.stringify(nodeOf(old,n.id))).map(n=>n.id)
    const frames=early?failureFrames(core,linkOf(core,focus.a,focus.b)):editFrames(prior.model,trace.model,core.nodes,edited)
    const [u,v]=trace.anchors.length?trace.anchors:prior.anchors
    for(const frame of frames){
      const maps=[],facts={},probes=[]
      if(u&&v){
        for(const [dir,src,dst] of [['Out',u,v],['Back',v,u]]){
          const walk=walkRoute(frame.model,src,dst)
          probes.push(walk)
          maps.push(dir+' · '+arrow(net,walk.path)+(walk.ok?'':walk.reason==='loop'?' ↻ loop':' × drop'))
        }
      }
      const actors=frame.actors.map(label).join(', ')
      const names={before:early?'Before the outage':'Before the edit',edit:edit||'Configuration updated',down:focus?.up?'MACsec closes the link':'Link down',detect:(early?'Detect loss · ':'Local change · ')+actors,learn:'Updates reach '+actors,install:'Update tables · '+actors,settled:'Routing converged',limit:'Update limit reached'}
      const explanation={
        before:'These are the previous forwarding entries. The test below probes both directions of the first routed leg.',
        down:'The link cannot forward. Stale entries can still send a packet toward it.',
        edit:'The configuration changed. Check the existing forwarding entries before routers recalculate.',
        detect:early?'Adjacent devices invalidate the lost adjacency. Their previous routes are still installed.':'The affected routers notice the new settings. Their previous entries are still installed.',
        learn:'Control messages have arrived. Forwarding still uses the previous table.',
        install:frame.changes.length+' route entries changed in this round. Check the routing table at this step.',
        settled:'The new forwarding tables are in effect. The selected transaction will now run again.',
        limit:'The update sequence reached a limit. The final snapshot uses the bounded routing model.'
      }
      for(const [i,m] of frame.mail.entries())facts['Update '+(i+1)]=(m.from?label(m.from)+' → ':'')+label(m.to)+' · '+(m.mode||'Interface')+(m.withdraw?.length?' · withdraw '+m.withdraw.map(label).join(', '):'')
      for(const ch of frame.changes)facts[label(ch.id)+' → '+label(ch.dst)]=routeNames(net,ch.old)+' → '+routeNames(net,ch.row)
      const tracks=frame.kind==='learn'?frame.mail.map(m=>[m.from,m.to]):[]
      add(names[frame.kind],explanation[frame.kind],{...Object.fromEntries(maps.map((s,i)=>[i?'Return probe':'Forward probe',s])),...facts},tracks,{
        a:frame.actors[0]||at,b:frame.actors.at(-1)||at,model:frame.model,maps,probes,frameChanges:frame.changes,
        ...(frame.kind==='before'?{data:oldData,delta:[],baseline:true,original:old}:{})
      })
    }
  }else{
    const detail={}
    if(changedLink||changedNode){
      const now=changedLink||changedNode,was=changedLink?linkOf(old,now.a,now.b):nodeOf(old,now.id)
      if(was)for(const k of Object.keys(now))if(JSON.stringify(was[k])!==JSON.stringify(now[k]))detail[k]=String(was[k])+' → '+String(now[k])
    }
    const oldPorts=prior.tree.ports
    // New root ports cannot forward until synchronization finishes. Keep the
    // forwarding graph and the visible port state on the same snapshot.
    const waiting=new Set([...trace.tree.ports].filter(([k,p])=>!p.blocked&&oldPorts.get(k)?.blocked).map(([k])=>k))
    const treeStep=()=>{
      const tree={...trace.tree,ports:new Map(trace.tree.ports)}
      for(const k of waiting)tree.ports.set(k,{...tree.ports.get(k),waiting:true,blocked:true})
      return {tree,data:deviceState(net,tree),canTest:true}
    }
    if(sameDevices&&focus&&canBridge(net,focus)){
      add('Before the outage','Inspect the original port roles and test the working path before the change.',{VLAN:prior.tree.v},[],{tree:prior.tree,data:oldData,delta:[],baseline:true,original:old,canTest:true})
    }
    add(edit||'Topology edited',waiting.size?'A replacement port is selected. Its data path is still closed.':'Review this edit, then step through the selected test again.',{...detail,...deltaFields},[],waiting.size?treeStep():{})
    for(const k of new Set([...oldPorts.keys(),...trace.tree.ports.keys()])){
      const next=trace.tree.ports.get(k)
      const before=role(old,prior.tree,k),after=role(net,trace.tree,k)
      if(before===after||!next)continue
      const {designated:a,peer:b,blocked}=next,rapid=nodeOf(net,a).tree==='rapid'&&nodeOf(net,b).tree==='rapid'
      add('STP · '+sitePort(net,a,b),'A new BPDU changes the selected ports for VLAN '+trace.tree.v+'. The switches invalidate affected learned addresses.',{Before:before,After:after,Root:labelTree(net,trace.tree,b)},[[a,b]],{a,b,...treeStep()})
      if(!blocked&&oldPorts.get(k)?.blocked){
        add(rapid?'Rapid STP · synchronize ports':'Classic STP · listening and learning',rapid?'The switches synchronize before opening the alternate. A data frame sent too early may be discarded.':'The port waits in listening and learning. Data frames cannot yet cross this segment.',{Port:label(b)+' → '+label(a),State:'Discarding user traffic'},[[b,a]],{a:b,b:a,...treeStep()})
        waiting.delete(k)
        add('New port forwarding',sitePort(net,a,b)+' can carry frames. Source MAC addresses will be learned again.',{State:'Forwarding'},[],{a,b,...treeStep()})
      }
    }
    if(changes.length)add('Recalculate routes',changes.length+' forwarding entries changed. Open Changes for the full comparison.',Object.fromEntries(changes.map(x=>[label(x.id)+' → '+label(x.dst),routeNames(net,x.old)+' → '+routeNames(net,x.row)])))
  }
  trace.start=prefixEvents.length
  if(diffIndex>=0)trace.diff=trace.start+diffIndex
  trace.summary=deltaFields
  trace.log=[...prefixEvents,...trace.log]
  return trace
}

// A point-in-time probe replays a full exchange with a fixed forwarding
// snapshot, including stale entries. The parent replay remains seekable.
export function testAtEvent(net,event){
  const probe=transaction(event.original||net,event.model,event.tree)
  if(event.original)for(const e of probe.log){e.original=event.original;e.baseline=true}
  return {...probe,start:0,diff:-1,changes:[],snapshot:event.title}
}
