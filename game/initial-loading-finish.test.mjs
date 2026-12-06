import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';
import {createRevealOnce,finishStuckReveal} from './scene-loading.mjs';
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
