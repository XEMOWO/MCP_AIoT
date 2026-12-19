package com.multimodal.collector;
import android.content.*;
/** Opt-in only. Android force-stop disables delivery until the user reopens the app. */
public final class CollectorBootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){
        if(!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction()))return;
        android.content.SharedPreferences p=TerminalBridge.prefs(context);
        if(p.getBoolean("enabled",true)&&p.getBoolean("autoStart",false)&&p.contains("directory"))TerminalBridge.launch(context);
    }
}
