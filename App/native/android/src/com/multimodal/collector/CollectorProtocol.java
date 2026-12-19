package com.multimodal.collector;

import java.util.*;

/** Wire names are case sensitive. Never substitute an absent sensor reading. */
public final class CollectorProtocol {
    public static final String[] AIR = {"M702_temp","M702_hum","eco2","ch2o","tvoc","pm25","pm10"};
    public static final long SAMPLE_MS=30000L, RETAIN_MS=30L*86400000L;
    public static Map<String,String> fields(String raw) {
        Map<String,String> result=new LinkedHashMap<>();
        for(String part:raw.split(";")) {
            int at=part.indexOf('=');
            if(at<1)continue;
            String key=part.substring(0,at).trim(), value=part.substring(at+1).trim();
            if(!key.isEmpty() && !value.isEmpty() && !result.containsKey(key))result.put(key,value);
        }
        return result;
    }
    public static Double reading(Map<String,String> fields,String key) {
        if(Arrays.asList(AIR).contains(key) && "no_data".equals(fields.get("air")))return null;
        if(key.startsWith("M702_") && "suspect_zero_pair".equals(externalIssue(fields)))return null;
        try {
            String text=fields.get(key);
            if(text==null || !text.matches("-?(?:\\d+\\.?\\d*|\\.\\d+)"))return null;
            double value=Double.parseDouble(text),min=key.endsWith("temp")?-40:0;
            double max=key.endsWith("temp")?125:key.endsWith("hum")?100:key.equals("eco2")?100000:1000000;
            return !Double.isNaN(value) && !Double.isInfinite(value) && value>=min && value<=max?value:null;
        }catch(Exception ignored){return null;}
    }
    public static boolean valid(Map<String,String> f) {
        for(String k:AIR)if(reading(f,k)!=null)return true;
        if(reading(f,"SHT30_temp")!=null || reading(f,"SHT30_hum")!=null)return true;
        return Arrays.asList("0","1").contains(f.get("presence")) || Arrays.asList("0","1").contains(f.get("relay"))
            || Arrays.asList("on","off").contains(f.get("clock")) || Arrays.asList("on","off").contains(f.get("led"))
            || (f.containsKey("ac_count") && f.get("ac_count").matches("[0-8]")) || f.containsKey("ntp")
            || Arrays.asList("ok","error","fail","disconnected").contains(f.get("wifi"))
            || Arrays.asList("ok","error").contains(f.get("mqtt")) || "no_data".equals(f.get("air"))
            || (Arrays.asList("read","home","sleep","away").contains(f.get("scene")) && Arrays.asList("ok","error").contains(f.get("result")))
            || (f.get("ac")!=null && f.get("ac").matches("temp|mode|fan|learn|clear|all|group[1-8]") && Arrays.asList("ok","error","start","no_group").contains(f.get("result")))
            || Arrays.asList("on","off").contains(f.get("radar_auto"));
    }
    public static String externalIssue(Map<String,String> fields){
        if("no_data".equals(fields.get("air")))return "no_data";
        try{if(Double.parseDouble(fields.get("M702_temp"))==0 && Double.parseDouble(fields.get("M702_hum"))==0)return "suspect_zero_pair";}catch(Exception ignored){}
        return "";
    }
    public static String malformed(String raw,Map<String,String> fields) {
        raw=raw.replaceAll("\\x00+$", "").trim();
        if(raw.matches("IR learn OK slot=[1-8]:\\s*[0-9a-fA-F]{2}\\s+[0-9a-fA-F]{2}") || raw.equals("selftest"))return "";
        Set<String> keys=new HashSet<>();
        for(String part:raw.split(";")) {
            if(part.trim().isEmpty())continue;
            int at=part.indexOf('=');
            if(at<1 || part.substring(at+1).trim().isEmpty() || !keys.add(part.substring(0,at).trim()))return "格式错误或重复字段";
        }
        return fields.isEmpty()?"空报文":"";
    }
    public static boolean validCommand(String raw) {
        return raw!=null && !raw.isEmpty() && raw.length()<130 && !raw.matches("(?s).*[\\s\"，；].*");
    }
    public static boolean snapshotKey(String key) {
        return Arrays.asList(AIR).contains(key) || key.matches("g[1-8]") || Arrays.asList("SHT30_temp","SHT30_hum","presence","relay","clock","led","r","g","b","brightness","mode","speed","ac_count","wifi","mqtt","ntp","air","radar_auto","enter","leave","present").contains(key);
    }
    public static boolean systemKey(String key){return Arrays.asList("up","rst","cpu","clk","tasks","hf","hm","sd","ss","sw","ue","as","al","ml","uid").contains(key);}
    public static String redact(String raw){
        java.util.regex.Matcher match=java.util.regex.Pattern.compile("(^|;)uid=([^;\\x00]*)").matcher(raw);
        StringBuffer result=new StringBuffer();
        while(match.find()){String id=match.group(2),masked=id.length()>12?id.substring(0,4)+"…"+id.substring(id.length()-4):"已隐藏";match.appendReplacement(result,java.util.regex.Matcher.quoteReplacement(match.group(1)+"uid="+masked));}match.appendTail(result);return result.toString();
    }
    private CollectorProtocol() {}
}
