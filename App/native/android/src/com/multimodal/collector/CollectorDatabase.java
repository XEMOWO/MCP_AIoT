package com.multimodal.collector;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.content.ContentValues;
import java.io.File;
import java.util.*;

/** The SAME three _doc databases as uni-app; no replacement or destructive migration. */
final class CollectorDatabase implements AutoCloseable {
    SQLiteDatabase env,air,logs;
    long lastInternal=0;
    final Map<String,Long> lastAir=new HashMap<>();
    CollectorDatabase(String directory) {
      try {
        env=open(directory,"xiaoan-environment.db");
        air=open(directory,"multimodal-air.db");
        logs=open(directory,"multimodal-mqtt.db");
        env.execSQL("CREATE TABLE IF NOT EXISTS environment_samples (bucket INTEGER PRIMARY KEY,timestamp INTEGER NOT NULL,temperature REAL NOT NULL,humidity REAL NOT NULL,presence INTEGER,relay INTEGER)");
        env.execSQL("CREATE INDEX IF NOT EXISTS environment_time ON environment_samples(timestamp)");
        air.execSQL("CREATE TABLE IF NOT EXISTS air_samples (bucket INTEGER NOT NULL,metric TEXT NOT NULL,timestamp INTEGER NOT NULL,value REAL NOT NULL,source TEXT NOT NULL,PRIMARY KEY(bucket,metric))");
        air.execSQL("CREATE INDEX IF NOT EXISTS air_metric_time ON air_samples(metric,timestamp)");
        air.execSQL("CREATE TABLE IF NOT EXISTS air_observations (timestamp INTEGER PRIMARY KEY,raw TEXT NOT NULL,parsed TEXT NOT NULL,quality TEXT NOT NULL)");
        logs.execSQL("CREATE TABLE IF NOT EXISTS mqtt_messages (id INTEGER PRIMARY KEY AUTOINCREMENT,direction TEXT NOT NULL,topic TEXT NOT NULL,payload TEXT NOT NULL,timestamp INTEGER NOT NULL,qos INTEGER,publish_status TEXT,error TEXT,retained INTEGER NOT NULL DEFAULT 0,category TEXT NOT NULL DEFAULT 'telemetry')");
        boolean category=false;
        try(Cursor c=logs.rawQuery("PRAGMA table_info(mqtt_messages)",null)){while(c.moveToNext())if("category".equals(c.getString(c.getColumnIndexOrThrow("name"))))category=true;}
        if(!category)logs.execSQL("ALTER TABLE mqtt_messages ADD COLUMN category TEXT NOT NULL DEFAULT 'telemetry'");
        logs.execSQL("PRAGMA user_version=3");
        try(Cursor c=env.rawQuery("SELECT MAX(timestamp) FROM environment_samples",null)){if(c.moveToFirst()&&!c.isNull(0))lastInternal=c.getLong(0);}
        try(Cursor c=air.rawQuery("SELECT metric,MAX(timestamp) FROM air_samples GROUP BY metric",null)){while(c.moveToNext())lastAir.put(c.getString(0),c.getLong(1));}
        cleanup(System.currentTimeMillis());
      } catch(RuntimeException e) { close();throw e; }
    }
    private SQLiteDatabase open(String directory,String name) {
        SQLiteDatabase db=SQLiteDatabase.openOrCreateDatabase(new File(directory,name),null);
        try {
            db.enableWriteAheadLogging();
            // Assignment still returns a row. Android execSQL rejects this PRAGMA.
            try(Cursor cursor=db.rawQuery("PRAGMA busy_timeout=5000",null)) {
                if(!cursor.moveToFirst() || cursor.getInt(0)!=5000)throw new IllegalStateException("SQLite busy timeout was not applied");
            }
            return db;
        } catch(RuntimeException e) { db.close();throw e; }
    }
    Map<String,String> sample(Map<String,String> f,long time,String source) {
        return sample(f,time,source,f.toString());
    }
    Map<String,String> sample(Map<String,String> f,long time,String source,String raw) {
        if(f.containsKey("M702_temp")||f.containsKey("M702_hum")||f.containsKey("air")){
            Map<String,String> parsed=new LinkedHashMap<>();for(String key:CollectorProtocol.AIR)if(f.containsKey(key))parsed.put(key,f.get(key)+" [accepted="+(CollectorProtocol.reading(f,key)!=null)+"]");
            ContentValues observation=new ContentValues();observation.put("timestamp",time);observation.put("raw",CollectorProtocol.redact(raw));observation.put("parsed",parsed.toString());observation.put("quality",CollectorProtocol.externalIssue(f).isEmpty()?"accepted":CollectorProtocol.externalIssue(f));
            air.insertWithOnConflict("air_observations",null,observation,SQLiteDatabase.CONFLICT_IGNORE);
            air.execSQL("DELETE FROM air_observations WHERE timestamp NOT IN (SELECT timestamp FROM air_observations ORDER BY timestamp DESC LIMIT 2000)");
        }
        Map<String,String> outcomes=new HashMap<>();
        for(String key:new String[]{"SHT30_temp","SHT30_hum","M702_temp","M702_hum"})outcomes.put(key,!f.containsKey(key)?"missing":CollectorProtocol.reading(f,key)==null?"invalid":"limited");
        Double t=CollectorProtocol.reading(f,"SHT30_temp"), h=CollectorProtocol.reading(f,"SHT30_hum");
        if(t==null||h==null)for(String key:new String[]{"SHT30_temp","SHT30_hum"})if(CollectorProtocol.reading(f,key)!=null)outcomes.put(key,"incomplete_pair");
        if(t!=null&&h!=null&&time-lastInternal>=CollectorProtocol.SAMPLE_MS){
            ContentValues row=new ContentValues();row.put("bucket",time/30000);row.put("timestamp",time);row.put("temperature",t);row.put("humidity",h);
            for(String key:new String[]{"presence","relay"})if(Arrays.asList("0","1").contains(f.get(key)))row.put(key,Integer.valueOf(f.get(key)));else row.putNull(key);
            long id=env.insertWithOnConflict("environment_samples",null,row,SQLiteDatabase.CONFLICT_IGNORE);
            outcomes.put("SHT30_temp",id<0?"duplicate":"written");outcomes.put("SHT30_hum",id<0?"duplicate":"written");
            if(id>=0)lastInternal=time;
        }
        if(!"no_data".equals(f.get("air"))){
            air.beginTransaction();
            try{for(String key:CollectorProtocol.AIR){
                Double value=CollectorProtocol.reading(f,key);Long last=lastAir.get(key);
                if(value==null || last!=null&&time-last<30000)continue;
                ContentValues row=new ContentValues();row.put("bucket",time/30000);row.put("metric",key);row.put("timestamp",time);row.put("value",value);row.put("source",source);
                long id=air.insertWithOnConflict("air_samples",null,row,SQLiteDatabase.CONFLICT_IGNORE);
                outcomes.put(key,id<0?"duplicate":"written");
            }air.setTransactionSuccessful();}finally{air.endTransaction();}
            // Only advance sampling cursors after the transaction commits.
            for(String key:CollectorProtocol.AIR)if(CollectorProtocol.reading(f,key)!=null && (lastAir.get(key)==null || time-lastAir.get(key)>=30000))lastAir.put(key,time);
        }
        return outcomes;
    }
    void log(String direction,String category,String topic,String payload,long time,String status,String error,boolean retained){
        logs.beginTransaction();
        try{
            ContentValues row=new ContentValues();row.put("direction",direction);row.put("category",category);row.put("topic",topic);row.put("payload",payload);row.put("timestamp",time);row.put("qos",0);row.put("publish_status",status);row.put("error",error);row.put("retained",retained?1:0);
            logs.insertOrThrow("mqtt_messages",null,row);
            logs.execSQL("DELETE FROM mqtt_messages WHERE id NOT IN (SELECT id FROM mqtt_messages ORDER BY timestamp DESC,id DESC LIMIT 50)");
            logs.setTransactionSuccessful();
        }finally{logs.endTransaction();}
    }
    void cleanup(long now){
        env.delete("environment_samples","timestamp<?",new String[]{String.valueOf(now-CollectorProtocol.RETAIN_MS)});
        air.delete("air_samples","timestamp<?",new String[]{String.valueOf(now-CollectorProtocol.RETAIN_MS)});
        logs.execSQL("DELETE FROM mqtt_messages WHERE id NOT IN (SELECT id FROM mqtt_messages ORDER BY timestamp DESC,id DESC LIMIT 50)");
    }
    public void close(){for(SQLiteDatabase database:new SQLiteDatabase[]{env,air,logs})if(database!=null)try{database.close();}catch(RuntimeException ignored){}}
}
