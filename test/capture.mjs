import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {closeTestBrowser} from './close-browser.js'

const offline=process.argv.includes('--offline')
const base=offline?new URL('../RouteQuest.html',import.meta.url).href:'http://127.0.0.1:4173/'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:940}})
if(offline)await page.context().setOffline(true)
const out=await mkdtemp(join(tmpdir(),'routequest-taps-'))
const errors=[]
page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)})
page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
page.setDefaultTimeout(5000)
const by=s=>page.locator(s)
const btn=(k,v='')=>by(`[data-lab="${k}"]${v?'[data-value="'+v+'"]':''}`).first()
const click=(k,v)=>btn(k,v).click()
const pick=(name,value)=>by('[data-field="cap-'+name+'"]').selectOption(value)
const expect=async(selector,part)=>assert.match(await by(selector).innerText(),part)
const skip=seconds=>click('live-skip',String(seconds))
const rows=()=>by('#cap-frames .cap-record')
const expression=value=>by('#cap-filter').fill(value)
const shot=async name=>{
  if(!offline)await by('#lab-data').screenshot({path:'test-results/routequest-cap-'+name+'.png'})
}
async function download(){
  const promise=page.waitForEvent('download')
  await click('cap-export')
  const transfer=await promise
  assert.match(transfer.suggestedFilename(),/\.pcap$/)
  const path=join(out,transfer.suggestedFilename())
  await transfer.saveAs(path)
  const data=await readFile(path)
  assert.equal(data.readUInt32LE(0),0xa1b2c3d4)
  assert.equal(data.readUInt32LE(20),1)
  let i=24,total=0
  while(i<data.length){i+=16+data.readUInt32LE(i+8);total++}
  assert.equal(i,data.length)
  if(process.argv.includes('--tshark')){
    const read=(...args)=>execFileSync('tshark',['-n','-r',path,...args],{encoding:'utf8'}).trim()
    assert.equal(read('-Y','_ws.malformed || ip.checksum.status == 0 || udp.checksum.status == 0 || icmp.checksum.status == 0','-o','ip.check_checksum:true','-o','udp.check_checksum:true'), '')
    const ids=read('-Y','dns','-T','fields','-e','dns.id','-e','dns.flags.response')
    console.log(transfer.suggestedFilename(),total,'frames · Wireshark DNS pairs',ids.split('\n').join(' / '))
    if(path.includes('displayed'))assert.equal(read('-Y','!dns || dns.flags.response==0'),'')
  }
  return total
}
async function layout(width){
  await page.setViewportSize({width,height:900})
  const detail=await page.evaluate(()=>{
    const root=document.documentElement
    const overflow=[...document.querySelectorAll('.cap-tools, .cap-filters, #cap-tree, #cap-panel, .cap-panes, #lab-data .tabbar')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>[x.className,x.id,x.scrollWidth-x.clientWidth])
    return [root.scrollWidth-innerWidth,overflow]
  })
  assert.deepEqual(detail,[0,[]],width+' layout '+JSON.stringify(detail))
}
try{
  await page.goto(base+'#sandbox-live')
  await click('live-reset');await click('live-confirm')
  await click('link','3-4')
  await expect('#lab-inspect',/Start capture/)
  await click('cap-open')
  await expect('#cap-status',/Recording/)
  await skip(30);await skip(30)
  await expect('#cap-frames',/DHCP DISCOVER/)
  await expect('#cap-frames',/Echo reply/)
  await expect('#cap-frames',/DNS/)
  await expect('#cap-frames',/OSPF/)
  const total=await rows().count()
  assert.ok(total>24)
  await pick('protocol','dns')
  assert.equal(await rows().count(),6)
  await expression('dns.flags.response == 1')
  assert.equal(await rows().count(),3)
  await rows().first().click()
  await expect('#cap-tree',/Ethernet II/)
  await expect('#cap-tree',/Internet Protocol Version 4/)
  await expect('#cap-tree',/User Datagram Protocol/)
  await expect('#cap-tree',/boot.example.net/)
  await by('.cap-field').filter({hasText:'Transaction ID'}).click()
  await expect('#cap-range',/Offset 42–43/)
  assert.deepEqual(await by('#cap-hex code mark').allTextContents(),['00','10'])
  await shot('dns')
  await pick('scope','shown');assert.equal(await download(),3)
  await pick('scope','all');assert.equal(await download(),total)
  console.log('PASS both directions, protocol and field filters, aligned hex fields, PCAP downloads')
  await expression('dns &&')
  assert.equal(await rows().count(),0)
  await expect('#cap-status',/protocol or field/)
  await click('cap-reset')
  await click('cap-row','1')
  await expect('#cap-tree',/Relay agent information/)
  await click('cap-help');await expect('#lab-dialog',/Display filters/);await click('close')
  await click('cap-toggle')
  await skip(30)
  assert.equal(await rows().count(),total)
  await click('cap-toggle')
  await pick('point','1-2');await click('cap-toggle')
  await skip(30)
  assert.ok(await rows().count())
  await expect('#cap-status',/2 active links/)
  await pick('point','3-4')
  assert.ok(await rows().count()>total)
  await rows().first().click()
  await shot('all')
  const frame=await by('#cap-info').innerText()
  await click('live-play')
  const then=await by('#cap-clock').innerText()
  await page.waitForFunction(t=>document.getElementById('cap-clock').innerText!==t,then)
  assert.equal(await by('#cap-info').innerText(),frame)
  await click('live-play')
  await click('power','3-4')
  await expect('#cap-status',/Link down/)
  const before=await rows().count()
  await skip(30)
  assert.equal(await rows().count(),before)
  await click('restore')
  await skip(30)
  assert.ok(await rows().count()>before)
  await click('cap-clear')
  assert.equal(await rows().count(),0)
  await pick('point','1-2')
  assert.ok(await rows().count())
  console.log('PASS pinning, pause, multiple links, isolation while down, recovery, buffer reset')
  for(const width of [1280,1100,980,850,755,620,430,375,335]){
    await layout(width)
    if([1100,375].includes(width))await shot('width-'+width)
  }
  await click('live-tab','packets')
  await click('live-tab','capture')
  assert.ok(await rows().count())
  await page.reload()
  await click('live-tab','capture')
  assert.equal(await rows().count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS desktop, phone, tab changes and memory-only capture')
}finally{
  await rm(out,{recursive:true,force:true})
  await closeTestBrowser(browser)
}
