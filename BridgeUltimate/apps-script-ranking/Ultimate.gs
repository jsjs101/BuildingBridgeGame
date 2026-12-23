const ULTIMATE_COLUMNS=['studentKey','difficulty','score','efficiency','speed','cost','buildTimeMs','updatedAt','attemptId','stages','studentMask','studentId','studentName','attempts','totalElapsedMs'];
const ULTIMATE_EVENT_COLUMNS=['attemptId','receivedAt','studentId','studentName','difficulty','totalElapsedMs','attempts','demoMode','rank','percentile','overallRank'];
function ultimateEventSheet_(){
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('setupRanking을 실행해 주세요.');
  const spreadsheet=SpreadsheetApp.openById(id);
  let sheet=spreadsheet.getSheetByName('UltimateRankingEvents3');
  if(!sheet){sheet=spreadsheet.insertSheet('UltimateRankingEvents3');sheet.appendRow(ULTIMATE_EVENT_COLUMNS);sheet.setFrozenRows(1)}
  if(sheet.getRange(1,1,1,ULTIMATE_EVENT_COLUMNS.length).getValues()[0].join('|')!==ULTIMATE_EVENT_COLUMNS.join('|'))throw new Error('UltimateRankingEvents3 시트의 열 이름을 확인하세요.');
  return sheet;
}
function ultimateLogCompletion_(row,entry,rows){
  const sheet=ultimateEventSheet_(),count=sheet.getLastRow()-1;
  if(count&&sheet.getRange(2,1,count,1).getValues().some(event=>event[0]===row[8]))return;
  const overallRank=1+rows.filter(other=>typeof other[14]==='number'&&other[14]>0&&other[14]<row[14]).length;
  sheet.appendRow([row[8],new Date().toISOString(),String(row[11]),row[12],row[1],row[14],Number(row[13])||1,entry.demoMode,entry.rank,entry.percentile,overallRank]);
  SpreadsheetApp.flush();
}
function ultimateSheet_(){
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!id)throw new Error('setupRanking을 실행해 주세요.');
  const spreadsheet=SpreadsheetApp.openById(id);
  let sheet=spreadsheet.getSheetByName('UltimateRankings3');
  if(!sheet){
    sheet=spreadsheet.insertSheet('UltimateRankings3');
    sheet.appendRow(ULTIMATE_COLUMNS);sheet.setFrozenRows(1);
  }
  const headers=sheet.getRange(1,1,1,ULTIMATE_COLUMNS.length).getValues()[0];
  if(headers.slice(0,11).join('|')===ULTIMATE_COLUMNS.slice(0,11).join('|')&&headers.slice(11).every(value=>value==='')){
    sheet.getRange(1,12,1,4).setValues([ULTIMATE_COLUMNS.slice(11)]);
  }
  if(headers.slice(0,14).join('|')===ULTIMATE_COLUMNS.slice(0,14).join('|')&&headers[14]==='')sheet.getRange(1,15,1,1).setValues([['totalElapsedMs']]);
  if(sheet.getRange(1,1,1,ULTIMATE_COLUMNS.length).getValues()[0].join('|')!==ULTIMATE_COLUMNS.join('|'))throw new Error('UltimateRankings 시트의 열 이름을 확인하세요.');
  return sheet;
}
function ultimateIdentity_(input){
  if(typeof input.studentId!=='string'||!/^[123][0-9]{4}$/.test(input.studentId))throw new Error('학번은 학년 1자리 + 반 2자리 + 번호 2자리로 입력하세요.');
  const grade=Number(input.studentId[0]),classroom=Number(input.studentId.slice(1,3)),number=Number(input.studentId.slice(3));
  if(classroom<1||classroom>(grade===1?8:10))throw new Error('1학년은 01~08반, 2·3학년은 01~10반까지 가능합니다.');
  if(number<1||number>35)throw new Error('번호는 01~35까지 가능합니다.');
  if(!['easy','hard'].includes(input.difficulty))throw new Error('난이도를 확인하세요.');
  const salt=PropertiesService.getScriptProperties().getProperty('PLAYER_SALT');
  if(!salt)throw new Error('setupRanking을 실행해 주세요.');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,input.studentId+salt).map(byte=>('0'+((byte+256)%256).toString(16)).slice(-2)).join('');
}
function ultimateResponse_(payload){return rankingJson_({system:'ultimate',courseId:'three-stage',...payload})}
function ultimateMonitor_(input,rows){
  const entries=rows.filter(row=>typeof row[14]==='number'&&Number.isFinite(row[14])&&row[14]>0).map(row=>({recordKey:String(row[11]||row[10]),studentId:String(row[11]||row[10]),studentName:row[12]||'미등록',attempts:Number(row[13])||1,totalElapsedMs:row[14],difficulty:row[1],demoMode:JSON.parse(row[9]||'[]').some(stage=>stage.demoMode===true)}));
  const boardRevision=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(entries)).map(byte=>('0'+((byte+256)%256).toString(16)).slice(-2)).join('');
  const events=ultimateEventSheet_(),total=events.getLastRow()-1;
  const initial=input.cursor===undefined||input.cursor===null;
  if(!initial&&(!Number.isInteger(input.cursor)||input.cursor<0))throw new Error('기록 위치를 확인하세요.');
  if(input.before!==undefined&&(!Number.isInteger(input.before)||input.before<1||input.before>total+1))throw new Error('이전 기록 위치를 확인하세요.');
  const reset=!initial&&input.cursor>total;
  const end=input.before!==undefined?input.before-1:initial||reset?total:Math.min(total,input.cursor+100);
  const start=input.before!==undefined||initial||reset?Math.max(0,end-100):input.cursor;
  const history=end>start?events.getRange(start+2,1,end-start,ULTIMATE_EVENT_COLUMNS.length).getValues():[];
  return ultimateResponse_({ok:true,monitorVersion:1,publicBoard:true,boardRevision,entries:input.boardRevision===boardRevision?null:entries,serverTime:new Date().toISOString(),eventTotal:total,cursor:end,hasMore:end<total,hasEarlier:start>0,reset,events:history.map((row,index)=>({id:start+index+1,receivedAt:row[1],studentId:String(row[2]),studentName:row[3],difficulty:row[4],totalElapsedMs:row[5],attempts:row[6],demoMode:row[7]===true,rank:row[8],percentile:row[9],overallRank:row[10]}))});
}
function ultimateRequest_(input){
  const lock=LockService.getScriptLock();
  try{
    const key=input.action==='monitor'?null:ultimateIdentity_(input);
    if(!lock.tryLock(8000))throw new Error('기록을 저장 중입니다. 잠시 후 다시 시도해 주세요.');
    const sheet=ultimateSheet_();
    const rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,ULTIMATE_COLUMNS.length).getValues():[];
    if(input.action==='monitor')return ultimateMonitor_(input,rows);
    const existing=rows.findIndex(row=>row[0]===key);
    const previous=existing<0?null:rows[existing];
    if(input.action==='lookup')return ultimateResponse_({ok:true,exists:!!previous,revision:previous?String(previous[7]):'',demoMode:PropertiesService.getScriptProperties().getProperty('ULTIMATE_DEMO_MODE')==='true'});
    const demoMode=PropertiesService.getScriptProperties().getProperty('ULTIMATE_DEMO_MODE')==='true'||input.demoMode===true;
    if(input.action!=='submit')throw new Error('지원하지 않는 요청입니다.');
    if(typeof input.attemptId!=='string'||!/^[a-f0-9-]{36}$/.test(input.attemptId))throw new Error('체험 식별자를 확인하세요.');
    const studentName=typeof input.studentName==='string'?input.studentName.trim():'';
    if(!studentName||studentName.length>30||/^[=+@-]|[\x00-\x1f<>]/.test(studentName))throw new Error('이름은 특수 명령문을 제외한 1~30자로 입력하세요.');
    const totalElapsedMs=Math.round(rankingNumber_(input.totalElapsedMs,1,604800000));
    const duplicate=previous&&previous[8]===input.attemptId&&typeof previous[14]==='number';
    if(!duplicate){
      if(input.revision!==(previous?String(previous[7]):''))throw new Error('다른 체험에서 기록이 변경됐습니다. 시작 화면에서 학번을 다시 확인해 주세요.');
      if(input.completed!==true||!Array.isArray(input.stages)||input.stages.length!==2)throw new Error('모든 단계를 완료해 주세요.');
      const levelIds=['booth_v2_weather','booth_v2_harbor'];
      const budgets=[39000,68000],multiplier=input.difficulty==='easy'?1.15:.85;
      let totalCost=0,totalTime=0;
      const clean=input.stages.map((stage,index)=>{
        if(stage.levelId!==levelIds[index]||stage.difficulty!==input.difficulty||!demoMode&&stage.ineligible)throw new Error('단계와 난이도를 확인하세요.');
        if(demoMode){
          const buildTimeMs=rankingNumber_(stage.buildTimeMs??0,0,86400000);
          totalTime+=buildTimeMs;
          return {levelId:stage.levelId,buildTimeMs:Math.round(buildTimeMs),demoMode:true,passed:stage.passed===true};
        }
        const design=rankingDesign_(stage.design);
        const allowed=[['road','roadHeavy','steel'],['road','roadHeavy','steel']][index];
        if(design.design.members.some(member=>!allowed.includes(member[2])))throw new Error('사용할 수 없는 자재입니다.');
        const time=rankingNumber_(stage.buildTimeMs,0,86400000);
        const budget=Math.round(budgets[index]*multiplier/100)*100;
        if(design.cost>budget*1.65)throw new Error("시험 예산 한도를 넘긴 기록입니다.");
        totalCost+=design.cost;totalTime+=time;

        return {levelId:stage.levelId,cost:design.cost,buildTimeMs:Math.round(time),design:design.design};
      });
      const revision=Utilities.getUuid();
      const row=[key,input.difficulty,"","","",totalCost,Math.round(totalTime),revision,input.attemptId,JSON.stringify(clean),input.studentId.slice(0,2)+'*'.repeat(input.studentId.length-3)+input.studentId.slice(-1),input.studentId,studentName,(previous?(Number(previous[13])||1):0)+1,totalElapsedMs];
      if(row[9].length>49000)throw new Error('설계 데이터가 너무 큽니다.');
      if(existing<0){
        if(rows.length>=5000)throw new Error('랭킹 저장 공간이 가득 찼습니다.');
        sheet.appendRow(row);rows.push(row);
      }else{sheet.getRange(existing+2,1,1,ULTIMATE_COLUMNS.length).setValues([row]);rows[existing]=row}
      SpreadsheetApp.flush();
    }
    const board=rows.filter(row=>row[1]===input.difficulty&&typeof row[14]==='number'&&Number.isFinite(row[14])&&row[14]>0).sort((a,b)=>a[14]-b[14]||String(a[10]).localeCompare(String(b[10])));
    const mine=board.find(row=>row[0]===key);
    const entry=row=>{
      const rank=1+board.filter(other=>other[14]<row[14]).length;
      return {demoMode:JSON.parse(row[9]||'[]').some(stage=>stage.demoMode===true),student:row[11]||row[10],name:row[12]||'미등록',attempts:Number(row[13])||1,totalElapsedMs:row[14],rank,self:row[0]===key,percentile:Math.round(rank/board.length*1000)/10};
    };
    const entries=board.slice(0,15).map(entry);
    if(!entries.some(row=>row.self))entries.push(entry(mine));
    const own=entry(mine);
    ultimateLogCompletion_(mine,own,rows);
    return ultimateResponse_({ok:true,revision:mine[7],mine:own,entries});
  }catch(error){console.error(error);return ultimateResponse_({ok:false,error:error.message})}
  finally{if(lock.hasLock())lock.releaseLock()}
}
