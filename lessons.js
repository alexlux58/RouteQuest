import {ordered} from './engine.js'

// A focused control-plane walk follows the advertisement of R4's prefix to R1.
// The final frame shows what the converged forwarding decision means for traffic.
export function stages(m,sim,c) {
  const [f,back,updates]=sim.views
  const frames=[]
  function frame(title,text,paths,tags){
    const links=f.links.map((l,i)=>({...l,key:null,outage:null,tag:l.down?'Down':tags[i]||''}))
    frames.push({title,reason:text,paths,links,control:true})
  }
  const up=(a,b)=>f.links.some(l=>!l.down&&ordered(l.a,l.b)===ordered(a,b))
  const from4=[2,3].filter(n=>up(4,n)).map(n=>[4,n])
  const to1=from4.map(p=>p[1]).filter(n=>up(1,n)).map(n=>[n,1])
  const first=['','Update','','Update'],second=['Update','','Update','']
  switch(m.id){
    case 'ospf':case 'ecmp':case 'asym':case 'isis':{
      const isis=m.id==='isis'
      const unit=isis?'link-state packet (LSP)':'link-state advertisement (LSA)'
      const short=isis?'LSP':'LSA'
      frame('R4 describes its links',
        'R4 originates a '+unit+' describing its local connections and the 10.0.4.4/32 prefix. '+(from4.length?'It sends this information to adjacent routers.':'There is no working adjacency to carry it.'),
        from4,['',short,'',short])
      frame('Neighbors flood the update',
        (to1.length?'R1 receives the information via '+to1.map(([n])=>'R'+n).join(' and ')+'. ':'The update cannot reach R1. ')+
        'Routers relay new link information and discard duplicate copies. Each builds its own database of the topology. Only the flood toward R1 is shown.',
        to1,[short,'',short,''])
      break
    }
    case 'rip':
      frame('R4 advertises reachability','R4 advertises its local prefix to R2 and R3. Both can reach R4 in one hop. RIP shares distances to destinations instead of a complete link map.',from4,['','1 hop','','1 hop'])
      frame('R1 receives distances','Each neighbor offers a two-hop path to R4. R1 adds its inbound offset to each received distance. An offset can make a short physical route look much longer.',to1,['2 + '+c.upper,'','2 + '+c.lower,''])
      break
    case 'split':
      frame('R1 learns via R2','Before any failure, R2 advertises a path to 10.0.4.4. R1 prefers two hops through R2 over the penalized path through R3.',[[2,1]],['2 hops','','',''])
      frames.at(-1).links[1]={a:2,b:4,tag:'Up'}
      frame('What does R1 tell R2?',(c.failure?'R2 loses its R4 link. R1 has not heard about it yet. ':'The R2–R4 link is up. ')+
        ({off:'With no protection, R1 sends its old distance back to R2. R2 can mistake R1 for an alternative.',simple:'Split horizon omits the learned route on the same interface. There is no reverse advertisement for this prefix.',poison:'Poisoned reverse sends metric 16 back to R2. It explicitly says this destination is unreachable through R1.'})[c.mode],updates.paths,[updates.amount,'','',''])
      break
    case 'dual':case 'eigrp':{
      const dual=m.id==='dual'
      frame('Neighbors learn a route','R2 and R3 learn how to reach 10.0.4.4. Each router tracks the path’s slowest bandwidth and accumulated delay. These inputs determine its own distance.',from4,first)
      frame('Compare neighbor reports',dual?'R2 reports 28,160. R3 reports '+(100+c.far)*256+'. R1 compares the reported distance with its feasible distance before treating a worse route as a loop-free backup.':'Each neighbor advertises its path information. R1 includes the local interface in the minimum bandwidth and adds its delay. The controls represent each complete path.',to1,dual?['28160','',String((100+c.far)*256),'']:second)
      break
    }
    case 'weight':case 'path':
      frame('R4 announces the prefix','R4 in autonomous system (AS) 65004 announces 10.0.4.4/32 to both providers. Each update includes 65004. Extra copies are AS path prepends.',from4,['','65004','','65004'])
      frame('Providers add their AS','R2 adds 65002 and R3 adds 65003 to the front of their paths. R1 checks the AS list for its own number. '+(c.loop?'The R3 update contains 65001, so R1 rejects it.':'Both updates pass the AS loop check.'),to1,['65002','','65003',''])
      break
    case 'rr':case 'next':{
      frame('The route enters the AS','R3 learns 10.0.4.4/32 from R4 over external BGP. It sends the selected route to R2 over internal BGP.'+(c.direct?' It also has a direct iBGP session to R1.':''),[[4,3],[3,2]],['','iBGP','','eBGP'])
      const sent=updates.paths.some(p=>p.includes(2)&&p.includes(1))
      const peers=[...(sent?[[2,1]]:[]),...(c.direct?[[3,1]]:[])]
      frame('Can R2 pass it on?',sent?'R2 reflects the update to R1 and preserves the BGP next hop, '+f.rows[0].via+'. R1 must now resolve that address before installing a route.':'R2 cannot relay this iBGP-learned route between these two peers. '+(c.direct?'R1 can still learn it directly from R3.':'R1 receives no advertisement for the prefix.'),peers,[sent?'Reflect':'Blocked','',c.direct?'Direct':'',''])
      break
    }
    case 'join':case 'rpf':
      frame('Listeners request a stream','Each interested host reports a source and group using IGMPv3. Its router sends a PIM Join toward the source if the upstream link supports PIM.',f.joined.map(n=>[n,2]),['',c.west?'Join':'Idle',c.east?'Join':'Idle'])
      frame('R2 joins upstream','R2 looks up the source, 10.0.1.1. '+(back.paths.length?'R2 sends one upstream Join toward R'+c.rpf+'.':'There is no downstream branch that needs an upstream Join.')+' The reverse path check expects data on that same interface.',back.paths.length?[[2,c.rpf]]:[],[c.rpf===1?'RPF':'','',c.rpf===4?'RPF':''])
      break
    default:return []
  }
  const reason=f.area?'R1 runs the shortest path first calculation on its map. ':f.multi?'The stream now travels downstream. ':''
  frames.push({title:f.multi?'Forward the stream':'Forwarding decision',reason:reason+f.reason,paths:f.paths,links:f.links.map(l=>({...l,key:null,outage:null})),control:false})
  return frames
}
