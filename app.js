/* War Room: today's games, and one full-screen comparison per game. Stats only, not betting advice. */
'use strict';
const $=s=>document.querySelector(s), app=$('#app'), esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const LG={nfl:['NFL','football/nfl'],cfb:['College football','football/college-football','&groups=80&limit=300'],nba:['NBA','basketball/nba'],cbb:['College basketball','basketball/mens-college-basketball','&groups=50&limit=400'],nhl:['NHL','hockey/nhl'],epl:['Premier League','soccer/eng.1'],mls:['MLS','soccer/usa.1']};
const HEAD={nfl:'nfl',nba:'nba',nhl:'nhl',cfb:'college-football',cbb:'mens-college-basketball'}, API='https://site.api.espn.com/apis/site/v2/sports/', SNAP=MR.snap||null;
const ls={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const S={day:null,lg:ls.get('mr_lg')||'all',D:{},ev:{},slate:null,open:{},sum:{},miss:{},got:{},y:0};
const DASH=/[?&]from=dash\b/.test(location.search);  // opened from a game card on the dashboard: Back goes there
const NOODDS=ls.get('mgc_noodds')==='1';            // the dashboard's "no odds" switch also hides them here
const get=async(u,ms=12000)=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(u,{signal:c.signal,cache:'no-cache'});if(!r.ok)throw Error(r.status);return await r.json()}finally{clearTimeout(t)}};
const ET=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(d), dayOf=t=>t.length<11?t:ET(new Date(t)), today=()=>SNAP?SNAP.day:ET(new Date());
const addDay=(d,n)=>{const x=new Date(d+'T12:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const fmtD=(d,o)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',...o}), clock=t=>t.length<11?'Time TBD':new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});

/* ---------- data */
async function league(l){if(S.D[l])return S.D[l];const d=SNAP?SNAP.lg[l]:await get(MR.base+l+'.json',20000);if(!d)throw Error('no data');return S.D[l]=d}
async function slate(){if(S.slate)return S.slate;try{S.slate=SNAP?SNAP.slate:await get(MR.base+'slate.json')}catch(e){S.slate={games:[]}}return S.slate}
const num=v=>{const n=parseFloat(v);return isNaN(n)?null:n};
function norm(l,e){const c=e.competitions[0],st=(c.status||e.status),ty=st.type||{},o=(c.odds||[]).find(x=>x&&(x.spread!=null||x.overUnder!=null))||{};
  const tm=w=>{const x=c.competitors.find(q=>q.homeAway===w)||{},t=x.team||{},r=(x.records||[]).find(q=>q.type==='total'||q.name==='overall')||(x.records||[])[0];
    return{id:String(t.id||''),abbr:t.abbreviation,name:t.displayName,short:t.shortDisplayName||t.name,color:t.color,alt:t.alternateColor,logo:t.logo,rec:r&&r.summary,rank:x.curatedRank&&x.curatedRank.current<26?x.curatedRank.current:null,sc:num(x.score)}};
  return{lg:l,id:e.id,t:e.date,st:ty.state||'pre',det:ty.shortDetail||ty.detail||'',h:tm('home'),a:tm('away'),sp:o.spread??null,tot:o.overUnder??null,neu:!!c.neutralSite,ven:c.venue&&c.venue.fullName,city:c.venue&&c.venue.address&&[c.venue.address.city,c.venue.address.state].filter(Boolean).join(', '),tv:((c.broadcasts||[])[0]||{names:[]}).names.join(', ')||null,ttl:((c.notes||[])[0]||{}).headline||null}}
/* one missed request isn't ESPN being down: ask twice, remember which leagues missed, and retry soon */
const get2=async u=>{try{return await get(u)}catch(e){if(e.name==='AbortError')throw e;await new Promise(r=>setTimeout(r,1200));return get(u)}};
/* a stalled signal shouldn't leave the page empty: after 4 s the saved schedule goes up, and the live scores replace it when they land */
async function board(l,day){const k=l+day,had=S.got[k];delete S.got[k];if(had&&Date.now()-had.at<15000)return had.j;
  let late=false;const live=get2(API+LG[l][1]+'/scoreboard?dates='+day.replace(/-/g,'')+(LG[l][2]||''));live.then(j=>{if(late){S.got[k]={j,at:Date.now()};last=0}},()=>{});
  return Promise.race([live,new Promise((_,no)=>setTimeout(()=>{late=true;no(Error('slow'))},4000))])}
async function loadDay(day){const sl=(await slate()).games, out=[], miss=[];
  await Promise.all(Object.keys(LG).map(async l=>{let g=null;const back=sl.filter(x=>x.lg===l&&dayOf(x.t)===day);
    if(!SNAP)try{const j=await board(l,day);g=(j.events||[]).filter(e=>ET(new Date(e.date))===day).map(e=>norm(l,e))}catch(e){miss.push(l);const had=(S.ev[day]||[]).filter(x=>x.lg===l);if(had.length)g=had}
    if(!g)g=back.map(x=>({lg:l,id:x.id,t:x.t,st:x.st,det:'',h:{id:x.h,sc:x.hs??null},a:{id:x.a,sc:x.as??null},sp:x.sp,tot:x.tot,neu:!!x.neu}));
    for(const x of g){const m=sl.find(y=>y.lg===l&&(y.id===x.id||(dayOf(y.t)===day&&[y.h,y.a].sort().join()===[x.h.id,x.a.id].sort().join())));if(m){const f=m.h!==x.h.id;if(m.p!=null){x.p=f?100-m.p-(m.dr||0):m.p;x.dr=m.dr}if(m.proj)x.proj=f?[...m.proj].reverse():m.proj;x.sp??=m.sp==null?null:f?-m.sp:m.sp;x.tot??=m.tot}}
    out.push(...g)}));
  S.ev[day]=out;S.miss[day]=miss;return out}
const team=(g,w)=>{const t=(S.D[g.lg]&&S.D[g.lg].teams[g[w].id])||{},e=g[w];return{...t,...Object.fromEntries(Object.entries(e).filter(([,v])=>v!=null)),rec:e.rec||(t.form&&t.form.rec.all)||t.rec||'',color:e.color||t.color,alt:e.alt||t.alt,short:t.short||e.short||e.abbr||'TBD',name:t.name||e.name||'TBD',abbr:e.abbr||t.abbr||'TBD',has:!!t.m}};

/* ---------- color: keep both teams readable on this surface and clearly different from each other */
const lin=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4, gam=c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055;
function lab(h){const[r,g,b]=[0,2,4].map(i=>lin(parseInt(h.substr(i,2),16)/255)),l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);return[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]}
function hex([L,a,b]){const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;return[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(v=>Math.round(255*Math.min(1,Math.max(0,gam(Math.max(0,v))))).toString(16).padStart(2,'0')).join('')}
const dark=()=>{const t=document.documentElement.dataset.theme;return t?t==='dark':matchMedia('(prefers-color-scheme:dark)').matches};
const okHex=c=>/^[0-9a-f]{6}$/i.test(c||''), hashC=s=>hex([.5,.11*Math.cos([...s].reduce((a,c)=>a*31+c.charCodeAt()|0,7)),.11*Math.sin([...s].reduce((a,c)=>a*31+c.charCodeAt()|0,7))]);
function fit(c){const x=lab(c),d=dark();x[0]=d?Math.max(x[0],.64):Math.min(x[0],.62);return hex(x)}
function pair(A,H){const c=t=>{const l=[t.color,t.alt].filter(okHex).filter(x=>{const L=lab(x)[0];return L<.96});return l.length?l:[hashC(t.abbr||'x')]},h0=c(H),a0=c(A),D=(p,q)=>{const x=lab(p),y=lab(q);return 100*Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2])};
  let best=null;for(const[i,h]of h0.entries())for(const[j,a]of a0.entries()){const p=fit(a),q=fit(h),d=D(p,q),s=Math.min(d,24)-(i*5+j*3);if(!best||s>best.s)best={s,d,a:p,h:q}}
  if(best.d<15){const x=lab(best.a);x[0]=dark()?.88:.36;x[1]*=.35;x[2]*=.35;best.a=hex(x);if(D(best.a,best.h)<15){const y=lab(best.h);y[0]=dark()?.64:.62;best.h=hex(y)}}
  const on=c=>{const L=[0,2,4].map(i=>lin(parseInt(c.substr(i,2),16)/255)),y=.2126*L[0]+.7152*L[1]+.0722*L[2];return 1.05/(y+.05)>=4.5?'#fff':'#15202A'};
  return`--a:#${best.a};--h:#${best.h};--at:${on(best.a)};--ht:${on(best.h)}`}
const logo=t=>`<span class="logo" style="background:#${okHex(t.color)?t.color:hashC(t.abbr)}">${esc(t.abbr)}${t.logo&&!SNAP?`<img src="${esc(t.logo)}" alt="" loading="lazy" onload="this.parentNode.classList.add('ok')" onerror="this.remove()">`:''}</span>`;

/* ---------- the comparison itself */
const low=x=>/^\d/.test(x)?x:x.toLowerCase(), ORD=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');
const EVEN={nfl:.25,nba:.3,cbb:.4,cfb:.6,nhl:.03,epl:.06,mls:.06};
function edges(g){const D=S.D[g.lg],A=D&&D.teams[g.a.id],H=D&&D.teams[g.h.id];if(!A||!H)return null;
  const u=D.units.map(u=>{const a=A.u[u.key],h=H.u[u.key];if(!Array.isArray(a)||!Array.isArray(h))return null;const d=h[0]-a[0];return{...u,ar:a[1],hr:h[1],d,w:Math.abs(d)<EVEN[g.lg]?'':d>0?'h':'a'}}).filter(Boolean);
  return u.length?{u,tot:u.reduce((s,x)=>s+x.d,0),max:Math.max(...u.map(x=>Math.abs(x.d))),a:u.filter(x=>x.w==='a').length,h:u.filter(x=>x.w==='h').length,D,A,H}:null}
const amt=(v,D)=>{const n=Math.abs(v),x=D.edge==='goals'?n.toFixed(2):n.toFixed(1);return x+' '+(x==='1.0'||x==='1.00'?D.edge.slice(0,-1):D.edge)};
const pl=(t)=>/[^s]s$/.test(t.short)||/(Jazz|Heat|Magic|Thunder|Wild|Lightning|Avalanche|Kraken|Mammoth|Sox)$/.test(t.short);
const isare=t=>S._pro&&pl(t)?'are':'is', the=t=>S._pro?'the '+t.short:t.short, cap=x=>x[0].toUpperCase()+x.slice(1), mins=x=>String(x).replace(/^-(?=[\d.])/,'\u2212');
/* "Bears lead 2 areas, Bills 1, and 2 are even" */
function tally(E,A,H){const n=E.u.length,ev=n-E.a-E.h;if(E.a===n||E.h===n)return`${cap(the(E.a?A:H))} lead${S._pro&&pl(E.a?A:H)?'':'s'} ${n===2?'both':'all '+n} areas`;if(E.a===E.h)return E.a?`Split: ${E.a} ${E.a>1?'areas':'area'} each${ev?`, ${ev} even`:''}`:'Even across the board';
  const[w,l,x,y]=E.a>E.h?[A,H,E.a,E.h]:[H,A,E.h,E.a];return`${cap(the(w))} lead${S._pro&&pl(w)?'':'s'} ${x} ${x>1?'areas':'area'}${y?`, ${l.short} ${y}`:''}${ev?`${y?', and':','} ${ev} ${ev>1?'are':'is'} even`:''}`}

/* ---------- schedule page */
function missed(){const m=S.miss[S.day]||[],n=m.map(l=>LG[l][0]);if(!m.length)return'';if(navigator.onLine===false)return'You\u2019re offline, so these are saved scores.';
  return m.length===Object.keys(LG).length?'Couldn\u2019t reach ESPN just now, usually a weak signal, so these are saved. Trying again.':`${n.length>2?n.length+' leagues\u2019':n.join(' and ')} scores didn\u2019t load just now. Trying again.`}
function status(g){if(g.st==='in')return`<b class="live">${esc(g.det||'Live')}</b>`;if(g.st==='post')return`<b>${esc(g.det||'Final')}</b>`;return`<b>${clock(g.t)}</b>`}
function card(g){const A=team(g,'a'),H=team(g,'h'),E=edges(g),sc=g.st!=='pre'&&g.a.sc!=null,row=(t,o,r)=>`<div class="tm ${g.st==='post'&&sc&&t.sc<o.sc?'lost':''}">${logo(t)}<div><strong>${t.rank?t.rank+' ':''}${esc(t.short)}</strong><small>${esc(t.rec)}${t.power?`${t.rec?', ':''}power ${ORD(t.power[1])}`:''}</small></div><span class="sc">${sc?t.sc:''}</span></div>`;
  let say='';if(E){S._pro=/nfl|nba|nhl/.test(g.lg);const big=[...E.u].sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))[0],bt=big.d>0?H:A;say=`<div class="foot">${Math.abs(E.tot)<EVEN[g.lg]?'Dead even overall':`<b>${esc((E.tot>0?H:A).abbr)} by ${amt(E.tot,E.D)}</b> overall`}. Biggest gap: ${esc(low(big.label))}, <b>${esc(bt.abbr)} ${amt(big.d,E.D).split(' ')[0]}</b></div>`}
  else if(S.D[g.lg])say='<div class="foot">No comparison: one of these teams is outside the stats database.</div>';
  const mini=E?`<div class="mini" aria-hidden="true">${E.u.map(x=>{const p=Math.max(6,100*Math.abs(x.d)/E.max);return`<span><u>${x.d<0?`<em style="height:${p}%"></em>`:''}</u><u>${x.d>=0?`<em style="height:${p}%"></em>`:''}</u>${x.ab}</span>`}).join('')}</div>`:'';
  return`<button class="card" data-go="#/${g.lg}/${g.id}" style="${pair(A,H)}"><div class="when"><span>${status(g)}${g.ttl?' '+esc(g.ttl):''}</span><span>${esc(g.tv||'')}</span></div><div>${row(A,H)}${row(H,A)}</div>${mini}${say}</button>`}
const strength=g=>{const D=S.D[g.lg];if(!D)return 0;const p=i=>{const t=D.teams[i];return t&&t.power?t.power[1]:999};return p(g.a.id)+p(g.h.id)+3*Math.min(p(g.a.id),p(g.h.id))};
function schedule(){const day=S.day,ev=S.ev[day],ds=[...Array(9)].map((_,i)=>addDay(today(),i-1));if(!ds.includes(day))ds.push(day);ds.sort();
  const cnt={};(ev||[]).forEach(g=>cnt[g.lg]=(cnt[g.lg]||0)+1);const L=Object.keys(LG).filter(l=>cnt[l]);const cur=S.lg!=='all'&&!cnt[S.lg]?'all':S.lg;
  let body='';if(!ev)body=`<div class="grid" style="margin-top:20px">${'<div class="sk"></div>'.repeat(6)}</div>`;
  else if(!ev.length)body=`<div class="empty"><b>No games on ${fmtD(day,{weekday:'long',month:'long',day:'numeric'})}</b><span class="mute">Pick another day above.</span></div>`;
  else for(const l of L){if(cur!=='all'&&cur!==l)continue;let g=ev.filter(x=>x.lg===l);const big=g.length>16,o={in:0,pre:1,post:2};
    g.sort((x,y)=>o[x.st]-o[y.st]||(big?strength(x)-strength(y):0)||(x.t<y.t?-1:1));const cap=cur==='all'?(big?6:99):(big?24:99),k=l+day,all=S.open[k]||g.length<=cap+2;
    body+=`<section><div class="lgh"><h2>${LG[l][0]}</h2><span class="mute">${g.length} ${g.length===1?'game':'games'}${big?', best matchups first':''}</span></div><div class="grid">${(all?g:g.slice(0,cap)).map(card).join('')}</div>${all?'':`<button class="more" data-more="${k}">Show all ${g.length} games</button>`}</section>`}
  app.innerHTML=`<main class="wrap"><header class="top"><h1>War Room</h1><button class="tbtn" data-go="#/how">How it works</button>${SNAP?'':`<button class="tbtn" data-theme aria-label="Switch light or dark">${dark()?'Light':'Dark'}</button>`}</header>
  <nav class="days" aria-label="Day">${ds.map(d=>`<button class="day" data-day="${d}" aria-pressed="${d===day}">${d===today()?'Today':fmtD(d,{weekday:'short'})}<b>${fmtD(d,{month:'short',day:'numeric'})}</b></button>`).join('')}</nav>
  <div class="bar"><div class="chips">${[['all','All',(ev||[]).length],...L.map(l=>[l,LG[l][0],cnt[l]])].map(([k,n,c])=>`<button class="chip" data-lg="${k}" aria-pressed="${cur===k}">${n}<i>${c||''}</i></button>`).join('')}</div></div>
  ${body}<p class="note" style="padding:28px 0 40px">${SNAP?`Preview built ${fmtD(SNAP.day,{month:'long',day:'numeric'})}. Live scores, logos and headshots show on the real site.`:missed()} Statistical info, not betting advice.</p></main>`;
  const p=$('.day[aria-pressed=true]');if(p)p.parentNode.scrollLeft=p.offsetLeft-70}

/* ---------- matchup page */
const val=(m,v)=>{if(v==null)return'n/a';const s=Number(v).toFixed(m.dec);return((m.dec===3||/^(st|punt|ko|fin|gsax)$/.test(m.k)?(v>0?'+':''):'')+s+m.suf).replace(/^-/,'\u2212')};
const LV=['Background','Minor','Matters','Matters most'],lv=n=>n?`<span class="lv" data-tip="${LV[n]}" tabindex="0" aria-label="${LV[n]}">${[1,2,3].map(i=>`<i class="${i<=n?'on':''}"></i>`).join('')}</span>`:'';
const pct=(m,r)=>m.n>1?100*(m.n-r)/(m.n-1):50;
function fly(D,k,A,H){const m={...D.metrics[k],k},a=A.m[k],h=H.m[k];if(!a||!h)return'';const aw=k!=='pace'&&k!=='tpr'&&a[1]<h[1],hw=k!=='pace'&&k!=='tpr'&&h[1]<a[1];
  return`<div class="bf"><div class="nm"><span data-tip="${esc(m.tip)}" tabindex="0">${esc(m.label)}</span>${lv(m.lvl)}</div><div class="v ${aw?'w':''}">${val(m,a[0])}<small>${ORD(a[1])}</small></div><span></span><div class="v r ${hw?'w':''}"><small>${ORD(h[1])}</small>${val(m,h[0])}</div><div class="pr"><span><i style="width:${pct(m,a[1])}%"></i></span><span><i style="width:${pct(m,h[1])}%"></i></span></div></div>`}
function paneEdge(g,A,H,E){if(!E)return none(g);const D=E.D,big=[...E.u].sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))[0],bt=big.d>0?H:A,tw=E.tot>0?H:A,hf=g.neu?0:D.home,net=E.tot+hf,nw=net>0?H:A;
  const lead=tally(E,A,H);
  const inj=g.lg==='nfl'?' Season numbers don\u2019t know who is hurt, so check the Players tab.':'';
  const basics=Object.keys(D.metrics).filter(k=>D.metrics[k].unit==='basic').map(k=>fly(D,k,E.A,E.H)).join('');
  return`<h3 class="say">${esc(lead)}</h3><p>Biggest gap: ${esc(low(big.label))}, where ${esc(the(bt))} ${isare(bt)} worth ${amt(big.d,D)} more per game. ${Math.abs(E.tot)<EVEN[g.lg]?'All areas together, it\u2019s dead even':`All areas together, ${esc(the(tw))} ${S._pro&&pl(tw)?'rate':'rates'} ${amt(E.tot,D)} better`} before home ${/nfl|cfb|epl|mls/.test(g.lg)?'field':g.lg==='nhl'?'ice':'court'}.${inj}</p>
  <div class="cols c2"><div class="box"><div class="ends"><span><i class="sw"></i>${esc(A.abbr)} stronger</span><span>${esc(H.abbr)} stronger<i class="sw H"></i></span></div>
  ${E.u.map(u=>{const t=u.w==='h'?H:A,ms=Object.keys(D.metrics).filter(k=>D.metrics[k].unit===u.key).sort((x,y)=>D.metrics[y].lvl-D.metrics[x].lvl),p=50*Math.abs(u.d)/Math.max(E.max*1.08,{goals:.25}[D.edge]||2);
    return`<details class="unit"><summary><span class="ttl"><b>${esc(u.label)}</b><span>${u.w?`${esc(t.abbr)} by ${amt(u.d,D)}`:'Even'}</span></span><span class="rk ${u.w==='a'?'up':''}">${ORD(u.ar)}</span><span class="tug"><i class="${u.d>0?'H':'A'}" style="width:calc(${p}% - 2px)"></i></span><span class="rk r ${u.w==='h'?'up':''}">${ORD(u.hr)}</span></summary><div class="det"><p>${esc(u.tip)}. Ranked out of ${u.n}.</p>${ms.map(k=>fly(D,k,E.A,E.H)).join('')}</div></details>`}).join('')}
  <p class="sum">All areas together: ${Math.abs(E.tot)<EVEN[g.lg]?'dead even':`${esc(tw.abbr)} by ${amt(E.tot,D)} at a neutral site`}.${hf?` With home ${/nfl|cfb|epl|mls/.test(g.lg)?'field':g.lg==='nhl'?'ice':'court'}: ${esc(nw.abbr)} by ${amt(net,D)}.`:''}</p></div>
  <div><h3 class="h3">The basics</h3><div class="box">${basics}</div><p class="note" style="margin-top:12px">Tap an area to see the stats behind it. Small bars beside a stat show how much it matters. Edges are adjusted for opponents faced; the stats listed are the raw season numbers.</p></div></div>`}
/* head to head: one grid, teams in the banner's order, and a switch for which units are facing off */
const SHORT={'Staying on schedule':'On schedule','Protection vs pass rush':'Protecting the QB','Protection vs havoc':'Avoiding havoc','Power play vs penalty kill':'Power play','Finishing vs goaltending':'Finishing','Blanks vs clean sheets':'Getting a goal','Goal model rating':'Overall rating','Goals, last 6':'Goals, last\u00a06'};
const sn=t=>t.short.length<=9?t.short:t.abbr, ATT=g=>/nhl|epl|mls/.test(g.lg)?'attack':'offense', ONO=g=>ATT(g)==='attack'?'attacking':'on offense';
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
  <div class="seg" role="group" aria-label="Which side of the ball">${btn('a',at,'defense')}${btn('h','defense',at)}</div>
  <div class="box gridbox"><table class="dg"><thead><tr><th scope="col">${n('a')+n('h')?`${esc(sn(A))} ${n('a')}, ${esc(sn(H))} ${n('h')}`:'All even'}</th><th scope="col">${esc(sn(A))} ${off?at:'defense'}</th><th scope="col">${esc(sn(H))} ${off?'defense':at}</th></tr></thead><tbody>${R.map(r=>`<tr><th scope="row"><b data-tip="${esc((off?r.mo:r.md).tip)}" tabindex="0">${esc(SHORT[r.n]||r.n)}</b><span>${r.w?`${esc(sn(T[r.w]))}${r.big?', big edge':' edge'}`:'Even'}</span></th>${cell(r,'a')}${cell(r,'h')}</tr>`).join('')}</tbody></table></div>
  <div class="lgd"><span><i class="s"></i>Solid: big edge</span><span><i class="t"></i>Light: edge</span><span>League rank, with the season stat under it. Most important first.</span></div></section>`}
const init=n=>n.split(' ').map(x=>x[0]).slice(0,2).join('');
/* opponent toughness: top third of the league is tough, bottom third is easy */
const tier=(k,n)=>!k||!n?null:k<=n/3?'tough':k>2*n/3?'easy':'avg', TIER={tough:'Tough matchup',avg:'Average matchup',easy:'Easy matchup'};
const POS={QB:'quarterbacks',RB:'running backs',WR:'receivers',TE:'tight ends',G:'guards',F:'forwards',C:'centers',D:'defensemen'};
function faces(g,p,o){const D=S.D[g.lg],m=(k,t)=>{const x=o.m&&o.m[k];return x?[x[1],D.metrics[k].n,t]:null};
  if(p.cat){const k=p.cat.join('.'),v=o.vsp&&o.vsp[k];return v?[v,(D.vn||{})[k],`against ${POS[p.cat[0]]}`]:null}
  return p.role==='Pass rusher'?m('prot','in pass protection'):p.role==='Ball hawk'?m('give','at protecting the ball'):p.role==='Goalie'?m('xgf','at creating chances'):null}
function panePlayers(g,A,H){const P=A.players||[],Q=H.players||[],inj=t=>(t.inj||[]),hurt=(t,n)=>inj(t).find(x=>x[0]===n),D=S.D[g.lg]||{teams:{}};
  const bars=(p,c,mx)=>{const L=p.l5.map(v=>Array.isArray(v)?v:[v]);return`<div class="l5">${L.map(([v,o,d])=>{const t=D.teams[o],k=t&&t.vsp&&p.cat&&t.vsp[p.cat.join('.')],n=p.cat&&(D.vn||{})[p.cat.join('.')],z=tier(k,n),dt=d?fmtD(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),{month:'short',day:'numeric'}):'';
      return`<button data-tip="${v} ${esc(p.l5n)}${t?` vs ${esc(t.abbr)}`:''}${dt?`, ${dt}`:''}${k?`. ${esc(t.abbr)} ranks ${ORD(k)} of ${n} against ${POS[p.cat[0]]}`:p.cat?'. Opponent not rated':''}"><span class="col"><em>${Math.round(v)}</em><i class="${p.cat?z||'na':''}" style="--c:var(--${c});height:${mx?Math.max(3,78*v/mx):3}%"></i></span><small>${t?esc(t.abbr):o?'Other':''}</small></button>`}).join('')}</div><div class="l5c">Last ${L.length}, ${esc(p.l5n)}</div>`};
  const one=(p,t,o,c,mx)=>{if(!p)return'<div class="pl mute">No regular listed</div>';const f=faces(g,p,o),z=f&&tier(f[0],f[1]),x=hurt(t,p.n);
    return`<div class="pl"><div class="ph"><span class="hd">${esc(init(p.n))}${HEAD[g.lg]&&!SNAP?`<img src="https://a.espncdn.com/combiner/i?img=/i/headshots/${HEAD[g.lg]}/players/full/${p.id}.png&w=130&h=95" alt="" loading="lazy" onerror="this.remove()">`:''}</span><div><b>${esc(p.n)}</b><small>${esc(t.abbr)}${p.p?', '+esc(p.p):''}</small>${x?`<small class="flag"> ${esc(x[2])}</small>`:''}</div></div>${z?`<div class="mtag ${z}"><b>${TIER[z]}</b><span>${esc(o.abbr)} is ${ORD(f[0])} of ${f[1]} ${f[2]}</span></div>`:''}<div class="st">${p.s.map(s=>`<div><b>${esc(s[1]??'n/a')}</b>${esc(s[0])}</div>`).join('')}</div>${p.l5&&p.l5.length?bars(p,c,mx):''}</div>`};
  const roles=[...new Set([...P,...Q].map(p=>p.role))],used=roles.map(r=>{const a=P.find(p=>p.role===r),h=Q.find(p=>p.role===r),mx=Math.max(1,...[a,h].flatMap(p=>((p&&p.l5)||[]).map(v=>Array.isArray(v)?v[0]:v)));return`<div class="pp"><h4>${esc(r)}</h4>${one(a,A,H,'a',mx)}${one(h,H,A,'h',mx)}</div>`}).join('');
  const live=S.sum[g.id],lead=!used&&live&&live.lead.length?live.lead.map(([n,a,h])=>`<tr><td>${a?esc(a[0])+`<small>${esc(a[1])}</small>`:''}</td><th>${esc(n)}</th><td>${h?esc(h[0])+`<small>${esc(h[1])}</small>`:''}</td></tr>`).join(''):'';
  const il=t=>`<div class="box"><h4 class="h3" style="margin:12px 0 4px">${esc(t.short)}</h4><ul class="inj">${inj(t).slice(0,10).map(x=>`<li><span>${esc(x[0])} <small>${esc(x[1])}</small></span><span class="${/out|reserve/i.test(x[2])?'flag':'mute'}">${esc(x[2])}</span></li>`).join('')||'<li class="mute">Nobody listed</li>'}</ul></div>`;
  const ps=D.pstudy,key=used?`<div class="pkey"><p><b>Bar shade is the opponent.</b> The stronger the color, the tougher the defense he faced.</p><div><span><i class="tough"></i>Tough</span><span><i class="avg"></i>Average</span><span><i class="easy"></i>Easy</span></div></div>`:'';
  const why=used?`<p class="note" style="margin-top:14px">Tough is the top third of the league against that position, easy is the bottom third. Ranks account for the offenses each defense has faced.${ps?` Last season, regulars finished ${Math.abs(ps.tough).toFixed(0)}% under their average against tough defenses and ${Math.abs(ps.soft).toFixed(0)}% ${ps.soft<0?'under':'over'} against easy ones.`:''}</p>`:'';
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
  return`<h3 class="h3">Power rating over the last six weeks</h3><div class="tr"><svg viewBox="0 0 ${W} ${HH}" role="img" aria-label="Power rating trend for both teams"><line x1="0" x2="${W-60}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/><text x="0" y="${Y(0)+15}" style="paint-order:stroke;stroke:var(--card);stroke-width:4px">League average</text>${line(a,'a')}${line(h,'h')}<text x="${W-62}" y="${ya+4}" style="fill:var(--ink)">${esc(A.abbr)} ${a.at(-1)[1]>0?'+':''}${a.at(-1)[1]}</text><text x="${W-62}" y="${yh+4}" style="fill:var(--ink)">${esc(H.abbr)} ${h.at(-1)[1]>0?'+':''}${h.at(-1)[1]}</text><text x="0" y="${HH-2}">${fmtD(a[0][0],{month:'short',day:'numeric'})}</text><text x="${W-70}" y="${HH-2}" text-anchor="end">${fmtD(a.at(-1)[0],{month:'short',day:'numeric'})}</text></svg></div>`}
function paneForm(g,A,H){const a=A.form,h=H.form;if(!a||!h)return`<p class="note">Game-by-game results for this league load with the next data update.</p>${trend(A,H)}`;const r=(n,k)=>[n,a.rec[k],h.rec[k]],s3=/epl|mls|nhl/.test(g.lg)?0:undefined,q=(n,k)=>{const x=r(n,k);return s3===0?[...x,0]:x},m=(A.h2h||{})[g.h.id]||[];
  const f1=v=>v==null?null:v.toFixed(s3===0?2:1),stk=x=>({W:'Won ',L:'Lost ',D:'Drew '})[x[0]]+x.slice(1);
  return`${tape([q('Overall','all'),[g.neu?'Away record / home record':`${A.abbr} on the road / ${H.abbr} at home`,a.rec.road,h.rec.home,s3],q('Last 10','l10'),['Against winning teams',a.vsW,h.vsW],['Current streak',a.streak&&stk(a.streak),h.streak&&stk(h.streak),0],['Scored per game',f1(a.pf),f1(h.pf),x=>+x],['Allowed per game',f1(a.pa),f1(h.pa),x=>-x]],A.short,H.short)}
  ${/epl|mls/.test(g.lg)?'<p class="note" style="margin-top:8px">Records read wins, draws, losses.</p>':''}
  <h3 class="h3">Last 10 games, by margin</h3><div class="two">${margins(A,g,'a')}${margins(H,g,'h')}</div>
  <h3 class="h3">Meetings this season</h3>${m.length?`<table class="tape"><tbody>${m.map(x=>`<tr><td class="${x[2]>x[3]?'w':''}">${esc(A.abbr)} ${x[2]}</td><th>${fmtD(x[0],{month:'short',day:'numeric'})}${x[1]==='N'?', neutral site':`, at ${esc(x[1]==='H'?A.abbr:H.abbr)}`}</th><td class="${x[3]>x[2]?'w':''}">${esc(H.abbr)} ${x[3]}</td></tr>`).join('')}</tbody></table>`:'<p class="note">They haven\u2019t played each other yet this season.</p>'}${trend(A,H)}`}
const none=g=>`<div class="empty"><b>No comparison for this one</b><span class="mute">At least one of these teams isn\u2019t in the ${LG[g.lg][0]} stats database. That\u2019s normal for a top-division team playing down a level.</span></div>`;
const TABS=[['edges','Who\u2019s stronger'],['clash','Head to head'],['players','Players'],['coaches','Coaches'],['form','Form']];
function matchup(g,tab){S._pro=/nfl|nba|nhl/.test(g.lg);const A=team(g,'a'),H=team(g,'h'),E=edges(g),sc=g.st!=='pre'&&g.a.sc!=null,nm=t=>t.short;
  const side=(t,c)=>`<div class="side ${c}"><span class="plate">${logo(t)}</span><div><h2${Math.max(...nm(t).split(/[ -]/).map(x=>x.length))>9?' class="lng"':''}>${t.rank?t.rank+' ':''}${esc(nm(t))}</h2><p>${esc(t.rec)}${t.power?`${t.rec?', ':''}power ${ORD(t.power[1])}`:''}</p></div>${sc?`<span class="score">${t.sc}</span>`:''}</div>`;
  const when=g.st==='pre'?`<b>${dayOf(g.t)===today()?'Today':fmtD(dayOf(g.t),{weekday:'short',month:'short',day:'numeric'})}</b>, ${clock(g.t)}${g.tv?', '+esc(g.tv):''}`:`${status(g)}`;
  const fx=[];if(!NOODDS&&g.sp!=null)fx.push(`Line <b>${g.sp===0?'Pick\u2019em':`${esc(g.sp<0?H.abbr:A.abbr)} \u2212${Math.abs(g.sp)}`}</b>`);if(!NOODDS&&g.tot)fx.push(`Total <b>${g.tot}</b>`);if(g.proj)fx.push(`Your model <b>${esc(A.abbr)} ${g.proj[0]}, ${esc(H.abbr)} ${g.proj[1]}</b>`);if(g.ven)fx.push(esc(g.ven)+(g.city?', '+esc(g.city):''));if(g.neu)fx.push('Neutral site');
  const ap=g.p!=null?100-g.p-(g.dr||0):null,win=ap!=null&&!NOODDS?`<div><div class="win"><span>${esc(A.abbr)} ${Math.round(ap)}%</span><span class="sh" role="img" aria-label="Win chance"><i style="flex:${ap}"></i>${g.dr?`<i class="dr" style="flex:${g.dr}" data-tip="Draw ${Math.round(g.dr)}%"></i>`:''}<i style="flex:${g.p}"></i></span><span>${Math.round(g.p)}% ${esc(H.abbr)}</span></div><p class="note">${g.st==='pre'?'Win chance':'Pregame win chance'} from your dashboard${g.dr?`, draw ${Math.round(g.dr)}%`:''}</p></div>`:'<div></div>';
  const pane={edges:paneEdge,clash:paneClash,players:panePlayers,coaches:paneCoach,form:paneForm}[tab](g,A,H,E);
  app.innerHTML=`<main class="mu" style="${pair(A,H)}"><div class="mbar"><button class="back" data-back><svg width="11" height="18" viewBox="0 0 11 18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 1 2 9l7 8"/></svg>${DASH?'Dashboard':'All games'}</button><span class="mute">${LG[g.lg][0]}</span></div>
  <h1 class="hide">${esc(A.name)} at ${esc(H.name)}</h1><div class="hero">${side(A,'A')}${side(H,'H')}<div class="vs">${when}</div></div>
  <div class="wrap"><div class="facts">${win}<div class="fl">${fx.map(x=>`<span>${x}</span>`).join('')}</div></div>
  <div class="bar"><div class="tabs" role="tablist">${TABS.map(([k,n])=>`<button role="tab" aria-selected="${k===tab}" data-tab="${k}">${n}</button>`).join('')}</div></div><div class="pane" role="tabpanel">${pane}</div></div></main>`;
  const s=$('.tabs [aria-selected=true]');if(s)s.parentNode.scrollLeft=s.offsetLeft-60}
/* soccer has no box-score cache, so its leaders come from ESPN when a matchup opens */
async function extra(g){if(SNAP||S.sum[g.id])return;S.sum[g.id]={lead:[]};try{const j=await get(API+LG[g.lg][1]+'/summary?event='+g.id),by={};for(const t of j.leaders||[])for(const c of t.leaders||[]){const x=(c.leaders||[])[0];if(x&&x.athlete)(by[c.displayName]??={})[String(t.team.id)]=[x.athlete.displayName,x.displayValue]}S.sum[g.id].lead=Object.entries(by).map(([n,v])=>[n,v[g.a.id],v[g.h.id]]);const r=route();if(r.id===g.id&&r.tab==='players')render()}catch(e){}}

/* ---------- how it works */
const NM={'pass.off':'Passing','pass.def':'Pass defense','rush.off':'Running','rush.def':'Run defense','sr.off':'Success rate','sr.def':'Success rate allowed','expl.off':'Big plays','expl.def':'Big plays allowed','d3.off':'Third downs','d3.def':'Third-down defense','rz.off':'Red zone TDs','rz.def':'Red zone defense','sack.off':'Avoiding sacks','sack.def':'Getting sacks','to.off':'Protecting the ball','to.def':'Takeaways',st:'Special teams','efg.off':'Shooting','efg.def':'Shot defense','tov.off':'Protecting the ball','tov.def':'Forcing turnovers','orb.off':'Offensive rebounding','orb.def':'Defensive rebounding','ftr.off':'Earning free throws','ftr.def':'Not fouling'};
async function how(){let st=S.study;if(!st)try{st=S.study=SNAP?SNAP.study:await get(MR.base+'study.json')}catch(e){st={}}
  const sec=(l,t)=>{const x=st[l];if(!x)return'';const r=Object.entries(x.typical).sort((a,b)=>b[1]-a[1]),mx=r[0][1];return`<h2>${t}</h2><p>Tested on ${x.games.toLocaleString()} games, ${x.seasons[0]} to ${x.seasons[1]}, using only what was known before each game. On the ${x.heldOut} season it had never seen, these stats alone picked ${(100*x.winners).toFixed(1)}% of winners. Always taking the home team got ${(100*x.homeTeam).toFixed(1)}%.</p><div class="mt">${r.map(([k,v])=>{return`<span>${NM[k]}</span><i style="width:${100*v/mx}%"></i><b>${v.toFixed(1)}</b>`}).join('')}</div><p class="note" style="margin-top:8px">Points a typical edge in that stat is worth on the final margin.</p>`};
  app.innerHTML=`<main class="wrap doc"><div class="mbar" style="padding:0"><button class="back" data-back><svg width="11" height="18" viewBox="0 0 11 18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 1 2 9l7 8"/></svg>All games</button></div>
  <h1 class="say">What matters most, and how the edges are figured</h1><p style="margin-top:10px">Each area is measured in points: how much better than an average team it makes you over a full game. Before that, every stat is adjusted for the opponents a team has faced, and small samples are pulled toward average.</p>
  ${sec('nfl','NFL')}${sec('nba','NBA')}${sec('cbb','College basketball')}
  <h2>The other leagues</h2><p>These use published ratings and were not tested here. <b>College football</b> uses SP+, which already reports offense, defense and special teams in points. <b>NHL</b> converts MoneyPuck expected goals into goals per game; the discounts for small samples are judgment calls. <b>Soccer</b> uses the attack and defense ratings from your goal model.</p>
  <h2>Player matchups</h2><p>Each defense is ranked by what it allows to a position compared with what those same offenses usually get, so a soft schedule doesn\u2019t flatter it.</p><p>We also tested an \u201cexpected tonight\u201d number: a player\u2019s average adjusted for the defense he faces. On the newest full season it cut the typical miss by about 0.5% in college basketball and 0.2% in the NBA, with no clear gain in the NFL. That is too small to be worth showing, so you get the matchup tag and not a made-up projection. The tags for college football and the NHL use the same method but were not tested.</p>
  <h2>What it can\u2019t see</h2><p>The edges come from season numbers, so they don\u2019t drop when a starting quarterback or goalie is out. Your model\u2019s projected score, shown at the top of each matchup, does account for the main injuries in the NFL and NBA. If the two disagree, check the Players tab first.</p>
  <h2>Where the numbers come from</h2><p>nflverse play-by-play, hoopR box scores, CollegeFootballData, MoneyPuck.com, American Soccer Analysis, ESPN and your Game Center models. Statistical info, not betting advice.</p><div style="height:48px"></div></main>`}

/* ---------- routing (the preview page can't use the address bar, so it keeps its place in memory) */
let mem='';const here=()=>SNAP?mem:location.hash,nav=h=>{if(SNAP){mem=h;moved()}else location.hash=h};
function route(){const p=here().replace(/^#\/?/,'').split('/');if(p[0]==='how')return{how:1};if(LG[p[0]]&&p[1])return{lg:p[0],id:p[1],tab:TABS.some(t=>t[0]===p[2])?p[2]:'edges'};return{day:/^\d{4}-\d\d-\d\d$/.test(p[0])?p[0]:null}}
const findG=r=>Object.values(S.ev).flat().find(g=>g.lg===r.lg&&g.id===r.id);
let tok=0;
async function render(){const r=route(),me=++tok;if(r.how)return how();
  if(r.id){let g=findG(r);if(!g){app.innerHTML='<main class="wrap"><div class="sk" style="margin-top:80px"></div></main>';const s=(await slate()).games.find(x=>x.lg===r.lg&&x.id===r.id),d=s?dayOf(s.t):S.day||today();await loadDay(d);S.day=d;g=findG(r);
      if(!g&&!SNAP)try{const j=await get(API+LG[r.lg][1]+'/summary?event='+r.id),c=j.header&&j.header.competitions[0];if(c){const dd=ET(new Date(c.date));await loadDay(dd);S.day=dd;g=findG(r)}}catch(e){}}
    if(me!==tok)return;if(!g){app.innerHTML=`<main class="wrap"><div class="empty"><b>That game isn\u2019t on the schedule</b><button class="tbtn" data-go="#/" style="margin-top:12px">See today\u2019s games</button></div></main>`;return}
    try{await league(g.lg)}catch(e){}if(me!==tok)return;matchup(g,r.tab);extra(g);return}
  S.day=r.day||S.day||(SNAP&&SNAP.open)||today();schedule();if(!S.ev[S.day])await loadDay(S.day);if(me!==tok)return;schedule();scrollTo(0,S.y);
  const L=[...new Set(S.ev[S.day].map(g=>g.lg))].filter(l=>!S.D[l]);if(L.length){await Promise.allSettled(L.map(league));if(me===tok){const y=scrollY;schedule();scrollTo(0,y)}}}
function moved(){tipOff();const r=route();render().then(()=>{if(r.id||r.how)scrollTo(0,0)})}
addEventListener('hashchange',moved);
document.addEventListener('click',e=>{const b=e.target.closest('[data-go],[data-back],[data-day],[data-lg],[data-more],[data-tab],[data-ball],[data-theme]');if(!b||b===document.documentElement)return;const d=b.dataset;
  if(d.go){if(!route().id)S.y=scrollY;nav(d.go)}
  else if('back'in d){if(DASH){history.length>1?history.back():location.assign('../dashboard/');return}nav('#/'+S.day)}
  else if(d.day){S.y=0;S.day=d.day;here()==='#/'+d.day?render():nav('#/'+d.day)}
  else if(d.lg){S.lg=d.lg;ls.set('mr_lg',d.lg);schedule()}
  else if(d.more){S.open[d.more]=1;const y=scrollY;schedule();scrollTo(0,y)}
  else if(d.ball){const g=findG(route());S.ball={id:g.id,side:d.ball};$('#fo').outerHTML=paneClash(g,team(g,'a'),team(g,'h'),edges(g));$(`[data-ball=${d.ball}]`).focus({preventScroll:true})}
  else if(d.tab){const r=route(),y=Math.min(scrollY,$('.mu .bar').offsetTop);const h=`#/${r.lg}/${r.id}/${d.tab}`;SNAP?mem=h:history.replaceState(null,'',h);matchup(findG(r),d.tab);scrollTo(0,y);const t=$(`[data-tab=${d.tab}]`);t&&t.focus({preventScroll:true})}
  else if('theme'in d){const t=dark()?'light':'dark';document.documentElement.dataset.theme=t;ls.set('mr_theme',t);schedule()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(route().id||route().how))nav('#/'+(S.day||today()));const t=e.target.closest&&e.target.closest('.tabs button');if(t&&/Arrow(Left|Right)/.test(e.key)){const n=e.key==='ArrowRight'?t.nextElementSibling:t.previousElementSibling;n&&n.click()}});
/* one tooltip for hover, tap and keyboard focus */
const tip=$('#tip');function tipOn(el){tip.textContent=el.dataset.tip;tip.hidden=false;const r=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;tip.style.left=Math.min(innerWidth-w-8,Math.max(8,r.left+r.width/2-w/2))+'px';tip.style.top=(r.top-h-8<4?r.bottom+8:r.top-h-8)+'px'}function tipOff(){tip.hidden=true}
for(const v of['pointerover','focusin','click'])document.addEventListener(v,e=>{const t=e.target.closest&&e.target.closest('[data-tip]');t?tipOn(t):tipOff()});addEventListener('scroll',tipOff,{passive:true});
/* live scores: every 30 s while something is on, every 5 min otherwise */
let last=Date.now();addEventListener('online',()=>{last=0});setInterval(async()=>{if(SNAP||document.hidden)return;const ev=S.ev[S.day]||[],liv=ev.some(g=>g.st==='in'||(g.st==='pre'&&Math.abs(new Date(g.t)-Date.now())<9e5));if(Date.now()-last<((S.miss[S.day]||[]).length?1e4:liv?3e4:3e5))return;last=Date.now();await loadDay(S.day);const r=route();if(r.how)return;const op=[...document.querySelectorAll('.unit')].map(x=>x.open),y=scrollY;if(r.id){const g=findG(r);if(g){matchup(g,r.tab);document.querySelectorAll('.unit').forEach((x,i)=>x.open=op[i])}}else schedule();scrollTo(0,y)},5000);
{const t=(DASH&&(ls.get('mgc_theme')||'dark'))||ls.get('mr_theme');if(t)document.documentElement.dataset.theme=t}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>render());
if(!SNAP&&'serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
render();
