import com.multimodal.collector.ConnectionPolicy;
import com.multimodal.collector.CollectorProtocol;
public final class ConnectionPolicyCheck {
 public static void main(String[] args){
  long[] expected={1000,2000,4000,8000,15000,30000,60000};
  for(int i=0;i<100;i++){if(ConnectionPolicy.retryDelay(i,499)!=expected[Math.min(i,6)]+499)throw new AssertionError("Unbounded retry");}
  if(ConnectionPolicy.airInterval(true)!=30000||ConnectionPolicy.airInterval(false)!=30000)throw new AssertionError("visibility interval");
  String raw="uid=066AFF485653787287072520;rst=10;up=0";
  if(CollectorProtocol.redact(raw).contains("066AFF485653787287072520"))throw new AssertionError("UID leaked");
  if(!CollectorProtocol.fields(raw).get("rst").equals("10")||!CollectorProtocol.systemKey("sw"))throw new AssertionError("SYS protocol");
  System.out.println("PASS native connection policy: bounded retries/jitter, 30s foreground/background, UID log privacy, reset hex preserved; no Android runtime claim");
 }
}
