import com.multimodal.collector.CollectorProtocol;
import org.eclipse.paho.client.mqttv3.*;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import java.util.*;
import java.util.concurrent.*;
/** Desktop JDK + same Paho WSS transport as service; NOT Android background acceptance. */
public final class PahoWssCheck {
    private static void connect(MqttAsyncClient client,MqttConnectOptions options)throws Exception{
        Exception last=null;
        for(int attempt=0;attempt<4;attempt++){
            try{client.connect(options).waitForCompletion(15000);return;}
            catch(Exception e){last=e;System.out.println("WSS attempt "+(attempt+1)+" failed: "+e.getClass().getSimpleName());try{client.disconnectForcibly(0,0,false);}catch(Exception ignored){}if(attempt<3)Thread.sleep(3000L*(attempt+1));}
        }
        throw last;
    }
    public static void main(String[] args)throws Exception{
        MqttAsyncClient client=new MqttAsyncClient("wss://broker.emqx.io:8084/mqtt","mmt_java_audit_"+UUID.randomUUID().toString().replace("-",""),new MemoryPersistence());
        CountDownLatch humidity=new CountDownLatch(1);final double[] value={Double.NaN};final int[] received={0};
        client.setCallback(new MqttCallback(){public void connectionLost(Throwable t){}public void deliveryComplete(IMqttDeliveryToken t){}public void messageArrived(String topic,MqttMessage msg){if(msg.isRetained())return;received[0]++;Double hum=CollectorProtocol.reading(CollectorProtocol.fields(msg.toString()),"M702_hum");if(hum!=null){value[0]=hum;humidity.countDown();}}});
        MqttConnectOptions o=new MqttConnectOptions();o.setMqttVersion(4);o.setCleanSession(true);o.setKeepAliveInterval(30);o.setConnectionTimeout(10);o.setAutomaticReconnect(false);o.setHttpsHostnameVerificationEnabled(true);
        try{
            connect(client,o);System.out.println("PASS desktop Java Paho: production WSS connection with TLS hostname verification");
            IMqttToken sub=client.subscribe("home/your-device/demo/status",0);sub.waitForCompletion(10000);
            if(sub.getGrantedQos()[0]==128)throw new IllegalStateException("subscription rejected");
            client.publish("home/your-device/demo/cmd","air=query".getBytes("UTF-8"),0,false).waitForCompletion(10000);
            System.out.println("PASS desktop Java Paho: real status subscription, QoS0 retain=false safe air query");
            if(humidity.await(15,TimeUnit.SECONDS))System.out.println("PASS REAL humidity received/parsed: "+value[0]+"%; messages="+received[0]);else System.out.println("NOT VERIFIED: no real humidity reply during 15-second observation");
            client.disconnect().waitForCompletion(5000);
            Thread.sleep(3000);connect(client,o);client.subscribe("home/your-device/demo/status",0).waitForCompletion(10000);
            System.out.println("PASS desktop Java Paho: reconnect and resubscribe; no control replay");
        }finally{try{client.disconnectForcibly(0,0,false);}catch(Exception ignored){}client.close(true);}
    }
}
