'use strict';
(async()=>{
 const $=id=>document.getElementById(id),key='trusslab-ultimate:admin';
 let token=sessionStorage.getItem(key),settings,entries=[],editing=null,demo=false;
 async function api(action,payload={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetch(settings.webAppUrl,{method:'POST',credentials:'omit',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({system:'ultimate',action,adminToken:token,...payload}),signal:controller.signal});
   if(!response.ok)throw Error('관리 서버 연결에 실패했습니다.');
   const result=await response.json();
   if(result.system!=='ultimate')throw Error('관리 기능용 Code.gs와 Admin.gs를 새 버전으로 배포해 주세요.');
   if(!result.ok)throw Error(result.error);
   return result;
  }catch(error){
   if(controller.signal.aborted)throw Error('서버 응답 시간이 길어 요청을 종료했습니다. 기록 새로고침으로 저장 여부를 확인해 주세요.');
   throw error;
  }finally{clearTimeout(timer)}
 }
 function render(){
  $('records').replaceChildren();
  const query=$('filter').value.trim();
  const filtered=entries.filter(entry=>(entry.studentId+' '+entry.studentName).includes(query));
  $('emptyRecords').hidden=filtered.length>0;
  for(const entry of filtered){
   const row=document.createElement('tr');
   for(const text of [entry.studentId||entry.studentMask,entry.studentName||'미등록',entry.difficulty==='easy'?'쉬움':'어려움',entry.totalElapsedMs?(entry.totalElapsedMs/1000).toFixed(3)+'초':'이전 기록',entry.attempts+'회']){
    const cell=document.createElement('td');cell.textContent=text;row.append(cell);
   }
   const cell=document.createElement('td'),button=document.createElement('button');
   button.textContent='수정';button.disabled=!entry.studentId;
   button.onclick=()=>{
    if(saving)return;
    editing=entry;$('editStudent').textContent=entry.studentId;
    $('editName').value=entry.studentName;$('editTime').value=entry.totalElapsedMs?entry.totalElapsedMs/1000:'';
    $('editAttempts').value=entry.attempts;$('editDifficulty').value=entry.difficulty;$('editStatus').textContent='';$('editor').showModal();
   };
   const remove=document.createElement('button');remove.type='button';remove.textContent='삭제';remove.className='adminDanger';
   remove.disabled=!entry.recordKey&&!entry.studentId;remove.onclick=()=>deleteRecord(entry,remove);
   cell.className='recordActions';cell.append(button,remove);row.append(cell);$('records').append(row);
  }
 }
 async function load(board){
  const result=board||await api('admin_list');entries=result.entries;demo=result.demoMode;
  $('demo').textContent=demo?'데모 모드 ON':'데모 모드 OFF';$('demo').setAttribute('aria-checked',String(demo));
  $('recordCount').textContent=entries.length.toLocaleString();$('timedCount').textContent=entries.filter(entry=>entry.totalElapsedMs>0).length.toLocaleString();$('modeSummary').textContent=demo?'데모 테스트':'일반 체험';
  $('login').hidden=true;$('dashboard').hidden=false;render();$('status').textContent=entries.length+'개 기록';
 }
 $('login').onsubmit=async event=>{
  event.preventDefault();const button=$('login').querySelector('button');button.disabled=true;
  try{const result=await api('admin_login',{pin:$('pin').value});token=result.token;sessionStorage.setItem(key,token);$('pin').value='';await load()}
  catch(error){$('status').textContent=error.message}finally{button.disabled=false}
 };
 $('refresh').onclick=async()=>{try{await load()}catch(error){$('status').textContent=error.message}};
 $('filter').oninput=render;
 $('demo').onclick=async()=>{
  $('demo').disabled=true;
  try{await api('admin_demo',{enabled:!demo});await load()}catch(error){$('status').textContent=error.message}finally{$('demo').disabled=false}
 };
 $('editCancel').onclick=()=>$('editor').close();
 let saving=false;
 $('editor').addEventListener('cancel',event=>{if(saving)event.preventDefault()});
 $('editForm').onsubmit=async event=>{
  event.preventDefault();if(saving)return;
  saving=true;
  const button=$('editForm').querySelector('button'),label=button.textContent;
  button.disabled=true;$('editCancel').disabled=true;$('editDelete').disabled=true;button.textContent='저장 중…';$('editStatus').textContent='변경 사항을 서버에 저장하고 있습니다.';
  const payload={recordKey:editing.recordKey,studentId:String(editing.studentId).trim(),revision:editing.revision,studentName:$('editName').value.trim(),difficulty:$('editDifficulty').value,totalElapsedMs:Math.round(Number($('editTime').value)*1000),attempts:Number($('editAttempts').value)};
  try{
   const result=await api('admin_edit',payload);
   if(result.entry){
    entries=entries.map(entry=>String(entry.studentId)===payload.studentId?result.entry:entry);
    await load({entries,demoMode:demo});
   }else{
    void load().catch(error=>{$('status').textContent='저장은 완료됐지만 목록을 갱신하지 못했습니다. '+error.message});
   }
   $('editor').close();$('status').textContent='기록을 저장했습니다.';
  }catch(error){$('editStatus').textContent=error.message}
  finally{saving=false;button.disabled=false;$('editCancel').disabled=false;$('editDelete').disabled=false;button.textContent=label}
 };
 async function deleteRecord(entry,button){
  if(saving)return;
  const student=entry.studentId||entry.studentMask;
  if(!confirm(student+' '+(entry.studentName||'미등록')+' 기록을 삭제할까요? 삭제한 기록은 복원할 수 없습니다.'))return;
  saving=true;
  const label=button.textContent;
  button.disabled=true;button.textContent='삭제 중…';
  const formButtons=[...$('editForm').querySelectorAll('button')];
  formButtons.forEach(control=>{control.disabled=true});
  const status=$('editor').open?$('editStatus'):$('status');
  status.textContent='기록을 삭제하고 있습니다.';
  try{
   await api('admin_delete',{recordKey:entry.recordKey,studentId:String(entry.studentId||''),difficulty:entry.difficulty,revision:entry.revision});
   entries=entries.filter(record=>entry.recordKey?record.recordKey!==entry.recordKey:String(record.studentId)!==String(entry.studentId));
   if($('editor').open)$('editor').close();
   await load({entries,demoMode:demo});$('status').textContent='기록을 삭제했습니다.';
  }catch(error){status.textContent=error.message}
  finally{saving=false;button.disabled=false;button.textContent=label;formButtons.forEach(control=>{control.disabled=false})}
 }
 $('editDelete').onclick=()=>deleteRecord(editing,$('editDelete'));
 $('logout').onclick=async()=>{
  try{await api('admin_logout')}catch(error){console.warn(error)}
  token=null;sessionStorage.removeItem(key);entries=[];render();$('dashboard').hidden=true;$('login').hidden=false;$('status').textContent='로그아웃했습니다.';
 };
 try{
  settings=location.protocol==='file:'?readBoothFileAsset('project-settings.json').ranking:(await (await fetch('project-settings.json',{cache:'no-store'})).json()).ranking;
  if(token)await load();
 }catch(error){$('status').textContent=error.message}
})();
