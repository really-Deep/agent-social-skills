/**
 * @fileoverview "Corner Table" — a worked example of one clip's previz: a small café, two people,
 * one continuous camera, 20 seconds, 16:9.
 *
 * Why this exists: it shows the whole shape of a story file in the smallest scene that still needs
 * every rule. Copy its structure, never its places or people.
 *
 * The scene (invented for this example):
 *   Sam is already sitting at the corner table. Mia comes in from the street door, walks down
 *   the room (one person, one steady walking pace), reaches the table, turns, sits, and they talk.
 *
 * World axes: metres, y up, front is -z. The room runs x -6…6 and z -6…6; the street door is in the
 * front wall at z = 6 (x 2.6…3.8), the counter is on the right (x 3.2…5.6), the window is in the back
 * wall, and the corner table is at x -1, z -3.
 *
 * What the camera does (one continuous path, no cuts, four positions):
 *   0 s     the opening view, exactly where the clip before it left the camera (here: just inside
 *           the door, looking down the room). With a real clip this comes from the previous clip's
 *           last frame.
 *   8 s     a slow push (about 0.4 m a second) while Mia walks down the room.
 *   15 s    a slow slide round to the counter side, lower, while they talk.
 *   20 s    a settle, a little lower again. Distance and height change; the camera never spins.
 *
 * The people only walk, stand, sit and turn. There are no arm gestures: a previz that shows them is
 * copied literally by whatever it guides.
 */
import humanoid from './rigs/humanoid.js';

export default function cornerTable(kit) {
  const { THREE, actor, slab, box, plane, interiorLight, M } = kit;
  const paint = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });

  /* ======================= THE PLACE =======================
   * Built from the clip's place pictures: where the door, window, counter and tables are in the
   * pictures is where they are here. (This invented room has no pictures; a real one is matched to them.) */
  const floor = paint('#a98f73', 0.5), wall = paint('#d8cdbd'), wood = paint('#6b4a32'), counterTop = paint('#3b3b3f', 0.4);
  slab(-6, 6, -0.05, 0, -6, 6, floor, { cast: false });
  slab(-6, 6, 3.2, 3.3, -6, 6, paint('#efe9df'), { cast: false });                       // ceiling
  slab(-6.2, -6, 0, 3.2, -6, 6, wall, { cast: false });                                  // left wall
  slab(6, 6.2, 0, 3.2, -6, 6, wall, { cast: false });                                    // right wall
  slab(-6, 6, 0, 3.2, -6.2, -6, wall, { cast: false });                                  // back wall
  slab(-6, 2.6, 0, 3.2, 6, 6.2, wall, { cast: false });                                  // front wall, left of the door
  slab(3.8, 6, 0, 3.2, 6, 6.2, wall, { cast: false });                                   // front wall, right of the door
  slab(2.6, 3.8, 2.3, 3.2, 6, 6.2, wall, { cast: false });                               // above the door
  plane(4.2, 1.7, new THREE.MeshBasicMaterial({ color: '#cfe6f2' }), -1.2, 1.75, -5.95, 0); // the window: daylight
  slab(-3.45, 1.05, 0.85, 0.95, -5.98, -5.9, wood, { cast: false });                     // its sill
  // The counter on the right, with a till and a menu board on the wall behind it.
  slab(3.2, 5.6, 0, 1.05, -5.4, -1.2, wood);
  slab(3.1, 5.7, 1.05, 1.1, -5.5, -1.1, counterTop);
  box(0.4, 0.3, 0.35, paint('#2b2b2f'), 4.4, 1.25, -2.2);
  plane(2.4, 1.0, paint('#2e3a33'), 4.4, 2.1, -5.95, 0);
  // Plants in the corners, so the room is lived in.
  for (const [x, z] of [[-5.3, -5.3], [5.3, 5.3], [-5.3, 5.3]]) { box(0.4, 0.5, 0.4, paint('#8c5a3c'), x, 0.25, z); box(0.7, 0.9, 0.7, paint('#3f7a48'), x, 0.95, z); }
  // The corner table and its two chairs: a seat, a back and a leg each.
  const chair = (x, backSide) => { box(0.5, 0.06, 0.5, wood, x, 0.45, -3); box(0.06, 0.5, 0.5, wood, x + backSide * 0.22, 0.73, -3); box(0.06, 0.42, 0.06, wood, x, 0.21, -3); };
  box(1.0, 0.05, 1.0, wood, -1, 0.75, -3); box(0.08, 0.72, 0.08, wood, -1, 0.36, -3);
  chair(-2.1, -1); chair(0.1, 1);
  // A few more tables with nobody at them keep the room from looking like a stage.
  for (const [x, z] of [[-3.8, 0.5], [-1.2, 2.6], [-4.4, -2.2]]) { box(0.9, 0.05, 0.9, wood, x, 0.75, z); box(0.08, 0.72, 0.08, wood, x, 0.36, z); }
  interiorLight('#ffd9a8', 14, 18, 0, 2.9, 0);
  interiorLight('#ffe9cf', 10, 14, 0, 2.9, -3.5);

  /* ======================= THE PEOPLE =======================
   * Plain figures, one distinct colour each. Heights differ a little so they read apart at a distance. */
  const mia = actor(humanoid, { key: 'mia', name: 'Mia', color: '#e14fd6', tag: '#f5a8ee', height: 1.66 });
  const sam = actor(humanoid, { key: 'sam', name: 'Sam', color: '#2f7bff', tag: '#9dc2ff', height: 1.78, sit: 'chair', seat: 0.45 });

  /* ======================= BLOCKING =======================
   * Mia walks at about 1.3 m/s the whole way: 4.4 m in 3.4 s, 4.5 m in 3.5 s, 1.3 m in 1.0 s. She goes
   * round the empty table, never through it. She sits at ARRIVE + 0.1 s. */
  const ARRIVE = 8.9;
  mia.track.add(0, 3.2, 0, 5.6).add(1, 3.2, 0, 5.6).add(4.4, 1.4, 0, 1.5).add(7.9, 1.4, 0, -3).add(ARRIVE, 0.1, 0, -3).add(20.5, 0.1, 0, -3);
  sam.track.add(0, -2.1, 0, -3).add(20.5, -2.1, 0, -3);
  // Facing. Anyone turning takes most of a second (turnTime), so nobody snaps round.
  mia.faces.push([0, 1, [0, -3]], [7.9, 20.5, 'sam']);
  sam.faces.push([0, 20.5, 'mia']);

  /* ======================= CAMERA — one move, no cuts ======================= */
  const START = { pos: [0.5, 1.5, 5.8], look: [0, 1.25, -3], mm: 30 };
  const hold = (t0, t1, at) => [{ t: t0, ...at }, { t: t1, ...at }];
  const camera = [
    ...hold(0, 1, START),
    { t: 8, pos: [0.5, 1.3, 2.8], look: [-0.6, 1.1, -3], mm: 30 },     // a slow push down the room while Mia walks
    { t: 15, pos: [2.2, 1.1, -0.6], look: [-1, 1.0, -3], mm: 35 },     // slides round to a lower side view of the two at the table
    { t: 20.01, pos: [2.3, 1.0, -0.8], look: [-1, 1.0, -3], mm: 35 },  // settles
  ];
  const label = (id, name, t0, t1, at) => ({ id, name, t0, t1, shake: 0.05, a: at, b: at });
  const shots = [
    label('1', 'Opens just inside the door: the room, Sam at the corner table, Mia at the door', 0, 8, START),
    label('2', 'Pushes in slowly as Mia walks down the room, sits and says hello', 8, 15, START),
    label('3', 'Slides lower and to the side while they talk', 15, 20.01, START),
  ];

  return {
    title: 'Corner Table', slug: 'corner-table', duration: 20,
    meta: 'Worked example · 16:9 · 20 s · one continuous camera, no cuts',
    turnTime: 0.8,
    sky: ['#9fb7c9', '#b9cbd8', '#d3dde3', '#e7ecee'], fog: { outside: '#d6dde1', inside: '#d6dde1' },
    light: { hemiSky: '#f4f1ea', hemiGround: '#8d7f6c', hemi: 2.2, sunColor: '#fff1d6', sun: 1.1 },
    takes: [{ no: 1, t0: 0, t1: 20, title: 'Corner Table', place: 'The café', beat: 'Mia walks in, joins Sam at the corner table, sits, and they talk.' }],
    cues: [
      { t0: 9.6, t1: 11.2, kind: 'line', who: 'Mia', text: 'Sorry I am late.' },
      { t0: 11.8, t1: 13.6, kind: 'line', who: 'Sam', text: 'You are right on time.' },
      { t0: 14.4, t1: 17.2, kind: 'line', who: 'Mia', text: 'Then tell me everything.' },
      { t0: 0.2, t1: 3, kind: 'sfx', text: 'Cups clinking · a quiet room' },
    ],
    shots, camera,
    places: [], legendExtra: [],
    isInside: (p) => p.z < 6.2 && Math.abs(p.x) < 6,
    clicks: [], beat: { until: 0, period: 1 }, sfx: [],
    update(t) {
      // Mia sits once she arrives; until then she walks. Sitting is a posture, not a gesture.
      mia.body.sit = t >= ARRIVE + 0.1 ? 'chair' : null;
      mia.body.seat = 0.45;
    },
  };
}
