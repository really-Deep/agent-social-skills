# Story file reference

A story file is one ES module, `story.js`, whose default export is `function (kit) { ...; return spec; }`. Build the place and the people with the kit, write where each person is and when, return the spec. `examples/cafe-chat/story.js` is a complete worked example; copy its structure.

## World conventions

- Metres. y is up. Front is -z. Write the direction of travel and each place's bounds in the file header.
- Draw each place as a rectangle on paper first (x and z ranges, floor height). The clip's pictures decide the layout: which wall the door is on, where the counter is, what sits at the far end. Read the picture before placing anything.
- A previz for one clip has exactly one take, from 0 to the clip's length in seconds.

## The kit

| Piece | Use |
|---|---|
| `slab(x0,x1,y0,y1,z0,z1,mat,{cast})` | A box by min and max corners: walls, floors, counters, pillars. |
| `box(w,h,d,mat,x,y,z,{parent})` | A box by size and centre: chairs, tables, props. |
| `plane(w,h,mat,x,y,z,ry)` | A flat sheet facing +z: signs, window views, posters. |
| `glowSign(text,w,h,bg,fg,emissive,x,y,z,ry)` | Lit signage. |
| `tower(x0,x1,z0,z1,h,tint?)` | A glass block with lit windows, for a skyline. |
| `car(x,z,rot,color,{doorOpen})` | A parked car with closed, tinted glass. |
| `tree`, `streetlight`, `signalMast`, `crosswalk` | Street dressing. |
| `interiorLight(color,intensity,dist,x,y,z)` | A light that shines only while the camera is indoors (`isInside`). |
| `hingedDoor({x,y,z,width,axis,dir,keys,openAngle,mat})` | A door; `keys` = [[t, 0..1 open]]. |
| `stairwell({x0,z0,length,width,floorH,floors,doorFloors})` | A switchback stair; returns `{route, sFloor(n), top}`. |
| `actor(rig, opts)` | A person built from a rig in `rigs/`. opts: `key`, `name`, `color`, `tag`, `height`, `sit`, `seat`, `label:false`. |
| `Route(points).drive(track,t0,t1,{lag,side,steps})` | Walk a path of `[x,y,z]` points between two times; `lag` and `side` stagger a follower. |
| `M.*` | Shared materials: asphalt, concrete, wallPale, floorPolished, glass, metal, door and more. For anything else use `new THREE.MeshStandardMaterial({ color })`. |
| `windowTexture`, `skylineTexture`, `labelTexture`, `canvasTex`, `hash`, `V`, `THREE` | Textures and helpers. |

## People: behaviour lists (all times in seconds)

- `a.track.add(t,x,y,z)`: positions over time, linear between keys. Repeat a key to hold still. y is the floor under the feet, even when seated.
- `a.faces.push([t0,t1,target])`: look at a point `[x,z]` or at another person's key. With `turnTime` set, the turn is eased.
- `a.visible = [[t0,t1]]`: on stage only then.
- Sitting, crouching and kneeling: pass `sit: 'chair' | 'stool' | 'slouch' | 'legsUp' | 'floor' | 'crouch' | 'kneel'` (and `seat`, the seat height in metres) when the person is made, or set `a.body.sit` from `update(t)` the moment they sit. Set it back to `null` and they walk again. Put a real chair, stool or bench under every seated person.

Figures walk, stand, sit and turn. A person who is speaking gets `a.poses.push([t0, t1, 'talk'])` for each line (and `'point'` where the story has them point); the first matching stretch wins, so push points first. Leave everyone else's poses empty: stray gestures get copied literally by whatever follows the previz.

## The spec you return

```
{ title, slug, duration,                 // duration = the clip's exact length in seconds
  meta, sky:[4 colours], fog:{outside,inside}, light:{hemiSky,hemiGround,hemi,sunColor,sun},
  turnTime: 0.8,                         // seconds every turn takes; always set it
  takes:[{no:1, t0:0, t1:duration, title, place, beat}],
  camera:[{t, pos, look, mm}, ...],      // the one continuous camera path
  shots:[{id,name,t0,t1,shake,a,b}],     // labels for stretches of time only
  cues:[{t0,t1,kind:'line'|'sfx',who?,text}],   // dialogue and sounds, shown on the page
  places:[], legendExtra:[], isInside:(p)=>bool,
  clicks:[], beat:{until:0,period:1}, sfx:[],
  update(t) }                            // anything that changes with time: doors, sitting down
```

`camera` and `shots` are explained below. Camera `pos` and `look` are a point `[x,y,z]` or `{a:'actorKey', o:[dx,dy,dz]}` (an offset from a person, in world axes). `mm` is the lens; 24 to 35 reads naturally, and a vertical (9:16) film needs a wider lens, about 20 to 26, to show the same room.

`light` sets daylight (the default is dusk). `isInside(p)` tells the engine whether a camera position is indoors, which switches the lighting.

## The camera: one path, no cuts, ever

- Write `camera` as moments `{t, pos, look, mm}` in time order. The camera travels between them, easing in and out, turning as a pan and tilt. Two moments in a row with the same `pos` and `look` hold still.
- `shots` only name stretches of time (the page's slate and timeline). Their `a` and `b` are not used for the picture. Put the same view in `a` and `b`.
- When the clip has a previous clip, the first moment is exactly the previous clip's last camera: same position, same direction, same lens. Hold it for a beat (about 0.6 s) before moving.
- A 30-second clip gets about four or five positions. Slow moves: a push of about half a metre a second, a walk followed at walking pace. Change distance and height; never spin, never swing half a circle in a second, never rush.
- Reach a speaker by moving toward them, never by cutting.
- Keep every stretch of the path clear of walls, furniture and people: add a moment where it has to bend.
- Everything the clip says should happen, happens where the pictures put it. The camera follows the people; never move a person to suit the camera.
