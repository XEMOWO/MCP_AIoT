package com.multimodal.collector;

import android.app.*;
import android.content.*;
import android.net.*;
import android.os.*;
import org.json.*;
import org.eclipse.paho.client.mqttv3.*;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import java.util.*;

/** One process, one MQTT connection, one sampling writer. No Activity/WebView dependency. */
public final class CollectorService extends Service {
    private static final String CHANNEL="terminal_collection_v3";
    private static final int NOTIFICATION=3040;
    private HandlerThread thread;private Handler worker;
    private MqttAsyncClient mqtt;private CollectorDatabase db;private CollectionAudit audit;
    private String statusTopic,commandTopic,systemTopic,brokerUrl,installationId;
    private ConnectivityManager connectivity;private ConnectivityManager.NetworkCallback network;
    private volatile boolean stopping=false,connecting=false;
    volatile boolean ready=false,airPending=false;
    volatile long lastSeen=0,lastAirAt=0,lastAirFailureAt=0;
    private volatile int reconnectAttempt=0;
    private volatile boolean foreground=false,subscribed=false;
    private volatile String networkType="未知",disconnectReason="";
    private volatile long connectedAt=0,disconnectedAt=0,lastMessageAt=0,lastPingAt=0,retryDelay=0,foregroundAt=0,backgroundAt=0;
    private long serviceStartedAt=System.currentTimeMillis(),connectingAt=0;
    private volatile long transportGeneration=0;
    private Network defaultNetwork;
    private final java.util.concurrent.ExecutorService transport=java.util.concurrent.Executors.newSingleThreadExecutor(r->new Thread(r,"TerminalTransportLifecycle"));
    private long connectionEpoch=0;
    private long lastCleanup=0;
    private long lastStorageAttempt=0;
    private boolean firstReport=false;
    private long lastWriteAt=0,gapStart=0,gapEnd=0,taskRemovedAt=0;
    private String directory;
    private final Map<String,JSONObject> latest=new LinkedHashMap<>();
    private final Map<String,String> publishing=new HashMap<>();
    private final Runnable reconnect=()->connect();
    private final Runnable heartbeat=new Runnable(){public void run(){
        if(stopping)return;
        long now=System.currentTimeMillis();
        if(connecting && now-connectingAt>25000)lost(new IllegalStateException("WSS 连接/订阅超时"));
        if(airPending&&now-lastAirAt>=10000){airPending=false;airFailure(now);CollectorDiagnostics.record("air_timeout","air=query: no valid external reply; previous sample time retained",null);}
        if(ready)airQuery();
        if(db==null && now-lastStorageAttempt>=30000)openStorage();
        if(db!=null && now-lastCleanup>=3600000){try{db.cleanup(now);if(audit!=null)audit.cleanup(now);lastCleanup=now;}catch(Exception e){storageFailure(e);}}
        notification();worker.postDelayed(this,5000);
    }};
    @Override public void onCreate(){
        super.onCreate();TerminalBridge.service=this;TerminalBridge.error="";
        TerminalBridge.serviceState="starting";TerminalBridge.mqttState="initializing";
        TerminalBridge.mqttError="";TerminalBridge.storageError="";
        CollectorDiagnostics.record("service_create","Foreground service initialization",null);
        try{if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,buildNotification(),android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);else startForeground(NOTIFICATION,buildNotification());}
        catch(RuntimeException e){TerminalBridge.serviceState="failed";TerminalBridge.mqttState="failed";failure(e);stopSelf();return;}
        thread=new HandlerThread("TerminalCollector");thread.start();worker=new Handler(thread.getLooper());
        worker.post(()->{
            try{
                android.content.SharedPreferences p=TerminalBridge.prefs(this);
                if(!p.getBoolean("enabled",true)||!p.contains("directory")){stopSelf();return;}
                directory=p.getString("directory","");
                lastWriteAt=p.getLong("lastWriteAt",0);lastMessageAt=p.getLong("lastMessageAt",0);gapStart=p.getLong("gapStart",0);gapEnd=p.getLong("gapEnd",0);taskRemovedAt=p.getLong("taskRemovedAt",0);disconnectReason=p.getString("disconnectReason","");disconnectedAt=p.getLong("disconnectedAt",0);
                if(Build.VERSION.SDK_INT>=30)try{java.util.List<android.app.ApplicationExitInfo> exits=((ActivityManager)getSystemService(ACTIVITY_SERVICE)).getHistoricalProcessExitReasons(getPackageName(),0,1);if(!exits.isEmpty()){android.app.ApplicationExitInfo exit=exits.get(0);CollectorDiagnostics.record("previous_process_exit","reason="+exit.getReason()+" at="+exit.getTimestamp()+" (OS report, not an inferred swipe cause)",null);}}catch(Exception e){CollectorDiagnostics.record("exit_info_unavailable","OS exit reason unavailable",e);}
                try{audit=new CollectionAudit(directory);audit.cleanup(System.currentTimeMillis());}catch(Exception e){CollectorDiagnostics.record("audit_failed","Collection counters unavailable; transport unaffected",e);}
                // A failed history store must never skip transport initialization.
                openStorage();
                JSONObject cfg=new JSONObject(p.getString("config","{}"));statusTopic=cfg.getString("statusTopic");commandTopic=cfg.getString("commandTopic");systemTopic=cfg.optString("systemTopic","home/your-device/demo/sys");brokerUrl=cfg.getString("url");installationId=p.getString("clientId","");
                CollectorDiagnostics.record("mqtt_init",cfg.getString("url")+" MQTT 3.1.1; client="+CollectorDiagnostics.masked(p.getString("clientId","")),null);
                // DNS diagnostics are off the serial receive/persistence worker.
                new Thread(()->{try{String host=java.net.URI.create(cfg.optString("url")).getHost();CollectorDiagnostics.record("dns",host+" "+Arrays.toString(java.net.InetAddress.getAllByName(host)),null);}catch(Exception e){CollectorDiagnostics.record("dns_failed","Name lookup failed",e);}},"TerminalDnsAudit").start();
                lastSeen=p.getLong("lastSeen",0);lastAirAt=p.getLong("lastAirAt",0);lastAirFailureAt=p.getLong("lastAirFailureAt",0);
                restoreSnapshot(p.getString("snapshot","[]"));
                connectivity=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
                if(Build.VERSION.SDK_INT>=23)defaultNetwork=connectivity.getActiveNetwork();
                updateNetwork();
                network=new ConnectivityManager.NetworkCallback(){
                    public void onAvailable(Network n){worker.post(()->networkChanged(n));}
                    public void onLost(Network n){worker.post(()->{
                        updateNetwork();
                        if(!hasNetwork())lost(new IllegalStateException("network unavailable：网络不可用"));
                        else if(Build.VERSION.SDK_INT>=23)networkChanged(connectivity.getActiveNetwork());
                    });}
                };
                if(Build.VERSION.SDK_INT>=24)connectivity.registerDefaultNetworkCallback(network);else connectivity.registerNetworkCallback(new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(),network);
                TerminalBridge.serviceState="running";CollectorDiagnostics.record("service_running","Foreground notification and worker active",null);
                connect();worker.post(heartbeat);
            }catch(Exception e){TerminalBridge.serviceState="failed";TerminalBridge.mqttState="failed";failure(e);stopSelf();}
        });
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if("failed".equals(TerminalBridge.serviceState)||!TerminalBridge.prefs(this).getBoolean("enabled",true)){stopSelf();return START_NOT_STICKY;}
        return START_STICKY;
    }
    private void connect(){
        if(stopping||connecting||ready)return;
        updateNetwork();if(!hasNetwork()){connection("network_unavailable");return;}
        worker.removeCallbacks(reconnect);retryDelay=0;
        final long generation=++transportGeneration;
        final MqttAsyncClient previous=mqtt;mqtt=null;
        connectingAt=System.currentTimeMillis();
        connecting=true;connection(reconnectAttempt==0?"connecting":"reconnecting");
        CollectorDiagnostics.record("transport_connect","WSS attempt "+(reconnectAttempt+1),null);
        MqttConnectOptions o=new MqttConnectOptions();o.setMqttVersion(MqttConnectOptions.MQTT_VERSION_3_1_1);o.setCleanSession(true);o.setKeepAliveInterval(30);o.setConnectionTimeout(10);o.setAutomaticReconnect(false);o.setMaxInflight(10);o.setHttpsHostnameVerificationEnabled(true);
        // Socket teardown can wait on Paho threads; never block receive/SQLite/UI worker.
        // This single executor closes the old client before constructing the next one.
        transport.execute(()->{
            closeClient(previous);
            if(stopping || generation!=transportGeneration)return;
            try{
                final MqttAsyncClient candidate=new MqttAsyncClient(brokerUrl,installationId,new MemoryPersistence(),new CollectorPingSender(this,new CollectorPingSender.Observer(){
                    public void response(long at){worker.post(()->{if(generation==transportGeneration){lastPingAt=at;CollectorDiagnostics.record("pingresp",foreground?"foreground":"background",null);}});}
                    public void failure(Throwable e){worker.post(()->{if(generation==transportGeneration)lost(e);});}
                }));
                candidate.setCallback(new MqttCallback(){
                    public void connectionLost(Throwable reason){worker.post(()->{if(generation==transportGeneration)lost(reason);});}
                    public void messageArrived(String topic,MqttMessage message){
                        if(!statusTopic.equals(topic)&&!systemTopic.equals(topic))return;
                        String raw=new String(message.getPayload(),java.nio.charset.StandardCharsets.UTF_8);long at=System.currentTimeMillis();boolean retained=message.isRetained();
                        worker.post(()->{if(generation==transportGeneration)receive(topic,raw,at,retained);});
                    }
                    public void deliveryComplete(IMqttDeliveryToken token){}
                });
                worker.post(()->{
                    if(stopping || generation!=transportGeneration){transport.execute(()->closeClient(candidate));return;}
                    mqtt=candidate;
                    try{candidate.connect(o,null,new IMqttActionListener(){
                        public void onSuccess(IMqttToken token){worker.post(()->{if(generation==transportGeneration){CollectorDiagnostics.record("connack","WSS/TLS and MQTT connection accepted",null);subscribe(generation);}});}
                        public void onFailure(IMqttToken token,Throwable e){worker.post(()->{if(generation==transportGeneration)lost(e);});}
                    });}catch(Exception e){if(generation==transportGeneration)lost(e);}
                });
            }catch(Exception e){worker.post(()->{if(generation==transportGeneration)lost(e);});}
        });
    }
    private void subscribe(final long generation){
        if(stopping)return;
        try{mqtt.subscribe(new String[]{statusTopic,systemTopic},new int[]{0,0},null,new IMqttActionListener(){
            public void onSuccess(IMqttToken token){worker.post(()->{
                if(stopping || generation!=transportGeneration)return;
                if(token.getGrantedQos()==null || token.getGrantedQos().length!=2 || token.getGrantedQos()[0]==128 || token.getGrantedQos()[1]==128){lost(new IllegalStateException("subscription failure：订阅被拒绝"));return;}
                connecting=false;ready=true;subscribed=true;connectedAt=System.currentTimeMillis();reconnectAttempt=0;retryDelay=0;final long epoch=++connectionEpoch;worker.removeCallbacks(reconnect);connection("ready");
                TerminalBridge.mqttError="";CollectorDiagnostics.record("suback",statusTopic+" + "+systemTopic+" qos=0",null);
                String[] queries={"status=query","led=query","clock=query","ac=list","net=query","radar=query"};
                for(int i=0;i<queries.length;i++){final String q=queries[i];worker.postDelayed(()->{if(ready && epoch==connectionEpoch)publish(null,q);},i*300L);}
                lastAirAt=0;airPending=false;airQuery();
            });}
            public void onFailure(IMqttToken token,Throwable e){worker.post(()->{if(generation==transportGeneration)lost(e);});}
        });}catch(Exception e){lost(e);}
    }
    private void connection(String state){
        TerminalBridge.mqttState=state;
        TerminalBridge.event("connection",TerminalBridge.json("status",state));
        log("event","connection","","mqtt="+state,null,"",false);notification();
    }
    private boolean hasNetwork(){
        if(connectivity==null)return false;
        android.net.NetworkInfo info=connectivity.getActiveNetworkInfo();return info!=null&&info.isConnected();
    }
    private void updateNetwork(){
        android.net.NetworkInfo info=connectivity==null?null:connectivity.getActiveNetworkInfo();
        networkType=info==null||!info.isConnected()?"无网络":info.getType()==ConnectivityManager.TYPE_WIFI?"Wi-Fi":info.getType()==ConnectivityManager.TYPE_MOBILE?"移动数据":info.getTypeName();
    }
    private void networkChanged(Network next){
        if(stopping)return;
        updateNetwork();boolean changed=defaultNetwork!=null && !defaultNetwork.equals(next);defaultNetwork=next;
        CollectorDiagnostics.record("network",networkType+" defaultChanged="+changed+" foreground="+foreground,null);
        if(!hasNetwork())return;
        if(changed && (ready||connecting))lost(new IllegalStateException("默认网络切换，重建 WSS 传输"));
        if(!ready && !connecting){worker.removeCallbacks(reconnect);connect();}
    }
    void setVisible(boolean value){
        if(worker==null)return;
        worker.post(()->{
            foreground=value;long now=System.currentTimeMillis();if(value)foregroundAt=now;else backgroundAt=now;
            CollectorDiagnostics.record(value?"app_foreground":"app_background","Native MQTT continues; air interval="+ConnectionPolicy.airInterval(value),null);
            if(value){
                updateNetwork();
                if(ready && (mqtt==null||!mqtt.isConnected()))lost(new IllegalStateException("前台恢复发现传输已断开"));
                if(!ready&&!connecting){worker.removeCallbacks(reconnect);connect();}
                if(ready)airQuery();
            }
        });
    }
    JSONObject connectionMetrics(){return TerminalBridge.json("networkType",networkType,"subscribed",subscribed,"connectedAt",connectedAt,"disconnectedAt",disconnectedAt,"lastMessageAt",lastMessageAt,"lastWriteAt",lastWriteAt,"lastAirFailureAt",lastAirFailureAt,"gapStart",gapStart,"gapEnd",gapEnd,"taskRemovedAt",taskRemovedAt,"historySyncStatus","仅本机记录；无独立历史源，缺口不能补录","lastPingAt",lastPingAt,"disconnectReason",disconnectReason,"reconnectAttempt",reconnectAttempt,"retryDelay",retryDelay,"foregroundAt",foregroundAt,"backgroundAt",backgroundAt,"foreground",foreground,"serviceStartedAt",serviceStartedAt);}
    private void closeClient(MqttAsyncClient client){
        if(client==null)return;
        try{client.disconnectForcibly(0,0,false);}catch(Exception ignored){}
        try{client.close(true);}catch(Exception e){CollectorDiagnostics.record("socket_close",e.toString(),e);}
    }
    private void lost(Throwable e){
        if(stopping)return;
        // Late callbacks from a retired socket cannot reset a newer connection.
        transportGeneration++;
        TerminalBridge.mqttError=e==null?"连接中断":e.toString();
        disconnectReason=TerminalBridge.mqttError;disconnectedAt=System.currentTimeMillis();subscribed=false;
        TerminalBridge.prefs(this).edit().putString("disconnectReason",disconnectReason).putLong("disconnectedAt",disconnectedAt).apply();
        if(audit!=null)try{audit.event("mqtt_disconnected",disconnectedAt);}catch(Exception ignored){}
        CollectorDiagnostics.record("mqtt_failure",TerminalBridge.mqttError,e);
        boolean changed=ready||connecting;ready=false;connecting=false;airPending=false;connectionEpoch++;
        for(String id:new ArrayList<>(publishing.keySet()))finishPublication(id,publishing.get(id),new IllegalStateException("连接中断；未自动重发"));
        if(changed)connection(hasNetwork()?"failed":"network_unavailable");
        scheduleReconnect();
    }
    private void scheduleReconnect(){
        if(stopping)return;
        worker.removeCallbacks(reconnect);
        if(!hasNetwork()){retryDelay=0;connection("network_unavailable");return;}
        long delay=ConnectionPolicy.retryDelay(reconnectAttempt++,new Random().nextInt(500));retryDelay=delay;
        CollectorDiagnostics.record("reconnect_scheduled","retry="+reconnectAttempt+" delayMs="+delay,null);
        worker.postDelayed(reconnect,delay);
    }
    void publishFromUi(String id,String raw){worker.post(()->publish(id,raw));}
    private void publish(String id,String raw){
        if(!CollectorProtocol.validCommand(raw)){finishPublication(id,raw,new IllegalArgumentException("指令格式非法"));return;}
        if(!ready || mqtt==null || !mqtt.isConnected()){finishPublication(id,raw,new IllegalStateException("MQTT 未连接，未排队"));return;}
        if(id!=null && publishing.size()>=12){finishPublication(id,raw,new IllegalStateException("发布繁忙，请重试最新目标"));return;}
        if(id!=null)publishing.put(id,raw);
        try{mqtt.publish(commandTopic,raw.getBytes(java.nio.charset.StandardCharsets.UTF_8),0,false,id,new IMqttActionListener(){
            public void onSuccess(IMqttToken token){worker.post(()->{if(id==null||publishing.containsKey(id))finishPublication(id,raw,null);});}
            public void onFailure(IMqttToken token,Throwable e){worker.post(()->{if(id==null||publishing.containsKey(id))finishPublication(id,raw,e);});}
        });if(id!=null)worker.postDelayed(()->{if(publishing.containsKey(id))finishPublication(id,raw,new IllegalStateException("发布回调超时，未自动重发"));},4500);
        }catch(Exception e){finishPublication(id,raw,e);}
    }
    private void finishPublication(String id,String raw,Throwable e){
        if(id!=null)publishing.remove(id);
        String error=e==null?"":String.valueOf(e.getMessage());
        if(!raw.isEmpty())log("tx","command",commandTopic==null?"":commandTopic,raw,e==null?"published":"failed",error,false);
        if(id!=null)TerminalBridge.event("published",TerminalBridge.json("id",id,"error",error));
    }
    synchronized String requestAir(){
        long now=System.currentTimeMillis();
        if(!ready)return TerminalBridge.json("status","offline","message","未连接").toString();
        if(airPending)return TerminalBridge.json("status","waiting","message","等待数据").toString();
        if(now-lastAirAt<ConnectionPolicy.airInterval(foreground))return TerminalBridge.json("status","limited","message","稍后自动更新").toString();
        airPending=true;lastAirAt=now;TerminalBridge.prefs(this).edit().putLong("lastAirAt",now).apply();
        worker.post(()->publish(null,"air=query"));
        return TerminalBridge.json("status","waiting","message","正在更新").toString();
    }
    private void airQuery(){requestAir();}
    private void airFailure(long at){lastAirFailureAt=at;TerminalBridge.prefs(this).edit().putLong("lastAirFailureAt",at).apply();}
    private void receive(String topic,String raw,long at,boolean retained){
        PowerManager.WakeLock lock=((PowerManager)getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Multimodal:sample");
        lock.acquire(8000); // Bounded to an actual received message/SQLite commit, never held continuously.
        try{
            Map<String,String> fields=CollectorProtocol.fields(raw);
            String category=fields.containsKey("result")||raw.startsWith("IR learn")?"reply":"telemetry";
            log("rx",category,topic,CollectorProtocol.redact(raw),null,"",retained);
            if(retained)return;
            if(lastMessageAt>0 && at-lastMessageAt>90000){gapStart=lastMessageAt;gapEnd=at;TerminalBridge.prefs(this).edit().putLong("gapStart",gapStart).putLong("gapEnd",gapEnd).apply();CollectorDiagnostics.record("collection_gap","Unobserved interval: "+gapStart+".."+gapEnd+"; no backfill source",null);}
            lastMessageAt=at;TerminalBridge.prefs(this).edit().putLong("lastMessageAt",at).apply();
            String malformed=CollectorProtocol.malformed(raw,fields);
            if(!malformed.isEmpty())log("event","parse_error",topic,CollectorProtocol.redact(raw),null,malformed,false);
            boolean external=CollectorProtocol.reading(fields,"M702_temp")!=null || CollectorProtocol.reading(fields,"M702_hum")!=null;
            String source=airPending&&(fields.containsKey("M702_temp")||fields.containsKey("M702_hum")||fields.containsKey("air"))?"air_query":"periodic";
            if(fields.containsKey("air")&&"no_data".equals(fields.get("air")) || external)airPending=false;
            String issue=CollectorProtocol.externalIssue(fields);
            if(!issue.isEmpty()){airPending=false;airFailure(at);CollectorDiagnostics.record("external_quality",issue+"; raw="+CollectorProtocol.redact(raw)+"; valid external fields=false; previous sample retained",null);}else if(external)airFailure(0);
            boolean valid=CollectorProtocol.valid(fields),system=fields.keySet().stream().anyMatch(CollectorProtocol::systemKey);
            if(valid || system){
              if(valid){
                lastSeen=at;
                if(!firstReport){firstReport=true;CollectorDiagnostics.record("first_report","Valid non-retained device report received",null);}
              }
                if(fields.containsKey("ac_count"))for(int i=1;i<=8;i++)latest.remove("g"+i);
                // Only real observations, individually timestamped. Never replay ACK/learning as fresh responses.
                for(Map.Entry<String,String> field:fields.entrySet()){
                    String k=field.getKey();
                    if(!CollectorProtocol.snapshotKey(k)&&!CollectorProtocol.systemKey(k))continue;
                    if("uid".equals(k))continue; // Never persist or log the complete hardware UID.
                    if(k.startsWith("M702_") && CollectorProtocol.reading(fields,k)==null)continue;
                    latest.put(k,TerminalBridge.json("raw",k+"="+field.getValue(),"topic",topic,"receivedAt",at,"source",source));
                }
                TerminalBridge.prefs(this).edit().putLong("lastSeen",lastSeen).putString("snapshot",new JSONArray(latest.values()).toString()).apply();
            }
            boolean persisted=false,writeFailed=false;Map<String,String> outcomes=null;
            if(db!=null)try{outcomes=db.sample(fields,at,source,raw);persisted=true;if(outcomes.containsValue("written")){lastWriteAt=System.currentTimeMillis();TerminalBridge.prefs(this).edit().putLong("lastWriteAt",lastWriteAt).apply();}}catch(Exception e){writeFailed=true;storageFailure(e);}
            if(audit!=null)try{audit.record(fields,at,outcomes,writeFailed);}catch(Exception e){CollectorDiagnostics.record("audit_failed","Counter write failed; MQTT unaffected",e);}
            // Bounded UI event queue is not a second persistence/transport path.
            TerminalBridge.event("message",TerminalBridge.json("topic",topic,"raw",raw,"receivedAt",at,"source",source,"persisted",persisted,"nativeOwned",true));
            notification();
        }catch(Exception e){failure(e);}finally{if(lock.isHeld())lock.release();}
    }
    private void restoreSnapshot(String json){try{JSONArray a=new JSONArray(json);for(int i=0;i<a.length();i++){JSONObject row=a.getJSONObject(i);String key=row.getString("raw").split("=",2)[0];if(CollectorProtocol.snapshotKey(key)||CollectorProtocol.systemKey(key)&&!"uid".equals(key))latest.put(key,row);}}catch(Exception ignored){}}
    private void openStorage(){
        lastStorageAttempt=System.currentTimeMillis();TerminalBridge.storageState="initializing";
        CollectorDiagnostics.record("sqlite_init","Opening existing app history databases",null);
        try{db=new CollectorDatabase(directory);TerminalBridge.storageState="ready";TerminalBridge.storageError="";lastCleanup=System.currentTimeMillis();CollectorDiagnostics.record("sqlite_ready","History database initialization complete",null);}
        catch(Exception e){storageFailure(e);}
    }
    private void storageFailure(Exception e){
        TerminalBridge.storageState="failed";TerminalBridge.storageError=e.toString();lastStorageAttempt=System.currentTimeMillis();
        CollectorDiagnostics.record("sqlite_failed","Storage unavailable; MQTT remains independent; retry in 30s",e);
        if(db!=null){db.close();db=null;}
    }
    private void log(String direction,String category,String topic,String payload,String status,String error,boolean retained){try{if(db!=null)db.log(direction,category,topic,payload,System.currentTimeMillis(),status,error,retained);}catch(Exception e){storageFailure(e);}}
    private void failure(Exception e){TerminalBridge.error="采集异常："+e.getClass().getSimpleName()+": "+e.getMessage();CollectorDiagnostics.record("service_failure",TerminalBridge.error,e);TerminalBridge.event("error",TerminalBridge.json("error",TerminalBridge.error));}
    private Notification buildNotification(){
        NotificationManager manager=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        if(Build.VERSION.SDK_INT>=26){NotificationChannel channel=new NotificationChannel(CHANNEL,"后台数据采集",NotificationManager.IMPORTANCE_LOW);channel.setShowBadge(false);manager.createNotificationChannel(channel);}
        Intent launch=getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent click=PendingIntent.getActivity(this,0,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        String state=ready?"MQTT 已连接 · "+(lastSeen>0&&System.currentTimeMillis()-lastSeen<=15000?"设备在线":"等待设备上报"):"network_unavailable".equals(TerminalBridge.mqttState)?"网络不可用":"initializing".equals(TerminalBridge.mqttState)?"MQTT 初始化中":"connecting".equals(TerminalBridge.mqttState)?"MQTT 正在连接":"MQTT 正在重连";
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
        // Keep the current product brand; the task's old 小安桌面 notification name is superseded.
        return b.setContentTitle("多模态智能控制终端").setContentText(ready?"正在接收设备数据 · "+state:state).setSmallIcon(getResources().getIdentifier("ic_collector","drawable",getPackageName())).setContentIntent(click).setOngoing(true).setShowWhen(false).setCategory(Notification.CATEGORY_SERVICE).build();
    }
    private void notification(){if(!stopping)((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).notify(NOTIFICATION,buildNotification());}
    @Override public void onTaskRemoved(Intent rootIntent){
        super.onTaskRemoved(rootIntent);
        taskRemovedAt=System.currentTimeMillis();TerminalBridge.prefs(this).edit().putLong("taskRemovedAt",taskRemovedAt).apply();
        CollectorDiagnostics.record("task_removed","Recent task removed; started foreground service keeps its single native MQTT/SQLite worker. OS/OEM may still stop this process.",null);
        setVisible(false); // Do not stop the service or launch duplicate clients.
    }
    @Override public void onDestroy(){
        stopping=true;ready=false;subscribed=false;transportGeneration++;TerminalBridge.service=null;
        if(!"failed".equals(TerminalBridge.serviceState))TerminalBridge.serviceState="stopped";
        if(!"failed".equals(TerminalBridge.mqttState))TerminalBridge.mqttState="paused";
        CollectorDiagnostics.record("service_stopped","Foreground service destroyed",null);
        if(connectivity!=null&&network!=null)try{connectivity.unregisterNetworkCallback(network);}catch(Exception ignored){}
        if(worker!=null){worker.removeCallbacksAndMessages(null);worker.post(()->{
            transport.execute(()->closeClient(mqtt));transport.shutdown();
            if(db!=null)db.close();if(audit!=null)audit.close();thread.quitSafely();
        });}
        stopForeground(true);super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
