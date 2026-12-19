from pathlib import Path
import json,struct,zipfile,hashlib,re,os
root=Path.cwd(); delivery=json.loads((root/'unpackage/verification/local-android/latest-build.json').read_text(encoding='utf-8-sig')); apk=Path(delivery['apk'])
out=root/os.environ.get('APK_AUDIT_DIR','unpackage/verification/app32/delivery');out.mkdir(parents=True,exist_ok=True)
def xml_elements(data):
 u16=lambda p:struct.unpack_from('<H',data,p)[0]
 u32=lambda p:struct.unpack_from('<I',data,p)[0]
 at=8; strings=[]; elements=[]
 while at<len(data):
  kind,head,size=u16(at),u16(at+2),u32(at+4)
  if kind==1:
   count,utf8,start=u32(at+8),bool(u32(at+16)&256),u32(at+20);strings=[]
   for i in range(count):
    p=at+start+u32(at+head+i*4)
    if utf8:
     def len8(p):
      n=data[p];p+=1
      if n&128:n=((n&127)<<8)|data[p];p+=1
      return n,p
     _,p=len8(p);n,p=len8(p);strings.append(data[p:p+n].decode('utf8'))
    else:
     n=u16(p);p+=2
     if n&32768:n=((n&32767)<<16)|u16(p);p+=2
     strings.append(data[p:p+n*2].decode('utf-16-le'))
  elif kind==0x102:
   tag=strings[u32(at+20)]
   if tag in ('service','receiver','uses-permission','uses-sdk','action','application'):
    attrs={};start=at+16+u16(at+24);stride=u16(at+26)
    for i in range(u16(at+28)):
     a=start+i*stride;key=strings[u32(a+4)];raw=u32(a+8);t=data[a+15];v=u32(a+16)
     if key not in ('name','targetSdkVersion','minSdkVersion','exported','stopWithTask','foregroundServiceType','debuggable'):continue
     attrs[key]=strings[raw] if raw!=0xffffffff else strings[v] if t==3 else bool(v) if t==0x12 else v
    elements.append(dict(tag=tag,**attrs))
  at+=size
 return elements
with zipfile.ZipFile(apk) as z:
 elements=xml_elements(z.read('AndroidManifest.xml'))
 service=next(e for e in elements if e.get('name')=='com.multimodal.collector.CollectorService')
 receiver=next(e for e in elements if e.get('name')=='com.multimodal.collector.CollectorBootReceiver')
 assert service['foregroundServiceType']==16 and service['exported'] is False and service['stopWithTask'] is False
 assert receiver['exported'] is False
 sdk=next(e for e in elements if e['tag']=='uses-sdk')
 assert int(sdk['targetSdkVersion'])==28
 assert int(sdk['minSdkVersion'])==21
 assert not next(e for e in elements if e['tag']=='application').get('debuggable',False)
 permissions={e['name'] for e in elements if e['tag']=='uses-permission'}
 for p in ('FOREGROUND_SERVICE','FOREGROUND_SERVICE_CONNECTED_DEVICE','POST_NOTIFICATIONS','RECEIVE_BOOT_COMPLETED','ACCESS_NETWORK_STATE','CHANGE_NETWORK_STATE','WAKE_LOCK'):assert 'android.permission.'+p in permissions,p
 assert any(e.get('name')=='android.intent.action.BOOT_COMPLETED' for e in elements)
 dex=b''.join(z.read(n) for n in z.namelist() if re.match(r'^classes\d*\.dex$',n))
 for cls in ('TerminalBridge','CollectorService','CollectorDatabase','CollectorProtocol','CollectorBootReceiver','CollectorDiagnostics','CollectorPingSender','ConnectionPolicy','CollectionAudit'):assert ('Lcom/multimodal/collector/'+cls+';').encode() in dex,cls
 assert b'Lorg/eclipse/paho/client/mqttv3/MqttAsyncClient;' in dex
 spi=z.read('META-INF/services/org.eclipse.paho.client.mqttv3.spi.NetworkModuleFactory').decode()
 assert 'WebSocketSecureNetworkModuleFactory' in spi
 for name in ('app-service.js','app-renderjs.js'):
  data=z.read('assets/apps/__UNI__5B52575/www/'+name);(out/name).write_bytes(data)
  assert data==(root/'unpackage/resources/__UNI__5B52575/www'/name).read_bytes(),name
report={**delivery,'nativeServiceVerified':service,'bootReceiverVerified':receiver,'sdkVerified':sdk,'nativeDexClassesVerified':True,'pahoWssFactoryPackaged':True,'resourceBundleExtracted':True,'scope':'Package structure and identity checks only; not Android installation/background acceptance'}
(out/'app32-apk-check.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
print('PASS final APK: connectedDevice foreground service, non-exported boot receiver, permissions, actual target28/min21, native collector DEX classes, Paho WSS SPI, actual bundles extracted')
