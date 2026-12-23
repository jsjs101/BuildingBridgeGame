'use strict';
(async()=>{
  const $=id=>document.getElementById(id);
  const time=milliseconds=>(milliseconds/1000).toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+'초';
  const date=new Intl.DateTimeFormat('ko-KR',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const history=new Map(),tableRows=new Map(),timelineRows=new Map();
  let settings,entries=[],boardRevision='',cursor=null,timer=0,busy=false,requestController=null,failures=0,stopped=false;
  let notifications=[],currentEvent=null,selectedStudent='',recentStudents=new Set();
  let demoData=null,viewVersion=0;
  const node=(tag,text,className)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;if(className)element.className=className;return element};
  function message(text){$('status').textContent=text;$('status').hidden=!text}
  function connection(text,state){$('live').textContent=text;$('live').dataset.state=state}
  function demoBoard(payload){
    if(payload.cursor!==null&&payload.cursor!==undefined&&payload.before===undefined){
      const index=(demoData.events.length-500)%500,entry=demoData.entries[index];
      entry.attempts++;entry.totalElapsedMs=45000+(demoData.events.length*7919)%420000;
      demoData.events.push(demoEvent(entry,demoData.events.length+1,new Date().toISOString()));
    }
    const total=demoData.events.length,end=payload.before!==undefined?payload.before-1:payload.cursor===null?total:Math.min(total,payload.cursor+100);
    const start=payload.before!==undefined||payload.cursor===null?Math.max(0,end-100):payload.cursor;
    return {ok:true,monitorVersion:1,publicBoard:true,courseId:'three-stage',boardRevision:'demo-'+total,entries:payload.boardRevision==='demo-'+total?null:demoData.entries,events:demoData.events.slice(start,end),cursor:end,eventTotal:total,hasMore:end<total,reset:false,serverTime:new Date().toISOString()};
  }
  function demoEvent(entry,id,receivedAt){
    const rank=1+demoData.entries.filter(other=>other.difficulty===entry.difficulty&&other.totalElapsedMs<entry.totalElapsedMs).length;
    const overallRank=1+demoData.entries.filter(other=>other.totalElapsedMs<entry.totalElapsedMs).length;
    const count=demoData.entries.filter(other=>other.difficulty===entry.difficulty).length;
    return {...entry,id,receivedAt,rank,overallRank,percentile:Math.round(rank/count*1000)/10};
  }
  async function api(action,payload={}){
    if(demoData)return demoBoard(payload);
    const controller=new AbortController();requestController=controller;
    const timeout=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetch(settings.webAppUrl,{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({system:'ultimate',action,...payload}),signal:controller.signal});
      if(!response.ok)throw new Error('서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
      const result=await response.json();
      if(result.system!=='ultimate')throw new Error('랭킹 서버 주소와 웹 앱 배포를 확인하세요.');
      if(!result.ok){
        const text=action==='monitor'&&/학번은 학년|지원하지 않는 요청/.test(result.error)?'최신 Ultimate.gs를 저장하고 웹 앱을 새 버전으로 배포하세요.':result.error;
        throw new Error(text);
      }
      return result;
    }catch(error){
      if(controller.signal.aborted)throw new Error(navigator.onLine?'서버 응답이 지연되고 있습니다. 다시 연결합니다.':'인터넷 연결을 확인하세요.');
      throw error;
    }finally{clearTimeout(timeout);if(requestController===controller)requestController=null}
  }
  function renderTable(){
    const scrollTop=$('tableScroll').scrollTop;
    const difficulty=$('difficulty').value,query=$('search').value.trim().toLocaleLowerCase();
    const sorted=entries.filter(entry=>difficulty==='all'||entry.difficulty===difficulty).sort((a,b)=>a.totalElapsedMs-b.totalElapsedMs||a.studentId.localeCompare(b.studentId));
    let rank=0,lastTime=-1;
    const ranked=sorted.map((entry,index)=>{if(entry.totalElapsedMs!==lastTime)rank=index+1;lastTime=entry.totalElapsedMs;return {entry,rank}});
    const visible=ranked.filter(({entry})=>(entry.studentId+' '+entry.studentName).toLocaleLowerCase().includes(query));
    const fragment=document.createDocumentFragment(),kept=new Set();
    for(const {entry,rank} of visible){
      const key=entry.recordKey;
      let row=tableRows.get(key);
      if(!row){row=node('tr');for(let i=0;i<6;i++)row.append(node('td'));tableRows.set(key,row)}
      const signature=JSON.stringify([entry,rank,selectedStudent===entry.studentId,recentStudents.has(entry.studentId)]);
      if(row.dataset.signature!==signature){
        row.dataset.signature=signature;row.className=[rank<=3?'topRank':'',selectedStudent===entry.studentId?'isSelected':'',recentStudents.has(entry.studentId)?'isRecent':''].filter(Boolean).join(' ');
        row.cells[0].replaceChildren(node('span',rank,'rankBadge'));
        row.cells[1].textContent=entry.studentId;
        row.cells[2].textContent=entry.studentName;if(entry.demoMode)row.cells[2].append(node('span','데모','demoBadge'));
        row.cells[3].textContent=entry.difficulty==='hard'?'어려움':'쉬움';row.cells[4].textContent=entry.attempts+'회';row.cells[5].textContent=time(entry.totalElapsedMs);
      }
      kept.add(key);fragment.append(row);
    }
    for(const [key,row] of tableRows)if(!kept.has(key)){row.remove();tableRows.delete(key)}
    $('rankings').append(fragment);
    $('tableScroll').scrollTop=scrollTop;
    $('emptyRankings').hidden=visible.length>0;$('emptyRankings').textContent=query?'검색 결과가 없습니다.':'등록된 기록이 없습니다.';
    $('visibleCount').textContent=visible.length.toLocaleString()+'명 / '+sorted.length.toLocaleString()+'명';
    $('rankingTitle').textContent=difficulty==='all'?'전체 순위':(difficulty==='hard'?'어려움':'쉬움')+' 순위';
    $('participantCount').textContent=entries.length.toLocaleString()+'명';
    $('bestTime').textContent=sorted.length?time(sorted[0].totalElapsedMs):'—';
  }
  function openEvent(event,isNew){
    currentEvent=event;
    $('arrivalTitle').textContent=isNew?'새 완주 기록':'완주 기록';$('arrivalName').textContent=event.studentName;
    $('arrivalStudent').textContent=event.studentId+(event.demoMode?' · 데모':'');
    $('arrivalRank').textContent=event.overallRank+'위';$('arrivalTime').textContent=time(event.totalElapsedMs);
    $('arrivalDifficulty').textContent=(event.difficulty==='hard'?'어려움':'쉬움')+' · '+event.rank+'위';
    $('arrivalAttempts').textContent=event.attempts+'회';$('arrivalAt').textContent=date.format(new Date(event.receivedAt));
    updateQueue();$('arrival').showModal();$('dismiss').focus();
  }
  function updateQueue(){
    $('queued').textContent=notifications.length?'대기 '+notifications.length+'건':'';
    $('dismissAll').hidden=notifications.length===0;
  }
  function openNext(){if(!$('arrival').open&&notifications.length&&$('alerts').checked&&!document.hidden)openEvent(notifications.shift(),true);else updateQueue()}
  function renderHistory(){
    const viewport=$('timelineScroll'),scrollTop=viewport.scrollTop,scrollHeight=viewport.scrollHeight;
    const previousFirst=$('timeline').firstElementChild?.dataset.id;
    const fragment=document.createDocumentFragment();
    for(const event of [...history.values()].sort((a,b)=>b.id-a.id)){
      let row=timelineRows.get(event.id);
      if(!row){
        row=node('li');row.dataset.id=event.id;const button=node('button',undefined,'timelineEntry');button.type='button';
        const top=node('span'),stamp=node('time',date.format(new Date(event.receivedAt)));stamp.dateTime=event.receivedAt;
        top.append(node('strong',event.studentName),stamp);
        const bottom=node('span');bottom.append(node('small',event.studentId+' · '+(event.difficulty==='hard'?'어려움':'쉬움')+(event.demoMode?' · 데모':'')),node('b',event.overallRank+'위 · '+time(event.totalElapsedMs)));
        button.append(top,bottom);button.onclick=()=>openEvent(event,false);row.append(button);timelineRows.set(event.id,row);
      }
      fragment.append(row);
    }
    $('timeline').append(fragment);$('emptyTimeline').hidden=history.size>0;
    $('emptyTimeline').textContent='아직 접수된 완주가 없습니다.';
    $('older').hidden=!history.size||Math.min(...history.keys())<=1;
    viewport.scrollTop=scrollTop>0&&previousFirst!==$('timeline').firstElementChild?.dataset.id?scrollTop+viewport.scrollHeight-scrollHeight:scrollTop;
  }
  function schedule(delay){clearTimeout(timer);if(!stopped&&!document.hidden&&(navigator.onLine||demoData))timer=setTimeout(refresh,delay)}
  async function refresh(){
    if(busy||stopped||document.hidden)return;
    if(!navigator.onLine&&!demoData){connection('오프라인','offline');message('인터넷 연결을 확인하세요.');$('dashboard').setAttribute('aria-busy','false');return}
    clearTimeout(timer);busy=true;$('refresh').disabled=true;$('older').disabled=true;$('dashboard').setAttribute('aria-busy','true');
    const version=viewVersion;
    let delay=10000;
    try{
      if(!settings&&!demoData){
        let rankingSettings;
        if(location.protocol==='file:')rankingSettings=readBoothFileAsset('project-settings.json').ranking;
        else{
          const response=await fetch('project-settings.json',{cache:'no-store'});
          if(!response.ok)throw new Error('랭킹 설정을 불러오지 못했습니다. 새로고침을 눌러주세요.');
          rankingSettings=(await response.json()).ranking;
        }
        if(!rankingSettings?.enabled||!rankingSettings.webAppUrl)throw new Error('project-settings.json에서 랭킹 서버 주소를 설정하세요.');
        settings=rankingSettings;
      }
      if(version!==viewVersion)return;
      const initial=cursor===null,previousCursor=cursor;
      const result=await api('monitor',{cursor,boardRevision});
      if(version!==viewVersion)return;
      if(result.monitorVersion!==1||result.publicBoard!==true||result.courseId!=='three-stage')throw new Error('최신 Ultimate.gs를 저장하고 웹 앱을 새 버전으로 배포하세요.');
      if(result.reset){history.clear();timelineRows.clear();$('timeline').replaceChildren();notifications=[];if($('arrival').open)$('arrival').close()}
      if(result.entries){entries=result.entries;boardRevision=result.boardRevision}
      const incoming=result.events.filter(event=>!history.has(event.id));
      incoming.forEach(event=>history.set(event.id,event));cursor=result.cursor;
      recentStudents=new Set(!initial&&!result.reset?incoming.map(event=>event.studentId):[]);
      if(result.entries||incoming.length||result.reset)renderTable();
      if(incoming.length||result.reset||initial)renderHistory();
      if(!initial&&!result.reset&&$('alerts').checked)notifications.push(...incoming.filter(event=>event.id>previousCursor));
      $('arrivalCount').textContent=result.eventTotal.toLocaleString()+'건';
      $('syncedAt').textContent=new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(result.serverTime))+' 갱신';
      failures=0;message('');connection(demoData?'테스트 데이터':'실시간 연결',demoData?'waiting':'online');
      openNext();
      delay=result.hasMore?0:10000;
    }catch(error){
      if(stopped||version!==viewVersion)return;
      failures++;message(error.message);connection(navigator.onLine?'재연결 대기':'오프라인',navigator.onLine?'waiting':'offline');
      if(cursor===null){$('emptyRankings').textContent='기록을 불러오지 못했습니다.';$('emptyTimeline').textContent='완주 내역을 불러오지 못했습니다.'}
      delay=Math.min(60000,10000*2**Math.min(failures,3));
    }finally{if(version===viewVersion){busy=false;$('refresh').disabled=false;$('older').disabled=false;$('dashboard').setAttribute('aria-busy','false');schedule(delay)}}
  }
  $('demoToggle').onclick=()=>{
    viewVersion++;clearTimeout(timer);requestController?.abort();
    demoData=demoData?null:{entries:[],events:[]};
    if(demoData){
      demoData.entries=Array.from({length:500},(_,index)=>({recordKey:'demo-'+index,studentId:String(1+Math.floor(index/280))+String(1+Math.floor(index%280/35)).padStart(2,'0')+String(1+index%35).padStart(2,'0'),studentName:'테스트 참가자 '+String(index+1).padStart(3,'0'),difficulty:index%2?'hard':'easy',attempts:1,totalElapsedMs:45000+(index*7919)%420000,demoMode:true}));
      const now=Date.now();
      demoData.events=demoData.entries.map((entry,index)=>demoEvent(entry,index+1,new Date(now-(499-index)*40000).toISOString()));
    }
    $('demoToggle').setAttribute('aria-pressed',String(!!demoData));$('demoToggle').textContent=demoData?'테스트 데이터 켜짐':'테스트 데이터';$('demoNotice').hidden=!demoData;
    notifications=[];if($('arrival').open)$('arrival').close();
    history.clear();tableRows.clear();timelineRows.clear();entries=[];cursor=null;boardRevision='';selectedStudent='';recentStudents.clear();failures=0;busy=false;
    $('rankings').replaceChildren();$('timeline').replaceChildren();$('search').value='';$('difficulty').value='all';
    $('tableScroll').scrollTop=0;$('timelineScroll').scrollTop=0;
    for(const id of ['participantCount','bestTime','arrivalCount','visibleCount','syncedAt'])$(id).textContent='—';
    $('emptyRankings').hidden=false;$('emptyTimeline').hidden=false;$('older').hidden=true;message('');
    void refresh();
  };
  $('refresh').onclick=refresh;$('search').oninput=renderTable;$('difficulty').onchange=renderTable;
  $('older').onclick=async()=>{
    if(busy||!history.size)return;
    busy=true;clearTimeout(timer);$('older').disabled=true;$('refresh').disabled=true;
    const version=viewVersion;
    try{
      const result=await api('monitor',{before:Math.min(...history.keys()),boardRevision});
      if(version!==viewVersion)return;
      result.events.forEach(event=>history.set(event.id,event));renderHistory();message('');
    }catch(error){if(version===viewVersion)message(error.message)}
    finally{if(version===viewVersion){busy=false;$('older').disabled=false;$('refresh').disabled=false;schedule(10000)}}
  };
  $('dismiss').onclick=()=>$('arrival').close();
  $('dismissAll').onclick=()=>{notifications=[];$('arrival').close()};
  $('arrival').addEventListener('close',()=>{currentEvent=null;openNext()});
  $('alerts').onchange=()=>{if(!$('alerts').checked){notifications=[];if($('arrival').open)$('arrival').close()}};
  $('showRecord').onclick=()=>{
    selectedStudent=currentEvent.studentId;$('search').value='';$('difficulty').value='all';renderTable();
    const record=entries.find(entry=>entry.studentId===selectedStudent),row=record&&tableRows.get(record.recordKey);
    $('arrival').close();
    if(row)row.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    else message('이 기록은 이후 수정되거나 삭제되었습니다. 접수 내역은 타임라인에서 확인할 수 있습니다.');
  };
  $('fullscreen').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch(error){message('전체 화면을 열지 못했습니다. '+error.message)}
  };
  document.addEventListener('fullscreenchange',()=>{$('fullscreen').textContent=document.fullscreenElement?'전체 화면 종료':'전체 화면'});
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden){void refresh();openNext()}});
  window.addEventListener('online',()=>void refresh());
  window.addEventListener('offline',()=>{if(demoData)return;clearTimeout(timer);connection('오프라인','offline');message('인터넷 연결을 확인하세요. 연결되면 새 기록을 다시 확인합니다.')});
  window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer);requestController?.abort()});
  window.addEventListener('pageshow',event=>{if(event.persisted){stopped=false;void refresh()}});
  await refresh();
})();
