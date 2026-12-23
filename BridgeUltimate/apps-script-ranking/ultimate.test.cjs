const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');

function server(){
  const tables=new Map(),properties=new Map();
  const spreadsheet={
    getId:()=> 'test',
    getSheetByName:name=>tables.get(name),
    insertSheet(name){
      const rows=[];
      const sheet={rows,deleteRow:index=>rows.splice(index-1,1),getLastRow:()=>rows.length,setFrozenRows(){},appendRow:row=>rows.push([...row]),getRange(r,c,n,w){return {
        getValues:()=>rows.slice(r-1,r-1+n).map(row=>Array.from({length:w},(_,i)=>row[c-1+i]??'')),
        setValues:values=>values.forEach((row,i)=>{rows[r-1+i]||=[];row.forEach((value,j)=>rows[r-1+i][c-1+j]=value)})
      }}};
      tables.set(name,sheet);return sheet;
    }
  };
  let locked=false;const adminCache=new Map();
  const context=vm.createContext({
    console:{error(){}},CacheService:{getScriptCache:()=>({get:key=>adminCache.get(key),put:(key,value)=>adminCache.set(key,value),remove:key=>adminCache.delete(key)})},
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties.get(key),setProperty:(key,value)=>properties.set(key,value)})},
    SpreadsheetApp:{getActiveSpreadsheet:()=>spreadsheet,openById:()=>spreadsheet,flush(){}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})},
    Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,text)=>[...crypto.createHash('sha256').update(text).digest()]},
    LockService:{getScriptLock:()=>({tryLock:()=>{locked=true;return true},hasLock:()=>locked,releaseLock:()=>{locked=false}})}
  });
  for(const file of ['Code.gs','Ultimate.gs','Admin.gs']){
    let source=fs.readFileSync(__dirname+'/'+file,'utf8');
    if(file==='Admin.gs'){
      const salt=source.match(/ULTIMATE_ADMIN_SALT='([^']+)'/)[1];
      const hash=crypto.createHash('sha256').update(salt+':test-pin').digest('hex');
      source=source.replace(/ULTIMATE_ADMIN_HASH='[^']+'/, "ULTIMATE_ADMIN_HASH='"+hash+"'");
    }
    vm.runInContext(source,context);
  }
  context.setupRanking();
  return {tables,get:input=>context.doGet({parameter:{system:'ultimate',action:'lookup',studentId:'10101',difficulty:'easy',...input}}),
    post:input=>context.doPost({postData:{contents:JSON.stringify(input)}})};
}
function submission(overrides={}){
  return {system:'ultimate',action:'submit',studentId:'10101',studentName:'테스트',difficulty:'easy',revision:'',attemptId:crypto.randomUUID(),completed:true,totalElapsedMs:600000,
    stages:['weather','harbor'].map(id=>({levelId:'booth_v2_'+id,difficulty:'easy',buildTimeMs:120000,cost:0,
      design:{nodes:[[0,0],[100,0]],members:[[0,1,id==='cable'?'roadHeavy':'road']]}})),...overrides};
}
test('first lookup, server scoring, idempotency and student identity',()=>{
  const api=server();
  assert.equal(api.get().exists,false);
  const payload=submission(),result=api.post(payload);
  assert.equal(result.ok,true);assert.equal(result.mine.totalElapsedMs,600000);
  assert.equal(result.mine.rank,1);assert.equal(result.mine.student,'10101');
  assert.equal(api.tables.get('UltimateRankings3').rows[1][5],800);
  assert.equal(api.post(payload).revision,result.revision);
  assert.equal(api.tables.get('UltimateRankings3').rows.length,2);
  assert.equal(result.mine.name,'테스트');assert.equal(result.mine.attempts,1);
});
test('replacement requires current revision, stays atomic and detects cross-difficulty identity',()=>{
  const api=server(),first=api.post(submission());
  assert.equal(api.post(submission()).ok,false);
  assert.equal(api.get({difficulty:'hard'}).exists,true);
  const second=api.post(submission({revision:first.revision}));
  assert.equal(second.ok,true);
  assert.notEqual(first.revision,second.revision);
  assert.equal(api.tables.get('UltimateRankings3').rows.length,2);
  assert.equal(api.tables.get('Rankings').rows.length,1);
});
test('ties, invalid stages and incomplete runs',()=>{
  const api=server();
  api.post(submission());
  const second=api.post(submission({studentId:'10102'}));
  assert.equal(second.mine.rank,1);
  assert.equal(second.mine.percentile,50);
  assert.equal(api.post(submission({studentId:'10103',completed:false})).ok,false);
  const bad=submission({studentId:'10103'});bad.stages[1].design.members[0][2]='invalid';
  assert.equal(api.post(bad).ok,false);
  assert.equal(api.tables.get('UltimateRankings3').rows.length,3);
});

test('five-digit student number enforces grade, classroom and seat boundaries',()=>{
  const api=server();
  for(const studentId of ['10101','10835','20101','21035','30101','31035'])assert.equal(api.get({studentId}).ok,true,studentId);
  for(const studentId of ['1010','101011','00101','40101','10001','10901','20001','21101','31101','10100','10136','31036'])assert.equal(api.get({studentId}).ok,false,studentId);
});

test('name and attempts survive replacement and retries, legacy rows migrate',()=>{
  const api=server(),payload=submission(),first=api.post(payload);
  assert.equal(first.mine.attempts,1);
  assert.equal(api.post(payload).mine.attempts,1);
  const second=api.post(submission({revision:first.revision,studentName:'새 이름'}));
  assert.equal(second.mine.attempts,2);assert.equal(second.mine.name,'새 이름');
  assert.equal(api.post(submission({studentId:'10102',studentName:'=SUM(1)'})).ok,false);
  const sheet=api.tables.get('UltimateRankings3');
  sheet.rows[0]=sheet.rows[0].slice(0,11);
  sheet.rows[1]=sheet.rows[1].slice(0,11);
  assert.equal(api.get().ok,true);
  assert.equal(sheet.rows[0][11],'studentId');
  const legacy=api.post(submission({revision:second.revision}));
  assert.equal(legacy.ok,true);assert.equal(legacy.mine.attempts,2);
  assert.equal(sheet.rows.length,2);
});

test('elapsed time alone sets rank, rejects invalid durations and migrates previous schema',()=>{
 const api=server();
 const first=api.post(submission({totalElapsedMs:600000}));
 const faster=api.post(submission({studentId:'10102',totalElapsedMs:300000}));
 assert.equal(first.ok,true);assert.equal(faster.mine.rank,1);
 assert.equal(faster.entries.find(entry=>entry.student==='10101').rank,2);
 const tied=api.post(submission({studentId:'10103',totalElapsedMs:300000}));
 assert.equal(tied.mine.rank,1);
 for(const totalElapsedMs of [0,-1,null,'1000'])assert.equal(api.post(submission({studentId:'10104',totalElapsedMs})).ok,false);
 const sheet=api.tables.get('UltimateRankings3');sheet.rows[0]=sheet.rows[0].slice(0,14);
 assert.equal(api.get().ok,true);assert.equal(sheet.rows[0][14],'totalElapsedMs');
});

test('admin requires authentication, edits records with revisions, and demo records are stored',()=>{
 const api=server();api.post(submission());
 const login=api.post({system:'ultimate',action:'admin_login',pin:'test-pin'});
 assert.equal(login.ok,true);
 const request=(action,fields={})=>api.post({system:'ultimate',action,adminToken:login.token,...fields});
 assert.equal(api.post({system:'ultimate',action:'admin_list'}).ok,false);
 const list=request('admin_list');assert.equal(list.entries.length,1);
 const row=list.entries[0];
 assert.equal(request('admin_edit',{...row,studentName:'수정 이름',totalElapsedMs:100000,attempts:4}).ok,true);
 assert.equal(request('admin_edit',{...row,studentName:'다시 수정',totalElapsedMs:90000,attempts:4}).ok,false);
 assert.equal(request('admin_demo',{enabled:true}).ok,true);
 assert.equal(api.post(submission({studentId:'10102'})).mine.demoMode,true);
 assert.equal(request('admin_logout').ok,true);
 assert.equal(request('admin_list').ok,false);
});

test('numeric spreadsheet student IDs can be listed and edited, authenticated deletion is revision-safe',()=>{
 const api=server();api.post(submission());api.post(submission({studentId:'10102'}));
 const sheet=api.tables.get('UltimateRankings3');sheet.rows[1][11]=10101;
 const token=api.post({system:'ultimate',action:'admin_login',pin:'test-pin'}).token;
 const request=(action,fields={})=>api.post({system:'ultimate',action,adminToken:token,...fields});
 const original=request('admin_list').entries.find(entry=>entry.studentId==='10101');
 assert.equal(typeof original.studentId,'string');
 const changed=request('admin_edit',{...original,studentId:10101,studentName:'수정 성공',totalElapsedMs:123456});
 assert.equal(changed.ok,true);assert.equal(changed.entry.studentId,'10101');
 assert.equal(api.post({system:'ultimate',action:'admin_delete',...changed.entry}).ok,false);
 assert.equal(request('admin_delete',original).ok,false);
 assert.equal(request('admin_delete',changed.entry).ok,true);
 assert.equal(request('admin_delete',changed.entry).ok,true);
 const remaining=request('admin_list').entries;assert.equal(remaining.length,1);assert.equal(remaining[0].studentId,'10102');
});

test('three-stage course rejects five-stage completions and preserves the former sheet',()=>{
 const api=server(),legacy={rows:[['old'],['preserved']]};api.tables.set('UltimateRankings',legacy);
 const record=submission();record.stages.push(record.stages[0],record.stages[1]);
 assert.equal(api.post(record).ok,false);
 const result=api.post(submission());assert.equal(result.ok,true);assert.equal(result.courseId,'three-stage');
 assert.equal(api.tables.get('UltimateRankings'),legacy);assert.equal(legacy.rows.length,2);
});

test('demo passes register without fabricated designs and retries do not add attempts',()=>{
 const api=server(),record=submission({demoMode:true});
 record.stages=record.stages.map(stage=>({levelId:stage.levelId,difficulty:'easy',passed:true,buildTimeMs:0}));
 const first=api.post(record);assert.equal(first.ok,true);assert.equal(first.mine.demoMode,true);assert.equal(first.mine.attempts,1);
 assert.equal(api.post(record).mine.attempts,1);
 assert.equal(api.tables.get('UltimateRankings3').rows.length,2);
 const ordinary=submission({studentId:'10102'});ordinary.stages.forEach(stage=>{delete stage.design});
 assert.equal(api.post(ordinary).ok,false);
});

test('operator monitor authenticates, retains arrival history and avoids duplicate completion events',()=>{
 const api=server(),payload=submission(),first=api.post(payload);
 assert.equal(api.post(payload).ok,true);
 const token=api.post({system:'ultimate',action:'admin_login',pin:'test-pin'}).token;
 const request=(action,fields={})=>api.post({system:'ultimate',action,adminToken:token,...fields});
 assert.equal(api.post({system:'ultimate',action:'admin_monitor'}).code,'AUTH_REQUIRED');
 const initial=request('admin_monitor');
 assert.equal(initial.monitorVersion,1);assert.equal(initial.entries.length,1);
 assert.equal(initial.eventTotal,1);assert.equal(initial.events[0].studentId,'10101');
 assert.equal(initial.events[0].overallRank,1);assert.ok(Date.parse(initial.events[0].receivedAt));
 const unchanged=request('admin_monitor',{cursor:initial.cursor,boardRevision:initial.boardRevision});
 assert.equal(unchanged.entries,null);assert.equal(unchanged.events.length,0);
 const second=api.post(submission({revision:first.revision,studentName:'재도전',totalElapsedMs:300000}));
 assert.equal(second.ok,true);
 const update=request('admin_monitor',{cursor:initial.cursor,boardRevision:initial.boardRevision});
 assert.equal(update.entries[0].studentName,'재도전');assert.equal(update.events.length,1);assert.equal(update.events[0].attempts,2);
 const row=request('admin_list').entries[0];
 assert.equal(request('admin_edit',{...row,studentName:'관리 수정',totalElapsedMs:100000}).ok,true);
 const edited=request('admin_list').entries[0];
 assert.equal(request('admin_delete',edited).ok,true);
 const deleted=request('admin_monitor');
 assert.equal(deleted.entries.length,0);assert.equal(deleted.eventTotal,2);
 assert.equal(deleted.events[0].studentName,'테스트');assert.equal(deleted.events[1].studentName,'재도전');
 assert.equal(request('admin_monitor',{cursor:-1}).ok,false);
 assert.equal(request('admin_monitor',{cursor:'1'}).ok,false);
 assert.equal(request('admin_monitor',{before:0}).ok,false);
});

test('operator history pages backwards and catches every arrival after an interrupted connection',()=>{
 const api=server();
 for(let index=0;index<205;index++){
  const studentId='1'+String(1+Math.floor(index/35)).padStart(2,'0')+String(1+index%35).padStart(2,'0');
  assert.equal(api.post(submission({studentId,totalElapsedMs:100000+index})).ok,true);
 }
 const token=api.post({system:'ultimate',action:'admin_login',pin:'test-pin'}).token;
 const monitor=fields=>api.post({system:'ultimate',action:'admin_monitor',adminToken:token,...fields});
 const initial=monitor({});assert.equal(initial.entries.length,205);assert.equal(initial.cursor,205);
 assert.equal(initial.events.length,100);assert.equal(initial.events[0].id,106);assert.equal(initial.hasEarlier,true);
 const older=monitor({before:106});assert.equal(older.events[0].id,6);assert.equal(older.events.length,100);
 const oldest=monitor({before:6});assert.equal(oldest.events[0].id,1);assert.equal(oldest.events.length,5);assert.equal(oldest.hasEarlier,false);
 const first=monitor({cursor:0});assert.equal(first.cursor,100);assert.equal(first.hasMore,true);
 const next=monitor({cursor:first.cursor});assert.equal(next.cursor,200);assert.equal(next.events[0].id,101);
 const last=monitor({cursor:next.cursor});assert.equal(last.cursor,205);assert.equal(last.events[0].id,201);assert.equal(last.hasMore,false);
 const reset=monitor({cursor:300});assert.equal(reset.reset,true);assert.equal(reset.cursor,205);
});

test('completion retry repairs a failed event append without creating another attempt',()=>{
 const api=server();
 const token=api.post({system:'ultimate',action:'admin_login',pin:'test-pin'}).token;
 api.post({system:'ultimate',action:'admin_monitor',adminToken:token});
 const events=api.tables.get('UltimateRankingEvents3'),append=events.appendRow;
 events.appendRow=()=>{throw new Error('temporary write failure')};
 const payload=submission();assert.equal(api.post(payload).ok,false);
 assert.equal(api.tables.get('UltimateRankings3').rows[1][13],1);
 events.appendRow=append;
 const retry=api.post(payload);assert.equal(retry.ok,true);assert.equal(retry.mine.attempts,1);
 assert.equal(events.rows.length,2);assert.equal(api.post(payload).ok,true);assert.equal(events.rows.length,2);
});

test('public monitor opens without a student or admin token and exposes only display fields',()=>{
 const api=server();api.post(submission());
 const request=fields=>api.post({system:'ultimate',action:'monitor',...fields});
 const first=request({});
 assert.equal(first.ok,true);assert.equal(first.publicBoard,true);assert.equal(first.entries.length,1);
 assert.equal(first.entries[0].studentId,'10101');assert.equal(first.entries[0].recordKey,'10101');
 assert.equal('revision' in first.entries[0],false);assert.equal('stages' in first.entries[0],false);assert.equal('studentKey' in first.entries[0],false);
 assert.equal(first.events.length,1);assert.equal(first.events[0].studentName,'테스트');
 const unchanged=request({cursor:first.cursor,boardRevision:first.boardRevision});
 assert.equal(unchanged.entries,null);assert.equal(unchanged.events.length,0);
 const before=JSON.stringify(api.tables.get('UltimateRankings3').rows);
 for(const action of ['admin_list','admin_edit','admin_delete','admin_demo']){
  assert.equal(api.post({system:'ultimate',action,studentId:'10101',enabled:true}).code,'AUTH_REQUIRED');
 }
 assert.equal(request({studentId:'10101',studentName:'수정 시도',totalElapsedMs:1,enabled:true}).ok,true);
 assert.equal(JSON.stringify(api.tables.get('UltimateRankings3').rows),before);
 assert.equal(api.tables.get('UltimateRankingEvents3').rows.length,2);
 assert.equal(request({cursor:-1}).ok,false);
 assert.equal(request({before:0}).ok,false);
});
