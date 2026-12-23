
const ULTIMATE_ADMIN_SALT='625d64b911397353867bb5dd184d659563fc564f2f478d71';
const ULTIMATE_ADMIN_HASH='058ad69cd1cf50f3e3b354d7bf1a6e3417eb16649ece8f4973e14eda62d52978';
function ultimateAdmin_(input){
  const lock=LockService.getScriptLock();
  try{
    const cache=CacheService.getScriptCache();
    if(!lock.tryLock(8000))throw new Error('다른 작업을 처리 중입니다.');
    if(input.action==='admin_login'){
      const failures=Number(cache.get('ultimate-admin-failures')||0);
      if(failures>=5)throw new Error('로그인 시도가 많습니다. 10분 후 다시 시도하세요.');
      const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,ULTIMATE_ADMIN_SALT+':'+String(input.pin||'')).map(byte=>('0'+((byte+256)%256).toString(16)).slice(-2)).join('');
      if(hash!==ULTIMATE_ADMIN_HASH){cache.put('ultimate-admin-failures',String(failures+1),600);throw new Error('접근 코드가 올바르지 않습니다.');}
      cache.remove('ultimate-admin-failures');
      const token=Utilities.getUuid()+Utilities.getUuid();
      cache.put('ultimate-admin:'+token,'1',900);
      return ultimateResponse_({ok:true,token});
    }
    if(typeof input.adminToken!=='string'||!cache.get('ultimate-admin:'+input.adminToken))return ultimateResponse_({ok:false,code:'AUTH_REQUIRED',error:'로그인이 필요하거나 인증이 만료되었습니다.'});
    if(input.action==='admin_logout'){cache.remove('ultimate-admin:'+input.adminToken);return ultimateResponse_({ok:true})}
    const properties=PropertiesService.getScriptProperties();
    if(input.action==='admin_demo'){
      if(typeof input.enabled!=='boolean')throw new Error('데모 설정을 확인하세요.');
      properties.setProperty('ULTIMATE_DEMO_MODE',String(input.enabled));
      return ultimateResponse_({ok:true,demoMode:input.enabled});
    }
    const sheet=ultimateSheet_(),count=sheet.getLastRow()-1;
    const rows=count?sheet.getRange(2,1,count,ULTIMATE_COLUMNS.length).getValues():[];
    if(input.action==='admin_monitor'){
      cache.put('ultimate-admin:'+input.adminToken,'1',900);
      return ultimateMonitor_(input,rows);
    }
    if(input.action==='admin_edit'||input.action==='admin_delete'){
      const studentId=String(input.studentId||'').trim();
      const key=input.recordKey||ultimateIdentity_({...input,studentId});
      if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw new Error('기록 식별자를 확인하세요.');
      const index=rows.findIndex(row=>row[0]===key);
      if(index<0){
        if(input.action==='admin_delete')return ultimateResponse_({ok:true,deletedKey:key});
        throw new Error('해당 학번의 기록이 없습니다.');
      }
      const row=rows[index];
      if(row[7]!==input.revision)throw new Error('다른 작업으로 기록이 변경됐습니다. 목록을 새로고침하세요.');
      if(input.action==='admin_delete'){
        sheet.deleteRow(index+2);SpreadsheetApp.flush();
        return ultimateResponse_({ok:true,deletedKey:key});
      }
      if(key!==ultimateIdentity_({...input,studentId}))throw new Error('학번과 기록 식별자가 다릅니다.');
      const name=typeof input.studentName==='string'?input.studentName.trim():'';
      if(!name||name.length>30||/^[=+@-]|[\x00-\x1f<>]/.test(name))throw new Error('이름을 확인하세요.');
      const duration=Math.round(rankingNumber_(input.totalElapsedMs,1,604800000));
      const attempts=rankingNumber_(input.attempts,1,100000);
      if(!Number.isInteger(attempts))throw new Error('시도 횟수는 정수로 입력하세요.');
      row[11]=studentId;row[12]=name;row[13]=attempts;row[14]=duration;row[1]=input.difficulty;row[7]=Utilities.getUuid();
      sheet.getRange(index+2,1,1,ULTIMATE_COLUMNS.length).setValues([row]);SpreadsheetApp.flush();
      return ultimateResponse_({ok:true,entry:{recordKey:row[0],studentId:String(row[11]||''),studentName:row[12],attempts:row[13],totalElapsedMs:row[14],difficulty:row[1],revision:row[7]}});
    }
    if(input.action!=='admin_list')throw new Error('지원하지 않는 관리 작업입니다.');
    return ultimateResponse_({ok:true,demoMode:properties.getProperty('ULTIMATE_DEMO_MODE')==='true',entries:rows.map(row=>({recordKey:row[0],studentId:String(row[11]||''),studentMask:row[10],studentName:row[12]||'',attempts:Number(row[13])||1,totalElapsedMs:row[14]||null,difficulty:row[1],revision:row[7]}))});
  }catch(error){console.error(error);return ultimateResponse_({ok:false,error:error.message})}
  finally{if(lock.hasLock())lock.releaseLock()}
}
