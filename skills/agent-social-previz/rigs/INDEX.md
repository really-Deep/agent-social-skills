# Rig library

A rig is one reusable body: how a kind of character is built and how it moves. A story imports a rig by file and never re-draws a body inside the story file.

For a clip's previz, **every person is a plain post**, not a body. The post is in `SKILL.md` step 2; save it as `rigs/post.js` in your working folder.

| Rig file | Kind | What it is | Used for |
|---|---|---|---|
| `post.js` (from `SKILL.md`) | human | One upright post in one bright colour, with a white arrow for the way the person faces. Cut short when sitting, lying down when lying. | Every person in a clip's previz |
| `humanoid.js` | human | A jointed figure in one solid colour. | Not for a clip's previz. It is kept for the worked example and other uses. |

## Using it

- Give every person a colour of their own from this list, never the colour of their clothes, so who-is-who reads at any distance: orange, blue, pink, green, yellow, purple, red, cyan, brown. Passers-by share grey.
- A post has no arms, legs or poses. Its height, place, arrow and speed are all it says.

## Writing a new rig

Only for a thing that a post or a plain box cannot stand for. An animal is a lying post as long as the animal, arrow at the head; a vehicle is a box on wheels. Otherwise copy the shape of the post: a default export with `name`, `kind`, `description`, `build(kit, opts)` returning `{ root, ... }`, and `animate(body, ctx)`. Rules that save time:

- **Front is -z.** Point the arrow that way.
- **Mark the front** of anything with a face so facing reads in every shot.
- Keep a rig's colour saturated and distinct from every other figure's.
