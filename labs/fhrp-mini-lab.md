# Mini lab — First Hop Redundancy (HSRP / VRRP / GLBP) deep dive

> Generated from `data/notes/fhrp.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** Give PC1 and PC2 a redundant default gateway with HSRPv2 group 1 (VIP 192.168.1.254), make R1 active with priority + preempt + uplink tracking, prove failover, then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `192.168.1.1/24` | SW1 F0/1 | HSRP group 1, priority 110, preempt |
| R1 | G0/1 | `10.0.13.1/30` | R3 G0/0 | uplink (tracked) |
| R2 | G0/0 | `192.168.1.2/24` | SW1 F0/2 | HSRP group 1, priority 100, preempt |
| R2 | G0/1 | `10.0.23.1/30` | R3 G0/1 | uplink |
| R3 | G0/0 | `10.0.13.2/30` | R1 G0/1 |  |
| R3 | G0/1 | `10.0.23.2/30` | R2 G0/1 |  |
| R3 | Lo0 | `8.8.8.8/32` | — | 'Internet' test address |
| SW1 | F0/1–F0/4 | `—` | R1, R2, PC1, PC2 | all in VLAN 1, no config needed |
| PC1 | NIC | `192.168.1.10/24` | SW1 F0/3 | gateway 192.168.1.254 |
| PC2 | NIC | `192.168.1.11/24` | SW1 F0/4 | gateway 192.168.1.254 |

## Tasks (no commands — work them out)

1. [ ] Cable the topology and configure every IP address in the table. Bring all router interfaces up.
2. [ ] Give PC1 and PC2 the default gateway 192.168.1.254 (the virtual IP, NOT a real router IP).
3. [ ] On R1 and R2, add a static default route towards R3. On R3, add routes back to 192.168.1.0/24 via BOTH R1 and R2.
4. [ ] On R1 and R2 G0/0, enable HSRP version 2, group 1, virtual IP 192.168.1.254.
5. [ ] Make R1 the active router with priority 110. Leave R2 at the default priority.
6. [ ] Enable preemption on BOTH routers.
7. [ ] On R1, track G0/1 so that the priority drops by 20 when the uplink fails. [VERIFY in PT]
8. [ ] Verify R1 is Active, R2 is Standby, and the virtual MAC is 0000.0c9f.f001. PC1 pings 8.8.8.8.
9. [ ] Failover test: start `ping -t 8.8.8.8` on PC1, then shut down R1 G0/1. Watch R2 become Active (priority 90 < 100). Count the lost pings.
10. [ ] Failback test: `no shutdown` R1 G0/1. R1's priority returns to 110 and it preempts back to Active.

## Solution

<details><summary>R1</summary>

```text
hostname R1
interface g0/1
 ip address 10.0.13.1 255.255.255.252
 no shutdown
interface g0/0
 ip address 192.168.1.1 255.255.255.0
 standby version 2
 standby 1 ip 192.168.1.254
 standby 1 priority 110
 standby 1 preempt
 standby 1 track g0/1 20
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.13.2
```

</details>

<details><summary>R2</summary>

```text
hostname R2
interface g0/1
 ip address 10.0.23.1 255.255.255.252
 no shutdown
interface g0/0
 ip address 192.168.1.2 255.255.255.0
 standby version 2
 standby 1 ip 192.168.1.254
 standby 1 preempt
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.23.2
```

</details>

<details><summary>R3</summary>

```text
hostname R3
interface g0/0
 ip address 10.0.13.2 255.255.255.252
 no shutdown
interface g0/1
 ip address 10.0.23.2 255.255.255.252
 no shutdown
interface loopback0
 ip address 8.8.8.8 255.255.255.255
ip route 192.168.1.0 255.255.255.0 10.0.13.1
ip route 192.168.1.0 255.255.255.0 10.0.23.1
```

</details>

<details><summary>PC1</summary>

```text
IP 192.168.1.10 / 255.255.255.0, gateway 192.168.1.254
```

</details>

<details><summary>PC2</summary>

```text
IP 192.168.1.11 / 255.255.255.0, gateway 192.168.1.254
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `R1# show standby brief` | Gi0/0 1 110 P Active local 192.168.1.2 192.168.1.254 | R1 is Active with priority 110 and preempt (P); R2 (192.168.1.2) is Standby; VIP correct. |
| `R2# show standby` | GigabitEthernet0/0 - Group 1 (version 2)  State is Standby  Virtual IP address is 192.168.1.254  Active virtual MAC address is 0000.0c9f.f001  Active router is 192.168.1.1, priority 110  Priority 100 (default 100) | Version 2 is used on both (MAC format 0000.0c9f.fXXX), group 1 → f001, R2 sees R1 as Active. |
| `PC1> arp -a` | 192.168.1.254  0000.0c9f.f001  dynamic | The PC's gateway resolves to the VIRTUAL MAC, not R1's real MAC — so failover needs no change on the PC. |
| `R1(config-if)# shutdown   (on G0/1)  then  R2# show standby brief` | Gi0/0 1 100 P Active local 192.168.1.1 192.168.1.254 | Tracking dropped R1 to 90; R2 (100, preempt) took over. PC1's ping -t resumes after a few lost replies. |
| `PC1> tracert 8.8.8.8` | 1 192.168.1.2 ... 2 8.8.8.8 ...  (while R2 is Active) | The first hop shown is the REAL IP of the router that is currently active, not the VIP. [VERIFY in PT] |

## Break-Fix challenge

1. **Fault:** On R2, change the group: `no standby 1 ip 192.168.1.254` then `standby 2 ip 192.168.1.254` (and `standby 2 preempt`).  
   **Symptom:** BOTH routers show Active for their own group (R1 group 1, R2 group 2) with the same VIP. Duplicate-address log messages may appear. [VERIFY in PT]
   <details><summary>Fix</summary>Group numbers must match on all routers in the same HSRP group. Put R2 back in group 1.</details>

2. **Fault:** On R2, remove `standby version 2` (back to version 1).  
   **Symptom:** R1 and R2 cannot hear each other (v1 uses 224.0.0.2, v2 uses 224.0.0.102). Both become Active; virtual MACs differ (0000.0c07.ac01 vs 0000.0c9f.f001).
   <details><summary>Fix</summary>Use the same HSRP version on both routers: `standby version 2` on R2.</details>

3. **Fault:** On R1, remove `standby 1 preempt`. Then shut and re-enable R1 G0/0 (or reload R1).  
   **Symptom:** R2 becomes Active while R1 is down and STAYS Active after R1 returns with priority 110. `show standby brief` on R1 has no P and shows State Standby.
   <details><summary>Fix</summary>Without preempt a higher priority does not take back the role. Add `standby 1 preempt` on R1.</details>

4. **Fault:** On R2, set the wrong VIP: `standby 1 ip 192.168.1.253`.  
   **Symptom:** R2 logs a VIP mismatch / learns the VIP from R1 hellos, or behaves inconsistently; PCs using .254 may lose the gateway if R2 becomes Active. [VERIFY]
   <details><summary>Fix</summary>The virtual IP must be identical on all group members: `standby 1 ip 192.168.1.254` on R2.</details>

