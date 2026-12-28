// Small, explicit subset of Wireshark display filters. No dynamic evaluation.
export const captureProtocols=['DHCP','DNS','ICMP','UDP','TCP','TLS','TFTP','ZTP','VXLAN','VLAN','MACsec','STP','OSPF','RIP','EIGRP','IS-IS','BGP','IP','Ethernet']
const alias={'is-is':'isis',ethernet:'eth',ping:'icmp',ipv4:'ip',bootp:'dhcp',ripv2:'rip','802.1q':'vlan',rstp:'stp'}
const key=s=>Object.hasOwn(alias,s)?alias[s]:s
const fields=new Set([...captureProtocols.map(x=>key(x.toLowerCase())),'llc',
  'frame.number','frame.len','eth.addr','eth.src','eth.dst','eth.type','vlan.id',
  'ip.addr','ip.src','ip.dst','ip.proto','ip.ttl','ip.len',
  'udp.port','udp.srcport','udp.dstport','tcp.port','tcp.srcport','tcp.dstport',
  'icmp.type','icmp.seq','icmp.ident','vxlan.vni','macsec.pn','stp.root.cost','ospf.msg','bgp.type',
  'dns.id','dns.flags.response','dns.qry.name','dns.qry.type','dns.flags.rcode','dns.a','dns.resp.ttl',
  'dhcp.option.dhcp','dhcp.option.type','dhcp.ip.relay','dhcp.ip.your','dhcp.hw.mac_addr','dhcp.id'])
const textFields=new Set(['eth.addr','eth.src','eth.dst','ip.addr','ip.src','ip.dst','dns.qry.name','dns.a','dhcp.ip.relay','dhcp.ip.your','dhcp.hw.mac_addr'])
const tests={'==':(a,b)=>a===b,'!=':(a,b)=>a!==b,'>':(a,b)=>a>b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b}
export function displayFilter(expression){
  if(!expression.trim())return ()=>true
  if(expression.length>240)throw Error('Use at most 240 characters.')
  const tokens=expression.toLowerCase().match(/"[^"]*"|!=|==|<=|>=|&&|\|\||[a-z0-9_.:-]+|\S/g)
  let pos=0
  const take=(...options)=>options.includes(tokens[pos])&&tokens[pos++]
  function atom(){
    if(take('!','not')){
      const child=atom()
      return f=>!child(f)
    }
    if(take('(')){
      const sub=or()
      if(!take(')'))throw Error('Close the parentheses.')
      return sub
    }
    const name=key(tokens[pos++])
    if(!fields.has(name))throw Error(name?'Unknown protocol or field “'+name+'”.':'Choose a protocol or field.')
    const op=take(...Object.keys(tests))
    if(!op)return f=>Object.hasOwn(f.attrs,name)
    const raw=tokens[pos++]
    if(!raw||!/^("[^"]+"|[a-z0-9_.:-]+)$/.test(raw))throw Error('Add a value after '+op+'.')
    const value=raw.replaceAll('"','')
    let operand=value
    if(!textFields.has(name)){
      if(!/^(0x[0-9a-f]+|[0-9]+)$/.test(value))throw Error('Use a number for '+name+'.')
      operand=Number(value)
    }else if(!['==','!='].includes(op))throw Error('Use == or != for names and addresses.')
    return f=>{
      const values=f.attrs[name]
      if(!values)return false
      const test=x=>tests[op](typeof x==='boolean'?Number(x):x,operand)
      return op==='!='?values.every(test):values.some(test)
    }
  }
  function and(){
    const clauses=[atom()]
    while(take('&&','and'))clauses.push(atom())
    return f=>clauses.every(check=>check(f))
  }
  function or(){
    const clauses=[and()]
    while(take('||','or'))clauses.push(and())
    return f=>clauses.some(check=>check(f))
  }
  const predicate=or()
  if(pos!==tokens.length)throw Error('Use && or || between conditions.')
  return predicate
}
