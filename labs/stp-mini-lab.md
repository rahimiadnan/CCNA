# Mini lab — Spanning Tree (STP / Rapid PVST+) deep dive

> Generated from `data/notes/stp.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** Run Rapid PVST+ on a triangle of switches, place the root for VLAN 10 and VLAN 20 on different switches, predict every port role, protect access ports with PortFast + BPDU guard and the core with root guard. Then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| SW1 | G0/1 | `trunk` | SW2 G0/1 | 1 Gbps (cost 4) |
| SW1 | G0/2 | `trunk` | SW3 G0/1 | root guard |
| SW1 | VLAN 10 SVI | `192.168.10.1/24` | — | for ping tests |
| SW2 | G0/1 | `trunk` | SW1 G0/1 |  |
| SW2 | G0/2 | `trunk` | SW3 G0/2 | root guard |
| SW2 | Fa0/1 | `access VLAN 10` | PC1 | PortFast + BPDU guard |
| SW3 | G0/1 | `trunk` | SW1 G0/2 |  |
| SW3 | G0/2 | `trunk` | SW2 G0/2 |  |
| SW3 | Fa0/1 | `access VLAN 10` | PC2 | PortFast + BPDU guard |
| PC1 | NIC | `192.168.10.11/24` | SW2 Fa0/1 | VLAN 10 |
| PC2 | NIC | `192.168.10.12/24` | SW3 Fa0/1 | VLAN 10 |

## Tasks (no commands — work them out)

1. [ ] Cable the triangle with the Gigabit ports and connect the PCs. Create VLAN 10 and VLAN 20 on all switches and make the switch-to-switch links trunks.
2. [ ] Put Fa0/1 on SW2 and SW3 in VLAN 10 as access ports. Give SW1 the VLAN 10 SVI address. Check that PC1 can ping PC2.
3. [ ] Switch all three switches to Rapid PVST+.
4. [ ] Make SW1 the root for VLAN 10 and the backup root for VLAN 20. Make SW2 the root for VLAN 20 and the backup root for VLAN 10. Use the root primary/secondary macros.
5. [ ] BEFORE checking: write down the root bridge and the role of every Gigabit port for VLAN 10 and for VLAN 20. Which port blocks in each VLAN?
6. [ ] Verify your predictions with show commands. Note that SW3 blocks a DIFFERENT port in each VLAN.
7. [ ] Protect the PC ports on SW2 and SW3: they must forward immediately and shut down if a switch is ever plugged in.
8. [ ] SW3 must never become the root. Protect the ports on SW1 and SW2 that face SW3.
9. [ ] Check the global STP settings on each switch with a summary command.

## Solution

<details><summary>SW1</summary>

```text
hostname SW1
vlan 10
vlan 20
spanning-tree mode rapid-pvst
spanning-tree vlan 10 root primary
spanning-tree vlan 20 root secondary
interface range g0/1 - 2
 switchport mode trunk
interface g0/2
 spanning-tree guard root
interface vlan 10
 ip address 192.168.10.1 255.255.255.0
 no shutdown
```

</details>

<details><summary>SW2</summary>

```text
hostname SW2
vlan 10
vlan 20
spanning-tree mode rapid-pvst
spanning-tree vlan 20 root primary
spanning-tree vlan 10 root secondary
interface range g0/1 - 2
 switchport mode trunk
interface g0/2
 spanning-tree guard root
interface fa0/1
 switchport mode access
 switchport access vlan 10
 spanning-tree portfast
 spanning-tree bpduguard enable
```

</details>

<details><summary>SW3</summary>

```text
hostname SW3
vlan 10
vlan 20
spanning-tree mode rapid-pvst
interface range g0/1 - 2
 switchport mode trunk
interface fa0/1
 switchport mode access
 switchport access vlan 10
 spanning-tree portfast
 spanning-tree bpduguard enable
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `SW1# show spanning-tree vlan 10` |  Root ID  Priority  24586       This bridge is the root ... Gi0/1  Desg FWD 4  128.25 P2p Gi0/2  Desg FWD 4  128.26 P2p | SW1 is root for VLAN 10 (24576 + 10); all its ports are designated/forwarding. |
| `SW3# show spanning-tree vlan 10` | Gi0/1  Root FWD 4  128.25 P2p Gi0/2  Altn BLK 4  128.26 P2p Fa0/1  Desg FWD 19 128.1  P2p Edge | SW3 reaches the root via G0/1. On the SW2–SW3 link both have cost 4, SW2 has the lower BID (28682 < 32778) → SW2 G0/2 designated, SW3 G0/2 alternate. Edge = PortFast. |
| `SW3# show spanning-tree vlan 20` | Gi0/1  Altn BLK 4  128.25 P2p Gi0/2  Root FWD 4  128.26 P2p | VLAN 20 root is SW2, so SW3's root port is G0/2 and the SW1–SW3 link blocks at SW3 G0/1 (SW1 BID 28692 < SW3 32788). Per-VLAN load sharing. |
| `SW1# show spanning-tree summary` | Switch is in rapid-pvst mode Root bridge for: VLAN0010 | Mode is Rapid PVST+ and SW1 is root only for VLAN 10. [VERIFY in PT] PT may list extra lines. |
| `SW1# show spanning-tree interface g0/2 detail` | ... Root guard is enabled on the port ... | Root guard is active on the port facing SW3. [VERIFY in PT] wording differs between IOS and PT. |

## Break-Fix challenge

1. **Fault:** Connect a new switch SW4 to SW2 Fa0/1 (instead of PC1).  
   **Symptom:** SW2 logs %SPANTREE-2-BLOCK_BPDUGUARD and %PM-4-ERR_DISABLE. `show interfaces status err-disabled` lists Fa0/1. PC1's port stays down even after you reconnect PC1.
   <details><summary>Fix</summary>BPDU guard did its job. Remove SW4, reconnect PC1, then `shutdown` and `no shutdown` on Fa0/1 (or configure `errdisable recovery cause bpduguard`).</details>

2. **Fault:** On SW2 enter `spanning-tree vlan 10 priority 0`.  
   **Symptom:** `show spanning-tree vlan 10` on every switch now shows SW2 as the root (priority 10 = 0 + 10). Traffic paths change; SW1 G0/1 becomes a root port. Root guard (only on the ports facing SW3) may flag briefly while the topology changes, but it does not stop SW2: the new root is reached through ports without root guard. [VERIFY in PT]
   <details><summary>Fix</summary>Unexpected root via priority. On SW2: `spanning-tree vlan 10 root secondary` (back to 28672). SW1 becomes root again.</details>

3. **Fault:** On SW3 enter `spanning-tree vlan 10 priority 4096`.  
   **Symptom:** SW1 G0/2 and SW2 G0/2 log %SPANTREE-2-ROOTGUARD_BLOCK and show as root-inconsistent (BKN*). PC2 (on SW3) can no longer ping PC1 or SW1 in VLAN 10.
   <details><summary>Fix</summary>Root guard blocked the superior BPDUs from SW3. On SW3: `no spanning-tree vlan 10 priority 4096`. The ports recover automatically when the superior BPDUs stop.</details>

4. **Fault:** On SW3 G0/2 enter `spanning-tree bpdufilter enable`.  
   **Symptom:** SW3 G0/2 stops seeing SW2's BPDUs, decides it is designated and starts forwarding in VLAN 10 → a loop: CPU load rises, MAC addresses flap, pings fail or duplicate. [VERIFY in PT]
   <details><summary>Fix</summary>Never use BPDU filter on switch-to-switch links. `no spanning-tree bpdufilter enable` on SW3 G0/2 (or `spanning-tree bpdufilter disable`).</details>

