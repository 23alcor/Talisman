import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySystems } from '../src/systems.js';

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
