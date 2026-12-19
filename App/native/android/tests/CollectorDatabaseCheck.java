package com.multimodal.collector;
import android.database.sqlite.SQLiteDatabase;
import java.util.Map;
/** Executes the production DAO against a strict Android query/write API double. */
public final class CollectorDatabaseCheck {
 private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
 public static void main(String[] args){
  CollectorDatabase db=new CollectorDatabase("isolated-test-only");
  check(SQLiteDatabase.calls.stream().filter(x->x.equals("query:PRAGMA busy_timeout=5000")).count()==3,"all three timeout pragmas must use rawQuery");
  long time=System.currentTimeMillis();
  db.sample(CollectorProtocol.fields("SHT30_temp=28.1;SHT30_hum=43;M702_hum=51.2;presence=1;relay=0"),time,"periodic");
  int count=SQLiteDatabase.calls.size();db.sample(CollectorProtocol.fields("SHT30_temp=28.1;SHT30_hum=43;M702_hum=51.2"),time+1000,"periodic");
  check(SQLiteDatabase.calls.subList(count,SQLiteDatabase.calls.size()).stream().noneMatch(x->x.startsWith("insert:air_samples")||x.startsWith("insert:environment_samples")),"30s duplicate sampling guard (raw diagnostics are independent)");
  Map<String,String> unchanged=db.sample(CollectorProtocol.fields("SHT30_temp=28.1;SHT30_hum=43;M702_hum=51.2"),time+30000,"periodic");
  check("written".equals(unchanged.get("SHT30_hum")) && "written".equals(unchanged.get("M702_hum")),"same value at new receive time is a new sample");
  Map<String,String> partial=db.sample(CollectorProtocol.fields("SHT30_temp=28.1;M702_hum=51.2"),time+60000,"query");
  check("incomplete_pair".equals(partial.get("SHT30_temp")) && "missing".equals(partial.get("SHT30_hum")),"internal schema requires its own pair without external substitution");
  check("written".equals(partial.get("M702_hum")),"external humidity independent of missing internal humidity");
  count=SQLiteDatabase.calls.size();Map<String,String> suspect=db.sample(CollectorProtocol.fields("M702_temp=0;M702_hum=0"),time+90000,"air_query","M702_temp=0;M702_hum=0\0");
  check("invalid".equals(suspect.get("M702_temp"))&&"invalid".equals(suspect.get("M702_hum")),"ambiguous pair rejected by real DAO");
  check(SQLiteDatabase.calls.subList(count,SQLiteDatabase.calls.size()).stream().noneMatch(x->x.startsWith("insert:air_samples")),"zero pair does not become a normal historical sample");
  check(SQLiteDatabase.calls.subList(count,SQLiteDatabase.calls.size()).stream().anyMatch(x->x.startsWith("insert:air_observations")),"raw zero pair remains available for diagnostics");
  Map<String,String> validZero=db.sample(CollectorProtocol.fields("M702_temp=0;M702_hum=50"),time+120000,"air_query");
  check("written".equals(validZero.get("M702_temp"))&&"written".equals(validZero.get("M702_hum")),"valid Celsius zero still written");
  db.log("rx","telemetry","topic","temp=28.1",time,null,"",false);db.close();
  check(SQLiteDatabase.opened.stream().allMatch(x->x.closed),"normal close");
  SQLiteDatabase.opened.clear();SQLiteDatabase.failOpen=2;
  try{new CollectorDatabase("isolated-test-only");throw new AssertionError("expected open failure");}catch(IllegalStateException expected){}
  check(SQLiteDatabase.opened.stream().allMatch(x->x.closed),"partial initialization must close existing handles");
  System.out.println("PASS production CollectorDatabase Android API contract: PRAGMA rawQuery, schema/read/write, sampling guard, partial-init cleanup. TEST DOUBLE, not Android runtime.");
 }
}
