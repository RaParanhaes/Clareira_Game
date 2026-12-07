import test from 'node:test';
import assert from 'node:assert/strict';
import {wallMotifPips} from './room-atmosphere.mjs';

test('damask pips stay off the boards, mirror across the wall centre and keep a fixed size',()=>{
  for(const [span,lines] of [[2.2,4],[4,8],[7.5,16]]){
    const pips=wallMotifPips(span,lines);
    assert.ok(pips.length>0);
    for(const p of pips){
      assert.ok(p.u>=.02&&p.u<=.98,'inside the wall');
      assert.ok(Math.abs(p.u-.5)>=.02,'clear of the centre board');
      assert.ok(p.u-p.hu>0&&p.u+p.hu<1,'pip fits the wall');
      assert.ok(Math.abs(p.hu*2*span-.1)<1e-9,'world width is constant');
    }
    const key=p=>`${p.v.toFixed(4)}:${(p.u).toFixed(4)}`;
    const set=new Set(pips.map(key));
    for(const p of pips)assert.ok(set.has(`${p.v.toFixed(4)}:${(1-p.u).toFixed(4)}`),`mirror of ${key(p)}`);
  }
});
