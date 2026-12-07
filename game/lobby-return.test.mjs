import test from 'node:test';
import assert from 'node:assert/strict';
import {getRoomLayout,canOccupyRoom,findWalkPath,lobbyReturnPosition} from './world.mjs';

// Quem sai de um quarto alugado volta ao saguão. O ponto de retorno precisa
// ser um lugar de dentro do piso, livre e alcançável, longe da porta.
const LOBBIES=[['arrival',null],['lodging-ember-hotel',null],['lodging-pine-inn',null],['lodging-rill-guesthouse',null]];

for(const [buildingId] of LOBBIES){
  test(`${buildingId}: volta ao saguão por dentro, em frente ao balcão e longe da porta`,()=>{
    const layout=getRoomLayout('lobby',buildingId);
    const at=lobbyReturnPosition(layout);
    const b=layout.bounds;
    assert.ok(at.x>b.left&&at.x<b.right,'dentro do piso (x)');
    assert.ok(at.y>b.top&&at.y<b.bottom,'dentro do piso (y)');
    assert.equal(canOccupyRoom(at,.25,[],layout),true,'ponto livre de móveis e paredes');
    assert.ok(findWalkPath(layout.spawn,at,[],'room',[],[],layout).length,'alcançável pela entrada');
    assert.ok(Math.hypot(at.x-layout.door.x,at.y-layout.door.y)>2.5,'não está na porta');
    if(layout.counter){
      const c=layout.counter;
      assert.ok(at.y>c.bottom,'fica do lado do cliente, após o balcão');
      assert.ok(Math.abs(at.x-(c.left+c.right)/2)<=.01,'alinhado ao centro do balcão');
    }
  });
}

test('hotel: o retorno cai em frente ao balcão da recepção, não no spawn externo',()=>{
  const layout=getRoomLayout('lobby','lodging-ember-hotel');
  const at=lobbyReturnPosition(layout);
  assert.ok(layout.spawn.y>layout.bounds.bottom,'o spawn de entrada fica fora do piso');
  assert.ok(at.y<layout.bounds.bottom-3,'o retorno fica bem dentro do saguão');
});

test('sem balcão, o retorno usa o centro do piso perto da parede da frente',()=>{
  const layout={bounds:{left:2,right:10,top:2,bottom:8},counter:null};
  assert.deepEqual({...lobbyReturnPosition(layout)},{x:6,y:7.1});
});
