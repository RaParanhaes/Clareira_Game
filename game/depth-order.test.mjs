import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSceneDepth } from './depth-order.mjs';
import { CONTENT } from './content-catalog.mjs';
import { MEDIEVAL_FURNITURE } from './medieval-furniture.mjs';
import { seatFacing } from './seat-selection.mjs';
import { medievalFurnitureStates } from './medieval-furniture.mjs';
import { furnitureVisual,medievalSeatHasSplitFrames,roomFurnitureBedOccupantDepth,roomFurnitureDepthAnchor,roomFurnitureDrawLayers,roomFurnitureFootprintBounds } from './furniture.mjs';
import { deferNameplate,nameplateInLatePass,replayNameplate } from './nameplate-pass.mjs';

test('wide furniture sorts by its front footprint so characters cross behind and in front cleanly',()=>{
 const sofa={id:'sofa-1',kind:'sofa',x:8,y:6,rotation:0};
 const furniture={type:'furniture',...roomFurnitureDepthAnchor(sofa),item:sofa};
 const behind={type:'player',x:8,y:7.1};
 const inFront={type:'player',x:8,y:8.2};
 assert.ok(compareSceneDepth(behind,furniture)<0,'the sofa draws over a player behind it');
 assert.ok(compareSceneDepth(furniture,inFront)<0,'a player in front draws over the sofa');
});

test('rotating furniture keeps its contact depth, while supported items draw above their support',()=>{
 const table={id:'table-1',kind:'table',x:8,y:6,rotation:0};
 const turned={...table,rotation:1};
 assert.equal(roomFurnitureDepthAnchor(table).sortX+roomFurnitureDepthAnchor(table).sortY,
  roomFurnitureDepthAnchor(turned).sortX+roomFurnitureDepthAnchor(turned).sortY);
 const support={type:'furniture',sortX:9,sortY:7,sortZ:0,sortId:'table-1'};
 const child={type:'furniture',sortX:9,sortY:7,sortZ:1.5,sortId:'plant-1'};
 assert.ok(compareSceneDepth(support,child)<0,'the tabletop is drawn before the object resting on it');
});

test('all 213 furniture footprints keep stable contact depth in all four facings',()=>{
 const catalog=CONTENT.filter(value=>value.category==='furniture'&&value.status==='implemented');
 assert.equal(catalog.length,213);
 for(const definition of catalog){
  const center={id:`${definition.kind}-audit`,kind:definition.kind,x:8,y:6,rotation:0,...(definition.catalogId?{properties:definition}: {})};
  const expectedDepth=14+(definition.width+definition.depth)/2;
  for(let rotation=0;rotation<4;rotation++){
   const item={...center,rotation},visual=furnitureVisual(item),footprint=roomFurnitureFootprintBounds(item),
    depth=roomFurnitureDepthAnchor(item),axisSwap=rotation%2===1;
   assert.ok(Math.abs((footprint.right-footprint.left)-(axisSwap?visual.depth:visual.width))<1e-8,
    `${item.kind} width at rotation ${rotation}`);
   assert.ok(Math.abs((footprint.bottom-footprint.top)-(axisSwap?visual.width:visual.depth))<1e-8,
    `${item.kind} depth at rotation ${rotation}`);
   assert.ok(Math.abs(depth.sortX+depth.sortY-expectedDepth)<1e-8,
    `${item.kind} contact depth at rotation ${rotation}`);
   const object={type:'furniture',...depth,item};
   assert.ok(compareSceneDepth({type:'self',x:7.5,y:5.5},object)<0,`${item.kind} behind`);
   assert.ok(compareSceneDepth(object,{type:'self',x:9,y:7})<0,`${item.kind} in front`);
  }
 }
});

test('equal scene depths use actor priority and a stable object ID tie break',()=>{
 const actor={type:'self',x:8,y:8},fixture={type:'room-fixture',x:8,y:8,sortId:'fixture-1'};
 assert.ok(compareSceneDepth(fixture,actor)<0,'the avatar remains legible on the contact line');
 assert.ok(compareSceneDepth({type:'furniture',x:8,y:8,sortId:'a'},
  {type:'furniture',x:8,y:8,sortId:'b'})<0);
});

test('terrain side faces interleave avatars by their ground contact depth',()=>{
 const face={type:'terrain-face',x:10,y:10,sortX:10,sortY:10,sortZ:0,sortId:'terrain:test'};
 const behind={type:'player',x:9.5,y:10},inFront={type:'player',x:10.5,y:10};
 assert.ok(compareSceneDepth(behind,face)<0,'the side face covers an avatar behind its ground edge');
 assert.ok(compareSceneDepth(face,inFront)<0,'an avatar in front of the side face remains visible');
});

test('rendered chair layers bracket an avatar between the rear and front legs',()=>{
 const chair={id:'chair-1',kind:'chair',x:8,y:8,rotation:0};
 const anchor=roomFurnitureDepthAnchor(chair),layers=roomFurnitureDrawLayers(chair);
 const chairBack={type:'furniture-layer',...anchor,...layers[0],item:chair};
 const avatar={type:'self',x:8,y:8};
 const chairFront={type:'furniture-layer',...anchor,...layers[1],item:chair};
 const ordered=[chairFront,avatar,chairBack].sort(compareSceneDepth);
 assert.deepEqual(ordered.map(part=>part.part||part.type),['chair-back','self','chair-front']);
 for(let rotation=0;rotation<4;rotation++){
  const oriented={...chair,rotation},[back,front]=roomFurnitureDrawLayers(oriented);
  assert.ok(compareSceneDepth({...anchor,...back,type:'furniture-layer'},avatar)<0,`back at rotation ${rotation}`);
  assert.ok(compareSceneDepth(avatar,{...anchor,...front,type:'furniture-layer'})<0,`front at rotation ${rotation}`);
 }
});

test('the sleeper draws over the bed frame and below the duvet so the head remains visible',()=>{
 const bed={id:'bed-sleep',kind:'bed',x:8,y:6,rotation:0,baseZ:0};
 const base={type:'furniture',...roomFurnitureDepthAnchor(bed),item:bed};
 const sleeper={type:'self',x:bed.x,y:bed.y,...roomFurnitureBedOccupantDepth(bed)};
 const duvet={type:'furniture-cover',x:bed.x,y:bed.y,...roomFurnitureDepthAnchor(bed),sortZ:.002,sortId:'bed-sleep:cover'};
 assert.ok(base.sortX===sleeper.sortX&&base.sortY===sleeper.sortY,'bed and sleeper share the footprint contact depth');
 assert.ok(compareSceneDepth(base,sleeper)<0,'the pillow and bed frame render behind the sleeper');
 assert.ok(compareSceneDepth(sleeper,duvet)<0,'the duvet renders over the sleeping body');
});

const medievalSeat=(family,index,x=8,y=6,rotation=0)=>{
 const definition=MEDIEVAL_FURNITURE.find(entry=>entry.id===`furniture.medieval-${family}-${String(index).padStart(2,'0')}`);
 return {id:`${family}-${index}`,kind:definition.renderKind,x,y,rotation,properties:definition};
};
const layerThings=(item,layers)=>layers.map(layer=>({type:'furniture-layer',x:item.x,y:item.y,...roomFurnitureDepthAnchor(item),...layer,item}));
const sitter=item=>({type:'self',x:item.x,y:item.y});

// Same ordering main.js uses: sortDepth then compareSceneDepth. A seat facing the camera has its backrest behind
// the avatar; facing away the backrest stands between the camera and the avatar and must cover it.
const orderedSeat=(seat,expectFrameOver,options={})=>{
 const layers=roomFurnitureDrawLayers(seat,{medievalAtlas:true,occupied:true,...options});
 assert.equal(layers.length,1,`${seat.id} gets a single layer at rotation ${seat.rotation}`);
 const [frame]=layerThings(seat,layers);
 const label=`${seat.id} rotation ${seat.rotation} facing ${seatFacing(seat)}`;
 if(expectFrameOver)assert.ok(compareSceneDepth(sitter(seat),frame)<0,`the frame covers the sitter: ${label}`);
 else assert.ok(compareSceneDepth(frame,sitter(seat))<0,`the avatar draws over the frame: ${label}`);
 assert.ok(compareSceneDepth({type:'player',x:seat.x-1,y:seat.y-1},frame)<0,`someone behind stays hidden by it: ${label}`);
 assert.ok(compareSceneDepth(frame,{type:'player',x:seat.x+.4,y:seat.y+1.2})<0,`someone in front still draws over it: ${label}`);
};

test('without split frames an occupied medieval chair goes behind a sitter who faces the camera and in front of one who faces away',()=>{
 const expected=['southwest','northwest','northeast','southeast'];
 for(let rotation=0;rotation<4;rotation++){
  const chair=medievalSeat('cadeiras',1,8,6,rotation);
  assert.equal(seatFacing(chair),expected[rotation]);
  orderedSeat(chair,seatFacing(chair).startsWith('north'),{splitFrames:()=>false});
 }
});

test('without split frames thrones and sofas follow the same facing rule, and a backless stool always stays behind its sitter',()=>{
 for(const [family,index,backless] of [['tronos',1,false],['sofas',1,false],['cadeiras',4,false],['bancos',1,true]]){
  for(let rotation=0;rotation<4;rotation++){
   const seat=medievalSeat(family,index,8,6,rotation);
   orderedSeat(seat,!backless&&seatFacing(seat).startsWith('north'),{splitFrames:()=>false});
  }
 }
});

test('a chair with split frames facing away draws its base behind the avatar and only the backrest in front',()=>{
 for(const index of [1,4]){
  for(const rotation of [1,2]){
   const chair=medievalSeat('cadeiras',index,8,6,rotation);
   assert.ok(medievalSeatHasSplitFrames(chair),'cadeiras are in the split family');
   const layers=roomFurnitureDrawLayers(chair,{medievalAtlas:true,occupied:true});
   assert.deepEqual(layers.map(layer=>layer.part),['chair-base-part','chair-back-part']);
   assert.equal(new Set(layers.map(layer=>layer.sortId)).size,2,'each layer has its own stable id');
   const [base,back]=layerThings(chair,layers),label=`cadeiras-${index} rotation ${rotation}`;
   assert.ok(compareSceneDepth(base,sitter(chair))<0,`the avatar draws over the base: ${label}`);
   assert.ok(compareSceneDepth(sitter(chair),back)<0,`the backrest covers the avatar: ${label}`);
   for(const layer of [base,back]){
    assert.ok(compareSceneDepth({type:'player',x:chair.x-1,y:chair.y-1},layer)<0,`someone behind stays hidden: ${label}`);
    assert.ok(compareSceneDepth(layer,{type:'player',x:chair.x+.4,y:chair.y+1.2})<0,`someone in front covers it: ${label}`);
   }
  }
 }
});

test('split chairs facing the camera keep the single covered frame behind the sitter',()=>{
 for(const rotation of [0,3]){
  const chair=medievalSeat('cadeiras',1,8,6,rotation);
  const layers=roomFurnitureDrawLayers(chair,{medievalAtlas:true,occupied:true});
  assert.deepEqual(layers.map(layer=>layer.part),['chair-seated']);
  orderedSeat(chair,false);
 }
});

test('split frames follow the model atlas states, not a fixed family list',()=>{
 for(const [family,index] of [['cadeiras',1],['tronos',1],['sofas',1],['bancos',1],['mesas',1]]){
  const seat=medievalSeat(family,index);
  const states=medievalFurnitureStates(seat.properties);
  assert.equal(medievalSeatHasSplitFrames(seat),states.includes('back')&&states.includes('base'),family);
 }
 assert.equal(medievalSeatHasSplitFrames(medievalSeat('bancos',1)),false,'stools have no backrest to split');
 assert.equal(medievalSeatHasSplitFrames({id:'basic',kind:'chair',x:8,y:6,rotation:1}),false,'procedural chairs are not split');
 // A hypothetical model: it is split as soon as its states include 'back' and 'base', whatever its family.
 const base=MEDIEVAL_FURNITURE.find(entry=>entry.id==='furniture.medieval-cadeiras-01');
 const hypothetical=rotation=>({id:'hyp',kind:'chair',x:8,y:6,rotation,properties:{...base,id:'furniture.medieval-hipotetica-01',catalogId:'furniture.medieval-hipotetica-01',family:'hipotetica',category:'hipotetica'}});
 assert.equal(medievalSeatHasSplitFrames(hypothetical(1)),true);
 assert.deepEqual(roomFurnitureDrawLayers(hypothetical(1),{medievalAtlas:true,occupied:true}).map(layer=>layer.part),['chair-base-part','chair-back-part']);
 assert.deepEqual(roomFurnitureDrawLayers(hypothetical(0),{medievalAtlas:true,occupied:true}).map(layer=>layer.part),['chair-seated']);
 const noBack={...hypothetical(1),properties:{...hypothetical(1).properties,use:'none'}};
 assert.equal(medievalSeatHasSplitFrames(noBack),false,'without back/base states it keeps one frame');
 assert.deepEqual(roomFurnitureDrawLayers(noBack,{medievalAtlas:true,occupied:true}).map(layer=>layer.part),['chair-seated']);
 assert.deepEqual(roomFurnitureDrawLayers({id:'basic',kind:'chair',x:8,y:6,rotation:1},{medievalAtlas:true,occupied:true}).map(layer=>layer.part),['chair-back','chair-front']);
 const empty=roomFurnitureDrawLayers(medievalSeat('cadeiras',1,8,6,1),{medievalAtlas:true,occupied:false});
 assert.deepEqual(empty.map(layer=>layer.part),['chair-back','chair-front'],'an empty split chair is unchanged');
});

test('thrones and sofas split into base and backrest only when facing away, and stools never do',()=>{
 for(const [family,index] of [['tronos',1],['sofas',1]]){
  for(let rotation=0;rotation<4;rotation++){
   const seat=medievalSeat(family,index,8,6,rotation),away=seatFacing(seat).startsWith('north');
   const parts=roomFurnitureDrawLayers(seat,{medievalAtlas:true,occupied:true}).map(layer=>layer.part);
   assert.deepEqual(parts,away?['chair-base-part','chair-back-part']:['chair-seated'],`${family} rotation ${rotation}`);
  }
 }
 for(let rotation=0;rotation<4;rotation++)
  assert.deepEqual(roomFurnitureDrawLayers(medievalSeat('bancos',1,8,6,rotation),{medievalAtlas:true,occupied:true}).map(layer=>layer.part),['chair-seated']);
});

test('only seated players in a room defer their name plate to the late pass',()=>{
 assert.equal(nameplateInLatePass('room',true),true);
 assert.equal(nameplateInLatePass('room',false),false,'standing players keep the normal order');
 assert.equal(nameplateInLatePass('room',undefined),false);
 assert.equal(nameplateInLatePass('clearing',true),false,'the open world is unchanged');
});

test('a procedural stool is drawn behind its sitter only while occupied; empty it keeps the normal order',()=>{
 for(let rotation=0;rotation<4;rotation++){
  const stool={id:'stool-1',kind:'stool',x:8,y:6,rotation};
  const [frame]=layerThings(stool,roomFurnitureDrawLayers(stool,{medievalAtlas:true,occupied:true}));
  assert.ok(compareSceneDepth(frame,sitter(stool))<0,`the avatar draws over the stool at rotation ${rotation}`);
  assert.ok(compareSceneDepth(frame,{type:'player',x:stool.x+.4,y:stool.y+1.2})<0,'someone in front still covers it');
  assert.equal(roomFurnitureDrawLayers(stool,{medievalAtlas:true,occupied:false}),null);
  assert.equal(roomFurnitureDrawLayers(stool),null);
 }
});

test('an empty medieval chair keeps its back and front layers, and the front still covers a body at its center',()=>{
 const chair=medievalSeat('cadeiras',1);
 const empty=roomFurnitureDrawLayers(chair,{medievalAtlas:true,occupied:false});
 assert.deepEqual(empty.map(layer=>layer.part),['chair-back','chair-front']);
 assert.deepEqual(empty,roomFurnitureDrawLayers(chair));
 const [,front]=layerThings(chair,empty);
 assert.ok(compareSceneDepth(sitter(chair),front)<0,'the old front layer is what covered a body at the chair center');
 assert.equal(roomFurnitureDrawLayers(medievalSeat('sofas',1),{medievalAtlas:true,occupied:false}),null);
});

test('procedural chairs and an unloaded atlas keep the two-layer order',()=>{
 const basic={id:'chair-1',kind:'chair',x:8,y:6,rotation:0};
 const options={medievalAtlas:true,occupied:true};
 assert.deepEqual(roomFurnitureDrawLayers(basic,options).map(layer=>layer.part),['chair-back','chair-front']);
 assert.deepEqual(roomFurnitureDrawLayers(basic,options),roomFurnitureDrawLayers(basic));
 assert.equal(roomFurnitureDrawLayers(medievalSeat('bancos',1),{medievalAtlas:false,occupied:true}),null,'an unloaded atlas keeps the old single-layer path');
 const medieval=medievalSeat('cadeiras',1);
 assert.deepEqual(roomFurnitureDrawLayers(medieval,{medievalAtlas:false,occupied:true}).map(layer=>layer.part),['chair-back','chair-front']);
});

// drawAvatar draws the plate under scaleAround(p, spriteScale). The late pass must replay that exact transform:
// the same call sequence, and the same final screen position and size, as the immediate draw.
const recordingContext=()=>{const calls=[];const ctx={calls,globalAlpha:1,globalCompositeOperation:'source-over'};
 for(const name of ['save','restore','translate','scale'])ctx[name]=(...args)=>{calls.push([name,...args,ctx.globalAlpha,ctx.globalCompositeOperation]);};
 return ctx;};
const immediatePlate=(ctx,anchor,scale,plate,draw)=>{
 ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
 const ax=Math.round(anchor.x),ay=Math.round(anchor.y);ctx.translate(ax,ay);ctx.scale(scale,scale);ctx.translate(-ax,-ay);
 draw(plate.x,plate.y,plate.name,plate.isSelf);ctx.restore();};
const screenPoint=(calls,x,y)=>{let sx=1,tx=0,ty=0;// translate(a)·scale(s)·translate(-a) on one axis pair
 const ops=calls.filter(call=>call[0]==='translate'||call[0]==='scale');let m=[1,0,0,1,0,0];
 for(const [name,a,b] of ops){const t=name==='scale'?[a,0,0,b,0,0]:[1,0,0,1,a,b];
  m=[m[0]*t[0]+m[2]*t[1],m[1]*t[0]+m[3]*t[1],m[0]*t[2]+m[2]*t[3],m[1]*t[2]+m[3]*t[3],m[0]*t[4]+m[2]*t[5]+m[4],m[1]*t[4]+m[3]*t[5]+m[5]];}
 return {x:m[0]*x+m[2]*y+m[4],y:m[1]*x+m[3]*y+m[5],scale:m[0]};};

test('the late name plate pass replays the exact transform the plate had inside drawAvatar',()=>{
 const spriteScale=2.75,anchor={x:640.4,y:412.6};
 for(const sitting of [true,false]){
  const nameLift=Math.round((sitting?60:80)*.52+6);
  const plate={x:anchor.x,y:anchor.y-nameLift,name:'Visitante',isSelf:false};
  const drawn=[],draw=(...args)=>drawn.push(args);
  const now=recordingContext();immediatePlate(now,anchor,spriteScale,plate,draw);
  const list=[];deferNameplate(list,{anchor,...plate,alpha:1,scale:spriteScale});
  const late=recordingContext();replayNameplate(late,list[0],draw);
  assert.deepEqual(late.calls,now.calls,`same canvas calls, sitting=${sitting}`);
  assert.deepEqual(drawn[1],drawn[0],'the plate draws at the same local coordinates');
  const shown=screenPoint(late.calls,plate.x,plate.y);
  assert.equal(shown.scale,spriteScale,'the plate keeps the sprite scale');
  assert.ok(Math.abs(shown.y-(Math.round(anchor.y)+(plate.y-Math.round(anchor.y))*spriteScale))<1e-9,'its height grows with the sprite scale');
  assert.ok(shown.y<Math.round(anchor.y)-nameLift*2,`the plate sits above the head, not at the knees: ${shown.y}`);
 }
});

test('a deferred plate keeps its alpha and restores the canvas state',()=>{
 const ctx=recordingContext(),list=[];
 deferNameplate(list,{anchor:{x:10,y:20},x:10,y:-5,name:'Ana',isSelf:true,alpha:.4,scale:2});
 replayNameplate(ctx,list[0],()=>{});
 assert.equal(ctx.calls[0][0],'save');assert.equal(ctx.calls.at(-1)[0],'restore');
 assert.equal(ctx.calls[1][0],'translate','no draw state leaks before the transform');
 assert.equal(ctx.calls.find(call=>call[0]==='translate')[3],.4,'the stored alpha is applied before drawing');
});
