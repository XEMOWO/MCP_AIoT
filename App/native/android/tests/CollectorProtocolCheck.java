import com.multimodal.collector.CollectorProtocol;
import java.util.*;
public final class CollectorProtocolCheck {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        Map<String,String> real=CollectorProtocol.fields("eco2=560;ch2o=16;tvoc=100;pm25=20;pm10=24;M702_temp=26.5;M702_hum=50.9\0");
        check(CollectorProtocol.reading(real,"M702_hum")==50.9,"real trailing NUL humidity");
        check(CollectorProtocol.reading(CollectorProtocol.fields("SHT30_temp=30.2;SHT30_hum=40.7;pm10=24\0"),"pm10")==24,"periodic PM10 NUL");
        check(CollectorProtocol.reading(CollectorProtocol.fields("M702_hum=0"),"M702_hum")==0,"valid zero");
        check(CollectorProtocol.reading(CollectorProtocol.fields("M702_hum=101"),"M702_hum")==null,"range");
        check(CollectorProtocol.reading(CollectorProtocol.fields("M702_temp=26"),"M702_hum")==null,"absent humidity never filled");
        check(CollectorProtocol.reading(CollectorProtocol.fields("M702_hum=50\0.9"),"M702_hum")==null,"embedded NUL rejected");
        check(CollectorProtocol.fields("ntp=Sat Nov 28 20:30:00 2026;x=a=b").get("x").equals("a=b"),"first equals");
        check(CollectorProtocol.fields("M702_hum=50;M702_hum=80").get("M702_hum").equals("50"),"duplicate does not replace");
        check(!CollectorProtocol.malformed("M702_hum=50;broken",real).isEmpty(),"malformed diagnosed");
        check(!CollectorProtocol.valid(CollectorProtocol.fields("unknown=1")),"unknown no online");
        for(String raw:new String[]{"led=set;r=255;g=180;b=50;brightness=50","clock=off","ac=mode;value=cool","scene=read","air=query"})check(CollectorProtocol.validCommand(raw),raw);
        for(String raw:new String[]{"","led=on\n","led=on; value=2","led=on；value=2","\"led=on\""})check(!CollectorProtocol.validCommand(raw),"bad command");
        Map<String,String> zeroPair=CollectorProtocol.fields("M702_temp=0;M702_hum=0;pm25=11\0");
        check("suspect_zero_pair".equals(CollectorProtocol.externalIssue(zeroPair)),"paired zero quarantined");
        check(CollectorProtocol.reading(zeroPair,"M702_temp")==null&&CollectorProtocol.reading(zeroPair,"M702_hum")==null,"zero pair never valid readings");
        check(CollectorProtocol.reading(zeroPair,"pm25")==11,"unrelated pollutant retained");
        check(CollectorProtocol.reading(CollectorProtocol.fields("M702_temp=0;M702_hum=50"),"M702_temp")==0,"legitimate zero Celsius retained");
        check(CollectorProtocol.reading(CollectorProtocol.fields("air=no_data;M702_temp=25;M702_hum=50"),"M702_temp")==null,"no_data overrides invalid accompanying readings");
        check(CollectorProtocol.SAMPLE_MS==30000 && CollectorProtocol.RETAIN_MS==30L*86400000L,"sampling/retention protected");
        System.out.println("PASS native Java protocol: real NUL humidity/PM10, missing/invalid/zero/first equals, command boundary, sampling constants");
    }
}
