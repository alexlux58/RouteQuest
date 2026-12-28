// Enterprise view fragments use the sandbox's existing controls and map.
import {icon} from './icons.js'
import {prefix} from './engine.js'
import {nodeOf,peerIP,peers} from './topology.js'
import {isHost,isBridge,isL3,deviceName,equipment,siteName,siteKey,sitePort,siteIP,siteMac,secured,linkReady,siteFields,siteBindings,wireFields,requestFields,canBridge,modesFor,trafficKinds,siteBadge,linkVLANs,vlanIP} from './fabric.js'
import {optionBook} from './protocols.js'

export const hostField=['host','Host number',10,2,254]
export function siteTargets(net){
  const test=net.flow
  const requires=['ztp','dhcp','dns'].includes(test)
  const hosts=net.nodes.filter(n=>n.kind!=='switch')
  const sources=hosts.filter(n=>requires?n.kind==='pc':test==='ethernet'?isHost(n):true)
  const targets=hosts.filter(n=>requires?test==='dns'?n.kind==='dns':n.kind==='dhcp':test==='ethernet'?isHost(n):true)
  return {sources,targets}
}
export function chooseTest(net,force=false){
  const {sources,targets}=siteTargets(net)
  if(!sources.some(n=>n.id===net.source)&&sources.length)net.source=sources[0].id
  const valid=targets.filter(n=>n.id!==net.source)
  if((force||!valid.some(n=>n.id===net.dest))&&valid.length){
    net.dest=(valid.find(n=>n.kind==='pc'||['local','resolver'].includes(n.role))||valid[0]).id
  }
}
export function createSiteView({btn,solo,list,num,switcher,matrix,routerFields,linkFields}){
  const pick=(key,title,items,value,wide=false)=>`<label class="lab-field ${wide?'wide':''}"><span>${title}</span>${list(key,items.length?items:[['','Add device']],value,title,items.length?'':'disabled')}</label>`
  const field=(obj,f,scope,caption)=>{
    const [k,label,base,rule,max]=f
    const key='site-'+scope+'-'+k,title=caption||label,val=obj[k]
    if(typeof base==='boolean')return switcher(key,title,val)
    if(typeof rule==='object')return pick(key,title,Object.entries(rule).map(([v,t])=>[typeof base==='number'?+v:v,t]),val)
    if(typeof base==='number')return num(key,title,val,rule,max)
    return `<label class="lab-field wide"><span>${title}</span><input data-field="${key}" aria-label="${title}" value="${val}" maxlength="120" spellcheck="false" autocapitalize="none"></label>`
  }
  function picker(){
    return '<p>Place a device, drag it into position, then choose Connect and click two devices.</p><div class="site-picker">'+Object.entries(equipment).map(([k,[title,,,text]])=>`<button data-lab="place" data-value="${k}"><canvas aria-hidden="true"></canvas><span><b>${title}</b><small>${text}</small></span></button>`).join('')+'</div>'
  }
  function packet(net,t){
    const {sources,targets}=siteTargets(net)
    const opts=nodes=>nodes.map(n=>[n.id,deviceName(n)])
    const items=net.flow==='stp'?['treeVlan']:net.flow==='dns'?['name','repeat']:net.flow==='dhcp'?['renew']:net.flow==='ethernet'?['age']:net.flow==='ztp'?[]:['bytes']
    const ends=net.flow==='stp'?'':`${pick('site-from','Source',opts(sources),net.source)}${pick('site-to',['ztp','dhcp'].includes(net.flow)?'DHCP server':net.flow==='dns'?'Resolver':'Destination',opts(targets.filter(n=>n.id!==net.source)),net.dest)}`
    const fail=t.log.at(-1)
    return `<div class="lab-spread"><h2>${icon('send',18)}Packet test</h2>${list('site-test-flow',Object.entries(trafficKinds),net.flow,'Traffic type')}</div>
      <div class="site-form site-ends">${ends}${items.map(k=>field(net,requestFields.find(f=>f[0]===k),'test')).join('')}</div>
      <div class="site-result"><div>${t.start?'<small class="site-after">After updates</small>':''}${btn('site-end',fail.title,t.ok?'tick':'warning','site-outcome '+(t.ok?'good':'bad'))}</div>
        ${btn('site-run','Run test','send','primary')}</div>`
  }
  function device(net,n,live=false){
    if(!n)return `<h2>Build your network</h2><p>Start with a client, a switch and a server, or load an example from Topologies.</p>${btn('place-menu','Add device','plus','outline')}`
    const label=deviceName(n)
    const address=isHost(n)?siteIP(n)+'/24':isL3(n)?prefix(n.id):siteMac(n.id)
    const head=`<div class="lab-spread"><h2>${icon(isBridge(n)?'switchbox':'network',18)}${label}</h2><span class="code" ${live&&n.kind==='pc'?'id="lab-current-address"':''}>${address}</span>${solo('remove','Delete device','trash')}</div>`
    const fields=siteFields[n.kind].filter(([k])=>{
      if(k.startsWith('live'))return live&&(k!=='liveTarget'||['mix','ping'].includes(n.liveProfile))
      if(live&&k==='profile')return n.liveProfile==='ztp'
      if(k==='minimize')return n.role==='resolver'
      if(k==='answerHost')return n.record==='target'&&['local','auth'].includes(n.role)
      if(k==='dnsHost')return n.resolver
      if(k==='bootHost')return n.policy==='address'
      return !['zoneName','record','ttl'].includes(k)||['local','auth'].includes(n.role)
    })
    if(isHost(n))fields.splice(1,0,hostField)
    const tips={
      pc:live?'Auto uses DHCP when a server is present. Silent stops new requests.':'A fresh test starts with static addressing or requests a new lease.',
      switch:'Set VLANs and path costs on the attached links.',
      dns:n.role==='resolver'?'Add root, .net and authority servers for a cold lookup.':'The example.net zone answers names such as boot.example.net.',
      dhcp:'The pool VLAN identifies the client subnet. Each client gets a distinct slot.',
      boot:'Point a DNS record or DHCP option 150 at this device.',
      router:'LAN links provide a gateway ending in .1 for each admitted VLAN.',
      vtep:'Use a routed uplink. Match the far switch’s VLAN, VNI and discovery mode.'
    }
    const routing=isL3(n)?routerFields(n,true):''
    const input=f=>{
      if(f[3]!=='binding')return field(n,f,'node')
      const choices=siteBindings(net,n,f[0]).map(t=>[t.id,deviceName(t)+' · '+siteIP(t)])
      return pick('site-node-'+f[0],f[1],[[0,f[0]==='answerHost'?'Choose a device':'Automatic'],...choices],n[f[0]],f[0]!=='liveTarget')
    }
    return head+`<p>${tips[n.kind]}</p><div class="site-form">${fields.map(input).join('')}</div>${routing}
      <div class="lab-end">${btn('ports','Links · '+net.links.filter(l=>l.a===n.id||l.b===n.id).length,'connect')}${isL3(n)?btn('static','Static routes · '+n.statics.length,'route'):btn('connect-selected','Connect','connect','smallbutton','',net.nodes.length<2?'disabled':'')}</div>`
  }
  function wire(net,l,capture=''){
    const a=siteName(net,l.a),b=siteName(net,l.b),k=siteKey(l)
    const modes=modesFor(net,l)
    const mode=modes.length>1?pick('site-wire-mode','Link mode',modes.map(v=>[v,{routed:'Routed',trunk:'802.1Q trunk',access:'Access'}[v]]),l.mode,true):''
    const row=(key,title)=>field(l,wireFields.find(f=>f[0]===key),'wire',title)
    let fields=l.mode==='access'?row('access'):l.mode==='trunk'?row('vlans')+row('nativeA','Native · '+a)+row('nativeB','Native · '+b):''
    if(canBridge(net,l)&&l.mode!=='routed')fields+=num('costA','STP cost · '+a,l.costA)+num('costB','STP cost · '+b,l.costB)
    const info=!l.up?'Both directions are down.':!linkReady(l)?'MACsec mismatch · controlled port closed':l.mode==='routed'?peers(net,l).join(' / ')||'No adjacency · check routing protocols':l.mode==='access'?'Untagged · endpoint VLAN must match':'Tagged VLANs · native traffic leaves untagged'
    return `<div class="lab-spread"><h2>${icon('connect',17)}${a} ↔ ${b}</h2><span class="status ${linkReady(l)?'good':'bad'}">${linkReady(l)?'Up':l.up?'Closed':'Down'}</span>${solo('remove','Delete link','trash')}</div>
      <p>${info}</p>${capture}<div class="site-form">${mode}${fields}${row('mtu')}${row('secA','MACsec · '+a)}${row('secB','MACsec · '+b)}</div>
      ${l.mode==='routed'?linkFields(l,true):''}
      ${btn('power',l.up?'Take link down':'Restore link','power','lab-power '+(l.up?'danger':'restore'),k)}`
  }
  function timeline(net,t,index,playing,step){
    const event=t.log[index],end=t.log.length-1
    const name=id=>siteName(net,id)
    const direction=event.a===event.b?name(event.a):name(event.a)+' → '+name(event.b)
    return `<div class="site-transport">
      <div class="site-index"><b>${index+1} / ${end+1}</b><input aria-label="Seek to event" type="range" min="0" max="${end}" value="${index}" id="lab-slider" style="--pos:${100*index/(end||1)}%" ${!end?'disabled':''}></div>
      <div class="lab-playback">${solo('site-home','First event','reset',!index?'disabled':'')}${btn('site-prev','Back','left','smallbutton','','aria-label="Previous step" '+(!index?'disabled':''))}
      ${btn('site-play',playing?'Pause':'Play',playing?'pause':'play','smallbutton','','aria-label="'+(playing?'Pause playback':'Play steps')+'"')}
      ${btn('site-next',index===end?'Replay':'Next step',index===end?'reset':'arrow','smallbutton')}${solo('site-end','Last event','step',index===end?'disabled':'')}</div>
      </div>
      <div class="site-story tone-${event.kind}"><div class="site-caption"><span>${event.phase} · ${event.probes&&!event.tracks.length?'Routing':direction}</span>${event.probes||event.canTest||t.snapshot?btn('site-snapshot',t.snapshot?'Back to updates':'Test this step',t.snapshot?'undo':'send','site-snapshot'):''}${btn('site-fields','Inspect '+Object.keys(event.fields).length+' fields','table','site-inspect')}</div>
      <h3>${event.title}</h3>${event.maps?.length?`<div class="site-maps">${event.maps.map(m=>`<b class="${m.includes('×')||m.includes('↻')?'bad':'good'}">${m}</b>`).join('')}</div>`:''}
      <p>${event.note}</p></div>`
  }
  function report(net,t,index,edit){
    const down=net.links.some(l=>!l.up)
    const fields=t.summary,old=t.prior
    const msg=t.snapshot?'Testing frozen tables · '+t.snapshot+'. Back to updates resumes the original timeline.':fields?`${edit} · ${fields.Before} → <b>${fields.After}</b> · ${fields['Route changes']} route changes`:
      t.ok?'Select a device or link to edit it. Use the arrow keys to step through the flow.':t.log.at(-1).note
    return `<span class="${t.ok?'good':'bad'}">${icon(t.ok?'pulse':'warning',17)}</span><p>${msg}</p>
      ${old?btn('site-compare',t.diff<0?'Same exchange':'First difference','changes','smallbutton'):''}
      ${down?btn('restore','Restore all','reset'):''}`
  }
  function comparison(t){
    const i=t.diff-t.start
    if(t.diff<0)return '<p>The selected exchange has the same messages and outcome after this edit. Check another traffic type or the device and routing tables.</p>'
    const a=t.prior.log[i],b=t.log[t.diff]
    const row=(title,was,now)=>`<tr><td>${title}</td><td>${was??'—'}</td><td>${now??'—'}</td></tr>`
    const fields=[...new Set([...Object.keys(a?.fields||{}),...Object.keys(b.fields)])].filter(k=>a?.fields[k]!==b.fields[k])
    return `<p>Event ${i+1} of the packet test is the first observable difference. The map is paused on that event.</p>`+matrix(['Detail','Previous','Current'],[row('Event',a?.title,b.title),row('Decision',a?.note,b.note),...fields.map(k=>row(k,a?.fields[k],b.fields[k]))],'')
  }
  function table(net,t,index,tab,filter){
    const e=t.log[index],name=id=>siteName(net,id),cell=(...values)=>'<tr>'+values.map(v=>'<td>'+v+'</td>').join('')+'</tr>'
    const topics=[['state','Device state','network'],['packet','Packet fields','table'],['routes','Routes','route'],['changes','Changes','changes'],['events','Event log','pulse'],['links','Links','connect']]
    const tabs=topics.map(([k,txt,ico])=>btn('site-tab',txt,ico,tab===k?'active':'',k)).join('')
    const tools=['state','routes','changes'].includes(tab)?list('site-filter',[[0,'All devices'],...net.nodes.filter(n=>tab==='state'||isL3(n)).map(n=>[n.id,name(n.id)])],filter,'Filter by device'):tab==='events'?btn('site-current','Find current','step'):tab==='links'?btn('restore','Restore all','reset','','',net.links.every(l=>l.up)?'disabled':''):'Event '+(index+1)+' / '+t.log.length
    let rows
    if(tab==='state'){
      const entries=[...e.data].filter(([k])=>!filter||k.startsWith(filter+'|')).sort(([a],[b])=>Number(e.delta.includes(b))-Number(e.delta.includes(a)))
      rows=matrix(['Device','Entry','Value at event '+(index+1)],entries.map(([k,v])=>{
        const [id,key]=k.split('|')
        return `<tr class="${e.delta.includes(k)?'lab-installed':''}"><td>${btn('node',name(+id),'','site-inline',id)}</td><td>${key}</td><td>${v}</td></tr>`
      }),'Add a device to inspect its state.')
    }else if(tab==='packet'){
      rows=matrix(['Field','Value','Context'],Object.entries(e.fields).map(([k,v])=>{
        const opt=optionBook.find(([n])=>k.startsWith(n+' ·'))
        return cell(k,v,opt?opt[3]:e.title)
      }),'This is a local decision. No packet crossed the wire.')
    }else if(tab==='events'){
      rows=`<div class="site-log">${t.log.map((f,i)=>btn('site-seek',`<small>${i+1}</small><b>${f.phase}</b><span>${f.title}</span><em>${f.a===f.b?name(f.a):name(f.a)+' → '+name(f.b)}</em>`,'',f.kind+(index===i?' current':''),i)).join('')}</div>`
    }else if(tab==='routes'){
      net=e.original||net
      const out=[]
      for(const [id,entries] of e.model.tables){
        if(filter&&id!==filter)continue
        for(const r of entries.values()){
          const changed=e.frameChanges?.some(c=>c.id===id&&c.dst===r.dst)
          const stale=r.first?.via&&!e.model.adj.get(id)?.some(n=>n.peer===r.first.via)
          const next=r.first?.via?r.installed.map(x=>name(x.via)+' · '+peerIP(id,x.via)).join(' / '):r.first?'Local':'—'
          out.push(`<tr class="${changed?'lab-installed':''}"><td>${name(id)}</td><td>${name(r.dst)} · ${r.prefix}</td><td>${next}</td><td>${r.first?.proto||'—'}</td><td>${r.first?r.first.ad+' / '+r.first.metric:'—'}</td><td class="${stale||!r.first?'bad':'good'}">${stale?'Stale':r.first?'Installed':'No route'}</td></tr>`)
        }
        const vlans=new Set(net.links.filter(l=>(l.a===id||l.b===id)&&linkReady(l)&&nodeOf(net,id).kind==='router').flatMap(linkVLANs))
        for(const v of vlans)out.push(cell(name(id),vlanIP(v,0)+'/24','VLAN '+v,'Connected','0 / 0','Gateway .1'))
      }
      rows=matrix(['Router','Prefix','Next hop','Protocol','AD / metric','State'],out,'Add a router or a VXLAN switch to populate the routing table.')
    }else if(tab==='changes'){
      const fmt=r=>r?.first?r.first.proto+' via '+name(r.first.via)+' · '+r.first.metric:'No route'
      const out=t.changes.filter(c=>!filter||filter===c.id).map(c=>cell(name(c.id),prefix(c.dst),fmt(c.old),fmt(c.row)))
      if(t.prior){
        const was=t.prior.log.at(-1).data,now=t.log.at(-1).data
        for(const k of new Set([...was.keys(),...now.keys()])){
          const [id,key]=k.split('|')
          if(was.get(k)!==now.get(k)&&(!filter||+id===filter)&&nodeOf(net,+id))out.push(cell(name(+id),key,was.get(k)||'—',now.get(k)||'—'))
        }
      }
      rows=matrix(['Device','Entry','Previous test','New test'],out,t.prior?'No change to this selection’s final entries.':'Edit a setting or take a link down to compare the results.')
    }else{
      rows=matrix(['Link','Mode','VLANs / protocol','Protection','State','Action'],net.links.map(l=>cell(
        btn('link',sitePort(net,l.a,l.b),'sliders','site-inline',siteKey(l)),l.mode,l.mode==='routed'?peers(net,l).join(', ')||'No peer':linkVLANs(l).join(', '),
        !secured(l)?'Off':l.secA===l.secB?'MACsec':'Mismatch',siteBadge(net,l,e.tree),btn('power',l.up?'Take down':'Restore','power','smallbutton',siteKey(l))
      )),'Use Connect to join devices.')
    }
    return {tabs,tools,rows}
  }
  return {picker,device,wire,packet,timeline,report,comparison,table}
}
