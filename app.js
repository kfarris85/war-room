/* War Room: today's games, and one full-screen comparison per game. Stats only, not betting advice. */
'use strict';
const $=s=>document.querySelector(s), app=$('#app'), esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const LG={nfl:['NFL','football/nfl'],cfb:['College football','football/college-football','&groups=80&limit=300'],nba:['NBA','basketball/nba'],cbb:['College basketball','basketball/mens-college-basketball','&groups=50&limit=400'],nhl:['NHL','hockey/nhl'],mlb:['MLB','baseball/mlb'],epl:['Premier League','soccer/eng.1'],mls:['MLS','soccer/usa.1'],ufc:['UFC'],pga:['PGA Tour']};
/* Dec 31 2026 (the owner): Retro look (black-border trading cards). Off until switched on, remembered on this device, and shared by the dashboard, War Room
   and Streak Board (same address, so the same 'mgc_retro' setting; `Retro` in each site's code, keep the three alike). Colors are under html.retro in the styles. */
const Retro=(()=>{
  const K='mgc_retro', H=document.documentElement, tc=document.querySelector('meta[name="theme-color"]'), dark=tc&&tc.content; let mem=null;
  const on=()=>{ if(mem!==null) return mem; try{ return localStorage.getItem(K)==='1'; }catch(e){ return false; } }, label=()=>on()?'On':'Off';
  function apply(){ const r=on()&&true; H.classList.toggle('retro',r); if(tc) tc.content=r?'#211915':dark;
    if(r&&!document.getElementById('retroFont')){ const l=document.createElement('link'); l.id='retroFont'; l.rel='stylesheet'; l.href='https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@400;500;600;700;800&family=Caprasimo&display=swap'; document.head.appendChild(l); }
    document.querySelectorAll('[data-retro]').forEach(b=>{ b.setAttribute('aria-pressed',String(on())); const t=b.querySelector('.ms'); if(t) t.textContent=label(); }); }
  document.addEventListener('click',e=>{ if(!(e.target.closest&&e.target.closest('[data-retro]'))) return; const v=!on(); try{ localStorage.setItem(K,v?'1':'0'); mem=null; }catch(_){ mem=v; } apply(); });
  window.addEventListener('storage',e=>{ if(e.key===K) apply(); }); window.addEventListener('pageshow',apply);
  return {on,label,apply};
})();
/* Dec 27 2026 (the owner): Keep screen on. Off until switched on, remembered on this device, and shared by the dashboard, War Room and
   Streak Board (same address, so the same 'mgc_awake' setting). The browser drops the hold whenever the page is hidden; it comes back
   when the page does. Android can refuse it (low battery, power saving): the switch says Blocked and each tap tries again. */
const Awake=(()=>{
  let lk=null, busy=false, bad=false; const K='mgc_awake', can='wakeLock' in navigator&&window.top===window;
  const on=()=>{ try{ return localStorage.getItem(K)==='1'; }catch(e){ return false; } }, label=()=>!on()?'Off':bad?'Blocked':'On';
  const paint=()=>document.querySelectorAll('[data-awake]').forEach(b=>{ b.setAttribute('aria-pressed',String(on())); const l=b.querySelector('.ms'); if(l&&l.textContent!==label()) l.textContent=label(); });
  async function sync(){
    if(!can) return; if(!on()||document.hidden){ bad=false; if(lk){ const x=lk; lk=null; x.release().catch(()=>{}); } paint(); return; }
    if(lk||busy) return; busy=true;
    try{ const x=await navigator.wakeLock.request('screen'); lk=x; bad=false; x.addEventListener('release',()=>{ if(lk===x){ lk=null; if(on()&&!document.hidden) bad=true; paint(); } }); }catch(e){ bad=!document.hidden; }
    busy=false; if(lk&&(!on()||document.hidden)) sync(); else paint();
  }
  if(can){
    document.addEventListener('click',e=>{ if(e.target.closest&&e.target.closest('[data-awake]')){ try{ localStorage.setItem(K,on()?'0':'1'); }catch(_){} bad=false; paint(); sync(); } else if(on()&&!lk) sync(); });
    document.addEventListener('visibilitychange',sync); window.addEventListener('pageshow',sync); window.addEventListener('storage',e=>{ if(e.key===K) sync(); }); sync();
  }
  return {can,on,label};
})();
const HEAD={nfl:'nfl',nba:'nba',nhl:'nhl',mlb:'mlb',cfb:'college-football',cbb:'mens-college-basketball'}, API='https://site.api.espn.com/apis/site/v2/sports/', SNAP=MR.snap||null;
const ls={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const S={DT:{},X:{},day:null,lg:ls.get('mr_lg')||'all',D:{},ev:{},slate:null,open:{},sum:{},miss:{},got:{},y:0};
const DASH=/[?&]from=dash\b/.test(location.search), EMBED=/[?&]embed=1\b/.test(location.search);  // embed: shown inside the dashboard, which brings its own header  // opened from a game card on the dashboard: Back goes there
const NOODDS=ls.get('mgc_noodds')==='1';            // the dashboard's "no odds" switch also hides them here
const get=async(u,ms=12000)=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(u,{signal:c.signal,cache:'no-cache'});if(!r.ok)throw Error(r.status);const j=await r.json(),m=/max-age=(\d+)/.exec(r.headers.get('cache-control')||'');if(m&&j&&u.startsWith(API))Object.defineProperty(j,'nextAt',{value:Date.now()+ +m[1]*1000+600});return j}finally{clearTimeout(t)}};
const ET=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(d), dayOf=t=>t.length<11?t:ET(new Date(t)), today=()=>SNAP?SNAP.day:ET(new Date());
const addDay=(d,n)=>{const x=new Date(d+'T12:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const fmtD=(d,o)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',...o}), clock=t=>t.length<11?'Time TBD':new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});

/* ---------- data */
const stale=l=>!S.D[l]||(!SNAP&&Date.now()-(S.DT[l]||0)>36e5);
async function league(l){if(!stale(l))return S.D[l];try{const d=SNAP?SNAP.lg[l]:await get(MR.base+l+'.json',20000);if(!d)throw Error('no data');S.D[l]=d;S.DT[l]=Date.now();applyInj()}catch(e){if(!S.D[l])throw e;S.DT[l]=Date.now()-33e5}return S.D[l]}
/* the dashboard checks NFL and NBA injuries every few minutes, so use its list over the one saved with the stats */
const NFLP={QB:30,LT:6,OT:6,CB:6,DE:6,EDGE:6,LB:5,S:5,DT:4,G:3,C:3};
async function injNow(){if(SNAP)return;const pk=NOODDS?0:picksNow();try{await injLoad()}catch(e){}await pk}
async function injLoad(){const had=S.X.sim;xfile('sim','season_sim.json',36e5).then(()=>{if(!had&&!route().how)render()}).catch(()=>{});try{await xfile('inj','injuries.json',3e5);applyInj()}catch(e){}}
function applyInj(){const I=S.X.inj&&S.X.inj.d;if(!I)return;for(const l of['nfl','nba']){const D=S.D[l],P=I[l]&&I[l].players;if(!D||!P||!Object.keys(P).length)continue;const by={};for(const x of Object.values(P))if(x.status!=='Active')(by[x.teamId]??=[]).push([x.name,x.pos,x.status]);
  for(const[i,t]of Object.entries(D.teams)){const w=x=>((t.reg||{})[x[0]]||0)+(l==='nfl'?NFLP[x[1]]||0:0);t.inj=(by[i]||[]).sort((x,y)=>w(y)-w(x))}}}
/* regulars who are hurt: the ones worth a line on the card */
const HST=x=>/reserve/i.test(x)?'on injured reserve':/day.to.day/i.test(x)?'day to day':low(x);
const keyInj=t=>(t.inj||[]).filter(x=>t.reg&&t.reg[x[0]]);
const hurtTxt=(t,n)=>{const k=keyInj(t);return k.length?`<b>${esc(t.abbr)}</b> ${k.slice(0,n).map(x=>`${esc(x[0])} ${esc(HST(x[2]))}`).join(', ')}${k.length>n?`, ${k.length-n} more`:''}`:''};
/* Jan 1 2027: the picks come straight from the dashboard's own file, so both sites always show the same pick, % and model score. slate.json (rebuilt 4 times a day) is the backup for the win chance. */
const PT=l=>['nfl','cfb','nba','cbb'].includes(l),NN=x=>x==null||x===''||isNaN(+x)?null:+x,nk=x=>String(x||'').toLowerCase().replace(/\([^)]*\)|[^a-z0-9& ]/g,'').trim();
async function picksNow(){await Promise.allSettled([xfile('picks','picks.json',3e5),xfile('evl','model_eval.json',36e5)]);applyPicks()}
const LGN={cfb:'College football',cbb:'College basketball'},lgn=l=>LGN[l]||l.toUpperCase();
const isT=(g,w,n)=>{const e=g[w],t=(S.D[g.lg]&&S.D[g.lg].teams[e.id])||{},x=nk(n),N=[e.abbr,e.short,e.name,t.abbr,t.short,t.name].filter(Boolean).map(nk);return!!x&&(N.includes(x)||(g.lg==='nfl'&&N.some(q=>q.endsWith(' '+x)))||(g.lg==='cfb'&&x.length>3&&N.some(q=>q.startsWith(x+' ')&&q.split(' ').length-x.split(' ').length<3&&!/^(state|tech|a&m|southern|central)/.test(q.slice(x.length+1)))))};
/* college football's score is re-cut to the model's own total, as the dashboard does when it loads the file */
function projOf(l,x){const p=x.proj;if(!p||p.length!==2||NN(p[0])==null||NN(p[1])==null)return null;const d=p[1]-p[0],T=+x.fTotal;return l==='cfb'&&T>0&&Math.abs(d)<T?[Math.round((T-d)*5)/10,Math.round((T+d)*5)/10]:[+p[0],+p[1]]}
function applyPicks(){const P=S.X.picks&&S.X.picks.d&&S.X.picks.d.leagues;if(!P||NOODDS)return;for(const g of Object.values(S.ev).flat()){const L=P[g.lg]&&P[g.lg].games;if(!L||g.pk)continue;const d=dayOf(g.t),near=x=>Math.abs(new Date(x.date)-new Date(d))<1.5*864e5;
  const c=L.filter(x=>!x.id&&near(x)).map(x=>({x,n:isT(g,'h',x.home)+isT(g,'a',x.away),r:isT(g,'h',x.away)+isT(g,'a',x.home)})).filter(q=>q.n+q.r).sort((a,b)=>Math.max(b.n,b.r)-Math.max(a.n,a.r)||Math.abs(new Date(a.x.date)-new Date(d))-Math.abs(new Date(b.x.date)-new Date(d)));
  const byId=L.find(x=>x.id&&String(x.id)===String(g.id)),x=byId||(c[0]&&(Math.max(c[0].n,c[0].r)===2||/nfl|cfb/.test(g.lg))?c[0].x:null);if(!x||x.early&&g.st!=='pre'||(x.pick!==x.home&&x.pick!==x.away))continue;
  const f=isT(g,'h',x.away)||isT(g,'a',x.home)?!(isT(g,'h',x.home)||isT(g,'a',x.away)):false,side=n=>n===x.home?(f?'a':'h'):n===x.away?(f?'h':'a'):null,w=NN(x.win),dr=NN(x.draw);
  const sp=/^(.*\S)\s+([+-]?\d+(?:\.\d+)?)$/.exec(x.spreadPick||''),ln=/^(.*\S)\s+([+-]?\d+(?:\.\d+)?)$/.exec(x.line||''),sg=f?-1:1,xp=projOf(g.lg,x),mm=xp?sg*(xp[1]-xp[0]):NN(x.margin)!=null?sg*x.margin:null,lsd=n=>side(n)||(isT(g,'h',n)?'h':isT(g,'a',n)?'a':null),ls=ln&&lsd(ln[1]);
  g.pk={er:!!x.early,s:side(x.pick),w,dr,v:NN(x.vegas),own:x.followed&&x.modelPick?side(x.modelPick):null,ow:NN(x.modelWin),pm:NN(x.pm),sp:sp&&lsd(sp[1])?[lsd(sp[1]),+sp[2]]:null,cv:NN(x.cover),ft:NN(x.fTotal),tot:NN(x.total),ln:!!x.lean,proj:xp?(f?[...xp].reverse():xp):null,mm,vm:ls?(ls==='h'?-1:1)*+ln[2]:/^(pk|pick|even)/i.test(x.line||'')?0:null,
    m3:x.mkt3?(f?[...x.mkt3].reverse():x.mkt3):null,p3:x.probs?(f?[...x.probs].reverse():x.probs):null};
  if(w!=null){g.p=g.pk.s==='h'?w:100-w-(dr||0);g.dr=dr}if(g.pk.proj)g.proj=g.pk.proj}}
/* the pick with its record: how teams shown at this win % have done (the dashboard's model_eval.json, 'shown'). Up to 80 games: a square each. More: one bar. */
const evl=l=>S.X.evl&&S.X.evl.d&&S.X.evl.d.leagues&&S.X.evl.d.leagues[l];
function pkRec(l,w){const L=(evl(l)||{}).shown;if(!L||w==null)return'';const b=Math.min(90,Math.floor(Math.round(w)/10)*10);if(b<50)return'';const z=L.find(x=>x.b===b)||{w:0,n:0},at=b===90?'at 90% or more':`at ${b} to ${b+9}%`;
  if(z.n<10)return`<span>${z.n?`Only ${z.n}`:'No'} graded ${lgn(l)} game${z.n===1?'':'s'} ${at} so far</span>`;
  return`${z.n<=80?`<span class="sq${z.n>32?' s':''}" aria-hidden="true">${'<i class="w"></i>'.repeat(z.w)}${'<i></i>'.repeat(z.n-z.w)}</span>`:`<span class="rb" aria-hidden="true"><i style="width:${(100*z.w/z.n).toFixed(1)}%"></i></span>`}<span>${lgn(l)} teams ${at} have won <b>${z.w.toLocaleString()} of ${z.n.toLocaleString()}</b> this season</span>`}
const sgn=v=>v>0?'+'+v:v<0?'\u2212'+Math.abs(v):'even';
/* Jan 1 2027: a side on the over/under only where the model publishes one (x.lean); the rest show the model's total beside the line */
function pickBox(g,A,H){const k=g.pk;if(!k||!k.s||k.w==null||NOODDS)return'';const T={a:A,h:H},t=T[k.s],o=T[k.s==='a'?'h':'a'],sc=g.st!=='pre'&&g.a.sc!=null&&g.h.sc!=null,d=sc?(k.s==='h'?g.h.sc-g.a.sc:g.a.sc-g.h.sc):0,res=x=>g.st!=='post'||x===0?'':x>0?' \u2713':' \u2717',cl=x=>x>0?'good':x<0?'bad':'';
  const say=g.st==='post'&&sc?d?`<b class="${cl(d)}">${d>0?'\u2713 Right':'\u2717 Wrong'}. ${esc(t.short)} ${d>0?'won':'lost'} by ${Math.abs(d)}</b>`:'<b>Ended tied</b>':g.st==='in'&&sc?`<b class="${cl(d)}">${d>0?`Ahead by ${d}`:d<0?`Behind by ${-d}`:'Tied'} now</b>`:`<b>${k.own&&k.own!==k.s?`Model alone: ${esc(T[k.own].short)}${k.ow!=null?` ${Math.round(k.ow)}%`:''}`:k.v==null?'From the model. No Vegas line yet':k.dr==null&&Math.round(k.v)<50?`Model\u2019s own pick. Vegas has ${esc(o.short)} at ${Math.round(100-k.v)}%`:'Vegas and the model agree'}${k.dr!=null?`. Draw ${Math.round(k.dr)}%`:''}</b>`;
  const c=[],cell=(l,m,s,q)=>c.push(`<span><small>${l}</small><b class="${q||''}">${m}</b><small>${s||''}</small></span>`);
  if(k.sp){const q=sc?(k.sp[0]==='h'?g.h.sc-g.a.sc:g.a.sc-g.h.sc)+k.sp[1]:0;cell('Spread pick',`${esc(T[k.sp[0]].abbr)} ${sgn(k.sp[1])}${res(q)}`,sc&&g.st==='in'?q>0?`Covering by ${+q.toFixed(1)}`:q<0?`Short by ${+(-q).toFixed(1)}`:'Right on the line':k.cv?`${Math.round(k.cv)}% to cover`:'',sc?cl(q):'')}
  else if(k.vm!=null)cell('Line',k.vm?`${esc((k.vm>0?H:A).abbr)} ${sgn(-Math.abs(k.vm))}`:'Even',k.mm!=null?`Model ${esc((k.mm>0?H:A).abbr)} by ${Math.abs(k.mm).toFixed(1)}`:'');
  if(k.ft!=null&&k.tot!=null){const u=!k.ln||k.ft===k.tot?'':k.ft>k.tot?'Over':'Under',n=sc?g.a.sc+g.h.sc:0,q=sc&&u?(u==='Over'?n-k.tot:k.tot-n):0;cell('Over/under',`${u} ${k.tot}${res(q)}`,sc?`${u?'':`Model ${+k.ft.toFixed(PT(g.lg)?1:2)}, `}${n} ${g.st==='in'?'so far':'scored'}`:`Model ${+k.ft.toFixed(PT(g.lg)?1:2)}`,g.st==='post'?cl(q):'')}
  if(k.proj){const f=v=>PT(g.lg)?Math.round(v):(+v).toFixed(1),z=k.proj,e=PT(g.lg)&&Math.round(z[0])===Math.round(z[1])&&Math.abs(z[0]-z[1])>=.1;cell('Model score',`${e?(+z[0]).toFixed(1):f(z[0])}\u2013${e?(+z[1]).toFixed(1):f(z[1])}`,`${esc(A.abbr)}\u2013${esc(H.abbr)}`)}
  return`<div class="pk ${k.s}"><div class="pt"><span class="pv"><small>${esc(t.short)}</small><b>${Math.round(k.w)}%</b><small>${g.st==='pre'?'to win':'before the game'}</small></span><span class="pr2">${say}${k.er&&g.st==='pre'?`<span>${pickWhen(g,1)}</span>`:pkRec(g.lg,k.w)}</span></div>${c.length?`<div class="pc3">${c.join('')}</div>`:''}</div>`}
/* Jan 1 2027: a game whose model pick isn't posted yet gets the same box, filled from the Vegas line (its cut taken out) and labeled Vegas; with no line yet, the season-stats edge */
const PKAT={nba:g=>[(new Date(g.t)-new Date(dayOf(g.t)+'T00:00Z'))/36e5<22?'T16:10Z':'T21:10Z',0],cbb:()=>['T14:15Z',0],nhl:()=>['T15:20Z',0]},PKEV={nba:['T03:15Z',0],cbb:['T23:50Z',-1],nhl:['T03:25Z',0]};   // when each daily model posts (UTC; the dashboard's "# clock:" lines), and the day before or the same day. PKEV: the early picks the night before
function pickWhen(g,er){if(g.st!=='pre')return'No model pick for this game';const f=PKAT[g.lg];if(!f)return'Model pick not posted yet';const at=([h,o])=>{const t=new Date(dayOf(g.t)+h);t.setUTCDate(t.getUTCDate()+o);return t},ev=PKEV[g.lg],e=ev&&at(ev),n=Date.now();let t=at(f(g));
  const w=t=>{const d=ET(t),hr=t.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});return`${d===today()?'':fmtD(d,{weekday:'short'})+' '}around ${hr}`};
  if(er)return t<n?'Early pick, made the night before':`Early pick. The final one posts ${w(t)}`;if(e&&e>n)return`Early pick posts ${w(e)}`;
  return t<n?n-t<54e5?'Model pick posts soon':'Model pick not posted yet':`Model pick posts ${w(t)}`}
function vegasBox(g,A,H,E){if(NOODDS)return'';const T={a:A,h:H},pre=g.st==='pre',sc=!pre&&g.a.sc!=null&&g.h.sc!=null,m=g.ml,q=x=>x<0?-x/(100-x):100/(100+x),c=[],cell=(l,b,x)=>c.push(`<span><small>${l}</small><b>${b}</b><small>${x||''}</small></span>`);let s,big,sub,say,ev;
  if(g.p!=null){const a=100-g.p-(g.dr||0);s=g.p>=a?'h':'a';big=Math.round(Math.max(g.p,a))+'%';sub=pre?'to win':'before the game';say='From the model'}
  else if(m){const P=m.map(x=>x==null?0:q(x)),z=P[0]+P[1]+P[2];s=P[1]>=P[0]?'h':'a';big=Math.round(100*Math.max(P[0],P[1])/z)+'%';sub=pre?'to win, Vegas':'Vegas, pregame';say=pickWhen(g)}
  else if(E){const n=netOf(g,E);ev=Math.abs(n)<EVEN[g.lg];s=n>0?'h':'a';const[v,...u]=amt(n,E.D).split(' ');big=ev?'Even':v;sub=ev?'on season stats':u.join(' ')+' better on stats';say=pickWhen(g)}else return'';
  const d=sc?(s==='h'?1:-1)*(g.h.sc-g.a.sc):0,now=!sc?'':g.st==='post'?`${esc(T[s].short)} ${d>0?'won by '+d:d<0?'lost by '+-d:'tied'}`:d>0?`Ahead by ${d} now`:d<0?`Behind by ${-d} now`:'Tied now';
  if(g.sp!=null)cell('Line',g.sp?`${esc((g.sp<0?H:A).abbr)} ${sgn(-Math.abs(g.sp))}`:'Even','Vegas');if(g.tot)cell('Over/under',g.tot,'Vegas');if(m)cell('Moneyline',`${sgn(m[s==='h'?1:0])}`,`${esc(T[s].abbr)}, ${esc(T[s==='h'?'a':'h'].abbr)} ${sgn(m[s==='h'?0:1])}`);
  return`<div class="pk ${ev?'ev':s}"><div class="pt"><span class="pv"><small>${ev?'Both teams':esc(T[s].short)}</small><b>${big}</b><small>${sub}</small></span><span class="pr2"><b>${now||say}</b><span>${now?say:g.p!=null?'':m?'Showing the Vegas chance until then':'No Vegas line yet'}</span></span></div>${c.length?`<div class="pc3">${c.join('')}</div>`:''}</div>`}
/* the pick sheet: every game on one list, biggest model-vs-Vegas gap first. Points where there is a point spread; win chance (away/home lead, halved) for hockey, baseball and soccer */
function gapOf(g){const k=g.pk;if(!k)return null;if(PT(g.lg))return k.mm==null||k.vm==null?null:{v:k.vm,m:k.mm};
  if(k.m3&&k.p3)return{v:(k.m3[2]-k.m3[0])/2,m:(k.p3[2]-k.p3[0])/2,vw:Math.max(k.m3[0],k.m3[2]),mw:Math.max(k.p3[0],k.p3[2])};
  const pm=k.own?100-k.ow:k.pm;if(k.v==null||pm==null||k.dr!=null)return null;const q=x=>(k.s==='h'?x:100-x)-50;return{v:q(k.v),m:q(pm),vw:Math.max(k.v,100-k.v),mw:Math.max(pm,100-pm)}}
function sheetOf(l,ev){const R=ev.filter(g=>g.lg===l).map(g=>({g,q:gapOf(g)})),X=R.filter(r=>r.q).map(r=>({...r,d:Math.abs(r.q.v-r.q.m),sp:r.q.v*r.q.m<0})).sort((a,b)=>b.d-a.d||(a.g.t<b.g.t?-1:1)),no=R.length-X.length,pt=PT(l),e=evl(l)||{};
  if(!X.length)return'';
  const M=Math.max(pt?10:12,...X.flatMap(r=>[Math.abs(r.q.v),Math.abs(r.q.m)]))*1.06,x=v=>(50+50*v/M).toFixed(1),k=X.filter(r=>r.sp).length,all=S.open['s'+l]||X.length<=22,ab=(g,w)=>esc(team(g,w).abbr);
  const row=({g,q,d,sp})=>{const by=(v,w)=>Math.abs(v)<.05?'even':`${ab(g,v>0?'h':'a')} ${pt?+Math.abs(v).toFixed(1):Math.round(w)+'%'}`,lo=Math.min(q.v,q.m),sc=g.st!=='pre'&&g.a.sc!=null;
    return`<button class="sr${sp?' sp':''}" data-go="#/${l}/${g.id}"><span class="sn"><b>${ab(g,'a')}</b><b>${g.neu?'vs':'at'} ${ab(g,'h')}</b>${sc?`<small>${g.st==='in'?'Live ':'Final '}${g.a.sc}\u2013${g.h.sc}</small>`:''}</span><span class="sm"><span class="ax" aria-hidden="true"><i class="ze"></i><i class="sg" style="left:${x(lo)}%;width:${(50*d/M).toFixed(1)}%"></i><i class="ve" style="left:${x(q.v)}%"></i><i class="mo" style="left:${x(q.m)}%"></i></span><span class="sl"><span>Model <b>${by(q.m,q.mw)}</b></span><span>Vegas <b>${by(q.v,q.vw)}</b></span></span></span><span class="sd">${+d.toFixed(1)}</span></button>`};
  return`<section><div class="lgh"><h2>${LG[l][0]}</h2><span class="mute">The model takes the other team in <b class="or">${k} of ${X.length}</b>. Gap in ${pt?'points':'win chance'}</span></div><div class="sheet">${(all?X:X.slice(0,20)).map(row).join('')}</div>${all?'':`<button class="more" data-more="s${l}">Show all ${X.length} games</button>`}
  <p class="note" style="margin-top:10px">${pt&&e.ats?`${lgn(l)} spread picks this season: ${e.ats.w.toLocaleString()} right, ${e.ats.l.toLocaleString()} wrong. `:''}${no?`${no} more ${no===1?'game has':'games have'} no pick or no line yet.`:''}</p></section>`}
const homeH=()=>'#/'+(S.sheet?'sheet/':'')+(S.day||today());
async function slate(){if(S.slate)return S.slate;try{S.slate=SNAP?SNAP.slate:await get(MR.base+'slate.json')}catch(e){S.slate={games:[]}}return S.slate}
const num=v=>{const n=parseFloat(v);return isNaN(n)?null:n};
/* both sides' moneyline as numbers, [away, home] (soccer adds the draw) */
const mlOf=m=>{if(!m)return null;const f=w=>{const x=(m[w]||{}).close||(m[w]||{}).open||{},v=/^even$/i.test(x.odds||'')?100:parseFloat(x.odds);return Math.abs(v)>=100?v:null},a=f('away'),h=f('home');return a==null||h==null?null:[a,h,f('draw')]};
function norm(l,e){const c=e.competitions[0],st=(c.status||e.status),ty=st.type||{},o=(c.odds||[]).find(x=>x&&(x.spread!=null||x.overUnder!=null))||{};
  const tm=w=>{const x=c.competitors.find(q=>q.homeAway===w)||{},t=x.team||{},r=(x.records||[]).find(q=>q.type==='total'||q.name==='overall')||(x.records||[])[0];
    return{id:String(t.id||''),abbr:t.abbreviation,name:t.displayName,short:t.shortDisplayName||t.name,color:t.color,alt:t.alternateColor,logo:t.logo,rec:r&&r.summary,rank:x.curatedRank&&x.curatedRank.current<26?x.curatedRank.current:null,sc:num(x.score),prob:(p=>p&&p.athlete?{id:String(p.athlete.id||p.playerId),n:p.athlete.displayName,rec:p.record||''}:null)((x.probables||[])[0])}};
  return{lg:l,id:e.id,t:e.date,st:ty.state||'pre',det:ty.shortDetail||ty.detail||'',h:tm('home'),a:tm('away'),sp:o.spread??null,tot:o.overUnder??null,ml:mlOf(o.moneyline),neu:!!c.neutralSite,ven:c.venue&&c.venue.fullName,city:c.venue&&c.venue.address&&[c.venue.address.city,c.venue.address.state].filter(Boolean).join(', '),tv:((c.broadcasts||[])[0]||{names:[]}).names.join(', ')||null,ttl:((c.notes||[])[0]||{}).headline||null}}
/* one missed request isn't ESPN being down: ask twice, remember which leagues missed, and retry soon */
const get2=async u=>{try{return await get(u)}catch(e){if(e.name==='AbortError')throw e;await new Promise(r=>setTimeout(r,1200));return get(u)}};
/* a stalled signal shouldn't leave the page empty: after 4 s the saved schedule goes up, and the live scores replace it when they land */
async function board(l,day){const k=l+day,had=S.got[k];delete S.got[k];if(had&&Date.now()-had.at<15000)return had.j;
  let late=false;const live=get2(API+LG[l][1]+'/scoreboard?dates='+day.replace(/-/g,'')+(LG[l][2]||''));live.then(j=>{if(late){S.got[k]={j,at:Date.now()};NX[k]=0}},()=>{});
  return Promise.race([live,new Promise((_,no)=>setTimeout(()=>{late=true;no(Error('slow'))},4000))])}
/* only: the leagues to ask about (the ones with a game on); the rest keep what they have */
const NX={},OK={};
async function loadDay(day,only){const sl=(await slate()).games, out=[], miss=[],t0=Date.now();only=S.ev[day]&&only;
  const xs=SNAP?[]:Object.keys(XL).map(async l=>{if(only&&!only.has(l)){out.push(...(S.ev[day]||[]).filter(x=>x.lg===l));return}try{out.push(...await(l==='ufc'?ufcDay:pgaDay)(day))}catch(e){const had=(S.ev[day]||[]).filter(x=>x.lg===l);out.push(...had)}});
  await Promise.all([...xs,...ESPNL.map(async l=>{const k=l+day;if(only&&!only.has(l)){if((S.miss[day]||[]).includes(l))miss.push(l);out.push(...(S.ev[day]||[]).filter(x=>x.lg===l));return}let g=null;const back=sl.filter(x=>x.lg===l&&dayOf(x.t)===day);
    if(!SNAP)try{const j=await board(l,day),now=Date.now();NX[k]=now+Math.max(3000,Math.min(15000,(j.nextAt||now+12000)-now));g=(j.events||[]).filter(e=>ET(new Date(e.date))===day).map(e=>norm(l,e))}catch(e){miss.push(l);NX[k]=Date.now()+8000;const had=(S.ev[day]||[]).filter(x=>x.lg===l);if(had.length)g=had}
    if(!g)g=back.map(x=>({lg:l,id:x.id,t:x.t,st:x.st,det:'',h:{id:x.h,sc:x.hs??null},a:{id:x.a,sc:x.as??null},sp:x.sp,tot:x.tot,neu:!!x.neu}));
    for(const x of g){const m=sl.find(y=>y.lg===l&&(y.id===x.id||(dayOf(y.t)===day&&[y.h,y.a].sort().join()===[x.h.id,x.a.id].sort().join())));if(m){const f=m.h!==x.h.id;if(m.p!=null){x.p=f?100-m.p-(m.dr||0):m.p;x.dr=m.dr}if(m.proj)x.proj=f?[...m.proj].reverse():m.proj;x.sp??=m.sp==null?null:f?-m.sp:m.sp;x.tot??=m.tot}}
    out.push(...g)})]);
  if((OK[day]||0)>t0)return S.ev[day];OK[day]=t0;S.ev[day]=out;S.miss[day]=miss;applyPicks();return out}
const team=(g,w)=>{const t=(S.D[g.lg]&&S.D[g.lg].teams[g[w].id])||{},e=g[w];return{...t,...Object.fromEntries(Object.entries(e).filter(([,v])=>v!=null)),rec:e.rec||(t.form&&t.form.rec.all)||t.rec||'',color:e.color||t.color,alt:e.alt||t.alt,short:t.short||e.short||e.abbr||'TBD',name:t.name||e.name||'TBD',abbr:e.abbr||t.abbr||'TBD',has:!!t.m}};

/* ---------- color: keep both teams readable on this surface and clearly different from each other */
const lin=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4, gam=c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055;
function lab(h){const[r,g,b]=[0,2,4].map(i=>lin(parseInt(h.substr(i,2),16)/255)),l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);return[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]}
function hex([L,a,b]){const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;return[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(v=>Math.round(255*Math.min(1,Math.max(0,gam(Math.max(0,v))))).toString(16).padStart(2,'0')).join('')}
const okHex=c=>/^[0-9a-f]{6}$/i.test(c||''), hashC=s=>hex([.5,.11*Math.cos([...s].reduce((a,c)=>a*31+c.charCodeAt()|0,7)),.11*Math.sin([...s].reduce((a,c)=>a*31+c.charCodeAt()|0,7))]);
function fit(c){const x=lab(c);x[0]=Math.max(x[0],.64);return hex(x)}
function pair(A,H){const c=t=>{const l=[t.color,t.alt].filter(okHex).filter(x=>{const L=lab(x)[0];return L<.96});return l.length?l:[hashC(t.abbr||'x')]},h0=c(H),a0=c(A),D=(p,q)=>{const x=lab(p),y=lab(q);return 100*Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2])};
  let best=null;for(const[i,h]of h0.entries())for(const[j,a]of a0.entries()){const p=fit(a),q=fit(h),d=D(p,q),s=Math.min(d,24)-(i*5+j*3);if(!best||s>best.s)best={s,d,a:p,h:q}}
  if(best.d<15){const x=lab(best.a);x[0]=.88;x[1]*=.35;x[2]*=.35;best.a=hex(x);if(D(best.a,best.h)<15){const y=lab(best.h);y[0]=.64;best.h=hex(y)}}
  const on=c=>{const L=[0,2,4].map(i=>lin(parseInt(c.substr(i,2),16)/255)),y=.2126*L[0]+.7152*L[1]+.0722*L[2];return 1.05/(y+.05)>=4.5?'#fff':'#15202A'};
  return`--a:#${best.a};--h:#${best.h};--at:${on(best.a)};--ht:${on(best.h)}`}
const logo=t=>`<span class="logo" style="background:#${okHex(t.color)?t.color:hashC(t.abbr)}">${esc(t.abbr)}${t.logo&&!SNAP?`<img src="${esc(t.logo)}" alt="" loading="lazy" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">`:''}</span>`;

/* ---------- the comparison itself */
const low=x=>/^\d/.test(x)?x:x.toLowerCase(), ORD=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');
const EVEN={nfl:.25,nba:.3,cbb:.4,cfb:.6,nhl:.03,mlb:.08,epl:.06,mls:.06};
function edges(g){const D=S.D[g.lg],A=D&&D.teams[g.a.id],H=D&&D.teams[g.h.id];if(!A||!H)return null;
  const u=D.units.map(u=>{const a=A.u[u.key],h=H.u[u.key];if(!Array.isArray(a)||!Array.isArray(h))return null;const d=h[0]-a[0];return{...u,ar:a[1],hr:h[1],d,w:Math.abs(d)<EVEN[g.lg]?'':d>0?'h':'a'}}).filter(Boolean);
  return u.length?{u,tot:u.reduce((s,x)=>s+x.d,0),max:Math.max(...u.map(x=>Math.abs(x.d))),a:u.filter(x=>x.w==='a').length,h:u.filter(x=>x.w==='h').length,D,A,H}:null}
const amt=(v,D)=>{const n=Math.abs(v),x=D.edge==='points'?n.toFixed(1):n.toFixed(2);return x+' '+(x==='1.0'||x==='1.00'?D.edge.slice(0,-1):D.edge)};
const pl=(t)=>/[^s]s$/.test(t.short)||/(Jazz|Heat|Magic|Thunder|Wild|Lightning|Avalanche|Kraken|Mammoth|Sox)$/.test(t.short);
const isare=t=>S._pro&&pl(t)?'are':'is', the=t=>S._pro?'the '+t.short:t.short, cap=x=>x[0].toUpperCase()+x.slice(1), mins=x=>String(x).replace(/^-(?=[\d.])/,'\u2212');
/* "Bears lead 2 areas, Bills 1, and 2 are even" */
function tally(E,A,H){const n=E.u.length,ev=n-E.a-E.h;if(E.a===n||E.h===n)return`${cap(the(E.a?A:H))} lead${S._pro&&pl(E.a?A:H)?'':'s'} ${n===2?'both':'all '+n} areas`;if(E.a===E.h)return E.a?`Split: ${E.a} ${E.a>1?'areas':'area'} each${ev?`, ${ev} even`:''}`:'Even across the board';
  const[w,l,x,y]=E.a>E.h?[A,H,E.a,E.h]:[H,A,E.h,E.a];return`${cap(the(w))} lead${S._pro&&pl(w)?'':'s'} ${x} ${x>1?'areas':'area'}${y?`, ${l.short} ${y}`:''}${ev?`${y?', and':','} ${ev} ${ev>1?'are':'is'} even`:''}`}

/* ---------- schedule page */
function missed(){const m=S.miss[S.day]||[],n=m.map(l=>LG[l][0]);if(!m.length)return'';if(navigator.onLine===false)return'You\u2019re offline, so these are saved scores.';
  return m.length===ESPNL.length?'Couldn\u2019t reach ESPN just now, usually a weak signal, so these are saved. Trying again.':`${n.length>2?n.length+' leagues\u2019':n.join(' and ')} scores didn\u2019t load just now. Trying again.`}
function status(g){if(g.st==='in')return`<b class="live">${esc(g.det||'Live')}</b>`;if(g.st==='post')return`<b>${esc(g.det||'Final')}</b>`;return`<b>${clock(g.t)}</b>`}
const HOMEW=g=>/nfl|cfb|mlb|epl|mls/.test(g.lg)?'field':g.lg==='nhl'?'ice':'court';
const netOf=(g,E)=>E.tot+(g.neu?0:E.D.home||0);
const srank=t=>t.rk?`${t.rec?', ':''}stats ${ORD(t.rk[1])}`:'';
/* playoff stakes (NFL): from the dashboard's nightly season sim. Tag = the biggest swing for any team; v = [odds if home wins, odds if away wins] */
const SLAB={playoff:'playoffs',divWin:'division',seed1:'#1 seed'}, SAB=t=>({LA:'LAR',WAS:'WSH'})[t]||t, SP=v=>v>=99.95?'100%':v>99?'>99%':v>0&&v<1?'<1%':Math.round(v)+'%';
function stakes(g){if(g.lg!=='nfl'||g.st==='post')return null;const R=S.X.sim&&S.X.sim.d&&S.X.sim.d.root,x=R&&(R.games||[]).find(q=>q.id===g.id);if(!x||!x.stakes)return null;
  return{x,L:Object.entries(x.fx).flatMap(([t,m])=>Object.entries(m).map(([k,v])=>({t,k,v,d:Math.abs(v[0]-v[1]),own:t===x.home||t===x.away}))).sort((a,b)=>b.d-a.d)}}
function stakeLine(g){const s=stakes(g);if(!s)return'';const x=s.x,f=s.L.find(q=>q.own&&q.d>=5)||s.L.find(q=>q.d>=5);let t='';
  if(f){const i=f.t===x.away?1:0;t=f.own?`: <b>${SAB(f.t)}</b> ${SLAB[f.k]} ${SP(f.v[i])} with a win, ${SP(f.v[1-i])} with a loss`:`: <b>${SAB(f.t)}</b> ${SLAB[f.k]} ${SP(f.v[0])} if ${SAB(x.home)} wins, ${SP(f.v[1])} if ${SAB(x.away)} does`}
  return`<div class="foot">Playoff stakes <b>${esc(x.stakes)}</b>${t}</div>`}
function stakeBox(g){const s=stakes(g);if(!s)return'';const x=s.x,L=s.L.filter(q=>q.own||q.d>=2).slice(0,10);
  return`<div class="box stk"><h3 class="h3">Playoff stakes: ${esc(x.stakes)}</h3>${L.length?`<table><thead><tr><th>Odds</th><th>${SAB(x.away)} wins</th><th>${SAB(x.home)} wins</th></tr></thead><tbody>${L.map(q=>`<tr><td><b>${SAB(q.t)}</b> ${SLAB[q.k]}</td><td>${SP(q.v[1])}</td><td>${SP(q.v[0])}</td></tr>`).join('')}</tbody></table>`:'<p>This result doesn\u2019t move any team\u2019s playoff odds.</p>'}<p class="note">From your dashboard\u2019s nightly run of ${(S.X.sim.d.root.runs||1e5).toLocaleString()} seasons, with the NFL\u2019s tiebreakers.</p></div>`}
function card(g){const A=team(g,'a'),H=team(g,'h'),E=edges(g),pb=pickBox(g,A,H)||vegasBox(g,A,H,E),sc=g.st!=='pre'&&g.a.sc!=null,ap=g.p!=null&&!NOODDS?100-g.p-(g.dr||0)-1e-6:null,pre=g.st==='pre'&&ap!=null&&!pb,
  row=(t,o,p)=>`<div class="tm ${g.st==='post'&&sc&&t.sc<o.sc?'lost':''}">${logo(t)}<div><strong>${t.rank?t.rank+' ':''}${esc(t.short)}</strong><small>${esc(t.rec)}${srank(t)}</small></div><span class="sc${pre?' pc':''}">${sc?t.sc:pre?pc(p):''}</span></div>`;
  let say='';if(ap!=null&&!pb){const w=Math.max(ap,g.p,g.dr||0),n=Math.abs(ap-g.p)<1?'an even game':w===g.dr?`draw ${pc(g.dr)}`:`${ap>g.p?A.abbr:H.abbr} ${pc(w)}`;say=`Win chance${g.st==='pre'?'':' before the game'}: <b>${esc(n)}</b>${g.dr&&w!==g.dr&&g.st==='pre'?`, draw ${pc(g.dr)}`:''}. `}
  if(E){S._pro=/nfl|nba|nhl|mlb/.test(g.lg);const net=netOf(g,E),big=[...E.u].sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))[0],bt=big.d>0?H:A;say+=`Season stats: ${Math.abs(net)<EVEN[g.lg]?'<b>dead even</b>':`<b>${esc((net>0?H:A).abbr)} by ${amt(net,E.D)}</b>`}${g.neu?'':`, counting home ${HOMEW(g)}`}. Biggest gap: ${esc(low(big.label))}, <b>${esc(bt.abbr)} ${amt(big.d,E.D).split(' ')[0]}</b>`}
  else if(S.D[g.lg])say+='No comparison: one of these teams is outside the stats database.';
  const hu=g.st==='post'?'':[hurtTxt(A,2),hurtTxt(H,2)].filter(Boolean).join('. ');
  const mini=E?`<div class="mini" aria-hidden="true">${E.u.map(x=>{const p=Math.max(6,100*Math.abs(x.d)/E.max);return`<span><u>${x.d<0?`<em style="height:${p}%"></em>`:''}</u><u>${x.d>=0?`<em style="height:${p}%"></em>`:''}</u>${x.ab}</span>`}).join('')}</div>`:'';
  return`<button class="card" data-go="#/${g.lg}/${g.id}" style="${pair(A,H)}"><div class="when"><span>${status(g)}${g.ttl?' '+esc(g.ttl):''}</span><span>${esc(g.tv||'')}</span></div><div>${row(A,H,ap)}${row(H,A,g.p)}</div>${mini}${pb}${say?`<div class="foot">${say}</div>`:''}${stakeLine(g)}${hu?`<div class="foot hurt"><i>Hurt</i> ${hu}</div>`:''}</button>`}
const strength=g=>{const D=S.D[g.lg];if(!D)return 0;const p=i=>{const t=D.teams[i];return t&&t.rk?t.rk[1]:999};return p(g.a.id)+p(g.h.id)+3*Math.min(p(g.a.id),p(g.h.id))};
const stamp=t=>{const d=new Date(t),x=ET(d);return(x===today()?'':x===addDay(today(),-1)?'yesterday ':d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})+' ')+clock(t)};
function fresh(L){const u=L.map(l=>S.D[l]&&S.D[l].updated).filter(Boolean).sort()[0],I=S.X.inj&&S.X.inj.d,i=I&&I.updated&&L.some(l=>l==='nfl'||l==='nba')?I.updated:null;return u?`<p class="note upd">Stats updated ${stamp(u)}${i?`, NFL and NBA injuries ${stamp(i)}`:''}</p>`:''}
function schedule(){const day=S.day,ev=S.ev[day],ds=[...Array(9)].map((_,i)=>addDay(today(),i-1));if(!ds.includes(day))ds.push(day);ds.sort();
  const cnt={};(ev||[]).forEach(g=>cnt[g.lg]=(cnt[g.lg]||0)+1);const L=Object.keys(LG).filter(l=>cnt[l]);const cur=S.lg!=='all'&&!cnt[S.lg]?'all':S.lg;
  const PL=L.filter(l=>!XL[l]),shp=S.sheet&&!NOODDS,pkd=S.X.picks&&S.X.picks.d;
  let body='';if(shp&&ev&&ev.length)body=!pkd?S.X.picks||S.pkq?'<div class="empty"><b>The picks didn\u2019t load</b><span class="mute">They come from the dashboard. This page tries again every few minutes.</span></div>':'<div class="sk" style="margin-top:20px"></div>':PL.length?`<h2 class="sh">Where the model and Vegas split</h2><p class="note">${fmtD(day,{weekday:'long',month:'long',day:'numeric'})}. Biggest gap first. The center line is an even game; left is the away team, right is the home team.</p><div class="lgk"><span><i class="mo or"></i>Model, other team</span><span><i class="mo"></i>Model, same team</span><span><i class="ve"></i>Vegas</span></div>`+PL.filter(l=>cur==='all'||cur===l||XL[cur]).map(l=>[l,sheetOf(l,ev)]).reduce((o,[l,t],i,z)=>{const no=z.filter(q=>!q[1]).map(q=>LG[q[0]][0]);return o+t+(i===z.length-1&&no.length?`<p class="note" style="margin-top:20px">${day<today()?'Picks for this day are no longer on file':'No picks with a Vegas line yet'}: ${no.join(', ')}.</p>`:'')},''):'<div class="empty"><b>No team games this day</b></div>';
  else if(!ev)body=`<div class="grid" style="margin-top:20px">${'<div class="sk"></div>'.repeat(6)}</div>`;
  else if(!ev.length)body=`<div class="empty"><b>No games on ${fmtD(day,{weekday:'long',month:'long',day:'numeric'})}</b><span class="mute">Pick another day above.</span></div>`;
  else for(const l of L){if(cur!=='all'&&cur!==l)continue;let g=ev.filter(x=>x.lg===l);const big=g.length>16,o={in:0,pre:1,post:2};
    if(l==='ufc')g.sort((x,y)=>(y.st==='in')-(x.st==='in')||x.ord-y.ord);else g.sort((x,y)=>o[x.st]-o[y.st]||(big?strength(x)-strength(y):0)||(x.t<y.t?-1:1));const cap=cur==='all'?(big?6:99):(big?24:99),k=l+day,all=S.open[k]||g.length<=cap+2;
    body+=`<section><div class="lgh"><h2>${LG[l][0]}</h2><span class="mute">${l==='pga'?'':`${g.length} ${l==='ufc'?(g.length===1?'fight':'fights')+', '+esc(g[0].e.name):g.length===1?'game':'games'}`}${big?', best matchups first':''}</span></div><div class="grid">${(all?g:g.slice(0,cap)).map(cardOf).join('')}</div>${all?'':`<button class="more" data-more="${k}">Show all ${g.length} games</button>`}</section>`}
  app.innerHTML=`<main class="wrap">${EMBED||SNAP?'':`<nav class="sites" aria-label="Sites"><a href="../dashboard/">Game Center</a><span aria-current="page">War Room</span>${NOODDS?'':'<a href="../streak-board/">Streak Board</a>'}</nav>`}<header class="top" id="wr-head">${EMBED?'<span style="flex:1"></span>':'<h1>War Room</h1>'}${NOODDS?'':`<button class="tbtn" data-go="${S.sheet?'#/':'#/sheet/'}${day}">${S.sheet?'Game cards':'Pick sheet'}</button>`}<button class="tbtn" data-go="#/how">How it works</button></header>
  <nav class="days" aria-label="Day">${ds.map(d=>`<button class="day" data-day="${d}" aria-pressed="${d===day}">${d===today()?'Today':fmtD(d,{weekday:'short'})}<b>${fmtD(d,{month:'short',day:'numeric'})}</b></button>`).join('')}</nav>
  <div class="bar"><div class="chips">${[['all','All',(ev||[]).length],...L.map(l=>[l,LG[l][0],cnt[l]])].map(([k,n,c])=>`<button class="chip" data-lg="${k}" aria-pressed="${cur===k}">${n}<i>${c||''}</i></button>`).join('')}</div></div>
  ${fresh(cur==='all'?L:[cur])}${body}${EMBED?'':`<button type="button" class="awk" data-retro="1" aria-pressed="${Retro.on()}"><span>Retro look</span><span class="ms">${Retro.label()}</span></button>`}${Awake.can?`<button type="button" class="awk" data-awake="1" aria-pressed="${Awake.on()}"><span>Keep screen on</span><span class="ms">${Awake.label()}</span></button>`:''}<p class="note" style="padding:20px 0 40px">${SNAP?`Preview built ${fmtD(SNAP.day,{month:'long',day:'numeric'})}. Live scores, logos and headshots show on the real site.`:missed()} Statistical info, not betting advice.</p></main>`;
  const p=$('.day[aria-pressed=true]');if(p)p.parentNode.scrollLeft=p.offsetLeft-70}

/* ---------- matchup page */
const val=(m,v)=>{if(v==null)return'n/a';const s=Number(v).toFixed(m.dec);return((m.dec===3||/^(st|punt|ko|fin|gsax)$/.test(m.k)?(v>0?'+':''):'')+s+m.suf).replace(/^-/,'\u2212')};
const LV=['Background','Minor','Matters','Matters most'],lv=n=>n?`<span class="lv" data-tip="${LV[n]}" tabindex="0" aria-label="${LV[n]}">${[1,2,3].map(i=>`<i class="${i<=n?'on':''}"></i>`).join('')}</span>`:'';
const pct=(m,r)=>m.n>1?100*(m.n-r)/(m.n-1):50;
function fly(D,k,A,H){const m={...D.metrics[k],k},a=A.m[k],h=H.m[k];if(!a||!h)return'';const aw=k!=='pace'&&k!=='tpr'&&a[1]<h[1],hw=k!=='pace'&&k!=='tpr'&&h[1]<a[1];
  return`<div class="bf"><div class="nm"><span data-tip="${esc(m.tip)}" tabindex="0">${esc(m.label)}</span>${lv(m.lvl)}</div><div class="v ${aw?'w':''}">${val(m,a[0])}<small>${ORD(a[1])}</small></div><span></span><div class="v r ${hw?'w':''}"><small>${ORD(h[1])}</small>${val(m,h[0])}</div><div class="pr"><span><i style="width:${pct(m,a[1])}%"></i></span><span><i style="width:${pct(m,h[1])}%"></i></span></div></div>`}
function paneEdge(g,A,H,E){if(!E)return none(g);const D=E.D,big=[...E.u].sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))[0],bt=big.d>0?H:A,tw=E.tot>0?H:A,hf=g.neu?0:D.home,net=E.tot+hf,nw=net>0?H:A;
  const lead=tally(E,A,H);
  const hs=g.st==='post'?[]:[hurtTxt(A,4),hurtTxt(H,4)].filter(Boolean),inj=hs.length?`<p class="hurt box"><i>Hurt</i> ${hs.join('. ')}. The edges below come from season stats and don\u2019t adjust for this.</p>`:'';
  const basics=Object.keys(D.metrics).filter(k=>D.metrics[k].unit==='basic').map(k=>fly(D,k,E.A,E.H)).join('');
  return`<h3 class="say">${esc(lead)}</h3><p>Biggest gap: ${esc(low(big.label))}, where ${esc(the(bt))} ${isare(bt)} worth ${amt(big.d,D)} more per game. ${Math.abs(net)<EVEN[g.lg]?`All areas together${hf?`, counting home ${HOMEW(g)}`:''}, it\u2019s dead even`:`All areas together${hf?`, counting home ${HOMEW(g)}`:''}, ${esc(the(nw))} ${S._pro&&pl(nw)?'rate':'rates'} ${amt(net,D)} better`}.</p>${inj}${stakeBox(g)}
  <div class="cols c2"><div class="box"><div class="ends"><span><i class="sw"></i>${esc(A.abbr)} stronger</span><span>${esc(H.abbr)} stronger<i class="sw H"></i></span></div>
  ${E.u.map(u=>{const t=u.w==='h'?H:A,ms=Object.keys(D.metrics).filter(k=>D.metrics[k].unit===u.key).sort((x,y)=>D.metrics[y].lvl-D.metrics[x].lvl),p=50*Math.abs(u.d)/Math.max(E.max*1.08,{goals:.25,runs:.25}[D.edge]||2);
    return`<details class="unit"><summary><span class="ttl"><b>${esc(u.label)}</b><span>${u.w?`${esc(t.abbr)} by ${amt(u.d,D)}`:'Even'}</span></span><span class="rk ${u.w==='a'?'up':''}">${ORD(u.ar)}</span><span class="tug"><i class="${u.d>0?'H':'A'}" style="width:calc(${p}% - 2px)"></i></span><span class="rk r ${u.w==='h'?'up':''}">${ORD(u.hr)}</span></summary><div class="det"><p>${esc(u.tip)}. Ranked out of ${u.n}.</p>${ms.map(k=>fly(D,k,E.A,E.H)).join('')}</div></details>`}).join('')}
  <p class="sum">All areas together: ${Math.abs(E.tot)<EVEN[g.lg]?'dead even':`${esc(tw.abbr)} by ${amt(E.tot,D)} at a neutral site`}.${hf?` With home ${/nfl|cfb|mlb|epl|mls/.test(g.lg)?'field':g.lg==='nhl'?'ice':'court'}: ${esc(nw.abbr)} by ${amt(net,D)}.`:''}</p></div>
  <div><h3 class="h3">The basics</h3><div class="box">${basics}</div><p class="note" style="margin-top:12px">Tap an area to see the stats behind it. Small bars beside a stat show how much it matters. ${g.lg==='mlb'?'Edges are adjusted for each team\u2019s ballpark':'Edges are adjusted for opponents faced'}; the stats listed are the raw season numbers.</p></div></div>`}
/* head to head: one grid, teams in the banner's order, and a switch for which units are facing off */
const SHORT={'Staying on schedule':'On schedule','Protection vs pass rush':'Protecting the QB','Protection vs havoc':'Avoiding havoc','Power play vs penalty kill':'Power play','Finishing vs goaltending':'Finishing','Blanks vs clean sheets':'Getting a goal','Goal model rating':'Overall rating','Goals, last 6':'Goals, last\u00a06'};
const sn=t=>t.short.length<=9?t.short:t.abbr, ATT=g=>/nhl|epl|mls/.test(g.lg)?'attack':g.lg==='mlb'?'hitting':'offense', DFN=g=>g.lg==='mlb'?'pitching':'defense', ONO=g=>ATT(g)==='attack'?'attacking':'on offense';
function duels(E,side){const D=E.D,[O,X]=side==='a'?[E.A,E.H]:[E.H,E.A],opp=side==='a'?'h':'a';
  return D.clash.map(([ok,dk,n])=>{const mo={...D.metrics[ok],k:ok},md={...D.metrics[dk],k:dk},o=O.m[ok],d=X.m[dk];if(!o||!d)return{k:ok,n,none:1,lvl:0};const df=pct(mo,o[1])-pct(md,d[1]),z=Math.abs(df);
    return{k:ok,n,mo,md,o,d,z,lvl:Math.max(mo.lvl,md.lvl),w:z<12?'':df>0?side:opp,big:z>=45}})}
const ballOf=g=>S.ball&&S.ball.id===g.id?S.ball.side:'a';   // a: the away team's offense against the home defense; h: the other way round
function paneClash(g,A,H,E){if(!E)return none(g);const a=duels(E,'a'),h=duels(E,'h'),all=[...a,...h].filter(r=>!r.none),c=(w,b)=>all.filter(r=>r.w===w&&(!b||r.big)).length,x=c('a'),y=c('h'),bx=c('a',1),by=c('h',1),e=all.length-x-y,T={a:A,h:H};
  const[w,l,p,q]=x>=y?[A,H,x,y]:[H,A,y,x],lead=x===y?`Dead even: ${x} edges each`:`${cap(the(w))} win${S._pro&&pl(w)?'':'s'} ${p} matchups, ${l.short} ${q}`;
  const big=bx+by?`Big edges: ${esc(A.short)} ${bx}, ${esc(H.short)} ${by}.`:'Neither team has a big edge.';
  const side=ballOf(g),off=side==='a',at=ATT(g),R=a.map((r,i)=>[r,h[i]]).sort((p,q)=>Math.max(q[0].lvl,q[1].lvl)-Math.max(p[0].lvl,p[1].lvl)).map(r=>r[off?0:1]).filter(r=>!r.none),n=w=>R.filter(r=>r.w===w).length;
  const btn=(s,mine,opp)=>`<button data-ball="${s}" aria-pressed="${s===side}"><b>${esc(sn(A))} ${mine}</b><span>vs ${esc(sn(H))} ${opp}</span></button>`;
  const cell=(r,t)=>{const o=(t==='a')===off,v=o?r.o:r.d,m=o?r.mo:r.md,won=r.w===t;return`<td><div class="cell ${won?(r.big?'big ':'')+t:''}"><b>${ORD(v[1])}</b><span>${val(m,v[0])}</span></div></td>`};
  return`<section class="duel" id="fo"><h3 class="say">${esc(lead)}</h3><p>${big}${e?` ${e} of ${all.length} ${e>1?'are':'is'} too close to call.`:''}</p>
  <div class="seg" role="group" aria-label="Which side of the ball">${btn('a',at,DFN(g))}${btn('h',DFN(g),at)}</div>
  <div class="box gridbox"><table class="dg"><thead><tr><th scope="col">${n('a')+n('h')?`${esc(sn(A))} ${n('a')}, ${esc(sn(H))} ${n('h')}`:'All even'}</th><th scope="col">${esc(sn(A))} ${off?at:DFN(g)}</th><th scope="col">${esc(sn(H))} ${off?DFN(g):at}</th></tr></thead><tbody>${R.map(r=>`<tr><th scope="row"><b data-tip="${esc((off?r.mo:r.md).tip)}" tabindex="0">${esc(SHORT[r.n]||r.n)}</b><span>${r.w?`${esc(sn(T[r.w]))}${r.big?', big edge':' edge'}`:'Even'}</span></th>${cell(r,'a')}${cell(r,'h')}</tr>`).join('')}</tbody></table></div>
  <div class="lgd"><span><i class="s"></i>Solid: big edge</span><span><i class="t"></i>Light: edge</span><span>League rank, with the season stat under it. Most important first.</span></div></section>`}
const init=n=>n.split(' ').map(x=>x[0]).slice(0,2).join('');
/* opponent toughness: top third of the league is tough, bottom third is easy */
const tier=(k,n)=>!k||!n?null:k<=n/3?'tough':k>2*n/3?'easy':'avg', TIER={tough:'Tough matchup',avg:'Average matchup',easy:'Easy matchup'};
const POS={QB:'quarterbacks',RB:'running backs',WR:'receivers',TE:'tight ends',G:'guards',F:'forwards',C:'centers',D:'defensemen'};
function faces(g,p,o){const D=S.D[g.lg],m=(k,t)=>{const x=o.m&&o.m[k];return x?[x[1],D.metrics[k].n,t]:null};
  if(p.cat){const k=p.cat.join('.'),v=o.vsp&&o.vsp[k];return v?[v,(D.vn||{})[k],`against ${POS[p.cat[0]]}`]:null}
  return p.role==='Pass rusher'?m('prot','in pass protection'):p.role==='Ball hawk'?m('give','at protecting the ball'):p.role==='Goalie'?m('xgf','at creating chances'):null}
const spOf=t=>{const p=t.prob;if(!p)return[];const x=(t.sps||{})[p.id];return[{id:p.id,n:p.n,p:'SP',role:'Starting pitcher',s:x?[['ERA',x.era.toFixed(2)],['Inn/start',x.ip],['K per 9',x.k9],['Starts',x.gs]]:[['Record',p.rec.replace(/[()]/g,'')||'n/a']],l5:x?x.l5:[],l5n:'earned runs'}]};
function panePlayers(g,A,H){const P=[...spOf(A),...(A.players||[])],Q=[...spOf(H),...(H.players||[])],inj=t=>(t.inj||[]),hurt=(t,n)=>inj(t).find(x=>x[0]===n),D=S.D[g.lg]||{teams:{}};
  const bars=(p,c,mx)=>{const L=p.l5.map(v=>Array.isArray(v)?v:[v]);return`<div class="l5">${L.map(([v,o,d])=>{const t=D.teams[o],k=t&&t.vsp&&p.cat&&t.vsp[p.cat.join('.')],n=p.cat&&(D.vn||{})[p.cat.join('.')],z=tier(k,n),dt=d?fmtD(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),{month:'short',day:'numeric'}):'';
      return`<button data-tip="${v} ${esc(p.l5n)}${t?` vs ${esc(t.abbr)}`:''}${dt?`, ${dt}`:''}${k?`. ${esc(t.abbr)} ranks ${ORD(k)} of ${n} against ${POS[p.cat[0]]}`:p.cat?'. Opponent not rated':''}"><span class="col"><em>${Math.round(v)}</em><i class="${p.cat?z||'na':''}" style="--c:var(--${c});height:${mx?Math.max(3,78*v/mx):3}%"></i></span><small>${t?esc(t.abbr):o?'Other':''}</small></button>`}).join('')}</div><div class="l5c">Last ${L.length}, ${esc(p.l5n)}</div>`};
  const one=(p,t,o,c,mx)=>{if(!p)return'<div class="pl mute">No regular listed</div>';const f=faces(g,p,o),z=f&&tier(f[0],f[1]),x=hurt(t,p.n);
    return`<div class="pl"><div class="ph"><span class="hd">${esc(init(p.n))}${HEAD[g.lg]&&!SNAP?`<img src="https://a.espncdn.com/combiner/i?img=/i/headshots/${HEAD[g.lg]}/players/full/${p.id}.png&w=130&h=95" alt="" loading="lazy" onerror="this.remove()">`:''}</span><div><b>${esc(p.n)}</b><small>${esc(t.abbr)}${p.p?', '+esc(p.p):''}</small>${x?`<small class="flag"> ${esc(x[2])}</small>`:''}</div></div>${z?`<div class="mtag ${z}"><b>${TIER[z]}</b><span>${esc(o.abbr)} is ${ORD(f[0])} of ${f[1]} ${f[2]}</span></div>`:''}<div class="st">${p.s.map(s=>`<div><b>${esc(s[1]??'n/a')}</b>${esc(s[0])}</div>`).join('')}</div>${p.l5&&p.l5.length?bars(p,c,mx):''}</div>`};
  const roles=[...new Set([...P,...Q].map(p=>p.role))],used=roles.map(r=>{const a=P.find(p=>p.role===r),h=Q.find(p=>p.role===r),mx=Math.max(1,...[a,h].flatMap(p=>((p&&p.l5)||[]).map(v=>Array.isArray(v)?v[0]:v)));return`<div class="pp"><h4>${esc(r)}</h4>${one(a,A,H,'a',mx)}${one(h,H,A,'h',mx)}</div>`}).join('');
  const live=S.sum[g.id],lead=!used&&live&&live.lead.length?live.lead.map(([n,a,h])=>`<tr><td>${a?esc(a[0])+`<small>${esc(a[1])}</small>`:''}</td><th>${esc(n)}</th><td>${h?esc(h[0])+`<small>${esc(h[1])}</small>`:''}</td></tr>`).join(''):'';
  const il=t=>`<div class="box"><h4 class="h3" style="margin:12px 0 4px">${esc(t.short)}</h4><ul class="inj">${inj(t).slice(0,10).map(x=>`<li><span>${esc(x[0])} <small>${esc(x[1])}</small></span><span class="${/out|reserve/i.test(x[2])?'flag':'mute'}">${esc(x[2])}</span></li>`).join('')||'<li class="mute">Nobody listed</li>'}</ul></div>`;
  const cats=[...P,...Q].some(p=>p.cat),ps=D.pstudy,key=used&&cats?`<div class="pkey"><p><b>Bar shade is the opponent.</b> The stronger the color, the tougher the defense he faced.</p><div><span><i class="tough"></i>Tough</span><span><i class="avg"></i>Average</span><span><i class="easy"></i>Easy</span></div></div>`:'';
  const why=used&&cats?`<p class="note" style="margin-top:14px">Tough is the top third of the league against that position, easy is the bottom third. Ranks account for the offenses each defense has faced.${ps?` Last season, regulars finished ${Math.abs(ps.tough).toFixed(0)}% under their average against tough defenses and ${Math.abs(ps.soft).toFixed(0)}% ${ps.soft<0?'under':'over'} against easy ones.`:''}</p>`:'';
  return`${key}${used?`<div class="pps">${used}</div>${why}`:lead?`<table class="tape">${lead}</table>`:'<p class="note">Player stats for this league load from ESPN closer to game time.</p>'}
  ${Object.values((S.D[g.lg]||{teams:{}}).teams).some(t=>(t.inj||[]).length)?`<h3 class="h3">Injuries</h3><div class="two">${il(A)}${il(H)}</div>`:'<p class="note" style="margin-top:20px">No injury report is available for this league.</p>'}`}
const wp=r=>{const x=(r||'').split('-').map(Number);const n=x.reduce((a,b)=>a+b,0);return n?(x[0]+(x[2]||0)*.5)/n:null};
function tape(rows,A,H){return`<table class="tape"><thead><tr><td>${esc(A)}</td><th></th><td>${esc(H)}</td></tr></thead><tbody>${rows.filter(r=>r&&(r[1]||r[2])).map(([n,a,h,c])=>{const rec=x=>c==null&&/^\d+(-\d+)+$/.test(x||''),R=rec(a)&&rec(h)&&wp(a)!=null&&wp(h)!=null,w=c===0||a==null||h==null?0:c?c(a)-c(h):R?wp(a)-wp(h):0;return`<tr><td class="${w>0?'w':''}">${esc(a??'n/a')}</td><th>${esc(n)}</th><td class="${w<0?'w':''}">${esc(h??'n/a')}</td></tr>${R?`<tr class="br"><td colspan="3"><div class="pr"><span><i style="width:${100*wp(a)}%"></i></span><span><i style="width:${100*wp(h)}%"></i></span></div></td></tr>`:''}`}).join('')}</tbody></table>`}
function paneCoach(g,A,H){const a=A.coach,h=H.coach;if(!a&&!h)return`<p class="note">${/epl|mls/.test(g.lg)?'ESPN doesn\u2019t publish manager records for this league.':'Coach records for these teams load within a few data updates.'}</p>`;const x=a||{},y=h||{},n=+1,v=x.vs&&y.n&&x.vs[y.n],fl=v&&v.split('-'),hv=fl&&[fl[1],fl[0],fl[2]].filter(q=>q!=null).join('-');
  const yr=v=>v==null?v:g.lg==='nfl'?v:v+1, since=x.since||y.since?'NFL records count from 1999 on.':'';
  return`${tape([['This season',A.rec,H.rec,g.lg==='nhl'||/epl|mls/.test(g.lg)?0:undefined],['Career record',x.career,y.career],['Playoff record',x.post,y.post],['Seasons as head coach',yr(x.exp),yr(y.exp),n&&(q=>+q)],['With this team since',x.here,y.here,0],['Against the spread',NOODDS?null:x.ats,NOODDS?null:y.ats],['Head to head',v||(x.vs?'Never met':null),hv||(y.vs?'Never met':null)]],x.n||'n/a',y.n||'n/a')}<p class="note" style="margin-top:12px">${since} Bold marks the better number.</p>`}
function margins(t,g,c){const G=(t.form&&t.form.g)||[];if(!G.length)return'';const mx=Math.max(...G.map(x=>Math.abs(x[4]-x[5])),1),ab=i=>{const o=S.D[g.lg].teams[i];return o?o.abbr:'Other'},W=G.filter(x=>x[3]==='W').length;
  return`<div class="mg"><h4><i class="sw ${c==='h'?'H':''}"></i>${esc(t.short)}: ${W} wins in the last ${G.length}</h4><div class="mb">${G.map(x=>{const d=x[4]-x[5],p=100*Math.abs(d)/mx;return`<button data-tip="${fmtD(x[0],{month:'short',day:'numeric'})}, ${x[2]==='A'?'at':x[2]==='N'?'neutral site vs':'vs'} ${esc(ab(x[1]))}: ${d>0?'won':d<0?'lost':'drew'} ${x[4]}\u2013${x[5]}${x[6]?' in overtime':''}"><span class="u">${d>0?`<i style="height:${p}%;background:var(--${c})"></i>`:''}</span><span class="d">${d<0?`<i style="height:${p}%;background:var(--${c})"></i>`:''}</span><em>${esc(ab(x[1]))}</em></button>`}).join('')}</div></div>`}
function trend(A,H){const a=A.hist,h=H.hist;if(!a||!h||a.length<4||h.length<4)return'';const W=Math.min(1180,Math.max(300,innerWidth-60)),HH=200,all=[...a,...h],t0=Math.min(...all.map(x=>+new Date(x[0]))),t1=Math.max(...all.map(x=>+new Date(x[0]))),v=all.map(x=>x[1]),lo=Math.min(...v,0),hi=Math.max(...v,0),pad=(hi-lo)*.08||1,X=d=>4+(W-74)*((+new Date(d)-t0)/(t1-t0||1)),Y=q=>12+(HH-40)*(1-(q-lo+pad)/(hi-lo+2*pad));
  let ya=Y(a.at(-1)[1]),yh=Y(h.at(-1)[1]);if(Math.abs(ya-yh)<16){const m=(ya+yh)/2,s=ya<=yh?-8:8;ya=m+s;yh=m-s}
  const line=(p,c)=>`<path d="M${p.map(x=>X(x[0]).toFixed(1)+' '+Y(x[1]).toFixed(1)).join('L')}" fill="none" stroke="var(--${c})" stroke-width="2.5" stroke-linejoin="round"/>${p.map(x=>`<circle cx="${X(x[0])}" cy="${Y(x[1])}" r="11" fill="transparent" data-tip="${fmtD(x[0],{month:'short',day:'numeric'})}: ${esc((c==='a'?A:H).abbr)} ${x[1]>0?'+':''}${x[1]}"/>`).join('')}<circle cx="${X(p.at(-1)[0])}" cy="${Y(p.at(-1)[1])}" r="5" fill="var(--${c})" stroke="var(--card)" stroke-width="2"/>`;
  return`<h3 class="h3">Dashboard power rating, last six weeks</h3><div class="tr"><svg viewBox="0 0 ${W} ${HH}" role="img" aria-label="Power rating trend for both teams"><line x1="0" x2="${W-60}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/><text x="0" y="${Y(0)+15}" style="paint-order:stroke;stroke:var(--card);stroke-width:4px">League average</text>${line(a,'a')}${line(h,'h')}<text x="${W-62}" y="${ya+4}" style="fill:var(--ink)">${esc(A.abbr)} ${a.at(-1)[1]>0?'+':''}${a.at(-1)[1]}</text><text x="${W-62}" y="${yh+4}" style="fill:var(--ink)">${esc(H.abbr)} ${h.at(-1)[1]>0?'+':''}${h.at(-1)[1]}</text><text x="0" y="${HH-2}">${fmtD(a[0][0],{month:'short',day:'numeric'})}</text><text x="${W-70}" y="${HH-2}" text-anchor="end">${fmtD(a.at(-1)[0],{month:'short',day:'numeric'})}</text></svg></div>`}
function paneForm(g,A,H){const a=A.form,h=H.form;if(!a||!h)return`<p class="note">Game-by-game results for this league load with the next data update.</p>${trend(A,H)}`;const r=(n,k)=>[n,a.rec[k],h.rec[k]],s3=/epl|mls|nhl/.test(g.lg)?0:undefined,q=(n,k)=>{const x=r(n,k);return s3===0?[...x,0]:x},m=(A.h2h||{})[g.h.id]||[];
  const f1=v=>v==null?null:v.toFixed(s3===0?2:1),stk=x=>({W:'Won ',L:'Lost ',D:'Drew '})[x[0]]+x.slice(1);
  return`${tape([q('Overall','all'),[g.neu?'Away record / home record':`${A.abbr} on the road / ${H.abbr} at home`,a.rec.road,h.rec.home,s3],q('Last 10','l10'),['Against winning teams',a.vsW,h.vsW],['Current streak',a.streak&&stk(a.streak),h.streak&&stk(h.streak),0],['Scored per game',f1(a.pf),f1(h.pf),x=>+x],['Allowed per game',f1(a.pa),f1(h.pa),x=>-x]],A.short,H.short)}
  ${/epl|mls/.test(g.lg)?'<p class="note" style="margin-top:8px">Records read wins, draws, losses.</p>':''}
  <h3 class="h3">Last 10 games, by margin</h3><div class="two">${margins(A,g,'a')}${margins(H,g,'h')}</div>
  <h3 class="h3">Meetings this season</h3>${m.length?`<table class="tape"><tbody>${m.map(x=>`<tr><td class="${x[2]>x[3]?'w':''}">${esc(A.abbr)} ${x[2]}</td><th>${fmtD(x[0],{month:'short',day:'numeric'})}${x[1]==='N'?', neutral site':`, at ${esc(x[1]==='H'?A.abbr:H.abbr)}`}</th><td class="${x[3]>x[2]?'w':''}">${esc(H.abbr)} ${x[3]}</td></tr>`).join('')}</tbody></table>`:'<p class="note">They haven\u2019t played each other yet this season.</p>'}${trend(A,H)}`}
const none=g=>`<div class="empty"><b>No comparison for this one</b><span class="mute">At least one of these teams isn\u2019t in the ${LG[g.lg][0]} stats database. That\u2019s normal for a top-division team playing down a level.</span></div>`;
/* ---------- News tab (Dec 30 2026): ESPN's stories for both teams. Roundups that tag half a league are left out; a story counts as "this game"
   when ESPN ties it to this event, or tags both teams and no other game. */
S.nw={};
function news(p,id){const k=p+'|'+(id||''),o=S.nw[k]||(S.nw[k]={at:0,a:null});if(SNAP||o.busy||Date.now()-o.at<(o.err?6e4:6e5))return o;o.busy=1;
  get(API+p+'/news?limit=25'+(id?'&team='+encodeURIComponent(id):''),15000).then(j=>{o.a=(j.articles||[]).map(a=>{const C=a.categories||[],of=(t,f)=>[...new Set(C.filter(c=>c.type===t&&c[f]).map(c=>String(c[f])))];
      return{id:String(a.id||a.headline),h:a.headline||'',s:a.description||'',d:+new Date(a.published||a.lastModified)||0,u:String(((a.links||{}).web||{}).href||'').replace(/^http:/,'https:'),ty:a.type||'',pr:!!a.premium,tm:of('team','teamId'),ath:of('athlete','athleteId'),ev:of('event','eventId')}})
      .filter(a=>a.h&&/^https:\/\/([a-z]+\.)*espn\.(com|co\.uk)\//.test(a.u)&&!(NOODDS&&/\/betting\//.test(a.u))).sort((x,y)=>y.d-x.d);o.err=0},()=>{o.err=1})
    .then(()=>{o.busy=0;o.at=Date.now();nwDraw();if(o.err)setTimeout(nwDraw,61e3)});
  return o}
function nwDraw(){const r=route();if(r.tab==='news'&&r.id){const g=findG(r),y=scrollY,f=document.activeElement&&document.activeElement.dataset.tab;if(g){page(g,'news');scrollTo(0,y);if(f){const t=$(`[data-tab=${f}]`);t&&t.focus({preventScroll:true})}}}}
const NTY={Media:'Video',Recap:'Recap',Preview:'Preview'};
const ago=t=>{const m=Math.max(1,Math.round((Date.now()-t)/6e4)),d=new Date(t);return m<60?m+' min ago':m<1440?Math.round(m/60)+' hr ago':d.toLocaleDateString('en-US',m<8640?{weekday:'long'}:{month:'short',day:'numeric'})};
const nws=L=>`<ul class="nws">${L.map(a=>`<li><a href="${esc(a.u)}" target="_blank" rel="noopener"><b>${esc(a.h)}</b>${a.s&&a.s!==a.h?`<span>${esc(a.s.replace(/^\u2014\s*/,''))}</span>`:''}<small>${[NTY[a.ty],a.pr?'ESPN+':'',ago(a.d)].filter(Boolean).join(', ')}</small></a></li>`).join('')}</ul>`;
const nwNew=(L,d)=>(L||[]).filter(a=>Date.now()-a.d<d*864e5), nwait=O=>SNAP?'<p class="note">News loads on the live site.</p>':O.some(o=>!o.a&&!o.err)?'<div class="sk" style="height:180px"></div>':O.every(o=>!o.a)?'<div class="empty"><b>News didn\u2019t load</b><span class="mute">ESPN isn\u2019t answering right now. It tries again on its own in a minute.</span></div>':'';
function paneNews(g,A,H){const p=LG[g.lg][1],oa=news(p,g.a.id),oh=news(p,g.h.id),w=nwait([oa,oh]);if(w)return w;
  const seen=new Set(),ids=[String(g.a.id),String(g.h.id)],both=a=>a.ev.includes(String(g.id))||(!a.ev.length&&a.tm.length<=3&&ids.every(i=>a.tm.includes(i)));
  const G=nwNew([...(oa.a||[]),...(oh.a||[])],14).filter(a=>both(a)&&!seen.has(a.id)&&seen.add(a.id)).sort((x,y)=>y.d-x.d).slice(0,6);
  const col=(t,o,i)=>{const mine=nwNew(o.a,45).filter(a=>!seen.has(a.id)&&a.tm.includes(ids[i])&&a.ty!=='Preview'&&!(a.ty==='Media'&&/highlights$/i.test(a.h))),L=mine.filter((a,n)=>a.tm.length<=3&&(Date.now()-a.d<21*864e5||n<4)).slice(0,8);if(L.length<3)L.push(...mine.filter(a=>a.tm.length>3&&a.tm.length<=8).slice(0,3-L.length));
    return`<div class="box" style="--c:var(--${i?'h':'a'})"><h4 class="h3" style="margin:12px 0 4px"><i class="sw ${i?'H':''}"></i>${esc(t.name)}</h4>${L.length?nws(L):`<p class="note" style="margin:6px 0 14px">${o.a?'No recent stories on ESPN for this team.':'This team\u2019s news didn\u2019t load.'}</p>`}</div>`};
  return`${G.length?`<h3 class="h3" style="margin-top:0">This game</h3><div class="box">${nws(G)}</div><h3 class="h3">Team news</h3>`:''}<div class="two">${col(A,oa,0)}${col(H,oh,1)}</div><p class="note" style="margin-top:12px">Headlines from ESPN, newest first. Stories open on ESPN.</p>`}
/* one league-wide feed for fights and golf, with this card's names pulled to the top */
function paneNewsX(p,ids,names,own,rest){const o=news(p),w=nwait([o]);if(w)return w;const nm=names.map(n=>String(n||'').toLowerCase()).filter(n=>n.length>4),hit=a=>a.ath.length<=4&&a.ath.some(i=>ids.has(i))||nm.some(n=>(a.h+' '+a.s).toLowerCase().includes(n));
  const L=nwNew(o.a,30),M=L.filter(hit).slice(0,8),X=L.filter(a=>!M.includes(a)).slice(0,10);
  return`${M.length?`<h3 class="h3" style="margin-top:0">${own}</h3><div class="box">${nws(M)}</div>`:''}${X.length?`<h3 class="h3"${M.length?'':' style="margin-top:0"'}>${rest}</h3><div class="box">${nws(X)}</div>`:''}${M.length||X.length?'<p class="note" style="margin-top:12px">Headlines from ESPN, newest first. Stories open on ESPN.</p>':'<p class="note">No recent stories on ESPN.</p>'}`}
const TABS=[['edges','Who\u2019s stronger'],['clash','Head to head'],['news','News'],['players','Players'],['coaches','Coaches'],['form','Form']];
/* weather and the Coinbase price come along when the game is opened from the dashboard, the only place that has them; good for 30 minutes */
const dashX=g=>{if(PX&&PX.x)return PX.x.lg===g.lg&&String(PX.x.id)===String(g.id)&&Date.now()-PX.x.at<18e5?PX.x:{};try{const x=JSON.parse(ls.get('mgc_wrx')||'null');return x&&x.lg===g.lg&&String(x.id)===String(g.id)&&Date.now()-x.at<18e5?x:{}}catch(e){return{}}};
const ymdL=t=>{if(t.length<11)return t.replace(/-/g,'');const d=new Date(t);return d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0')};
function matchup(g,tab){S._pro=/nfl|nba|nhl|mlb/.test(g.lg);const A=team(g,'a'),H=team(g,'h'),E=edges(g),sc=g.st!=='pre'&&g.a.sc!=null,nm=t=>t.short;
  const side=(t,c)=>`<div class="side ${c}"><span class="plate">${logo(t)}</span><div><h2${Math.max(...nm(t).split(/[ -]/).map(x=>x.length))>9?' class="lng"':''}>${t.rank?t.rank+' ':''}${esc(nm(t))}</h2><p>${esc(t.rec)}${srank(t)}</p></div>${sc?`<span class="score">${t.sc}</span>`:''}</div>`;
  const when=g.st==='pre'?`<b>${dayOf(g.t)===today()?'Today':fmtD(dayOf(g.t),{weekday:'short',month:'short',day:'numeric'})}</b>, ${clock(g.t)}${g.tv?', '+esc(g.tv):''}`:`${status(g)}`;
  const fx=[];if(!NOODDS&&g.sp!=null)fx.push(`Line <b>${g.sp===0?'Pick\u2019em':`${esc(g.sp<0?H.abbr:A.abbr)} \u2212${Math.abs(g.sp)}`}</b>`);if(!NOODDS&&g.tot)fx.push(`Total <b>${g.tot}</b>`);if(A.prob||H.prob)fx.push(`Starters <b>${esc(A.abbr)} ${esc(A.prob?surname(A.prob.n):'TBD')}, ${esc(H.abbr)} ${esc(H.prob?surname(H.prob.n):'TBD')}</b>`);const pb=pickBox(g,A,H)||vegasBox(g,A,H,E);if(g.proj&&!g.pk&&!NOODDS)fx.push(`Your model <b>${esc(A.abbr)} ${g.proj[0]}, ${esc(H.abbr)} ${g.proj[1]}</b>`);if(g.ven)fx.push(esc(g.ven)+(g.city?', '+esc(g.city):''));if(g.neu)fx.push('Neutral site');const dx=dashX(g);if(dx.wx&&g.st!=='post')fx.push(`Weather <b>${esc(dx.wx)}</b>`);if(dx.cb&&g.st==='pre'&&!NOODDS)fx.push(`Coinbase <b>${esc(dx.cb)}</b>`);
  if(!SNAP)fx.push(`<a href="../dashboard/?lg=${g.lg}&amp;g=${esc(g.id)}&amp;d=${ymdL(g.t)}">Plays, props and model details</a>`);
  if(!SNAP&&!NOODDS&&g.st!=='post'&&/^(nfl|cfb|nba|cbb|nhl|mlb)$/.test(g.lg))fx.push(`<a target="_top" href="../streak-board/?game=${g.lg}%7C${esc(g.id)}#board">Player streaks</a>`);
  const ap=g.p!=null?100-g.p-(g.dr||0)-1e-6:null,win=pb?pb:ap!=null&&!NOODDS?`<div><div class="win"><span>${esc(A.abbr)} ${Math.round(ap)}%</span><span class="sh" role="img" aria-label="Win chance"><i style="flex:${ap}"></i>${g.dr?`<i class="dr" style="flex:${g.dr}" data-tip="Draw ${Math.round(g.dr)}%"></i>`:''}<i style="flex:${g.p}"></i></span><span>${Math.round(g.p)}% ${esc(H.abbr)}</span></div><p class="note">${g.st==='pre'?'Win chance':'Pregame win chance'} from your dashboard${g.dr?`, draw ${Math.round(g.dr)}%`:''}</p></div>`:'<div></div>';
  const pane={edges:paneEdge,clash:paneClash,players:panePlayers,coaches:paneCoach,form:paneForm,news:paneNews}[tab](g,A,H,E);
  app.innerHTML=`<main class="mu" style="${pair(A,H)}"><div class="mbar" id="wr-head"><button class="back" data-back><svg width="11" height="18" viewBox="0 0 11 18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 1 2 9l7 8"/></svg>${EMBED?'Back':DASH?'Dashboard':'All games'}</button><span class="mute">${LG[g.lg][0]}</span></div>
  <h1 class="hide">${esc(A.name)} at ${esc(H.name)}</h1><div class="hero">${side(A,'A')}${side(H,'H')}<div class="vs">${when}</div></div>
  <div class="wrap"><div class="facts">${win}<div class="fl">${fx.map(x=>`<span>${x}</span>`).join('')}</div></div>
  <div class="bar"><div class="tabs" role="tablist">${TABS.map(([k,n])=>`<button role="tab" aria-selected="${k===tab}" data-tab="${k}">${n}</button>`).join('')}</div></div><div class="pane" role="tabpanel">${pane}</div></div></main>`;
  const s=$('.tabs [aria-selected=true]');if(s)s.parentNode.scrollLeft=s.offsetLeft-60}
/* soccer has no box-score cache, so its leaders come from ESPN when a matchup opens */
async function extra(g){if(SNAP||S.sum[g.id])return;S.sum[g.id]={lead:[]};try{const j=await get(API+LG[g.lg][1]+'/summary?event='+g.id),by={};for(const t of j.leaders||[])for(const c of t.leaders||[]){const x=(c.leaders||[])[0];if(x&&x.athlete)(by[c.displayName]??={})[String(t.team.id)]=[x.athlete.displayName,x.displayValue]}S.sum[g.id].lead=Object.entries(by).map(([n,v])=>[n,v[g.a.id],v[g.h.id]]);const r=route();if(r.id===g.id&&r.tab==='players')render()}catch(e){}}

/* ---------- fights and golf: these come from the dashboard's own model files on this same site, not ESPN */
const DD=MR.dash||'../dashboard/data/', XL={ufc:1,pga:1}, ESPNL=Object.keys(LG).filter(l=>!XL[l]);
S.gp={};
async function xfile(k,u,ms){const o=S.X[k];if(o&&Date.now()-o.at<ms)return o.d;try{const d=await get(u.startsWith('http')?u:DD+u,15000);S.X[k]={d,at:Date.now()};return d}catch(e){if(o)return o.d;throw e}}
const surname=n=>String(n||'').trim().split(/\s+/).slice(1).join(' ')||String(n||'');
const face=(t,cls)=>`<span class="fx ${cls||''}">${esc(init(t.name||'?'))}${t.head&&!SNAP?`<img src="${esc(t.head)}" alt="" loading="lazy" onerror="this.remove()">`:''}</span>`;
const pc=v=>v==null?'':(v<1&&v>0?'<1':v>99&&v<100?'>99':Math.round(v))+'%';

/* UFC: one card per fight, main event first */
async function ufcDay(day){const d=await xfile('ufc','ufc.json',6e4),out=[];
  for(const e of d.events||[])(e.fights||[]).forEach((f,i)=>{if(f.a&&f.b&&dayOf(f.date)===day)out.push({lg:'ufc',id:String(f.id),t:f.date,st:f.state||'pre',det:f.state==='post'?'Final':'',f,e,ord:(f.main?0:f.co?1:2)*100+i})});return out}
const FS=[['lpm','Str','Strikes landed per minute',1.5,2,''],['acc','Acc','Striking accuracy',8,0,'%',1],['td','TD','Takedowns per 15 minutes',1.2,2,''],['sub','Sub','Submission attempts per 15 minutes',.6,2,''],['ko','KO','Wins by KO or TKO',20,0,'%'],['reach','Reach','Reach',3,0,'"',1]];   // the 1s stay off the small card
function fEdges(f){const u=FS.map(([k,ab,label,sc,dec,suf,page])=>{const a=f.a[k],b=f.b[k];if(a==null||b==null)return null;const d=Math.max(-1.5,Math.min(1.5,(b-a)/sc));return{k,ab,label,dec,suf,page,a,b,d,w:Math.abs(d)<.15?'':d>0?'h':'a'}}).filter(Boolean);
  return u.length?{u,max:Math.max(.3,...u.map(x=>Math.abs(x.d))),a:u.filter(x=>x.w==='a').length,h:u.filter(x=>x.w==='h').length}:null}
const corners=f=>[{...f.a,cs:f.a.short,short:surname(f.a.name),abbr:surname(f.a.name).slice(0,3).toUpperCase(),color:'b3261e'},{...f.b,cs:f.b.short,short:surname(f.b.name),abbr:surname(f.b.name).slice(0,3).toUpperCase(),color:'1d4f91'}];
const fwin=(f,t)=>f.win==null||NOODDS?null:String(f.pickId)===String(t.id)?f.win:100-f.win;
const MINI=E=>E?`<div class="mini" aria-hidden="true">${E.u.filter(x=>!x.page).map(x=>{const p=Math.max(6,100*Math.abs(x.d)/E.max);return`<span><u>${x.d<0?`<em style="height:${p}%"></em>`:''}</u><u>${x.d>=0?`<em style="height:${p}%"></em>`:''}</u>${x.ab}</span>`}).join('')}</div>`:'';
function fCard(g){const f=g.f,[A,H]=corners(f),E=fEdges(f),post=g.st==='post';
  const row=(t,o)=>`<div class="tm ${post&&o.winner&&!t.winner?'lost':''}">${face(t)}<div><strong>${esc(t.cs||t.name)}</strong><small>${esc(t.rec||'')}${t.country?', '+esc(t.country):''}</small></div><span class="sc pc">${post?(t.winner?'W':''):pc(fwin(f,t))}</span></div>`;
  const pick=[A,H].find(t=>String(t.id)===String(f.pickId)),mt=/any/i.test(f.method||'')?'':f.method,how=mt&&mt!=='Decision'?`, most likely by ${esc(mt)}`:mt?', most likely on the cards':'';
  const say=post?`<div class="foot"><b>${esc(f.final||'Final')}</b></div>`:pick&&!NOODDS?`<div class="foot">Your model: <b>${esc(pick.short)} ${pc(f.win)}</b>${how}.</div>`:'';
  return`<button class="card" data-go="#/ufc/${g.id}" style="${pair(A,H)}"><div class="when"><span>${status(g)} ${esc([f.main?'Main event':f.co?'Co-main':'',f.wc,f.rounds?f.rounds+' rounds':''].filter(Boolean).join(', '))}</span><span>${esc(g.e.tv||'')}</span></div><div>${row(A,H)}${row(H,A)}</div>${MINI(E)}${say}</button>`}
const FTABS=[['edges','Who\u2019s stronger'],['tape','Tale of the tape'],['form','Form'],['news','News']];
function fRow(x,A,H){const v=q=>q==null?'n/a':Number(q).toFixed(x.dec)+x.suf,mx=Math.max(x.a,x.b)||1;
  return`<div class="bf"><div class="nm"><span>${esc(x.label)}</span></div><div class="v ${x.w==='a'?'w':''}">${v(x.a)}</div><span></span><div class="v r ${x.w==='h'?'w':''}">${v(x.b)}</div><div class="pr"><span><i style="width:${90*x.a/mx}%"></i></span><span><i style="width:${90*x.b/mx}%"></i></span></div></div>`}
function fightPage(g,tab){const f=g.f,[A,H]=corners(f),E=fEdges(f),post=g.st==='post';
  const side=(t,c)=>`<div class="side ${c}"><span class="plate">${face(t,'big')}</span><div><h2${Math.max(...t.short.split(/[ -]/).map(x=>x.length))>9?' class="lng"':''}>${esc(t.short)}</h2><p>${esc(t.rec||'')}${t.nick?`, \u201c${esc(t.nick)}\u201d`:''}</p></div>${post&&t.winner?'<span class="score">Won</span>':''}</div>`;
  const when=post?`<b>${esc(f.final||'Final')}</b>`:g.st==='in'?status(g):`<b>${dayOf(g.t)===today()?'Today':fmtD(dayOf(g.t),{weekday:'short',month:'short',day:'numeric'})}</b>, ${clock(g.t)}`;
  const a=fwin(f,A),fx=[];if(f.wc)fx.push(`<b>${esc(f.wc)}</b>, ${f.rounds||3} rounds${f.main?', main event':f.co?', co-main':''}`);
  if(!NOODDS&&f.ml&&f.ml.a)fx.push(`Line <b>${esc(A.short)} ${esc(f.ml.a)}, ${esc(H.short)} ${esc(f.ml.b)}</b>`);if(!NOODDS&&f.method&&!/any/i.test(f.method)&&!post)fx.push(`Most likely result <b>${esc(f.method)}</b>`);
  const ev=g.e;fx.push(esc(ev.name)+(ev.venue?', '+esc(ev.venue):'')+(ev.city?', '+esc(ev.city):''));if(ev.tv)fx.push(esc(ev.tv));
  const win=a!=null?`<div><div class="win"><span>${esc(A.short)} ${Math.round(a)}%</span><span class="sh" role="img" aria-label="Win chance"><i style="flex:${a}"></i><i style="flex:${100-a}"></i></span><span>${Math.round(100-a-1e-6)}% ${esc(H.short)}</span></div><p class="note">Your UFC model${f.conf?`, ${esc(f.conf.toLowerCase())}`:''}${f.vegas!=null?`. Vegas has ${esc(surname(f.pick))} at ${Math.round(f.vegas)}%`:''}.</p></div>`:'';
  let pane;
  if(tab==='tape')pane=tape([['Record',A.rec,H.rec],['Age',A.age,H.age,0],['Height',A.hdisp,H.hdisp,0],['Reach',A.reach&&A.reach+'"',H.reach&&H.reach+'"',x=>parseFloat(x)],['Stance',A.stance,H.stance,0],['UFC fights',A.nufc,H.nufc,x=>+x],['Camp',A.camp,H.camp,0],['From',A.country,H.country,0]],A.short,H.short);
  else if(tab==='news')pane=paneNewsX('mma/ufc',new Set([String(A.id),String(H.id)]),[A.name,H.name],'These fighters','UFC news');
  else if(tab==='form'){const chips=t=>(t.last3||[]).map(r=>`<i class="r3 ${r==='W'?'W':'L'}">${esc(r)}</i>`).join('')||'<span class="mute">No UFC fights yet</span>';
    const how=t=>{const k=t.ko||0,d=t.dec||0,o=Math.max(0,100-k-d);return`<div class="hw"><span style="flex:${k}" class="k"></span><span style="flex:${d}" class="d"></span><span style="flex:${o}" class="o"></span></div><p class="note">${Math.round(k)}% by KO or TKO, ${Math.round(d)}% by decision, ${Math.round(o)}% another way</p>`};
    pane=`<div class="two">${[A,H].map((t,i)=>`<div class="box" style="--c:var(--${i?'h':'a'})"><h4 class="h3" style="margin:12px 0 8px"><i class="sw ${i?'H':''}"></i>${esc(t.name)}</h4><p>Last 3, newest first: <span class="r3s">${chips(t)}</span></p><h4 class="h3" style="font-size:16px;margin:16px 0 8px">How the wins came</h4>${how(t)}<p class="note" style="margin:10px 0 12px">Record ${esc(t.rec||'n/a')}</p></div>`).join('')}</div>`}
  else{if(!E)pane='<p class="note">Fight stats for one of these fighters aren\u2019t posted yet.</p>';else{const n=E.u.length,lead=E.a===E.h?`Even: ${E.a} edges each`:`${esc((E.a>E.h?A:H).short)} has the edge in ${Math.max(E.a,E.h)} of ${n}`;
    pane=`<h3 class="say">${lead}</h3>${f.why&&!NOODDS?`<p>${esc(f.why)}</p>`:''}<div class="box" style="margin-top:14px"><div class="ends"><span><i class="sw"></i>${esc(A.short)}</span><span>${esc(H.short)}<i class="sw H"></i></span></div>${E.u.map(x=>fRow(x,A,H)).join('')}</div><p class="note" style="margin-top:12px">UFC career numbers. Strikes and takedowns are per minute and per 15 minutes of cage time.</p>`}}
  app.innerHTML=`<main class="mu" style="${pair(A,H)}"><div class="mbar" id="wr-head">${BACK()}<span class="mute">UFC</span></div><h1 class="hide">${esc(A.name)} vs ${esc(H.name)}</h1><div class="hero">${side(A,'A')}${side(H,'H')}<div class="vs">${when}</div></div>
  <div class="wrap"><div class="facts">${win}<div class="fl">${fx.map(x=>`<span>${x}</span>`).join('')}</div></div><div class="bar"><div class="tabs" role="tablist">${FTABS.map(([k,n])=>`<button role="tab" aria-selected="${k===tab}" data-tab="${k}">${n}</button>`).join('')}</div></div><div class="pane" role="tabpanel">${pane}</div></div></main>`}

/* PGA Tour: one card for the week's tournament, Thursday to Sunday; the page ranks the field and compares two golfers */
async function pgaDay(day){const o=await xfile('pga','pga/odds.json',3e5);if(!o||!o.start||!o.players)return[];const end=addDay(o.start,3);if(day<o.start||day>end)return[];
  const t=today(),st=t>end?'post':t<o.start?'pre':o.live||t>o.start?'in':'pre',g={lg:'pga',id:String(o.event_id),t:o.start,st,det:st==='in'?`Round ${o.round||1}`:st==='post'?'Final':'',o,lb:null};
  if(st!=='pre'&&!SNAP)try{const j=await xfile('pgalb',API+'golf/pga/scoreboard',st==='in'?9e4:9e5),e=(j.events||[]).find(x=>String(x.id)===g.id);if(e){const C=[...(e.competitions[0].competitors||[])].sort((p,q)=>(p.order||999)-(q.order||999)),n=v=>v==='E'?0:/^[+-]?\d+$/.test(v||'')?+v:null,lb={};
    C.forEach(c=>{const v=n(c.score);lb[String(c.id)]={o:c.order,sc:c.score,v,pos:v==null?'\u2013':String(1+C.filter(x=>{const w=n(x.score);return w!=null&&w<v}).length)}});
    for(const x of Object.values(lb))if(x.v!=null&&Object.values(lb).filter(y=>y.v===x.v).length>1)x.pos='T'+x.pos;g.lb=lb}}catch(e){}
  return[g]}
function field(g){const L=Object.entries(g.o.players).map(([id,p])=>({id,...p,lb:g.lb&&g.lb[id]})),byLb=g.lb&&L.some(p=>p.lb&&p.lb.v!=null);
  return L.sort((p,q)=>byLb?((p.lb&&p.lb.v!=null?p.lb.o:9e3)-(q.lb&&q.lb.v!=null?q.lb.o:9e3)):(q.win-p.win)||(q.top10-p.top10))}
const ghead=id=>`https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${id}.png&w=96&h=70`;
function gCard(g){const o=g.o,F=field(g),n=F.length,live=g.lb&&F[0].lb;
  const row=p=>`<div class="tm">${face({name:p.name,head:ghead(p.id)})}<div><strong>${esc(p.name)}</strong><small>${live&&p.lb?`${esc(p.lb.pos)}, ${esc(p.lb.sc)}`:NOODDS?`Skill rank ${p.rank||'n/a'}`:`Top 10 ${pc(p.top10)}`}</small></div><span class="sc pc">${NOODDS?'':pc(p.win)}</span></div>`;
  const wh=g.st==='pre'?`<b>Starts ${fmtD(o.start,{weekday:'long'})}</b>`:status(g);
  return`<button class="card gc" data-go="#/pga/${g.id}"><div class="when"><span>${wh}</span><span>${n} players</span></div><div><p class="gt">${esc(o.event)}</p>${F.slice(0,3).map(row).join('')}</div><div class="foot">${live?'Leaders now':'Your model\u2019s favorites'}${NOODDS?'':', with the chance to win'}. Tap for the full field and head to head.</div></button>`}
const GTABS=[['field','Field'],['h2h','Head to head'],['news','News']];
function golfPage(g,tab){const o=g.o,F=field(g),P=o.players,live=!!(g.lb&&F[0].lb),cut=o.cut!=null,k='pga'+g.id;
  let [a,b]=S.gp[g.id]||[];if(!P[a])a=F[0].id;if(!P[b]||b===a)b=F.find(p=>p.id!==a).id;S.gp[g.id]=[a,b];
  const A={...P[a],id:a,short:surname(P[a].name),abbr:'A',color:hashC(P[a].name)},H={...P[b],id:b,short:surname(P[b].name),abbr:'B',color:hashC(P[b].name+'.')};
  const ST=(S.X.pgas&&S.X.pgas.d&&S.X.pgas.d.players)||{};let pane;
  if(tab==='news')pane=paneNewsX('golf/pga',new Set(F.map(p=>String(p.id))),F.map(p=>p.name),'Players in this field','PGA Tour news');
  else if(tab==='h2h'){const pick=(id,s)=>`<label class="gsel"><span class="mute">${s==='a'?'First':'Second'} golfer</span><select data-gp="${s}">${[...F].sort((p,q)=>p.name.localeCompare(q.name)).map(p=>`<option value="${p.id}"${p.id===id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>`;
    const R=[];if(!NOODDS)R.push(['win','Win',1],['top5','Top 5',1],['top10','Top 10',1],['top20','Top 20',1],...(cut?[['cut','Make the cut',1]]:[]));
    const row=([k2,label])=>fRow({label,a:A[k2],b:H[k2],dec:k2==='win'&&Math.min(A.win,H.win)<10?1:0,suf:'%',w:Math.abs(A[k2]-H[k2])<.5?'':A[k2]>H[k2]?'a':'h'},A,H);
    const s1=ST[a]||{},s2=ST[b]||{};
    const season=tape([['Events',s1.ev,s2.ev,x=>+x],['Wins',s1.wins,s2.wins,x=>+x],['Top 10s',s1.top10,s2.top10,x=>+x],['Cuts made',s1.cuts,s2.cuts,x=>+x],['Scoring average',s1.avg,s2.avg,x=>-x],['Driving distance',s1.dist,s2.dist,x=>+x],['Fairways hit %',s1.fwy,s2.fwy,x=>+x],['Greens in regulation %',s1.gir,s2.gir,x=>+x],['Putts per green hit',s1.pgir,s2.pgir,x=>-x],['Birdies per round',s1.bird,s2.bird,x=>+x],['Sand saves %',s1.sand,s2.sand,x=>+x]].map(r=>r.map((v,i)=>i&&i<3&&v!=null?String(v):v)),A.name,H.name);
    const la=(F.find(p=>p.id===a)||{}).lb||{},lh=(F.find(p=>p.id===b)||{}).lb||{};
    const sk=tape([...(live?[['Position',la.pos,lh.pos,0],['To par',la.sc,lh.sc,x=>-(x==='E'?0:+x||0)]]:[]),['Skill, strokes per round',fmtSk(A.skill),fmtSk(H.skill),x=>parseFloat(String(x).replace('\u2212','-'))],['Skill rank on tour',A.rank,H.rank,x=>-x],['Rounds in the model',A.rounds,H.rounds,0]],A.name,H.name);
    pane=`<div class="gpk">${pick(a,'a')}${pick(b,'b')}</div>${R.length?`<h3 class="h3">Your model\u2019s chances</h3><div class="box"><div class="ends"><span><i class="sw"></i>${esc(A.short)}</span><span>${esc(H.short)}<i class="sw H"></i></span></div>${R.map(row).join('')}</div>`:''}
    <h3 class="h3">Form and skill</h3>${sk}<h3 class="h3">This season</h3>${Object.keys(s1).length||Object.keys(s2).length?season:'<p class="note">Season stats for these two aren\u2019t posted.</p>'}<p class="note" style="margin-top:12px">Skill is how many strokes per round better than an average tour player your model rates him, from recent rounds.${S.X.pgas&&S.X.pgas.d.season?` Season stats are ${S.X.pgas.d.season}.`:''}</p>`}
  else{const all=S.open[k]||F.length<=36,L=all?F:F.slice(0,30),top=F[0];
    const lead=g.st==='post'&&live?`${esc(top.name)} won at ${esc(top.lb.sc)}`:live?`${esc(top.name)} leads at ${esc(top.lb.sc)}`:NOODDS?`${F.length} players in the field`:`${esc(top.name)} is the favorite at ${pc(top.win)}`;
    pane=`<h3 class="say">${lead}</h3><p class="note" style="margin-top:6px">Tap any two players to compare them head to head.</p><div class="box gl"><table class="gtab"><thead><tr>${live?'<th>Pos</th>':'<th>#</th>'}<th class="nm">Player</th>${live?'<th>To par</th>':''}${NOODDS?'':`<th>Win</th><th>Top 10</th>${cut?'<th>Cut</th>':''}`}</tr></thead><tbody>${L.map((p,i)=>`<tr data-gpick="${p.id}" tabindex="0" aria-pressed="${p.id===a||p.id===b}"><td>${live?esc(p.lb?p.lb.pos:'\u2013'):i+1}</td><td class="nm">${esc(p.name)}</td>${live?`<td>${esc(p.lb?p.lb.sc:'')}</td>`:''}${NOODDS?'':`<td>${pc(p.win)}</td><td>${pc(p.top10)}</td>${cut?`<td>${pc(p.cut)}</td>`:''}`}</tr>`).join('')}</tbody></table></div>${all?'':`<button class="more" data-fall="${k}">Show all ${F.length} players</button>`}`}
  const wh=g.st==='pre'?`Starts ${fmtD(o.start,{weekday:'long',month:'short',day:'numeric'})}`:g.st==='in'?`Round ${o.round||1}${o.cut!=null&&(o.round||1)<=2?`, cut after round 2`:''}`:'Final';
  app.innerHTML=`<main class="mu" style="${pair(A,H)}"><div class="mbar" id="wr-head">${BACK()}<span class="mute">PGA Tour</span></div><div class="ghero"><h1>${esc(o.event)}</h1><p>${wh}, ${F.length} players</p></div>
  <div class="wrap"><div class="bar"><div class="tabs" role="tablist">${GTABS.map(([k2,n])=>`<button role="tab" aria-selected="${k2===tab}" data-tab="${k2}">${n}</button>`).join('')}</div></div><div class="pane" role="tabpanel">${pane}</div></div></main>`}
const fmtSk=v=>v==null?null:(v>0?'+':'')+mins(Number(v).toFixed(2));
const BACK=()=>`<button class="back" data-back><svg width="11" height="18" viewBox="0 0 11 18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 1 2 9l7 8"/></svg>${EMBED?'Back':DASH?'Dashboard':'All games'}</button>`;
const tabsOf=l=>l==='ufc'?FTABS:l==='pga'?GTABS:TABS, cardOf=g=>g.lg==='ufc'?fCard(g):g.lg==='pga'?gCard(g):card(g);
function page(g,tab){if(g.lg==='ufc')return fightPage(g,tab);if(g.lg==='pga')return golfPage(g,tab);matchup(g,tab)}
async function xfind(r){try{if(r.lg==='ufc'){const d=await xfile('ufc','ufc.json',6e4);for(const e of d.events||[])for(const f of e.fights||[])if(String(f.id)===r.id)return dayOf(f.date)}
  else{const o=await xfile('pga','pga/odds.json',3e5);if(o&&String(o.event_id)===r.id){const t=today(),end=addDay(o.start,3);return t<o.start?o.start:t>end?end:t}}}catch(e){}return null}

/* ---------- how it works */
const NM={'pass.off':'Passing','pass.def':'Pass defense','rush.off':'Running','rush.def':'Run defense','sr.off':'Success rate','sr.def':'Success rate allowed','expl.off':'Big plays','expl.def':'Big plays allowed','d3.off':'Third downs','d3.def':'Third-down defense','rz.off':'Red zone TDs','rz.def':'Red zone defense','sack.off':'Avoiding sacks','sack.def':'Getting sacks','to.off':'Protecting the ball','to.def':'Takeaways',st:'Special teams','efg.off':'Shooting','efg.def':'Shot defense','tov.off':'Protecting the ball','tov.def':'Forcing turnovers','orb.off':'Offensive rebounding','orb.def':'Defensive rebounding','ftr.off':'Earning free throws','ftr.def':'Not fouling'};
async function how(){let st=S.study;if(!st)try{st=S.study=SNAP?SNAP.study:await get(MR.base+'study.json')}catch(e){st={}}
  const sec=(l,t)=>{const x=st[l];if(!x)return'';const r=Object.entries(x.typical).sort((a,b)=>b[1]-a[1]),mx=r[0][1];return`<h2>${t}</h2><p>Tested on ${x.games.toLocaleString()} games, ${x.seasons[0]} to ${x.seasons[1]}, using only what was known before each game. On the ${x.heldOut} season it had never seen, these stats alone picked ${(100*x.winners).toFixed(1)}% of winners. Always taking the home team got ${(100*x.homeTeam).toFixed(1)}%.</p><div class="mt">${r.map(([k,v])=>{return`<span>${NM[k]}</span><i style="width:${100*v/mx}%"></i><b>${v.toFixed(1)}</b>`}).join('')}</div><p class="note" style="margin-top:8px">Points a typical edge in that stat is worth on the final margin.</p>`};
  app.innerHTML=`<main class="wrap doc"><div class="mbar" id="wr-head" style="padding:0"><button class="back" data-back><svg width="11" height="18" viewBox="0 0 11 18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 1 2 9l7 8"/></svg>All games</button></div>
  <h1 class="say">What matters most, and how the edges are figured</h1><p style="margin-top:10px">Each area is measured in points: how much better than an average team it makes you over a full game. Before that, every stat is adjusted for the opponents a team has faced, and small samples are pulled toward average.</p>
  ${sec('nfl','NFL')}${sec('nba','NBA')}${sec('cbb','College basketball')}
  <h2>The other leagues</h2><p>These use published ratings and were not tested here. <b>College football</b> uses SP+, which already reports offense, defense and special teams in points. <b>NHL</b> converts MoneyPuck expected goals into goals per game; the discounts for small samples are judgment calls. <b>Soccer</b> uses the attack and defense ratings from your goal model. <b>MLB</b> uses each team\u2019s runs per game from box scores, split into the lineup, the starters and the bullpen, with a half-strength ballpark adjustment so Coors Field doesn\u2019t flatter the Rockies\u2019 hitters.</p><p><b>UFC</b> and <b>PGA Tour</b> pages show your dashboard models as they are: the fight model\u2019s win chance and likely result, and the golf model\u2019s chances for every player in the field. Fighter stats are UFC career numbers.</p>
  ${NOODDS?'':`<h2>The pick and its record</h2><p>The colored box is your dashboard\u2019s pick and its chance to win, which follows Vegas. \u201cModel alone\u201d shows when your model likes the other team. The squares are every team this season at about the same win chance: green won, hollow lost. When there are more than 80, a bar shows the share that won.</p><p><b>Pick sheet</b> puts a day\u2019s games on one list, biggest gap between your model and Vegas first. A big gap isn\u2019t an edge by itself. When the two picked different teams this season, Vegas has been right a little more often.</p>`}
  <h2>Player matchups</h2><p>Each defense is ranked by what it allows to a position compared with what those same offenses usually get, so a soft schedule doesn\u2019t flatter it.</p><p>We also tested an \u201cexpected tonight\u201d number: a player\u2019s average adjusted for the defense he faces. On the newest full season it cut the typical miss by about 0.5% in college basketball and 0.2% in the NBA, with no clear gain in the NFL. That is too small to be worth showing, so you get the matchup tag and not a made-up projection. The tags for college football and the NHL use the same method but were not tested.</p>
  <h2>Stats rank and power rating</h2><p>The \u201cstats 7th\u201d beside a record is a team\u2019s stats rank. It orders teams by the same areas the edges use, all added up, so the rank and the edge always agree. The power rating on the Form tab is your dashboard\u2019s own rating and can put teams in a different order.</p>
  <h2>What it can\u2019t see</h2><p>The edges come from season numbers, so they don\u2019t drop when a starting quarterback or goalie is out. The Hurt line on each card lists regulars on the injury report. Your model\u2019s projected score, shown at the top of each matchup, does account for the main injuries in the NFL and NBA. If the two disagree, check the injuries first.</p>
  <h2>Where the numbers come from</h2><p>nflverse play-by-play, hoopR box scores, CollegeFootballData, MoneyPuck.com, American Soccer Analysis, ESPN and your Game Center models. Statistical info, not betting advice.</p><div style="height:48px"></div></main>`}

/* ---------- routing (the preview page can't use the address bar, so it keeps its place in memory) */
let mem='';const here=()=>SNAP?mem:location.hash,nav=h=>{if(SNAP){mem=h;moved()}else location.hash=h};
function route(){const p=here().replace(/^#\/?/,'').split('/');if(p[0]==='how')return{how:1};if(p[0]==='sheet')return{sheet:1,day:/^\d{4}-\d\d-\d\d$/.test(p[1])?p[1]:null};if(LG[p[0]]&&p[1])return{lg:p[0],id:p[1],tab:tabsOf(p[0]).some(t=>t[0]===p[2])?p[2]:tabsOf(p[0])[0][0]};return{day:/^\d{4}-\d\d-\d\d$/.test(p[0])?p[0]:null}}
const findG=r=>Object.values(S.ev).flat().find(g=>g.lg===r.lg&&g.id===r.id);
let tok=0,hop=0;   // hop: this game was opened from the list here, so Back is the browser's own Back
async function render(){const r=route(),me=++tok;if(r.how)return how();
  if(r.id&&XL[r.lg]){let g=findG(r);if(!g){app.innerHTML='<main class="wrap"><div class="sk" style="margin-top:80px"></div></main>';const d=await xfind(r);if(d){await loadDay(d);S.day=d;g=findG(r)}}
    if(r.lg==='pga'&&g)await xfile('pgas','pga_stats.json',36e5).catch(()=>{});
    if(me!==tok)return;if(!g){app.innerHTML=`<main class="wrap"><div class="empty"><b>That ${r.lg==='ufc'?'fight':'tournament'} isn\u2019t on the schedule</b><button class="tbtn" data-go="#/" style="margin-top:12px">See today\u2019s games</button></div></main>`;return}
    page(g,r.tab);return}
  if(r.id){let g=findG(r);if(!g){app.innerHTML='<main class="wrap"><div class="sk" style="margin-top:80px"></div></main>';const s=(await slate()).games.find(x=>x.lg===r.lg&&x.id===r.id),d=s?dayOf(s.t):S.day||today();await loadDay(d);S.day=d;g=findG(r);
      if(!g&&!SNAP)try{const j=await get(API+LG[r.lg][1]+'/summary?event='+r.id),c=j.header&&j.header.competitions[0];if(c){const dd=ET(new Date(c.date));await loadDay(dd);S.day=dd;g=findG(r)}}catch(e){}}
    if(me!==tok)return;if(!g){app.innerHTML=`<main class="wrap"><div class="empty"><b>That game isn\u2019t on the schedule</b><button class="tbtn" data-go="#/" style="margin-top:12px">See today\u2019s games</button></div></main>`;return}
    await Promise.allSettled([league(g.lg),injNow()]);if(me!==tok)return;matchup(g,r.tab);extra(g);return}
  S.sheet=!!r.sheet;S.day=r.day||S.day||(SNAP&&SNAP.open)||today();schedule();if(!S.ev[S.day])await loadDay(S.day);if(me!==tok)return;schedule();scrollTo(0,S.y);
  const L=[...new Set(S.ev[S.day].map(g=>g.lg))].filter(l=>!XL[l]&&stale(l));if(L.length||!S.X.inj||(!NOODDS&&!S.X.picks)){await Promise.allSettled([...L.map(league),injNow()]);S.pkq=1;applyPicks();if(me===tok){const y=scrollY;schedule();scrollTo(0,y)}}}
function moved(){tipOff();const r=route();render().then(()=>{if(r.id||r.how)scrollTo(0,0)})}
addEventListener('hashchange',()=>{const r=route();if(!r.id&&!r.how)hop=0;moved()});
/* The dashboard's PC copy is a file, so the browser won't let it reach into this page (or this page into it). They trade short messages instead: it says which
   game was tapped, with the weather and price; this page says Back, which details link was tapped, and where it is. PX stays empty on the live site and with older PC copies. */
let PX=null;const toDash=m=>{try{parent.postMessage(m,'*')}catch(e){}};
if(EMBED&&parent!==window){
  addEventListener('message',e=>{const m=e.data;if(e.source!==parent||!m||m.mgc!=='hi')return;PX={x:m.x&&typeof m.x==='object'?m.x:null};toDash({mgc:'at',h:location.hash});const r=route(),g=r.id&&PX.x&&!XL[r.lg]&&document.querySelector('.facts')&&findG(r);if(g){matchup(g,r.tab);extra(g)}});
  addEventListener('hashchange',()=>{if(PX)toDash({mgc:'at',h:location.hash})});
  document.addEventListener('click',e=>{const a=PX&&e.target.closest&&e.target.closest('a[href]');if(!a)return;const u=new URL(a.href);if(u.origin!==location.origin||!/^\/dashboard\/?/.test(u.pathname))return;e.preventDefault();toDash({mgc:'open',lg:u.searchParams.get('lg'),g:u.searchParams.get('g'),d:u.searchParams.get('d')})},true);
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-go],[data-back],[data-day],[data-lg],[data-more],[data-tab],[data-ball],[data-gpick],[data-fall]');if(!b||b===document.documentElement)return;const d=b.dataset;
  if(d.go){const r0=route(),r1=/^#\/(how$|[a-z]+\/\w+$)/.test(d.go)&&!/^#\/sheet/.test(d.go);if(!r0.id&&!r0.how){S.y=scrollY;hop=r1&&!SNAP?1:0}nav(d.go)}
  else if('back'in d){const r=route();if(PX&&PX.x&&r.id&&PX.x.lg===r.lg&&String(PX.x.id)===r.id){toDash({mgc:'back'});return}if(DASH&&!EMBED){history.length>1?history.back():location.assign('../dashboard/');return}if(hop){hop=0;history.back();return}nav(homeH())}
  else if(d.day){S.y=0;S.day=d.day;here()===homeH()?render():nav(homeH())}
  else if(d.lg){S.lg=d.lg;ls.set('mr_lg',d.lg);schedule()}
  else if(d.more){S.open[d.more]=1;const y=scrollY;schedule();scrollTo(0,y)}
  else if(d.ball){const g=findG(route());S.ball={id:g.id,side:d.ball};$('#fo').outerHTML=paneClash(g,team(g,'a'),team(g,'h'),edges(g));$(`[data-ball=${d.ball}]`).focus({preventScroll:true})}
  else if(d.tab){const r=route(),y=Math.min(scrollY,$('.mu .bar').offsetTop);const h=`#/${r.lg}/${r.id}/${d.tab}`;SNAP?mem=h:history.replaceState(null,'',h);page(findG(r),d.tab);scrollTo(0,y);const t=$(`[data-tab=${d.tab}]`);t&&t.focus({preventScroll:true})}
  else if(d.fall){S.open[d.fall]=1;const y=scrollY;page(findG(route()),'field');scrollTo(0,y)}
  else if(d.gpick){const g=findG(route()),c=S.gp[g.id]||[],id=d.gpick;S.gpq=S.gpq&&S.gpq.g===g.id?S.gpq:{g:g.id,n:[]};if(!S.gpq.n.includes(id))S.gpq.n.push(id);
    if(S.gpq.n.length>=2){S.gp[g.id]=S.gpq.n.slice(-2);S.gpq=null;const h=`#/pga/${g.id}/h2h`;SNAP?mem=h:history.replaceState(null,'',h);page(g,'h2h');scrollTo(0,0)}else{b.setAttribute('aria-pressed','true');document.querySelectorAll('[data-gpick]').forEach(x=>{if(x!==b)x.setAttribute('aria-pressed','false')})}}});
document.addEventListener('change',e=>{const s=e.target.closest('[data-gp]');if(!s)return;const g=findG(route()),c=[...(S.gp[g.id]||[])];c[s.dataset.gp==='a'?0:1]=s.value;S.gp[g.id]=c;const y=scrollY;page(g,'h2h');scrollTo(0,y);const n=$(`[data-gp=${s.dataset.gp}]`);n&&n.focus({preventScroll:true})});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.dataset&&e.target.dataset.gpick)e.target.click();if(e.key==='Escape'&&(route().id||route().how))nav(homeH());const t=e.target.closest&&e.target.closest('.tabs button');if(t&&/Arrow(Left|Right)/.test(e.key)){const n=e.key==='ArrowRight'?t.nextElementSibling:t.previousElementSibling;n&&n.click()}});
/* one tooltip for hover, tap and keyboard focus */
const tip=$('#tip');function tipOn(el){tip.textContent=el.dataset.tip;tip.hidden=false;const r=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;tip.style.left=Math.min(innerWidth-w-8,Math.max(8,r.left+r.width/2-w/2))+'px';tip.style.top=(r.top-h-8<4?r.bottom+8:r.top-h-8)+'px'}function tipOff(){tip.hidden=true}
for(const v of['pointerover','focusin','click'])document.addEventListener(v,e=>{const t=e.target.closest&&e.target.closest('[data-tip]');t?tipOn(t):tipOff()});addEventListener('scroll',tipOff,{passive:true});
/* live scores: a league with a game on is asked again as soon as ESPN has a new copy (every 10 s), everything every 5 min. The page is drawn again only when something changed. */
let last=Date.now(),beat=0,press=0;addEventListener('pointerdown',()=>{press=Date.now()},true);for(const k of['pointerup','pointercancel'])addEventListener(k,()=>setTimeout(()=>{press=0},60),true);
const sig=()=>JSON.stringify([[...(S.ev[S.day]||[])].sort((a,b)=>(a.lg+a.id)<(b.lg+b.id)?-1:1),S.miss[S.day],S.DT,(S.X.inj||{}).at,((S.X.picks||{}).d||{}).updated]);
async function tick(){if(SNAP||document.hidden||(beat&&Date.now()-beat<2e4))return;const day=S.day,ev=S.ev[day];if(!ev)return;const now=Date.now(),
  all=now-last>=3e5,hot=new Set(ev.filter(g=>g.st==='in'||(g.st==='pre'&&Math.abs(new Date(g.t)-now)<9e5)).map(g=>g.lg).concat(S.miss[day]||[])),due=new Set([...hot].filter(l=>now>=(NX[l+day]||last+3e4)));
  if(!all&&!due.size)return;const me=beat=now,was=sig();try{for(const l of due)if(XL[l])NX[l+day]=now+3e4;if(all)last=now;await loadDay(day,all?null:due);
    await Promise.allSettled([...new Set(ev.map(g=>g.lg))].filter(l=>!XL[l]&&stale(l)).map(league).concat(injNow()))}finally{if(beat===me)beat=0}
  if(day!==S.day||sig()===was)return;redraw()}
function redraw(){if(Date.now()-press<3000){setTimeout(redraw,200);return}const r=route();if(r.how)return;const op=[...document.querySelectorAll('.unit')].map(x=>x.open),y=scrollY;if(r.id){const g=findG(r);if(g&&!(g.lg==='pga'&&r.tab==='h2h'&&document.activeElement&&document.activeElement.tagName==='SELECT')){page(g,r.tab);document.querySelectorAll('.unit').forEach((x,i)=>x.open=op[i])}}else schedule();scrollTo(0,y)}
setInterval(tick,500);
const wake=()=>{if(document.hidden)return;if(beat&&Date.now()-beat>3000)beat=0;tick()};document.addEventListener('visibilitychange',wake);addEventListener('pageshow',wake);addEventListener('online',()=>{for(const k in NX)NX[k]=0;wake()});
if(!SNAP&&'serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
render();
