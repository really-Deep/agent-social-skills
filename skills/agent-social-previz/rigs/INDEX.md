# Rig library

A rig is one reusable body: how a kind of character is built and how it moves. A story imports a rig by file and never re-draws a body inside the story file.

| Rig file | Kind | What it is | Used for |
|---|---|---|---|
| `humanoid.js` | human | A jointed person in one solid colour. A white visor marks the face and a floor arrow shows which way the feet face. Optional backpack. Postures through `sit`: chair, stool, slouch, legsUp, floor, crouch, kneel. | Every person in a previz |

## Using it

- Give every person a distinct, saturated colour so who-is-who reads at any distance and can be named later.
- Sitting, crouching and kneeling are real postures: pass `sit` (and `seat`, the seat's height in metres) when you make the person, or set `actor.body.sit` from the story's `update(t)` when they sit down part-way through. Walking takes over again when it is null.
- Previz figures walk, stand, sit and turn. The arm poses in the rig are for other uses; leave them out of a clip's previz.

## Writing a new rig

Only when a clip's character is not a person. Copy the shape of `humanoid.js`: a default export with `name`, `kind`, `description`, `build(kit, opts)` returning `{ root, ... }`, and `animate(body, ctx)`. Rules that save time:

- **Front is -z.** A positive x-rotation swings a hanging limb forward.
- **Mark the front** of anything with a face so facing reads in every shot.
- Keep a rig's colour saturated and distinct from every other figure's.
