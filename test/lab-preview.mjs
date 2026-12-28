import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({reducedMotion:'reduce'})
page.on('pageerror',error=>console.error(error))
page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text())})
await page.goto('http://127.0.0.1:4173/#sandbox')
for(const [width,height] of [[1440,970],[1280,800],[1024,768],[800,920],[390,844]]){
  await page.setViewportSize({width,height})
  await page.waitForTimeout(150)
  await page.screenshot({path:'test-results/lab-'+width+'.png',fullPage:true})
}
await page.setViewportSize({width:1280,height:840})
await page.click('#lab-inspect [data-lab=power]',{timeout:2500})
await page.click('#lab-tabs [data-value=changes]')
await page.screenshot({path:'test-results/lab-diff.png',fullPage:true})
await page.click('#lab-node-1')
await page.screenshot({path:'test-results/lab-router.png',fullPage:true})
await browser.close()
