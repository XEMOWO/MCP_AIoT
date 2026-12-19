package com.multimodal.collector;

/** Pure policy: bounded backoff, no device commands, no offline control queue. */
public final class ConnectionPolicy {
    private static final long[] DELAYS={1000,2000,4000,8000,15000,30000,60000};
    public static long retryDelay(int attempt,int jitter){return DELAYS[Math.min(Math.max(attempt,0),DELAYS.length-1)]+Math.max(0,Math.min(499,jitter));}
    public static long airInterval(boolean foreground){return 30000;}
    private ConnectionPolicy(){}
}
