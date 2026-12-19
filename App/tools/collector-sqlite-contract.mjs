import {spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
const out='unpackage/verification/ui-mqtt-fix/sqlite-contract';mkdirSync(out,{recursive:true})
const base='native/android',jdk=process.env.JAVA_HOME?process.env.JAVA_HOME.replaceAll('\\','/')+'/bin/':''
const javac=jdk+(process.platform==='win32'?'javac.exe':'javac'),java=jdk+(process.platform==='win32'?'java.exe':'java')
const files=['tests/sqlite-contract/android/content/ContentValues.java','tests/sqlite-contract/android/database/Cursor.java','tests/sqlite-contract/android/database/sqlite/SQLiteDatabase.java','src/com/multimodal/collector/CollectorProtocol.java','src/com/multimodal/collector/CollectorDatabase.java','tests/CollectorDatabaseCheck.java','tests/CollectorProtocolCheck.java'].map(x=>base+'/'+x)
function run(exe,args){const r=spawnSync(exe,args,{encoding:'utf8',windowsHide:true});if(r.stdout)process.stdout.write(r.stdout);if(r.status!==0)throw Error(r.stderr || r.error || 'Command failed')}
run(javac,['-encoding','UTF-8','-d',out,...files])
run(java,['-cp',out,'com.multimodal.collector.CollectorDatabaseCheck'])
run(java,['-cp',out,'CollectorProtocolCheck'])
// This assertion fails against the previous DAO, proving the exact API regression.
const oldOut=out+'/before';mkdirSync(oldOut,{recursive:true})
const oldDao=oldOut+'/CollectorDatabase.java'
const current=readFileSync(base+'/src/com/multimodal/collector/CollectorDatabase.java','utf8')
const previous=current.replace(/try\(Cursor cursor=db\.rawQuery\("PRAGMA busy_timeout=5000",null\)\) \{[\s\S]*?\n            \}/,'db.execSQL("PRAGMA busy_timeout=5000");')
assert.notEqual(previous,current);writeFileSync(oldDao,previous)
run(javac,['-encoding','UTF-8','-d',oldOut,...files.filter(x=>!x.endsWith('/CollectorDatabase.java')),oldDao])
const before=spawnSync(java,['-cp',oldOut,'com.multimodal.collector.CollectorDatabaseCheck'],{encoding:'utf8',windowsHide:true})
assert.notEqual(before.status,0);assert.match(before.stderr,/Queries can be performed using SQLiteDatabase query or rawQuery methods only/)
writeFileSync(out+'/before-stack.txt',before.stderr)
// Independently prove SQLite returns a result row even for this assignment.
const file=out+'/real-sqlite.db';let db=new DatabaseSync(file)
assert.equal(db.prepare('PRAGMA busy_timeout=5000').get().timeout,5000)
db.exec('CREATE TABLE IF NOT EXISTS audit(t INTEGER PRIMARY KEY,value REAL)');db.prepare('INSERT OR REPLACE INTO audit VALUES(?,?)').run(1,51.2);db.close();db=new DatabaseSync(file);assert.equal(db.prepare('SELECT value FROM audit WHERE t=1').get().value,51.2);db.close()
writeFileSync(out+'/result.json',JSON.stringify({before:'exact exception reproduced by Android API contract double',after:'production DAO contract passed',realSqlite:'busy_timeout returns row; write/read/reopen passed',androidDevice:false},null,2))
console.log('PASS B: real SQLite result-row/read/write/reopen + production Android DAO contract; no device runtime claim')
