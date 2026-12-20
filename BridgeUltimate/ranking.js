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
  const sessionKey='trusslab-ultimate:identity';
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
  async function finish(results,statuses,totalElapsedMs,developerUsed=false){
    const {modal,content}=dialog('다섯 번의 도전, 하나의 기록');
    const close=node('button','현장 지도로 돌아가기');close.type='button';close.onclick=()=>modal.close();
    const status=node('p','완주 기록을 정리하고 있어요…','ultimateRankingStatus');status.setAttribute('role','status');
    const display=node('div',undefined,'ultimateRankingReveal');display.setAttribute('aria-live','polite');
    const retry=node('button','다시 연결');retry.hidden=true;
    const recheck=node('button','학번 다시 확인');recheck.hidden=true;
    recheck.onclick=async()=>{const difficulty=identity.difficulty;identity=null;sessionStorage.removeItem(sessionKey);if(await enter(difficulty))load()};
    const footer=node('div',undefined,'ultimateRankingFooter');footer.append(retry,recheck,close);
    const note=node('p','2단계 시작부터 5단계 완료까지 · 짧은 시간 순 · 난이도별 순위','ultimateRankingNote');note.hidden=true;
    content.append(status,display,note,footer);
    const controller=new AbortController();
    modal.addEventListener('close',()=>controller.abort(),{once:true});
    async function load(){
      retry.hidden=true;recheck.hidden=true;display.replaceChildren();
      try{
        if(identity?.demoMode)throw new Error('데모 테스트로 시작한 체험은 랭킹에 등록되지 않습니다.');
        if(developerUsed)throw new Error('개발 도구로 진행한 체험은 랭킹에 등록되지 않습니다. 새 체험으로 초기화한 뒤 도전해 주세요.');
        if(!identity?.studentName)throw new Error('시작 화면에서 학번과 이름을 입력해 주세요.');
        if(statuses.length!==5||!statuses.slice(1).every(s=>s==='complete')){
          const pending=[2,3,4,5].filter(number=>statuses[number-1]!=='complete');
          status.textContent=pending.join('·')+'단계가 아직 완료되지 않았어요. 현장 지도에서 남은 단계를 완료하면 종합 순위가 등록됩니다.';
          return;
        }
        const stages=[1,2,3,4].map(index=>{
          const snapshot=results[index]?.ranking;
          if(!snapshot||snapshot.ineligible||snapshot.difficulty!==identity.difficulty)throw new Error('같은 난이도와 기본 설정으로 2~5단계를 다시 완료해 주세요.');
          return snapshot;
        });
        if(!Number.isFinite(totalElapsedMs)||totalElapsedMs<=0)throw new Error('시간 기록이 없는 이전 체험입니다. 새 체험의 2단계부터 시작해 주세요.');
        const board=await request('submit',{...identity,completed:true,stages,totalElapsedMs},controller.signal);
        if(!Number.isFinite(board.mine.totalElapsedMs))throw new Error('시간 랭킹용 Ultimate.gs를 저장하고 웹 앱을 새 버전으로 배포해 주세요.');
        identity.revision=board.revision;persist();
        status.textContent='완주 기록을 저장했습니다. 같은 시간은 공동 순위입니다.';
        const cards=[
          ['2~5단계 총 경과 시간',formatTime(board.mine.totalElapsedMs)],
          ['나의 순위',board.mine.rank+'위 · 상위 '+board.mine.percentile+'%']
        ];
        cards.forEach(([label,value],index)=>{
          const card=node('section',undefined,'ultimateScoreCard');
          card.style.setProperty('--reveal-delay',index*320+'ms');
          card.append(node('span',label),node('strong',value));
          display.append(card);
        });
        const tableWrap=node('div',undefined,'ultimateStandingWrap');
        const table=node('table',undefined,'ultimateStanding');table.setAttribute('aria-label','완주 순위');
        const head=node('thead'),header=node('tr');
        for(const label of ['순위','학번','이름','시도','총 시간'])header.append(node('th',label));
        head.append(header);table.append(head);
        const body=node('tbody');
        for(const entry of board.entries){
          const row=node('tr');if(entry.self)row.className='isMine';
          for(const value of [entry.rank+'위',entry.student,entry.name||'미등록',(entry.attempts||1)+'회',formatTime(entry.totalElapsedMs)])row.append(node('td',value));
          body.append(row);
        }
        table.append(body);tableWrap.append(table);display.append(tableWrap);
        note.hidden=false;
      }catch(error){
        if(controller.signal.aborted)return;
        status.textContent=error.message;
        retry.hidden=false;recheck.hidden=!identity;
      }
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
