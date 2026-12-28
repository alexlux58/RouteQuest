import {icon} from './icons.js'
import {prefix,pathText} from './engine.js'
import {landscape,twinkle,island} from './art.js'
import {protocols,maxNodes,linkKey,linkOf,nodeOf,otherEnd,peerIP,side,router,cable,example,normalizeEndpoints,removeItem,parseLab,peers,calculate,walkRoute,blockedHop,distributionTree,routeChanges} from './topology.js'
import {failureFrames} from './convergence.js'
import {deviceLimit,equipment,sitePresets,isHost,isL3,isBridge,deviceName,siteName,sitePort,siteIP,linkReady,siteBadge,siteFields,wireFields,requestFields,validSiteField,appliance,attach,normalizeSite,parseSite,siteFromRouters,exampleSite,siteRoutes,modesFor} from './fabric.js'
import {traceSite,testAtEvent} from './traffic.js'
import {createSiteView,chooseTest,hostField} from './campus.js'
import {createLive,liveKey,liveStamp} from './live.js'
import {createLiveView,liveMap,liveMarkers} from './live-view.js'
import {createCaptureView,filterGuide} from './capture-view.js'
import {createFollowView} from './follow-view.js'
const $=id=>document.getElementById('lab-'+id)
const routeStorage='routequest-topology-1',siteStorage='routequest-enterprise-2'
let storage=routeStorage,enterprise=false,siteRun=null,siteIndex=0,siteTimer=0,siteStep=true,siteTab='state',siteFilter=0
const siteEvent=()=>siteRun?.log[siteIndex]
const readNet=raw=>enterprise?parseSite(raw):parseLab(raw)
const compute=n=>enterprise?siteRoutes(n):calculate(n)
const nameOf=id=>enterprise?siteName(net,id):'R'+id
const limit=()=>enterprise?deviceLimit:maxNodes
const presetList=()=>enterprise?[...sitePresets,...presets.filter(p=>p[0]!=='stream')]:presets
const choices=[...protocols,'Static']
const presets=[
  ['diamond','OSPF failover','Two paths, one preferred next hop.'],
  ['ring','Six-router ring','A cross-link and alternate paths.'],
  ['mixed','Three route sources','OSPF, RIP and a floating static route.'],
  ['reflect','BGP route reflector','R2 reflects between two clients. R4 is external.'],
  ['stream','Multicast branches','Two receivers and a backup branch.']
]
const label=e=>nameOf(e.a)+' ↔ '+nameOf(e.b)
const keyOf=e=>linkKey(e.a,e.b)
const selectedLink=()=>net.links.find(l=>keyOf(l)===selected)
const ids=()=>net.nodes.map(n=>n.id)
const allLinks=id=>net.links.filter(l=>l.a===id||l.b===id)
const entry=(at,dest)=>model.tables.get(at)?.get(dest)
const left=()=>reverse&&!net.multi?net.dest:net.source
const right=()=>reverse&&!net.multi?net.source:net.dest
const btn=(action,txt,ico='',cls='smallbutton',value='',extra='')=>`<button type="button" data-lab="${action}" data-value="${value}" class="${cls}" ${extra}>${ico?icon(ico,17):''}${txt}</button>`
const solo=(action,title,ico,extra='')=>btn(action,'',ico,'square','',`aria-label="${title}" title="${title}" ${extra}`)
const list=(field,items,current,name,extra='')=>`<span class="select-wrap"><select aria-label="${name}" data-field="${field}" ${extra}>${items.map(([v,t])=>`<option value="${v}" ${v===current?'selected':''}>${t}</option>`).join('')}</select>${icon('down',14)}</span>`
const routerList=(key,current,name,available=ids())=>list(key,available.length?available.map(i=>[i,nameOf(i)]):[[0,'—']],current,name,available.length?'':'disabled')
const num=(key,title,value,min=1,max=65535)=>`<label class="lab-field"><span>${title}</span><input data-field="${key}" type="number" inputmode="numeric" value="${value}" aria-label="${title}" min="${min}" max="${max}"></label>`
const switcher=(key,title,value)=>`<label class="lab-check"><input type="checkbox" data-field="${key}" ${value?'checked':''}><span>${title}</span></label>`
const siteView=createSiteView({btn,solo,list,num,switcher,matrix,routerFields,linkFields})
const liveView=createLiveView({btn,solo,matrix,list,siteView})
let world=null,captureView=null,followView=null,liveTab='packets',liveFilter='all',liveOn=false,liveFrame=0,liveLast=0,liveFraction=0,lastPaint=0
let liveSaved=true
const textPath=p=>p.length?pathText(p):'—'
const neighbors=r=>r?.installed.map(x=>x.via?'R'+x.via:'Local').join(' + ')||'—'
const stat=row=>row?.first?`${row.first.proto} · ${neighbors(row)} · ${row.first.metric}`:'No route'
let root,fx,net,model,before,changes=[],lastEdit='',history=[],redo=[],selected='',inspecting=1
let reverse=false,connect=0,tool='',tab='table',detail=0,drag,points={},timer,trace=[],running=false,generation=0
let notice='',result=null,autoSave=true,expanded=false,wasMoving=false,transit=null
let stepping=false,replay=null,playTimer=0
const currentFrame=()=>replay?.frames[replay.index]
const visibleLink=l=>replay?.index===0&&keyOf(l)===replay.key?{...l,up:true}:l
const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
function template(){
  return `<section class="lab-head">
    <div><div class="lab-title"><h1>Sandbox</h1><div class="lab-workspaces">${btn('workspace','Routing','','','routing')}${btn('workspace','Enterprise','layers','','enterprise')}${btn('workspace','Live','pulse','','live')}</div><span id="lab-stats"></span></div>
    <p id="lab-instructions"></p></div>
    <div class="lab-actions">
      ${btn('steps','Step by step','step','outline')}
      <div class="lab-history">${solo('undo','Undo','undo')}${solo('redo','Redo','redo')}</div>
      ${btn('files','Topologies','folder','outline')}${btn('blank','New lab','plus','outline')}
      ${solo('help','Sandbox guide','help')}
    </div>
  </section>
  <div class="workspace lab-layout">
    <section id="lab-board" class="panel">
      <div class="lab-tools">
        ${btn('add','Add router','plus')}${btn('connect','Connect','connect')}${btn('break','Toggle links','power')}
        <label class="lab-global"><span>All routers</span><span id="lab-global"></span></label>
        ${solo('expand','Expand map','expand')}
      </div>
      <div id="lab-transport" hidden></div>
      <div class="lab-fieldmap"><div class="map" id="lab-map" aria-label="Editable routing topology">
        <canvas id="lab-bg" aria-hidden="true"></canvas><canvas id="lab-stars" aria-hidden="true"></canvas>
        <svg id="lab-lines" width="100%" height="100%" aria-hidden="true"></svg><div id="lab-routers"></div><div id="lab-badges"></div>
        <svg id="lab-preview" width="100%" height="100%" aria-hidden="true"></svg>
        <div id="lab-dots"></div><div id="lab-switch" class="direction"></div><div id="lab-empty"></div>
        <div id="lab-key" class="legend"></div>${btn('speed','','speed','glass')}
        <div id="lab-notice" role="status"></div>
      </div></div>
      <div id="lab-timeline" hidden></div>
    </section>
    <div class="lab-side">
      <section class="panel" id="lab-send"></section>
      <aside class="panel" id="lab-inspect"></aside>
    </div>
  </div>
  <div id="lab-update" aria-live="polite"></div>
  <section class="panel data" id="lab-data"><div class="tabbar"><div class="tabs" id="lab-tabs"></div><div id="lab-tabletools"></div></div>
    <div id="lab-rows"></div>
  </section>
  <footer><span id="lab-saved"></span>${btn('help','Sandbox guide','book','')}</footer>
  <dialog id="lab-dialog" class="guide" aria-labelledby="lab-modal-title"></dialog>
  <input id="lab-file" type="file" accept=".json,application/json" hidden>`
}
function saveLab(){
  try{localStorage.setItem(storage,JSON.stringify(net));autoSave=true}catch{autoSave=false}
  $('saved').textContent=autoSave?'Saved in this browser · Simulated IPv4':'Local storage unavailable · Export to keep this lab'
}
function snapshot(){
  return {data:JSON.stringify(net),selected,inspecting}
}
function stop(reason=''){
  generation++
  transit=null
  running=false
  $('dots').replaceChildren()
  if(reason){trace.push(['Stopped',reason,'drop']);result={text:reason,ok:false}}
  flash('')
}
function commit(name,action,options={}){
  if(replay&&!options.layout)exitReplay()
  const old=options.old||snapshot()
  const original=model
  action()
  if(enterprise){chooseTest(net);normalizeSite(net)}else normalizeEndpoints(net)
  if(JSON.stringify(net)===old.data){
    if(world&&options.fresh)openLive('',false)
    redraw();return
  }
  history.push(old)
  if(history.length>70)history.shift()
  redo=[]
  if(!options.layout){
    if(running&&(!options.live||net.multi))stop('Topology edited. Send again to test the new path.')
    else if(running)trace.push(['Edit',name+(options.failure?'. Routers still use their previous tables.':'. Tables recalculated.'),'reply'])
    else result=null
    if(enterprise){
      refreshSite(options.fresh?null:JSON.parse(old.data),name)
      saveLab();redraw()
      return
    }
    model=calculate(net)
    if(transit&&!linkOf(net,transit.from,transit.to)?.up)transit.failed=true
    before=options.fresh?null:original
    changes=before?routeChanges(before,model):[]
    lastEdit=name
    detail=0
    if(options.fresh){trace=[];tab='table';reverse=false;result=null}
    if(options.failure)startReplay(options.failure)
  }
  saveLab()
  redraw()
}
function undo(back){
  const stack=back?history:redo
  if(!stack.length)return
  exitReplay()
  stop()
  const old=stack.pop()
  ;(back?redo:history).push(snapshot())
  const previous=net
  net=readNet(old.data)
  selected=old.selected;inspecting=old.inspecting
  if(enterprise)refreshSite(previous,back?'Edit undone':'Edit restored')
  else{before=model;model=calculate(net);changes=routeChanges(before,model)}
  lastEdit=back?'Edit undone':'Edit restored'
  tool='';connect=0;detail=0;result=null;reverse=false
  saveLab();redraw()
}
function replaceNet(next,name){
  tool='';connect=0
  commit(name,()=>{
    net=next
    selected=net.links.length?keyOf(net.links[0]):net.source
    inspecting=net.source
  },{fresh:true})
  $('dialog').close()
  flash(name+'. Undo to go back.')
}
function flash(text,duration=2600){
  clearTimeout(timer)
  notice=text
  drawNotice()
  if(text&&duration)timer=setTimeout(()=>{notice='';drawNotice()},duration)
}
function drawNotice(){
  const msg=notice||(tool==='connect'?connect?nameOf(connect)+' selected · Choose another '+(enterprise?'device':'router'):'Select the first '+(enterprise?'device':'router')+' to connect':tool==='break'?'Select links to take them down or restore them':'')
  $('notice').textContent=msg
  $('notice').hidden=!msg
  $('key').hidden=!!msg
}
function commonProtocol(){
  const routers=enterprise?net.nodes.filter(isL3):net.nodes
  if(!routers.length)return net.proto
  const primary=routers[0].protos
  if(primary.length>1||routers.some(n=>n.protos.join()!==primary.join()))return 'Mixed'
  return primary[0]||'Static'
}
function redraw(){
  root.classList.toggle('enterprise',enterprise)
  root.classList.toggle('sim-live',!!world)
  root.querySelector('[data-lab=steps]').hidden=!!world
  for(const el of root.querySelectorAll('[data-lab=workspace]'))el.setAttribute('aria-pressed',String(el.dataset.value===(world?'live':enterprise?'enterprise':'routing')))
  if(!model.tables.has(inspecting))inspecting=net.source
  if(!selectedLink()&&!nodeOf(net,selected))selected=net.source
  $('stats').textContent=`${net.nodes.length} ${enterprise?'devices':'routers'} · ${net.links.length} links`
  const add=root.querySelector('.lab-tools [data-lab=add]')
  add.innerHTML=icon('plus',17)+(enterprise?'Add device':'Add router')
  if(world)renderLive()
  else if(enterprise)siteTimeline()
  else renderTimeline()
  const global=commonProtocol(),items=choices.map(p=>[p,p==='Static'?'Static only':p])
  if(global==='Mixed')items.unshift(['Mixed','Mixed'])
  $('global').innerHTML=list('global',items,global,'Set protocol on all routers')
  if(global==='Mixed')$('global').querySelector('option').disabled=true
  for(const [name,disabled] of Object.entries({undo:!history.length,redo:!redo.length,add:net.nodes.length>=limit(),connect:net.nodes.length<2,break:!net.links.length})){
    const b=root.querySelector(`[data-lab="${name}"]`)
    b.disabled=disabled
    if(['connect','break'].includes(name))b.setAttribute('aria-pressed',String(tool===name))
  }
  $('board').dataset.mode=tool
  if(!expanded)renderInspector()
  if(world){liveRefresh();return}
  if(enterprise){
    $('send').innerHTML=siteView.packet(net,siteRun)
    drawMap()
    renderSiteRows()
    return
  }
  renderSend()
  drawMap()
  renderReport()
  renderRows()
}
function renderSend(){
  const f=walkRoute(model,left(),right())
  const tree=net.multi?distributionTree(net,model):null
  const route=f.hops[0]?.route
  const text=tree?`${tree.branches.length} of ${net.receivers.length} receivers`:!net.dest?'Add two routers':f.ok?textPath(f.path):`No path · R${f.path.at(-1)}`
  const badge=net.multi?'232.1.1.1':!route?'':route.proto==='RIP'?`${route.metric} hops`:['OSPF','IS-IS'].includes(route.proto)?`Cost ${route.metric}`:route.proto
  const target=net.multi?btn('receivers',net.receivers.length+' joined','network','smallbutton'):routerList('dest',net.dest,'Packet destination')
  $('send').innerHTML=`<div class="lab-spread"><h2>${icon('send',19)}Packet test</h2>${list('traffic',[[0,'Unicast'],[1,'Multicast']],+net.multi,'Traffic type')}</div>
    <div class="lab-test"><label>Source${routerList('source',net.source,'Packet source')}</label>
      ${net.multi?icon('arrow',17):solo('swap','Swap source and destination','changes',!net.dest?'disabled':'')}
      <label>${net.multi?'Receivers':'Destination'}${target}</label>
    </div>
    ${replay&&!tree?packetPreview():`<div class="lab-path ${!tree&&!f.ok||tree&&!tree.branches.length?'bad':''}" title="${tree?text:f.ok?text:f.why}"><span>${text}</span><b>${badge}</b></div>`}
    ${btn('send',running?'Stop test':net.multi?'Send stream':'Send packet',running?'stop':'send','primary'+(running?' busy':''),'',!net.dest||net.multi&&!net.receivers.length?'disabled':'')}`
}
function linkFields(l,only=false){
  const a=nodeOf(net,l.a),b=nodeOf(net,l.b)
  const shared=a.protos.filter(p=>b.protos.includes(p))
  const cost=shared.some(p=>['OSPF','IS-IS'].includes(p))
  const modes=peers(net,{...l,up:true})
  const rows=[]
  if(cost)rows.push(`<div class="lab-fields">${num('costA',`${nameOf(l.a)} → ${nameOf(l.b)} cost`,l.costA)}${num('costB',`${nameOf(l.b)} → ${nameOf(l.a)} cost`,l.costB)}</div>`)
  if(shared.includes('EIGRP'))rows.push(`<div class="lab-fields">${num('bw','Bandwidth · Mbps',l.bw,1,10000)}${num('delay','Delay · 10 µs',l.delay)}</div>`)
  if(shared.includes('BGP')){
    rows.push(`<div class="lab-fields">${num('weightA',`Weight at ${nameOf(l.a)}`,l.weightA,0)}${num('weightB',`Weight at ${nameOf(l.b)}`,l.weightB,0)}</div>`)
    if(a.asn!==b.asn)rows.push(`<div class="lab-fields">${num('lpA',`Local pref at ${nameOf(l.a)}`,l.lpA,0)}${num('lpB',`Local pref at ${nameOf(l.b)}`,l.lpB,0)}</div>`)
    else rows.push(switcher('clientA',`${nameOf(l.a)} reflects for client ${nameOf(l.b)}`,l.clientA)+switcher('clientB',`${nameOf(l.b)} reflects for client ${nameOf(l.a)}`,l.clientB))
  }
  if(shared.includes('RIP'))rows.push('<p>RIP counts one hop across this link.</p>')
  if(net.multi)rows.push(switcher('pim','PIM enabled',l.pim))
  if(only)return '<div class="lab-options">'+rows.join('')+'</div>'
  const explain=modes.length?modes.join(' · '):shared.length?'Check area, level or process numbers.':'No shared protocol. Static routes can still use this link.'
  return `<div class="lab-spread"><h2>${icon('sliders',20)}${label(l)}</h2>
    <span class="status ${l.up?'good':'bad'}">${l.up?'Up':'Down'}</span>${solo('remove','Delete link','trash')}</div>
    <p class="lab-line">${l.up?'':'Offline · '}${explain}</p>
    <div class="lab-options">${rows.join('')}</div>
    ${btn('power',l.up?'Take link down':'Restore link','power','lab-power '+(l.up?'danger':'restore'),keyOf(l))}
    ${stepping&&!l.up?btn('replay','Replay failure','step','smallbutton',keyOf(l)):''}`
}
function routerFields(n,only=false){
  const ls=allLinks(n.id),fields=[]
  if(n.protos.includes('OSPF')||n.protos.includes('IS-IS'))fields.push(num('area','Area',n.area,0))
  if(n.protos.includes('IS-IS'))fields.push(`<label class="lab-field">IS-IS level${list('level',[[1,'Level 1'],[2,'Level 2']],n.level,'IS-IS level')}</label>`)
  if(n.protos.includes('EIGRP'))fields.push(num('group','EIGRP AS',n.group))
  if(n.protos.includes('BGP'))fields.push(num('asn','BGP AS',n.asn,1,65534))
  const controls=`<p class="lab-line">Routing protocols · select one or more</p>
    <div class="lab-chips">${protocols.map(p=>btn('protocol',p,'','',p,`aria-pressed="${n.protos.includes(p)}"`)).join('')}</div>
    <div class="lab-fields">${fields.join('')}</div>`
  if(only)return controls
  return `<div class="lab-spread"><h2>${icon('network',18)}Router R${n.id}</h2><span class="code">${prefix(n.id)}</span>${solo('remove','Delete router','trash')}</div>
    ${controls}
    <div class="lab-end">${btn('static','Static routes · '+n.statics.length,'route')}${btn('ports','Links · '+ls.length,'connect')}</div>`
}
function renderInspector(){
  if(replay){renderKnowledge();return}
  const l=selectedLink(),n=nodeOf(net,selected),el=$('inspect')
  if(enterprise){
    const pos=el.scrollTop
    el.innerHTML=l?siteView.wire(net,l,world?captureView.inspector(l):''):siteView.device(net,n,!!world)
    if(el.dataset.selection===String(selected))el.scrollTop=pos
    el.dataset.selection=String(selected)
    return
  }
  el.innerHTML=l?linkFields(l):n?routerFields(n):`<h2>${icon('sliders')}Inspector</h2><p>Add a router to configure its routing protocols. Connect two routers to edit their link.</p>`
}
function paint(){
  if(root.hidden)return
  landscape($('bg'),$('stars'),1,net.multi)
  twinkle($('stars'),0)
  drawMap()
}
function dimensions(){
  const {width:w,height:h}=$('map').getBoundingClientRect()
  if(enterprise){
    const count=net.nodes.length
    const size=Math.max(42,Math.min(count>12?68:count>7?84:count>4?102:135,w*(count>7?.108:count>4?.155:.19),h*.26))
    return {w,h,size,padX:size*.5+6,padY:Math.max(64,size*.52+24)}
  }
  const size=Math.max(48,Math.min(net.nodes.length<=4?154:net.nodes.length<8?117:89,w*(net.nodes.length<6?.187:.148),h*.34))
  return {w,h,size,padX:size*.45+3,padY:Math.min(h*.31,Math.max(76,size*.55+18))}
}
function drawMap(){
  if(root.hidden)return
  const {w,h,size,padX,padY}=dimensions()
  if(!w||!h)return
  const moving=drag?.moved
  points={}
  const clip=(val,pad,length)=>Math.min(length-pad,Math.max(pad,length*val/100))
  for(const n of net.nodes){
    const x=clip(n.x,replay?Math.max(padX,w<=555?39:60):padX,w)
    // Leave room for two-line knowledge labels under the direction selector.
    const minY=replay&&x<245?size*.2+(w<=555?95:91):0
    points[n.id]=[x,Math.max(minY,clip(n.y,padY,h))]
  }
  const event=world?liveMap(world,net):enterprise?siteEvent():null
  const probe=enterprise||net.multi?null:walkRoute(model,left(),right())
  const paths=enterprise?event.tracks:net.multi?distributionTree(net,model).branches.map(p=>reverse?[...p].reverse():p):[probe.path]
  const loop=probe?.reason==='loop'?probe.path.slice(probe.path.indexOf(probe.path.at(-1))):[]
  const looping=new Set(loop.slice(1).map((b,i)=>linkKey(loop[i],b)))
  const live=new Map()
  for(const p of paths)p.slice(1).forEach((b,i)=>live.set(linkKey(p[i],b),p[i]))
  const color=enterprise?(event.kind==='control'?'#ffd271':event.phase==='Reply'||/reply|ACK|OFFER/i.test(event.title)?'#d9b9ff':'#54ffbf'):reverse?'#d9b9ff':'#54ffbf'
  $('map').style.setProperty('--active',color)
  $('map').style.setProperty('--node-size',size+'px')
  const wires=[],badges=[],occupied=[]
  const visibleEdges=event?.original?.links||net.links
  for(const l of visibleEdges.map(visibleLink).sort((a,b)=>world?0:Number(live.has(keyOf(b)))-Number(live.has(keyOf(a))))){
    const key=keyOf(l),active=live.has(key),inLoop=looping.has(key)
    const a=active?live.get(key):l.a,b=otherEnd(l,a)
    const [x,y]=points[a],[u,v]=points[b]
    const angle=Math.atan2(v-y,u-x)*180/Math.PI
    const attr=`x1="${x}" y1="${y}" x2="${u}" y2="${v}"`
    const blocked=enterprise&&event.tree.ports.get(key)?.blocked
    const stroke=!l.up||inLoop||enterprise&&!linkReady(l)?'#ff8796':active?color:blocked?'#f6bf6a':'#c0c8f6'
    const line=(width,ink,extra='')=>`<line ${attr} stroke-width="${width}" stroke="${ink}" ${extra}/>`
    const mark=(t,flip=false)=>`<path transform="translate(${x+(u-x)*t} ${y+(v-y)*t}) rotate(${angle+(flip?180:0)})" d="M-4 -5 2 0 -4 5" stroke="${stroke}" stroke-linejoin="round" stroke-width="3" fill="none"/>`
    const length=Math.hypot(u-x,v-y)
    wires.push(line(selected===key?12:7,selected===key?'#f7faff35':'#0d194c80')+
      line(active?3.5:2.6,stroke,active?'':'stroke-dasharray="7 6" stroke-linecap="round"')+
      (active&&length>size*1.5?mark(.31,inLoop&&loop.length===3)+mark(.69):'')+
      line(19,'transparent',`class="lab-hit" data-lab="link" data-value="${key}"`))
    const listening=world?.capture.taps.has(key)
    if(listening)wires.push(line(1.5,'#ff9bab','stroke-dasharray="2 9" pointer-events="none"'))
    const modes=peers(net,l)
    const main=entry(a,right())?.first
    const proto=active&&main&&modes.includes(main.proto)?main.proto:modes[0]
    const forward=l['cost'+side(l,a)],back=l['cost'+side(l,b)]
    let text=!l.up?'Down':inLoop?'Loop':!proto?'Up':proto==='RIP'?'1 hop':proto==='EIGRP'?l.delay*10+' µs':proto.endsWith('BGP')?proto:forward===back?forward:active?forward:`${forward}/${back}`
    if(net.multi&&!l.pim&&l.up)text='PIM off'
    if(enterprise)text=siteBadge(net,l,event.tree)
    const radius=Math.max(16,String(text).length*4.2+10)
    // In Live, keep the middle of the wire clear for the moving packets.
    // Use a fixed side even when the next frame travels in reverse.
    const sign=a===l.a?1:-1
    const offsets=world?[29,-29]:[0]
    const spot=[.5,.37,.63,.25,.75,.17,.83].flatMap(t=>offsets.map(o=>[
      x+(u-x)*t-sign*o*(v-y)/(length||1),y+(v-y)*t+sign*o*(u-x)/(length||1)
    ])).find(([sx,sy])=>
      (!world||sx>radius&&sx<w-radius&&sy>16&&sy<h-40)&&
      !occupied.some(([bx,by,r])=>Math.abs(bx-sx)<radius+r+4&&Math.abs(by-sy)<32)&&
      !Object.values(points).some(([px,py])=>Math.abs(px-sx)<size*.39+radius&&Math.abs(py-sy)<size*.34+(world&&py>sy?37:10)))
    if(!spot&&enterprise)continue
    if(!spot&&key!==selected&&length<size*1.25)continue
    const [mx,my]=spot||[(x+u)/2,(y+v)/2]
    if(!spot&&key!==selected&&net.links.length>6)continue
    occupied.push([mx,my,radius])
    badges.push(btn('link',text,'',`lab-tag ${listening?'cap-on':''} ${active?'active':''} ${l.up&&!inLoop&&(!enterprise||linkReady(l))?blocked?'site-block':'':'down'} ${key===selected?'focus':''}`,key,
      `aria-label="${label(l)} link, ${l.up?'up':'down'}" title="${label(l)} · ${modes.join(' / ')||text}" style="left:${mx}px;top:${my}px"`))
  }
  $('lines').innerHTML=wires.join('')+messageArrows()
  if(world)liveMotion()
  else if(enterprise)siteMotion(event,color)
  else showPreview(paths,color)
  $('badges').innerHTML=badges.join('')
  for(const old of [...$('routers').children])if(!points[old.dataset.value])old.remove()
  for(const n of net.nodes){
    const [x,y]=points[n.id]
    const source=world?n.kind==='pc':n.id===net.source,target=world?['dns','dhcp','boot'].includes(n.kind):net.multi?net.receivers.includes(n.id):n.id===net.dest
    const role=source?'start':target?net.multi?'user':'end':'hub'
    const tag=source?reverse&&!net.multi?'Target':'Source':target?net.multi?'Joined':reverse?'Reply':'Destination':n.protos.includes('BGP')?'AS '+n.asn:''
    const active=paths.some(p=>p.includes(n.id))
    let el=$('node-'+n.id)
    if(!el){
      el=document.createElement('button')
      el.id='lab-node-'+n.id
      el.dataset.lab='node'
      el.dataset.value=n.id
      el.innerHTML='<canvas aria-hidden="true"></canvas><span></span>'
      $('routers').append(el)
    }
    el.style.left=x+'px'
    el.style.top=y+'px'
    if(moving)continue
    if(enterprise){
      const part=event.a===n.id||event.b===n.id||active
      const item=deviceName(n)
      el.className=`lab-node ${role} ${selected===n.id?'focus':''} ${connect===n.id?'anchor':''} ${part?'site-actor':''} ${part&&event.kind==='drop'?'site-fail':''}`
      el.title=item+' · '+equipment[n.kind][0]+' · '+(world?world.address(n.id)||'Awaiting DHCP':siteIP(n))
      el.setAttribute('aria-label',equipment[n.kind][0]+' '+item)
      el.querySelector('span').textContent=item
      const sprite=n.role==='root'?'root':n.kind==='dns'&&n.role!=='resolver'?'server':equipment[n.kind][2]
      island(el.querySelector('canvas'),n.id,role,part,false,sprite)
      continue
    }
    const state=replay?routerState(n.id):null
    const dropping=replay&&probe&&!probe.ok&&probe.reason!=='loop'&&probe.path.at(-1)===n.id
    el.className=`lab-node ${role} ${selected===n.id?'focus':''} ${connect===n.id?'anchor':''} ${state?.tone||''} ${currentFrame()?.actors.includes(n.id)?'actor':''} ${dropping?'blocked':''}`
    el.title=`R${n.id} · ${prefix(n.id)} · ${n.protos.join(', ')||'Static only'}${state?' · '+state.name:''}`
    el.setAttribute('aria-label',`Router R${n.id}${tag?' '+tag:''}${state?' · '+state.name:''}`)
    el.querySelector('span').innerHTML=`R${n.id}${state?`<small>${state.name}</small>`:tag&&size>=97?`<small>${tag}</small>`:''}`
    island(el.querySelector('canvas'),n.id,role,active,net.multi&&target)
  }
  if(moving)return
  $('switch').hidden=enterprise||!net.dest
  $('switch').innerHTML=[net.multi?'Stream':'Forward',net.multi?'Joins':'Return'].map((t,i)=>btn('view',t,i?'back':'arrow',+reverse===i?'selected':'',i,`aria-pressed="${+reverse===i}"`)).join('')
  $('empty').innerHTML=!net.nodes.length?`<h2>Build your first path</h2><p>Add two routers, then choose Connect.</p>${btn('add','Add router','plus','outline')}`:''
  if(enterprise&&!net.nodes.length)$('empty').innerHTML=`<h2>Build a network</h2><p>Place a client, switch and server.</p>${btn('add','Add device','plus','outline')}`
  $('empty').hidden=!!net.nodes.length
  const lost=visibleEdges.filter(l=>!visibleLink(l).up).length
  $('key').innerHTML=`<i></i>${net.multi?'Tree':'Active path'}<i class="dashed"></i>Idle${lost?`<span class="bad">${lost} down</span>`:''}`
  if(world)$('key').innerHTML='<b style="color:#ffd271">DHCP</b><b style="color:#81d9ff">DNS</b><b style="color:#59f6bd">Ping</b><b style="color:#ceacff">ZTP</b>'
  else if(event?.maps?.length)$('key').innerHTML='<i class="site-forward"></i>Out<i class="site-return"></i>Back'
  else if(enterprise)$('key').innerHTML=`<i></i>Current hop<i class="dashed"></i>Idle${lost?'<span class="bad">'+lost+' down</span>':''}`
  if(replay)$('key').innerHTML=`<i></i>${net.multi?'Tree':'Packet'}${currentFrame().kind==='learn'?'<i class="news"></i>Update':''}${probe&&!probe.ok?`<span class="bad">${loop.length?'Loop':'Drop at R'+probe.path.at(-1)}</span>`:''}`
  root.querySelector('[data-lab=speed]').innerHTML=icon('speed',15)+fx.speed()+'×'
  drawNotice()
}
function hole(){
  if(!net.nodes.length)return [18,50]
  if(net.nodes.length===1)return [net.nodes[0].x<50?82:18,50]
  let max=-1,best
  for(const x of [50,30,70,13,87,40,60,22,78])for(const y of [50,23,77,37,63]){
    const d=Math.min(...net.nodes.map(r=>Math.hypot((r.x-x)*1.8,r.y-y)))
    if(d>max){max=d;best=[x,y]}
  }
  return best
}
function moveRouter(id,x,y){
  const n=nodeOf(net,id)
  n.x=Math.min(95,Math.max(5,Math.round(x)))
  n.y=Math.min(88,Math.max(12,Math.round(y)))
}
function startDrag(e){
  const el=e.target.closest('.lab-node')
  if(!el||e.button!==0||tool==='connect'||replay)return
  const id=Number(el.dataset.value)
  el.setPointerCapture(e.pointerId)
  drag={el,id,startX:e.clientX,startY:e.clientY,x:points[id][0],y:points[id][1],old:snapshot()}
}
function moveDrag(e){
  if(!drag)return
  const {startX,startY,x,y,id}=drag
  const dx=e.clientX-startX,dy=e.clientY-startY
  if(!drag.moved&&Math.hypot(dx,dy)<5)return
  drag.moved=true
  const {w,h}=dimensions()
  moveRouter(id,(x+dx)/w*100,(y+dy)/h*100)
  drawMap()
}
function finishDrag(e){
  if(!drag)return
  const {id,old,moved}=drag
  drag=null
  if(!moved)return
  wasMoving=true
  setTimeout(()=>{wasMoving=false},0)
  const {size}=dimensions()
  const [x,y]=points[id]
  if(e.type==='pointercancel'||ids().some(j=>j!==id&&Math.hypot(x-points[j][0],y-points[j][1])<size*.7)){
    net=readNet(old.data)
    drawMap();flash('Leave a little room between devices.')
    return
  }
  commit('Move router',()=>{selected=id;inspecting=id},{layout:true,old})
}
function addRouter(){
  if(net.nodes.length>=maxNodes)return flash('This lab holds up to 16 routers.')
  let id=1
  while(nodeOf(net,id))id++
  const [x,y]=hole()
  tool='';connect=0
  commit(`Added R${id}`,()=>{
    net.nodes.push(router(id,x,y,net.proto))
    net.nodes.sort((a,b)=>a.id-b.id)
    selected=id;inspecting=id
  })
  fx.tone(640)
  flash(`R${id} added · ${net.nodes.length===1?'Add one more router':'Drag to position or use Connect'}`)
}
function chooseNode(id){
  if(replay){watchRouter(id);return}
  if(tool==='connect'){
    if(!connect){connect=id;flash('');drawMap();return}
    if(connect===id){connect=0;flash('Choose a different device.');drawMap();return}
    const newLink=enterprise?attach(net,connect,id):cable(connect,id)
    if(linkOf(net,connect,id)){flash('That link already exists. Choose another device.');return}
    tool='';connect=0
    commit(`Connected ${label(newLink)}`,()=>{
      net.links.push(newLink);selected=keyOf(newLink)
    })
    fx.tone(740);flash('Link added · Select Connect to build another.')
    return
  }
  selected=id;inspecting=id;detail=0;tab='table'
  if(enterprise){sitePause();siteFilter=id;siteTab='state'}
  focusEditor()
}
function focusEditor(){
  if(expanded)toggleExpand()
  redraw()
  if(innerWidth<=960)$('inspect').scrollIntoView({block:'nearest'})
}
function flipLink(key){
  const l=net.links.find(e=>keyOf(e)===key)
  if(!l)return
  if(!enterprise&&stepping&&l.up&&expanded)toggleExpand()
  commit(`${label(l)} ${l.up?'down':'restored'}`,()=>{l.up=!l.up;selected=key},{live:true,failure:!enterprise&&stepping&&l.up?l:null})
  fx.tone(l.up?640:230)
  if(enterprise)return
  if(replay){
    const box=$('board').getBoundingClientRect()
    if(box.top<0||box.top>innerHeight*.45)$('board').scrollIntoView({block:'start'})
    return
  }
  if(!running)flash(`${label(l)} ${l.up?'restored':'down'} · ${changes.length} route changes`,1800)
}
function toggleExpand(){
  expanded=!expanded
  $('board').classList.toggle('lab-expanded',expanded)
  const control=root.querySelector('[data-lab=expand]')
  control.innerHTML=icon(expanded?'closeExpand':'expand',17)
  control.title=expanded?'Shrink map':'Expand map'
  control.setAttribute('aria-label',control.title)
  if(!expanded)renderInspector()
}
function renderReport(){
  const broken=net.links.filter(l=>!visibleLink(l).up).length
  const selectedPath=walkRoute(model,left(),right())
  const prev=before?walkRoute(before,left(),right()):null
  const changed=prev&&(prev.ok!==selectedPath.ok||textPath(prev.path)!==textPath(selectedPath.path))
  const pathName=p=>p.ok?textPath(p.path):'No path'
  let msg='',status=''
  if(model.warnings.length){msg=model.warnings.join(' ');status='bad'}
  else if(result){msg=result.text;status=result.ok?'good':'bad'}
  else if(replay)[msg,status]=packetOutcome()
  else if(net.nodes.length<2)msg='Add two routers to start a packet test.'
  else if(net.multi){
    const tree=distributionTree(net,model)
    msg=tree.failures.map(f=>`R${f.id} missed · ${f.why}`).join(' ')||`Group 232.1.1.1 · ${tree.branches.length} receivers reachable`
    if(tree.failures.length)status='bad'
  }else if(changed&&net.dest){
    msg=`${lastEdit} · ${pathName(prev)} ${icon('changes',16).replace('class="icon"','class="icon lab-change-icon"')} <strong>${pathName(selectedPath)}</strong>`
    status=selectedPath.ok?'good':'bad'
  }else if(!selectedPath.ok){msg=selectedPath.why;status='bad'}
  else if(!walkRoute(model,right(),left()).ok){msg='One-way path. The reply has no complete route.';status='bad'}
  else if(before)msg=`${lastEdit} · ${changes.length?`${changes.length} routing entries changed`:'No change to installed routes'}`
  else if(lastEdit)msg=lastEdit
  if(!msg&&!broken){$('update').hidden=true;return}
  $('update').hidden=false
  $('update').innerHTML=`<span class="${status}">${icon(status==='bad'?'warning':result?'tick':'route',17)}</span><p>${msg}</p>
    ${broken&&!replay?btn('restore','Restore all','reset'):''}${result?btn('jump','View trace','pulse','smallbutton','trace'):changes.length?btn('jump','See changes','changes','smallbutton','changes'):''}`
}
function describeRoute(id,dst,r){
  if(!r)return `R${id} has no installed route to ${prefix(dst)}. Check the link state and neighboring protocols.`
  if(!r.via)return `This /32 belongs to R${id}. A packet for this address is delivered locally.`
  const start=`${r.proto} via R${r.via} · `
  if(r.proto==='Static')return start+`Configured next hop ${peerIP(id,r.via)} with distance ${r.ad}. A working local interface does not guarantee reachability beyond R${r.via}.`
  if(r.asPath)return start+`Weight ${r.weight}, local preference ${r.lp}, AS path ${r.asPath.join(' ')||'empty (internal)'}.`
  if(r.proto==='EIGRP')return start+`Neighbor reports ${r.rd}. Minimum bandwidth ${r.bw} Mbps and total delay ${r.delay*10} µs give 256 × (${Math.floor(10000/r.bw)} + ${r.delay}) = ${r.metric}.`
  return start+`${r.localCost} on this link + ${r.remaining} remaining = ${r.metric} ${r.proto==='RIP'?'hops':'cost units'}.`
}
function explain(id,row){
  const f=walkRoute(model,id,row.dst)
  const reasons=[describeRoute(id,row.dst,row.first)]
  if(row.installed.length>1)reasons.push(`Equal-cost next hops ${neighbors(row)}. This test flow uses the lowest router ID.`)
  for(const r of row.entries.filter(r=>!row.installed.includes(r))){
    reasons.push(`${r.proto} via R${r.via} lost on administrative distance (${r.ad} versus ${row.first.ad})${r.ad===row.first.ad?' using the lab’s tie-break':''}.`)
  }
  for(const r of row.entries.flatMap(r=>r.other||[]))reasons.push('Other BGP offer · '+describeRoute(id,row.dst,r))
  const fixed=nodeOf(net,id).statics.find(r=>r.dst===row.dst)
  if(fixed&&blockedHop(model,id,fixed.via))reasons.push(`Static next hop R${fixed.via} is down.`)
  if(row.first?.via)reasons.push(`Forwarding path · ${textPath(f.path)}${f.ok?'':'. '+f.why}`)
  return reasons.map(s=>`<p>${s}</p>`).join('')
}
function matrix(head,rows,empty){
  return rows.length?`<div class="scroll"><table><thead><tr>${head.map(s=>`<th>${s}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:`<p class="empty">${icon('info')}${empty}</p>`
}
function renderRows(){
  const sections=[['table','Routing table','table'],['changes','Changes','changes',changes.length],['trace','Packet trace','pulse',trace.length],['links','Links','connect']]
  $('tabs').innerHTML=sections.map(([v,name,ico,n])=>btn('tab',name+(n?` <small>${n}</small>`:''),ico,tab===v?'active':'',v)).join('')
  $('tabletools').innerHTML=tab==='table'?`Router ${routerList('inspect',inspecting,'Inspect routes at router')}`:
    tab==='changes'?`<span>${lastEdit||'All routers'}</span>`:
    tab==='trace'&&trace.length?btn('clear','Clear trace','','','',running?'disabled':''):
    tab==='links'?btn('restore','Restore all','reset','','',net.links.every(l=>l.up)?'disabled':''):''
  const rows=[]
  if(tab==='table'){
    const target=net.multi?net.source:right()
    const data=Array.from(model.tables.get(inspecting)?.values()||[])
    const priority=r=>r.dst===target?-2:r.dst===inspecting?1:0
    data.sort((a,b)=>priority(a)-priority(b)||a.dst-b.dst)
    for(const row of data){
      const r=row.first,dst=row.dst
      const change=changes.find(x=>x.id===inspecting&&x.dst===dst)
      const stale=r?.via&&blockedHop(model,inspecting,r.via)
      const justChanged=currentFrame()?.changes.some(x=>x.id===inspecting&&x.dst===dst)
      const status=stale?'Dead next hop':change?.kind||(!r?'No route':r.via?row.installed.length>1?'ECMP':'Installed':'Local')
      const via=r?.via?row.installed.map(v=>`<b>R${v.via}</b><span class="secondary">${peerIP(inspecting,v.via)}</span>`).join('<br>'):'—'
      rows.push(`<tr class="detail ${dst===target?'lab-target':''} ${justChanged?'lab-installed':''}" data-lab="row" data-value="${dst}">
        <td><b>R${dst}</b><span class="secondary">${row.prefix}</span></td><td>${via}</td>
        <td>${r?`<span class="proto">${r.proto}</span>`:'—'}</td><td>${r?.ad??'—'}</td>
        <td>${r?.asPath?`AS ${r.asPath.join(' ')||'internal'}`:r?.metric??'—'}</td>
        <td><span class="status ${!r||stale?'bad':change?'lab-changed':'good'}">${status}</span></td>
        <td class="last"><button aria-label="Explain route to R${dst}" aria-expanded="${detail===dst}">${icon(detail===dst?'down':'right',16)}</button></td></tr>`)
      if(detail===dst)rows.push(`<tr class="note"><td colspan="7">${change?`<p>Before · ${stat(change.old)}</p>`:''}${explain(inspecting,row)}</td></tr>`)
    }
    $('rows').innerHTML=matrix(['Destination','Next hop','Protocol','Distance','Metric / AS path','Status',''],rows,'Add a router to see its routing table.')
  }else if(tab==='changes'){
    for(const d of [...changes].sort((a,b)=>Number(b.id===inspecting)-Number(a.id===inspecting))){
      const changeText=r=>r?.first?`${neighbors(r)} · ${r.first.proto} [${r.first.ad}/${r.first.metric}]${r.first.asPath?` · AS ${r.first.asPath.join(' ')||'internal'} · W ${r.first.weight} · LP ${r.first.lp}`:''}`:'No route'
      rows.push(`<tr class="detail" data-lab="diff" data-value="${d.id}-${d.dst}"><td>R${d.id}</td><td class="code">${prefix(d.dst)}</td>
        <td>${changeText(d.old)}</td><td>${changeText(d.row)}</td><td><span class="status ${d.kind==='Withdrawn'?'bad':'good'}">${d.kind}</span></td>
        <td class="last"><button aria-label="Inspect R${d.id} route to R${d.dst}">${icon('right',16)}</button></td></tr>`)
    }
    $('rows').innerHTML=matrix(['Router','Destination','Before [AD/metric]','After [AD/metric]','Change',''],rows,replay?'No installed routes have changed since the start of this replay.':before?'This edit did not change any installed routes.':'Change a protocol, metric or link to compare every router before and after.')
  }else if(tab==='trace'){
    $('rows').innerHTML=trace.length?`<ol class="trace-list">${trace.map(([tag,text,cls],i)=>`<li class="${cls}"><small>${String(i+1).padStart(2,'0')}</small><b>${tag}</b><span>${text}</span></li>`).join('')}</ol>`:'<p class="empty">Send a packet to see the exact lookups and the reply.</p>'
  }else{
    for(const l of net.links.map(visibleLink)){
      rows.push(`<tr><td>${btn('link',label(l),'sliders','',keyOf(l))}</td><td class="code">10.${l.a}.${l.b}.0/30</td><td>${peers(net,l).join(', ')||'—'}</td>
        <td>${l.costA} / ${l.costB}</td><td><span class="status ${l.up?'good':'bad'}">${l.up?'Up':'Down'}</span></td>
        <td>${replay&&keyOf(l)===replay.key&&!replay.index?btn('next','Show failure','step'):btn('power',l.up?'Take down':'Restore','power','smallbutton',keyOf(l))}</td></tr>`)
    }
    $('rows').innerHTML=matrix(['Link','Subnet','Adjacencies','Costs ↔','State','Action'],rows,'Use Connect to join two routers.')
  }
  const headers=$('rows').querySelectorAll('th')
  for(const cell of $('rows').querySelectorAll('tr:not(.note) td'))cell.dataset.label=headers[cell.cellIndex]?.textContent||''
}
function log(place,msg,cls=''){
  trace.push([place,msg,cls])
  renderRows()
}
async function animate(hops,ticket,reply=false){
  const dots=hops.map(()=>{
    const el=document.createElement('div')
    el.className='packet'+(reply?' reply':'')
    el.innerHTML=icon('send',17)
    $('dots').append(el)
    return el
  })
  const start=performance.now(),duration=820/fx.speed()
  fx.tone(reply?650:480,.12,.025)
  await new Promise(resolve=>{
    function frame(t){
      if(ticket!==generation)return resolve()
      const part=Math.min(1,(t-start)/duration)
      for(const [i,{from,to}] of hops.entries()){
        const [x,y]=points[from],[u,v]=points[to],f=reduce()?+(part>.5):part
        dots[i].style.left=x+(u-x)*f+'px'
        dots[i].style.top=y+(v-y)*f+'px'
        dots[i].style.rotate=Math.atan2(v-y,u-x)*180/Math.PI+45+'deg'
      }
      if(part===1)resolve()
      else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  dots.forEach(el=>el.remove())
}
function phase(back){
  reverse=back
  if(!replay)inspecting=left()
  detail=0
  drawMap()
  renderSend()
  renderRows()
}
async function travel(ticket,back){
  phase(back)
  const dst=right()
  let id=left()
  // Seeing the same router is only a loop if it is still using the same table.
  // A downstream failure can legitimately send the probe back through its source.
  const visited=new Map(),cls=back?'reply':''
  let budget=64
  while(id!==dst){
    if(ticket!==generation)return
    const r=entry(id,dst)?.first
    const table=model.tables.get(id)
    if(!r||visited.get(id)===table||budget--===0){
      const text=!r?`R${id} has no route to ${prefix(dst)}.`:budget<0?'The packet reached its 64-hop limit.':`Loop detected at R${id}. ${model.pending?'The probe stops at the repeated lookup while tables disagree.':'Check the configured next hops.'}`
      log('Drop',text,'drop')
      return {ok:false,text}
    }
    visited.set(id,table)
    const next=r.via
    const blocked=blockedHop(model,id,next)
    if(blocked){
      log('R'+id,`Lookup ${prefix(dst)}. ${describeRoute(id,dst,r)}`,cls)
      log('Drop',blocked,'drop')
      return {ok:false,text:blocked}
    }
    transit={from:id,to:next,failed:false}
    log('R'+id,`Lookup ${prefix(dst)}. ${describeRoute(id,dst,r)} Forward to ${peerIP(id,next)}.`,cls)
    flash(`${back?'Reply':'Packet'} · R${id} → R${next} · ${r.proto}`,0)
    await animate([{from:id,to:next}],ticket,back)
    if(ticket!==generation)return
    const drop=transit.failed
    transit=null
    if(drop){
      const text=`R${id}–R${next} failed in transit. Resend to use the new table.`
      log('Drop',text,'drop')
      return {ok:false,text}
    }
    id=next
  }
  log('R'+dst,back?'Reply received. Round trip complete.':'Request received. Now look up the reply independently.',cls)
  return {ok:true,text:'Round trip complete.'}
}
async function stream(ticket){
  const {levels,branches,failures}=distributionTree(net,model)
  phase(true)
  for(const f of failures)log('R'+f.id,'Cannot join. '+f.why,'drop')
  for(const level of [...levels].reverse()){
    const hops=level.map(({from,to})=>({from:to,to:from}))
    for(const h of hops)log('Join',`R${h.from} → R${h.to} toward source R${net.source}.`,'reply')
    flash('PIM joins · Toward R'+net.source,0)
    await animate(hops,ticket,true)
    if(ticket!==generation)return
  }
  phase(false)
  for(const level of levels){
    for(const h of level)log('R'+h.from,`Send 232.1.1.1 to R${h.to}. R${h.to} expects this source on the link from R${h.from}.`)
    flash(`Downstream · ${level.length} ${level.length===1?'copy':'copies'}`,0)
    await animate(level,ticket)
    if(ticket!==generation)return
  }
  const text=`${branches.length} of ${net.receivers.length} receivers reached. ${failures[0]?.why||''}`
  log('Stream',text)
  return {ok:!failures.length,text}
}
async function send(){
  if(running){stop('Test stopped.');redraw();return}
  tool='';connect=0
  pausePlayback()
  result=null;trace=[]
  if(replay)trace.push([replay.index?'Step '+replay.index:'Before',story(currentFrame())[0]+'. Probing the current tables.','reply'])
  const ticket=++generation
  running=true
  redraw()
  const bounds=$('map').getBoundingClientRect()
  if(bounds.top<0||bounds.bottom>innerHeight)$('board').scrollIntoView({block:'start',behavior:'instant'})
  let outcome
  if(net.multi)outcome=await stream(ticket)
  else{
    outcome=await travel(ticket,false)
    if(outcome?.ok&&ticket===generation){
      outcome=await travel(ticket,true)
      if(outcome&&!outcome.ok)outcome.text='Request arrived. Reply failed. '+outcome.text
    }
  }
  if(ticket!==generation)return
  running=false
  result=outcome
  fx.tone(result.ok?825:240,.2)
  if(!replay){reverse=false;inspecting=net.source}
  else if(result.ok)reverse=false
  flash(result.ok?result.text:'Dropped · See packet trace',2400)
  redraw()
}
function dialog(title,content){
  if(playTimer){pausePlayback();renderTimeline()}
  const d=$('dialog')
  if(world)livePause()
  else if(enterprise){sitePause();siteTimeline()}
  d.innerHTML=`${btn('close','','x','close','','aria-label="Close"')}<div class="eyebrow">${enterprise?'Enterprise':'Routing'} sandbox</div><h2 id="lab-modal-title">${title}</h2>${content}`
  if(!d.open)d.showModal()
  d.scrollTop=0
}
function files(){
  dialog('Choose a topology',`<p>Open an example or bring back an exported lab. Undo restores the previous layout.</p>
    ${enterprise?btn('copy-routers','Copy my routing lab','layers','outline'):btn('to-site','Extend this layout in Enterprise','layers','outline')}
    <div class="lab-presets">${presetList().map(([id,name,desc])=>`<button data-lab="preset" data-value="${id}">${icon('network')}<span><b>${name}</b><small>${desc}</small></span>${icon('right')}</button>`).join('')}</div>
    <div class="footline">${btn('export','Export JSON','export','outline')}${btn('import','Import JSON','import','outline')}</div>
    <p id="lab-import-error" role="alert"></p>`)
}
function help(){
  if(world)return liveHelp()
  if(enterprise)return siteHelp()
  dialog('Build a routing lab',`<div class="article">
    <p>Start with <b>Topologies → OSPF failover</b>. Predict the next hop for R1 when R1–R2 fails. Take that link down and compare the old and new entries under <b>Changes</b>. Send a packet and read each lookup in <b>Packet trace</b>.</p>
    <p><b>New lab</b> clears the map. Add up to ${maxNodes} routers, drag them into place, then choose <b>Connect</b> and pick two endpoints. Each router owns one /32 loopback. Every link gets an independent /30 subnet. The table focuses on loopbacks. Open a row for the decision.</p>
    <p><b>All routers</b> replaces the dynamic protocols on every router and sets the default for new ones. Select a router to mix protocols or install a static route. A static route uses one neighboring next hop. Each protocol learns independently with no redistribution. Lower administrative distance (AD) wins across sources. Ties use default source order. Equal-cost interior routes share the table. This flow picks the lowest neighbor ID.</p>
    <p>OSPF neighbors need the same area. IS-IS routers need the same level, and a shared area at Level 1. Each router has one area and level. Both protocols add outgoing costs. RIP uses hop count, with 16 unreachable. EIGRP uses matching autonomous system (AS) numbers, bottleneck bandwidth and summed delays with classic weights.</p>
    <p>Enable BGP on neighbors. Different AS numbers create eBGP. Matching numbers create iBGP. Configure weight and external local preference on the receiving end of a link. Higher values win before shorter AS paths, eBGP and finally lower neighbor ID. Mark internal peers as clients to reflect iBGP routes. All speakers in this lab explicitly set themselves as next hop, including reflectors.</p>
    <p>In <b>Multicast</b>, choose receivers for group 232.1.1.1. Protocol Independent Multicast (PIM) joins follow the unicast route toward the sender. The stream follows those branches in reverse. Each branch requires PIM enabled.</p>
    <h3>Watch a failure</h3>
    <p>Enable <b>Step by step</b> and take down a link. Use <b>Back</b> to see the intact network. Press <b>Next step</b>, the left and right arrow keys, or <b>Play</b>. Click a timeline segment to revisit a step. <b>Finish</b> jumps to the final tables. The × closes the replay with the link still down. <b>Restore</b> brings it back.</p>
    <p>First the link fails. Its endpoints detect the loss and recalculate. Gold envelopes carry routing information to neighbors. <b>Learned</b> means an update has arrived. The router still uses its previous next hop until it recalculates. Select the router to see what it heard. The table highlights entries installed in this step. <b>Changes</b> compares all routers with the start.</p>
    <p>Forward and Return are independent path predictions. A red × marks the first drop. A short-lived forwarding loop is called a <b>microloop</b>. Send a packet to test the request, followed by a reply only if the request arrived. Advance a step during a unicast test to change the next router’s lookup. The trace stops on a repeated lookup. A packet crossing a failed link can drop in transit.</p>
    <p>Steps are simulated events. Several routers can act together. Real devices have different timers and update order. Link-state protocols show the first notice of the failure. Other protocols exchange changed paths or withdrawals. The model skips detailed protocol handshakes and timers. Multicast rebuilds the tree from each step’s unicast lookups. Restoring a link and making other edits settle immediately.</p>
    <p>Use <b>Links</b> to reach overlapping links. Use arrow keys on a focused router to move it, or Escape to cancel an editing tool. Your lab saves in this browser. Use <b>Topologies</b> to export it as JSON.</p></div>`)
}
function statics(){
  const n=nodeOf(net,selected),targets=ids().filter(i=>i!==n.id&&(!enterprise||isL3(nodeOf(net,i)))),neighbors=allLinks(n.id).filter(l=>!enterprise||l.mode==='routed').map(l=>otherEnd(l,n.id))
  dialog(`Static routes on ${nameOf(n.id)}`,`<p>Choose a destination loopback and a directly connected next hop. A higher distance can make a route a backup. Each destination accepts one static route.</p>
    <div class="lab-presets">${n.statics.map(r=>`<button data-lab="unroute" data-value="${r.dst}"><span><b>${nameOf(r.dst)} · ${prefix(r.dst)}</b><small>Via ${nameOf(r.via)} · Distance ${r.ad}</small></span>${icon('trash')}</button>`).join('')}</div>
    ${neighbors.length?`<form id="lab-static-form"><div class="lab-fields"><label>Destination${routerList('target',targets.includes(net.dest)?net.dest:targets[0],'Static destination',targets)}</label>
      <label>Via${routerList('via',neighbors[0],'Next hop',neighbors)}</label>${num('ad','Distance',1,1,254)}</div>
      <button class="primary">Install or replace</button></form>`:'<p>Connect a neighbor first.</p>'}`)
}
function ports(){
  const list=allLinks(selected)
  dialog(`${nameOf(selected)} interfaces`,`<p>Open a link to edit its cost or status.</p><div class="lab-presets">${list.map(e=>
    `<button data-lab="edit" data-value="${keyOf(e)}"><span>${label(e)}<small>${enterprise?e.mode+' · '+siteBadge(net,e,world?liveMap(world,net).tree:siteEvent().tree):peerIP(otherEnd(e,selected),selected)+'/30 · '+(e.up?'Up':'Down')+' · '+(peers(net,e).join(' / ')||'No peer')}</small></span>${icon('right')}</button>`).join('')||'No interfaces yet.'}</div>
    ${btn('connect-selected','Connect from '+nameOf(selected),'connect','primary','',net.nodes.length<2?'disabled':'')}`)
}
function receivers(){
  dialog('Multicast receivers',`<p>Choose the routers that join the stream from R${net.source} to 232.1.1.1.</p>
    <div class="lab-joins">${ids().filter(i=>i!==net.source).map(i=>switcher('rx-'+i,`R${i} · ${prefix(i)}`,net.receivers.includes(i))).join('')}</div>
    ${btn('close','Done','tick','primary')}`)
}
function handleClick(e){
  const el=e.target.closest('[data-lab]')
  if(!el||el.disabled||wasMoving)return
  const {lab:action,value}=el.dataset
  const id=Number(value)
  const d=$('dialog')
  if(world&&action.startsWith('fp-')){followAction(action,value);return}
  if(world&&action.startsWith('cap-')){
    if(action==='cap-open')followView.close()
    if(action==='cap-help'){dialog('Inspect a capture',filterGuide);return}
    captureView.act(action,value)
    if(action==='cap-open'||action==='cap-toggle'){
      liveTab='capture';redraw()
      if(action==='cap-open')$('data').scrollIntoView({block:'start'})
    }
    return
  }
  if(world&&action.startsWith('live-')){liveAction(action,value);return}
  if(enterprise&&action.startsWith('site-')){siteAction(action,value);return}
  if(enterprise&&['connect','break','connect-selected','link','edit','files','static','ports','help','add'].includes(action))sitePause()
  switch(action){
    case 'workspace':location.hash=value==='live'?'sandbox-live':value==='enterprise'?'sandbox-enterprise':'sandbox';break
    case 'to-site':queuedSite=siteFromRouters(net);d.close();location.hash='sandbox-enterprise';break
    case 'copy-routers':{
      let data
      try{data=siteFromRouters(parseLab(localStorage.getItem(routeStorage)))}catch{data=siteFromRouters(example())}
      replaceNet(data,'Copied routing lab');break
    }
    case 'place-menu':deviceMenu();break
    case 'place':d.close();placeDevice(value);break
    case 'steps':if(enterprise){siteStep=!siteStep;sitePause();siteTimeline();flash(siteStep?'Edits pause at the first event':'Edits jump to the final result')}else toggleSteps();break
    case 'replay':{
      const l=net.links.find(e=>keyOf(e)===value)
      if(l&&!l.up){stop();startReplay(l);redraw()}
      break
    }
    case 'playback':playSteps();break
    case 'prev':seek(replay.index-1);break
    case 'next':seek(replay.index===replay.frames.length-1?0:replay.index+1);break
    case 'seek':seek(id);break
    case 'last':seek(replay.frames.length-1);break
    case 'finish':exitReplay();redraw();break
    case 'add':if(enterprise)deviceMenu();else addRouter();break
    case 'undo':case 'redo':undo(action==='undo');break
    case 'files':files();break
    case 'help':help();break
    case 'close':d.close();break
    case 'preset':replaceNet(enterprise?exampleSite(value):example(value),presetList().find(row=>row[0]===value)[1]);break
    case 'blank':replaceNet(enterprise?exampleSite('blank'):example('blank'),'New lab');break
    case 'speed':fx.cycle();drawMap();break
    case 'expand':toggleExpand();break
    case 'connect':case 'break':case 'connect-selected':
      connect=action==='connect-selected'?selected:0
      tool=connect?'connect':tool===action?'':action
      if(connect)d.close()
      flash('');redraw()
      if(connect)$('board').scrollIntoView({block:'nearest'})
      break
    case 'node':chooseNode(id);break
    case 'link':case 'edit':
      if(replay){
        if(value===replay.key&&replay.index===0){seek(1);break}
        pausePlayback();renderTimeline()
        flash(value===replay.key?'This link is down. Use Restore to bring it back.':'End replay with × to edit a different link.')
        break
      }
      if(action==='edit'){d.close();tool=''}
      if(tool==='break')flipLink(value)
      else{selected=value;tool='';connect=0;flash('');if(world&&liveTab==='capture'&&!followView.active())captureView.select(value);focusEditor()}
      break
    case 'power':flipLink(value);break
    case 'restore':
      commit('All links restored',()=>{for(const l of net.links)l.up=true},{live:true})
      if(!running)flash('All links restored')
      break
    case 'remove':{
      const l=selectedLink()
      const name=l?label(l):nameOf(selected)
      commit(`Removed ${name}`,()=>{
        removeItem(net,l?null:selected,l?keyOf(l):'')
        tool='';connect=0;selected=net.source
      })
      flash(`Removed ${name} · Undo to restore`)
      break
    }
    case 'protocol':{
      const n=nodeOf(net,selected)
      commit(`R${n.id} protocols updated`,()=>{
        n.protos=n.protos.includes(value)?n.protos.filter(p=>p!==value):[...n.protos,value]
      })
      break
    }
    case 'static':statics();break
    case 'ports':ports();break
    case 'unroute':{
      const n=nodeOf(net,selected)
      commit('Static route removed',()=>{n.statics=n.statics.filter(r=>r.dst!==id)})
      statics();break
    }
    case 'receivers':receivers();break
    case 'view':
      reverse=!!id
      if(!net.multi)inspecting=left()
      detail=0
      if(replay){pausePlayback();selected=inspecting;renderTimeline();renderInspector()}
      drawMap();renderSend();renderRows();renderReport()
      break
    case 'send':send();break
    case 'swap':setEndpoints(()=>{[net.source,net.dest]=[net.dest,net.source]});break
    case 'row':detail=detail===id?0:id;renderRows();break
    case 'jump':case 'tab':
      tab=value;renderRows()
      if(action==='jump')$('data').scrollIntoView({block:'nearest'})
      break
    case 'diff':[inspecting,detail]=value.split('-').map(Number);tab='table';if(replay)watchRouter(inspecting,detail);else renderRows();break
    case 'clear':trace=[];renderRows();break
    case 'export':{
      const a=document.createElement('a')
      a.download=enterprise?'RouteQuest-enterprise.json':'RouteQuest-topology.json'
      a.href=URL.createObjectURL(new Blob([JSON.stringify(net,null,2)],{type:'application/json'}))
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),5000)
      break
    }
    case 'import':$('file').click();break
  }
}
function setEndpoints(update){
  pausePlayback()
  stop()
  update()
  normalizeEndpoints(net)
  result=null;reverse=false;inspecting=net.source;detail=0
  if(replay){selected=inspecting;trace=[]}
  saveLab();redraw()
}
async function handleChange(e){
  const el=e.target,key=el.dataset.field
  if(el===$('file')){
    const file=el.files[0]
    if(!file)return
    try{
      if(file.size>300000)throw new Error('Too large')
      const data=readNet(await file.text())
      replaceNet(data,'Imported topology')
    }catch{
      $('import-error').textContent='Invalid file. Choose a RouteQuest topology JSON export.'+(enterprise?'':' For mixed devices, switch to Enterprise.')
    }
    el.value=''
    return
  }
  if(!key||el.closest('form'))return
  const value=el.value,id=Number(value)
  if(world&&key.startsWith('fp-')){followAction(key,value);return}
  if(world&&key.startsWith('cap-')){captureView.change(key,value);return}
  if(world&&key==='live-filter'){liveFilter=value;liveTab='events';renderLiveTable(true);return}
  if(enterprise&&key.startsWith('site-')){siteChange(el,key);return}
  if(key==='global'){
    if(value==='Mixed')return
    commit(`All routers · ${value}`,()=>{
      net.proto=value
      for(const n of net.nodes)if(!enterprise||isL3(n))n.protos=value==='Static'?[]:[value]
    })
  }else if(key==='source'||key==='dest'){
    setEndpoints(()=>{
      const other=key==='source'?'dest':'source'
      if(net[other]===id)net[other]=net[key]
      net[key]=id
    })
  }else if(key==='inspect'||key==='watch'){
    if(replay)watchRouter(id)
    else{inspecting=id;detail=0;renderRows()}
  }else if(key==='traffic'){
    setEndpoints(()=>{
      net.multi=!!id
      if(net.multi&&net.dest&&!net.receivers.length)net.receivers=[net.dest]
    })
  }else if(key.startsWith('rx-')){
    const rx=Number(key.slice(3))
    setEndpoints(()=>{net.receivers=el.checked?[...net.receivers,rx]:net.receivers.filter(x=>x!==rx)})
  }else{
    const l=selectedLink(),obj=l||nodeOf(net,selected)
    if(!obj||!Object.hasOwn(obj,key))return
    if(el.type==='number'&&(!value||!el.validity.valid)){
      el.value=obj[key]
      flash(`Enter a whole number from ${el.min} to ${el.max}.`)
      return
    }
    commit(`${l?label(l):nameOf(selected)} updated`,()=>{obj[key]=el.type==='checkbox'?el.checked:id})
  }
}
function handleSubmit(e){
  e.preventDefault()
  const field=k=>Number(e.target.querySelector(`[data-field="${k}"]`).value)
  const n=nodeOf(net,selected),dst=field('target'),via=field('via'),ad=field('ad')
  if(!(ad>=1&&ad<=254&&Number.isInteger(ad)))return
  commit(`R${selected} static route to R${dst}`,()=>{
    n.statics=n.statics.filter(r=>r.dst!==dst)
    n.statics.push({dst,via,ad})
    inspecting=n.id;tab='table'
  })
  $('dialog').close()
}
function handleKey(e){
  if(root.hidden||$('dialog').open||document.getElementById('modal').open)return
  if(e.key==='Escape'){
    if(followView?.active()&&liveTab==='capture')followAction('fp-back')
    else if(liveOn)livePause()
    else if(siteTimer){sitePause();siteTimeline()}
    else if(playTimer){pausePlayback();renderTimeline()}
    else if(tool){tool='';connect=0;flash('');redraw()}
    else if(expanded)toggleExpand()
    else if(running){stop('Stopped');redraw()}
    return
  }
  if(e.target.closest('input,select,textarea'))return
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(!e.shiftKey);return}
  if(followView?.active()&&liveTab==='capture'&&['ArrowLeft','ArrowRight'].includes(e.key)&&!e.target.closest('.lab-node')){
    e.preventDefault();followAction('fp-step',e.key==='ArrowLeft'?-1:1);return
  }
  if(world&&liveTab==='capture'&&['ArrowUp','ArrowDown'].includes(e.key)&&e.target.closest('.cap-record')){
    e.preventDefault()
    const el=e.target.closest('.cap-record')
    const next=e.key==='ArrowUp'?el.previousElementSibling:el.nextElementSibling
    if(next){next.click();next.focus();next.scrollIntoView({block:'nearest'})}
    return
  }
  if(world&&!e.target.closest('.lab-node')){
    if(e.key==='ArrowRight'){e.preventDefault();liveAction('live-skip','1')}
    else if(e.key===' '&&!e.target.closest('button')){e.preventDefault();liveAction('live-play','')}
    return
  }
  if(enterprise&&['ArrowLeft','ArrowRight'].includes(e.key)&&!e.target.closest('.lab-node')){
    e.preventDefault();siteSeek(siteIndex+(e.key==='ArrowRight'?1:-1));return
  }
  if(replay){
    if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();seek(replay.index+(e.key==='ArrowLeft'?-1:1))}
    return
  }
  const node=e.target.closest('.lab-node')
  if(!node||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
  e.preventDefault()
  const id=Number(node.dataset.value),n=nodeOf(net,id)
  const dx=(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)*2
  const dy=(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)*2
  commit('Move router',()=>moveRouter(id,n.x+dx,n.y+dy),{layout:true})
}

export function createSandbox(container,controls){
  root=container
  fx=controls
  root.innerHTML=template()
  try{net=parseLab(localStorage.getItem(storage))}catch{net=example()}
  selected=net.links.length?keyOf(net.links[0]):net.source
  inspecting=net.source
  model=calculate(net)
  root.addEventListener('click',handleClick)
  root.addEventListener('change',handleChange)
  root.addEventListener('submit',handleSubmit)
  $('send').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input')){e.preventDefault();e.target.blur()}})
  root.addEventListener('input',e=>{
    if(e.target.id==='lab-slider')siteSeek(+e.target.value,false,true)
    if(world&&e.target.id==='cap-filter')captureView.change('cap-filter',e.target.value)
  })
  $('inspect').addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target.matches('input')){e.preventDefault();e.target.blur()}
  })
  document.addEventListener('keydown',handleKey)
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&world)livePause()})
  window.addEventListener('pagehide',()=>{if(world)livePause()})
  $('map').addEventListener('pointerdown',startDrag)
  $('map').addEventListener('pointermove',moveDrag)
  $('map').addEventListener('pointerup',finishDrag)
  $('map').addEventListener('pointercancel',finishDrag)
  $('dialog').addEventListener('click',e=>{
    const r=$('dialog').getBoundingClientRect()
    if(e.target===$('dialog')&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))$('dialog').close()
  })
  new ResizeObserver(paint).observe($('map'))
  return {
    help,
    workspace:()=>world?'sandbox-live':enterprise?'sandbox-enterprise':'sandbox',
    show(enableSteps=false,site=false,useClock=false){
      if(world&&!useClock){livePause();followView.close();world=null;captureView=null;followView=null;siteRun=null;siteParent=null}
      if(useClock){sitePause();$('dialog').close()}
      if(site!==enterprise){
        sitePause();exitReplay();stop()
        if(expanded)toggleExpand()
        $('dialog').close()
        enterprise=site
        storage=enterprise?siteStorage:routeStorage
        try{net=readNet(localStorage.getItem(storage))}catch{net=enterprise?exampleSite(useClock?'busy':'branch'):example()}
        history=[];redo=[];tool='';connect=0;selected=enterprise?net.source:net.links.length?keyOf(net.links[0]):net.source
        inspecting=net.source;reverse=false;tab='table';changes=[];detail=0;trace=[];result=null;before=null
        model=compute(net);siteRun=null;lastEdit=''
      }
      if(enableSteps)stepping=true
      // A different tab may have edited the saved lab while a mission was open.
      try{
        const saved=localStorage.getItem(storage)
        if(saved&&saved!==JSON.stringify(net)){
          exitReplay()
          net=readNet(saved);selected=net.source;inspecting=net.source
          model=compute(net);siteRun=null;before=null;changes=[];lastEdit='';trace=[];result=null
          history=[];redo=[];tab='table';reverse=false;tool='';connect=0
        }
      }catch{}
      if(useClock){
        if(!world||!siteRun){
          let resume=''
          try{resume=localStorage.getItem(liveKey)}catch{}
          openLive(resume)
        }
      }else if(enterprise&&!siteRun)refreshSite()
      if(enterprise&&queuedSite){const next=queuedSite;queuedSite=null;replaceNet(next,'Copied routing lab')}
      saveLab();redraw();paint()
    },
    hide(){if(world)livePause();sitePause();pausePlayback();if(running)stop();if(expanded)toggleExpand();$('dialog').close()}
  }
}

// A replay is an inspection of one committed edit. Its cursor, control traffic
// and per-router tables never enter the topology file or the undo stack.
function watchRouter(id,row=0){
  pausePlayback()
  inspecting=id;selected=id;detail=row;tab='table'
  redraw()
}
function startReplay(link){
  const frames=failureFrames(net,link)
  replay={frames,index:1,key:keyOf(link),a:link.a,b:link.b}
  tool='';connect=0
  if(!running){tab='table';trace=[];result=null}
  setFrame(1)
}
function exitReplay(){
  if(!replay)return
  pausePlayback()
  if(running)stop('Replay ended.')
  model=replay.frames.at(-1).model
  before=replay.frames[0].model
  changes=routeChanges(before,model)
  lastEdit=`R${replay.a} ↔ R${replay.b} down`
  selected=replay.key
  replay=null
  result=null;reverse=false;detail=0;inspecting=net.source
  flash('')
}
function pausePlayback(){
  clearTimeout(playTimer)
  playTimer=0
  $('preview').replaceChildren()
}
function playSteps(){
  if(!replay)return
  if(playTimer){pausePlayback();renderTimeline();return}
  if(replay.index===replay.frames.length-1)seek(0)
  function advance(){
    if(!replay)return
    if(replay.index>=replay.frames.length-2)pausePlayback()
    else playTimer=setTimeout(advance,3300/fx.speed())
    seek(replay.index+1,true)
  }
  playTimer=setTimeout(advance,2300/fx.speed())
  renderTimeline();drawMap()
}
function setFrame(index){
  replay.index=index
  const frame=currentFrame()
  model=frame.model
  if(transit&&blockedHop(model,transit.from,transit.to))transit.failed=true
  before=replay.frames[0].model
  changes=routeChanges(before,model)
  lastEdit=index?`Before failure → step ${index}`:'Before failure'
  result=null;detail=0
  if(!running){
    const outward=walkRoute(model,net.source,net.dest)
    const back=walkRoute(model,net.dest,net.source)
    // Follow the first failing direction. Keep the return lookup visible
    // during the installation that fixes it.
    reverse=!net.multi&&outward.ok&&(!back.ok||frame.changes.some(c=>c.id===net.dest&&c.dst===net.source))
    const onPath=(reverse?back:outward).path
    const candidates=frame.changes.filter(c=>c.dst===(net.multi?net.source:right()))
    inspecting=candidates.find(c=>onPath.includes(c.id))?.id??candidates[0]?.id??
      frame.actors.find(id=>onPath.includes(id))??frame.actors[0]??net.source
    flash('')
  }
  selected=inspecting
}
function seek(index,automatic=false){
  if(!replay||!replay.frames[index])return
  if(!automatic)pausePlayback()
  // A single step forward can occur in flight. Scrubbing, rewinding or
  // changing an already-built multicast tree restarts the packet experiment.
  if(running&&(net.multi||index!==replay.index+1))stop()
  if(running)trace.push(['Step '+index,'The next hop will use this step’s table.','reply'])
  else trace=[]
  if(!running&&tab==='trace')tab='table'
  setFrame(index)
  redraw()
}
function toggleSteps(){
  stepping=!stepping
  if(!stepping)exitReplay()
  else if(selectedLink()?.up===false&&!running)startReplay(selectedLink())
  try{window.history.replaceState(null,'',stepping?'#sandbox-steps':'#sandbox')}catch{}
  redraw()
}
function routerState(id){
  const events=replay.frames.slice(0,replay.index+1)
  const last=events.findLast(f=>f.actors.includes(id))
  const learned=events.findLast(f=>['learn','detect'].includes(f.kind)&&f.actors.includes(id))
  const messages=learned?.mail.filter(m=>m.to===id)||[]
  const updated=events.some(f=>f.changes.some(c=>c.id===id))
  let name='Waiting',tone='idle'
  if(!replay.index)name='Ready'
  else if(last?.kind==='down'){name='Old table';tone='lost'}
  else if(last?.kind==='detect'){name='Detected';tone='aware'}
  else if(last?.kind==='learn'){name='Learned';tone='aware'}
  else if(last?.kind==='install'){name=updated?'Updated':'Unchanged';tone='ready'}
  else if(!model.pending)name='No update'
  return {name,tone,messages,last}
}
const actorsText=ids=>ids.length>3?`${ids.length} routers`:ids.map(i=>'R'+i).join(ids.length===2?' & ':', ')
const failureName=()=>`R${replay.a}–R${replay.b}`
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many)
function story(frame){
  const {kind,actors,mail,changes:delta}=frame
  const who=actorsText(actors)
  const modes=[...new Set(mail.map(m=>m.mode).filter(Boolean))].join(' · ')
  switch(kind){
    case 'before':return ['Before the failure',`${failureName()} is up. Send a test now, then predict the first hop that will fail.`]
    case 'down':return ['The link goes down',`${failureName()} cannot carry traffic. Every router still uses its old table. Send a packet to find the first drop.`]
    case 'detect':return ['Local detection',`${who} detect the lost interface${modes?' ('+modes+')':''}. They have yet to change their forwarding tables.`]
    case 'learn':return ['Neighbors learn about the change',`${who} ${actors.length===1?'receives':'receive'} ${modes} updates along the gold arrows. Forwarding still uses the previous routes.`]
    case 'install':{
      const count=delta.length?plural(delta.length,'route')+' changed.':'The installed routes stay the same.'
      const shortest=['OSPF','IS-IS'].includes(modes)
      return ['Routers recalculate',`${who} ${actors.length===1?'checks':'check'} ${shortest?'the shortest paths using the new link state':'available paths'}. ${count} Select a router to compare next hops.`]
    }
    case 'limit':return ['Simulation limit','The update rounds could not confirm a stable result. The lab shows its final calculation and withholds unstable routes.']
    case 'settled':return ['Convergence complete',`Updates have stopped. ${plural(changes.length,'route')} changed since the failure. ${net.multi?'Send a stream to test each branch.':'Test both directions. A stable table can still have no route.'}`]
  }
}
function renderTimeline(){
  const mode=root.querySelector('[data-lab=steps]')
  mode.setAttribute('aria-pressed',String(stepping))
  $('instructions').textContent=replay?'Follow the updates. Select a router or send a packet at any step.':
    stepping?'Take a link down to pause the network and step through convergence.':'Drag routers to move them. Select a router or link to configure it.'
  $('board').classList.toggle('lab-playing',!!replay)
  root.querySelector('.lab-tools').hidden=!!replay
  $('transport').hidden=$('timeline').hidden=!replay
  if(!replay){$('transport').replaceChildren();$('timeline').replaceChildren();return}
  const {index,frames}=replay
  const end=frames.length-1,done=index===end
  const active=document.activeElement
  const keep=active.closest('#lab-transport,#lab-timeline')?active.dataset.lab:''
  const [title,caption]=story(currentFrame())
  $('transport').innerHTML=`<strong>${icon('pulse',18)}${failureName()} <small class="${index?'bad':'good'}">${index?'Down':'Up'}</small></strong>
    <div class="lab-playback">
      ${btn('prev','<span>Back</span>','left','smallbutton','','aria-label="Previous step" '+(!index?'disabled':''))}
      ${btn('playback',playTimer?'Pause':'Play',playTimer?'pause':'play','smallbutton')}
      ${btn('next',done?'Replay':'Next step',done?'reset':'arrow','smallbutton')}
    </div>
    ${solo('finish','End replay and return to editing','x')}`
  $('timeline').innerHTML=`<div class="lab-progress"><b>${index?`Step ${index} of ${end}`:'Before'}</b>
    <div>${frames.map((f,i)=>btn('seek','','',i===index?'here':i<index?'past':'',i,
      `aria-label="${i?'Step '+i+' · ':''}${story(f)[0]}" title="${i?'Step '+i+' · ':''}${story(f)[0]}" ${i===index?'aria-current="step"':''}`)).join('')}</div>
    ${btn('last','Finish','step','','',done?'disabled':'')}</div>
    <div class="lab-story" aria-live="polite"><h3>${title}</h3><p>${caption}</p></div>`
  if(keep){
    const next=keep==='seek'?`[data-lab=seek][data-value="${index}"]`:`[data-lab=${keep}]`
    root.querySelector(next)?.focus({preventScroll:true})
  }
}
function packetPreview(){
  const preview=(from,to,back)=>{
    const f=walkRoute(model,from,to)
    const failed=f.path.at(-1)
    const badge=f.ok?icon('check',16):f.reason==='loop'?'Loop':`Drop at R${failed}`
    const path=f.path.length>5?`R${from} → … → R${failed}`:textPath(f.path)
    return btn('view',`<b>${back?'Return':'Forward'}</b><span>${path}</span><em>${badge}</em>`,'',
      `flow-path ${f.ok?'pass':'fail'} ${back===reverse?'viewing':''}`,+back,
      `title="${textPath(f.path)} · ${f.why}" aria-pressed="${back===reverse}"`)
  }
  return `<div class="lab-preview">${preview(net.source,net.dest,false)}${preview(net.dest,net.source,true)}</div>`
}
function packetOutcome(){
  if(net.multi){
    const tree=distributionTree(net,model)
    const f=tree.failures[0]
    return f?[`R${f.id} cannot join. ${f.why}`,'bad']:[`${plural(tree.branches.length,'receiver')} reachable on the current tree.`,'good']
  }
  const f=walkRoute(model,net.source,net.dest),back=walkRoute(model,net.dest,net.source)
  if(f.ok&&back.ok)return ['Both paths work. Send a packet to trace the request and reply.','good']
  const failing=f.ok?back:f
  const lead=f.ok?'Request arrives. Reply fails. ':'Request fails. '
  if(failing.reason!=='loop')return [lead+failing.why,'bad']
  const loop=failing.path.slice(failing.path.indexOf(failing.path.at(-1)))
  const temporary=model.pending&&walkRoute(replay.frames.at(-1).model,f.ok?net.dest:net.source,f.ok?net.source:net.dest).reason!=='loop'
  const why=loop.length===3?`Both routers point at each other for ${prefix(f.ok?net.source:net.dest)}.`:'The probe stops at the first repeated lookup.'
  return [lead+(temporary?'Temporary forwarding loop':'Forwarding loop')+' · '+textPath(loop)+'. '+why,'bad']
}

function learnedFrom(id,state){
  const {messages,last}=state
  if(!replay.index)return 'The link is up. Compare this route with the next few steps.'
  if(!last)return model.pending?'No update has reached this router yet. It still uses its previous routes.':'No update reached this router for this failure.'
  if(last.kind==='down')return 'The link has failed. This router has not detected the loss yet.'
  const text=messages.map(m=>{
    if(!m.from)return `Local interface to R${id===replay.a?replay.b:replay.a} lost${m.mode?' · '+m.mode:''}`
    if(m.mode==='OSPF')return `R${m.from} sent an OSPF link-state advertisement`
    if(m.mode==='IS-IS')return `R${m.from} sent an IS-IS link-state packet`
    const summary=[m.withdraw.length?plural(m.withdraw.length,'withdrawal'):'',m.update.length?plural(m.update.length,'new path'):''].filter(Boolean)
    const changed=m.withdraw.concat(m.update)
    const detail=changed.length===1?' for '+prefix(changed[0]):''
    return `R${m.from} sent ${m.mode} · ${summary.join(', ')}${detail}`
  }).join('. ')
  return text+'. '+(last.kind==='install'?last.changes.some(c=>c.id===id)?'Table updated.':'No change to installed routes.':'Waiting to recalculate.')
}
function renderKnowledge(){
  const id=inspecting,state=routerState(id)
  const local=changes.filter(c=>c.id===id)
  const target=net.multi||id===net.dest?net.source:id===net.source?net.dest:right()
  const focus=local.find(c=>c.dst===target)||local[0]
  const dst=focus?.dst??(target===id?net.dest:target)
  const old=before.tables.get(id)?.get(dst),row=entry(id,dst)
  function format(r){
    if(!r.first)return 'No route'
    const {proto,asPath,metric,via}=r.first
    if(!via)return 'Local'
    const cost=asPath?'AS '+(asPath.join(' ')||'internal'):proto==='RIP'?plural(metric,'hop'):proto==='Static'?'':'cost '+metric
    return `${proto} via ${neighbors(r)}${cost?' · '+cost:''}`
  }
  const change=!!focus
  const wait=state.tone==='aware'||state.tone==='lost'
  const stale=row.first?.via&&blockedHop(model,id,row.first.via)
  $('inspect').innerHTML=`<div class="lab-spread"><h2>${icon('table',18)}Router ${routerList('watch',id,'Follow router')}</h2><span class="knowledge ${state.tone}">${state.name}</span></div>
    <p class="lab-knowledge">${learnedFrom(id,state)}</p>
    <div class="lab-decision">
      <div>To R${dst} <b>${prefix(dst)}</b></div>
      <div><span>Before</span>${format(old)}</div>
      <div class="${stale||!row.first?'bad':change?'good':wait?'pending':''}"><span>Now</span>${format(row)}</div>
    </div>
    <div class="lab-end">${btn('jump','Table','table','smallbutton','table')}${btn('power','Restore '+failureName(),'reset','smallbutton',replay.key)}</div>`
}

// Put control messages alongside the wire. The unicast arrows and the packet
// sprite stay on the wire and follow only the installed next hop.
function messageArrows(){
  const frame=currentFrame()
  if(frame?.kind!=='learn')return ''
  const seen=new Set(),arrows=[]
  for(const {from,to} of frame.mail){
    const key=from+'-'+to
    if(seen.has(key))continue
    seen.add(key)
    const [x,y]=points[from],[u,v]=points[to]
    const angle=Math.atan2(v-y,u-x)*180/Math.PI
    const length=Math.hypot(u-x,v-y)
    const end=length*.8,start=length*.2
    const motion=reduce()?'':`<animateMotion path="M${start} 0 H${end-10}" dur="${1.65/fx.speed()}s" repeatCount="indefinite"/>`
    arrows.push(`<g class="lab-message" transform="translate(${x} ${y}) rotate(${angle}) translate(0 -23)" fill="#ffd271" stroke="#382848" stroke-linejoin="round">
      <path d="M${start} 0 H${end}" stroke-width="4"/>
      <path d="M${start} 0 H${end}" stroke="#ffd271" stroke-width="2" stroke-dasharray="5 3"/>
      <path d="M${end+3} 0 l-12 -7 2 7 -2 7 Z" stroke-width="1.5"/>
      <g transform="translate(${motion?0:length*.5} 0)">${motion}<rect x="-8" y="-6" width="16" height="12" rx="2" stroke-width="1.6"/>
      <path d="M-7 -5 L0 1 L7 -5" fill="none" stroke-width="1.5"/></g>
    </g>`)
  }
  return arrows.join('')
}

// Autoplay previews the selected direction once per step. A manual packet
// test performs actual hop-by-hop lookups and records a separate trace.
function showPreview(paths,color){
  const svg=$('preview')
  svg.replaceChildren()
  if(!playTimer||running||reduce())return
  const tracks=paths.filter(p=>p.length>1)
  const hops=Math.max(1,...tracks.map(p=>p.length-1))
  svg.innerHTML=tracks.map(path=>{
    const route=path.map(id=>points[id].join(' ')).join(' L')
    const time=Math.min(.74,2/hops)*(path.length-1)/fx.speed()
    return `<g><animateMotion path="M${route}" rotate="auto" dur="${time}s" fill="freeze"/>
      <path d="M12 0 -9 -8 -5 0 -9 8 Z" fill="${color}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>`
  }).join('')
}

// Enterprise playback keeps the inspector live. Rewinding changes only the
// observation point, never the saved topology or its undo stack.
let queuedSite=null,siteParent=null
function refreshSite(previous=null,name=''){
  sitePause()
  lastEdit=name
  siteParent=null
  if(world){
    if(previous)world.change(net,name)
    else openLive('',false)
    liveStore()
    return
  }
  siteRun=traceSite(net,previous,name)
  siteIndex=siteStep?0:siteRun.log.length-1
  model=siteRun.model
  if(!previous)siteTab='state'
  siteFilter=0
}
function deviceMenu(){
  if(net.nodes.length>=deviceLimit)return flash('Up to '+deviceLimit+' devices fit in a lab.')
  dialog('Add device',siteView.picker())
  for(const [i,c] of [...$('dialog').querySelectorAll('.site-picker canvas')].entries()){
    const kind=c.closest('[data-value]').dataset.value
    island(c,i+1,kind==='pc'?'start':isBridge({kind})?'hub':'user',true,false,equipment[kind][2])
  }
}
function placeDevice(kind){
  if(net.nodes.length>=deviceLimit||!Object.hasOwn(equipment,kind))return
  let id=1
  while(nodeOf(net,id))id++
  const [x,y]=hole()
  const n=appliance(kind,id,x,y,net.proto)
  tool='';connect=0
  commit('Added '+deviceName(n),()=>{
    net.nodes.push(n)
    net.nodes.sort((a,b)=>a.id-b.id)
    selected=id;inspecting=id
    if(kind==='pc'&&nodeOf(net,net.source)?.kind!=='pc')net.source=id
    if(isHost(n)&&(!net.dest||isBridge(nodeOf(net,net.dest))))net.dest=id
  })
  fx.tone(640);flash(deviceName(n)+' added · Drag to move or choose Connect')
}
function sitePause(){
  clearTimeout(siteTimer)
  siteTimer=0
}
function siteTimeline(sliding=false){
  root.querySelector('[data-lab=steps]').setAttribute('aria-pressed',String(siteStep))
  $('board').classList.remove('lab-playing')
  root.querySelector('.lab-tools').hidden=false
  $('instructions').textContent=siteStep?'Edit a device or link. Step through the change and the next packet.':'Edits show the final result. Use Play to watch the exchange.'
  $('transport').hidden=true
  $('transport').replaceChildren()
  const tl=$('timeline')
  tl.hidden=false
  const keep=document.activeElement.closest('#lab-timeline')?document.activeElement.dataset.lab:''
  const markup=siteView.timeline(net,siteRun,siteIndex,!!siteTimer,siteStep)
  if(sliding){
    const holder=document.createElement('div')
    holder.innerHTML=markup
    for(const selector of ['.site-index b','.lab-playback','.site-story'])tl.querySelector(selector).replaceWith(holder.querySelector(selector))
    $('slider').style.setProperty('--pos',100*siteIndex/(siteRun.log.length-1||1)+'%')
  }else{
    const slider=document.activeElement===$('slider')
    tl.innerHTML=markup
    if(slider)$('slider').focus({preventScroll:true})
    else if(keep)tl.querySelector('[data-lab="'+keep+'"]')?.focus({preventScroll:true})
  }
  $('update').hidden=false
  $('update').innerHTML=siteView.report(net,siteRun,siteIndex,lastEdit)
}
function renderSiteRows(){
  const {tabs,tools,rows}=siteView.table(net,siteRun,siteIndex,siteTab,siteFilter)
  const position=$('rows').querySelector('.site-log')?.scrollTop
  $('tabs').innerHTML=tabs
  $('tabletools').innerHTML=tools
  $('rows').innerHTML=rows
  const log=$('rows').querySelector('.site-log')
  if(log){
    log.scrollTop=position||0
    const here=log.querySelector('.current')
    if(here&&(here.offsetTop<log.scrollTop||here.offsetTop+here.offsetHeight>log.scrollTop+log.clientHeight))log.scrollTop=here.offsetTop-log.clientHeight/2
  }
  setHeaders($('rows'))
}
function setHeaders(container){
  const headers=container.querySelectorAll('th')
  for(const cell of container.querySelectorAll('tr:not(.note) td'))cell.dataset.label=headers[cell.cellIndex]?.textContent||''
}
function siteSeek(i,automatic=false,sliding=false){
  if(!automatic)sitePause()
  siteIndex=Math.min(siteRun.log.length-1,Math.max(0,i))
  if(siteIndex===siteRun.log.length-1)sitePause()
  siteTimeline(sliding)
  renderSiteRows()
  drawMap()
}
function sitePlay(start){
  sitePause()
  const tick=()=>{
    if(!enterprise||root.hidden)return sitePause()
    siteTimer=setTimeout(tick,1900/fx.speed())
    siteSeek(siteIndex+1,true)
  }
  if(siteRun.log.length>1)siteTimer=setTimeout(tick,1900/fx.speed())
  siteSeek(start,true)
}
function siteMotion(e,ink){
  const svg=$('preview')
  const forecast=(e.probes||[]).map(({path,ok},i)=>{
    const color=i?'#d5aaff':'#55f0bc'
    const cross=ok?'':`<g transform="translate(${points[path.at(-1)][0]+(i?-12:12)} ${points[path.at(-1)][1]+8})"><circle r="11" fill="#bd365f" stroke="#ffcbd5" stroke-width="2"/><path d="M-4 -4L4 4M4 -4L-4 4" stroke="white" stroke-width="3"/></g>`
    return path.slice(1).map((id,k)=>{
      const [x,y]=points[path[k]],[xx,yy]=points[id]
      const d=Math.hypot(xx-x,yy-y)
      if(!d)return ''
      const dir=Math.atan2(yy-y,xx-x)*180/Math.PI
      const t=Math.min(26,d*.25)
      const flight=reduce()?'':`<animate attributeName="cx" from="${t}" to="${d-t}" dur="${1.65/fx.speed()}s" repeatCount="indefinite"/>`
      return `<g transform="translate(${x} ${y}) rotate(${dir}) translate(0 -8)" stroke="${color}" stroke-width="2">
        <path d="M${t} 0H${d-t}" fill="none" stroke-dasharray="5 4"/>
        <path d="M${d-t-7} -4L${d-t} 0L${d-t-7} 4" fill="none"/><circle cx="${d/2}" cy="0" r="4" fill="${color}" stroke="#11202a">${flight}</circle></g>`
    }).join('')+cross
  }).join('')
  svg.innerHTML=forecast+e.tracks.map(([from,to],i)=>{
    const p=points[from],q=points[to]
    if(!p||!q)return ''
    const x=q[0]-p[0],y=q[1]-p[1],len=Math.hypot(x,y)
    if(!len)return ''
    const angle=Math.atan2(y,x)*180/Math.PI
    const distance=Math.min(.26,36/len)
    const path=`M${p[0]+x*distance} ${p[1]+y*distance} l${x*(1-2*distance)} ${y*(1-2*distance)}`
    const motion=reduce()?'':`<animateMotion path="${path}" dur="${1.5/fx.speed()}s" repeatCount="indefinite"/>`
    const arrow=`<path transform="translate(${p[0]+x*.69} ${p[1]+y*.69}) rotate(${angle})" d="M-5 -6L2 0L-5 6" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linejoin="round"/>`
    return arrow+`<g transform="translate(${motion?'0 0':(p[0]+x*.5)+' '+(p[1]+y*.5)})" stroke="#101532" stroke-width="1.8" fill="${ink}" opacity="${i?.85:1}">${motion}<rect x="-10" y="-7" width="20" height="14" rx="3"/><path d="M-9 -6L0 1L9 -6" fill="none"/></g>`
  }).join('')
}
function siteChange(el,key){
  if(key==='site-filter'){siteFilter=+el.value;renderSiteRows();return}
  if(key==='site-from'||key==='site-to'){
    sitePause()
    const k=key==='site-from'?'source':'dest',other=k==='source'?'dest':'source'
    if(net[other]===+el.value)net[other]=net[k]
    net[k]=+el.value
    chooseTest(net)
    normalizeSite(net)
    refreshSite();saveLab();redraw();return
  }
  const [,group,k]=key.split('-'),l=selectedLink(),n=nodeOf(net,selected)
  const obj=group==='wire'?l:group==='node'?n:net
  if(!obj)return
  const fields=group==='wire'?[...wireFields,['mode','Link mode','access',Object.fromEntries(modesFor(net,l).map(m=>[m,m]))]]:group==='node'?[...siteFields[n.kind],hostField]:requestFields
  const f=fields.find(field=>field[0]===k)
  if(!f)return
  const value=typeof f[2]==='number'?(el.value===''?NaN:Number(el.value)):typeof f[2]==='boolean'?el.checked:el.value.trim().toLowerCase().replace(/\s*,\s*/g,',')
  if(!validSiteField(f,value)){
    el.value=obj[k]
    flash(k==='vlans'?'Use unique VLANs from 1 to 4094, separated by commas.':k==='name'?'Enter a .net name such as boot.example.net.':'Enter an integer from '+f[3]+' to '+f[4]+'.')
    return
  }
  if(k==='flow'){
    net.flow=value
    chooseTest(net);normalizeSite(net)
    refreshSite();saveLab();redraw();return
  }
  const label=group==='wire'?sitePort(net,l.a,l.b):group==='node'?nameOf(n.id):'Test'
  commit(label+' · '+f[1],()=>{obj[k]=value})
}
function siteAction(action,val){
  const end=siteRun.log.length-1
  if(action==='site-play'){
    if(siteTimer){sitePause();siteTimeline()}
    else sitePlay(siteIndex===end?0:siteIndex)
  }else if(action==='site-snapshot'){
    if(siteParent){
      const {run,index}=siteParent
      siteRun=run;siteParent=null
      siteSeek(index)
    }else if(siteEvent().probes||siteEvent().canTest){
      siteParent={run:siteRun,index:siteIndex}
      siteRun=testAtEvent(net,siteEvent())
      siteSeek(0)
    }
    $('send').innerHTML=siteView.packet(net,siteRun)
  }else if(action==='site-run'){
    siteFilter=0
    sitePlay(siteRun.start)
    if(innerWidth<=960)$('board').scrollIntoView({block:'nearest'})
  }else if(action==='site-next')siteSeek(siteIndex===end?0:siteIndex+1)
  else if(action==='site-prev')siteSeek(siteIndex-1)
  else if(action==='site-home')siteSeek(0)
  else if(action==='site-end')siteSeek(end)
  else if(action==='site-seek')siteSeek(+val)
  else if(action==='site-compare'){
    if(siteRun.diff>=0)siteSeek(siteRun.diff)
    dialog('First difference',siteView.comparison(siteRun))
    setHeaders($('dialog'))
  }else if(action==='site-current'){
    $('rows').querySelector('.current')?.scrollIntoView({block:'center'})
  }else if(action==='site-tab'||action==='site-fields'){
    siteTab=action==='site-fields'?'packet':val
    if(['routes','changes'].includes(siteTab))siteFilter=0
    renderSiteRows()
    if(action==='site-fields'){sitePause();siteTimeline();$('data').scrollIntoView({block:'nearest'})}
  }
}
function siteHelp(){
  dialog('Build an enterprise network',`<div class="article">
    <p><b>Topologies → Branch office</b> starts with PC1 querying DNS9. Step through the request and response. Cut R3–R4. The first routed hop initially points at a dead link. Compare the forward and return probes at each installation, then follow the new transaction.</p>
    <h3>Build from scratch</h3>
    <p>Choose <b>New lab</b>. Use <b>Add device</b> for a client, switch and DHCP server. Choose <b>Connect</b> and click each end of a link. Repeat for the next link. Select DHCP lease and step through DISCOVER, OFFER, REQUEST and ACK. Select a link to change its VLAN, MTU, cost or MACsec profiles.</p>
    <p>Each host belongs to one /24. VLAN 10 uses 172.16.10.0/24. The host number is editable. Keep the endpoint and access VLAN aligned. A router provides .1 on each admitted LAN. Use one gateway per subnet. A trunk accepts a comma-separated VLAN list. Keep the native VLAN consistent. The simulator stops a native mismatch before leaking traffic.</p>
    <p>Router and VXLAN switch uplinks use routed links. Remote LANs use the gateway’s loopback as their routing anchor. Selected protocols, static routes and directional costs apply on these links. Use <b>Routes</b> at each event and <b>Changes</b> to compare the final entries.</p>
    <h3>Trace a transaction</h3>
    <p><b>Step by step</b> pauses after each edit. Next step, Back, the timeline and arrow keys navigate. Play advances automatically. Disable Step by step for instant outcomes after edits. Run test begins at the first packet. Gold envelopes show control messages. Other colors distinguish directions. Selecting a device filters state. Select All devices to clear the filter.</p>
    <p><b>Test this step</b> pauses a routing update to send the complete test with these exact forwarding tables. Follow a stale next hop, a temporary loop or a successful reply, then select <b>Back to updates</b>.</p>
    <p>Each edit interrupts the trace and runs a fresh test. <b>First difference</b> compares the two packet sequences. Routing changes additionally replay each update with independent probes of the first routed leg. Probes predict delivery at that instant. Packet, lease and learning state start fresh for the next test.</p>
    <p><b>DHCP and ZTP</b> use the selected server. For a different client VLAN enable relay on its router. Option 82 identifies the circuit. Option 6 defaults to the first resolver or local DNS server. Choose a specific device under Offer resolver. A DNS server can return a device’s IP for one configured name. Named boot profiles resolve boot.example.net. Install a boot server and match the client agent to the offered profile.</p>
    <p><b>Recursive DNS</b> needs a resolver, root, .net and authoritative DNS server. Change each DNS role in its inspector. The toy namespace is example.net. The first matching device supplies each referral. Repeat DNS of zero skips the second lookup.</p>
    <p><b>Spanning tree</b> uses a separate tree for each VLAN. Change bridge priority or receive-port cost. Each Ethernet test learns from the source. Other flood copies show eligible first exits. <b>MACsec</b> requires matching profiles on the protected link. <b>VXLAN</b> requires matching VNIs, discovery and bridge VLANs plus routed connectivity. Try a 1500-byte packet over a 1500-byte underlay.</p>
    <p>These are simulated IPv4 exchanges with simplified timers, symbolic trust and no encryption or traffic on your network. For protocol details, capture filters and sources open <b>Protocols → Deep dive</b>. Each workspace saves its own graph. Topologies can copy your routing lab and import or export JSON.</p>
    </div>`)
}

// Live uses the existing Enterprise graph and inspector. Only this clock owns
// the runtime state. Rendering a device or editing a link never advances time.
function openLive(saved,autoplay=true){
  cancelAnimationFrame(liveFrame)
  liveOn=false;liveFraction=0
  followView?.close()
  world=createLive(net,saved)
  captureView=createCaptureView(world,{btn,list,solo})
  followView=createFollowView(world,{btn,list,refresh:()=>renderLiveTable()})
  liveTab='packets';liveFilter='all'
  if(autoplay&&!world.restored&&net.nodes.some(n=>n.kind==='pc')){
    world.advance()
    liveOn=true;liveLast=performance.now()
    liveFrame=requestAnimationFrame(liveAnimate)
  }
  liveStore()
}
function liveStore(){
  if(!world)return
  try{localStorage.setItem(liveKey,world.save());liveSaved=true}catch{liveSaved=false}
}
function livePause(){
  if(!world)return
  followView.stop()
  liveOn=false;cancelAnimationFrame(liveFrame)
  liveStore()
  if($('clock')){
    $('timeline').innerHTML=liveView.transport(false)
    liveRefresh()
  }
}
function liveAnimate(now){
  if(!world||!liveOn||root.hidden)return
  const elapsed=Math.max(0,Math.min(250,now-liveLast))
  liveLast=now
  liveFraction+=elapsed*fx.speed()/460
  if(liveFraction>=1){
    const seconds=Math.floor(liveFraction)
    liveFraction-=seconds
    world.advance(seconds)
    if(world.state.time%5===0)liveStore()
    liveRefresh()
  }else if(now-lastPaint>=30&&!reduce()){
    liveMotion()
    lastPaint=now
  }
  liveFrame=requestAnimationFrame(liveAnimate)
}
function liveMotion(){
  $('preview').innerHTML=liveMarkers(world,points,liveOn?liveFraction:liveFraction||.5,reduce())
}
function renderLive(){
  $('board').classList.remove('lab-playing')
  root.querySelector('.lab-tools').hidden=false
  $('instructions').textContent='Select a link to capture traffic or cut it while packets are moving.'
  $('transport').hidden=true;$('transport').replaceChildren()
  $('timeline').hidden=false
  $('timeline').innerHTML=liveView.transport(liveOn)
  $('send').innerHTML=liveView.generators(net)
  $('update').hidden=false
  $('update').innerHTML=liveView.report(net,world)
  renderLiveTable(true)
}
function liveRefresh(){
  if(!world||!$('clock'))return
  const s=world.state
  model=world.routes()
  $('clock').textContent=liveStamp(s.time)
  $('streams').innerHTML=liveView.streams(net,world,selected)
  $('live-counts').innerHTML=liveView.meters(s)
  $('live-notice').innerHTML=liveView.notice(net,world)
  const missing=net.nodes.filter(n=>n.kind==='pc').length<2
  const updates=world.updates()
  const hint=updates?'Converging · '+updates+' routing rounds left. Inspect Routes to see each update.':missing?'Add clients or load Busy branch to run three clients at once.':'Select a client to set its traffic and interval. Use Cut link below to interrupt a packet.'
  if($('live-report').textContent!==hint)$('live-report').textContent=hint
  const addr=$('current-address')
  if(addr&&nodeOf(net,selected)?.kind==='pc')addr.textContent=world.address(selected)?world.address(selected)+'/24':'No lease'
  $('saved').textContent=liveSaved&&autoSave?'Live state saved locally · Simulated time':'Storage unavailable · Live state is in memory only'
  renderLiveTable()
  drawMap()
}
function renderLiveTable(full=false){
  if(full){
    const {bar,tools}=liveView.tabs(net,liveTab,liveFilter)
    $('tabs').innerHTML=bar
    $('tabs').classList.toggle('has-taps',world.capture.taps.size>0)
    $('tabletools').innerHTML=tools
  }
  if(liveTab==='capture'){
    if(followView.active()){
      $('tabletools').replaceChildren()
      followView.render($('rows'),liveOn)
      return
    }
    captureView.render($('rows'),net,selectedLink(),liveOn)
    return
  }
  const rows=$('rows'),scroll=rows.querySelector('.scroll,.live-events')
  const top=scroll?.scrollTop||0
  const value=liveView.table(net,world,liveTab,liveFilter)
  if(rows.dataset.mode==='live'&&rows.originalMarkup===value&&rows.firstElementChild?.classList.contains('live-current'))return
  rows.dataset.mode='live';rows.originalMarkup=value
  rows.innerHTML=value
  rows.firstElementChild?.classList.add('live-current')
  setHeaders(rows)
  const next=rows.querySelector('.scroll,.live-events')
  if(next&&top&&!full)next.scrollTop=top
}
function followAction(action,value){
  if(action==='fp-open'){
    const frame=captureView.pin(value)
    if(!frame)return
    livePause()
    followView.open(frame)
  }else if(action==='fp-back'){
    followView.close()
  }else if(!followView.active())return
  else if(['fp-advance','fp-run','fp-cut'].includes(action)){
    if(!followView.pending())return
    followView.stop();livePause()
    if(action==='fp-cut'){
      const h=followView.edge()
      if(h.time!==Number(value))return
      flipLink(linkKey(h.from.id,h.to.id))
    }else{
      // One simulated second per link. Bound the work even on a bad checkpoint.
      const limit=action==='fp-run'?1024:1
      for(let i=0;i<limit&&followView.pending();i++)world.advance()
      liveFraction=0
    }
    followView.end()
    liveStore();liveRefresh()
    return
  }else{
    if(action==='fp-replay'&&liveOn)livePause()
    followView.act(action,value)
    renderLiveTable()
    return
  }
  renderLiveTable(true)
  $('data').scrollIntoView({block:'start'})
}
function liveAction(action,value){
  if(action==='live-play'){
    if(liveOn)return livePause()
    followView.stop()
    liveOn=true;liveLast=performance.now()
    $('timeline').innerHTML=liveView.transport(true)
    liveFrame=requestAnimationFrame(liveAnimate)
  }else if(action==='live-skip'){
    livePause()
    world.advance(Number(value));liveFraction=0
  }else if(action==='live-burst'){
    world.burst()
  }else if(action==='live-tab'){
    followView.close()
    if(value==='capture'&&selectedLink()&&!world.capture.taps.size)captureView.select(selected)
    liveTab=value;liveFilter='all';renderLiveTable(true)
    return
  }else if(action==='live-trace'){
    dialog('Transaction #'+value,liveView.trace(net,world,Number(value)))
    return
  }else if(action==='live-reset'){
    dialog('Restart the live clock?',`<p>Clear packets, capture buffers, leases, DNS caches, learned MAC addresses and counters. Your devices, settings and link states stay in place.</p><div class="footline">${btn('close','Cancel','','outline')}${btn('live-confirm','Restart clock','reset','primary')}</div>`)
    return
  }else if(action==='live-confirm'){
    $('dialog').close();openLive('',false);redraw();return
  }else if(action==='live-flush'){
    world.flush(value)
  }
  liveStore();liveRefresh()
}
function liveHelp(){
  dialog('Run a live network',`<div class="article">
    <p><b>Topologies → Busy branch</b> gives you three clients on SW2 with a relayed DHCP pool, DNS and two paths to the servers. Choose <b>Resume</b> or <b>+30s</b>. Watch Leases fill and the first DNS replies arrive.</p>
    <h3>Capture both directions</h3>
    <p>Click a link, then <b>Start capture</b>. Advance the clock. Choose a frame, expand its layers and click a field to highlight the exact bytes. <b>Follow packet</b> pauses the simulation and shows every hop. Use the arrow keys to step through the exchange, compare any two headers or jump to a drop. Filter by protocol or try <code>dns &amp;&amp; dns.flags.response == 1</code>. You can record several links. <b>Export PCAP</b> saves one link’s full buffer or its displayed subset for Wireshark. Export before resetting, reloading or leaving Live.</p>
    <h3>Catch a packet</h3>
    <p>Pause on a routed hop. In <b>Packets</b>, choose <b>Cut link</b> beside a message. Open <b>Losses</b> and click the transaction. A frame already on the failed link drops. Earlier packets still upstream make a new forwarding decision at the next device. Routes can be stale or temporarily loop. Select <b>+1s</b> to advance all clients and the routing process together.</p>
    <p>Turn off DHCP8. A working lease remains usable through the T1 renewal and T2 rebinding attempts. At expiry the address stops working. Restore the service to restart discovery. In <b>DNS</b>, compare a cached answer with a fresh lookup after changing the record. The authoritative change does not erase client caches.</p>
    <p>Select a client for its profile, target and interval. Auto prefers DHCP when a server exists. Static uses the configured host number. <b>Silent</b> stops new traffic, while existing frames finish and timers keep aging. A client can run a lease exchange and one application exchange at the same time. <b>Send now</b> triggers idle clients.</p>
    <p>The clock advances by one simulated second per link. <b>+30s</b> and <b>+5m</b> run every intermediate event and pause. The most recent 360 events are retained. Click a transaction to follow the messages and replies. Times are for learning and do not measure a real network.</p>
    <p>Live and Enterprise share your graph. Live state is saved in this browser. Reload resumes paused. Changing to a different topology starts a new clock. JSON exports include configuration and traffic settings. The clock reset leaves the graph intact. All traffic stays inside the game.</p>
    </div>`)
}
