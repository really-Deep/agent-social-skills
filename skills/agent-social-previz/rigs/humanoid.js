/**
 * @fileoverview Humanoid rig — a jointed stand-in person in one solid colour.
 *
 * Why: previz has to show who is who and which way they face in any light, at
 * any distance. Each person is a single saturated colour, with a bright white
 * visor on the FRONT of the head and a coloured arrow on the floor pointing
 * where the feet face. Front is −z: arms that reach forward reach toward −z, so a
 * positive x-rotation swings a hanging limb forward.
 *
 * Options: { name, color, height=1.75, rifle: null (default, no prop)|'standard'|'heavy', pack: bool,
 *            sit, seat=0.5, feet=1.0 }
 * Walking, standing, sitting and turning need no pose. 'lookUp' tips the head back to look overhead;
 * 'bend' bends a person over, hands near the knees; 'duck' dips head and shoulders low. Arm poses: 'talk' (both hands moving the way a
 * speaker explains) and 'point' are for a person who is speaking; radio, reload, press, shove, sip, toast,
 * lookbackR and lookbackL stay out of a clip's previz unless the clip's story has that exact action.
 *
 * Sitting. Why: a seated person used to be a standing figure sunk into the floor, which
 * reads as nothing at all, and nobody watching can tell how the person sits. `sit`
 * folds the legs and sets the hips at the seat's height, so the track's y stays on the floor:
 *   'chair'   upright on a seat, shins down, hands on the lap
 *   'stool'   as chair, on a higher seat (pass seat: 0.75), feet hanging
 *   'slouch'  leaning back in the seat, legs stretched forward and down
 *   'legsUp'  slouched low with both legs straight out and resting on something `feet`
 *             metres high (a counter, a desk), ankles crossed
 *   'floor'   sitting on the ground, knees drawn up
 *   'crouch'  squatting on the heels, leaning forward
 *   'kneel'   on both knees, upright
 * `seat` is the seat's height in metres. The posture can change during a story by setting
 * `actor.body.sit` from the story's `update(t)`; walking takes over again when it is null.
 */
export default {
  name: 'humanoid',
  kind: 'human',
  description: 'Jointed person, solid colour, visor on the face, facing arrow on the floor, optional backpack.',

  build(kit, { color, height = 1.75, rifle = null, pack = false, sit = null, seat = 0.5, feet = 1.0 }) {
    const { THREE, box, M, scene } = kit;
    const k = height / 1.75;
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, emissive: color, emissiveIntensity: 0.18 });
    const headMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.35), roughness: 0.5, emissive: color, emissiveIntensity: 0.12 });
    const limb = (r, len, parent, y) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r * k, len * k, 4, 10), bodyMat); m.position.y = y * k; m.castShadow = true; parent.add(m); return m; };
    const hips = new THREE.Group(); hips.position.y = 0.94 * k; root.add(hips);
    limb(0.14, 0.12, hips, 0.02).scale.set(1.3, 1, 0.9);
    const legs = [-1, 1].map((s) => {
      const p = new THREE.Group(); p.position.set(0.1 * s * k, 0, 0); hips.add(p);
      limb(0.075, 0.33, p, -0.23);
      const knee = new THREE.Group(); knee.position.y = -0.46 * k; p.add(knee);
      limb(0.065, 0.34, knee, -0.22);
      box(0.13 * k, 0.08 * k, 0.26 * k, bodyMat, 0, -0.44 * k, -0.06, { parent: knee });
      p.userData.knee = knee; return p;
    });
    const upper = new THREE.Group(); hips.add(upper);
    limb(0.17, 0.3, upper, 0.33).scale.set(1.25, 1, 0.8);
    limb(0.05, 0.06, upper, 0.65);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115 * k, 18, 14), headMat);
    head.scale.set(0.92, 1.08, 1); head.position.y = 0.78 * k; head.castShadow = true; upper.add(head);
    box(0.17 * k, 0.05 * k, 0.05 * k, M.visor, 0, 0.8 * k, -0.1 * k, { parent: upper, cast: false });
    const arms = [-1, 1].map((s) => {
      const p = new THREE.Group(); p.position.set(0.25 * s * k, 0.57 * k, 0); upper.add(p);
      limb(0.055, 0.24, p, -0.16);
      const elbow = new THREE.Group(); elbow.position.y = -0.31 * k; p.add(elbow);
      limb(0.05, 0.22, elbow, -0.14);
      p.userData.elbow = elbow; return p;
    });
    if (pack) box(0.34 * k, 0.4 * k, 0.16 * k, new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.55) }), 0, 0.36 * k, 0.2 * k, { parent: upper });
    let gun = null, muzzle = null;
    if (rifle) {
      gun = new THREE.Group(); gun.position.set(0.08 * k, 0.28 * k, -0.18 * k); upper.add(gun);
      const len = rifle === 'heavy' ? 1.05 : 0.85;
      box(0.06, 0.1, len, new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.5, metalness: 0.4 }), 0, 0, -len / 2 + 0.2, { parent: gun });
      box(0.05, 0.16, 0.08, M.dark, 0, -0.1, 0.02, { parent: gun });
      muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd28a' }));
      muzzle.position.set(0, 0, -len + 0.15); muzzle.visible = false; gun.add(muzzle);
    }
    const shape = new THREE.Shape(); shape.moveTo(0, -0.62); shape.lineTo(0.26, -0.2); shape.lineTo(0.1, -0.24); shape.lineTo(0.1, 0.2); shape.lineTo(-0.1, 0.2); shape.lineTo(-0.1, -0.24); shape.lineTo(-0.26, -0.2); shape.closePath();
    const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    arrow.geometry.rotateX(Math.PI / 2); arrow.renderOrder = 2; scene.add(arrow);
    return { root, hips, upper, legs, arms, gun, muzzle, head, arrow, k, sit: sit || null, seat, feet };
  },

  animate(b, ctx) {
    const { t, speed, climbing, fire, aim, aimYawRel, pose, shotGap } = ctx;
    const run = Math.min(1, speed / 5); const moving = speed > 0.2 ? 1 : 0;
    const cyc = t * (6 + run * 5) + b.k * 3;
    b.root.position.y += Math.abs(Math.sin(cyc)) * 0.07 * run;
    b.arrow.position.set(ctx.p.x, ctx.p.y + 0.03, ctx.p.z); b.arrow.rotation.y = ctx.yaw;
    const amp = (0.3 + run * 0.65 + (climbing ? 0.35 : 0)) * moving;
    b.legs.forEach((l, i) => { l.rotation.x = Math.sin(cyc + i * Math.PI) * amp; l.userData.knee.rotation.x = -Math.max(0, -Math.cos(cyc + i * Math.PI)) * amp * 1.4 - (moving ? 0.1 : 0); });
    b.hips.rotation.x = -0.18 * run;
    b.upper.rotation.set(0, aim ? aimYawRel : 0, 0);
    const swing = Math.sin(cyc) * 0.6 * run;
    for (const arm of b.arms) { arm.rotation.set(0, 0, 0); arm.userData.elbow.rotation.set(0, 0, 0); }
    if (b.gun) {
      const kick = fire ? Math.max(0, 1 - ((t - fire[0]) % shotGap) / shotGap) : 0;
      b.gun.rotation.set(aim ? -kick * 0.12 : 0.55, 0, 0); b.gun.position.z = -0.18 * b.k + kick * 0.05; b.upper.rotation.x = kick * 0.04;
      b.arms[0].rotation.set(aim ? 1.25 : 0.7, 0, 0.35); b.arms[1].rotation.set(aim ? 1.1 : 0.6, 0, -0.3);
      b.arms[0].userData.elbow.rotation.x = aim ? 0.5 : 1.0; b.arms[1].userData.elbow.rotation.x = aim ? 0.8 : 1.1;
    } else {
      b.arms[0].rotation.x = swing; b.arms[1].rotation.x = -swing;
      for (const arm of b.arms) arm.userData.elbow.rotation.x = 0.3 + run * 0.9;
    }
    // Seated and low postures: legs folded, hips at the seat, the upper body leaning as that posture does.
    const lean = { chair: 0, stool: 0, slouch: 0.35, legsUp: 0.5, floor: -0.15, crouch: -0.45, kneel: 0 }[b.sit];
    b.hips.position.y = 0.94 * b.k;
    if (lean !== undefined) {
      const k = b.k, legLen = 0.9 * k;
      const fold = {
        chair: [Math.PI / 2, -Math.PI / 2, b.seat], stool: [1.2, -1.0, b.seat], slouch: [1.3, -0.7, b.seat],
        legsUp: [Math.PI / 2 + Math.asin(Math.max(-0.9, Math.min(0.9, (b.feet - b.seat - 0.1) / legLen))), 0, b.seat + 0.1],
        floor: [2.25, -2.0, 0.14 * k], crouch: [2.0, -2.4, 0.42 * k], kneel: [0.1, -1.65, 0.5 * k],
      }[b.sit];
      b.hips.position.y = fold[2]; b.hips.rotation.x = 0; b.root.position.y = ctx.p.y;
      b.legs.forEach((l, i) => { l.rotation.set(fold[0], 0, b.sit === 'legsUp' ? (i ? -0.08 : 0.08) : 0); l.userData.knee.rotation.x = fold[1]; });
      b.upper.rotation.x = lean;
      if (!b.gun) for (const arm of b.arms) { arm.rotation.set(0.55 - lean, 0, 0); arm.userData.elbow.rotation.x = 0.9; }
    }
    const poses = new Set(String(pose || '').split('+'));
    // 'lookUp': head tipped back to look at a ceiling or something overhead; every other moment it is level.
    b.head.rotation.x = poses.has('lookUp') ? -0.65 : 0;
    if (poses.has('lookbackR')) b.upper.rotation.y = -1.1;
    if (poses.has('lookbackL')) b.upper.rotation.y = 1.1;
    if (poses.has('sip')) { b.arms[1].rotation.set(1.15, 0, -0.25); b.arms[1].userData.elbow.rotation.x = 2.1; }
    if (poses.has('toast')) { b.arms[1].rotation.set(1.9, 0, 0); b.arms[1].userData.elbow.rotation.x = 0.35; }
    if (poses.has('radio')) { b.arms[0].rotation.set(1.2, 0, 0.5); b.arms[0].userData.elbow.rotation.x = 1.9; b.gun && (b.gun.rotation.x = 1.0); }
    if (poses.has('reload')) { b.gun.rotation.x = 1.25; b.arms[0].rotation.x = 0.5; b.arms[0].userData.elbow.rotation.x = 1.3 + Math.abs(Math.sin(t * 9)) * 0.4; }
    if (poses.has('point')) { b.arms[1].rotation.set(1.6, 0, 0); b.arms[1].userData.elbow.rotation.x = 0; b.gun && (b.gun.rotation.x = 0.9); }
    if (poses.has('press')) { b.arms[1].rotation.set(1.45, 0, 0); b.arms[1].userData.elbow.rotation.x = 0.2; b.gun && (b.gun.rotation.x = 1.0); }
    // 'talk': both hands moving in front of the body the way a speaker explains, never the same twice in a row.
    // Upper arms stay near the body; the forearms lift a little and move slowly, the way people talk with their hands.
    if (poses.has('talk')) b.arms.forEach((arm, i) => { const s = Math.sin(t * 1.6 + i * 2.1); arm.rotation.set(0.12 + 0.08 * s, 0, (i ? -1 : 1) * 0.08); arm.userData.elbow.rotation.x = 0.75 + 0.22 * Math.sin(t * 1.9 + i * 1.3); });
    // 'glanceL' / 'glanceR': shoulders and head turn a little toward someone on that side while the hips keep
    // facing the way the person walks, for looking at someone beside you without walking sideways.
    // 'bend': bent over, hands near the knees, catching breath or coughing.
    if (poses.has('bend')) { b.upper.rotation.x = 0.75; for (const arm of b.arms) { arm.rotation.set(0.35, 0, 0); arm.userData.elbow.rotation.x = 0.25; } }
    // 'duck': head and shoulders dipped low, mid-stride, under something swinging overhead.
    if (poses.has('duck')) { b.upper.rotation.x = 0.95; }
    if (poses.has('glanceL')) b.upper.rotation.y = 0.38;
    if (poses.has('glanceR')) b.upper.rotation.y = -0.38;
    if (poses.has('shove')) { for (const arm of b.arms) { arm.rotation.set(1.5, 0, 0); arm.userData.elbow.rotation.x = 0.1; } b.gun && (b.gun.rotation.x = 1.1); }
    if (b.muzzle) {
      const on = !!fire && ((t - fire[0]) % shotGap) < shotGap * 0.45;
      b.muzzle.visible = on; b.muzzle.scale.setScalar(on ? 0.8 + ((t * 977) % 1) * 0.9 : 1);
      if (on) { const w = b.muzzle.getWorldPosition(new ctx.p.constructor()); ctx.flash(w); }
    }
  },
};
