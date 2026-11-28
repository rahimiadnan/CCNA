# Mini lab — OSPF single-area deep dive

> Generated from `data/notes/ospf.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** Build single-area OSPF on a 3-router chain, using network commands on R1/R2 and interface commands on R3. Then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `10.0.12.1/30` | R2 G0/0 | point-to-point |
| R1 | G0/1 | `192.168.1.1/24` | SW1 → PC1 | passive |
| R1 | Lo0 | `1.1.1.1/32` | — | Router ID |
| R2 | G0/0 | `10.0.12.2/30` | R1 G0/0 | point-to-point |
| R2 | G0/1 | `10.0.23.1/30` | R3 G0/0 | point-to-point |
| R2 | Lo0 | `2.2.2.2/32` | — | Router ID |
| R3 | G0/0 | `10.0.23.2/30` | R2 G0/1 | point-to-point |
| R3 | G0/1 | `192.168.3.1/24` | SW3 → PC3 | passive |
| R3 | Lo0 | `3.3.3.3/32` | — | Router ID |
| PC1 | NIC | `192.168.1.10/24` | SW1 | gateway 192.168.1.1 |
| PC3 | NIC | `192.168.3.10/24` | SW3 | gateway 192.168.3.1 |

## Tasks (no commands — work them out)

1. [ ] Cable the topology and configure every IP address in the table. Bring the interfaces up.
2. [ ] Create Loopback0 on each router.
3. [ ] On R1 and R2, enable OSPF process 1 in area 0 using `network` statements that match each interface IP exactly.
4. [ ] On R3, enable OSPF using **interface-level** commands only (no `network` statements). [VERIFY in PT]
5. [ ] Set the Router IDs manually: R1 = 1.1.1.1, R2 = 2.2.2.2, R3 = 3.3.3.3.
6. [ ] On all routers, set the reference bandwidth so that a 10 Gbps link has cost 1.
7. [ ] Make both router-to-router links use the point-to-point network type (on BOTH ends of each link).
8. [ ] Make the LAN interfaces passive. Make the loopbacks passive too (optional, good habit).
9. [ ] Verify: both adjacencies FULL, no DR/BDR on the transit links, PC1 can ping PC3.
10. [ ] Predict R1's cost to 192.168.3.0/24 before you look. Then check it in the routing table (answer: 30).

## Solution

<details><summary>R1</summary>

```text
hostname R1
interface g0/0
 ip address 10.0.12.1 255.255.255.252
 ip ospf network point-to-point
 no shutdown
interface g0/1
 ip address 192.168.1.1 255.255.255.0
 no shutdown
interface loopback0
 ip address 1.1.1.1 255.255.255.255
router ospf 1
 router-id 1.1.1.1
 auto-cost reference-bandwidth 10000
 network 10.0.12.1 0.0.0.0 area 0
 network 192.168.1.1 0.0.0.0 area 0
 network 1.1.1.1 0.0.0.0 area 0
 passive-interface g0/1
 passive-interface loopback0
```

</details>

<details><summary>R2</summary>

```text
hostname R2
interface g0/0
 ip address 10.0.12.2 255.255.255.252
 ip ospf network point-to-point
 no shutdown
interface g0/1
 ip address 10.0.23.1 255.255.255.252
 ip ospf network point-to-point
 no shutdown
interface loopback0
 ip address 2.2.2.2 255.255.255.255
router ospf 1
 router-id 2.2.2.2
 auto-cost reference-bandwidth 10000
 network 10.0.12.2 0.0.0.0 area 0
 network 10.0.23.1 0.0.0.0 area 0
 network 2.2.2.2 0.0.0.0 area 0
 passive-interface loopback0
```

</details>

<details><summary>R3</summary>

```text
hostname R3
router ospf 1
 router-id 3.3.3.3
 auto-cost reference-bandwidth 10000
 passive-interface g0/1
 passive-interface loopback0
interface g0/0
 ip address 10.0.23.2 255.255.255.252
 ip ospf network point-to-point
 ip ospf 1 area 0
 no shutdown
interface g0/1
 ip address 192.168.3.1 255.255.255.0
 ip ospf 1 area 0
 no shutdown
interface loopback0
 ip address 3.3.3.3 255.255.255.255
 ip ospf 1 area 0
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `R2# show ip ospf neighbor` | 1.1.1.1 0 FULL/ - ... 10.0.12.1 GigabitEthernet0/0 3.3.3.3 0 FULL/ - ... 10.0.23.2 GigabitEthernet0/1 | Both adjacencies are FULL. `-` (no DR/BDR) proves the point-to-point network type. |
| `R1# show ip route ospf` | O 2.2.2.2/32 [110/11] via 10.0.12.2 O 3.3.3.3/32 [110/21] via 10.0.12.2 O 10.0.23.0/30 [110/20] via 10.0.12.2 O 192.168.3.0/24 [110/30] via 10.0.12.2 | All remote networks learned. Costs prove the reference bandwidth: 10 + 10 + 10 = 30 to the R3 LAN; loopbacks are /32 with +1. |
| `R3# show ip protocols` | Router ID 3.3.3.3 ... Passive Interface(s):  GigabitEthernet0/1  Loopback0 | Manual RID took effect; LAN and loopback are passive. [VERIFY in PT] exact layout differs between IOS and PT. |
| `R1# show ip ospf interface g0/0` | ... Network Type POINT_TO_POINT, Cost: 10 ... Hello 10, Dead 40 ... | Point-to-point type and cost 10 (10000 ÷ 1000) on the transit link. |
| `PC1> ping 192.168.3.10` | Reply from 192.168.3.10 ... | End-to-end reachability through OSPF-learned routes (first ping may time out while ARP resolves). |

## Break-Fix challenge

1. **Fault:** On R2, move the R2–R3 link to area 1: remove `network 10.0.23.1 0.0.0.0 area 0` and add `network 10.0.23.1 0.0.0.0 area 1`.  
   **Symptom:** R2–R3 adjacency disappears; R1 loses 192.168.3.0/24 and 3.3.3.3. A 'mismatched area' log message may appear. [VERIFY in PT]
   <details><summary>Fix</summary>Area ID must match on both ends of a link. Put R2 G0/1 back in area 0.</details>

2. **Fault:** On R1, add `passive-interface g0/0` under `router ospf 1`.  
   **Symptom:** R1–R2 adjacency goes down (after the dead timer at most). `show ip protocols` lists G0/0 under Passive Interface(s).
   <details><summary>Fix</summary>Never make a transit link passive: `no passive-interface g0/0`.</details>

3. **Fault:** On R3 G0/0, configure `ip ospf hello-interval 5`.  
   **Symptom:** R2–R3 neighbor drops. `show ip ospf interface g0/0` on R3 shows Hello 5, Dead 20 (IOS sets Dead = 4 × Hello automatically) while R2 shows 10/40.
   <details><summary>Fix</summary>Timers must match: `no ip ospf hello-interval` on R3 (or set the same timers on both ends).</details>

4. **Fault:** On R3, set `router-id 1.1.1.1` and run `clear ip ospf process`.  
   **Symptom:** R1 and R3 now share an RID. Routes to the R1 or R3 LAN go missing or flap, and duplicate router-ID log messages may appear. [VERIFY in PT]
   <details><summary>Fix</summary>Router IDs must be unique: `router-id 3.3.3.3` on R3, then `clear ip ospf process`.</details>

