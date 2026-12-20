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
    stages:['long','weather','harbor','cable'].map(id=>({levelId:'booth_v2_'+id,difficulty:'easy',buildTimeMs:120000,cost:0,
      design:{nodes:[[0,0],[100,0]],members:[[0,1,id==='cable'?'roadHeavy':'road']]}})),...overrides};
}
test('first lookup, server scoring, idempotency and student identity',()=>{
  const api=server();
  assert.equal(api.get().exists,false);
  const payload=submission(),result=api.post(payload);
  assert.equal(result.ok,true);assert.equal(result.mine.totalElapsedMs,600000);
  assert.equal(result.mine.rank,1);assert.equal(result.mine.student,'10101');
  assert.equal(api.tables.get('UltimateRankings').rows[1][5],2150);
  assert.equal(api.post(payload).revision,result.revision);
  assert.equal(api.tables.get('UltimateRankings').rows.length,2);
  assert.equal(result.mine.name,'테스트');assert.equal(result.mine.attempts,1);
});
test('replacement requires current revision, stays atomic and detects cross-difficulty identity',()=>{
  const api=server(),first=api.post(submission());
  assert.equal(api.post(submission()).ok,false);
  assert.equal(api.get({difficulty:'hard'}).exists,true);
  const second=api.post(submission({revision:first.revision}));
  assert.equal(second.ok,true);
  assert.notEqual(first.revision,second.revision);
  assert.equal(api.tables.get('UltimateRankings').rows.length,2);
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
  assert.equal(api.tables.get('UltimateRankings').rows.length,3);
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
  const sheet=api.tables.get('UltimateRankings');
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
 const sheet=api.tables.get('UltimateRankings');sheet.rows[0]=sheet.rows[0].slice(0,14);
 assert.equal(api.get().ok,true);assert.equal(sheet.rows[0][14],'totalElapsedMs');
});

test('admin requires authentication, edits records with revisions, and demo blocks submissions',()=>{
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
 assert.equal(api.post(submission({studentId:'10102'})).ok,false);
 assert.equal(request('admin_logout').ok,true);
 assert.equal(request('admin_list').ok,false);
});

test('numeric spreadsheet student IDs can be listed and edited, authenticated deletion is revision-safe',()=>{
 const api=server();api.post(submission());api.post(submission({studentId:'10102'}));
 const sheet=api.tables.get('UltimateRankings');sheet.rows[1][11]=10101;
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
