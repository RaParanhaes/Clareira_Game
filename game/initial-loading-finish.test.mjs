import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';
import {createOverlayReleaseGuard,createRevealOnce,finishStuckReveal} from './scene-loading.mjs';
import {initialPreparationReady} from './initial-loading-gate.mjs';
const source=readFileSync(new URL('./main.js',import.meta.url),'utf8');

// First world: the reveal must not finish (and the bar must not reach 100%) while
// tasks, cache or lightmaps are still pending; it finishes once all of them are ready.
test('first world waits for real preparation before the 100% and the reveal',()=>{
 const reveal=source.slice(source.indexOf('function revealLoadedScene()'),source.indexOf('function clearingWorldChunkCoordinates('));
 const callbacks=[],events=[];let lightingReady=false,tasksFinished=false,cacheComplete=false;
 const context={authenticated:true,snapshotReady:true,assetsReady:true,predictionReady:true,sceneReady:false,loadingGeneration:1,
  loadingScreen:{dataset:{context:'login'}},initialSceneRevealed:false,firstWorldLoadAfterGate:false,
  window:{__clareiraInitialCacheProgress:{complete:false}},
  dimensionArrivalStartedAt:0,teleportEffects:{prepare:()=>Promise.resolve(true),finishLocalScene:()=>null},
  dimensionList:[],worldDimensionId:'surface',arrivalTravelPending:false,gameDay:{},getGameDayState:()=>({}),applySkyToDay:day=>day,currentSky:()=>({}),
  gameDayTimestampMs:()=>0,dimensionTheme:'forest',lightingRevealScheduled:false,lightingRevealStartedAt:null,performance:{now:()=>0},
  paintSceneLightmaps:()=>lightingReady,processLightmapQueue(){lightingReady=true;},updateLoadingDesign(){},updateDimensionTravel(){},resizeCanvas(){},
  draw:()=>true,setTimeout(){},requestAnimationFrame:callback=>callbacks.push(callback),
  loadingProgress:{complete:id=>events.push(id),snapshot:()=>({finished:tasksFinished})},
  markInitialLoadingComplete:()=>{events.push('mark');return true;},hideSceneLoading:()=>events.push('revealed'),
  overlayRelease:{arm(){},cancel(){}},createRevealOnce,finishStuckReveal,scheduleDimensionVisualWarmup(){},scheduleAvatarAnimationWarmup(){},roomTransition:{active:false},send(){},canvas:{focus(){}},ui:{connection:{}}};
 // The gate helpers are real functions in main.js; reuse the source of the gate.
 const gate=source.slice(source.indexOf('function initialLoadingReadyForCompletion()'),source.indexOf('function markInitialLoadingComplete()'));
 runInNewContext(`${gate};${reveal};revealLoadedScene();`,Object.assign(context,{initialPreparationReady,pendingMiniSceneTransition:null,INITIAL_LOADING_COMPLETE_HOLD_MS:0,INITIAL_LOADING_MINI_FILL_MS:0,loadingProgress:context.loadingProgress}));
 const frame=()=>{const cb=callbacks.shift();if(cb)cb();};
 // first frames: lighting pending, tasks pending -> keeps waiting, never marks completion
 frame();frame();frame();
 assert.equal(events.includes('mark'),false,'no 100% while tasks or lighting are pending');
 assert.equal(events.includes('revealed'),false,'the overlay stays up while preparation is pending');
 assert.ok(callbacks.length>0,'the finish keeps polling until the preparation is ready');
 tasksFinished=true;frame();
 assert.equal(events.includes('mark'),false,'cache still incomplete');
 lightingReady=true;
 context.window.__clareiraInitialCacheProgress.complete=true;
 frame();
 assert.ok(events.includes('mark'),'100% only after tasks, cache and lighting are all ready');
});

test('overlay deadline keeps the first world covered while preparation is still pending',()=>{
 const reveal=source.slice(source.indexOf('function revealLoadedScene()'),source.indexOf('function clearingWorldChunkCoordinates('));
 const guard=source.slice(source.indexOf('let activeReveal = null;'),source.indexOf('let lightingRevealScheduled='));
 const gate=source.slice(source.indexOf('function initialLoadingReadyForCompletion()'),source.indexOf('function markInitialLoadingComplete()'));
 const completion=source.slice(source.indexOf('function markInitialLoadingComplete()'),source.indexOf('function hideSceneLoading('));
 const callbacks=[],events=[];let lightingReady=true,tasksFinished=false;
 const context={authenticated:true,snapshotReady:true,assetsReady:true,predictionReady:true,sceneReady:false,loadingGeneration:1,
  loadingScreen:{hidden:false,dataset:{context:'login'}},initialSceneRevealed:false,firstWorldLoadAfterGate:true,
  window:{__clareiraInitialCacheProgress:{complete:false}},document:{documentElement:{classList:{remove(){}}}},
  console:{warn(){}},createOverlayReleaseGuard,createRevealOnce,finishStuckReveal,initialPreparationReady,
  clearSceneProgressWatchdog(){},
  dimensionArrivalStartedAt:0,teleportEffects:{prepare:()=>Promise.resolve(true),finishLocalScene:()=>null},
  dimensionList:[],worldDimensionId:'surface',arrivalTravelPending:false,gameDay:{},getGameDayState:()=>({}),applySkyToDay:day=>day,currentSky:()=>({}),
  gameDayTimestampMs:()=>0,dimensionTheme:'forest',lightingRevealScheduled:false,lightingRevealStartedAt:null,performance:{now:()=>0},
  paintSceneLightmaps:()=>lightingReady,processLightmapQueue(){},updateLoadingDesign(){},updateDimensionTravel(){},resizeCanvas(){},
  draw:()=>true,setTimeout(){},requestAnimationFrame(){},
  loadingProgress:{complete(){},snapshot:()=>({finished:tasksFinished})},
  loadingProgressBar:{setAttribute(){},style:{setProperty(){}}},loadingPercent:{textContent:'',hidden:true,setAttribute(){}},
  setInitialLoadingPercent(){},finishInitialMiniProgress(){},firstWorldSceneLoaded:false,
  INITIAL_LOADING_PREPARATION_LIMIT_MS:30000,
  hideSceneLoading(){events.push('revealed');context.loadingScreen.hidden=true;context.ui.shell.inert=false;},
  scheduleDimensionVisualWarmup(){},scheduleAvatarAnimationWarmup(){},roomTransition:{active:false,cancel(){}},send(){},canvas:{focus(){}},worldLocation:'clearing',
  ui:{shell:{inert:true,classList:{add(){}}},connection:{textContent:''}}};
 let timerId=0;
 const schedule=callback=>{callbacks.push(callback);return ++timerId;};
 const cancel=()=>{};
 runInNewContext(`${gate};${completion};${guard};${reveal};revealLoadedScene();`,Object.assign(context,{schedule,cancel,
  createOverlayReleaseGuard:(options)=>createOverlayReleaseGuard({...options,schedule,cancel}),
  INITIAL_LOADING_COMPLETE_HOLD_MS:0,INITIAL_LOADING_MINI_FILL_MS:0,pendingMiniSceneTransition:null,reducedMotion:true}));
 assert.equal(context.sceneReady,true,'the renderer may be ready before initial preparation finishes');
 assert.equal(callbacks.length,1,'the overlay deadline is armed after the scene becomes drawable');
 callbacks.shift()();
 assert.equal(events.includes('revealed'),false,'the deadline must not release the first-world overlay early');
 assert.equal(context.loadingScreen.hidden,false);
 assert.equal(context.ui.shell.inert,true,'input remains blocked while critical preparation is pending');
 assert.equal(callbacks.length,1,'the deadline is re-armed to release a later stuck reveal after preparation is ready');
 tasksFinished=true;
 context.window.__clareiraInitialCacheProgress.complete=true;
 callbacks.shift()();
 assert.equal(events.includes('revealed'),true,'the overlay releases once the first-world preparation is complete');
 assert.equal(context.initialSceneRevealed,true);
 assert.equal(context.firstWorldLoadAfterGate,false);
});

test('a permanently pending first-world preparation offers recovery instead of rearming forever',()=>{
 const reveal=source.slice(source.indexOf('function revealLoadedScene()'),source.indexOf('function clearingWorldChunkCoordinates('));
 const guard=source.slice(source.indexOf('let activeReveal = null;'),source.indexOf('let lightingRevealScheduled='));
 const gate=source.slice(source.indexOf('function initialLoadingReadyForCompletion()'),source.indexOf('function markInitialLoadingComplete()'));
 const completion=source.slice(source.indexOf('function markInitialLoadingComplete()'),source.indexOf('function hideSceneLoading('));
 const callbacks=[],frames=[],events=[];let now=0;
 const context={authenticated:true,snapshotReady:true,assetsReady:true,predictionReady:true,sceneReady:false,loadingGeneration:1,
  loadingScreen:{hidden:false,dataset:{context:'login',phase:'world'}},initialSceneRevealed:false,firstWorldLoadAfterGate:true,
  window:{__clareiraInitialCacheProgress:{complete:false}},document:{documentElement:{classList:{remove(){}}}},
  console:{warn(){}},createOverlayReleaseGuard,createRevealOnce,finishStuckReveal,initialPreparationReady,
  clearSceneProgressWatchdog(){},dimensionArrivalStartedAt:0,
  teleportEffects:{prepare:()=>Promise.resolve(true),finishLocalScene:()=>null},dimensionList:[],worldDimensionId:'surface',
  arrivalTravelPending:false,gameDay:{},getGameDayState:()=>({}),applySkyToDay:day=>day,currentSky:()=>({}),
  gameDayTimestampMs:()=>0,dimensionTheme:'forest',lightingRevealScheduled:false,lightingRevealStartedAt:null,
  performance:{now:()=>now},paintSceneLightmaps:()=>true,processLightmapQueue(){},updateLoadingDesign(){},
  updateDimensionTravel(){},resizeCanvas(){},draw:()=>true,setTimeout(){},requestAnimationFrame(callback){frames.push(callback);},
  loadingProgress:{complete(){},snapshot:()=>({finished:false})},loadingProgressBar:{setAttribute(){},style:{setProperty(){}}},
  loadingPercent:{textContent:'',hidden:true,setAttribute(){}},setInitialLoadingPercent(){},finishInitialMiniProgress(){},
  firstWorldSceneLoaded:false,hideSceneLoading(){events.push('revealed');context.loadingScreen.hidden=true;context.ui.shell.inert=false;},
  showLoadingFailure(message){events.push(message);context.loadingScreen.dataset.phase='error';},
  scheduleDimensionVisualWarmup(){},scheduleAvatarAnimationWarmup(){},roomTransition:{active:false,cancel(){}},
  send(){},canvas:{focus(){}},worldLocation:'clearing',ui:{shell:{inert:true,classList:{add(){}}},connection:{textContent:''}}};
 let timerId=0;const schedule=callback=>{callbacks.push(callback);return ++timerId;};const cancel=()=>{};
 runInNewContext(`${gate};${completion};${guard};${reveal};revealLoadedScene();`,Object.assign(context,{schedule,cancel,
  createOverlayReleaseGuard:options=>createOverlayReleaseGuard({...options,schedule,cancel}),
  INITIAL_LOADING_COMPLETE_HOLD_MS:0,INITIAL_LOADING_MINI_FILL_MS:0,INITIAL_LOADING_PREPARATION_LIMIT_MS:30000,
  pendingMiniSceneTransition:null,reducedMotion:true}));
 assert.equal(callbacks.length,1);
 assert.equal(frames.length,1,'the first-frame handler is queued');
 frames.shift()();
 assert.equal(frames.length,1,'pending initial preparation queues the normal finish check');
 for(let elapsed=4000;elapsed<40000&&callbacks.length;elapsed+=4000){now=elapsed;callbacks.shift()();}
 assert.equal(events.length,1,'the timeout produces one recovery message without revealing a half-prepared scene');
 assert.match(events[0],/demorando|preparo|preparação/i);
 assert.equal(context.loadingScreen.dataset.phase,'error');
 assert.equal(context.loadingScreen.hidden,false);
 assert.equal(context.ui.shell.inert,true);
 assert.equal(callbacks.length,0,'a terminal loading error stops the four-second watchdog loop');
 assert.equal(frames.length,1,'the finish check was already queued when recovery appeared');
 frames.shift()();
 assert.equal(frames.length,0,'the pending preparation loop stops behind the recovery screen');
});
