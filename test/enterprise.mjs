import {closeTestBrowser} from './close-browser.js'
import {chromium} from 'playwright'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {parseSite} from '../fabric.js'
const offline=process.argv.includes('--offline')
const url=offline?new URL('../RouteQuest.html',import.meta.url).href:'http://127.0.0.1:4173/'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1410,height:925}})
if(offline)await page.context().setOffline(true)
const errors=[]
page.on('pageerror',e=>{console.log(e.message,e.stack);errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.setDefaultTimeout(4500)
const by=s=>page.locator(s)
const button=(key,value='')=>by(`[data-lab="${key}"]${value!==''?`[data-value="${value}"]`:''}`).first()
const act=(key,value)=>button(key,value).click()
const field=k=>by(`[data-field="${k}"]`)
const set=(k,val)=>field(k).selectOption(String(val))
const fill=async(k,val)=>{await field(k).fill(String(val));await field(k).blur()}
const node=i=>by('#lab-node-'+i)
const expect=async(s,t)=>{await by(s).filter({hasText:t}).first().waitFor({state:'attached'}).catch(()=>{});const text=await by(s).innerText();assert.ok(text.toLowerCase().includes(t.toLowerCase()),s+' expected '+t+' got '+text.slice(0,240))}
const shot=async k=>{if(!offline)await page.screenshot({path:'test-results/ent-'+k+'.png',fullPage:true})}
const preset=async id=>{await act('files');await act('preset',id)}
const flow=val=>set('site-test-flow',val)
const link=async key=>{await act('site-tab','links');await by('#lab-rows [data-lab=link][data-value="'+key+'"]').click()}
const add=async kind=>{await act('add');await act('place',kind)}
const connect=async(a,b)=>{await act('connect');await node(a).click();await node(b).click()}
const toggle=async key=>{await link(key);await by('#lab-inspect [data-lab=power]').click()}
const outcome=t=>expect('.site-outcome',t)
const collision=async k=>{
  const result=await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('#lab-routers span,#lab-badges button,#lab-map .legend:not([hidden]),#lab-map .glass')]
    let hits=[]
    for(const [i,a] of nodes.entries())for(const b of nodes.slice(i+1)){
      const x=a.getBoundingClientRect(),y=b.getBoundingClientRect()
      if(x.left<y.right&&x.right>y.left&&x.top<y.bottom&&x.bottom>y.top)hits.push([a.innerText,b.innerText])
    }
    return {hits,overflow:document.documentElement.scrollWidth-innerWidth}
  })
  assert.deepEqual(result.hits,[],'Device label overlap '+k+' '+JSON.stringify(result.hits))
  assert.ok(result.overflow<=0,'page overflow '+k+' '+result.overflow)
}
try{
  await page.goto(url+'#sandbox-enterprise')
  await by('#lab-slider').waitFor()
  await outcome('Name resolved')
  await shot('branch')
  await collision('branch')
  await act('site-next');await expect('#lab-timeline','MACsec')
  await act('site-prev')
  await act('site-play')
  await page.waitForFunction(()=>document.getElementById('lab-slider').value==='1')
  await act('site-play')
  await act('site-fields');await expect('#lab-rows','Blue')
  await act('site-tab','events');await act('site-seek',4)
  await act('site-tab','state')
  await toggle('3-4')
  await expect('#lab-timeline','Before the outage')
  await act('site-next');await expect('#lab-timeline','drop')
  await act('site-tab','routes');await expect('#lab-rows','Stale')
  await shot('outage')
  await act('site-snapshot');await outcome('Stale next hop');await act('site-end');await expect('#lab-timeline','Stale next hop');await act('site-snapshot')
  await act('site-next');await act('site-next');await expect('#lab-timeline','R5')
  await act('site-snapshot');await outcome('Routing loop');await act('site-end');await expect('#lab-timeline','Routing loop');await act('site-snapshot')
  await shot('loop')
  await act('site-compare');await expect('#lab-dialog','Previous')
  await act('close')
  await act('site-tab','changes');await expect('#lab-rows','R5')
  await outcome('Name resolved')
  await act('undo');await outcome('Name resolved')
  await act('redo');await act('restore')
  console.log('PASS cuts, replay, pause, packet fields, stale routes, compare and history')
  await flow('ztp');await outcome('Provisioning complete')
  await node(8).click()
  await set('site-node-dnsHost',9)
  await node(9).click()
  await set('site-node-record','target')
  await set('site-node-answerHost',10)
  await outcome('Provisioning complete')
  await set('site-node-answerHost',8)
  await outcome('Wrong boot address')
  await act('undo');await node(8).click()
  await field('site-node-resolver').uncheck()
  await outcome('Missing DNS')
  await act('site-end');await expect('#lab-timeline','Missing DNS')
  await act('undo');await outcome('Provisioning complete')
  await flow('dhcp');await set('site-test-renew','expire');await outcome('expired')
  await preset('recursive');await fill('site-test-repeat',180);await act('site-compare');await act('close')
  await node(4).click();await field('site-node-active').uncheck();await outcome('unavailable')
  await preset('campus');await toggle('2-4')
  await act('site-tab','events');await expect('#lab-rows','New port forwarding')
  await outcome('reply received')
  await act('site-next')
  await act('site-snapshot');await outcome('unreachable')
  await act('site-snapshot');await act('site-seek',4)
  await act('site-snapshot');await outcome('reply received')
  await act('site-snapshot')
  await flow('stp');await outcome('Tree calculated')
  await preset('overlay')
  await link('2-3');await fill('site-wire-mtu',1500);await outcome('MTU')
  await fill('site-test-bytes',1450);await outcome('Reply received')
  await preset('inter');await link('3-4')
  await fill('site-wire-vlans','10');await outcome('unreachable')
  await fill('site-wire-vlans','10,20');await outcome('Reply received')
  console.log('PASS DNS, DHCP, ZTP, spanning tree, VXLAN, VLAN repairs')
  await act('blank');await add('pc');await add('switch');await add('dhcp')
  await connect(1,2);await connect(2,3);await flow('dhcp');await outcome('Lease acquired')
  await set('site-wire-secA','blue');await outcome('unreachable')
  await set('site-wire-secB','blue');await outcome('Lease acquired')
  await act('files')
  const [download]=await Promise.all([page.waitForEvent('download'),act('export')])
  const raw=await readFile(await download.path(),'utf8')
  const graph=parseSite(raw);assert.equal(graph.nodes.length,3)
  await act('close');await act('blank');await act('files')
  await by('#lab-file').setInputFiles({name:'site.json',mimeType:'application/json',buffer:Buffer.from(raw)})
  await by('#lab-dialog').waitFor({state:'hidden'})
  await outcome('Lease acquired')
  await page.reload()
  await outcome('Lease acquired')
  await act('workspace','routing')
  await expect('#lab-stats','4 routers')
  await act('files');await act('to-site')
  await expect('#lab-stats','4 devices')
  await outcome('Reply received')
  await add('switch')
  await connect(4,5)
  await act('workspace','routing')
  await expect('#lab-stats','4 routers')
  await act('workspace','enterprise')
  await expect('#lab-stats','5 devices')
  console.log('PASS blank lab, multi-device connections, MACsec policy, JSON, persistence and routing lab copy')
  await preset('branch')
  for(const width of [1280,1024,965,825,740,611,565,420,390,335]){
    await page.setViewportSize({width,height:845})
    await page.waitForTimeout(120)
    await collision('branch '+width)
    if([1280,965,390,335].includes(width))await shot('branch-'+width)
  }
  for(const name of ['campus','inter','recursive','overlay']){
    await preset(name);await page.waitForTimeout(90);await collision(name+' 335')
    await shot(name+'-335')
  }
  await act('site-next');await act('site-tab','packet')
  await toggle('2-3');await outcome('Reply received')
  assert.deepEqual(errors,[])
  console.log('PASS phone controls, small and large layouts')
}finally{await closeTestBrowser(browser)}
