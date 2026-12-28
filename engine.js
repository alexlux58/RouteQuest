// Pure, deterministic route calculations. Each direction is a separate lookup.
export const prefix = i => '10.0.'+i+'.'+i+'/32'
export const pathText = p => p.map(i=>'R'+i).join(' → ')
export const ip = (a,b) => '10.0.'+Math.min(a,b)+Math.max(a,b)+'.'+b
export const ordered = (a,b) => ''+Math.min(a,b)+Math.max(a,b)
const pairs=[[1,2],[2,4],[1,3],[3,4]]
const upper=[1,2,4],lower=[1,3,4]
const src=[1,15,49,'Source','start'],dest=[4,85,49,'Destination','end']
const standard=[src,[2,50,24,'','hub'],[3,50,73,'','hub'],dest]
const link=(a,b,tag='',more={})=>({a,b,tag,...more})
const diamond=(labels,more=[])=>pairs.map(([a,b],i)=>link(a,b,labels[i],more[i]))
const ad={OSPF:110,Static:1,RIP:120,EIGRP:90,'IS-IS':115,eBGP:20,iBGP:200}
const row=(path,proto,metric,detail,opts={})=>({
  path,proto,metric,detail,ad:ad[proto],prefix:prefix(path.at(-1)),hop:path[1],installed:false,status:'Alternative',...opts
})
const mark=(r,status='Installed')=>{r.installed=true;r.status=status}
const rejected=(status)=>status?{status,rejected:true}:{}
function view(name,links,rows,reason,amount='',more={}){
  const paths=rows.filter(r=>r.installed&&r.match!==false).map(r=>r.path)
  return {name,links,rows,reason,amount,at:rows[0]?.path[0],nodes:standard,paths,...more}
}
function lowest(rows){
  const best=Math.min(...rows.filter(r=>!r.rejected).map(r=>r.metric))
  for(const r of rows)if(!r.rejected&&r.metric===best)mark(r)
  return best
}
const viaOnly=(v,n)=>v.paths.length===1&&v.paths[0][1]===n
const result=(forward,back,won,failure,updates=null)=>({views:updates?[forward,back,updates]:[forward,back],won,failure})
function fixedReturn(proto='Static',hop=2) {
  const r=row([4,hop,1],proto,proto==='RIP'?2:proto==='eBGP'?'6500'+hop+' 65001':0,
    'This exercise holds the reply route fixed. R4 forwards to R'+hop+' to reach R1’s loopback.')
  mark(r)
  return view('Return',diamond([hop===2?proto:'',hop===2?'Via R2':'',hop===3?proto:'',hop===3?'Via R3':'']),[r],
    'R4 uses a separate '+proto+' route via R'+hop+'. The policy edits at R1 do not change R4’s lookup.','Fixed')
}
// Enumerate simple paths in this tiny area. Independent alternative costs explain the SPF choice.
export function shortest(links,from,to,proto='OSPF'){
  const rows=[]
  function visit(path,costs,broken) {
    const last=path.at(-1)
    if(last===to) {
      const sum=costs.reduce((n,x)=>n+x,0)
      const detail=pathText(path)+' costs '+costs.join(' + ')+' = '+sum+'.'
      rows.push(row(path,proto,sum,broken?'No adjacency on '+broken+'. This path cannot carry traffic.':detail,rejected(broken?'Link down':'')))
      return
    }
    for(const edge of links){
      const reverse=edge.b===last
      if(!reverse&&edge.a!==last)continue
      const next=reverse?edge.a:edge.b
      if(path.includes(next))continue
      visit([...path,next],[...costs,reverse?edge.backward:edge.out],broken||(edge.down?'R'+last+'–R'+next:''))
    }
  }
  visit([from],[],null)
  lowest(rows)
  rows.sort((a,b)=>Number(b.installed)-Number(a.installed)||a.metric-b.metric)
  return rows
}
function area(id,c,failed){
  const asym=id==='asym',isis=id==='isis',proto=isis?'IS-IS':'OSPF'
  const keys=['a','b','c','d']
  const fwd=asym||isis?[c.a,10,c.c,10]:keys.map(k=>c[k])
  const rev=asym?[10,c.b,10,c.d]:isis?[10,10,10,10]:fwd
  function calc(back){
    const values=back?rev:fwd
    const links=diamond(values,keys.map((k,i)=>{
      const disabled=isis && (i<2?c.u:c.l)===1
      return {out:fwd[i],backward:rev[i],key:(asym?back?i%2===1:i%2===0:isis?!back&&i%2===0:true)?k:null,
        down:disabled||failed.includes(k),outage:isis?null:k,tag:disabled?'No L2':failed.includes(k)?'Down':values[i]}
    }))
    const from=back?4:1,to=back?1:4,rows=shortest(links,from,to,proto)
    const chosen=rows.filter(r=>r.installed)
    const reason=chosen.length===0?'No complete path reaches R'+to+'. Restore an adjacency first.':
      chosen.length===2?'Both paths cost '+chosen[0].metric+'. R'+from+' installs both next hops. Each flow takes one path.':
      rows[0].detail+' '+(rows[1].rejected?'The other path is unavailable.':'That beats '+rows[1].metric+' via R'+rows[1].hop+'.')
    return view(back?'Return':'Forward',links,rows,reason,chosen.length?'Cost '+chosen[0].metric:'No route',{area:true,to,proto,nodes:isis?[src,[2,50,24,c.u===3?'L1/L2':'L'+c.u,'hub'],[3,50,73,c.l===3?'L1/L2':'L'+c.l,'hub'],dest]:standard})
  }
  const f=calc(false),b=calc(true),intact=!failed.length
  const ok=id==='ecmp'?f.paths.length===2:viaOnly(f,3)&&(asym?viaOnly(b,2):isis?c.u!==1:true)
  const problem=!intact?'Restore all four links to solve this cost challenge.':
    id==='ecmp'?'Both routes must tie. '+f.reason:
    asym&&viaOnly(f,3)?'The forward path is right. Check Return and make R2 the only winner.':
    isis&&(c.u===1||c.l===1)?'Both middle routers need Level 2 adjacency before the costs matter.':
    f.paths.length===2?'Both paths tie. Make R3 strictly cheaper.':'R1 needs to prefer R3. '+f.reason
  return result(f,b,ok&&intact,problem)
}
function floating(c){
  const p={16:'10.0.0.0/16',24:'10.0.4.0/24',32:prefix(4)}[c.prefix]
  const a=row(upper,'OSPF',20,'R2 offers 10.0.4.0/24 via OSPF with distance 110.',{prefix:'10.0.4.0/24',...rejected(!c.up?'Link down':'')})
  const b=row(lower,'Static',0,'The static route points to '+ip(1,3)+' and has an administrative distance of '+c.ad+'.',{prefix:p,ad:c.ad,...rejected(!c.backup?'Unresolved':'')})
  const same=c.prefix===24
  const ospf=c.up&&(!c.backup||!same||c.ad>=110)
  if(ospf)mark(a)
  if(c.backup&&(!ospf||!same))mark(b)
  if(a.installed&&b.installed) {
    const r=c.prefix===32?a:b
    r.match=false;r.status='Less specific'
  }
  const useOspf=ospf&&a.match!==false
  const reason=!a.installed&&!b.installed?'Neither route has a working next hop.':
    !c.up||!c.backup?'Only the '+(useOspf?'OSPF':'static')+' next hop is reachable.':
    !same?'Both prefixes are installed. The /'+Math.max(24,c.prefix)+' wins the longest match for 10.0.4.4.':
    c.ad===110?'Both distances are 110. The lab retains OSPF on this tie. Give the backup a higher value.':
    (ospf?'OSPF wins with distance 110 over '+c.ad:'Static wins with distance '+c.ad+' over 110')+' for the same /24.'
  const f=view('Forward',diamond(['AD 110','/24','AD '+c.ad,'/'+c.prefix],[{down:!c.up},{},{down:!c.backup}]),[a,b],reason,useOspf?'OSPF':'Static')
  const back=fixedReturn('Static',c.up?2:3)
  back.links[0].down=!c.up
  back.links[2].down=!c.backup
  if(!c.up&&!c.backup){
    back.paths=[];back.rows=[];back.reason='Neither link toward R1 is available.'
  }
  return result(f,back,same&&c.ad>110&&c.up&&c.backup,reason+' Keep both paths up and compare identical /24 prefixes.')
}
function rip(c){
  const route=(p,offset,up)=>{
    const n=Math.min(16,2+offset)
    return row(p,'RIP',n,'Two hops + '+offset+' offset gives '+n+(n===16?' after the cap. RIP treats 16 as infinity.':'.'),rejected(!up?'Link down':n>=16?'Unreachable':''))
  }
  const a=route(upper,c.upper,c.u),b=route(lower,c.lower,c.l)
  const best=lowest([a,b])
  const reason='Via R2, the metric is '+a.metric+'. Via R3, it is '+b.metric+'. '+(!isFinite(best)?'Neither route is usable.':'The lowest usable count is '+best+'.')
  const f=view('Forward',diamond(['+'+c.upper,'1 hop','+'+c.lower,'1 hop'],[{down:!c.u},{},{down:!c.l}]),[a,b],reason,isFinite(best)?'Metric '+best:'')
  const back=fixedReturn('RIP',c.u?2:3)
  back.links[0].down=!c.u
  back.links[2].down=!c.l
  if(!c.u&&!c.l){back.paths=[];back.rows=[];back.reason='Both links toward R1 are down.'}
  return result(f,back,a.metric===16&&c.u&&c.l&&viaOnly(f,3),reason+' Use the offset to reach 16 on R2 while keeping R3 below 16.')
}
function split(c){
  const loop=c.failure&&c.mode==='off'
  const msg={off:'Metric 2',simple:'Omitted',poison:'Metric 16'}[c.mode]
  const why=loop?'R2 accepts R1’s stale metric 2 as a route of 3 via R1. R1 still sends to R2. The packet loops.':
    !c.failure?'R2 has a working link to R4. There is no failure to recover from.':
    (c.mode==='simple'?'R1 omits the old route.':'R1 advertises infinity (16).')+' R2 cannot reuse it. R1 learns the withdrawal and switches to R3.'
  const a=row(loop?[1,2,1]:upper,'RIP',c.failure&&!loop?16:2,why,{prefix:prefix(4),...rejected(c.failure&&!loop?'Withdrawn':'')})
  const b=row(lower,'RIP',5,'The backup path costs 2 + 3 inbound offset = 5.')
  if(loop)mark(a,'Stale route')
  else lowest([a,b])
  const links=diamond([loop?'Loop':'2 hops',c.failure?'Down':'1 hop','+3','1 hop'],[{},{down:c.failure}])
  const f=view('Forward',links,[a,b],why,loop?'Loop':'Metric '+(c.failure?5:2),{loop})
  const back=fixedReturn('RIP',c.failure?3:2)
  back.links[1].down=c.failure
  const updates=view('Updates',diamond([msg,c.failure?'Down':'Up','',''],[{},{down:c.failure}]),[
    row([1,2],'RIP',c.mode==='poison'?16:c.mode==='off'?2:'—',why,{status:msg,prefix:prefix(4)})
  ],'What R1 sends back to R2 before withdrawal. '+why,msg,{paths:c.mode==='simple'?[]:[[1,2]],at:1,control:true})
  return result(f,back,c.mode==='poison'&&c.failure,why+' The mission requires an explicit unreachable update.',updates)
}
const classic=(mbps,delay)=>256*(Math.floor(10000/mbps)+delay)
function eigrp(c,dual){
  const route=(p,b,d)=>row(p,'EIGRP',classic(b,d),pathText(p)+' has a bandwidth term of '+Math.floor(10000/b)+' and '+d+' delay units. Multiply their sum by 256.')
  const a=route(upper,dual?100:c.u,dual?30:c.a),b=route(lower,dual?100:c.l,dual?c.near+c.far:c.c)
  const best=lowest([a,b]),rd=dual?classic(100,c.far):0
  const feasible=rd<best&&!b.installed
  let reason='Via R2, the metric is '+a.metric+'. Via R3, it is '+b.metric+'. Lower wins.'
  if(dual){
    b.detail+=' R3 reports '+rd+' before R1 adds its local delay.'
    reason='R3 reports '+rd+'. R1’s feasible distance is '+best+'. '+(b.installed?'R3 is already a best path.':feasible?'R3 passes the strict test and is ready as a backup.':'R3 must report less than '+best+'.')
    if(!b.installed)b.status=feasible?'Feasible backup':'Not feasible'
  }
  const labels=dual?['20 units','10 units',c.near+' units',c.far+' units']:[c.u+' Mbps',c.a*10+' µs',c.l+' Mbps',c.c*10+' µs']
  const f=view('Forward',diamond(labels),[a,b],reason,'Metric '+best)
  const back=fixedReturn('Static',2)
  return result(f,back,dual?feasible&&viaOnly(f,2):viaOnly(f,3),reason)
}
function bgp(c,weight){
  const loop=!weight&&c.loop
  const route=(path,w,p,copies,invalid)=>{
    const asPath=[65000+path[1],...(invalid?[65001]:[]),...Array(1+copies).fill(65004)]
    return row(path,'eBGP',asPath.length+' ASes','AS path '+asPath.join(' ')+' · Weight '+w+' · Local preference '+p+'.'+(invalid?' R1 sees its own AS 65001 and rejects the path.':''),{w,p,asPath,...rejected(invalid?'AS loop':'')})
  }
  const a=route(upper,c.wu??0,c.pu??100,weight?0:c.u,false),b=route(lower,c.wl??0,c.pl??100,weight?1:c.l,loop)
  const diff=a.w-b.w||a.p-b.p||b.asPath.length-a.asPath.length
  const chosen=loop||diff>=0?a:b
  mark(chosen)
  const rule=a.w!==b.w?'higher local weight':a.p!==b.p?'higher local preference':a.asPath.length!==b.asPath.length?'shorter AS path':'older external path in this example'
  const reason=loop?'R3’s update includes our AS 65001. R1 rejects it before comparing attributes.':'R'+chosen.hop+' wins by '+rule+'. '+(weight?'Weight is local to R1.':'Repeated AS numbers count toward path length.')
  const f=view('Forward',diamond(weight?['W '+a.w,'LP '+a.p,'W '+b.w,'LP '+b.p]:[a.metric,'AS 65002',loop?'AS loop':b.metric,'AS 65003']),[a,b],reason,'eBGP',{nodes:[[1,15,49,'AS 65001','start'],[2,50,24,'AS 65002','hub'],[3,50,73,'AS 65003','hub'],[4,85,49,'AS 65004','end']]})
  const back=fixedReturn('eBGP')
  back.nodes=f.nodes
  return result(f,back,chosen===b&&(weight?a.p>b.p:b.asPath.length<a.asPath.length),reason+(weight?' Keep R2’s local preference higher and use weight to steer the packet.':' Make R3 strictly shorter after filtering.'))
}
function ibgp(c,next){
  const reflect=next||c.rr&&(c.src||c.dst)
  const heard=reflect||c.direct
  const self=!next||c.self
  const reachable=!next||c.igp&&(c.transit||self)
  const hop=self?'10.0.3.3':'10.0.34.4'
  const reason=!heard?'R2 learned the route via iBGP but cannot pass it to R1 under the current client rules.':
    !reachable?'R1 received the update but cannot resolve '+hop+'. Check the internal route and next-hop-self.':
    next?'R1 resolves '+hop+' through R3. R2 carries the update, while R3 carries the packet.':
    c.direct?'R1 can learn the route directly from R3. Turn off that session to test reflection.':
    'R2 reflects the '+(c.src?'client':'non-client')+' route to R1. The packet takes the internal link straight to R3.'
  const r=row(lower,'iBGP','65004',reason,{via:hop,unheard:!heard,...rejected(!heard?'Not learned':!reachable?'Unresolved':'')})
  if(!r.rejected)mark(r)
  const links=[link(1,2,'iBGP'),link(2,3,'iBGP'),link(1,3,'IGP',{down:next&&!c.igp}),link(3,4,'eBGP')]
  const nodes=[[1,15,49,!next&&c.dst&&c.rr?'Client':'AS 65001','start'],[2,54,22,next||c.rr?'Reflector':'Peer','hub'],[3,54,73,!next&&c.src&&c.rr?'Client':'Edge','hub'],[4,85,49,'AS 65004','end']]
  const f=view('Forward',links,[r],reason,r.installed?'iBGP':'',{nodes})
  const b=row([4,3,1],'eBGP','65001','R4 has an independent route through R3 back toward R1.')
  if(next&&!c.igp)Object.assign(b,rejected('No IGP'))
  else mark(b)
  const back=view('Return',links,[b],b.installed?b.detail:'No internal data path from R3 back to R1.','eBGP',{nodes})
  const paths=reflect?[[4,3,2,1]]:[[4,3,2]]
  if(c.direct)paths.push([3,1])
  const updates=view('Updates',links.map(l=>l.a===1&&l.b===3?link(1,3,c.direct?'iBGP':'IGP'):l),[r],reason,heard?'Learned':'Blocked',{nodes,paths,at:1,control:true})
  return result(f,back,r.installed&&(next?c.self&&!c.transit:!c.direct&&reflect),reason,updates)
}
function cast(c,rpf){
  const accepted=c.rpf===1
  const joined=[...(c.west&&c.pim?[3]:[]),...(c.east?[4]:[])]
  const branches=joined.filter(n=>n!==c.rpf)
  const reached=accepted?branches:[]
  const nodes=[[1,14,49,'Source','start'],[2,44,49,'Fork','hub'],[3,80,25,c.west?'Joined':'Idle','user'],[4,80,73,c.east?'Joined':'Idle','user']]
  const links=[link(1,2,accepted?'RPF ✓':'RPF ×'),link(2,3,c.pim?c.west?'Join':'Pruned':'PIM off',{down:!c.pim}),link(2,4,c.east?'Join':'Pruned')]
  const reason=!accepted?'R2 expects traffic from R4 but receives the test packet from R1. RPF fails before replication.':
    !c.pim&&c.west?'R3 has a listener, but PIM is off on its upstream link. R2 has no Join from R3.':
    reached.length?'R2 accepts one incoming packet and forwards one copy to '+reached.map(n=>'R'+n).join(' and ')+'.':'No downstream member has a working branch, so R2 forwards no copies.'
  const more={nodes,at:2,multi:true,joined,reached,accepted,rpf:c.rpf,branches}
  const f=view('Stream',links,[],reason,reached.length+' received',{...more,paths:reached.length?reached.map(n=>[1,2,n]):[[1,2]]})
  const upstream=joined.filter(n=>n!==c.rpf).map(n=>[n,2,c.rpf])
  const u=view('Joins',links,[],'Receivers signal membership locally. Each last-hop router joins toward the source via PIM. '+reason,'PIM',{...more,control:true,paths:upstream})
  return {views:[f,u],won:rpf?accepted&&c.west&&!c.east&&c.pim:reached.length===2,failure:reason+(rpf?' The target is R3 alone.':' Both islands need a working subscription.')}
}
export function simulate(id,c,failed=[]){
  switch(id){
    case 'ospf':case 'ecmp':case 'asym':case 'isis':return area(id,c,failed)
    case 'static':return floating(c)
    case 'rip':return rip(c)
    case 'split':return split(c)
    case 'eigrp':case 'dual':return eigrp(c,id==='dual')
    case 'weight':case 'path':return bgp(c,id==='weight')
    case 'rr':case 'next':return ibgp(c,id==='next')
    case 'join':case 'rpf':return cast(c,id==='rpf')
    default: throw new Error('Unknown mission')
  }
}

