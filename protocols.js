// Each lab describes its healthy starting point and one independently scored repair.
const standard=n=>['RFC '+n,'https://www.rfc-editor.org/rfc/rfc'+n+'.html']
const switchingRef=['Juniper · Bridging and VLANs','https://www.juniper.net/documentation/us/en/software/junos/multicast-l2/topics/topic-map/bridging-and-vlans.html']
const ztpRef=['Junos OS Evolved · ZTP options','https://www.juniper.net/documentation/us/en/software/junos/junos-install-upgrade-evo/topics/concept/evo-ztp-dhcp-options.html']
const dhcpRefs=[2131,2132,3046].map(standard)
const control=(key,label,spec)=>({key,label,options:spec.split('|').map(item=>item.split('='))})
const resolvers=control('dns','Option 6 · DNS','on=Working resolver|off=Omitted|bad=Name missing')
const policy=control('policy','Server boot policy','secure=143 · Secure redirect|legacy=66 + 67 · Name and file|address=150 + 67 · IP and file|vendor=43 · Vendor URL|none=No boot options')
const trust=control('trust','Verification','valid=Trusted and signed|server=TLS identity fails|content=Invalid signature')
export const optionBook=[
  [1,'Subnet mask','Server','Defines the connected network. Together with the address it determines which destinations are on-link.','255.255.255.0'],
  [3,'Router list','Server','Lists routers on the client subnet. The lab installs the first one as the default gateway.','10.10.10.1'],
  [6,'DNS servers','Server','Lists recursive resolvers. A named boot server needs name resolution unless the client has another source.','192.0.2.53'],
  [12,'Host name','Client or server','Can suggest or supply a host name. Creating a DNS record is a separate operation.','edge-01'],
  [15,'Domain name','Server','Provides a domain for hostnames. Option 119 can carry a separate search list.','example.net'],
  [42,'Time servers','Server','Lists Network Time Protocol servers. Clock synchronization can matter for checking certificate validity.','192.0.2.123'],
  [43,'Vendor-specific data','Server','The client and server must agree on the format, often suboptions. An option 60 match can select the payload. There is no universal boot URL encoding here.','Example vendor profile'],
  [50,'Requested address','Client','Selects an offer or requests a remembered address during initialization. Omitted on normal renewal and rebinding.','10.10.10.42'],
  [51,'Lease duration','Server or client','The client can request a duration. The server grants a lifetime in seconds. Stop using the address if it expires without a new ACK.','3600 s'],
  [52,'Option overload','Server','Indicates extra options in the file or server-name fields. Check before interpreting those fields as text.','1 · file, 2 · sname, 3 · both'],
  [53,'Message type','Both','Discover 1, Offer 2, Request 3, Decline 4, ACK 5, NAK 6, Release 7 and Inform 8.','5 · ACK'],
  [54,'Server identifier','Both','Identifies the server making an offer. The selecting client names that server in the broadcast request. Omitted in renewal requests.','192.0.2.10'],
  [55,'Parameter request list','Client','Requests option codes. Order conveys preference. Server policy determines what is returned.','1, 3, 6, 51, 58, 59, 143'],
  [58,'Renewal time · T1','Server','Seconds until unicast renewal. Usually defaults to 50% of the lease if omitted.','1800 s'],
  [59,'Rebinding time · T2','Server','Seconds until broadcast rebinding if renewal failed. Usually defaults to 87.5%. T1 precedes T2, which precedes expiry.','3150 s'],
  [60,'Vendor class','Client','Names a class of device or implementation. Servers match it to policy. The string alone cannot authenticate a device.','RQ-Switch'],
  [61,'Client identifier','Client','Identifies a client for lease matching. It can differ from the Ethernet source.','Ethernet type and MAC'],
  [66,'TFTP server name','Server','Locates a Trivial File Transfer Protocol server for compatible clients. Interpretation varies by boot agent.','boot.example.net'],
  [67,'Bootfile name','Server','Identifies a boot file. Some implementations accept a URL, others expect a file path.','branch.cfg'],
  [82,'Relay agent information','Relay and server','May include circuit ID and remote ID. A supporting server echoes it. The relay removes it before delivery.','Circuit access/10 · GW1'],
  [93,'Client architecture','Client','A boot client can identify its architecture so the server can select a compatible image.','Architecture list'],
  [143,'Secure ZTP redirect','Server','One or more bootstrap server URIs for a compatible Secure Zero Touch Provisioning client. A redirect alone confers no trust.','https://boot.example.net:443'],
  [150,'TFTP server address','Server','Lists TFTP server IPv4 addresses. The file name is separate. A device can use the address without resolving a hostname.','198.51.100.80']
]
export const training=[
{
 id:'dns',name:'DNS',icon:'globe',topic:'Domain Name System',title:'Follow a DNS lookup',
 intro:'Ask for an address, follow the referrals, then watch the cache answer a repeat query.',
 controls:[
   control('query','Question','A=A · IPv4 address|AAAA=AAAA · IPv6 address|alias=CNAME → A|missing=Missing name|TXT=Missing TXT type'),
   control('repeat','Second lookup','30=After 30 seconds|0=One lookup only|75=After 75 seconds|180=After 3 minutes|420=After 7 minutes|1000=After 1,000 seconds'),
   control('minimize','Query name minimization','yes=On · one label at a time|no=Off · full question'),
   control('transport','Upstream conditions','normal=Normal UDP|tcp=Truncated · retry TCP|blocked=Truncated · TCP blocked|root=Root unavailable')
 ],
 goal:'Get an IPv4 answer despite truncation. Repeat it from cache after 30 seconds.',
 broken:{transport:'blocked',repeat:'180'},
 pass:c=>c.transport==='tcp'&&c.query==='A'&&c.repeat==='30',
 hint:'The TC bit asks for a complete response. Check port 53 on both transports and compare the repeat interval with the 120-second lifetime.',
 quiz:['The A record expired at 120 s. Both delegations and their glue remain valid at 180 s. Who gets the next upstream question?',['The root','The example.net authority','The .net servers'],1,'The closest usable delegation is example.net. Its name server address still has 120 seconds left.'],
 learn:[
  ['Who does the recursion?','A stub is the small resolver on a host. Its question names a record owner, type and class. A requests an IPv4 address and AAAA requests an IPv6 address. The stub sets recursion desired (RD) and asks a recursive resolver to finish the job. That server advertises recursion available (RA). Each upstream request is a separate transaction with its own ID.'],
  ['Root, delegation and glue','A cold resolver starts with root hints. The root zone refers it to the top-level domain (TLD), here .net. That zone delegates example.net. Referrals carry NS records in Authority. When a name server lives below its delegation, glue addresses in Additional break a circular dependency. The child authority supplies records from its zone. All zone data here is synthetic.'],
  ['What each server sees','Query name minimization here asks the root for net. NS and the TLD for example.net. NS. The zone owner sees the full question. Implementations can choose other types or retry with a longer name. Disable minimization to compare. The lab uses plain DNS over UDP or TCP port 53.'],
  ['Cache and aliases','Each resource record set has a time to live (TTL). The answer, referrals and glue expire independently. A CNAME points to a canonical name. This alias expires after 60 seconds while the target A record lasts 120. An alias pointing outside the zone can require further iteration. A cache hit does not reset the TTL.'],
  ['Absence versus failure','NXDOMAIN says the name is absent. NOERROR with no matching data and the zone’s SOA in this example means only the requested type is absent. Negative TTL uses the smaller of the SOA record TTL and MINIMUM field. SERVFAIL means the resolver could not complete the lookup. A truncated UDP reply can trigger a TCP retry. DNSSEC validation, parallel upstream queries and host caching are outside this lab.']
 ],
 capture:['dns || tcp.port == 53','Compare client and resolver egress. Match the question and ID within each transaction. Look for RD and RA on the client side, referrals upstream and TC before a TCP retry.'],
 refs:[1034,1035,2308,7766,9156].map(standard)
},
{
 id:'dhcp',name:'DHCP',icon:'table',topic:'Dynamic Host Configuration Protocol',title:'Lease an address',
 intro:'Follow a DHCPv4 lease through a relay. Change the pool, inspect options and advance the lease clock.',
 controls:[
   control('path','Client segment','relay82=Relay + option 82|relay=Relay without 82|off=Relay disabled|local=Local server'),
   control('pool','Server pool','open=Matching scope|strict=Require option 82|none=No matching scope|empty=Pool exhausted'),
   control('lease','Lease duration','3600=1 hour|600=10 minutes|86400=24 hours'),
   control('renew','After selection','t2=Miss T1 · rebind at T2|t1=Renew at T1|bound=Stop after ACK|expire=No replies · expire|nak=Server rejects request'),
   control('dns','Option 6 · DNS','on=Include resolver|off=Omit resolver')
 ],
 goal:'Satisfy the server’s circuit-ID requirement, then rebind at T2 with DNS configured.',
 broken:{path:'relay',pool:'strict',renew:'expire'},
 pass:c=>c.pool==='strict'&&c.path==='relay82'&&c.renew==='t2'&&c.dns==='on',
 hint:'Keep the strict server rule. Inspect the relayed Discover for 82 and allow an ACK at rebinding.',
 quiz:['Which field identifies the client subnet to a traditional DHCPv4 relay-aware server?',['giaddr','yiaddr','Option 54'],0,'The gateway IP address field, giaddr, identifies the client subnet here. yiaddr carries the offered address. Option 54 identifies the server.'],
 learn:[
  ['Four messages, two scopes','Discover, Offer, Request and Acknowledgment form DORA. The client begins in INIT without an IPv4 address. It broadcasts a Discover from UDP 68 to 67 and enters SELECTING. A server proposes yiaddr, the “your IP address” field. A client in REQUESTING broadcasts option 50 and option 54 so all responding servers see which offer won. Only a valid ACK grants the lease.'],
  ['Recognize the transaction','Correlate the transaction identifier (xid) and client identity across both sides of a relay. The hardware address is chaddr. A separate client ID can appear in option 61. ciaddr is the current address when the client already has one. giaddr is the relay gateway address. These fixed BOOTP fields are separate from numbered DHCP options.'],
  ['Why a relay matters','A local server hears a broadcast directly. A relay fills giaddr and normally unicasts to the server using UDP 67 to 67. Circuit ID and remote ID can be added as option 82. The server chooses a scope using the network and policy and replies to giaddr. The relay removes echoed option 82 and delivers locally. This client requests broadcast delivery for the initial exchange.'],
  ['Living with a lease','At T1 a bound client unicasts a DHCPREQUEST with ciaddr set. At T2 it broadcasts if still unanswered. Both omit options 50 and 54. Options 58 and 59 set the times. The lab uses 50% and 87.5% of option 51 and skips repeated retries. An ACK resets the lease. Expiry or a valid negative acknowledgment (NAK) stops address use. An address conflict instead calls for DHCPDECLINE.'],
  ['Check the first difference','No Discover at the relay suggests checking access membership. A Discover at the server without an Offer points to scope selection, policy or exhaustion. An ACK received at the host with no DNS option is a different fault. Open the option catalog for more examples.']
 ],
 capture:['udp.port == 67 || udp.port == 68','Compare the client link with the server-facing relay link. Match xid, giaddr, the broadcast flag and changes to option 82.'],
 refs:[...dhcpRefs,standard(5859),standard(4578),['IANA · DHCP options','https://www.iana.org/assignments/bootp-dhcp-parameters']]
},
{
 id:'ztp',name:'ZTP',icon:'import',topic:'Zero Touch Provisioning',title:'Bring a new switch online',
 intro:'Discover a bootstrap service, resolve its name and verify the onboarding data before applying it.',
 base:{path:'relay82'},
 controls:[
   control('client','Device boot agent','secure=Secure ZTP · 143|legacy=TFTP name · 66 + 67|address=TFTP address · 150 + 67|vendor=Example vendor · 43'),
   policy,resolvers,trust
 ],
 goal:'Provision a Secure ZTP device from a named, trusted service with valid signed data.',
 broken:{policy:'legacy',dns:'off',trust:'content'},
 pass:c=>c.client==='secure'&&c.policy==='secure'&&c.dns==='on'&&c.trust==='valid',
 hint:'Match the boot agent and server policy. Then check option 6 and the artifact verification result.',
 quiz:['A DHCPACK contains an option 143 server URI. What does this establish?',['The configuration is authorized','The configuration has been applied','The device has a candidate bootstrap location'],2,'A redirect tells the device where to try. The selected trust model must still authenticate the server or verify the onboarding information.'],
 learn:[
  ['Boot sequence','An unconfigured device brings up a management interface, requests parameters and identifies its class. Our server may match option 60, a class string, and return an option 43 payload in a mutually understood vendor format. A request list in 55 cannot force a server to send that option. The client must understand the returned format.'],
  ['Boot files and addresses','In the legacy profiles option 66 gives a TFTP server name, 150 gives IPv4 server addresses and 67 gives a file name. A literal address can avoid DNS for that transfer. TFTP sends its first read request to UDP 69 and uses a server-selected transfer port for data. TFTP lacks built-in confidentiality and authentication.'],
  ['Trust is a separate decision','RFC 8572 Secure Zero Touch Provisioning (SZTP) defines a DHCPv4 option 143 redirect containing bootstrap server URIs. A redirect can be untrusted. This example chooses a trusted HTTPS server and adds a signed-content requirement. It assumes device authorization. Other deployments can use ownership vouchers and signed onboarding information. No actual keys, signatures or configurations are processed.'],
  ['Platform boundaries','The option 43 payload is fictional. Discovery order, suboptions and supported schemes depend on the device and software release. Junos OS Evolved documents specific interactions among 43, 66, 67 and 150. Check the target release before using any option policy on equipment. The lab does not emulate Junos or IOS boot scripts.']
 ],
 capture:['dhcp || arp || dns || tftp || tcp.port == 443','At the device, check 55, the ACK, gateway ARP and the DNS result. A TLS session is visible on the wire. Content validation needs endpoint evidence.'],
 refs:[standard(8572),standard(2132),standard(5859),standard(1350),ztpRef]
},
{
 id:'switching',name:'Switching',icon:'switchbox',topic:'Layer 2 · Ethernet switching',title:'Learn a MAC address',
 intro:'Follow one Ethernet frame. Find out why an unrelated host sometimes sees a copy.',
 controls:[
  control('flow','First transmission','unknown=Unknown unicast|warm=Previously learned B|arp=Broadcast ARP'),
  control('observer','Host C access VLAN','10=VLAN 10 · same LAN|20=VLAN 20 · isolated'),
  control('port','Host B attachment','up=Active on port 2|move=Moves to port 4|down=Link down'),
  control('age','MAC aging time','300=300 seconds|600=600 seconds|60=60 seconds'),
  control('idle','Idle after learning B','30=30 seconds|120=120 seconds|360=360 seconds')
 ],
 goal:'Keep B on port 2 and C in VLAN 10. Deliver to B without flooding after 360 seconds of silence.',
 broken:{flow:'warm',idle:'360'},
 pass:c=>c.flow==='warm'&&c.idle==='360'&&c.age==='600'&&c.port==='up'&&c.observer==='10',
 hint:'B has already sent a frame. Compare elapsed time with the aging threshold. Changing the observer’s VLAN sidesteps the objective.',
 quiz:['Which address creates a dynamic entry at ingress?',['The destination IP','The source MAC','The destination MAC'],1,'The switch records where the source arrived within this VLAN, then looks up the destination.'],
 learn:[
  ['Two tables, two questions','A host uses Address Resolution Protocol (ARP) to map a local IPv4 next hop to a Media Access Control (MAC) address. A bridge consults its forwarding database (FDB) to map a VLAN and destination MAC to an egress port. The host may know B’s MAC while the switch has forgotten it.'],
  ['Learn, then forward','After classifying ingress, a learning bridge records the unicast source and port in that VLAN. A known destination on another forwarding port receives one copy. If it lives on the same port, the bridge filters the frame. Here an unknown unicast and a broadcast both flood eligible member ports except ingress. C may receive a frame on its wire and still discard it at the network interface.'],
  ['Age and move','A fresh source observation refreshes the dynamic entry. Destination lookups alone do not. An address seen on a different port moves, and a disconnected port can have its entries flushed. The idle timer in this exercise is synthetic. Port security, link aggregation, multicast snooping and hardware learning limits are excluded.'],
  ['Inspect both directions','Try a cold unicast, then inspect B’s reply. The switch knows A because of the first frame. Move B and watch the VLAN 10 mapping change. Change C’s VLAN to isolate it while preserving connectivity between A and B.']
 ],
 capture:['eth.addr == 02:00:00:00:00:0a','Compare the ingress port with C’s egress using a mirror or tap. A host capture may not show another host’s unicast. Check the switch FDB for the VLAN and port.'],
 refs:[switchingRef,['Juniper · MAC table aging','https://www.juniper.net/documentation/us/en/software/junos/multicast-l2/topics/topic-map/mac-table-aging.html'],standard(826)]
},
{
 id:'vlan',name:'VLANs',icon:'layers',topic:'Virtual local area networks · 802.1Q',title:'Cross a tagged trunk',
 intro:'Follow a frame from access port to trunk and back. Compare bridging with a routed boundary.',
 controls:[
  control('access','Host A VLAN','10=VLAN 10|20=VLAN 20'),
  control('remote','Host B VLAN','10=VLAN 10|20=VLAN 20'),
  control('allowed','Allowed on both trunks','10,20=10 and 20|10=10 only|20=20 only'),
  control('native','Native VLAN · SW1 / SW2','99/99=99 / 99|10/10=10 / 10|10/20=10 / 20|20/10=20 / 10'),
  control('route','SW1 routes between VLANs','no=Disabled|yes=Enabled · two SVIs')
 ],
 goal:'Route from VLAN 10 to VLAN 20. Keep both VLANs allowed and carry tagged data with native VLAN 99.',
 broken:{remote:'20',allowed:'10'},
 pass:c=>c.access==='10'&&c.remote==='20'&&c.allowed==='10,20'&&c.native==='99/99'&&c.route==='yes',
 hint:'A trunk extends a broadcast domain. To cross into a new subnet, enable the gateway and allow the egress VLAN.',
 quiz:['What changes when the switch routes between these two subnets?',['Ethernet addresses and IP TTL','Only the VLAN label','The destination IP'],0,'The router terminates one frame and builds a new frame. The tenant IP addresses stay the same, while the IP TTL drops by one.'],
 learn:[
  ['Classification versus tagging','A virtual LAN (VLAN) separates broadcast domains on shared hardware. An access port here assigns untagged ingress frames to its configured VLAN. A trunk multiplexes VLANs. The 802.1Q customer tag inserts four bytes between the source address and original EtherType. A tag protocol identifier of 0x8100 precedes priority, drop eligibility and the 12-bit VLAN ID.'],
  ['Native VLAN and allowed list','The modeled trunk sends its native VLAN untagged, assigns untagged ingress to its local native VLAN and admits tagged member VLANs. A mismatch can map a frame into the wrong VLAN. The lab stops to show this risk. Other devices can tag native traffic or reject untagged data. Membership is checked separately.'],
  ['Two subnets','Here VLAN 10 uses 10.10.10.0/24 and VLAN 20 uses 10.10.20.0/24. SW1 can terminate both with switch virtual interfaces (SVIs). A host addresses off-subnet traffic to its gateway MAC. The gateway consults its routing table, decrements the IP time to live and emits a new Ethernet frame. Neighbor entries are preloaded to isolate that decision.'],
  ['Check the far end','A successful tagged request cannot guarantee a usable reverse path. Set SW1 native 20 and SW2 native 10 with both hosts in 10. The request crosses tagged. The reply leaves SW2 without a tag and lands in the wrong VLAN at SW1.']
 ],
 capture:['vlan || arp','Compare a trunk tap with an access port. Look at vlan.id on tagged frames. Some mirror configurations or interface offloads hide tags.'],
 refs:[switchingRef,['IEEE · Bridges and bridged networks','https://1.ieee802.org/maintenance/p802-1q-rev/']]
},
{
 id:'stp',name:'STP',icon:'network',topic:'Spanning Tree Protocol',title:'Keep the triangle loop-free',
 intro:'Elect a root bridge, compare path costs, then lose a link and watch the port roles change.',
 controls:[
  control('mode','Protocol','rapid=Rapid STP|classic=Classic STP'),
  control('priority','SWA priority','8192=8192 · lower|24576=24576 · tie SWB|32768=32768 · default'),
  control('cost','SWA–SWC port cost','4=4 · direct|8=8 · equal paths|20=20 · expensive'),
  control('cut','Failure after learning','ac=SWA–SWC|ab=SWA–SWB|bc=SWB–SWC|none=No failure')
 ],
 goal:'Make SWB the root. Use rapid mode, then lose SWB–SWC and deliver the retry through SWA.',
 broken:{cut:'bc',mode:'classic',priority:'24576'},
 pass:c=>c.mode==='rapid'&&c.priority==='32768'&&c.cut==='bc',
 hint:'SWB has priority 24576. SWA wins equal priorities because of its smaller MAC. Make SWA less preferred.',
 quiz:['A redundant port is discarding in Rapid STP. What can it still process?',['All flooded frames','No frames','Spanning-tree BPDUs'],2,'Control information keeps an alternate path available without forwarding user frames into a cycle.'],
 learn:[
  ['Why a tree?','Ordinary bridged frames have no hop limit. A cycle can replicate broadcasts and cause the same source MAC to appear on alternating ports. Spanning Tree Protocol (STP) retains redundant links and chooses a loop-free forwarding set for an instance.'],
  ['Compare in order','A bridge protocol data unit (BPDU) carries root ID, root path cost, sending bridge ID and port ID. Lowest bridge ID wins the election. It includes priority, extended system ID and MAC address. This instance uses an equal extension and priorities in increments of 4096. With the same root, a receiver adds its incoming port cost. It breaks a path tie by sender bridge ID, then sender port ID, then local port ID when necessary.'],
  ['Port role versus state','Each non-root chooses one root port. The best advertisement on a segment identifies its designated port. Rapid STP calls a redundant route through a different bridge an alternate. Backup describes a second path from the same bridge onto a shared segment, absent in this triangle. Rapid states are discarding, learning and forwarding. Only forwarding passes user traffic.'],
  ['What happens on failure','Compare a failed forwarding link with failure of the already blocked link. Direct physical loss is detected locally. A classic transition can spend a forward delay each listening and learning. Indirect loss may also wait for aging. Rapid STP can promote a valid alternate and can synchronize point-to-point links with proposal and agreement. This lab groups BPDU rounds and assumes relearning after topology change. The 15-second values are illustrative.']
 ],
 capture:['stp','Mirror a point-to-point segment. Compare the root ID, advertised cost, sender and flags with both local port roles. No data traffic on an alternate port can be healthy.'],
 refs:[['IEEE · Bridged networks','https://1.ieee802.org/maintenance/p802-1q-rev/'],['Cisco · Rapid STP explained','https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html']]
},
{
 id:'macsec',name:'MACsec',icon:'shield',topic:'Media Access Control Security · 802.1AE',title:'Protect one Ethernet hop',
 intro:'Establish a secure association, follow a frame across the protected link and check receiver counters.',
 controls:[
  control('peer','Peer association','match=Matching profile|mismatch=Profile mismatch|absent=Peer offline'),
  control('mode','Data protection','encrypt=Confidentiality + integrity|clear=Integrity only'),
  control('event','Link event','rekey=Key rollover|normal=Normal traffic|late=Delayed frame|invalid=Damaged frame'),
  control('window','Receive window','0=0 · strict order|8=8 packets|32=32 packets')
 ],
 goal:'Establish the protected link, require confidentiality and complete a key rollover.',
 broken:{peer:'mismatch',mode:'clear',event:'normal'},
 pass:c=>c.mode==='encrypt'&&c.event==='rekey'&&c.peer==='match',
 hint:'Look for authenticated MKA peers before user data. Choose the protection goal and observe the next association number.',
 quiz:['Where does this lab’s MACsec confidentiality end?',['At receiving Peer B','At every application','At the DNS resolver'],0,'Peer B validates and removes the link protection. A separate policy is needed for subsequent links or end-to-end application protection.'],
 learn:[
  ['Scope of protection','IEEE 802.1AE protects Ethernet service between security entities. Integrity checks whether the protected data was changed. Confidentiality conceals its contents. Our profile exposes the outer destination and source, the MACsec EtherType and security tag. Integrity-only mode deliberately leaves the payload readable. Neither mode hides the existence or size of a frame.'],
  ['Control plane','This example uses a preprovisioned connectivity association key (CAK). MACsec Key Agreement (MKA), defined by IEEE 802.1X, identifies peers and maintains liveness. Peers use an association name and protected control exchanges. A selected key server distributes protected secure association keys (SAKs). The uncontrolled port carries control messages while an enforced controlled port holds user traffic until protection is ready.'],
  ['Read the frame','A secure channel is unidirectional. In this profile a security tag carries the secure channel identifier (SCI), association number (AN) and packet number (PN). A receive association checks the packet number policy and integrity check value (ICV). Only validated frames are delivered. The reverse channel maintains its own counter.'],
  ['Ordering and rollover','Receiving 100 before 98 can be legitimate reordering. The lab compares delayed frame 98 with a lower bound derived from next PN 101 and the configured window. Enforce the intended network policy and investigate reordering before changing it. A key change installs another association before retiring the old one. This exercise simulates decisions and counters only. It never implements cryptography or handles key material.']
 ],
 capture:['eth.type == 0x88e5 || eapol','Observe the protected hop for MKA and MACsec, then compare endpoint counters and the access-side frame. An access-side trace alone cannot prove uplink encryption.'],
 refs:[['IEEE · 802.1AE','https://1.ieee802.org/security/802-1ae/'],['Juniper · Understanding MACsec','https://www.juniper.net/documentation/us/en/software/junos/security-services/topics/topic-map/understanding-macsec.html']]
},
{
 id:'vxlan',name:'VXLAN',icon:'layers',topic:'Virtual Extensible LAN',title:'Tunnel an Ethernet frame',
 intro:'Bridge two remote hosts through a routed spine. Inspect the inner frame and the outer IP datagram.',
 controls:[
  control('learning','Remote discovery','evpn=EVPN type 2 · known MAC|imet=EVPN type 3 · replicate|flood=Static flood list|none=No remote information'),
  control('vni','VTEP B mapping','10100=10100 → VLAN 20|10200=10200 → VLAN 20'),
  control('route','Underlay routes','both=Both directions|out=No route to B|back=No return route'),
  control('payload','Inner IP length','1500=1,500 bytes|1450=1,450 bytes|1400=1,400 bytes'),
  control('mtu','Underlay IP MTU','1550=1,550 bytes|1500=1,500 bytes|9000=9,000 bytes')
 ],
 goal:'Deliver a 1,500-byte inner IP packet both ways using known EVPN MAC reachability.',
 broken:{mtu:'1500',route:'back',vni:'10200'},
 pass:c=>c.learning==='evpn'&&c.payload==='1500'&&c.vni==='10100'&&c.route==='both'&&+c.mtu>=1550,
 hint:'Check the outer IP length, the receiving VNI and both endpoint /32 routes. Keep the tenant packet at 1,500 bytes.',
 quiz:['Which lookup does the transit spine make?',['Inner destination MAC','Outer destination IP','Client VLAN alone'],1,'An ordinary underlay hop routes to the destination VTEP. The remote endpoint decapsulates and bridges the tenant frame.'],
 learn:[
  ['Two networks','A VXLAN tunnel endpoint (VTEP) bridges a local segment into a 24-bit VXLAN network identifier (VNI). The overlay carries tenant Ethernet. The underlay provides IP reachability between VTEPs. Here local VLANs 10 and 20 map to the same VNI at different sites. This is Layer 2 extension with no inter-subnet routing.'],
  ['Where a remote address comes from','In flood-and-learn, an unknown unicast is sent to eligible remote peers. A remote endpoint can associate the inner source MAC with the outer source IP. Broadcast, unknown unicast and multicast (BUM) traffic need a replication mechanism. This example has one remote replica.'],
  ['EVPN control plane','Ethernet VPN (EVPN) distributes reachability using BGP. A type 2 route advertises a MAC and optionally its IP. A type 3 inclusive multicast Ethernet tag (IMET) route can build replication membership. The lab starts with selected imported information, even when a forwarding route later breaks. Route targets, multihoming, ARP suppression and full BGP convergence are omitted.'],
  ['Count bytes at the correct layer','For the modeled untagged inner Ethernet frame and outer IPv4 without options, start with 1,500 bytes of inner IP. Add Ethernet 14, VXLAN 8, UDP 8 and IPv4 20. The outer IP length is 1,550 bytes. Outer Ethernet and its frame check sequence are outside that IP MTU comparison. Extra tags or an IPv6 underlay change the budget. The exercise assumes no fragmentation.'],
  ['Decide where to look','A spine rewrites hop-local Ethernet addressing and reduces the outer IP TTL. The inner tenant TTL stays at 64 here. If a small test succeeds but a large one fails, compare outer packet length with each underlay MTU. If the request works and reply fails, check the reverse MAC mapping and the route to the originating VTEP.']
 ],
 capture:['udp.port == 4789','Inspect the fabric link. Expand outer IPv4, UDP, VXLAN, inner Ethernet and inner IP. Compare the same frame at the remote access port after decapsulation.'],
 refs:[7348,7432,8365].map(standard)
},
{
 id:'finale',name:'Finale',icon:'trophy',topic:'Capstone · From link to configuration',title:'Commission a branch switch',
 intro:'Trace one device through VLAN 10, a DHCP relay, DNS and secure onboarding. Find the first failed dependency.',
 base:{client:'secure',pool:'strict'},
 controls:[
   control('trunk','Access trunk','yes=Allow VLAN 10|no=VLAN 20 only'),
   control('path','DHCP relay','relay82=Relay + option 82|relay=Relay without 82|off=Disabled'),
   policy,resolvers,trust
 ],
 goal:'Commission the branch with VLAN 10, circuit-aware DHCP, a working resolver and trusted Secure ZTP.',
 broken:{trunk:'no',path:'relay',policy:'none',dns:'bad',trust:'server'},
 pass:()=>true,
 hint:'Run a test after each repair. Find the first missing message or rejected field. The DHCP pool requires option 82 and the device expects option 143.',
 quiz:['The client has an ACK, the gateway answers ARP and DNS returns NXDOMAIN. What should you compare next?',['The spanning-tree root priority','The lease duration','The bootstrap hostname and its zone record'],2,'Name resolution is the first failed dependency. A working gateway and a valid lease cannot create a missing DNS record.'],
 learn:[
  ['Follow one dependency at a time','The management port emits untagged DHCP on a VLAN 10 access port. The switch learns the source and sends a tagged broadcast to the gateway. Its relay attaches circuit information and the server returns a lease and boot location. The device resolves the gateway MAC, asks DNS for the boot address, then contacts a trusted onboarding service.'],
  ['Work from the first failure','Check the access port, then trunk membership, then the relay’s server-facing request. Look for giaddr and option 82. On the client side verify the ACK contains options 3, 6 and 143. Only after successful resolution should the HTTPS exchange appear.'],
  ['Follow the return path','The relay receives server replies on port 67, removes its option and delivers to client port 68. Unicast DNS and HTTPS replies traverse the gateway as normal routed packets. The switch forwards each to a learned MAC and removes the access tag. The lab groups these hops into a single animated path.'],
  ['Boundaries','This combined scenario reuses the DHCP and onboarding state machines. It assumes a forwarding spanning tree, working IP routes and an available management interface. The standalone labs expose individual mechanisms. No live infrastructure, credentials, downloads or device changes are involved.']
 ],
 capture:['dhcp || arp || dns || tcp.port == 443','Compare the management port with the trunk and relay. Find the last confirmed return packet. Use device logs to validate the final encrypted exchange.'],
 refs:[...dhcpRefs,standard(8572),switchingRef]
}
]
export const settingsFor=(lab,challenge=false)=>({...lab.base,...Object.fromEntries(lab.controls.map(o=>[o.key,o.options[0][0]])),...(challenge?lab.broken:{})})
