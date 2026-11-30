
# RaktSetu for Android

The Android app opens RaktSetu automatically over Wi‑Fi or mobile data. Requesters and donors sign in to their own workspaces. Hospital and admin users can open the same site in a desktop browser.

## Install the public release

Install the signed **RaktSetu.apk** on the Android device. Version 0.6.0 updates the native startup animation and installs over the previous signed release. If the earlier debug APK is on the device, uninstall that copy first because it uses a different signing certificate. On the Welcome screen, tap **Sign in** and pick a role. Requesters enter a phone number, tap **Get OTP**, and enter the code shown on the next screen. The [website](https://raktsetu-pilot-s9z2x8.vercel.app/) uses the same flow.

Tap the microphone for device speech recognition, or choose **Dictate with Wispr Flow** and use the Flow bubble on supported Android devices. The review previews the fields as the transcript arrives. Tap **Check details** to apply a Wispr transcript, or type an answer directly. Verify the details before confirming. [Wispr Flow for Android setup](https://docs.wisprflow.ai/articles/8858845757)

The release signing key and its Windows user-encrypted passphrase are under `%LOCALAPPDATA%\RaktSetu\pilot`. Preserve them securely to sign updates to the same Android package.

## Package the online release

1. Deploy and verify the public workspace using [deployment settings](DEPLOYMENT.md). Check the exact HTTPS address from a phone on mobile data. The endpoint must have a valid Android-trusted TLS certificate.
2. Supply these build environment variables through a secure local environment or a CI secret store.

   | Variable | Value |
   |---|---|
   | RAKTSETU_ANDROID_ORIGIN | The deployed app's bare HTTPS origin with its DNS hostname |
   | RAKTSETU_ANDROID_KEYSTORE | Absolute path to the release keystore |
   | RAKTSETU_ANDROID_KEY_ALIAS | Alias for the release signing key |
   | RAKTSETU_ANDROID_STORE_PASSWORD | Keystore password |
   | RAKTSETU_ANDROID_KEY_PASSWORD | Signing key password |

3. Use JDK 17, Android SDK Platform 34, and SDK Build-Tools 36.1.0. Set JAVA_HOME and ANDROID_HOME to their installation directories. Build with `.\android\gradlew.bat -p android assembleRelease`. Verify the signature of `android/app/build/outputs/apk/release/app-release.apk` with `apksigner verify --verbose --print-certs` and compare the certificate fingerprint with the release key. Keep the signing key backed up for updates.
4. Test first launch, Wispr Flow dictation and the Demo button on a physical phone using mobile data. Disconnect the network and verify the retry, blood-centre link, and 112 dialler shortcut. Stop at the dialler during testing.

The release build requires HTTPS, shows no server settings, and disables WebView debugging. If an earlier debug APK with the same package ID is installed, uninstall it before installing the release APK.

## Development APK over USB

1. From the project folder, run the web backend.

   ~~~powershell
   npm run build
   npm start
   ~~~

2. Connect the Android phone with USB debugging enabled. Accept its prompt to trust this computer. Use Android SDK Platform-Tools to install the APK and connect the app to the local server.

   ~~~powershell
   adb devices
   adb reverse tcp:3000 tcp:3000
   adb install -r artifacts/RaktSetu-debug.apk
   adb shell am start -n org.raktsetu.app/.MainActivity
   ~~~

3. Open **RaktSetu** on the phone. Choose **Demo roles → Patient attendant** and then **Request blood** to try the workflow. If the phone reconnects, run the reverse command again before selecting **Retry connection**.

If adb is outside PATH, invoke the adb executable from your SDK’s platform-tools folder. On this workstation it is at D:\Android studio extras\platform-tools\adb.exe.

The USB build connects to http://localhost:3000 on the phone. The reverse connection sends that traffic to the computer running the sandbox. Share links from USB mode are reachable on devices with access to that same local address.

The development build also permits changing the origin from **App connection** for testing.

## Build the development APK

Use JDK 17, Android SDK Platform 34, and SDK Build-Tools 36.1.0. Set JAVA_HOME and ANDROID_HOME to their installation directories, then run:

~~~powershell
.\android\gradlew.bat -p android assembleDebug
~~~

Gradle places the signed debug APK at android/app/build/outputs/apk/debug/app-debug.apk. The downloadable copy is artifacts/RaktSetu-debug.apk. The package ID is org.raktsetu.app, with Android 7.0 as the minimum platform and an up-to-date Android System WebView required.

On Windows, PowerShell 7 can also build and copy the signed APK directly using the installed SDK tools.

~~~powershell
.\android\build-apk.ps1
~~~

Use synthetic sandbox data. Dictation requires a speech service installed on the device and language support from that service. Typed intake and the sample voice workflow remain available.

- [Android command-line build and installation](https://developer.android.com/build/building-cmdline)
- [Android Debug Bridge](https://developer.android.com/tools/adb)
- [Android speech recognition intent](https://developer.android.com/reference/android/speech/RecognizerIntent)
