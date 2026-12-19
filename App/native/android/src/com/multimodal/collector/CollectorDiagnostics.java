package com.multimodal.collector;

import android.util.Log;
import org.json.*;
import java.util.ArrayDeque;

/** Bounded, on-demand diagnostics. Never contains credentials or sensor samples. */
final class CollectorDiagnostics {
    private static final ArrayDeque<JSONObject> rows=new ArrayDeque<>();
    static synchronized void record(String stage,String detail,Throwable error) {
        String stack=error==null?"":Log.getStackTraceString(error);
        if(error==null)Log.i("TerminalCollector",stage+": "+detail);
        else Log.e("TerminalCollector",stage+": "+detail,error);
        if(rows.size()>=40)rows.removeFirst();
        rows.addLast(TerminalBridge.json("time",System.currentTimeMillis(),"stage",stage,"detail",detail,"stack",stack));
    }
    static synchronized String read(){return new JSONArray(rows).toString();}
    static String masked(String id){return id.length()>12?id.substring(0,8)+"…"+id.substring(id.length()-4):"(unset)";}
    private CollectorDiagnostics(){}
}
