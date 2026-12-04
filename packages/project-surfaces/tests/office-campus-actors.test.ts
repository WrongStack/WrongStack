import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { stepCrowd } from '../src/office/campus/campus-crowd';
import type { Spot } from '../src/office/campus/campus-layout';
import { PersonActor } from '../src/office/campus/three/actors';

const desk: Spot = { x: 0, z: 0, facing: Math.PI, pose: 'sit', approach: 'back' };
const bench: Spot = { x: 0, z: 3, facing: Math.PI, pose: 'sit', approach: 'front' };
const world = { walkable: () => true };
const dt = 1 / 60;

function tick(person: PersonActor, frames: number): void {
  for (let frame = 0; frame < frames; frame += 1) {
    stepCrowd([person.walker], dt, world);
    person.update(dt, frame * dt, () => 0, false);
  }
}

describe('campus people', () => {
  it('gets up at the desk before taking the first step, then turns and sits at the bench', () => {
    const person = new PersonActor('ada', 'Ada', 'builder', false);
    person.place(desk);
    tick(person, 1);
    const seatedHeight = person.labelAnchor(new Vector3()).y;
    person.walk([bench], bench);

    tick(person, 15);
    expect(person.position.z).toBe(desk.z);
    expect(person.labelAnchor(new Vector3()).y).toBeGreaterThan(seatedHeight);

    tick(person, 60);
    expect(person.position.z).toBeGreaterThan(desk.z);
    expect(person.position.z).toBeLessThan(bench.z);

    tick(person, 360);
    expect(person.position.z).toBe(bench.z);
    expect(person.root.rotation.y).toBe(bench.facing);
    expect(person.labelAnchor(new Vector3()).y).toBeCloseTo(seatedHeight);
  });
});
