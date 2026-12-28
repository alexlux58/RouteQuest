# RouteQuest

Download [RouteQuest.html](./RouteQuest.html) and open it in your browser to play offline. For the local demo links below, [start the development server](#run-or-rebuild-on-macos) before opening [the local game](http://127.0.0.1:4173/). No account or package installation is needed to play the standalone file. Progress stays in the browser, separately for the local site and the file. Some browsers restrict storage for local files.

## Live sandbox

[Open Live](http://127.0.0.1:4173/#sandbox-live) or choose **Sandbox → Live**. Live shares your Enterprise map. Every active client has its own traffic schedule. You can edit settings, unplug links and watch the network reconverge while other packets keep moving. All traffic is simulated in this browser.

### Capture traffic on a link

1. In **Live**, choose a cable on the map, then **Start capture** in the inspector. You can also use the **Capture** tab to choose any link, including overlapping cables. The clock stays where you left it. Press **Resume** or **+30s** if paused.
2. Each tap watches transmissions at both ends, including packets already on the wire when you start. Start a second link to compare the same flow at two points. A red dot marks each active tap. **Stop capture** stops only the selected recorder. The clock and other taps can keep running.
3. Select a packet to pin its details. Expand the Ethernet, Internet Protocol (IP), transport and application layers. Select a field to see its offset and bytes highlighted in hex and ASCII. The up and down arrows move between focused packet rows. **Auto-scroll** tracks new matches. **Follow packet** opens the recorded path. **Trace** opens the transaction while its events remain available.
4. Filter by protocol, exchange outcome or display expression. A frame must match all active filters. Filtering leaves the original capture intact. **Export PCAP** downloads the selected link’s **All frames** or **Displayed only** set, including both directions unless filtered. Open the file directly in Wireshark. Each exported file gets fresh frame numbers.
5. The newest 1,024 frames share an in-memory buffer across all links. **Clear buffer** clears only the selected link. Export before resetting the clock, loading a topology, reloading the page or leaving Live. Capture files stay local. The simulation never reads a real interface.

| Display filter | What to inspect |
| --- | --- |
| `dns.flags.response == 1` | Look for the query with the same DNS transaction ID, client address and port. |
| `dhcp.option.type == 82` | Relay information appears between the relay and the server. |
| `ip.addr == 172.16.10.100 && (icmp or udp.port == 53)` | Echo and DNS traffic in either direction for the first client. |
| `icmp.type == 8` | Echo requests. Compare with replies using `icmp.type == 0`. |
| `ospf.msg == 4` | Open Shortest Path First (OSPF) link-state updates during convergence. Record a surviving link, such as R3–R5, while taking down R3–R4. |
| `vlan.id == 20` | Visible 802.1Q tags. An untagged access frame cannot match. |
| `vxlan.vni == 10100 && icmp` | Outer tunnel headers and the inner ping on the VXLAN fabric underlay. |

The game supports a subset of Wireshark display syntax. Use protocol names, field comparisons, parentheses, `&&`, `||` and `!`. The words `and`, `or` and `not` also work. The **?** beside the filter has examples. A cache hit on the client produces no DNS request. A transmitted frame can appear even if the link fails before the far end receives it. Use **Losses** and a second capture point to distinguish the cases.

### Follow a packet in both directions

Select a frame, then **Follow packet**. The clock pauses. Each arrow is one physical transmission, including links between switches. Click an arrow or use **Previous hop** and **Next hop** (left and right arrow keys). **Replay** walks through the recorded exchange without advancing the simulation. The frame button returns to your original observation. **Back to capture** or Escape restores your filters.

For a packet in flight, **+1s** advances everyone by a simulated second. **Run to outcome** advances the entire network until this exchange ends. **Cut** takes down the named live link for all clients, even if you are reviewing an earlier hop. Restore it in **Links**. These controls change live state. Stepping through recorded hops leaves it alone.

#### Try a healthy lookup

1. Choose **Topologies → Busy branch** for a fresh clock. Export a custom topology and any captures first if you want to keep them. Start capture on **R3 ↔ R4** at zero. Press **+30s** twice.
2. Enter `dns.id == 0x0010` and select the query. Choose **Follow packet**. PC1’s Domain Name System (DNS) question follows PC1 → SW2 → R3 → R4 → R6 → SW7 → DNS9. **DNS reply** shows the return path back to PC1. The exchange completes at 37 seconds.
3. Compare **R3 → R4** against **R4 → R6**. R4 changes both Ethernet addresses, reduces IPv4 time to live (TTL) from 63 to 62 and recomputes the header checksum. Turn off **Changes only** to verify that the IP addresses and DNS transaction ID stay constant. Compare **R6 → SW7** with **SW7 → DNS9** to see the VLAN tag disappear while TTL stays at 61.
4. Choose any two transmissions using **A** and **B**, including separate messages. The first number identifies the message and the second identifies the hop. Compare the first query with the final reply to see the addresses and ports reverse. For DHCP, compare Discover before and after the relay to see the gateway address and option 82.

#### Try two different drops from one cut

Start from zero with the same capture, then press **+30s** once. Follow PC12’s query (`dns.id == 0x0018`) and choose **Cut R3 → R4**. The transmitter sent a frame. R4 never received it. The red cross is on the link.

Return to capture, switch to `dns.id == 0x0010` and follow PC1’s query. Choose **Run to outcome**. The question already crossed the failed link and reached DNS9. Its reply crosses R6 → R4 → R6 as the routers converge. At 35 seconds R6 receives the frame but repeats a route lookup. The simulator stops the loop at R6, with a red cross on the router. No further outgoing frame exists.

**With drops** finds every captured frame in an exchange with a forwarding or link loss, including a successful query whose reply failed. **Show drop** jumps to the failure. **Service failure** identifies an exchange that reached its endpoint before an error, such as an unavailable DNS server. These filters use simulation outcomes and continue to update after recording stops.

**How to interpret the evidence** — A captured header comes from a tap. A simulated hop is reconstructed from the message and link settings saved at transmission time, including hops before recording began. No future hops are predicted. Changing settings later cannot rewrite the route. Protected MACsec payloads stay opaque. VXLAN compares outer headers separately from the original frame. Control messages show only the recorded local transmission. Extra flood copies stop at the first neighbor on that branch. The PCAP export contains only captured frames. Hop history and drop reasons are available inside Live.

### Compare two synthetic captures

Open the [PC1–SW2 access capture](./examples/Busy-branch-PC1-SW2.pcap) and [R3–R4 routed capture](./examples/Busy-branch-R3-R4.pcap) in Wireshark. Both cover the same first 60 simulated seconds of Busy branch. To reproduce them, start both captures at zero, then advance **+30s** twice.

- Filter both files with `dhcp.id == 0x52000001`. PC1 broadcasts Discover in frame 1 of the access file. Frame 1 of the routed file has the same transaction ID, a relay address of `172.16.10.1` and option 82. The server’s acknowledgement carries that option back across R4 → R3 in routed frame 14. The relay removes it before the client sees access frame 10.
- Use `dns.id == 0x0010`. Access frame 12 and routed frame 17 show the same `boot.example.net` question. IP time to live (TTL) falls from 64 to 63 when R3 forwards it. Routed frame 22 and access frame 14 show the reply, with the address `172.16.20.20`. The DNS record’s TTL governs caching. The IP TTL limits forwarding hops.
- On a fresh run, cut R3–R4 at 30 seconds. PC12’s question (`dns.id == 0x0018`) appears at the transmitter. The frame drops in flight. Check whether it appears on SW7–DNS9 before blaming the resolver.

The [classic PCAP format](https://www.ietf.org/archive/id/draft-ietf-opsawg-pcap-06.html) export uses Ethernet frames, a fixed lab epoch of 2024-01-01 UTC and microseconds to order simultaneous transmissions. Frames have calculated lengths and checksums. The lab generates illustrative periodic hellos, keepalives, routing advertisements and spanning-tree bridge protocol data units from its current topology. Routing changes also generate update traffic. These teaching messages omit full neighbor state machines. The secure boot and MACsec examples use opaque placeholders and no working cryptography. The simulation omits connection setup, address resolution and physical-layer details. See the [OSPF specification](https://www.rfc-editor.org/rfc/rfc2328.html), [EIGRP packet descriptions](https://www.rfc-editor.org/rfc/rfc7868.html) and [integrated IS-IS](https://www.rfc-editor.org/rfc/rfc1195.html) for protocol details.

### Catch three DNS queries in flight

1. Choose **Topologies → Busy branch**. This loads a fresh example and pauses at zero. If you want to keep a custom layout, export its JSON first. To stay on your own map, select each client, set its traffic and press **Resume**.
2. Click **+30s** once from zero. Open **Leases**. PC1, PC11 and PC12 have different addresses ending in .100, .101 and .102. On **Packets**, identify PC12’s Domain Name System (DNS) query crossing R3 → R4. The other two queries have already passed this link.
3. Select **Cut link** on the R3 → R4 row. One packet drops immediately. Two remain on the wire. Choose **Losses** and open the transaction to see which hops succeeded before the failure.
4. Open **Routes**. Use **+1s** to advance everyone together. Compare R3’s route to R6 with R6’s route back to R3. The following times apply to this preset and this cut.

| Clock | Evidence in the game |
| --- | --- |
| 00:00:30 | R3 still has a stale entry via R4. PC12’s frame cannot finish crossing the failed link. |
| 00:00:31 | R3 and R4 detect the failure. The first query reaches DNS9. |
| 00:00:33 | R3 installs R5 as its next hop toward R6. R6 still sends replies toward R4. |
| 00:00:35–36 | In **Losses**, each reply shows DNS9 → SW7 → R6 → R4 → R6. The simulator stops at the repeated lookup. |
| 00:00:37 | R6 installs R5 toward R3. The reverse path now works. |
| 00:00:39 onward | The routing updates finish. Advance another 30 seconds and inspect the next successful transactions through R5 in both directions. |

**Restore all** brings the links back. To replay the exact experiment, load Busy branch again. To keep your current configuration and clear learned state, use **Reset live state → Restart clock**. Undo restores a configuration change. It leaves elapsed time and completed losses in the history.

### Experiments with state

| Experiment | Evidence to watch |
| --- | --- |
| Stop the Dynamic Host Configuration Protocol (DHCP) service on DHCP8 after the three leases arrive. | Existing leases keep working. At T1 each client tries a unicast renewal. At T2 each broadcasts to rebind. At expiry it stops using the address and starts discovery again. Restore the service to recover. Changing options 3 or 6 takes effect on a subsequent acknowledgement. |
| In **Recursive DNS**, choose DNS only on PC1. Wait for the first reply, add another client to SW2 and select DNS only. | **DNS** shows separate client entries, resolver answers and cached delegations. A client hit sends no query. A resolver hit needs the client request and reply but skips the upstream servers. Changing a record leaves cached values intact until their time to live (TTL) expires. Use **Flush DNS** to force a cold lookup. |
| Select **Silent** on each client and let the current exchanges finish. Advance **+5m**. | Switches learn the source media access control (MAC) address, incoming direction and virtual LAN (VLAN). Each entry ages out 300 simulated seconds after the last frame from that source. A port outage can flush an entry sooner. **Clear MACs** lets you watch learning start again. |
| Select **ZTP startup** on a branch client and set **Verification → Invalid signature** on Boot10. | Zero-touch provisioning (ZTP) requires a lease, compatible boot options, a reachable service and, for the secure agent, a valid simulated trust result. Inspect the first failed dependency in **Events**. |

Clients can run mixed DNS and ping, DNS only, ping only, lease only or ZTP startup. **Auto** uses DHCP when a server is configured. **Static** uses the host number. A client can have a lease exchange and one application exchange running together. **Send now** triggers eligible idle clients. Choose a client’s ping target and interval, or adjust the shared query name and ping size. Colored envelopes show transmissions. Dim copies show the first exits of flooded frames. A red × indicates a recent loss. The counters count complete or failed transactions and outstanding exchanges.

**Pause** freezes packet progress and timers. **+1s**, **+30s** and **+5m** process every intermediate event and leave the clock paused. The arrow-right key advances one second outside form fields and device controls. The speed button on the map changes playback speed. Opening a transaction, opening a dialog or leaving the tab pauses the clock.

### Persistence and limits

The current live checkpoint includes the clock, packets, pending routing changes, leases, caches, switch tables, counters and the latest 360 events. Reloading a matching map resumes paused. The browser saves periodically, on edits and on pause. A replacement topology begins a new run. JSON exports include topology and traffic settings only. Local web and offline copies use separate browser storage.

One physical hop takes one simulated second. Live uses simplified protocol timers, one responder per request and per-hop forwarding decisions. The simulator follows one intended recipient of a flood, models selected extra copies and stops a routing loop at the first repeated lookup. It does not model bandwidth queues, all retransmissions or every frame on the LAN. See **Protocols → Deep dive** for packet fields, real-world references and capture points.

## Protocol labs

[Open the DNS lab](http://127.0.0.1:4173/#labs/dns) or choose **Protocols** in the offline file. The [optimized brief and design suggestions](./LAB-BRIEF.md) describe this expansion. These nine configurable labs have their own diagrams. The free-form routing sandbox is still available separately.

1. **Next step** and the left and right arrow keys move between events. **Play** advances automatically. **Run to end** shows the outcome immediately. An animated envelope repeats the current message to show direction. Its animation speed is independent of simulated lease times and cache expiry.
2. Select a device for its role and events so far. **Device state** highlights changed entries, **Packet fields** opens the selected event’s decoded values, and **Event log** lets you jump anywhere. Multiple paths on a frame show copies or grouped control traffic. A local event may have no packet.
3. Change one setting. The simulation restarts. **Compare** shows the earliest observed difference between this configuration and the preceding one. Choose **Deep dive** to read the mechanism, limits, capture point, Wireshark display filter and primary references. DHCP, ZTP and the finale also have an **Options** catalog. Numbered fields open the relevant entry.
4. **Repair challenge** loads a fault or policy target. **Check fix** tests the current settings against the goal. A first repair earns 100 XP and the first correct quick check earns another 25. The nine repairs and quizzes can earn 1,125 XP. Their progress is stored separately from the routing campaign in this browser. Experiment settings restart on a fresh load.

| Lab | Try this experiment |
| --- | --- |
| [Domain Name System](http://127.0.0.1:4173/#labs/dns) | Compare repeat queries after 30, 180 and 420 seconds. Find the closest cached delegation. Then try an absent name, a missing type or a truncated reply. |
| [DHCPv4](http://127.0.0.1:4173/#labs/dhcp) | Trace Discover, Offer, Request and ACK. Compare giaddr and option 82 on each side of the relay. Miss T1, rebind at T2 and then try expiry. |
| [Zero Touch Provisioning](http://127.0.0.1:4173/#labs/ztp) | Compare named and address-based file servers, a fictional vendor format and secure redirect. Check why a valid lease can still leave the device unconfigured. |
| [Ethernet switching](http://127.0.0.1:4173/#labs/switching) | Watch A teach its return port. Move B, age out the entry, then change C’s VLAN. |
| [Virtual LANs](http://127.0.0.1:4173/#labs/vlan) | With both hosts in 10, set native VLANs to 20 / 10. Identify where the reply changes VLAN. Compare with a routed boundary. |
| [Spanning tree](http://127.0.0.1:4173/#labs/stp) | Tie the priorities, then increase the SWA–SWC cost. Compare a forwarding-link failure with the loss of an already blocked branch. |
| [MACsec](http://127.0.0.1:4173/#labs/macsec) | Inspect the access side and protected hop. Follow a key rollover and read the separate receive counters. All trust checks are symbolic. |
| [VXLAN](http://127.0.0.1:4173/#labs/vxlan) | Compare inner and outer headers. Lower the underlay MTU and compare a 1,500-byte inner IP packet with a 1,450-byte one. |
| [Branch commissioning](http://127.0.0.1:4173/#labs/finale) | Choose **Repair challenge**. Trace the first failed dependency through a VLAN trunk, relay policy, boot options, DNS and service trust. |

### Interpretation and references

These are synthetic event sequences. One step can represent a local decision, a frame, a routed message or several related control actions. Exchanges omit retransmissions, details of operating-system state and full protocol timers. MACsec, TLS and signed-content checks use state flags. The game does not perform encryption, provision equipment or contact the services shown. Reference links require internet access.

For DNS compare [resolver behavior](https://www.rfc-editor.org/rfc/rfc1034.html), [negative caching](https://www.rfc-editor.org/rfc/rfc2308.html) and [query minimization](https://www.rfc-editor.org/rfc/rfc9156.html). For leases and onboarding see [DHCPv4](https://www.rfc-editor.org/rfc/rfc2131.html), [the option registry](https://www.iana.org/assignments/bootp-dhcp-parameters), [relay information](https://www.rfc-editor.org/rfc/rfc3046.html), [Secure ZTP](https://www.rfc-editor.org/rfc/rfc8572.html) and [Junos OS Evolved boot policy](https://www.juniper.net/documentation/us/en/software/junos/junos-install-upgrade-evo/topics/concept/evo-ztp-dhcp-options.html).

For bridged networks see [IEEE 802.1Q](https://1.ieee802.org/maintenance/p802-1q-rev/), [rapid spanning tree](https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/24062-146.html) and [IEEE MAC security](https://1.ieee802.org/security/802-1ae/). For the fabric read [VXLAN encapsulation](https://www.rfc-editor.org/rfc/rfc7348.html) and [EVPN overlays](https://www.rfc-editor.org/rfc/rfc8365.html).

## Enterprise sandbox

[Open Enterprise](http://127.0.0.1:4173/#sandbox-enterprise) or choose **Sandbox → Enterprise**. This workspace saves a separate map with up to 24 devices. **Topologies → Copy my routing lab** brings your routers, protocols, metrics and static routes into the editor. A copy starts with a unicast test. Multicast receiver experiments stay in **Routing**. Use **Undo** in the current workspace to reverse a replacement or an edit. Export JSON before switching workspaces for a portable checkpoint. Enterprise imports both topology formats.

### Break the branch network

1. Load **Topologies → Branch office**. Keep **Step by step** on. **PC1** looks up `boot.example.net` on **DNS9**. Use **Next step** to send a message, **Play** for automatic playback or **Run test** to play from the first packet. The event slider, arrow keys and clickable **Event log** move the observation point.
2. On a healthy run, the query crosses PC1 → SW2 → R3 → R4 → R6 → SW7 → DNS9. The response returns through R4. Select SW2 to inspect learned addresses or change the filter back to **All devices**. Open **Packet fields** at the DNS response.
3. Click the cost on R3–R4, then **Take link down**. You can also use **Toggle links** or **Links** below the map. The first event shows the previous data path. The inspector edits the committed configuration while you rewind. In **Routes**, look for R3’s entry for R6’s loopback `10.0.6.6/32`.
4. Advance one event at a time. The two dotted probes test opposite directions between the gateways. Use **Test this step** to send the complete DNS exchange through the frozen state. The actual reply starts only after the request reaches DNS9. **Back to updates** resumes at the original event.
5. Use **First difference** to compare the first changed packet with the previous exchange. **Changes** compares the final tables. Restore R3–R4. Increase only the R3 → R4 cost to 80 and predict which direction still uses R4.

| Observation | R3’s entry for R6 | What happens to the DNS exchange |
| --- | --- | --- |
| Before | R4, cost 20 | Both directions work |
| Link down | R4, stale | The request stops at R3 |
| R3 and R4 install routes | R5, cost 35 | DNS9 receives the request. The reply loops R6 → R4 → R6 |
| R5 and R6 install routes | R5, cost 35 | Both directions use R5 |

Try **ZTP startup** with DHCP8. Zero-touch provisioning (ZTP) starts with a lease. The request crosses the relay on R3. Inspect option 82 before and after the relay. The client then uses the resolver in option 6 to find the boot server named in option 143. Turn off option 6. The lease still completes. The first failed dependency is now name resolution.

### Start with an empty map

Choose **New lab**. **Add device** places a client, switch, router, DNS server, DHCP server, boot server or VXLAN switch. Drag devices to move them. Choose **Connect**, click each end and repeat for each new link. Select a device to edit its settings or a link to edit its two ports.

- For a first working lease, connect a client to a switch and the switch to a DHCP server. Select **DHCP lease**. Keep the client, access links and pool on VLAN 10. Watch the Discover, Offer, Request and ACK. Experiment with renewal or rebinding in **Lease event**.
- To route between subnets, use **Two VLANs**. Keep the endpoint VLAN and access port aligned. The router provides .1 on each admitted VLAN. Remove 20 from the comma-separated trunk list, retest, then restore it. Trunks use untagged native traffic. The simulator stops an affected native mismatch.
- In **Resilient campus**, select **Spanning tree** to inspect the election. Switch back to **Ethernet**, cut SW2–SW4 and use **Test this step** while the replacement port is discarding. Repeat after it forwards. Change priority, receive-port cost or classic versus rapid mode. Increase the wait before reply beyond 300 seconds for MAC aging. Match MACsec profiles on the two link ends for protected frames.
- In **Recursive DNS**, select a server to change its role. The first root, .net and authority of each role are used. Compare a repeat after 30, 180, 420 and 1,000 seconds. The sample zone holds one A record. Choose **Answer → Device IP** and point it at a device. A DHCP server can offer a specific resolver and a TFTP device IP.
- In **VXLAN fabric**, each VXLAN tunnel endpoint (VTEP) bridges one VLAN into a VXLAN network identifier (VNI). Use a routed uplink and match the VNI and discovery mode across the pair. Reduce the underlay IP maximum transmission unit (MTU) to 1500. Compare inner IP sizes 1500 and 1450. Check both directions. The outer IPv4 packet adds 50 bytes in this example.

### What the model represents

In the single-test Enterprise workspace, every change starts a new deterministic exchange. It resets MAC, ARP, cache and lease state. Choose **Live** to preserve learned state while editing the running network. Repeat intervals and lease events advance time inside that run. A routed outage or routing edit can add control messages before the new exchange. Switching failover groups synchronization into logical steps. A frozen test leaves the original update sequence untouched. Only the topology and test settings persist after reload.

The model assigns a /24 per VLAN, one .1 gateway per subnet and a host number per endpoint. Use one gateway per subnet. The DHCP pool picks a repeatable slot by client ID. Choose the server under test to model a single responder. DNS uses the example.net teaching zone. Trust, signatures, MACsec associations and EVPN remote discovery are symbolic. No keys, provisioning traffic, real DNS requests or live configuration are involved.

Routed adjacencies form on direct routed links. Routing protocols exchange loopback reachability. The remote gateway loopback represents its attached LAN for each routed lookup. One spanning tree runs per VLAN. Flooding shows additional first exits while following the selected receiver. VXLAN uses a simplified matching endpoint group. For detailed message definitions, assumptions, capture locations and primary sources, open **Protocols → Deep dive**.

## Routing sandbox

[Open Sandbox](http://127.0.0.1:4173/#sandbox) or choose **Sandbox** from the top bar of the standalone game. The lab is isolated from the campaign. It auto-saves the current topology in this browser. Use **Topologies → Export JSON** for a portable checkpoint. Imported files are validated before the current lab is replaced. Undo and Redo are available during the session.

### Test failover

1. Choose **Topologies → OSPF failover**. R1 currently sends packets for R4's 10.0.4.4/32 through R2 at cost 20. The backup through R3 costs 35.
2. Predict the next hop in R4's return table. Use **Take link down** for the selected R1–R2 link. **Toggle links** also lets you click several lines or labels directly. Use **Links** below the map to reach overlapping links.
3. Compare R1's old and new entries in **Changes**. Open R4's row for 10.0.1.1/32 to check the reverse direction. The table shows R1 forwarding via R3 at cost 35 and R4 also returning via R3.
4. **Send packet** follows both directions. Select **Packet trace** for the protocol, next-hop IP and metric at each lookup. Disconnect R1–R3 as well to see withdrawal and a drop at R1. **Restore all** brings the original paths back.
5. For a failure in motion, slow playback to 0.5×. Take down R2–R4 while the packet is crossing R1–R2. R2 can now send it back through R1. R1's new lookup sends it to R3. Taking the active hop down instead drops that packet.

### Step through a failure

[Open Step by step](http://127.0.0.1:4173/#sandbox-steps) or turn on **Step by step** in Sandbox. The mode works on your own topology. For a repeatable first run, choose **Topologies → OSPF failover**. R4 originates 10.0.4.4/32, and R1 reaches it through R2. Predict whether the reply can get back as soon as the request has a backup path.

1. Take **R1–R2** down. Use **Back** for the working baseline. Advance with **Next step**, the arrow keys or a timeline segment. **Play** previews the selected path. **Send packet** pauses playback and records actual simulated lookups in **Packet trace**. Try advancing one step in the middle of a unicast hop.
2. Select a router to see where its update came from and compare its next hop with the baseline. A gold envelope moves along a surviving link. **Learned** means the router has new information but is still forwarding on its previous table. The routing table highlights this step’s changes. **Changes** compares all current tables with the baseline.
3. Compare these checkpoints. The two path previews are independent. A test sends a reply only if the request arrives.

| Step | What to look for | Packet test |
| --- | --- | --- |
| Before | Both directions use R2 at cost 20 | R1 → R2 → R4, then R4 → R2 → R1 |
| 1–2 | The link fails, then R1 and R2 detect it. R1 still points to R2. | The request drops at R1 |
| 3 | R1 switches to R3. R2 now reaches R1 through R4. | The request arrives. The reply loops R4 → R2 → R4 |
| 4 | R2 sends R4 an Open Shortest Path First (OSPF) link-state advertisement. R4 has yet to install a new route. | The same temporary loop persists |
| 5–6 | R4 changes 10.0.1.1/32 from R2 at cost 20 to R3 at cost 35 | R1 → R3 → R4, then R4 → R3 → R1 |

**Restore R1–R2** returns to the original paths. Try breaking **R2–R4** instead. Which direction will loop first?

**Finish** jumps to the last step. The × closes the replay and leaves the link down. Restoring a link or changing the topology settles immediately. Only the actual edit is saved. Rewinding does not change the saved lab or add undo entries. Select a down link and choose **Replay failure** to reconstruct its loss against the current graph.

#### What a step represents

This is one possible order of events in a simulated IPv4 network. The timeline groups simultaneous actions into rounds, with separate steps for receiving information and installing results. It has no wall-clock relationship to device convergence. A stable network can still contain unreachable prefixes or static loops.

- OSPF and IS-IS propagate the first notice of the failed link through surviving compatible neighbors. Each notified router can recalculate from the single topology change. Duplicate flooding, acknowledgments and timer details are omitted. See [OSPF flooding](https://www.rfc-editor.org/rfc/rfc2328#section-13).
- RIP uses neighbor hop counts, split horizon and 16 as infinity. EIGRP uses the lab’s bandwidth and delay calculation with path checks, omitting the full query and reply process. BGP exchanges withdrawals and replacement paths according to the lab’s peer policy. Static routes react to local next-hop availability. See [RIP triggered updates](https://www.rfc-editor.org/rfc/rfc2453#section-3.4.4), [EIGRP](https://www.rfc-editor.org/rfc/rfc7868) and [BGP updates](https://www.rfc-editor.org/rfc/rfc4271#section-4.3).
- A packet follows the installed next hop at each router. Inconsistent forwarding tables can create a temporary loop, also called a [microloop](https://www.rfc-editor.org/rfc/rfc5715#section-2). The game stops the probe on a repeated lookup using the same router table, with a 64-hop safety limit. Multicast recomputes joins and branches from the current unicast tables at each step. It omits multicast soft-state timers.

### Build your own

Choose **New lab**, add routers, and drag them into place. Choose **Connect**, then click two different routers. Repeat for each link. Pick the packet endpoints in the side panel. Router and link controls are also keyboard accessible. Each router advertises its loopback. R1–R3 uses 10.1.3.0/30, with the lower router ID assigned .1 and the higher ID .2.

- **All routers** replaces dynamic protocols across the lab and sets the default for new routers. Choose a router for independent protocol toggles or static routes. Each destination supports one neighbor-based static route with a configurable distance.
- **OSPF** uses a single area per router. **IS-IS** uses one level per router with matching areas at Level 1. Each direction has its own link cost. **RIP** counts hops. **EIGRP** uses matching process numbers, bottleneck bandwidth in Mbps and aggregate delay in tens of microseconds.
- **BGP** uses directly connected peers with forced next-hop-self. Assign autonomous system numbers per router. Same-AS links support internal BGP reflector client roles. External peers support inbound local preference. Weight is local to each receiving router. This model compares weight, local preference, AS path length, peer type and then neighbor ID.
- **Multicast** uses group 232.1.1.1. Pick receivers to form a source-specific tree. Joins follow the unicast route to the sender over PIM-enabled links. The stream replicates on the reverse tree. The table highlights the source lookup.

The Routing workspace supports up to 16 routers, one link per pair, automatic IPv4 addressing and loopback routes. Each protocol calculates its own routes without redistribution. Administrative distance chooses between sources. Ties use the default source order. Equal-cost interior routes are installed together, and the test flow takes the lowest neighbor ID. The map shows one flow. Select a table row for competing sources or each next hop. Changes settle instantly unless **Step by step** is active for a link failure. Sandbox edits leave mission XP unchanged.

## First round

1. Open **The scenic route**. R1 is looking up the destination 10.0.4.4 at R4. Read the two sums in the routing table. Select either row for the calculation.
2. Open **Updates** and advance through the three steps. Watch how R4's advertisement reaches R1. The table below shows the result after routing settles.
3. Back in **Forward**, change one link cost. Watch the active path, next hop and metric. The first two exercises pair the two directional costs on a link.
4. Select **Send packet** to follow a probe and its reply. **Packet trace** records the last run. The speed control cycles through 1×, 2× and 0.5×.
5. Select a cost on the OSPF map and choose **Take link down**. Inspect the first affected route, then restore the link. **Reset** restores the current mission without erasing experience points.

The **Field guide** explains each term and links to its protocol or vendor references. Use **Missions** to play any challenge. Each first clear earns 100 XP. Each first correct prediction earns 25 more.

## Curriculum

| Missions | Experiment |
| --- | --- |
| 01–03 | Open Shortest Path First (OSPF), total cost, equal-cost multipath and asymmetric routing |
| 04 | Floating static routes, administrative distance and longest prefix match |
| 05–06 | Routing Information Protocol (RIP), infinity, stale updates, split horizon and poisoned reverse |
| 07–08 | Enhanced Interior Gateway Routing Protocol (EIGRP), bandwidth, delay and feasible successors |
| 09 | Intermediate System to Intermediate System (IS-IS) adjacency levels and metrics |
| 10–11 | External Border Gateway Protocol (eBGP), Cisco weight, local preference, AS paths and loops |
| 12–13 | Internal BGP (iBGP), route reflectors, client rules and next-hop resolution |
| 14–15 | Source-specific multicast, IGMPv3 membership, PIM joins, replication and reverse path checks |

## Scope

This is a teaching simulation. All packets, addresses, outages and configuration changes exist only in the game. The server listens on IPv4 loopback. It serves a fixed list of game assets and does not collect data.

- Tables focus on the destination under study. **Alternatives** adds calculated paths and rejected routes for comparison. Turn it off to isolate installed entries. Select different routers in OSPF and IS-IS missions to compare local decisions.
- Steady-state paths use small graphs and a subset of each protocol's rules. The RIP loop mission illustrates a particular update race. ECMP test flows alternate deterministically. Some reverse paths use a preset route so you can isolate the forward policy.
- Cisco IOS-style administrative distances and weight, classic EIGRP metrics and a simplified BGP selection order are used. This game does not implement device command syntax, full protocol state machines or real-time convergence timers.
- In multicast, control traffic travels upstream. The stream travels downstream. The RPF exercise deliberately injects a packet even when the upstream route is incorrect.

## Run or rebuild on macOS

Use a recent Node.js release. The local web server has no external runtime dependencies. Run the following in zsh from the project directory to start the server.

```zsh
node server.js
```

Expect the server to print the local URL. Use Control-C in that terminal to stop a server you launched. The standalone file also works with the server stopped.

After changing the source, regenerate the portable file and run the model tests.

```zsh
npm run build
npm test
```

With Chrome installed and the local server running, exercise the browser and offline builds from a second terminal in the project directory. Browser screenshots are written to `test-results/`. Run `npm ci` first if the development dependencies are absent.

```zsh
npm run test:browser
npm run test:browser -- --offline
npm run test:sandbox
npm run test:sandbox -- --offline
npm run test:convergence
npm run test:convergence -- --offline
npm run test:protocols
npm run test:protocols -- --offline
npm run test:enterprise
npm run test:enterprise -- --offline
npm run test:live
npm run test:live -- --offline
npm run test:capture
npm run test:capture -- --offline
npm run test:follow
npm run test:follow -- --offline
```

With Wireshark’s `tshark` on your path, `npm run test:capture -- --tshark` also reads the browser downloads, checks for malformed packets and validates the filtered export. The macOS command below inspects the sample query and reply from the project directory.

```zsh
tshark -n -r examples/Busy-branch-R3-R4.pcap -Y 'dns.id == 0x0010' \
  -T fields -e frame.number -e ip.src -e ip.dst -e ip.ttl -e dns.flags.response -e dns.a
```

`follow.js` tracks message boundaries, transmissions and outcomes. `follow-view.js` renders the path and compares visible header fields. The capture buffers and PCAP writer live in `capture.js`. `wire.js` and `control-wire.js` generate the bytes and header offsets. `display-filter.js`, `capture-view.js` and `capture.css` provide filters and inspection. `test/capture.test.js` validates both sample files, field ranges, checksums and recording isolation.

The Live simulation engine is in `live.js`. The map and controls use `live-view.js`, `live.css` and the shared editor. `test/live.test.js` covers concurrent traffic, link cuts, lease and cache timers, learning, topology changes and mid-convergence reloads. `test/live.mjs` exercises the same flow through the browser.

Enterprise topology validation and switching live in `fabric.js`, event generation in `traffic.js` and the enterprise views in `campus.js` and `enterprise.css`. The editor and replay engine are shared with the routing sandbox. `test/enterprise.test.js` checks complete and broken networks including every branch link combination. `test/enterprise.mjs` checks the editor, playback, JSON round trips and viewport layouts.

The guided simulations live in `network.js`. Controls, objectives, guides and quizzes are in `protocols.js`. The lab UI uses `academy.js`, `academy.css` and the shared pixel art. `test/protocols.test.js` exercises each model and enumerates all configuration combinations. `test/protocols.mjs` plays the challenges in Chrome.

The browser tests use an isolated profile. Sandbox routing is in `topology.js`, the failure model in `convergence.js` and the editor in `sandbox.js`. Campaign logic lives in `engine.js`, `missions.js` and `lessons.js`. The interface uses `art.js`, `icons.js`, `app.js`, `index.html` and `style.css`. The bundled DM Sans font is distributed under the [SIL Open Font License](./assets/dm-sans-LICENSE.txt).
