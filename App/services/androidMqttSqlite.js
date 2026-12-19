// MQTT uses a single native connection. plus.sqlite.executeSql has no bind API;
// never substitute message text into SQL or mix transactions across connections.
export function createAndroidMqttSqlite(plus) {
  const connections=new Map()
  const call=(object,method,...args)=>plus.android.invoke(object,method,...args)
  const run=(options,work)=>{try{options.success?.(work())}catch(error){options.fail?.(error)}}
  const database=name=>{const db=connections.get(name);if(!db)throw Error('MQTT database is closed');return db}
  return {
    supportsBindings:true,
    isOpenDatabase:({name})=>connections.has(name),
    openDatabase(options){run(options,()=>{
      const path=plus.io.convertLocalFileSystemURL(options.path)
      const db=call('android.database.sqlite.SQLiteDatabase','openOrCreateDatabase',path,null)
      connections.set(options.name,db)
    })},
    executeSql(options){run(options,()=>{
      const db=database(options.name)
      if(!options.args)return call(db,'execSQL',options.sql)
      const statement=call(db,'compileStatement',options.sql)
      try {
        options.args.forEach((value,i)=>value==null?call(statement,'bindNull',i+1):call(statement,'bindString',i+1,String(value)))
        return call(statement,'executeInsert')
      } finally {call(statement,'close')}
    })},
    selectSql(options){run(options,()=>{
      const cursor=call(database(options.name),'rawQuery',options.sql,null),rows=[]
      try {
        const count=call(cursor,'getColumnCount'),names=Array.from({length:count},(_,i)=>call(cursor,'getColumnName',i))
        while(call(cursor,'moveToNext')) {
          const row={}
          names.forEach((key,i)=>{const type=call(cursor,'getType',i);row[key]=type===0?null:type===1||type===2?Number(call(cursor,'getString',i)):call(cursor,'getString',i)})
          rows.push(row)
        }
        return rows
      } finally {call(cursor,'close')}
    })},
    transaction(options){run(options,()=>{
      const db=database(options.name)
      if(options.operation==='begin')call(db,'beginTransaction')
      else {if(options.operation==='commit')call(db,'setTransactionSuccessful');call(db,'endTransaction')}
    })}
  }
}
let native
export function mqttSqlite() {
  const plus=globalThis.plus
  if(!plus?.android?.invoke || !plus?.io?.convertLocalFileSystemURL)return null
  return native ||= createAndroidMqttSqlite(plus)
}
