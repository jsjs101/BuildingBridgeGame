'use strict';

function studentNumberError(studentId){
  if(!/^[123][0-9]{4}$/.test(studentId))return '학년 1자리, 반 2자리, 번호 2자리를 모두 입력해 주세요.';
  const grade=Number(studentId[0]),classroom=Number(studentId.slice(1,3)),number=Number(studentId.slice(3));
  if(classroom<1||classroom>(grade===1?8:10))return grade===1?'1학년 반은 01~08까지 입력할 수 있어요.':'2·3학년 반은 01~10까지 입력할 수 있어요.';
  if(number<1||number>35)return '번호는 01~35까지 입력할 수 있어요.';
  return '';
}

function createBridgeRanking(settings){
  let identity=null,lastSnapshot=null,openDialogs=0;
  const sessionKey='trusslab-ultimate:identity-three';
  const saved=sessionStorage.getItem(sessionKey);
  if(saved)identity=JSON.parse(saved);
  const persist=()=>sessionStorage.setItem(sessionKey,JSON.stringify(identity));
  const node=(tag,text,className)=>{
    const element=document.createElement(tag);
    if(text!==undefined)element.textContent=text;
    if(className)element.className=className;
    return element;
  };
  async function request(action,payload={},signal){
    if(!settings.enabled||!settings.webAppUrl)throw new Error('랭킹 서버 주소를 설정해 주세요.');
    const url=new URL(settings.webAppUrl);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    const abort=()=>controller.abort();
    if(signal?.aborted)controller.abort();
    else signal?.addEventListener('abort',abort,{once:true});
    const options={credentials:'omit',signal:controller.signal};
    if(action==='submit'){
      options.method='POST';
      options.headers={'Content-Type':'text/plain;charset=utf-8'};
      options.body=JSON.stringify({system:'ultimate',action,...payload});
    }else{
      url.searchParams.set('system','ultimate');
      url.searchParams.set('action',action);
      for(const [key,value] of Object.entries(payload))url.searchParams.set(key,value);
    }
    try{
    const response=await fetch(url,options);
    if(!response.ok)throw new Error('랭킹 서버에 연결하지 못했습니다.');
    const result=await response.json();
    if(result.system!=='ultimate')throw new Error('새 Apps Script 코드를 저장한 뒤 웹 앱을 새 버전으로 배포해 주세요.');
    if(!result.ok)throw new Error(result.error);
    if((action==='lookup'||action==='submit'&&!payload.action)&&result.courseId!=='three-stage')throw new Error('3단계 코스용 Ultimate.gs를 저장하고 웹 앱을 새 버전으로 배포해 주세요.');
    return result;
    }catch(error){
      if(controller.signal.aborted&&!signal?.aborted)throw new Error('서버 응답이 지연되고 있습니다. 잠시 후 다시 연결해 주세요.');
      throw error;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
  }
  function dialog(title){
    const previous=document.activeElement;
    const modal=node('dialog',undefined,'ultimateRanking');
    const heading=node('h1',title);
    const content=node('div',undefined,'ultimateRankingContent');
    const brand=node('span','TRUSS LAB','ultimateModalBrand');
    modal.append(brand,heading,content);
    document.body.append(modal);
    modal.addEventListener('close',()=>{modal.remove();if(previous?.isConnected)previous.focus()},{once:true});
    modal.showModal();
    openDialogs++;
    window.dispatchEvent(new CustomEvent('trusslab-dialog-change',{detail:{open:true}}));
    modal.addEventListener('close',()=>{
      openDialogs--;
      window.dispatchEvent(new CustomEvent('trusslab-dialog-change',{detail:{open:openDialogs>0}}));
    },{once:true});
    return {modal,content};
  }
  function enter(difficulty){
    if(identity&&identity.studentName&&!studentNumberError(identity.studentId)&&identity.difficulty===difficulty){
      return request('lookup',{studentId:identity.studentId,difficulty}).then(result=>{
        identity.demoMode=identity.demoMode||result.demoMode===true;persist();return true;
      }).catch(error=>{alert(error.message);return false});
    }
    return new Promise(resolve=>{
      const {modal,content}=dialog('체험자 등록');
      const form=node('form');
      modal.classList.add('ultimateEnrollment');
      const fields=node('fieldset',undefined,'studentNumber');
      fields.append(node('legend','학번을 입력해 주세요'));
      const digits=[],names=['학년','반 십의 자리','반 일의 자리','번호 십의 자리','번호 일의 자리'];
      for(const [title,count] of [['학년',1],['반',2],['번호',2]]){
        const group=node('div',undefined,'studentNumberGroup');
        const caption=node('span',title,'studentNumberLabel');
        const boxes=node('div',undefined,'studentNumberBoxes');
        for(let i=0;i<count;i++){
          const index=digits.length,input=node('input');
          input.type='text';input.inputMode='numeric';input.maxLength=1;input.required=true;input.pattern=index===0?'[123]':'[0-9]';
          input.autocomplete='off';input.setAttribute('aria-label',names[index]);input.setAttribute('aria-describedby','studentNumberHelp');
          input.addEventListener('input',()=>{
            input.value=input.value.replace(/[^0-9]/g,'').slice(-1);
            if(index===0&&!/[123]/.test(input.value))input.value='';
            status.textContent='';updateHelp();
            if(input.value&&index<4)digits[index+1].focus();
          });
          input.addEventListener('focus',()=>input.select());
          input.addEventListener('keydown',event=>{
            if(event.key==='Backspace'&&!input.value&&index>0){event.preventDefault();digits[index-1].focus()}
            if(event.key==='ArrowLeft'&&index>0){event.preventDefault();digits[index-1].focus()}
            if(event.key==='ArrowRight'&&index<4){event.preventDefault();digits[index+1].focus()}
          });
          input.addEventListener('paste',event=>{
            event.preventDefault();
            const text=event.clipboardData.getData('text').trim().replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296));
            if(!/^[0-9]+$/.test(text))return;
            const start=text.length===5?0:index;
            [...text.slice(0,5-start)].forEach((digit,offset)=>{digits[start+offset].value=start+offset===0&&!/[123]/.test(digit)?'':digit});
            updateHelp();status.textContent='';
            digits[Math.min(4,start+text.length)].focus();
          });
          digits.push(input);boxes.append(input);
        }
        group.append(caption,boxes);fields.append(group);
      }
      const help=node('p',undefined,'studentNumberHelp');help.id='studentNumberHelp';
      function updateHelp(){
        const grade=digits[0].value;
        help.textContent=(grade?grade+'학년 · 반 01~'+(grade==='1'?'08':'10'):'학년 1~3 · 1학년 반 01~08 · 2·3학년 반 01~10')+' · 번호 01~35';
      }
      updateHelp();
      const studentId=()=>digits.map(input=>input.value).join('');
      const nameLabel=node('label','이름','studentNameLabel');
      const nameInput=node('input');nameInput.type='text';nameInput.required=true;nameInput.maxLength=30;nameInput.autocomplete='name';nameInput.placeholder='이름을 입력해 주세요';
      nameLabel.append(nameInput);
      const setBusy=busy=>{digits.forEach(input=>{input.disabled=busy});nameInput.disabled=busy};
      const note=node('p','완주 순위표에 학번·이름·시도 횟수가 표시됩니다.','studentNumberPrivacy');
      const status=node('p','', 'ultimateRankingStatus');status.setAttribute('role','status');
      const confirmBox=node('section',undefined,'ultimateOverwrite');confirmBox.hidden=true;
      confirmBox.append(node('h2','랭킹 기록을 덮어쓰시겠습니까?'),node('p','새 체험을 모두 완료하면 기존 기록을 교체합니다.'));
      const back=node('button','다른 학번 입력');back.type='button';
      const approve=node('button','확인하고 진행');approve.type='button';
      confirmBox.append(back,approve);
      const start=node('button','학번 확인 →');start.type='submit';
      const cancel=node('button','돌아가기');cancel.type='button';cancel.onclick=()=>modal.close();
      let lookup=null,verifiedStudent='';
      const controller=new AbortController();
      modal.addEventListener('close',()=>controller.abort(),{once:true});
      const accept=result=>{
        identity={studentId:verifiedStudent,studentName:nameInput.value.trim(),demoMode:result.demoMode===true,difficulty,revision:result.revision,attemptId:crypto.randomUUID()};
        persist();modal.close();resolve(true);
      };
      back.onclick=()=>{confirmBox.hidden=true;setBusy(false);start.hidden=false;lookup=null;digits[0].focus()};
      approve.onclick=()=>accept(lookup);
      form.onsubmit=async event=>{
        event.preventDefault();
        const error=studentNumberError(studentId());
        if(error){status.textContent=error;return}
        if(!nameInput.value.trim()||/^[=+@-]|[\x00-\x1f<>]/.test(nameInput.value.trim())){status.textContent='이름을 올바르게 입력해 주세요.';nameInput.focus();return}
        verifiedStudent=studentId();setBusy(true);start.disabled=true;status.textContent='기존 기록을 확인하고 있어요…';
        try{
          lookup=await request('lookup',{studentId:verifiedStudent,difficulty},controller.signal);
          status.textContent='';
          if(lookup.exists){start.hidden=true;confirmBox.hidden=false;approve.focus()}
          else accept(lookup);
        }catch(error){if(!controller.signal.aborted)status.textContent=error.message;setBusy(false)}
        finally{start.disabled=false}
      };
      const actions=node('div',undefined,'ultimateEnrollmentActions');
      actions.append(start,cancel);
      form.append(fields,help,nameLabel,note,status,confirmBox,actions);content.append(form);
      modal.addEventListener('close',()=>resolve(false),{once:true});
      digits[0].focus();
    });
  }
  function notice(){
    return new Promise(resolve=>{
      const {modal,content}=dialog('기록 측정 안내');
      modal.classList.add('ultimateEnrollment');
      content.append(node('p','2단계를 시작하는 순간부터 초가 기록되고, 초는 랭킹 순위에 적용됩니다.'));
      const confirm=node('button','5초 후 확인할 수 있어요');confirm.disabled=true;confirm.type='button';
      const deadline=performance.now()+5000;
      const timer=setInterval(()=>{
        const seconds=Math.ceil((deadline-performance.now())/1000);
        if(seconds<=0){clearInterval(timer);confirm.disabled=false;confirm.textContent='네, 확인했습니다';confirm.focus()}
        else confirm.textContent=seconds+'초 후 확인할 수 있어요';
      },100);
      modal.addEventListener('cancel',event=>event.preventDefault());
      confirm.onclick=()=>modal.close();
      modal.addEventListener('close',()=>{clearInterval(timer);resolve()},{once:true});
      content.append(confirm);
    });
  }
  const formatTime=milliseconds=>(milliseconds/1000).toFixed(2)+'초';
  async function finish(results,statuses,totalElapsedMs,developerUsed=false,demoMode=false){
    const {modal,content}=dialog('세 번의 도전, 하나의 기록');
    modal.classList.add('rankExperience');modal.dataset.phase='loading';
    const title=modal.querySelector('h1');title.id='rankExperienceTitle';modal.setAttribute('aria-labelledby',title.id);
    const close=node('button','현장 지도로 돌아가기');close.type='button';close.onclick=()=>modal.close();
    const status=node('p','완주 기록을 정리하고 있어요…','ultimateRankingStatus');status.setAttribute('role','status');
    const display=node('div',undefined,'ultimateRankingReveal');display.setAttribute('aria-live','off');
    const skip=node('button','종합 순위 바로 보기','rankSkip');skip.type='button';skip.hidden=true;
    const retry=node('button','다시 연결');retry.hidden=true;
    const recheck=node('button','학번 다시 확인');recheck.hidden=true;
    recheck.onclick=async()=>{const difficulty=identity?.difficulty||results[1]?.ranking?.difficulty||results[2]?.ranking?.difficulty||'easy';identity=null;sessionStorage.removeItem(sessionKey);if(await enter(difficulty))load()};
    const footer=node('div',undefined,'ultimateRankingFooter');footer.append(skip,retry,recheck,close);
    content.append(status,display,footer);
    const controller=new AbortController();
    let revealFrame=0;
    modal.addEventListener('close',()=>{controller.abort();cancelAnimationFrame(revealFrame)},{once:true});
    async function load(){
      cancelAnimationFrame(revealFrame);modal.dataset.phase='loading';
      retry.hidden=true;recheck.hidden=true;skip.hidden=true;status.hidden=false;
      status.textContent='완주 기록을 정리하고 있어요…';display.replaceChildren();
      try{
        const demo=demoMode||identity?.demoMode===true;
        if(developerUsed&&!demo)throw new Error('개발 도구로 진행한 체험은 랭킹에 등록되지 않습니다. 새 체험으로 초기화한 뒤 도전해 주세요.');
        if(!identity?.studentName)throw new Error('시작 화면에서 학번과 이름을 입력해 주세요.');
        if(statuses.length!==3||!statuses.slice(1).every(s=>s==='complete')){
          const pending=[2,3].filter(number=>statuses[number-1]!=='complete');
          status.textContent=pending.join('·')+'단계가 아직 완료되지 않았어요. 현장 지도에서 남은 단계를 완료하면 종합 순위가 등록됩니다.';
          return;
        }
        const stages=[1,2].map(index=>{
          const snapshot=results[index]?.ranking||(demo?{levelId:['booth_v2_weather','booth_v2_harbor'][index-1],difficulty:identity.difficulty,passed:true,buildTimeMs:results[index]?.buildTimeMs||0}:null);
          if(!snapshot||!demo&&snapshot.ineligible||snapshot.difficulty!==identity.difficulty)throw new Error('같은 난이도와 기본 설정으로 2~3단계를 다시 완료해 주세요.');
          return snapshot;
        });
        if(!Number.isFinite(totalElapsedMs)||totalElapsedMs<=0)throw new Error('시간 기록이 없는 이전 체험입니다. 새 체험의 2단계부터 시작해 주세요.');
        const board=await request('submit',{...identity,demoMode:demo,completed:true,stages,totalElapsedMs},controller.signal);
        if(!Number.isFinite(board.mine.totalElapsedMs))throw new Error('시간 랭킹용 Ultimate.gs를 저장하고 웹 앱을 새 버전으로 배포해 주세요.');
        identity.revision=board.revision;persist();
        reveal(board);
      }catch(error){
        if(controller.signal.aborted)return;
        status.textContent=error.message;
        retry.hidden=false;recheck.hidden=false;recheck.textContent=identity?'학번 다시 확인':'학번·이름 입력';
      }
    }
    function reveal(board){
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.matches('.reduced-motion,.reduce-motion');
      status.textContent='';status.hidden=true;
      const stage=node('section',undefined,'rankStage');
      stage.setAttribute('aria-label','완주 기록 공개');
      const drawing=document.createElementNS('http://www.w3.org/2000/svg','svg');
      drawing.setAttribute('viewBox','0 0 1000 220');drawing.setAttribute('class','rankBlueprint');drawing.setAttribute('aria-hidden','true');
      const bridgeLine=document.createElementNS(drawing.namespaceURI,'path');
      bridgeLine.setAttribute('d','M20 190H980M20 190L180 40L340 190L500 40L660 190L820 40L980 190M180 40H820M340 190H660');
      bridgeLine.setAttribute('pathLength','1');drawing.append(bridgeLine);
      const eyebrow=node('span','완주 기록','rankKicker');
      const time=node('div',undefined,'rankTime');
      time.append(node('span','당신이 이어 낸 시간'));
      const seconds=node('strong',formatTime(board.mine.totalElapsedMs));
      time.append(seconds,node('small',identity.studentId+' · '+identity.studentName+(board.mine.demoMode?' · 데모':'')));
      const standing=node('div',undefined,'rankPosition');
      standing.append(node('span','당신의 순위'),node('strong',board.mine.rank+'위'),node('small','상위 '+board.mine.percentile+'% · '+(identity.difficulty==='hard'?'어려움':'쉬움')));
      stage.append(drawing,eyebrow,time,standing);
      const summary=node('section',undefined,'rankBoard');
      summary.hidden=true;
      const summaryHead=node('div',undefined,'rankBoardHead'),heading=node('h2','종합 순위');
      const personal=node('p',identity.studentName+' · '+board.mine.rank+'위 · '+formatTime(board.mine.totalElapsedMs),'rankPersonal');
      summaryHead.append(heading,personal);
      summary.append(summaryHead);
      const tableWrap=node('div',undefined,'ultimateStandingWrap');
      const table=node('table',undefined,'ultimateStanding');table.setAttribute('aria-label','종합 완주 순위');
      const head=node('thead'),header=node('tr');
      for(const label of ['순위','학번','이름','시도','총 시간'])header.append(node('th',label));
      head.append(header);table.append(head);
      const body=node('tbody');
      let ownRow=null;
      board.entries.forEach((entry,index)=>{
        const row=node('tr');row.style.setProperty('--row-delay',Math.min(index,14)*45+'ms');
        if(entry.self){row.className='isMine';row.setAttribute('aria-current','true');ownRow=row}
        for(const value of [entry.rank+'위',entry.student,(entry.name||'미등록')+(entry.demoMode?' · 데모':''),(entry.attempts||1)+'회',formatTime(entry.totalElapsedMs)])row.append(node('td',value));
        if(entry.self)row.cells[2].append(node('span','나','rankMe'));
        body.append(row);
      });
      table.append(body);tableWrap.append(table);summary.append(tableWrap);
      display.append(stage,summary);
      let finished=false;
      function showFinal(){
        if(finished||controller.signal.aborted)return;
        finished=true;cancelAnimationFrame(revealFrame);revealFrame=0;
        modal.dataset.phase='board';stage.hidden=true;summary.hidden=false;skip.hidden=true;
        title.textContent='당신의 연결이 남긴 기록';
        if(document.activeElement===skip)close.focus({preventScroll:true});
        if(ownRow){
          const top=ownRow.getBoundingClientRect().top-tableWrap.getBoundingClientRect().top+tableWrap.scrollTop-(tableWrap.clientHeight-ownRow.clientHeight)/2;
          tableWrap.scrollTo({top:Math.max(0,top),behavior:reduced?'instant':'smooth'});
        }
      }
      skip.hidden=false;skip.onclick=showFinal;
      const started=performance.now();
      let rankShown=false;
      modal.dataset.phase='time';
      function frame(now){
        revealFrame=0;
        if(controller.signal.aborted||finished)return;
        const elapsed=now-started;
        const progress=Math.min(1,elapsed/1700),ease=1-Math.pow(1-progress,3);
        seconds.textContent=formatTime(Math.round(board.mine.totalElapsedMs*ease));
        if(elapsed>=2100&&!rankShown){
          rankShown=true;modal.dataset.phase='rank';
        }
        if(elapsed>=4600){showFinal();return}
        revealFrame=requestAnimationFrame(frame);
      }
      if(reduced)showFinal();
      else revealFrame=requestAnimationFrame(frame);
    }
    retry.onclick=load;
    await load();
  }
  return {
    enter,finish,notice,
    isDemo:()=>identity?.demoMode===true,
    isDialogOpen:()=>openDialogs>0,
    authorizeDeveloper:adminToken=>request("submit",{action:"admin_list",adminToken}),
    show(container,snapshot){lastSnapshot=snapshot},
    snapshot(){return lastSnapshot},
    stop(){lastSnapshot=null},
    reset(){sessionStorage.removeItem(sessionKey);identity=null}
  };
}
