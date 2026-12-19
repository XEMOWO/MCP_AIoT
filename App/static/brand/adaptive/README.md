# Adaptive Icon resource kit

`foreground.svg` and `background.svg` derive from the vector master. The 432px PNGs represent the Android 108dp adaptive canvas at xxxhdpi. All foreground pixels fit the central 66dp diameter safe circle; see `../resources.json` for the measured radius.

`res/mipmap-anydpi-v26/ic_launcher.xml` references `res/drawable-nodpi/multimodal_foreground.png` and `multimodal_background.png`. This is a resource kit for a future verified native integration, not an enabled App-Plus setting. The current project uses the existing supported density icon fields in `manifest.json`; no unknown `foreground` or `adaptiveIcon` field has been added and no native module or package configuration has changed.

To regenerate all icon and startup assets, run `node tools/generate-brand.cjs`, followed by `node tools/sync-brand.cjs`. PNGs are always rendered directly from SVG sources. Verify the resulting launcher icon in a freshly packaged APK.
