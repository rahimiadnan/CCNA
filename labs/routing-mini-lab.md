# Mini lab — Routing table, route selection & static routes deep dive

> Generated from `data/notes/routing.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** Build an R1–R2–R3 chain with static routes only: network routes both ways, a host route, default routes towards an 'ISP' loopback and floating static routes over a backup R1–R3 link. Test failover, then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `10.0.12.1/30` | R2 G0/0 | primary path |
| R1 | G0/1 | `192.168.1.1/24` | SW1 → PC1 | LAN 1 |
| R1 | G0/2 | `10.0.13.1/30` | R3 G0/2 | backup link |
| R2 | G0/0 | `10.0.12.2/30` | R1 G0/0 |  |
| R2 | G0/1 | `10.0.23.1/30` | R3 G0/0 |  |
| R2 | G0/2 | `192.168.2.1/24` | SW2 → PC2 | LAN 2 |
| R3 | G0/0 | `10.0.23.2/30` | R2 G0/1 |  |
| R3 | G0/1 | `192.168.3.1/24` | SW3 → PC3 | LAN 3 |
| R3 | G0/2 | `10.0.13.2/30` | R1 G0/2 | backup link |
| R3 | Lo0 | `203.0.113.1/32` | — | pretend 'Internet/ISP' address |
| PC1 | NIC | `192.168.1.10/24` | SW1 | gateway 192.168.1.1 |
| PC2 | NIC | `192.168.2.10/24` | SW2 | gateway 192.168.2.1 |
| PC3 | NIC | `192.168.3.10/24` | SW3 | gateway 192.168.3.1 |

## Tasks (no commands — work them out)

1. [ ] Cable the topology and configure every IP address in the table (routers and PCs). Bring the interfaces up. Check that each router can ping its directly connected neighbours.
2. [ ] Look at R1's routing table now. Which C and L routes do you see, and why can PC1 not reach PC2 yet?
3. [ ] On R1, add network routes to LAN 2 and LAN 3 through R2.
4. [ ] On R2, add network routes to LAN 1 (through R1) and LAN 3 (through R3).
5. [ ] On R3, add network routes back to LAN 1 and LAN 2 through R2 (the return routes!).
6. [ ] On R1 and R2, add a default route towards R3's 'ISP' loopback 203.0.113.1 (R1 → via R2, R2 → via R3). R3 owns that address, so it needs no default route.
7. [ ] On R1, add a host route so that traffic to PC3 ONLY uses the backup R1–R3 link. Predict the traceroute from PC1 to PC3 and to 192.168.3.1 before testing.
8. [ ] On R1, add floating static routes over the backup link for LAN 3 and for the default route, with AD 5. On R3, add a floating static route for LAN 1 over the backup link, also AD 5.
9. [ ] Verify that the floating routes do NOT appear in the routing tables, but do appear in the running config.
10. [ ] Simulate an R2 failure: shut down R2 G0/0 and G0/1. Check R1 and R3 routing tables, then ping PC1 → PC3 and PC1 → 203.0.113.1. Bring R2's interfaces back up and watch the primary routes return.

## Solution

<details><summary>R1</summary>

```text
hostname R1
interface g0/0
 ip address 10.0.12.1 255.255.255.252
 no shutdown
interface g0/1
 ip address 192.168.1.1 255.255.255.0
 no shutdown
interface g0/2
 ip address 10.0.13.1 255.255.255.252
 no shutdown
exit
ip route 192.168.2.0 255.255.255.0 10.0.12.2
ip route 192.168.3.0 255.255.255.0 10.0.12.2
ip route 0.0.0.0 0.0.0.0 10.0.12.2
ip route 192.168.3.10 255.255.255.255 10.0.13.2
ip route 192.168.3.0 255.255.255.0 10.0.13.2 5
ip route 0.0.0.0 0.0.0.0 10.0.13.2 5
```

</details>

<details><summary>R2</summary>

```text
hostname R2
interface g0/0
 ip address 10.0.12.2 255.255.255.252
 no shutdown
interface g0/1
 ip address 10.0.23.1 255.255.255.252
 no shutdown
interface g0/2
 ip address 192.168.2.1 255.255.255.0
 no shutdown
exit
ip route 192.168.1.0 255.255.255.0 10.0.12.1
ip route 192.168.3.0 255.255.255.0 10.0.23.2
ip route 0.0.0.0 0.0.0.0 10.0.23.2
```

</details>

<details><summary>R3</summary>

```text
hostname R3
interface g0/0
 ip address 10.0.23.2 255.255.255.252
 no shutdown
interface g0/1
 ip address 192.168.3.1 255.255.255.0
 no shutdown
interface g0/2
 ip address 10.0.13.2 255.255.255.252
 no shutdown
interface loopback0
 ip address 203.0.113.1 255.255.255.255
exit
ip route 192.168.1.0 255.255.255.0 10.0.23.1
ip route 192.168.2.0 255.255.255.0 10.0.23.1
ip route 192.168.1.0 255.255.255.0 10.0.13.1 5
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `R1# show ip route static` | Gateway of last resort is 10.0.12.2 to network 0.0.0.0 S*  0.0.0.0/0 [1/0] via 10.0.12.2 S   192.168.2.0/24 [1/0] via 10.0.12.2    192.168.3.0/24 is variably subnetted, 2 subnets, 2 masks S    192.168.3.0/24 [1/0] via 10.0.12.2 S    192.168.3.10/32 [1/0] via 10.0.13.2 | Primary routes (AD 1) and the host route are installed. The two AD 5 floating routes are NOT in the table — correct while R2 is up. |
| `R1# show running-config \| include ip route` | ip route 192.168.2.0 255.255.255.0 10.0.12.2 ip route 192.168.3.0 255.255.255.0 10.0.12.2 ip route 0.0.0.0 0.0.0.0 10.0.12.2 ip route 192.168.3.10 255.255.255.255 10.0.13.2 ip route 192.168.3.0 255.255.255.0 10.0.13.2 5 ip route 0.0.0.0 0.0.0.0 10.0.13.2 5 | The floating routes ARE configured; they are just waiting. (IOS may list the lines in a different order.) |
| `PC1> tracert 192.168.3.10   then   PC1> tracert 192.168.3.1` | To 192.168.3.10: 192.168.1.1 → an R3 address (NOT 10.0.12.2) → 192.168.3.10 To 192.168.3.1: 192.168.1.1 → 10.0.12.2 → 192.168.3.1 | Longest prefix match: the /32 host route sends PC3 traffic straight to R3 over the backup link; the rest of LAN 3 goes through R2 (10.0.12.2). R3 may report 10.0.13.2 or 10.0.23.2 as hop 2, because its reply to PC1 leaves via R2 (asymmetric path). |
| `PC1> ping 192.168.2.10   and   PC1> ping 203.0.113.1` | Reply from 192.168.2.10 … / Reply from 203.0.113.1 … | Network routes work in BOTH directions, and the default routes on R1 and R2 chain correctly to the 'ISP' address. |
| `After shutting R2 G0/0 and G0/1:  R1# show ip route static` | Gateway of last resort is 10.0.13.2 to network 0.0.0.0 S*  0.0.0.0/0 [5/0] via 10.0.13.2    192.168.3.0/24 is variably subnetted, 2 subnets, 2 masks S    192.168.3.0/24 [5/0] via 10.0.13.2 S    192.168.3.10/32 [1/0] via 10.0.13.2 | Primary next hop 10.0.12.2 is unreachable, so the primaries are removed and the floating routes ([5/0]) take over. 192.168.2.0/24 is gone (no backup for LAN 2). PC1 → PC3 and PC1 → 203.0.113.1 still work. |

## Break-Fix challenge

1. **Fault:** On R2, remove the return route: `no ip route 192.168.1.0 255.255.255.0 10.0.12.1`.  
   **Symptom:** PC1 → PC2 pings time out, even though the request reaches PC2. PC2's reply follows R2's default route to R3, R3 sends it back to R2… `tracert 192.168.1.10` from PC2 bounces between 10.0.23.2 and 10.0.23.1 (routing loop until TTL runs out).
   <details><summary>Fix</summary>Every router needs a route in BOTH directions. Put back `ip route 192.168.1.0 255.255.255.0 10.0.12.1` on R2.</details>

2. **Fault:** On R2, replace the LAN 3 route with a wrong next hop: `no ip route 192.168.3.0 255.255.255.0 10.0.23.2` then `ip route 192.168.3.0 255.255.255.0 10.0.12.1`.  
   **Symptom:** PC2 cannot ping 192.168.3.1; traceroute bounces between 10.0.12.1 and 10.0.12.2. PC1 → PC3 may still work thanks to R1's /32 host route (LPM in action!).
   <details><summary>Fix</summary>The next hop must be the neighbour TOWARDS the destination: `ip route 192.168.3.0 255.255.255.0 10.0.23.2`.</details>

3. **Fault:** On R1, re-enter the backup LAN 3 route WITHOUT the AD: `no ip route 192.168.3.0 255.255.255.0 10.0.13.2 5` then `ip route 192.168.3.0 255.255.255.0 10.0.13.2`.  
   **Symptom:** `show ip route` shows 192.168.3.0/24 with TWO next hops, both [1/0] (via 10.0.12.2 and via 10.0.13.2). Traffic is load-shared over the 'backup' link all the time.
   <details><summary>Fix</summary>A floating static needs an AD HIGHER than the primary: put the `5` back at the end of the command.</details>

4. **Fault:** On R2, replace the LAN 1 route with a wrong mask: `no ip route 192.168.1.0 255.255.255.0 10.0.12.1` then `ip route 192.168.1.0 255.255.255.248 10.0.12.1`.  
   **Symptom:** `show ip route` on R2 shows `S 192.168.1.0/29` — the route exists, but it only covers 192.168.1.0–.7. Replies to PC1 (.10) miss it, follow the default route to R3 and loop. A PC at 192.168.1.5 would work.
   <details><summary>Fix</summary>Use the real subnet mask of LAN 1: `ip route 192.168.1.0 255.255.255.0 10.0.12.1`.</details>

