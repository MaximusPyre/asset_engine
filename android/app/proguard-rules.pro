# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ---------------------------------------------------------------------------
# Manticore Asset Engine - R8 keep rules
# ---------------------------------------------------------------------------

# Readable crash/ANR stack traces (paired with the uploaded mapping file).
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor bridge + plugins are resolved via reflection/annotations, so they
# must survive shrinking and obfuscation.
-keep class com.getcapacitor.** { *; }
-keep class com.getcapacitor.plugin.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keep public class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @com.getcapacitor.annotation.PluginMethod public *;
    @com.getcapacitor.PluginMethod public *;
}
-dontwarn com.getcapacitor.**

# Cordova plugin bridge (some Capacitor plugins depend on it).
-keep class org.apache.cordova.** { *; }
-dontwarn org.apache.cordova.**

# JavaScript interfaces exposed to the WebView.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Google Play Billing (in-app purchases via capacitor-plugin-cdv-purchase).
-keep class com.android.billingclient.** { *; }
-keep class com.android.vending.billing.** { *; }
-dontwarn com.android.billingclient.**

# AdMob / Google Mobile Ads + Play services.
-keep class com.google.android.gms.ads.** { *; }
-dontwarn com.google.android.gms.**
