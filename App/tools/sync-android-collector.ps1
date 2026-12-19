# Called only against our generated official SDK wrapper, never modifies the SDK itself.
function Sync-AndroidCollector([string]$ProjectRoot,[string]$Module) {
    $collectorRoot=Join-Path $ProjectRoot 'native/android'
    $dependency=Join-Path $ProjectRoot '.local-android/dependencies/org.eclipse.paho.client.mqttv3-1.2.5.jar'
    $expected='59914287ADAC506A28D5E8172EED262A22605F3DF4D426B9D92F41DAE2448185'
    if (-not (Test-Path -LiteralPath $dependency)) {
        New-Item -ItemType Directory -Path (Split-Path $dependency -Parent) -Force | Out-Null
        Invoke-WebRequest -Uri 'https://repo.maven.apache.org/maven2/org/eclipse/paho/org.eclipse.paho.client.mqttv3/1.2.5/org.eclipse.paho.client.mqttv3-1.2.5.jar' -OutFile $dependency
    }
    if ((Get-FileHash -LiteralPath $dependency -Algorithm SHA256).Hash -cne $expected) { throw 'Official Paho dependency SHA256 mismatch; stopped' }
    $javaRoot=Join-Path $Module 'src/main/java/com/multimodal/collector'
    $resRoot=Join-Path $Module 'src/main/res/drawable'
    New-Item -ItemType Directory -Path $javaRoot,$resRoot -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $collectorRoot 'src/com/multimodal/collector') -File -Filter '*.java' | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $javaRoot -Force }
    Copy-Item -LiteralPath (Join-Path $collectorRoot 'res/drawable/ic_collector.xml') -Destination $resRoot -Force
    Copy-Item -LiteralPath $dependency -Destination (Join-Path $Module 'libs/org.eclipse.paho.client.mqttv3-1.2.5.jar') -Force
    $manifestPath=Join-Path $Module 'src/main/AndroidManifest.xml'
    [xml]$native=Get-Content -LiteralPath $manifestPath -Raw
    [xml]$fragment=Get-Content -LiteralPath (Join-Path $collectorRoot 'collector-manifest.xml') -Raw
    $ns=[Xml.XmlNamespaceManager]::new($native.NameTable);$ns.AddNamespace('android','http://schemas.android.com/apk/res/android')
    foreach($node in $fragment.manifest.ChildNodes) {
        if($node -isnot [Xml.XmlElement]) { continue }
        if($node.LocalName -eq 'application') {
            foreach($component in $node.ChildNodes) {
                if($component -isnot [Xml.XmlElement]) { continue }
                $name=$component.GetAttribute('name','http://schemas.android.com/apk/res/android')
                $existing=$native.SelectSingleNode('/manifest/application/'+$component.LocalName+'[@android:name="'+$name+'"]',$ns)
                if($existing){$native.manifest.application.ReplaceChild($native.ImportNode($component,$true),$existing) | Out-Null}
                else{$native.manifest.application.AppendChild($native.ImportNode($component,$true)) | Out-Null}
            }
        } else {
            $name=$node.GetAttribute('name','http://schemas.android.com/apk/res/android')
            if(-not $native.SelectSingleNode('/manifest/'+$node.LocalName+'[@android:name="'+$name+'"]',$ns)){$native.DocumentElement.AppendChild($native.ImportNode($node,$true)) | Out-Null}
        }
    }
    $native.Save($manifestPath)
    Write-Output 'Native collector synchronized: connectedDevice FGS, original SQLite paths, verified Eclipse Paho 1.2.5'
}
