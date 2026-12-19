package com.multimodal.collector;

import android.content.Context;
import android.os.PowerManager;
import java.util.concurrent.*;
import org.eclipse.paho.client.mqttv3.*;
import org.eclipse.paho.client.mqttv3.internal.ClientComms;

/** The sole Paho keepalive scheduler, independent of SQLite and WebView timers.
 * A bounded lock covers an actual ping, not continuous device/network keepalive.
 * Doze can still withhold network access; recovery is handled by the service.
 */
final class CollectorPingSender implements MqttPingSender {
    interface Observer {void response(long at);void failure(Throwable error);}
    private final PowerManager manager;private final Observer observer;
    private ClientComms comms;private ScheduledExecutorService executor;private ScheduledFuture<?> task;
    CollectorPingSender(Context c,Observer observer){manager=(PowerManager)c.getSystemService(Context.POWER_SERVICE);this.observer=observer;}
    public void init(ClientComms value){comms=value;}
    public synchronized void start(){executor=Executors.newSingleThreadScheduledExecutor(r->new Thread(r,"TerminalMqttPing"));schedule(comms.getKeepAlive());}
    public synchronized void stop(){if(task!=null)task.cancel(false);if(executor!=null)executor.shutdownNow();executor=null;}
    public synchronized void schedule(long delay){
        if(executor==null||executor.isShutdown())return;
        if(task!=null)task.cancel(false);
        task=executor.schedule(this::check,Math.max(1,delay),TimeUnit.MILLISECONDS);
    }
    private void check(){
        final PowerManager.WakeLock lock=manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Multimodal:mqtt-ping");
        lock.acquire(12000);
        try{
            MqttToken token=comms.checkForActivity(new IMqttActionListener(){
                public void onSuccess(IMqttToken t){release(lock);observer.response(System.currentTimeMillis());}
                public void onFailure(IMqttToken t,Throwable e){release(lock);observer.failure(e);}
            });
            if(token==null)release(lock); // No ping was needed; never fabricate PINGRESP.
        }catch(Exception e){release(lock);observer.failure(e);}
    }
    private void release(PowerManager.WakeLock lock){if(lock.isHeld())lock.release();}
}
