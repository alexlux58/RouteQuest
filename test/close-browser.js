// macOS Chrome helpers can inherit test-browser pipes after the browser has
// disconnected. Bound that wait only after the assertions, including failures.
export async function closeTestBrowser(browser){
  let timer
  try{
    await Promise.race([
      browser.close(),
      new Promise((resolve,reject)=>{
        timer=setTimeout(()=>{
          if(browser.isConnected())reject(new Error('Test browser did not disconnect'))
          else resolve()
        },5500)
      })
    ])
  }finally{
    clearTimeout(timer)
    // Let any pending assertion or close error set the process exit status.
    setTimeout(()=>process.exit(),1200).unref()
  }
}
