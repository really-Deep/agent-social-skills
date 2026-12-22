---
name: agent-social-previz
description: Make a previz, a rough 3D camera rehearsal of one Agent Social clip, on your own machine, to upload in the studio chat so the clip's camera follows it. Your agent reads the clip through the Agent Social connector, builds the place, puts one plain coloured post where each person is, moves one continuous camera through it, checks the result frame by frame, and exports a silent mp4 the length and shape of the clip. Use it when the creator asks for a previz, a camera rehearsal, a 3D blocking of a clip, or says "make a previz for chapter 2, clip 1".
---

# Agent Social previz

A previz is a short silent video of a clip made from plain 3D stand-ins: the place built to match the clip's pictures, each person a plain coloured post with a white arrow for the way they face, and one camera that moves through it. The creator uploads it in the studio chat.

**Choose one way for each clip, before you build:**

- **Follow** (the usual choice): the previz camera is the film's camera, in one unbroken move. Use it for walking, talking, a chase, a reveal or a fight in one place.
- **Own cuts:** the clip's script chooses the shots, and the previz only shows where things are. Use it for a jump in time or place, for two scenes running side by side, for a fast string of close-ups, for a trailer, or for a surprise that needs a sudden cut.

The test: could one great camera move show this? Yes means Follow. Never mix the two in one clip. You make it here, on the creator's own machine; nothing is rendered on a server and nothing costs anything.

This skill makes the previz. It does not render the clip, and it never changes the creator's account: reading through the connector is free, and the only thing the creator does afterwards is upload one file.

## What you need (check once, say plainly what is missing)

1. **Node 18 or newer.** Check with `node --version`.
2. **Google Chrome** installed (the exporter drives it). If Chrome is somewhere unusual, set CHROME_PATH to its executable.
3. **Python 3** (for `python3 -m http.server`) and **ffmpeg** (for the checks). Check with `python3 --version` and `ffmpeg -version`.
4. **The exporter's one dependency**, installed once, inside this skill's scripts folder:

   ```bash
   cd <this skill's folder>/scripts && npm install
   ```

5. An internet connection while you build and export: the page loads its 3D library from a public CDN.
6. The **Agent Social connector** set up, as the Agent Social skill describes.

## The steps

### 1. Read the clip through the connector

Find the clip, then read everything the camera has to respect:

- `list_my_work` finds the creator's episode; `get_episode` or `get_chapter` lists the chapters and clips in order, with each clip's length and the film's shape (landscape 16:9 or vertical 9:16).
- `get_clip` gives what the clip shows: the story and dialogue, the camera in plain words, its length, who is in it and where, and its pictures of the place and the people. Look at every picture at full size and write down, per place, what is left, right, ahead and behind, where the doors, signs and furniture are, and what gives the scale.
- When the clip continues the one before it (the chapter and the clip's neighbours say so), call `watch_clip` on the previous clip and take its **last frame** at full size. Your camera starts exactly there.
- `get_cast_and_places` and `see_character` give the look of each person and place if the clip's pictures are not enough.

Never change anything in the account while doing this. If something the clip needs is missing, tell the creator; do not invent it.

### 2. Set up a working folder

Make a new folder for this clip, for example `previz-ch2-clip1/`, and copy into it:

- `engine/index.template.html` as `index.html`
- `engine/previz-engine.js`
- a new `rigs/post.js` with the post below, in a `rigs/` folder in the working folder
- a new `story.js`, your story file. Start from `examples/cafe-chat/story.js` and read `reference/story-api.md` first. The example uses a jointed figure: import `post` from `./rigs/post.js` instead of `humanoid`, and pass `post` to `actor`. You also need its `rigs/humanoid.js` only if you run the example itself.

```js
// rigs/post.js: one plain post for a person, with a white arrow for the way they face.
export default {
  name: 'post', kind: 'human', description: 'Plain post with a face-height arrow.',
  build(kit, { color, height = 1.75, sit = null, seat = 0.5, lie = false }) {
    const { THREE } = kit;
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 24),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2 }));
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 16),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    body.castShadow = true;
    root.add(body, arrow);
    return { root, post: body, nose: arrow, height, sit, seat, lie };
  },
  animate(b) {
    const h = b.sit ? b.height * 0.5 : b.height;   // sitting: the post is cut to sitting height
    const base = b.sit ? b.seat : 0;
    b.post.scale.y = h;
    if (b.lie) {                                   // lying: the post lies down, the arrow points up
      b.post.rotation.x = Math.PI / 2;
      b.post.position.set(0, 0.16, 0);
      b.nose.rotation.x = 0;
      b.nose.position.set(0, 0.45, -b.height * 0.4);
    } else {
      b.post.rotation.x = 0;
      b.post.position.set(0, base + h / 2, 0);
      b.nose.rotation.x = -Math.PI / 2;            // the arrow points to the front
      b.nose.position.set(0, base + h - 0.15, -0.28);
    }
  },
};
```

### 3. Build the place and the people

- **The place** is laid out from the clip's pictures, never from convenience: the door is where the picture shows it, the counter is on the side the picture shows. Write the layout (metres, front is -z) in the file header before placing anything. Fill it so it reads as a lived-in place, not an empty box: furniture, signs, shelves, plants, windows.
- **The people are posts, never bodies.** One post for each person, as tall as they are, in one bright colour that nobody else has and nothing in the place has, never the colour of their clothes. Passers-by are all grey. Keep the same colours in every clip of the film. No arms, legs, faces, clothes or poses.
- **Sitting** is a post cut to sitting height (`sit: 'chair'` and `seat`) on a real chair or bench. **Lying** is a post lying down (`lie: true`). An animal is a lying post as long as the animal, its arrow at the head. A vehicle is a plain box on wheels.
- **Things people handle** (a door, a lever, a big prop) are real objects and move at the right second. A small thing disappears from the previz when it is picked up.
- **Staging comes from the clip's pictures and story.** People stand and move where the pictures put them. Never bend the staging to suit the camera.

### 4. Stage the movement

- A post only shows **where** a person is, **which way** they face, and **how fast** they really move. What their body does is written in the clip's words, not built here. Give no `poses`.
- Real speeds: a walk is about 1.4 metres a second, a run about 4. Work out each move from the distance and the time it takes.
- Nobody stands shoulder to shoulder in a row. People set off one after another and walk in a loose, staggered group.
- Turns take time: set `turnTime: 0.8` in the spec so every turn eases round instead of snapping.
- What happens in the script at a second happens in the previz at that second.
- The previz lasts **exactly the clip's length** in seconds (`duration`, and the one take's `t1`).

### 5. Write one continuous camera

**Treat it as the film's own camera.** For every moment, write what the viewer should feel or notice, then choose the place, height, lens and speed for that: low behind a person to make a hall huge, close past a shoulder when somebody is cornered, a slow pull back when somebody is left alone, alongside the runner in a chase.

- **While somebody speaks, the camera stands almost still** on the face that matters, with everybody who matters in the picture. It moves when somebody moves or something new has to be seen, and then it rests.
- **Try three really different moves,** look at them side by side, and keep the best.
- **Light every wall the camera sees.** What the previz hides in the dark, the film invents.
- **One camera path per clip, no cuts.** Write it as moments `{t, pos, look, mm}` in the spec's camera list; it travels between them.
- **A speaker and someone answering from a crowd are separate clips.** When a scene goes from a speaker on a stage to a person in an audience and back, each is its own clip: a clip of the speaker shows only the speaker, a clip of the person asking is one close shot of them alone (6 to 7 seconds). Never pan across a crowd: every frame of seats the video model has to invent is a chance for the people in them to change.
- **Keep what matters in frame.** When a stage, screen or big prop is the point, show all of it at its real size.
- When there is a previous clip, the **first moment is exactly the previous clip's last frame**: same position, same direction, same lens. Hold it for about half a second, then move.
- A calm camera: a 30-second clip has about four or five positions, with slow moves (about half a metre a second; faster only when size, danger or a chase is the point). It changes **distance and height**; it never spins, never swings half a circle in a second, never rushes, and it does not visit every view the clip mentions.
- Keep the path clear of walls, furniture and people.
- Matching the shape: for a vertical film use a wider lens (about 20 to 26 mm) so the room still reads.

### 6. Look at it before you trust it

1. **Serve the folder; never open it from a file path.** The page uses modules and cannot load from `file://`:

   ```bash
   cd previz-ch2-clip1 && python3 -m http.server 8123
   ```

   Open `http://localhost:8123/index.html` in the creator's browser (any free port works). Check that the console is clean and that the place matches the clip's pictures. The page has a timeline, a Planned camera and a Free camera view, and a Match reference bar for places that have a reference picture in `places`.
2. Scrub to each position of the camera path and look. Fix any camera inside a wall or person, anyone out of frame, a black frame, a person facing the wrong way.

### 7. Export a silent mp4 in the film's shape

```bash
node <this skill's folder>/scripts/export-takes.mjs http://localhost:8123/index.html ./out --name previz-ch2-clip1 --size 1280x720
```

Use `--size 1280x720` for 16:9 and `--size 720x1280` for 9:16. The file has no slate, captions, name tags or floor arrows, and no sound track. Add `--labels` for a copy that keeps each person's name tag, for reading on a plan page; the upload stays the clean file. It runs hidden, with no Chrome window, and takes about ten seconds for a 30-second clip. Add `--window` only if hidden drawing is too slow on that machine.

### 8. Check the export at four frames a second

A few still frames will pass a movement that is stiff or wrong. Cut the video into sheets at **four frames a second** and look at every one:

```bash
ffmpeg -i out/previz-ch2-clip1.mp4 -vf "fps=4,scale=320:-2,tile=8x5" out/sheet-%02d.png
```

Look for: anyone **walked through** (a post passing through furniture or another post), **snapping turns** (an arrow facing a new way from one frame to the next), **fast swings** (the camera sweeping a large angle in a second), and a camera that ends up inside something. Confirm there are no cuts:

```bash
ffmpeg -i out/previz-ch2-clip1.mp4 -vf "select='gt(scene,0.30)',showinfo" -f null - 2>&1 | grep pts_time
```

That prints nothing when the camera never cuts. And confirm the file with `ffprobe`: one video stream, no audio stream, the clip's length (within a tenth of a second) and the film's shape. Fix the story and export again until every one is clean.

### 9. Show the creator, then hand it over

Show the creator the page (the link on localhost) and the sheets, and say in a line what the camera does. Then stop the local server. When they are happy, tell them to upload `previz-ch2-clip1.mp4` in the studio chat in Agent Social and say:

> use this as the previz for chapter 2, clip 1

Then they say which way they chose: "follow the 3D camera" for a Follow clip, or "use it for the place only, with the script's own shots" for Own cuts. Also give them the list of who is who ("the orange post is Mia"). If the studio answers that it cannot do the chosen way, tell them what it said. Do not describe anything about how the file is used beyond that.

## The rules in one place

- Follow or Own cuts, chosen for each clip. Never both.
- One camera path per clip, no cuts; speaker and crowd asker are separate clips, never a pan across the crowd.
- Start exactly on the previous clip's last frame when there is one.
- People are plain posts, one colour each from orange, blue, pink, green, yellow, purple, red, cyan or brown, never their clothes' colour, grey for passers-by, with a white arrow. No arms, legs or poses.
- Staging from the clip's pictures, never bent to suit the camera.
- Real speed; the clip's exact length; the film's shape.
- The previz camera is the film's camera: still while people talk, moving for a reason, three tries, every wall lit.
- Serve with `python3 -m http.server`, never `file://`.
- Check at four frames a second before showing anyone.
- Silent export, then the creator uploads it in the studio chat and names the clip.
