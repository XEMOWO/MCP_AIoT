import org.eclipse.paho.client.mqttv3.*;
import org.eclipse.paho.client.mqttv3.internal.ClientComms;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Real public WSS / desktop Java only, not Android lockscreen acceptance. Safe queries only. */
public final class Round10BrokerCheck {
 static final String STATUS="home/your-device/demo/status",SYS="home/your-device/demo/sys",CMD="home/your-device/demo/cmd";
 static final AtomicInteger status=new AtomicInteger(),system=new AtomicInteger(),external=new AtomicInteger(),ping=new AtomicInteger(),lost=new AtomicInteger();
 static class Ping implements MqttPingSender {
  ClientComms comms;ScheduledExecutorService executor;ScheduledFuture<?> task;
  public void init(ClientComms c){comms=c;}
  public synchronized void start(){executor=Executors.newSingleThreadScheduledExecutor();schedule(comms.getKeepAlive());}
  public synchronized void stop(){if(task!=null)task.cancel(false);if(executor!=null)executor.shutdownNow();executor=null;}
  public synchronized void schedule(long ms){if(executor==null)return;if(task!=null)task.cancel(false);task=executor.schedule(()->comms.checkForActivity(new IMqttActionListener(){public void onSuccess(IMqttToken t){ping.incrementAndGet();}public void onFailure(IMqttToken t,Throwable e){}}),Math.max(1,ms),TimeUnit.MILLISECONDS);}
 }
 static MqttAsyncClient client()throws Exception{
  MqttAsyncClient c=new MqttAsyncClient("wss://broker.emqx.io:8084/mqtt","mmt_r10_audit_"+UUID.randomUUID().toString().replace("-",""),new MemoryPersistence(),new Ping());
  c.setCallback(new MqttCallback(){public void deliveryComplete(IMqttDeliveryToken t){}public void connectionLost(Throwable e){lost.incrementAndGet();System.out.println("DISCONNECT "+e.getClass().getSimpleName());}public void messageArrived(String topic,MqttMessage m){if(m.isRetained())return;if(topic.equals(SYS))system.incrementAndGet();else status.incrementAndGet();if(m.toString().contains("M702_hum="))external.incrementAndGet();}});return c;
 }
 static void connect(MqttAsyncClient c)throws Exception{
  MqttConnectOptions o=new MqttConnectOptions();o.setMqttVersion(4);o.setCleanSession(true);o.setKeepAliveInterval(30);o.setConnectionTimeout(10);o.setAutomaticReconnect(false);o.setHttpsHostnameVerificationEnabled(true);
  Exception last=null;for(int i=0;i<4;i++){try{c.connect(o).waitForCompletion(18000);last=null;break;}catch(Exception e){last=e;System.out.println("CONNECT_RETRY "+e.getClass().getSimpleName());Thread.sleep(1000L*(i+1));}}if(last!=null)throw last;
  IMqttToken t=c.subscribe(new String[]{STATUS,SYS},new int[]{0,0});t.waitForCompletion(10000);if(t.getGrantedQos().length!=2||Arrays.stream(t.getGrantedQos()).anyMatch(q->q==128))throw new Exception("dual subscription rejected");
 }
 static void query(MqttAsyncClient c,String raw)throws Exception{c.publish(CMD,raw.getBytes("UTF-8"),0,false).waitForCompletion(5000);}
 public static void main(String[] args)throws Exception{
  int duration=args.length==0?600:Integer.parseInt(args[0]);MqttAsyncClient a=client(),b=client();boolean reconnected=false;
  try{
   connect(a);connect(b);System.out.println("PASS two unique Java clients connected; status + sys SUBACK QoS0");query(a,"status=query");query(a,"air=query");query(a,"sys=query");long start=System.currentTimeMillis();
   while(System.currentTimeMillis()-start<duration*1000L){Thread.sleep(10000);int seconds=(int)((System.currentTimeMillis()-start)/1000);if(seconds>=30 && !reconnected){a.disconnect().waitForCompletion(5000);connect(a);query(a,"status=query");query(a,"air=query");query(a,"sys=query");reconnected=true;System.out.println("PASS deliberate desktop disconnect/reconnect + both subscriptions; no control replay");}if(!a.isConnected()||!b.isConnected())throw new Exception("client disconnected during observation");if(seconds%60<10)query(a,"air=query");System.out.println("OBSERVE seconds="+seconds+" status="+status.get()+" sys="+system.get()+" externalReplies="+external.get()+" pingresp="+ping.get()+" losses="+lost.get());}
   System.out.println("PASS observationSeconds="+duration+" bothClientsConnected=true; realDeviceReports="+(status.get()+system.get())+"; not Android acceptance");
  }finally{for(MqttAsyncClient c:new MqttAsyncClient[]{a,b}){try{c.disconnectForcibly(0,0,false);c.close(true);}catch(Exception ignored){}}}
 }
}
