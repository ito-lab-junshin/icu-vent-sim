/* 人工呼吸器管理シミュレータ：集中治療医が指示を出し、遅いと急かす。
   画面（React）が window.__vent に置く状態の写しを読むだけで、計算には何も返さない */
(()=>{
const S=DOCSET,L=S.lines,box=document.createElement('div');box.id='vent-doc';
box.setAttribute('role','region');box.setAttribute('aria-label','医師の指示');
box.innerHTML='<p class="vd-how" hidden></p><div class="vd-row"><p class="vd-say" aria-live="polite"><b></b><span></span></p><div class="vd-b"></div></div>';
const how=document.createElement('button');how.type='button';how.className='doc-b';how.textContent='やり方';
const shut=document.createElement('button');shut.type='button';shut.className='doc-b vd-x';shut.textContent='閉じる';
box.querySelector('.vd-b').append(DOC.panel(),how,shut);
const elSay=box.querySelector('.vd-say'),elHow=box.querySelector('.vd-how');
let hideAt=0;
const say=(w,t)=>{elSay.querySelector('b').textContent=w==='me'?'あなた':'医師';elSay.querySelector('span').textContent=t;box.dataset.w=w;onoff(!!t);hideAt=0;};
const onoff=v=>{box.classList.toggle('on',v);document.documentElement.classList.toggle('vd-on',v);};
DOC.show=say;
const showHow=()=>{if(!task)return;elHow.textContent=task.how;elHow.hidden=false;};
how.onclick=showHow;shut.onclick=()=>onoff(false);
/* ---- 進行 ---- */
let key=null,idx=0,task=null,base=null,started=false,seen={},wait=0,ended=false,fresh=0,last=performance.now();
const pick=(()=>{const n={};return(k,a)=>a[n[k]=((n[k]??-1)+1)%a.length];})();
/* 流れの各段が済んだかどうか。c は段が始まったときの値 */
const DONE={
 gas:(v,c)=>v.bloodGases>c.bloodGases,gas2:(v,c)=>v.bloodGases>c.bloodGases,
 img:(v,c)=>v.images>c.images,
 ihold:(v,c)=>!!v.lastBreath&&v.lastBreath.index>c.breath&&v.lastBreath.holdTime>0&&v.lastBreath.totalPeep==null,
 ehold:(v,c)=>!!v.lastBreath&&v.lastBreath.index>c.breath&&v.lastBreath.totalPeep!=null,
 sed:v=>!!v.care&&v.care.sedation!=='deep',
 psv:v=>v.settings.mode==='PSV',
 prone:v=>!!v.care&&v.care.prone,
 ecmo:v=>!!v.ecmo,
 rest:(v,c)=>!!v.lung&&c.pEnd!=null&&v.lung.pEndInsp<c.pEnd-3,
 broncho:v=>!!v.care&&v.care.bronchoEffect>.02,
 suction:(v,c)=>v.events.slice(c.events).some(e=>/吸引/.test(e.label)),
};
const snap=v=>({bloodGases:v.bloodGases,images:v.images,breath:v.lastBreath?.index??-1,pEnd:v.lung?.pEndInsp??null,events:v.events.length});
/* 途中で起きた問題：開始から 20 秒の間にあったもの（その病態にもともとあるもの）は数えない */
function problems(v){const a=[...v.hints];if(v.vitals){if(v.vitals.spO2*100<85)a.push('spo2');if(v.vitals.map<60)a.push('map');}return a.filter(k=>S.react[k]);}
function begin(t){task=t;elHow.hidden=true;DOC.speak(t.say);DOC.nag.start(t.cat,t.base,{name:t.id,giveup:showHow});}
function finish(ok){DOC.nag.stop(ok);task=null;wait=3.5;elHow.hidden=true;}
function look(){
  const v=window.__vent,now=performance.now(),dt=Math.min(1,(now-last)/1000);last=now;
  if(!v||!started||document.getElementById('lab-cover')||location.hash==='#engine')return;
  const k=v.scenarioId+'|'+(v.run?1:0);
  if(key!==k||v.run!==look.run){key=k;look.run=v.run;idx=0;task=null;base=null;seen={};ended=false;wait=1.2;fresh=0;DOC.reset();DOC.hush();say('dr','');}
  if(!v.running||document.hidden||document.querySelector('.doc-d[open]'))return;
  fresh+=dt;
  const P=problems(v);
  if(fresh<20){base=new Set([...(base||[]),...P]);}
  if(task){
    const ok=task.kind==='flow'?DONE[task.id](v,task.c):!P.includes(task.id);
    if(ok){const fl=task.kind==='flow';const q=task;finish(true);if(fl){idx++;if(idx<flow().length)say('dr',pick('next',L.next));}else{seen[q.id]=now;DOC.speak(pick('fixed',L.fixed));}}
    return;
  }
  if(wait>0){wait-=dt;return;}
  /* 新しく起きた問題を先に */
  if(fresh>=20){const p=P.find(x=>!base.has(x)&&(!seen[x]||now-seen[x]>90000));
    if(p){const r=S.react[p];begin({kind:'react',id:p,say:r[0],base:r[1],cat:r[2],how:r[3]});return;}}
  const F=flow();
  if(idx<F.length){const f=F[idx];begin({kind:'flow',id:f[0],say:f[1],base:f[2],cat:f[3],how:f[4],c:snap(v)});return;}
  if(!ended){ended=true;const f=DOC.farewell(),e=L.end[v.scenarioId],r=DOC.review();DOC.speak(f||e);if(r)say('dr',(f||e)+'（'+r+'）');hideAt=now+20000;}
  else if(hideAt&&now>hideAt){onoff(false);hideAt=0;}
}
const flow=()=>S.flow[window.__vent.scenarioId]||[];
addEventListener('lab-start',()=>{started=true;});
addEventListener('DOMContentLoaded',()=>{document.body.append(box);if(!document.getElementById('lab-cover'))started=true;setInterval(look,500);});
let lt=performance.now();
setInterval(()=>{const n=performance.now(),dt=(n-lt)/1000;lt=n;const v=window.__vent;if(task&&v&&v.running&&!document.hidden&&dt<3&&!document.querySelector('.doc-d[open]'))DOC.nag.tick(dt);},250);
window.VENTDOC={get task(){return task;},get idx(){return idx;}};
})();
