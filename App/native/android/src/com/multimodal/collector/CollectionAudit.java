package com.multimodal.collector;

import android.database.sqlite.SQLiteDatabase;
import android.database.Cursor;
import java.io.File;
import java.util.*;

/** Additive observation counters, never sensor samples. Five-minute buckets;
 * query boundaries explicitly align to these buckets. No historic backfill. */
final class CollectionAudit implements AutoCloseable {
    private final SQLiteDatabase db;
    static final long BUCKET=300000;
    CollectionAudit(String directory){
        db=SQLiteDatabase.openOrCreateDatabase(new File(directory,"multimodal-collection-audit.db"),null);
        db.enableWriteAheadLogging();
        try(Cursor c=db.rawQuery("PRAGMA busy_timeout=5000",null)){c.moveToFirst();}
        db.execSQL("CREATE TABLE IF NOT EXISTS collection_audit(bucket INTEGER,metric TEXT,reason TEXT,count INTEGER NOT NULL,first_at INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(bucket,metric,reason))");
    }
    void event(String reason,long time){add("connection",reason,time);}
    private void add(String metric,String reason,long time){
        Object[] args={time/BUCKET,metric,reason,1,time,time};
        db.execSQL("UPDATE collection_audit SET count=count+1,last_at=? WHERE bucket=? AND metric=? AND reason=?",new Object[]{time,time/BUCKET,metric,reason});
        db.execSQL("INSERT OR IGNORE INTO collection_audit VALUES(?,?,?,?,?,?)",args);
    }
    void record(Map<String,String> fields,long time,Map<String,String> outcomes,boolean failed){
        if(!fields.containsKey("SHT30_temp")&&!fields.containsKey("SHT30_hum")&&!fields.containsKey("M702_temp")&&!fields.containsKey("M702_hum")&&!fields.containsKey("air"))return;
        db.beginTransaction();
        try{
            for(String metric:new String[]{"SHT30_temp","SHT30_hum","M702_temp","M702_hum"}){
                if(fields.containsKey(metric))add(metric,"received",time);
                Double value=CollectorProtocol.reading(fields,metric);
                if(value!=null)add(metric,"valid",time);
                String reason=outcomes==null?(fields.containsKey(metric)?value==null?"invalid":failed?"write_failed":"storage_unavailable":"missing"):outcomes.get(metric);
                if("no_data".equals(fields.get("air"))&&metric.startsWith("M702"))reason="no_data";
                add(metric,reason==null?"missing":reason,"written".equals(reason)?System.currentTimeMillis():time);
            }
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    void cleanup(long now){db.delete("collection_audit","bucket<?",new String[]{String.valueOf((now-CollectorProtocol.RETAIN_MS)/BUCKET)});}
    public void close(){db.close();}
}
