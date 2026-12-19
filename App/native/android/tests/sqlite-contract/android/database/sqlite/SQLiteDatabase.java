package android.database.sqlite;
import android.database.Cursor;
import android.content.ContentValues;
import java.io.File;
import java.util.*;
/** Strict Android API contract double. Real SQL/persistence is tested separately. */
public final class SQLiteDatabase {
 public static final int CONFLICT_IGNORE=4;
 public static final List<SQLiteDatabase> opened=new ArrayList<>();
 public static final List<String> calls=new ArrayList<>();
 public static int failOpen=-1;
 public boolean closed=false;
 public static SQLiteDatabase openOrCreateDatabase(File path,Object factory){if(opened.size()==failOpen)throw new IllegalStateException("injected open failure");SQLiteDatabase db=new SQLiteDatabase();opened.add(db);return db;}
 public boolean enableWriteAheadLogging(){return true;}
 public void execSQL(String sql){
  if(sql.startsWith("SELECT") || sql.startsWith("PRAGMA busy_timeout"))throw new IllegalStateException("Queries can be performed using SQLiteDatabase query or rawQuery methods only.");
  calls.add("exec:"+sql);
 }
 public Cursor rawQuery(String sql,String[] args){calls.add("query:"+sql);return new Cursor(){boolean positioned=false;public boolean moveToFirst(){positioned=true;return true;}public boolean moveToNext(){if(positioned)return false;positioned=true;return sql.contains("table_info");}public boolean isNull(int c){return true;}public long getLong(int c){return 0;}public int getInt(int c){return 5000;}public String getString(int c){return "category";}public int getColumnIndexOrThrow(String n){return 0;}public void close(){}};}
 public long insertWithOnConflict(String table,String column,ContentValues row,int conflict){calls.add("insert:"+table+":"+row);return 1;}
 public long insertOrThrow(String table,String column,ContentValues row){calls.add("insert:"+table);return 1;}
 public int delete(String table,String where,String[] args){calls.add("delete:"+table);return 1;}
 public void beginTransaction(){calls.add("begin");}public void setTransactionSuccessful(){calls.add("commit");}public void endTransaction(){calls.add("end");}public void close(){closed=true;}
}
