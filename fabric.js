// The enterprise editor shares router configuration and the serialized graph with
// the routing sandbox. Only L3 ports form protocol adjacencies.
import {router,cable,example,linkKey,linkOf,nodeOf,otherEnd,side,parseLab,normalizeEndpoints,calculate} from './topology.js'
import {prefix} from './engine.js'

export const deviceLimit=24
export const equipment={
  pc:['Client','PC','pc','Start a ping, a lease, a lookup or zero-touch provisioning.'],
  switch:['Switch','SW','switch','Learn MAC addresses and elect a spanning tree.'],
  router:['Router','R','router','Route between VLANs, relay DHCP and exchange routes.'],
  dns:['DNS server','DNS','resolver','Answer locally or recurse through a root, TLD and zone.'],
  dhcp:['DHCP server','DHCP','server','Offer a lease, DNS and boot instructions.'],
  boot:['Boot server','Boot','server','Serve a configuration to a new branch device.'],
  vtep:['VXLAN switch','VTEP','switch','Bridge a VLAN across a routed network.']
}
export const trafficKinds={ping:'Ping',ethernet:'Ethernet',dns:'DNS lookup',dhcp:'DHCP lease',ztp:'ZTP startup',stp:'Spanning tree',macsec:'MACsec',vxlan:'VXLAN'}
export const sitePresets=[
  ['busy','Busy branch','Three clients share a DHCP pool, DNS resolver and two routed paths. Try Live mode.'],
  ['branch','Branch office','A client, a redundant routed core and three services. Try cutting R3–R4.'],
  ['campus','Resilient campus','Three switches, two clients and a secure trunk. Change the root or cut a link.'],
  ['recursive','Recursive DNS','Follow a cold lookup to the root, .net and the zone owner, then repeat it.'],
  ['overlay','VXLAN fabric','Extend VLAN 10 across two tunnel endpoints and a routed core.'],
  ['inter','Two VLANs','An access switch and router on a stick. Try pruning VLAN 20.']
]
export const isBridge=n=>n?.kind==='switch'||n?.kind==='vtep'
export const isL3=n=>n?.kind==='router'||n?.kind==='vtep'
export const isHost=n=>!!n&&!isBridge(n)&&!isL3(n)
export const deviceName=n=>n?(n.kind==='dns'?({root:'Root',tld:'TLD',auth:'NS'}[n.role]||'DNS'):equipment[n.kind][1])+n.id:'—'
export const siteName=(net,id)=>deviceName(nodeOf(net,id))
export const siteKey=l=>linkKey(l.a,l.b)
export const sitePort=(net,a,b)=>siteName(net,a)+' ↔ '+siteName(net,b)
export const vlanIP=(v,last=1)=>'172.'+(16+Math.floor(v/256))+'.'+(v%256)+'.'+last
export const siteIP=n=>isHost(n)?vlanIP(n.vlan,n.host):isL3(n)?prefix(n.id).split('/')[0]:'Layer 2'
export const siteMac=id=>'02:00:00:00:00:'+id.toString(16).padStart(2,'0')
export const macFor=(n,v)=>n.kind==='router'?'02:01:'+Math.floor(v/256).toString(16).padStart(2,'0')+':'+(v%256).toString(16).padStart(2,'0')+':00:'+n.id.toString(16).padStart(2,'0'):siteMac(n.id)
export const secured=l=>l.secA!=='off'||l.secB!=='off'
export const linkReady=l=>l.up&&l.secA===l.secB
export const allowed=(l,v)=>l.mode==='access'?l.access===v:l.mode==='trunk'&&l.vlans.split(',').map(Number).includes(v)
export const nativeOK=(l,v)=>l.mode!=='trunk'||(l.nativeA===v)===(l.nativeB===v)
export const linkVLANs=l=>l.mode==='access'?[l.access]:l.mode==='trunk'?l.vlans.split(',').map(Number):[]
export const canBridge=(net,l)=>[l.a,l.b].every(id=>isBridge(nodeOf(net,id)))
export const canRoute=(net,l)=>[l.a,l.b].every(id=>isL3(nodeOf(net,id)))
export const modesFor=(net,l)=>{
  const ends=[nodeOf(net,l.a),nodeOf(net,l.b)]
  if(ends.some(isHost))return ['access']
  if(ends.every(n=>n.kind==='router'))return ['routed']
  return [...(ends.every(isL3)?['routed']:[]),'trunk','access']
}

// [key, caption, default, choices or numeric range]. The inspector and JSON
// validator use the same schema. No executable or free-form HTML data is stored.
const vlan=['vlan','Network VLAN',10,1,4094]
const active=['active','Service enabled',true]
const treeFields=[
  ['priority','Bridge priority',32768,Object.fromEntries(Array.from({length:16},(_,i)=>[i*4096,String(i*4096)]))],
  ['tree','Spanning tree','rapid',{rapid:'Rapid STP',classic:'Classic STP'}]
]
const bootProfiles={secure:'143 · Secure redirect',legacy:'66 + 67 · TFTP name',address:'150 + 67 · TFTP IP',vendor:'43 · Vendor URL',none:'No boot options'}
export const generatorFields=[
  ['liveProfile','Traffic','mix',{mix:'DNS + ping',dns:'DNS only',ping:'Ping only',ztp:'ZTP startup',lease:'Lease only',off:'Silent'}],
  ['liveAddress','Addressing','auto',{auto:'Auto',dhcp:'DHCP',fixed:'Static'}],
  ['liveEvery','Interval · s',9,2,600],['liveTarget','Ping target',0,'binding']
]
export const siteFields={
  pc:[vlan,...generatorFields,['profile','Boot agent','secure',{secure:'Secure ZTP',legacy:'TFTP',vendor:'Vendor URL'}]],
  switch:treeFields,
  router:[['relay','DHCP relay','circuit',{circuit:'Relay + option 82',simple:'Relay only',off:'Disabled'}]],
  dns:[vlan,active,['role','Server role','local',{local:'Local zone',resolver:'Recursive resolver',root:'Root (.)',tld:'.net delegation',auth:'Zone authority'}],
    ['zoneName','Record name','boot.example.net','name'],
    ['record','Answer','boot',{boot:'Boot or example IP',target:'Device IP',fixed:'192.0.2.80',missing:'NXDOMAIN'}],
    ['answerHost','Record points to',0,'binding'],
    ['ttl','Record TTL · s',120,1,86400],['minimize','Minimize query names',true]],
  dhcp:[vlan,active,['pool','Pool for VLAN',10,1,4094],['first','Pool start · host',100,2,230],['lease','Lease · seconds',3600,60,86400],
    ['require82','Require relay option 82',false],['gateway','3 · Default gateway',true],['resolver','6 · DNS server',true],['dnsHost','Offer resolver',0,'binding'],['policy','Boot options','secure',bootProfiles],['bootHost','150 · TFTP device',0,'binding']],
  boot:[vlan,active,['trust','Verification','valid',{valid:'Trusted & signed',server:'Untrusted server',content:'Invalid signature'}]],
  vtep:[['vlan','Bridge VLAN',10,1,4094],['vni','VXLAN ID (VNI)',10100,1,16777215],
    ['discovery','Remote discovery','evpn',{evpn:'EVPN',static:'Static flood list'}],...treeFields]
}
export const wireFields=[
  ['access','Access VLAN',10,1,4094],['vlans','Allowed VLANs','10,20,30','vlans'],
  ['nativeA','Native VLAN A',1,1,4094],['nativeB','Native VLAN B',1,1,4094],
  ['secA','MACsec A','off',{off:'Off',blue:'Blue profile',gold:'Gold profile'}],
  ['secB','MACsec B','off',{off:'Off',blue:'Blue profile',gold:'Gold profile'}],
  ['mtu','IP MTU',1550,576,9216]
]
export const requestFields=[
  ['flow','Test','ping',trafficKinds],['bytes','IP size · bytes',1500,64,9000],
  ['repeat','Repeat DNS · s',30,0,86400],['name','DNS name','boot.example.net','name'],
  ['renew','Lease event','bind',{bind:'Initial lease',t1:'T1 renewal',t2:'T2 rebind',expire:'Server outage'}],
  ['age','Wait before reply · s',0,0,3600],['treeVlan','Inspect VLAN',10,1,4094]
]
export function validSiteField(field,value){
  const [,,base,rule,max]=field
  if(typeof value!==typeof base)return false
  if(rule==='binding')return Number.isInteger(value)&&value>=0&&value<=deviceLimit
  if(rule==='vlans'){
    const vs=value.split(',')
    return vs.length<=32&&new Set(vs).size===vs.length&&vs.every(s=>/^[1-9]\d{0,3}$/.test(s)&&+s<=4094)
  }
  if(rule==='name')return /^(?:[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?\.)+net$/.test(value)&&value.length<=80
  if(typeof rule==='object')return Object.hasOwn(rule,value)
  if(typeof rule==='number')return Number.isInteger(value)&&value>=rule&&value<=max
  return typeof value==='boolean'
}
const defaults=fields=>Object.fromEntries(fields.map(([k,,v])=>[k,v]))
export function appliance(kind,id,x,y,proto='OSPF'){
  const n=router(id,x,y,['router','vtep'].includes(kind)?proto:'Static')
  return {...n,kind,...defaults(siteFields[kind]),...(isHost({kind})?{host:10+id}:{})}
}
export function attach(net,a,b,cost=10){
  const l=cable(a,b,cost),ends=[nodeOf(net,l.a),nodeOf(net,l.b)]
  const mode=modesFor(net,l)[0]
  const v=ends.find(isHost)?.vlan??10
  return {...l,...defaults(wireFields),mode,access:v,vlans:[...new Set([10,20,30,...net.nodes.filter(isHost).map(n=>n.vlan)])].join(',')}
}
export function siteBindings(net,n,k){
  return net.nodes.filter(t=>k==='liveTarget'?t.id!==n.id&&(isHost(t)||isL3(t)):k==='dnsHost'?t.kind==='dns':k==='bootHost'?t.kind==='boot':isHost(t))
}
export function normalizeSite(net){
  normalizeEndpoints(net)
  for(const n of net.nodes){
    for(const [k,,,rule] of siteFields[n.kind])if(rule==='binding'&&n[k]&&!siteBindings(net,n,k).some(t=>t.id===n[k]))n[k]=0
    n.statics=n.statics.filter(s=>linkOf(net,n.id,s.via)?.mode==='routed'&&isL3(nodeOf(net,s.dst)))
  }
}
export function siteFromRouters(lab){
  const net={...lab,version:2,multi:false,receivers:[],...defaults(requestFields)}
  net.nodes=lab.nodes.map(n=>({...appliance('router',n.id,n.x,n.y),...n}))
  net.links=lab.links.map(e=>({...attach(net,e.a,e.b),...e}))
  return net
}
export function parseSite(raw){
  const src=JSON.parse(raw)
  if(src.version===1)return siteFromRouters(parseLab(raw))
  const check=b=>{if(!b)throw Error('Invalid enterprise topology')}
  check(src.version===2&&!src.multi&&src.receivers?.length===0)
  const net=parseLab(JSON.stringify({...src,version:1}),deviceLimit)
  const copy=(out,data,fields)=>{
    for(const f of fields){
      const value=data[f[0]]===undefined&&(f[3]==='binding'||f[0]==='zoneName'||f[0].startsWith('live'))?f[2]:data[f[0]]
      check(validSiteField(f,value));out[f[0]]=value
    }
  }
  copy(net,src,requestFields)
  net.version=2
  net.nodes.forEach((n,i)=>{
    const data=src.nodes[i]
    check(typeof data.kind==='string'&&Object.hasOwn(equipment,data.kind))
    n.kind=data.kind
    copy(n,data,siteFields[n.kind])
    if(isHost(n))copy(n,data,[['host','Host',2,2,254]])
    if(!isL3(n))check(!n.protos.length&&!n.statics.length)
  })
  net.links.forEach((l,i)=>{
    const data=src.links[i]
    check(modesFor(net,l).includes(data.mode))
    l.mode=data.mode
    copy(l,data,wireFields)
  })
  for(const n of net.nodes)for(const [k,,,rule] of siteFields[n.kind])if(rule==='binding'&&n[k])check(siteBindings(net,n,k).some(t=>t.id===n[k]))
  for(const n of net.nodes)for(const s of n.statics)check(linkOf(net,n.id,s.via).mode==='routed'&&isL3(nodeOf(net,s.dst)))
  return net
}
export function exampleSite(which='branch'){
  if(!sitePresets.some(([id])=>which===id))return siteFromRouters(example(which))
  const net=siteFromRouters(example('blank'))
  const add=(kind,x,y,opts={})=>net.nodes.push({...appliance(kind,net.nodes.length+1,x,y),...opts})
  const wire=(a,b,cost,plus={})=>net.links.push({...attach(net,a,b,cost),...plus})
  const secure={secA:'blue',secB:'blue'}
  net.source=1
  if(which==='branch'||which==='busy'){
    add('pc',8,51);add('switch',23,51);add('router',38,51);add('router',53,23);add('router',53,77)
    add('router',67,51);add('switch',80,51)
    add('dhcp',93,22,{vlan:20,require82:true});add('dns',93,51,{vlan:20});add('boot',93,80,{vlan:20})
    wire(1,2);wire(2,3,10,secure);wire(3,4);wire(3,5,20);wire(4,6);wire(5,6,15);wire(6,7)
    wire(7,8);wire(7,9);wire(7,10)
    Object.assign(linkOf(net,2,3),{vlans:'10'});Object.assign(linkOf(net,6,7),{vlans:'20'})
    net.dest=9;net.flow='dns'
    if(which==='busy'){
      add('pc',8,22);add('pc',8,80);wire(2,11);wire(2,12)
      nodeOf(net,8).lease=120;nodeOf(net,9).ttl=24
    }
  }else if(which==='campus'){
    add('pc',10,54);add('switch',30,54,{priority:8192});add('switch',52,23)
    add('switch',70,65);add('pc',90,65);add('dhcp',28,82)
    wire(1,2);wire(2,3);wire(3,4);wire(2,4,8,secure);wire(4,5);wire(2,6)
    net.dest=5;net.flow='ethernet'
  }else if(which==='inter'){
    add('pc',12,26);add('pc',12,74,{vlan:20});add('switch',46,50);add('router',82,50)
    wire(1,3);wire(2,3);wire(3,4)
    net.dest=2
  }else if(which==='recursive'){
    add('pc',10,51);add('switch',32,51);add('dns',52,24,{role:'resolver'})
    add('dns',78,21,{role:'root'});add('dns',87,50,{role:'tld'});add('dns',78,80,{role:'auth',record:'fixed'})
    add('switch',57,54)
    wire(1,2);wire(2,3);wire(2,7);wire(7,4);wire(7,5);wire(7,6)
    net.dest=3;net.flow='dns'
  }else{
    add('pc',9,50);add('vtep',29,50);add('router',50,22);add('router',50,77)
    add('vtep',71,50);add('pc',91,50)
    wire(1,2);wire(2,3);wire(2,4,20);wire(3,5);wire(4,5,20);wire(5,6)
    net.dest=6;net.flow='vxlan'
  }
  return net
}

// Router loopbacks are the reachability anchors for connected enterprise LANs.
// A closed controlled port tears down the associated L3 adjacency too.
export function backbone(net){
  return {...net,nodes:net.nodes.filter(isL3),links:net.links.filter(l=>l.mode==='routed').map(l=>({...l,up:linkReady(l)}))}
}
export function siteRoutes(net){return calculate(backbone(net))}


// A single instance per VLAN. On each component elect the lowest bridge ID,
// then minimize receive-port cost, upstream bridge ID and port ID in order.
export function treeFor(net,v){
  const bridges=net.nodes.filter(isBridge),ids=bridges.map(n=>n.id)
  const edges=net.links.filter(l=>canBridge(net,l)&&linkReady(l)&&allowed(l,v)&&nativeOK(l,v))
  const rank=id=>nodeOf(net,id).priority*256+id
  const table=new Map(ids.map(id=>[id,{id,root:id,cost:0,parent:0}]))
  const compare=(x,y)=>rank(x.root)-rank(y.root)||x.cost-y.cost||rank(x.id)-rank(y.id)
  for(let round=0;round<bridges.length;round++){
    let changed=false
    for(const l of edges)for(const id of [l.a,l.b]){
      const cur=table.get(id),up=table.get(otherEnd(l,id))
      const cost=up.cost+l['cost'+side(l,id)]
      if(rank(up.root)<rank(cur.root)||up.root===cur.root&&(cost<cur.cost||cost===cur.cost&&rank(up.id)<rank(cur.parent))){
        table.set(id,{id,root:up.root,cost,parent:up.id})
        changed=true
      }
    }
    if(!changed)break
  }
  const ports=new Map()
  for(const l of edges){
    const a=table.get(l.a),b=table.get(l.b)
    const designated=compare(a,b)<0?a:b,other=designated===a?b:a
    const blocked=other.parent!==designated.id
    ports.set(siteKey(l),{designated:designated.id,peer:other.id,blocked,role:blocked?'Alternate':'Root'})
  }
  return {v,table,ports}
}

export function segment(net,v,snapshot=null){
  const tree=snapshot?.v===v?snapshot:treeFor(net,v)
  const adj=new Map(net.nodes.map(n=>[n.id,[]]))
  const edges=[],reject=[]
  const join=(a,b,link,tunnel=false)=>{
    const edge={a,b,link,tunnel}
    edges.push(edge)
    adj.get(a).push({...edge,to:b})
    adj.get(b).push({...edge,to:a})
  }
  for(const l of net.links){
    if(l.mode==='routed')continue
    const {a,b}=l
    let why=''
    if(!l.up)why='Link down'
    else if(!linkReady(l))why='MACsec profiles disagree. The controlled port is closed'
    else if(!allowed(l,v))why=l.mode==='access'?'Access port is in VLAN '+l.access:'VLAN '+v+' is missing from the trunk'
    else if(!nativeOK(l,v))why='Native VLAN mismatch. An untagged frame would change VLANs'
    else if([a,b].some(id=>{const n=nodeOf(net,id);return isHost(n)&&n.vlan!==v}))why='Endpoint subnet and access VLAN disagree'
    else if(tree.ports.get(siteKey(l))?.blocked)why=tree.ports.get(siteKey(l)).waiting?'STP is still synchronizing. User frames are discarded':'STP alternate port discards data'
    if(why)reject.push({a,b,why})
    else join(a,b,l)
  }
  const tunnels=net.nodes.filter(n=>n.kind==='vtep'&&n.vlan===v)
  for(const a of tunnels)for(const b of tunnels)if(a.id<b.id){
    if(a.vni!==b.vni||a.discovery!==b.discovery)reject.push({a:a.id,b:b.id,why:'VXLAN ID or remote discovery differs at the tunnel endpoints'})
    else join(a.id,b.id,null,true)
  }
  // Hosts and L3 interfaces terminate Ethernet. They never bridge frames.
  const search=(src,dst,explain=false)=>{
    const paths=new Map([[src,[src]]])
    const queue=[src]
    for(const id of queue){
      if(id===dst)break
      if(id!==src&&!isBridge(nodeOf(net,id)))continue
      for(const {to} of adj.get(id)||[]){
        if(paths.has(to))continue
        paths.set(to,[...paths.get(id),to])
        queue.push(to)
      }
    }
    if(!explain)return paths.get(dst)
    return paths
  }
  const problem=(a,b)=>{
    const near=search(a,b,true),far=search(b,a,true)
    const candidates=reject.flatMap(l=>[l,{a:l.b,b:l.a,why:l.why}]).filter(l=>near.has(l.a)&&(a===l.a||isBridge(nodeOf(net,l.a))))
    const cut=candidates.find(l=>far.has(l.b)&&(l.b===b||isBridge(nodeOf(net,l.b))))||candidates.find(l=>l.b===b)||candidates.find(l=>!l.why.startsWith('Access')&&isBridge(nodeOf(net,l.b)))||candidates[0]
    return cut?{path:near.get(cut.a),at:cut.a,why:sitePort(net,cut.a,cut.b)+' · '+cut.why+'.'}:{path:[a],at:a,why:'No forwarding path in VLAN '+v+'. Check access ports, trunks and switch uplinks.'}
  }
  const rejection=(a,b)=>reject.find(r=>r.a===a&&r.b===b||r.a===b&&r.b===a)?.why
  return {v,tree,adj,edges,search,problem,rejection}
}
export function siteVlan(net){
  const from=nodeOf(net,net.source)
  return net.flow==='stp'?net.treeVlan:from?.vlan||net.treeVlan
}
export function siteBadge(net,l,tree){
  if(!l.up)return 'Down'
  if(!linkReady(l))return 'Closed'
  if(l.mode==='routed')return secured(l)?'Sec':l.costA===l.costB?String(l.costA):l.costA+'/'+l.costB
  if(tree.ports.get(siteKey(l))?.blocked)return tree.ports.get(siteKey(l)).waiting?'Wait':'Block'
  if(l.mode==='trunk'&&!nativeOK(l,tree.v))return 'Native!'
  if(secured(l))return 'Sec'
  return l.mode==='trunk'?'Trunk':'V'+l.access
}
