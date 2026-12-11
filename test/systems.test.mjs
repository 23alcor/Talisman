import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignPlanetOrbits, classifySystems, collectFolders } from '../src/systems.js';

test('folder planets include ancestors and count notes without changing paths', () => {
  const notes = [{folder:'Projects/Alpha'}, {folder:'Projects/Alpha'}, {folder:'Projects/Beta/Notes'}, {folder:''}];
  const folders = collectFolders(notes);
  assert.deepEqual([...folders], [['Projects',3], ['Projects/Alpha',2], ['Projects/Beta',1], ['Projects/Beta/Notes',1], ['',1]]);
});

test('planetary orbit shells stay separated as systems grow', () => {
  const radius = node => 3 * Math.sqrt(1 + node.degree) * Math.cbrt(5);
  for (const count of [1, 4, 20]) {
    const roots = Array.from({length: count}, (_, i) => ({id: 'planet-' + i, degree: 5 + i * 3}));
    const children = roots.flatMap((parent, i) => [0, 1].map(systemIndex => ({id: 'child-' + i + '-' + systemIndex, degree: 5 + i, systemParent: parent, systemIndex})));
    assignPlanetOrbits([...roots, ...children], 70);
    let previousEdge = 70;
    for (const planet of roots) {
      const satellites = children.filter(child => child.systemParent === planet);
      let innerEdge = radius(planet);
      for (const child of satellites) {
        assert.ok(child.orbitRadius - radius(child) > innerEdge);
        innerEdge = child.orbitRadius + radius(child);
      }
      assert.ok(planet.orbitRadius - innerEdge > previousEdge);
      previousEdge = planet.orbitRadius + innerEdge;
    }
    assert.ok(new Set(roots.map(node => node.orbitTilt)).size > 1 || count === 1);
  }
});

test('folder planets use compact orbits without overlapping', () => {
  const planets = [{degree: 30, isFolder: true}, {degree: 50, isFolder: true}];
  assignPlanetOrbits(planets, 70);
  const radius = node => 3 * Math.sqrt(1 + node.degree);
  assert.ok(planets[0].orbitRadius - radius(planets[0]) > 70);
  assert.ok(planets[1].orbitRadius - planets[0].orbitRadius > radius(planets[0]) + radius(planets[1]));
  assert.ok(planets[1].orbitRadius < 300);
});

test('orbital planes span horizontal, vertical and tilted directions', () => {
  const planets = Array.from({length: 21}, () => ({degree: 5}));
  assignPlanetOrbits(planets, 70);
  const tilts = planets.map(planet => planet.orbitTilt);
  assert.ok(tilts.some(tilt => tilt < 0.5));
  assert.ok(tilts.some(tilt => Math.abs(tilt - Math.PI / 2) < 0.05));
  assert.ok(tilts.some(tilt => tilt > Math.PI - 0.5));
  assert.ok(new Set(planets.map(planet => planet.orbitYaw)).size > 1);
});

test('nested systems require connected subgraphs and choose a larger parent without cycles', () => {
  const nodes = [{id:'sunward',degree:10},{id:'hub',degree:5},{id:'a',degree:2},{id:'b',degree:2},{id:'isolated',degree:5}];
  const links = [{source:'sunward',target:'hub'},{source:'hub',target:'a'},{source:'hub',target:'b'}];
  const parents = classifySystems(nodes, links);
  assert.equal(parents.get('hub'), 'sunward');
  assert.equal(parents.has('sunward'), false);
  assert.equal(parents.has('isolated'), false);
});

test('floating notes group by links first and folder second', async () => {
  const {groupFloatingNodes}=await import('../src/systems.js');
  const nodes=[{id:'A/hub',degree:6},{id:'B/hub',degree:5},{id:'B/linked',degree:1},{id:'B/free',degree:0}];
  const groups=groupFloatingNodes(nodes,[{source:'A/hub',target:'B/linked'}]);
  assert.equal(groups.get('B/linked').id,'A/hub');
  assert.equal(groups.get('B/free').id,'B/hub');
});

test('a session orbits its explicit project even when another hub is bigger', async () => {
  const {groupFloatingNodes}=await import('../src/systems.js');
  const nodes=[{id:'large',degree:9},{id:'project',degree:2},{id:'session',degree:2,projectId:'project'}];
  const groups=groupFloatingNodes(nodes,[{source:'large',target:'session'},{source:'project',target:'session'}]);
  assert.equal(groups.get('session').id,'project');
  assert.equal(groupFloatingNodes(nodes.slice(1),[]).get('session').id,'project');
});
