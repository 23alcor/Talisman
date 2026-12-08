import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRoute, segmentClear } from '../src/traffic.js';

test('routes bend around a planet and keep every segment clear', () => {
  const start={x:0,y:0,z:0,radius:5}, end={x:100,y:0,z:0,radius:5};
  const obstacles=[{x:50,y:0,z:0,radius:16}];
  const route=planRoute(start,end,obstacles);
  assert.ok(route);
  assert.ok(route.slice(1).every((point,i)=>segmentClear(route[i],point,obstacles)));
  assert.ok(route.some(point=>Math.abs(point.y)+Math.abs(point.z)>0));
});
test('overlapping endpoints cannot produce a route', () => {
  assert.equal(planRoute({x:0,y:0,z:0,radius:5},{x:3,y:0,z:0,radius:5},[]),null);
});
