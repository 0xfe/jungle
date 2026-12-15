# Wildlife clearance

Run `npm run test:focus -- tests/collisions.test.ts` for geometry, motor, contact and replay checks in Node. No atlas is required. The [waterline study](CONTACTS.md) also checks the first hoof impact in a streamed world.

## How movement works

- Each tick, the existing `AgentSystem` spatial grid snapshots position, size and altitude. A movement probe visits a local area sized for the largest neighboring body plus twice the proposed travel. It does not depend on update order or add checkpoint state.
- [Body radii](../src/jungle/collisions.ts) use adult tile units scaled by the animal. For two moving bodies, each can close at most half the gap along their original line of centers. This keeps their entire linear steps separated even for simultaneous head-on moves. Already overlapping bodies can separate. Birds can pass above ground animals.
- A deer turns toward the nearer tangent around another animal, respecting its normal turn rate. A family allows head contact and keeps space between torsos. A deliberate bank visit uses the original approach and retreat path. Clearance runs before hoof events.
- The world sweeps against the local trunk grid, landed hulls, expanded pagoda bounds and mountain footprints. The terminal lava pool remains accessible. Ground and swimming movement sample the center and eight rim points at intervals of at most 0.04 tiles. A previously unsupported rim can withdraw from a shoreline.
- A rejected move stops the motor. Ground species use their normal rest and route-selection timers. Airborne travelers retry their approach. A toucan aborts a blocked touchdown before it can produce an impact.

## Reproduce the head-on case

Set two unrelated adult deer to size and pace 1, seed 1, running from x = −4 ± 0.45 and y = 0 toward x = −4 ∓ 1. Use dry land, a 10-second travel timer and a 30-second perception timer. Over the first 60 ticks at 60 Hz, the minimum center separation changed from 0.01176 to 0.47530 tiles. The regression also checks that both continue past the encounter and replay identically after a save with reversed update order.

## Limits

This is local avoidance. Footprints approximate bodies, and the shoreline check samples a field. Wings, tails and overlapping silhouettes in the isometric projection can still cross. Grip-bound climbs, pendulum swings, fixed dives, circling raptors, garden residents and spacecraft use their own controllers. Existing saves and generated populations keep their starting positions.
