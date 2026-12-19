package com.multimodal.collector;

import android.content.*;
import android.os.*;
import org.json.*;
import java.io.File;
import java.util.*;

/** Small Native.js boundary. UI polls only while visible; collection never depends on it. */
public final class TerminalBridge {
    static final String PREFS="multimodal_collector_v3";
    static volatile CollectorService service;
    static volatile String error="";
    static volatile String serviceState="stopped",mqttState="initializing",storageState="initializing",mqttError="",storageError="";
    private static final ArrayDeque<JSONObject> events=new ArrayDeque<>();
    static synchronized void event(String type,JSONObject data){
        try{data.put("type",type);data.put("at",System.currentTimeMillis());}catch(JSONException ignored){}
        // No offline control replay. Bound view events when the UI/process is absent.
        if(events.size()>=128)events.removeFirst();events.addLast(data);
    }
    static JSONObject json(Object... pairs){JSONObject o=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)o.put(String.valueOf(pairs[i]),pairs[i+1]);}catch(JSONException ignored){}return o;}
    static SharedPreferences prefs(Context c){return c.getApplicationContext().getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
    public static String start(Context context,String directory,String config){
        try{
            Context c=context.getApplicationContext();
            File dir=new File(directory).getCanonicalFile(),internal=new File(c.getApplicationInfo().dataDir).getCanonicalFile(),external=c.getExternalFilesDir(null);
            // DCloud may use Android/data/<package>/apps/.../doc rather than files/.
            File appExternal=external==null?null:external.getCanonicalFile().getParentFile();
            boolean safe=dir.getPath().startsWith(internal.getPath()+File.separator) || appExternal!=null && dir.getPath().startsWith(appExternal.getPath()+File.separator);
            if(!safe)throw new SecurityException("数据库路径必须位于当前应用私有目录");
            if(!dir.exists()&&!dir.mkdirs())throw new IllegalStateException("无法创建本机数据库目录");
            JSONObject cfg=new JSONObject(config);
            if(!"wss://broker.emqx.io:8084/mqtt".equals(cfg.getString("url")) || !"home/your-device/demo/status".equals(cfg.getString("statusTopic")) || !"home/your-device/demo/sys".equals(cfg.optString("systemTopic","home/your-device/demo/sys")) || !"home/your-device/demo/cmd".equals(cfg.getString("commandTopic")))throw new SecurityException("MQTT 配置与已验证协议不一致");
            SharedPreferences p=prefs(c);
            String id=p.getString("clientId","");
            if(id.isEmpty())id="mmt_android_"+UUID.randomUUID().toString().replace("-","");
            p.edit().putString("directory",dir.getPath()).putString("config",config).putString("clientId",id).apply();
            if(p.getBoolean("enabled",true))launch(c);
            return status(c);
        }catch(Exception e){serviceState="failed";mqttState="failed";error=e.getClass().getSimpleName()+": "+e.getMessage();CollectorDiagnostics.record("bridge_start_failed",error,e);return status(context);}
    }
    static void launch(Context c){
        try{if(service==null){serviceState="starting";mqttState="initializing";}Intent intent=new Intent(c,CollectorService.class);if(Build.VERSION.SDK_INT>=26)c.startForegroundService(intent);else c.startService(intent);}
        catch(Exception e){serviceState="failed";mqttState="failed";error="系统暂不允许启动采集服务："+e.getClass().getSimpleName();CollectorDiagnostics.record("service_start_failed",error,e);}
    }
    public static String setEnabled(Context context,boolean enabled){
        Context c=context.getApplicationContext();prefs(c).edit().putBoolean("enabled",enabled).apply();
        if(enabled)launch(c);else c.stopService(new Intent(c,CollectorService.class));
        return status(c);
    }
    public static void setAutoStart(Context c,boolean enabled){prefs(c).edit().putBoolean("autoStart",enabled).apply();}
    public static String publish(String id,String raw){
        CollectorService s=service;
        if(s==null)return json("error","后台采集已暂停").toString();
        s.publishFromUi(id,raw);return "{}";
    }
    public static String queryAir(){CollectorService s=service;return s==null?json("status","offline").toString():s.requestAir();}
    public static void setVisible(boolean visible){CollectorService s=service;if(s!=null)s.setVisible(visible);}
    // Called only when the user returns to the visible App. A stale JS bridge
    // must not leave an OS-stopped service permanently disconnected.
    public static String ensureRunning(Context context){Context c=context.getApplicationContext();if(service==null&&prefs(c).getBoolean("enabled",true)&&prefs(c).contains("directory"))launch(c);return status(c);}
    public static synchronized String poll(Context c){
        JSONArray batch=new JSONArray();while(!events.isEmpty())batch.put(events.removeFirst());
        return json("events",batch,"status",safeStatus(c)).toString();
    }
    public static String snapshot(Context c){return prefs(c).getString("snapshot","[]");}
    static JSONObject safeStatus(Context c){
        SharedPreferences p=prefs(c);CollectorService s=service;
        long seen=s==null?p.getLong("lastSeen",0):s.lastSeen;
        android.app.NotificationManager nm=(android.app.NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        android.os.PowerManager pm=(android.os.PowerManager)c.getSystemService(Context.POWER_SERVICE);
        JSONObject result=json("supported",true,"running",s!=null&&"running".equals(serviceState),"serviceState",serviceState,"storageState",storageState,"storageError",storageError,"mqttError",mqttError,"enabled",p.getBoolean("enabled",true),"autoStart",p.getBoolean("autoStart",false),"connected",s!=null&&s.ready,"clientId",p.getString("clientId",""),"lastSeen",seen,"online",seen>0&&System.currentTimeMillis()-seen<=15000,"notificationAllowed",Build.VERSION.SDK_INT<24||nm.areNotificationsEnabled(),"batteryExempt",Build.VERSION.SDK_INT<23||pm.isIgnoringBatteryOptimizations(c.getPackageName()),"status",!p.getBoolean("enabled",true)?"paused":mqttState,"airPending",s!=null&&s.airPending,"lastAirAt",s==null?0:s.lastAirAt,"error",error);
        if(s!=null)try{JSONObject metrics=s.connectionMetrics();Iterator<String> keys=metrics.keys();while(keys.hasNext()){String key=keys.next();result.put(key,metrics.get(key));}}catch(JSONException ignored){}
        else try{result.put("lastAirFailureAt",p.getLong("lastAirFailureAt",0));result.put("lastWriteAt",p.getLong("lastWriteAt",0));result.put("lastMessageAt",p.getLong("lastMessageAt",0));result.put("gapStart",p.getLong("gapStart",0));result.put("gapEnd",p.getLong("gapEnd",0));result.put("disconnectReason",p.getString("disconnectReason",""));result.put("historySyncStatus","仅本机记录；无独立历史源，缺口不能补录");}catch(JSONException ignored){}
        return result;
    }
    public static String status(Context c){return safeStatus(c).toString();}
    public static String diagnostics(){return CollectorDiagnostics.read();}
    private TerminalBridge(){}
}
